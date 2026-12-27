import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { evaluate, readBasket } from '../cart.ts';
import { searchInput, states, type Cart, type SearchOutput } from '../contract.ts';
import { ofOrder } from '../genie/intent.ts';
import type { State } from '../genie/store.ts';
import { lockProfile } from '../identity.ts';
import { receipt } from '../orders.ts';
import { listedAllergens, type Clock } from '../policy.ts';
import { id, inr, publicProfile, restrictions, type Ask, type Principal } from '../profile.ts';
import { plainWords } from '../names.ts';
import { isKitchen, oneWord, onScreen, present, settled, type Limits, type Topic } from '../wants.ts';

// What the web app sends and receives. Only the fields its screens use, and never the whole catalogue.

export const limits = z.strictObject({
  price: inr.nullable(), minutes: z.int().min(0).max(1440).nullable(),
  taste: z.enum(['spicy', 'sweet']).nullable(),
  diet: z.enum(['any', 'eggetarian', 'vegetarian', 'jain']), avoid: restrictions,
});
export type { Limits, Topic };
// The part of a search that has no control of its own on the screen, such as "paneer" or "cheapest first".
export const topic = searchInput.pick({
  query: true, cuisine: true, quantity: true, with: true, with_any: true, without: true, ranges: true, open_at: true, sort_by: true, sort_order: true,
}).extend({ parts: z.array(z.strictObject({ name: id, quantity: z.int().min(1).max(99) })).min(1).max(3).optional() });

type Meal = Omit<SearchOutput['matches'][number], 'price_band' | 'open_hours' | 'is_open' | 'distance_km' | 'rating' | 'city' | 'prep_minutes'>;
export type Plate = ReturnType<typeof plate>;
export const plate = (d: Meal) => ({
  id: d.dish_id, name: d.dish_name, kitchen_id: d.restaurant_id, kitchen: d.restaurant_name, cuisine: d.cuisine,
  price: d.price_inr, minutes: d.eta_minutes, rating: d.dish_rating, mark: d.veg_type,
  spice: d.spice_level, jain: d.jain_friendly, allergens: listedAllergens(d),
});

const diets = { any: 'nonveg', eggetarian: 'eggetarian', vegetarian: 'veg', jain: 'jain' } as const;
export const asked = (l: Pick<Limits, 'diet' | 'avoid'>): Ask => ({ diet: diets[l.diet], allergens: l.avoid });
/** The usual spelling of what they are looking for. The page compares it with the names of dishes, and doesn't know any other. */
export const spelledOut = (found: Topic): Topic => {
  const usual = (word: string) => {
    const plain = oneWord(plainWords(word));
    return isKitchen(word) || plain === word.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() ? word : plain;
  };
  const each = (words?: string[]) => words?.map(usual);
  const { query, with: all, with_any: any, without, parts, ...rest } = found;
  return { ...rest, ...(query && { query: usual(query) }), ...(parts && { parts: parts.map(part => ({ ...part, name: usual(part.name) })) }), ...(all && { with: each(all) }), ...(any && { with_any: each(any) }), ...(without && { without: each(without) }) };
};
/** What Genie has in mind after its last search. */
export function fromState(state: Pick<State, 'filters' | 'parts' | 'eggOnly' | 'kept'>): { limits: Limits; topic: Topic } {
  const { parts, eggOnly, kept } = state;
  const [search, whole] = [settled(state.filters ?? {}), ofOrder(state)];
  // On the screen a limit counts for the whole order. A price or a time for one more dish is a part of what they are looking for.
  const { max_price_inr, under_inr, max_eta_minutes } = whole;
  const own = {
    total_inr: { at_most: search.max_price_inr === max_price_inr ? undefined : search.max_price_inr, under: search.under_inr === under_inr ? undefined : search.under_inr },
    eta_minutes: { at_most: search.max_eta_minutes === max_eta_minutes ? undefined : search.max_eta_minutes },
  };
  const { limits, topic: { with_any, ranges: found = {}, ...rest } } = onScreen({ ...search, max_price_inr, under_inr, max_eta_minutes }, eggOnly || kept?.eggs);
  const ranges = present({ ...found, ...Object.fromEntries((['total_inr', 'eta_minutes'] as const).map(name => { const range = present({ ...found[name], ...present(own[name]) }); return [name, Object.keys(range).length ? range : undefined]; })) });
  const topic = { ...rest, ...(Object.keys(ranges).length && { ranges }) };
  return { limits, topic: spelledOut(parts ? { ...topic, parts } : { ...topic, ...(with_any && { with_any }) }) };
}

