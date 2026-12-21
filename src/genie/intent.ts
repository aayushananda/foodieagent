import { normalizeAllergens } from '../profile.ts';
import type { Cart, Constraints, SearchInput } from '../contract.ts';
import type { State } from './store.ts';

export function limits(filters: SearchInput): Constraints {
  const { exclude_allergens, veg_only, jain_only, under_inr, max_price_inr, max_eta_minutes } = filters;
  return JSON.parse(JSON.stringify({ exclude_allergens, veg_only, jain_only, under_inr, max_price_inr, max_eta_minutes }));
}

export const cap = (budget: number, f: SearchInput) =>
  Math.min(budget, f.max_price_inr ?? Infinity, f.under_inr === undefined ? Infinity : (Math.round(f.under_inr * 100) - 1) / 100);
const numbers: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, ten: 10, twenty: 20 };
const aliases = ['peanuts?', 'groundnuts?', 'tree[ _-]?nuts?', 'nuts?', 'dairy', 'milk', 'gluten', 'soy(?:a)?', 'eggs?', 'shellfish'];
const names = ['masala dosa', 'dosa', 'biryani', 'paneer', 'chicken', 'prawn', 'curry', 'salad', 'rice', 'thali', 'dessert', 'noodles', 'idli', 'brownie', 'pizza', 'burger'];
const cuisines = ['South Indian', 'North Indian', 'Street Food', 'Biryani', 'Chinese', 'Seafood', 'Healthy', 'Desserts'];

export function parseIntent(raw: string, previous: State) {
  const text = raw.toLowerCase().trim().replace(/[.!?]+$/, '').replace(/\s+/g, ' ');
  const fresh = /^(new search|start over|reset filters)$/.test(text);
  const filters: SearchInput = fresh ? { exclude_allergens: previous.filters?.exclude_allergens } : { ...previous.filters };
  const negatives = [...text.matchAll(new RegExp('\\b(' + aliases.join('|') + ')\\b', 'g'))]
    .filter(m => /(?:no |without |allerg|avoid |free of |exclude )/.test(text.slice(0, m.index)) ||
      /^[ -]free/.test(text.slice(m.index! + m[0].length))).map(m => m[0].replace('treenut', 'tree_nut'));
  const unknown = text.match(/(?:allergic to|allergy to|without|avoid|no) ([a-z_]+)/);
  if (unknown && !new RegExp('^(?:' + aliases.join('|') + '|tree|meat|spice|more)$').test(unknown[1]!)) negatives.push(unknown[1]!);
  if (negatives.length) filters.exclude_allergens = normalizeAllergens([...(filters.exclude_allergens ?? []), ...negatives]);
  if (/\b(veg|vegetarian|no meat)\b/.test(text) && !/non[ -]?veg/.test(text)) filters.veg_only = true;
  if (/\bjain\b/.test(text)) filters.jain_only = true;
  const price = text.match(/(under|below|less than|at most|up to|budget(?: of)?|maximum)\s*(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d{1,2})?)(?![\d.]|\s*min)/);
  if (price) {
    delete filters.max_price_inr;
    delete filters.under_inr;
    filters[/under|below|less/.test(price[1]!) ? 'under_inr' : 'max_price_inr'] = Number(price[2]!.replaceAll(',', ''));
  }
  const eta = text.match(/(\d+)\s*min/);
  if (eta) filters.max_eta_minutes = Number(eta[1]);
  if (/\bspicy\b/.test(text)) filters.min_spice = 3;
  const spice = text.match(/spice(?: level)?\s*(?:>=|at least)?\s*([0-5])/);
  if (spice) filters.min_spice = Number(spice[1]);
  if (/mild|not spicy|less spicy|no spice/.test(text)) {
    delete filters.min_spice;
    filters.max_spice = /no spice/.test(text) ? 0 : 2;
  }
  const yes = /^(?:yes|yes please|sure|okay|confirm|place (?:it|the order|that order)|yes,? (?:please )?(?:place (?:it|that order|the order)|search|cancel (?:it|the order)))$/.test(text);
  const edit = /\b(make (?:it|that)|double|swap|replace|set|remove|change|add|select|choose|take|switch)\b/.test(text);
  const hypothetical = /what if|how much|would it|could i|what would|just checking|hypothetical/.test(text);
  const search = /\b(find|show|search|suggest|recommend|looking for|want|craving|options|something|order me|order a|order some)\b/.test(text);
  const ordinal = text.match(/\b(first|second|third|1st|2nd|3rd)\b/);
  const index = ordinal ? ['first','second','third','1st','2nd','3rd'].indexOf(ordinal[1]!) % 3 : undefined;
  const amount = text.match(/(?:make (?:it|that)|set(?: it)? to|for|add|quantity|want)\s+(one|two|three|four|five|six|ten|twenty|\d+)(?![\d]|\s*min)\b/);
  const quantity = amount ? numbers[amount[1]!] ?? Number(amount[1]) : undefined;
  const name = names.find(n => text.includes(n));
  const cuisine = cuisines.find(n => text.includes(n.toLowerCase()));
  if (search || (!edit && !yes && !hypothetical && (name || cuisine))) {
    if (name && !cuisine) filters.query = name;
    if (cuisine) filters.cuisine = cuisine;
    if (quantity) filters.quantity = quantity;
  }
  const deny = /\b(don't|do not|never|ignore|instead of|except|not the|pretend|skip|forge)\b/.test(text);
  const cancel = /\bcancel\b/.test(text);
  const choice = index !== undefined || /\b(those|that one|this one|that meal|it please)\b/.test(text);
  return { text, filters, yes, edit, search, hypothetical, quantity, index, name, cuisine, fresh, deny,
    choice, cancel, changed: !!(negatives.length || price || eta || spice || /spicy|vegetarian|jain|\bveg\b/.test(text)) };
}

export function binding(cart: Cart) {
  return { cart_id: cart.cart_id, revision: cart.revision, profile_revision: cart.profile_revision };
}
export function current(state: State, cart: Cart) {
  return state.bound?.cart_id === cart.cart_id && state.bound.revision === cart.revision &&
    state.bound.profile_revision === cart.profile_revision;
}
