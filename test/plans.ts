import type { Commerce } from '../src/commerce.ts';
import type { SearchInput, SearchOutput } from '../src/contract.ts';

/** A search as the plan of a model that has heard everything right. `lifts` is a limit that no longer counts, such as "any price". */
export function planOf(s: SearchInput, lifts?: string) {
  const sorts: Record<string, [string, string]> = { total_inr: ['price', 'least'], dish_rating: ['rating', 'most'], eta_minutes: ['minutes', 'least'], distance_km: ['km', 'least'], spice_level: ['spice', 'least'] };
  const bounds = (name: string, { at_least, at_most, over, under }: { at_least?: number; at_most?: number; over?: number; under?: number } = {}) => (at_least !== undefined && at_most !== undefined ? [`${name} ${at_least}-${at_most}`]
    : ([['>=', at_least], ['<=', at_most], ['>', over], ['<', under]] as const).flatMap(([sign, n]) => (n === undefined ? [] : [name + sign + n])));
  const limits = [
    ...bounds('price', { under: s.under_inr, at_most: s.max_price_inr, ...s.ranges?.total_inr }), ...bounds('minutes', { at_most: s.max_eta_minutes, ...s.ranges?.eta_minutes }), ...bounds('km', s.ranges?.distance_km),
    ...bounds('spice', { at_least: s.min_spice, at_most: s.max_spice, ...s.ranges?.spice_level }), ...bounds('rating', { at_least: s.min_dish_rating, ...s.ranges?.dish_rating }), ...(lifts ? [lifts] : []),
  ];
  const [by, first] = sorts[s.sort_by ?? ''] ?? [];
  const without = [...s.exclude_allergens ?? [], ...s.without ?? []];
  return { name: 'find' as const, args: {
    with: [...(s.query ? [s.query] : []), ...(s.cuisine ? [s.cuisine.toLowerCase()] : []), ...s.with ?? [], ...(s.veg_only ? ['veg'] : []), ...(s.jain_only ? ['jain'] : [])],
    ...(s.with_any && { any: s.with_any }), ...(without.length && { without }), ...(limits.length && { limits }), ...(s.open_at && { open_at: s.open_at }),
    ...(by && { sort: `${s.sort_order === 'desc' ? 'most' : s.sort_order === 'asc' ? 'least' : first} ${by}` }), ...(s.quantity && s.quantity > 1 && { count: s.quantity }),
  } };
}
/** Every dish that the exact search finds, page by page. */
export async function everything(shop: Commerce, owner: string, search: SearchInput): Promise<Set<string>> {
  const found = new Set<string>();
  for (let offset: number | null = 0; offset !== null;) {
    const page = (await shop.execute('search_restaurants', owner, { ...search, limit: 50, offset })) as SearchOutput;
    page.matches.forEach(match => found.add(match.dish_id));
    offset = page.next_offset;
  }
  return found;
}