export const tail = (value: string) => value.slice(-4).toUpperCase();
export function person(user: Principal, email: string | null) {
  const name = /^[a-z]+/i.exec(email ?? '')?.[0] ?? '';
  const { location: _location, ...profile } = publicProfile(user);
  return {
    // Lets the browser keep a customer's own settings apart from another's, without knowing who they are.
    key: createHash('sha256').update('twiggy table ' + user.id).digest('base64url').slice(0, 16),
    name: name.slice(0, 1).toUpperCase() + name.slice(1).toLowerCase(), ...profile,
  };
}
export type Person = ReturnType<typeof person>;

type Terms = Cart & { cart_id: string };
type Extras = { cuisine: string; since: Map<string, number> };
// People expect the dish they added last to stay last. An older basket may still be stored in no particular order.
export async function addedAt(db: PoolClient, carts: string[]) {
  const { rows } = await db.query<{ line: string; since: number }>(`
    SELECT line->>'line_id' AS line, min(e.revision) AS since FROM cart_edits e, jsonb_array_elements(e.result->'lines') line
    WHERE e.cart_id=ANY($1) GROUP BY 1`, [carts]);
  return new Map(rows.map(row => [row.line, row.since]));
}
function lines(cart: Terms, { cuisine, since }: Extras) {
  const when = (id: string) => since.get(id) ?? Infinity;
  return [...cart.lines].sort((a, b) => when(a.line_id) - when(b.line_id) || a.line_id.localeCompare(b.line_id, 'en'))
    .map(line => ({
      quantity: line.quantity,
      dish: plate({ ...line, restaurant_id: cart.restaurant_id!, restaurant_name: cart.restaurant_name!, cuisine }),
    }));
}

/** The basket. `at` is the server's own clock, so arrival times never depend on the visitor's. */
export async function tray(db: PoolClient, clock: Clock, cart: Terms) {
  const { rows: [kitchen] } = await db.query('SELECT cuisine FROM restaurants WHERE id=$1', [cart.restaurant_id]);
  return {
    id: cart.cart_id, number: tail(cart.cart_id), revision: cart.revision, profile_revision: cart.profile_revision,
    kitchen_id: cart.restaurant_id, kitchen: cart.restaurant_name,
    lines: lines(cart, { cuisine: kitchen?.cuisine ?? '', since: await addedAt(db, [cart.cart_id]) }),
    total: cart.total_inr, minutes: cart.eta_minutes, at: (await clock(db)).toISOString(),
  };
}
export type Tray = Awaited<ReturnType<typeof tray>>;

// As long as they can stay signed in. A finished order still has to be reported to a page that was left open.
const recent = 24 * 3_600_000;
export async function orders(db: PoolClient, clock: Clock, owner: string) {
  const now = await clock(db);
  const { rows } = await db.query(`
    SELECT o.*, r.cuisine, r.city FROM orders o JOIN restaurants r ON r.id=o.terms->>'restaurant_id'
    WHERE o.owner=$1 AND o.placed_at>$2 ORDER BY o.placed_at DESC, o.order_id LIMIT 20`, [owner, new Date(now.getTime() - recent)]);
  const since = await addedAt(db, rows.map(row => row.cart_id));
  return rows.map(row => {
    const order = receipt(row, now);
    return {
      id: order.order_id, city: row.city as string, kitchen_id: order.restaurant_id!, kitchen: order.restaurant_name!,
      lines: lines(order, { cuisine: row.cuisine, since }), total: order.total_inr, minutes: order.eta_minutes!,
      placed_at: order.placed_at, status: order.status as (typeof states)[number], can_cancel: order.can_cancel,
      // The review this order came from. It tells the browser whether an order whose answer got lost was placed.
      review: row.confirmation_id as string,
    };
  });
}
export type Receipt = Awaited<ReturnType<typeof orders>>[number];
export const active = (order: Pick<Receipt, 'status'>) => order.status !== 'DELIVERED' && order.status !== 'CANCELLED';

/** Everything about a customer that can also change somewhere else, such as in another window or through Genie. */
export async function standing(db: PoolClient, clock: Clock, owner: string) {
  const user = await lockProfile(db, owner);
  const { rows: [account] } = await db.query<{ email: string | null }>('SELECT email FROM principals WHERE id=$1', [owner]);
  const { cart } = await evaluate(db, clock, user, await readBasket(db, owner));
  return { person: person(user, account?.email ?? null), cart: await tray(db, clock, cart), orders: await orders(db, clock, owner) };
}
export type Standing = Awaited<ReturnType<typeof standing>>;

/** What is left of the conversation after a reload. Genie's words are kept, newest first. What they typed isn't. */
export const talk = (state: State, version: number) => ({
  version, avoid: state.filters?.exclude_allergens ?? [],
  words: (state.history ?? []).filter(entry => entry.role === 'genie').map(entry => entry.text).reverse(),
});
export type Talk = ReturnType<typeof talk>;
