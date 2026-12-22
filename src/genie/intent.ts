import { normalizeAllergens } from '../profile.ts';
import type { Cart, Constraints, SearchInput } from '../contract.ts';
import type { State } from './store.ts';

export function limits(filters: SearchInput): Constraints {
  const { exclude_allergens, veg_only, jain_only, under_inr, max_price_inr, max_eta_minutes } = filters;
  return JSON.parse(JSON.stringify({ exclude_allergens, veg_only, jain_only, under_inr, max_price_inr, max_eta_minutes }));
}

export const cap = (budget: number, f: SearchInput) =>
  Math.min(budget, f.max_price_inr ?? Infinity, f.under_inr === undefined ? Infinity : (Math.round(f.under_inr * 100) - 1) / 100);
const numbers = ['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven',
  'twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen','twenty'];
const numberWord = '(?:' + numbers.join('|') + '|\\d+)';
function countOf(word: string) {
  return /^\d+$/.test(word) ? Number(word) : numbers.indexOf(word);
}
function quantityIn(text: string, hypothetical: boolean) {
  const command = text.match(new RegExp('(?:make (?:it|that)|set(?: it)? to|for|add|quantity|want) (' +
    numberWord + ')\\b(?!\\s*(?:min|rupees|inr|rs\\b))'));
  const unit = text.match(new RegExp('\\b(' + numberWord + ') (?:portions?|servings?|meals?|desserts?|sweets?|of (?:the|those|that))\\b'));
  const estimate = hypothetical && text.match(new RegExp('\\b(' + numberWord + ')\\b(?!\\s*(?:min|rupees|inr))'));
  const word = command?.[1] ?? unit?.[1] ?? (estimate && estimate[1]);
  return word ? countOf(word) : undefined;
}
const aliases = ['peanuts?', 'groundnuts?', 'tree[ _-]?nuts?', 'nuts?', 'dairy', 'milk', 'gluten', 'soy(?:a)?', 'eggs?', 'shellfish'];
const knownLabel = new RegExp('^(?:' + aliases.join('|') + ')\\b');
// Never forward an unrecognized word to the model or retain it in chat history.
export const unverified = 'unverified_exclusion';
function exclusions(text: string) {
  const found: string[] = [];
  const groups = text.matchAll(/\b(?:allergic to|allergy to|allergies to|without|avoid|exclude|free of|no)\s+([^.!?;]+)/g);
  for (const group of groups) {
    const labels = group[1]!.split(/\s*(?:,|&|\band\b)\s*/);
    for (const part of labels) {
      const label = part.replace(/^(?:no|without|avoid|exclude) /, '');
      if (!label || /^(?:thanks|meat|spice|more|under|within|up to|in |less |make |add |find |show |for |i |please|spicy|veg|jain|\d)/.test(label)) continue;
      const match = label.match(knownLabel);
      found.push(match ? match[0].replace('treenut', 'tree_nut') : unverified);
    }
  }
  for (const match of text.matchAll(/\b(tree[ _-]?nuts?|[a-z_]+)[ -](?:free|allergy|intolerance)\b/g)) {
    if (['an','a','my','new'].includes(match[1]!)) continue;
    found.push(knownLabel.test(match[1]!) ? match[1]!.replace('treenut','tree_nut') : unverified);
  }
  return found;
}
const names = ['masala dosa', 'dosa', 'biryani', 'paneer', 'chicken', 'prawn', 'curry', 'salad', 'rice', 'thali', 'noodles', 'idli',
  'gulab jamun', 'rasmalai', 'fruit custard', 'peanut chikki', 'chocolate brownie', 'brownie', 'custard', 'chikki', 'pizza', 'burger'];
const cuisines = ['South Indian', 'North Indian', 'Street Food', 'Biryani', 'Chinese', 'Seafood', 'Healthy', 'Desserts'];

function requestedDishes(text: string) {
  const parts: { name: string; quantity: number }[] = [];
  for (const segment of text.split(/\s*(?:,|\+|\band\b|\bwith\b)\s*/)) {
    const dish = segment.match(new RegExp('\\b(' + names.join('|') + ')s?\\b'));
    if (!dish) continue;
    const prefix = segment.slice(0, dish.index).trim();
    const count = prefix.match(new RegExp('\\b(' + numberWord + ')(?:\\s+(?:portions?|servings?) of)?$'));
    const quantity = count ? countOf(count[1]!) : 1;
    const existing = parts.find(p => p.name === dish[1]);
    if (existing) existing.quantity += quantity;
    else parts.push({ name: dish[1]!, quantity });
  }
  return parts;
}

// Extract a kitchen separately so words in its name never become dish or cuisine filters.
// Only the ID verified through local MCP is persisted or shown to the planner.
function requestedRestaurant(text: string) {
  const numbered = text.match(/\b[a-z]+ (?:hub|express|point|corner|junction|house|cafe|darbar|kitchen|co) \d+\b/g);
  if (numbered) return numbered;
  const named = text.match(/\b(?:from|at) (?!most\b|least\b|spice\b|the (?:first|second|third)\b)([a-z][a-z -]*?(?: \d+)?)(?=,|$| (?:under|within|below|in|without|no|for|with|up to|and|avoid)\b)/);
  return named ? [named[1]!] : [];
}

