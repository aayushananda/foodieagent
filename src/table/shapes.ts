import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { spice } from '../catalog.ts';
import { evaluate, readBasket } from '../cart.ts';
import { states, type Cart, type SearchInput, type SearchOutput } from '../contract.ts';
import type { State } from '../genie/store.ts';
import { lockProfile } from '../identity.ts';
import { receipt } from '../orders.ts';
import { listedAllergens, type Clock } from '../policy.ts';
import { id, inr, publicProfile, restrictions, type Ask, type Principal } from '../profile.ts';

// What the web app sends and receives. Only the fields its screens use, and never the whole catalogue.

export const limits = z.strictObject({
  price: inr.nullable(), minutes: z.int().min(0).max(1440).nullable(),
  taste: z.enum(['spicy', 'sweet']).nullable(),
  diet: z.enum(['any', 'eggetarian', 'vegetarian', 'jain']), avoid: restrictions,
});
export type Limits = z.infer<typeof limits>;
// The part of Genie's last search that has no place of its own on the screen, such as "paneer" or "mild".
export const topic = z.strictObject({
  /** Any of these will do, such as "paneer or mushrooms". */
  any: z.array(id).min(1).max(3).optional(),
  query: id.optional(), cuisine: id.optional(), min_spice: spice.optional(), max_spice: spice.optional(),
  quantity: z.int().min(1).max(99).optional(),
  parts: z.array(z.strictObject({ name: id, quantity: z.int().min(1).max(99) })).min(1).max(3).optional(),
});
export type Topic = z.infer<typeof topic>;

type Meal = Omit<SearchOutput['matches'][number], 'price_band' | 'open_hours' | 'is_open' | 'distance_km' | 'rating' | 'city' | 'prep_minutes'>;
export type Plate = ReturnType<typeof plate>;
export const plate = (d: Meal) => ({
  id: d.dish_id, name: d.dish_name, kitchen_id: d.restaurant_id, kitchen: d.restaurant_name, cuisine: d.cuisine,
  price: d.price_inr, minutes: d.eta_minutes, rating: d.dish_rating, mark: d.veg_type,
  spice: d.spice_level, jain: d.jain_friendly, allergens: listedAllergens(d),
});

const diets = { any: 'nonveg', eggetarian: 'eggetarian', vegetarian: 'veg', jain: 'jain' } as const;
export const asked = (l: Pick<Limits, 'diet' | 'avoid'>): Ask => ({ diet: diets[l.diet], allergens: l.avoid });
export const sweets = 'Desserts';
export const spicy = 3;
const present = <T extends object>(fields: T) => Object.fromEntries(
  Object.entries(fields).filter(([, value]) => value !== undefined && value !== false && !(Array.isArray(value) && !value.length))) as Partial<T>;

/** The table's limits as arguments for search_restaurants. */
export const searchArgs = (l: Limits, t: Topic = {}, kitchen?: string): SearchInput => present({
  exclude_allergens: l.avoid, veg_only: l.diet === 'vegetarian', jain_only: l.diet === 'jain',
  max_price_inr: l.price ?? undefined, max_eta_minutes: l.minutes ?? undefined,
  min_spice: t.min_spice ?? (l.taste === 'spicy' ? spicy : undefined), max_spice: t.max_spice,
  cuisine: l.taste === 'sweet' ? sweets : t.cuisine, query: t.query, quantity: t.quantity, restaurant_id: kitchen,
});
/** The other way round, for what Genie has in mind after its last search. */
export function fromState({ filters = {}, parts, any, eggOnly }: Pick<State, 'filters' | 'parts' | 'any' | 'eggOnly'>): { limits: Limits; topic: Topic } {
  const { min_spice, max_spice, cuisine, query, quantity, under_inr } = filters;
  const hot = min_spice !== undefined && min_spice >= spicy;
  return {
    limits: {
      // Prices are in whole rupees, so "under 300" is the same as "up to 299".
      price: filters.max_price_inr ?? (under_inr === undefined ? null : Math.max(0, Math.ceil(under_inr) - 1)), minutes: filters.max_eta_minutes ?? null,
      taste: hot ? 'spicy' : cuisine === sweets ? 'sweet' : null,
      diet: filters.jain_only ? 'jain' : filters.veg_only ? 'vegetarian' : eggOnly ? 'eggetarian' : 'any', avoid: filters.exclude_allergens ?? [],
    },
    topic: present({ any: parts ? undefined : topic.shape.any.safeParse(any).data, query, quantity, max_spice, min_spice: min_spice === spicy ? undefined : min_spice,
      cuisine: cuisine === sweets && !hot ? undefined : cuisine, parts: topic.shape.parts.safeParse(parts).data }),
  };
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
// The basket is stored in no particular order. People expect the dish they added last to stay last.
export async function addedAt(db: PoolClient, carts: string[]) {
  const { rows } = await db.query<{ line: string; since: number }>(`
    SELECT line->>'line_id' AS line, min(e.revision) AS since FROM cart_edits e, jsonb_array_elements(e.result->'lines') line
    WHERE e.cart_id=ANY($1) GROUP BY 1`, [carts]);
  return new Map(rows.map(row => [row.line, row.since]));
}
function lines(cart: Terms, { cuisine, since }: Extras) {
  const when = (id: string) => since.get(id) ?? Infinity;
  return [...cart.lines].sort((a, b) => when(a.line_id) - when(b.line_id) || a.dish_id.localeCompare(b.dish_id, 'en'))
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
