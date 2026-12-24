import type { Cart, SearchInput } from '../contract.ts';
import { Problem } from '../errors.ts';
import { allergen } from '../catalog.ts';
import { normalize, toPaise } from '../units.ts';
import type { Gateway } from './client.ts';
import type { Choice, Match, Requirement } from './store.ts';
import { binding, cap } from './intent.ts';

// Resolve a label, never a partial match, before asking the planner to search that kitchen.
export async function resolveRestaurant(api: Gateway, cart: Cart, query: string, filters: SearchInput) {
  if (query.length > 128) return;
  const { exclude_allergens, veg_only, jain_only } = filters;
  const args = { query, exclude_allergens, veg_only, jain_only, limit: 50 };
  const ids = new Set<string>();
  let offset = 0;
  for (;;) {
    const page = await api.call('search_restaurants', { ...args, offset }, { bound: binding(cart) });
    for (const row of page.matches) {
      if (normalize(row.restaurant_name) === query) ids.add(row.restaurant_id);
    }
    if (page.next_offset === null) break;
    if (page.next_offset <= offset || page.next_offset >= page.total_matches) return;
    offset = page.next_offset;
  }
  return ids.size === 1 ? [...ids][0] : undefined;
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
    const candidates = parts.map(part => menu.filter(d => d.dish_name.toLowerCase().includes(part.name)));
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

// Only use MCP-returned facts. Read every page before ranking combinations or
// offering a verified change. An incomplete scan must never imply feasibility.
async function collect(api: Gateway, cart: Cart, args: SearchInput, parts: Requirement[] | undefined,
                       budget: number, full: boolean, diagnoseEmpty = false, rankByDish = false) {
  // Preserve price and ETA comparisons for broad searches. Restrict dish queries to dish labels.
  const guard = { bound: binding(cart), rankByDish, dishQuery: !!args.query, diagnoseEmpty, explainAllergens: diagnoseEmpty };
  let page = await api.call('search_restaurants', args, guard);
  const rows = [...page.matches];
  while (full && page.next_offset !== null) {
    if (!page.matches.length || page.next_offset !== rows.length || rows.length >= page.total_matches) {
      throw new Error('Incomplete catalog scan');
    }
    page = await api.call('search_restaurants', { ...args, offset: page.next_offset }, guard);
    rows.push(...page.matches);
  }
  return {
    choices: parts ? combinations(rows, parts, cap(budget, args)) : rows,
    nextOffset: page.next_offset,
    limited: page.coverage === 'limited_evidence',
  };
}

// Compare complete, eligible meals. Prefer changing fewer limits, then the smallest
// proportional change, using the catalog's stable ranking to break ties.
function distance(meal: Choice, args: SearchInput, budget: number) {
  const reasons: string[] = [];
  let gap = 0;
  const ceiling = cap(budget, args);
  if (meal.total_inr > ceiling) {
    reasons.push('budget');
    gap += (meal.total_inr - ceiling) / Math.max(1, ceiling);
  }
  if (args.max_eta_minutes !== undefined && meal.eta_minutes > args.max_eta_minutes) {
    reasons.push('delivery time');
    gap += (meal.eta_minutes - args.max_eta_minutes) / Math.max(1, args.max_eta_minutes);
  }
  const spice = Math.max(...(meal.items ?? [meal]).map(d =>
    Math.max((args.min_spice ?? 0) - d.spice_level, d.spice_level - (args.max_spice ?? 5))));
  if (spice > 0) {
    reasons.push('spice level');
    gap += spice / 5;
  }
  return { meal, reasons, gap };
}

function explain(error: unknown, budget: number, price: (n: number) => string, hi: boolean) {
  if (!(error instanceof Problem)) throw error;
  if (error.code === 'BUDGET_EXCEEDED') return hi ? 'Profile ke '+price(budget)+' budget mein matching meals nahi mile.' : 'Your profile budget of ' + price(budget) + ' blocks the matching meals.';
  if (error.code === 'DIET_CONFLICT') return hi ? 'Matching meals aapki diet mein allowed nahi hain.' : 'Your diet excludes the matching meals.';
  if (error.code === 'RESTAURANT_CLOSED') return hi ? 'Abhi matching kitchen band hai. Opening time par phir try karein.' : 'No matching open kitchen right now. Try again during opening hours.';
  if (error.code === 'ALLERGEN_CONFLICT') {
    const labels = allergen.array().nonempty().parse(error.details.conflicting_allergens);
    return hi ? 'Matching meals mein excluded allergen hai ('+labels.join(', ')+').' : 'Matching meals list an excluded allergen (' + labels.join(', ') + ').';
  }
  throw error;
}

export async function suggestions(api: Gateway, cart: Cart, args: SearchInput, parts: Requirement[] | undefined,
                                  budget: number, price: (amount: number) => string, rankByDish = false, hi = false) {
  const empty = (alternative: string) => ({ choices: [], limited: false, nextOffset: null, alternative });
  const result = await collect(api, cart, args, parts, budget, !!parts, false, rankByDish);
  if (result.choices.length || result.limited || args.offset) return { ...result, alternative: undefined };

  // Diagnostic reads never relax the profile, allergies, diet, kitchen or portion count.
  // No alternative becomes a selectable option until the user changes their request.
  const { under_inr, max_price_inr, max_eta_minutes, min_spice, max_spice, ...fixed } = args;
  const describe = (d: Choice) => (d.quantity > 1 ? d.quantity + ' × ' : '') + d.dish_name +
    (hi ? ' · '+d.restaurant_name+' · '+price(d.total_inr)+' · '+d.eta_minutes+' min' :
      ' from ' + d.restaurant_name + ' at ' + price(d.total_inr) + ' in ' + d.eta_minutes + ' min');
  let reason = '';
  try {
    const check = await collect(api, cart, { ...fixed, limit: 50 }, parts, budget, true, true);
    const closest = check.choices.map(d => distance(d, args, budget))
      .sort((a, b) => a.reasons.length - b.reasons.length || a.gap - b.gap)[0];
    if (closest) {
      const { meal, reasons } = closest;
      const spice = reasons.includes('spice level') ?
        ', spice ' + (meal.items ?? [meal]).map(d => d.spice_level + '/5').join(' and ') : '';
      const limits = new Intl.ListFormat('en').format(reasons);
      if(hi) return empty((limits ? 'Aapki '+limits+' limit mein match nahi mila. ' : '')+
        'Sabse kareeb option '+describe(meal)+spice+' hai. Kaunsi limit badlein?');
      const why = limits ? 'No match within your ' + limits + '. ' : '';
      return empty(why + 'The closest option is ' + describe(meal) + spice + '. Which limit would you like to change?');
    }
  } catch (error) {
    reason = explain(error, budget, price, hi);
  }
  if (parts) return empty(reason || (hi?'Profile ki limits mein ye combination nahi mila. Doosra try karein.':
    'No open kitchen offers the full combination within your profile limits. Try a different combination.'));
  if (args.query || args.cuisine) {
    const { query, cuisine, ...same } = args;
    const other = await collect(api, cart, { ...same, limit: 1 }, undefined, budget, false);
    const meal = other.choices[0];
    reason ||= hi?'Is naam ya cuisine ki dish nahi mili.':'No matching dish for that name or cuisine.';
    if (meal) reason += hi?' Aapki limits mein '+describe(meal)+' mil sakta hai.':' A different option that fits your limits is ' + describe(meal) + '.';
  }
  if (args.restaurant_id) return empty(reason + (hi?' Doosre kitchens ke liye “new search” bolein.':' Say “new search” to consider other restaurants.'));
  return empty(reason || (hi?'Abhi matching kitchen nahi mila. Doosra time ya dish try karein.':'No matching open kitchen right now. Try another time or a different dish.'));
}
