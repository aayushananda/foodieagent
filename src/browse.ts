import type { Guard } from './authority.ts';
import type { PoolClient } from 'pg';
import type { Dish, Restaurant } from './catalog.ts';
import { type SearchInput, type SearchOutput } from './contract.ts';
import { Problem } from './errors.ts';
import { isOpen, kitchenFacts, listedAllergens, mealFacts, policy, type Clock } from './policy.ts';
import type { Principal } from './profile.ts';
import { normalize } from './units.ts';

export type Row = { r: Restaurant; d: Dish };

export async function cityDishes(db: PoolClient, city: string) {
  const { rows } = await db.query<Row>(`
    SELECT row_to_json(r) AS r, row_to_json(d) AS d FROM restaurants r
    JOIN dishes d ON d.restaurant_id=r.id WHERE r.city=$1`, [city]);
  return rows;
}

export async function search(db: PoolClient, clock: Clock, user: Principal, input: SearchInput, guard: Guard = {}) {
  return qualify(await cityDishes(db, user.city), user, input, await clock(db), guard);
}

export function qualify(rows: Row[], user: Principal, input: SearchInput, now: Date, guard: Guard = {}) {
  const rules = policy(user, input);
  const conflicts = new Set<string>();
  const blockers = new Set<string>();
  const catalog: SearchOutput['catalog'] = guard.catalog ? {
    local_time: new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(now),
    kitchens: [], labels: [],
  } : undefined;
  const seen = new Set<string>();
  const matches: SearchOutput['matches'] = [];
  const quantity = input.quantity ?? 1;
  const query = normalize(input.query ?? '');
  for (const { r, d } of rows) {
    if (input.city && normalize(r.city) !== normalize(input.city)) continue;
    if (input.restaurant_id && r.id !== input.restaurant_id) continue;
    if (catalog) {
      if (!seen.has(r.id)) {
        seen.add(r.id);
        catalog.kitchens.push({ restaurant_id: r.id, restaurant_name: r.name, open_hours: r.open_hours,
          enabled: r.is_open, is_open: isOpen(r, now) });
      }
      if (query && normalize(d.name).includes(query)) {
        catalog.labels.push({ dish_name: d.name, allergens: listedAllergens(d), price_inr: d.price_paise / 100,
          restaurant_id: r.id });
      }
    }
    if (input.cuisine && normalize(input.cuisine) !== normalize(r.cuisine)) continue;
    if (query && !normalize(d.name).includes(query) && (guard.dishQuery || !normalize(r.name).includes(query))) continue;
    if (r.rating < (input.min_rating ?? 0) || d.rating < (input.min_dish_rating ?? 0)) continue;
    if (d.spice_level < (input.min_spice ?? 0) || d.spice_level > (input.max_spice ?? 5)) continue;
    if (rules.kitchen(r, now).length) {
      blockers.add('RESTAURANT_CLOSED');
      continue;
    }
    const issues = rules.dish(d);
    if (issues.length && !(guard.explainAllergens && issues.length === 1 && issues[0] === 'ALLERGEN_CONFLICT')) {
      if (issues.includes('DIET_CONFLICT')) blockers.add('DIET_CONFLICT');
      continue;
    }
    const kitchen = kitchenFacts(r, user, now);
    const meal = mealFacts(d, quantity, kitchen.distance_km);
    const basket = rules.basket(d.price_paise * quantity, meal.eta_minutes);
    if (basket.length) {
      if (!issues.length && basket.includes('BUDGET_EXCEEDED')) blockers.add('BUDGET_EXCEEDED');
      continue;
    }
    // Only attribute a miss to an allergen after every other requested filter passed.
    if (issues.length) {
      for (const label of rules.conflicts(d)) conflicts.add(label);
      continue;
    }
    matches.push({ ...kitchen, ...meal });
  }
  if (!matches.length && conflicts.size) {
    throw new Problem('ALLERGEN_CONFLICT', 'Excluded labels on otherwise matching meals.', 409,
      { conflicting_allergens: [...conflicts].sort() });
  }
  if (guard.diagnoseEmpty && !matches.length && !rules.unknown) {
    for (const issue of ['BUDGET_EXCEEDED', 'DIET_CONFLICT', 'RESTAURANT_CLOSED']) {
      if (blockers.has(issue)) throw new Problem(issue, 'No eligible matching dish.');
    }
  }
  // Private Genie suggestions rank dishes before pagination. The public
  // search keeps its established restaurant ranking and argument schema.
  matches.sort((a, b) => (guard.rankByDish ? b.dish_rating - a.dish_rating : 0) || b.rating - a.rating || a.eta_minutes - b.eta_minutes ||
    a.total_inr - b.total_inr || a.dish_id.localeCompare(b.dish_id, 'en'));
  const offset = input.offset ?? 0;
  const end = offset + (input.limit ?? 10);
  return {
    currency: 'INR', coverage: rules.unknown ? 'limited_evidence' :
      (offset > 0 || end < matches.length ? 'partial' : 'complete'),
    total_matches: matches.length, next_offset: end < matches.length ? end : null,
    matches: matches.slice(offset, end), ...(catalog && { catalog }),
  };
}

export async function menu(db: PoolClient, clock: Clock, user: Principal, restaurantId: string) {
  const { rows } = await db.query<Row>(`
    SELECT row_to_json(r) AS r, row_to_json(d) AS d FROM restaurants r
    JOIN dishes d ON d.restaurant_id=r.id WHERE r.id=$1 ORDER BY d.id`, [restaurantId]);
  const r = rows[0]?.r;
  if (!r) throw new Problem('RESTAURANT_NOT_FOUND', 'Unknown restaurant.', 404);
  const now = await clock(db);
  const rules = policy(user);
  const kitchen = kitchenFacts(r, user, now);
  const dishes = rows.map(({ d }) => {
    const meal = mealFacts(d, 1, kitchen.distance_km);
    const issues = [...rules.kitchen(r, now), ...rules.dish(d), ...rules.basket(d.price_paise, meal.eta_minutes)];
    return { ...meal, eligible: issues.length === 0, issues };
  });
  return { ...kitchen, currency: 'INR', dishes };
}
