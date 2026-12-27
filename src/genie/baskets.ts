import type { Cart, SearchInput, SearchOutput } from '../contract.ts';
import type { Principal } from '../profile.ts';
import { toPaise } from '../units.ts';
import { has, listed, meaningOf } from '../wants.ts';
import { join, onlyNow, why } from '../why.ts';
import type { Gateway } from './client.ts';
import type { Choice, Match, Requirement } from './store.ts';
import { binding, cap } from './intent.ts';

export type Kitchen = NonNullable<SearchOutput['catalog']>['kitchens'][number];
/**
 * The kitchens that someone means. A name has to be complete, apart from its number: "Dosa Point" can be two of them, and then
 * they are asked which one. Another kitchen never takes the place of one that isn't there.
 */
export async function kitchensNamed(api: Gateway, cart: Cart, name: string): Promise<Kitchen[]> {
  const { catalog } = await api.call('search_restaurants', { limit: 1 }, { catalog: true, bound: binding(cart) });
  const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const wanted = plain(name);
  const all = catalog?.kitchens ?? [];
  const exact = all.filter(kitchen => plain(kitchen.restaurant_name) === wanted);
  return exact.length ? exact : all.filter(kitchen => plain(kitchen.restaurant_name).replace(/ \d+$/, '') === wanted);
}

/** What a part of a set is called. "Something sweet" can be one as well: "biryani and dessert". */
export function partName(name: string): string {
  const word = name.replace(/^(?:something|anything|some|an?|kuch|koi) /i, '');
  const m = listed(word);
  return m?.is !== 'cuisine' || m.cuisines[0] !== 'Desserts' ? word : /^m(?:ee|i)th/i.test(word) ? 'meetha' : 'dessert';
}

function summarize(items: Match[]): Choice {
  const first = items[0]!;
  const type = items.some(d => d.veg_type === 'nonveg') ? 'nonveg' : items.some(d => d.veg_type === 'egg') ? 'egg' : 'veg';
  const total = items.reduce((sum, d) => sum + toPaise(d.price_inr) * d.quantity, 0) / 100;
  return {
    ...first, items, dish_name: items.map(d => d.quantity + ' × ' + d.dish_name).join(' + '),
    veg_type: type, jain_friendly: items.every(d => d.jain_friendly),
    allergens: [...new Set(items.flatMap(d => d.allergens))],
    spice_level: Math.max(...items.map(d => d.spice_level)), dish_rating: Math.min(...items.map(d => d.dish_rating)),
    quantity: 1, price_inr: total, total_inr: total,
    // A single delivery uses the longest preparation time at one kitchen.
    prep_minutes: Math.max(...items.map(d => d.prep_minutes)), eta_minutes: Math.max(...items.map(d => d.eta_minutes)),
  };
}

export function combinations(rows: Match[], parts: Requirement[], budget: number): Choice[] {
  const kitchens = Map.groupBy(rows, d => d.restaurant_id);
  const results: Choice[] = [];
  for (const menu of kitchens.values()) {
    const candidates = parts.map(part => { const wish = meaningOf(part.name); return menu.filter(d => has(d, wish)); });
    if (candidates.some(group => !group.length)) continue;
    function extend(items: Match[], cost: number) {
      const i = items.length;
      if (i === parts.length) {
        results.push(summarize(items));
        return;
      }
      const quantity = parts[i]!.quantity;
      for (const dish of candidates[i]!) {
        if (items.some(d => d.dish_id === dish.dish_id)) continue;
        const amount = toPaise(dish.price_inr) * quantity;
        if (cost + amount > toPaise(budget)) continue;
        extend([...items, { ...dish, quantity, total_inr: amount / 100 }], cost + amount);
      }
    }
    extend([], 0);
  }
  return results.sort((a,b) => b.rating - a.rating || a.eta_minutes - b.eta_minutes ||
    a.total_inr - b.total_inr || a.dish_id.localeCompare(b.dish_id, 'en'));
}

type Nothing = NonNullable<SearchOutput['nothing_fits']>;
/**
 * Two or three dishes from one kitchen. Reads every page before it compares sets, because an incomplete list can't tell whether
 * there is one. When there is none, it says why.
 */
