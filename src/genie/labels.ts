import type { Cart } from '../contract.ts';
import { listedAllergens } from '../policy.ts';
import { Problem } from '../errors.ts';
import { binding } from './intent.ts';
import type { Gateway } from './client.ts';
import type { Choice } from './store.ts';

type Meal = Pick<Choice, 'allergens' | 'veg_type' | 'dish_name' | 'dish_id'>;
export function blocked(meals: Meal[], avoid: string[]) {
  const listed = new Set<string>(meals.flatMap(listedAllergens));
  return avoid.filter(label => listed.has(label));
}

// Resolve references against what the user actually saw, including individual combo items.
// Menu reads can still verify labels when the new restriction hides the dish from search.
export async function answerLabels(api: Gateway, cart: Cart, choices: Choice[], labels: string[],
                                   text: string, name?: string, index?: number) {
  const shown = choices.flatMap(choice => choice.items ?? [choice]);
  const available = [...shown, ...cart.lines];
  const named = available.filter(d => text.includes(d.dish_name.toLowerCase().replace(/\s*\([^)]*\)$/, '')));
  const selection = choices[index ?? -1];
  let items: Meal[] = [];
  if (index !== undefined) items = selection?.items ?? (selection ? [selection] : []);
  else if (named.length) items = named;
  else if (name) items = available.filter(d => d.dish_name.toLowerCase().includes(name));
  else if (cart.lines.length) items = cart.lines;
  else if (choices.length === 1) items = shown;

  if (items.length) {
    const ids = new Set(items.map(d => d.dish_id));
    const kitchens = new Set(shown.filter(d => ids.has(d.dish_id)).map(d => d.restaurant_id));
    const fresh = new Map<string, Meal>(cart.lines.map(d => [d.dish_id, d]));
    for (const restaurant_id of kitchens) {
      const menu = await api.call('get_menu', { restaurant_id }, { bound: binding(cart) });
      for (const dish of menu.dishes) fresh.set(dish.dish_id, dish);
    }
    items = [...fresh.values()].filter(d => ids.has(d.dish_id));
    if (items.length !== ids.size) return 'I couldn’t verify all those labels. Please refresh the options.';
    // Keep the card consistent with the answer without renumbering it or changing its price.
    for (const meal of shown) {
      const current = fresh.get(meal.dish_id);
      if (current) {
        meal.allergens = current.allergens;
        meal.veg_type = current.veg_type;
      }
    }
    for (const option of choices) {
      if (option.items) option.allergens = [...new Set(option.items.flatMap(d => d.allergens))];
    }
  } else if (name && index === undefined) {
    try {
      const page = await api.call('search_restaurants', { query: name, limit: 50 },
        { bound: binding(cart), dishQuery: true, explainAllergens: true });
      if (page.next_offset === null) items = page.matches;
    } catch (error) {
      if (!(error instanceof Problem && error.code === 'ALLERGEN_CONFLICT')) throw error;
      const conflicts = error.details.conflicting_allergens;
      const found = labels.filter(label => Array.isArray(conflicts) && conflicts.includes(label));
      if (found.length) return 'Matching catalog labels list ' + found.join(', ') + '. Cross-contact is unknown.';
    }
  }
  if (!items.length) return 'Which displayed meal should I check?';
  const recorded = new Set<string>(items.flatMap(listedAllergens));
  const answer = labels.length ? labels.map(label => label + (recorded.has(label) ?
    ' is listed' : ' is not listed')).join(', ') : 'Recorded allergens include ' + ([...recorded].join(', ') || 'none in the record');
  return (items.length === 1 ? items[0]!.dish_name : 'Across the matching meals') + ' — ' + answer +
    '. These are catalog labels only. Ingredients and cross-contact cannot be guaranteed.';
}
