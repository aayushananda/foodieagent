import type { Cart, Constraints, SearchInput } from '../contract.ts';
import { present, settled } from '../wants.ts';
import type { State } from './store.ts';

export function limits(filters: SearchInput): Constraints {
  const { exclude_allergens, veg_only, jain_only, under_inr, max_price_inr, max_eta_minutes } = filters;
  return JSON.parse(JSON.stringify({ exclude_allergens, veg_only, jain_only, under_inr, max_price_inr, max_eta_minutes }));
}

/** What bounds the whole order. "Something sweet under 150", said with food on the order already, is only about the sweet. */
export const ofOrder = ({ filters = {}, each, kept }: Pick<State, 'filters' | 'each' | 'kept'>): SearchInput =>
  (each ? present({ ...settled(filters), under_inr: undefined, max_price_inr: kept?.max_price_inr }) : filters);

export const cap = (budget: number, f: SearchInput) =>
  Math.min(budget, f.max_price_inr ?? Infinity, f.under_inr === undefined ? Infinity : (Math.round(f.under_inr * 100) - 1) / 100);
export function binding(cart: Cart) {
  return { cart_id: cart.cart_id, revision: cart.revision, profile_revision: cart.profile_revision };
}
export function current(state: State, cart: Cart) {
  return state.bound?.cart_id === cart.cart_id && state.bound.revision === cart.revision &&
    state.bound.profile_revision === cart.profile_revision;
}