export async function sets(api: Gateway, cart: Cart, args: SearchInput, parts: Requirement[], user: Principal, hi: boolean): Promise<{ choices: Choice[]; nothing?: Nothing; absent?: string[]; off?: boolean }> {
  const { query: _query, quantity: _quantity, offset: _offset, ...search } = args;
  const names = parts.map(part => part.name);
  const saved = (user.budget_paise ?? Infinity) / 100;
  async function every(limits: SearchInput) {
    const rows: Match[] = [];
    for (let offset: number | null = 0; offset !== null;) {
      const page: SearchOutput = await api.call('search_restaurants', { ...limits, with_any: names, limit: 50, ...(offset && { offset }) }, { bound: binding(cart), hi });
      rows.push(...page.matches);
      if (page.next_offset !== null && (!page.matches.length || page.next_offset !== rows.length)) throw new Error('Incomplete catalog scan');
      offset = page.next_offset;
    }
    return rows;
  }
  const choices = combinations(await every(search), parts, cap(saved, args));
  if (choices.length) return { choices };

  const empty = { limits: [], closest: [] };
  // One of them may be missing altogether, or stopped by a limit on its own.
  const absent: string[] = [];
  /** A closed kitchen has one of them. The search says so itself. */
  let off = false;
  let nothing: Nothing | undefined;
  for (const { name, quantity } of parts) {
    const alone = await api.call('search_restaurants', { ...search, ...(meaningOf(name).is === 'name' ? { query: name } : { with: [...search.with ?? [], name] }), quantity, limit: 1 }, { bound: binding(cart), hi });
    if (alone.nothing_fits?.code === 'NOT_AVAILABLE') { absent.push(name); off ||= onlyNow.test(alone.nothing_fits.message); }
    nothing ??= alone.nothing_fits;
  }
  // Nobody has the coke, but the gulab jamun is there.
  if (absent.length && absent.length < parts.length) return { choices: [], absent, off };
  // "Chai and samosa": nobody has either of them, so the answer names both.
  if (absent.length > 1) return { choices: [], nothing: (await api.call('search_restaurants', { ...search, with_any: names, limit: 1 }, { bound: binding(cart), hi })).nothing_fits ?? nothing };
  if (nothing) return { choices: [], nothing };
  const { under_inr, max_price_inr, max_eta_minutes, ...rest } = search;
  const wider = combinations(await every(rest), parts, Infinity);
  const wanted = join(parts.map(part => (part.quantity > 1 ? part.quantity + ' ' : '') + part.name), hi ? 'aur' : 'and');
  if (!wider.length) return { choices: [], nothing: { ...empty, code: 'NOT_AVAILABLE',
    message: hi ? `Kisi ek khule kitchen mein ${wanted} saath nahi milte. Ek order ek hi kitchen se aata hai, toh pehle ek chunein.`
      : `No open kitchen has ${wanted} together. One order comes from one kitchen, so pick one to start with.` } };
  const limit = cap(saved, args);
  const within = { price: Number.isFinite(limit) ? Math.min(saved, max_price_inr ?? Infinity, under_inr ?? Infinity) : null, under: limit === cap(Infinity, { under_inr }),
    minutes: max_eta_minutes ?? null, diet: 'any' as const, avoid: [] };
  const reason = why(wider.map(set => ({ name: set.dish_name, price: set.total_inr, minutes: set.eta_minutes, has: [],
    breaks: [...(set.total_inr > limit ? ['price' as const] : []), ...(set.eta_minutes > (max_eta_minutes ?? Infinity) ? ['minutes' as const] : [])] })),
  within, { one: hi ? wanted : 'order of ' + wanted, any: wanted }, {}, hi)!;
  const { change } = reason;
  return { choices: [], nothing: { ...empty, message: reason.says, code: reason.because.length > 1 ? 'SEVERAL_LIMITS' : reason.because[0] === 'price' ? 'BUDGET_EXCEEDED' : 'ETA_EXCEEDED',
    ...(change && change.kind !== 'avoid' && { enough: change.kind === 'price' ? { max_price_inr: change.to } : { max_eta_minutes: change.to } }) } };
}
