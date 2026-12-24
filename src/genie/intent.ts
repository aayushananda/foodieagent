import type { Cart, Constraints, SearchInput } from '../contract.ts';
import type { State } from './store.ts';

export function limits(filters: SearchInput): Constraints {
  const { exclude_allergens, veg_only, jain_only, under_inr, max_price_inr, max_eta_minutes } = filters;
  return JSON.parse(JSON.stringify({ exclude_allergens, veg_only, jain_only, under_inr, max_price_inr, max_eta_minutes }));
}

export const cap = (budget: number, f: SearchInput) =>
  Math.min(budget, f.max_price_inr ?? Infinity, f.under_inr === undefined ? Infinity : (Math.round(f.under_inr * 100) - 1) / 100);
export function binding(cart: Cart) {
  return { cart_id: cart.cart_id, revision: cart.revision, profile_revision: cart.profile_revision };
}
export function current(state: State, cart: Cart) {
  return state.bound?.cart_id === cart.cart_id && state.bound.revision === cart.revision &&
    state.bound.profile_revision === cart.profile_revision;
}
