import type { Cart, Constraints, SearchInput } from '../contract.ts';
import { present, settled } from '../wants.ts';
import type { Kept, Numbers, State } from './store.ts';

export function limits(filters: SearchInput): Constraints {
  const { exclude_allergens, veg_only, jain_only, under_inr, max_price_inr, max_eta_minutes } = filters;
  return JSON.parse(JSON.stringify({ exclude_allergens, veg_only, jain_only, under_inr, max_price_inr, max_eta_minutes }));
}

const least = (a?: number, b?: number) => (a === undefined ? b : b === undefined ? a : Math.min(a, b));
/** Both at once. The lower price and the shorter time count, and for everything else the second one does. */
export const both = (a: SearchInput, b: SearchInput): SearchInput => settled(present({
  ...a, ...b, ranges: { ...a.ranges, ...b.ranges },
  max_price_inr: least(a.max_price_inr, b.max_price_inr), under_inr: least(a.under_inr, b.under_inr), max_eta_minutes: least(a.max_eta_minutes, b.max_eta_minutes),
}) as SearchInput);
/** What holds, as a part of every search. No sweet and no drink is hot, so the spice rests while they look for one. */
export function holding({ eggs: _eggs, loose: _loose, met: _met, spice, one = {}, ...all }: Kept = {}, resting = false): SearchInput {
  return both({ ...all, ...(spice && !resting && { ranges: { spice_level: spice } }) }, one);
}
/** What bounds the whole order. "Something sweet under 150", said with food on the order already, is only about the sweet. */
export function ofOrder({ filters = {}, kept = {} }: Pick<State, 'filters' | 'kept'>): SearchInput {
  const { eggs: _eggs, loose: _loose, met: _met, spice: _spice, one: _one, ...all } = kept;
  return present({ ...all, exclude_allergens: filters.exclude_allergens }) as SearchInput;
}

export const cap = (budget: number, f: Numbers) =>
  Math.min(budget, f.max_price_inr ?? Infinity, f.under_inr === undefined ? Infinity : (Math.round(f.under_inr * 100) - 1) / 100);
/** The number that they have said. "Under 300" is up to 299.99, and nobody thinks of it like that. */
export const said = (f: Numbers) => { const { max_price_inr: most = Infinity, under_inr: under = Infinity } = f; return under <= most ? { price: under, under: true } : { price: most, under: false }; };
export function binding(cart: Cart) {
  return { cart_id: cart.cart_id, revision: cart.revision, profile_revision: cart.profile_revision };
}
export function current(state: State, cart: Cart) {
  return state.bound?.cart_id === cart.cart_id && state.bound.revision === cart.revision &&
    state.bound.profile_revision === cart.profile_revision;
}
