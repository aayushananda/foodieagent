import type { Cart, SearchInput } from '../contract.ts';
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
                       budget: number, full: boolean) {
  // Preserve price and ETA comparisons for broad searches. Restrict dish queries to dish labels.
  const specific = !!(args.query || args.restaurant_id || args.cuisine || args.exclude_allergens?.length);
  const guard = { bound: binding(cart), dishQuery: !!args.query, explainAllergens: specific && !full };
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

export async function suggestions(api: Gateway, cart: Cart, args: SearchInput, parts: Requirement[] | undefined,
                                  budget: number, price: (amount: number) => string) {
  const result = await collect(api, cart, args, parts, budget, !!parts);
  if (result.choices.length || result.limited || args.offset) return { ...result, alternative: undefined };
  // Counterfactual reads do not change active filters, displayed options or approval.
  if (cap(budget, args) < budget) {
    const { under_inr, max_price_inr, ...same } = args;
    const check = await collect(api, cart, { ...same, limit: 50 }, parts, budget, true);
    const cheapest = check.choices.sort((a,b) => a.total_inr - b.total_inr)[0];
    if (cheapest) return { ...result, alternative: 'Nothing fits the current cap. The lowest matching total is ' +
      price(cheapest.total_inr) + ' at ' + cheapest.eta_minutes + ' min. State a new cap to change it.' };
  }
  if (args.max_eta_minutes !== undefined) {
    const { max_eta_minutes, ...same } = args;
    const check = await collect(api, cart, { ...same, limit: 50 }, parts, budget, true);
    const fastest = check.choices.sort((a,b) => a.eta_minutes - b.eta_minutes)[0];
    if (fastest) return { ...result, alternative: 'Nothing fits the current deadline. The fastest match would take ' +
      fastest.eta_minutes + ' min at ' + price(fastest.total_inr) + '. State a new time limit to change it.' };
  }
  return { ...result, alternative: undefined };
}