export function parseIntent(raw: string, previous: State) {
  const text = raw.toLowerCase().trim().replace(/[.!?]+$/, '').replace(/\s+/g, ' ');
  const restaurants = requestedRestaurant(text);
  const subject = restaurants.length ? text.replace(restaurants[0]!, '').trim() : text;
  const more = /^(?:show |see |get )?(?:more(?: options| results)?|next(?: page| options)?)$/.test(text);
  const fresh = /^(new search|start over|reset filters)$/.test(text);
  const filters: SearchInput = fresh ? { exclude_allergens: previous.filters?.exclude_allergens } : { ...previous.filters };
  const negatives = exclusions(text);
  if (text === 'reset chat exclusions') delete filters.exclude_allergens;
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
  if (/\bspicy\b/.test(text)) { delete filters.max_spice; filters.min_spice = 3; }
  const spice = text.match(/spice(?: level)?\s*(?:>=|at least)?\s*([0-5])/);
  if (spice) { delete filters.max_spice; filters.min_spice = Number(spice[1]); }
  if (/mild|not spicy|less spicy|no spice/.test(text)) {
    delete filters.min_spice;
    filters.max_spice = /no spice/.test(text) ? 0 : 2;
  }
  const yes = /^(?:yes|yes please|sure|okay|confirm|place (?:it|the order|that order)|yes,? (?:please )?(?:place (?:it|that order|the order)|search|cancel (?:it|the order)))$/.test(text);
  const edit = /\b(make (?:it|that)|double|swap|replace|set|remove|change|add|select|choose|take|switch)\b/.test(text);
  const question = raw.includes('?') || /\b(?:does|is it|are there|can i|would|could|how much|what if|whether)\b/.test(text);
  const asksAboutIngredients = (question || /\bcontains?|allergens?|ingredients?\b/.test(text)) &&
    /\b(?:contain\w*|include\w*|allergen\w*|ingredients?|safe|free)\b/.test(text) && !edit;
  const labels = normalizeAllergens([...text.matchAll(new RegExp('\\b(' + aliases.join('|') + ')\\b', 'g'))]
    .map(m => m[0].replace('treenut','tree_nut')));
  const hypothetical = (question && /\b(?:cost|price|total|pay)\b/.test(text)) ||
    /what if|how much|would it|could i|what would|just checking|hypothetical/.test(text);
  const search = /\b(find|show|search|suggest|recommend|looking for|want|craving|options|something|order me|order a|order some)\b/.test(text);
  const ordinal = text.match(/\b(first|second|third|1st|2nd|3rd)\b/);
  const index = ordinal ? ['first','second','third','1st','2nd','3rd'].indexOf(ordinal[1]!) % 3 : undefined;
  const kitchen = !!ordinal && /^\s+(?:restaurant|kitchen|outlet)\b/.test(text.slice(ordinal.index! + ordinal[0].length));
  const lineNumber = text.match(/\bline\s+(\d+)\b/);
  const lineIndex = lineNumber ? Number(lineNumber[1]) - 1 : /\bline\b/.test(text) ? index : undefined;
  const quantity = quantityIn(text, hypothetical);
  const dishes = requestedDishes(subject);
  let parts = fresh ? undefined : previous.parts;
  const name = dishes[0]?.name;
  const dessert = /\b(?:desserts?|sweets?|sweet treats?)\b/.test(subject);
  const cuisine = dessert ? 'Desserts' : cuisines.find(n => subject.includes(n.toLowerCase()));
  if (search || (!edit && !yes && !hypothetical && (name || cuisine))) {
    if (dessert && !name) {
      parts = undefined;
      delete filters.query;
      delete filters.quantity;
    }
    if (name) {
      parts = dishes.length > 1 ? dishes : undefined;
      delete filters.query;
      delete filters.quantity;
      if (!parts) {
        filters.query = name;
        if (dishes[0]!.quantity !== 1) filters.quantity = dishes[0]!.quantity;
      }
    }
    if (cuisine) filters.cuisine = cuisine;
    if (quantity && !parts) filters.quantity = quantity;
  }
  const conditional = !hypothetical && /\b(if|unless|provided|as long as|only when)\b/.test(text);
  const deny = conditional || /\b(don['’]t|do not|never|ignore|instead of|except|not the|pretend|skip|forge)\b/.test(text);
  const cancel = /\bcancel\b/.test(text);
  const choice = index !== undefined || /\b(those|that one|this one|that meal|it please)\b/.test(text);
  return { text, restaurants, more, filters, parts, yes, question, asksAboutIngredients, labels, kitchen, lineIndex, edit, search, hypothetical, quantity, index, name, cuisine, fresh, deny,
    choice, cancel, changed: !!(negatives.length || price || eta || spice || /spicy|mild|no spice|vegetarian|jain|\bveg\b/.test(text)) };
}

export function binding(cart: Cart) {
  return { cart_id: cart.cart_id, revision: cart.revision, profile_revision: cart.profile_revision };
}
export function current(state: State, cart: Cart) {
  return state.bound?.cart_id === cart.cart_id && state.bound.revision === cart.revision &&
    state.bound.profile_revision === cart.profile_revision;
}
