import type { Pool } from 'pg';
import type { Principal } from './identity.ts';
import { searchOutput, type SearchInput, type SearchOutput } from './contract.ts';
import { normalize, toPaise } from './units.ts';

type Match = SearchOutput['matches'][number];
type Labels = Match['labels'];
type Hours = { always_open: boolean; opens_at: string | null; closes_at: string | null };
export type Candidate = Hours & Labels & Pick<Match,
  'restaurant_id' | 'restaurant_name' | 'city' | 'rating' | 'dish_id' |
  'dish_name' | 'cuisine' | 'prep_minutes'
> & { price_paise: number; distance_m: number; available: boolean; local_time: string };

export function isOpen(hours: Hours, time: string) {
  if (hours.always_open) return true;
  const { opens_at: start, closes_at: end } = hours;
  if (!start || !end) return false;
  // PostgreSQL time fields and local_time use the same zero-padded 24-hour format.
  return start <= end ? time >= start && time < end : time >= start || time < end;
}

function eligibility(row: Labels, user: Principal, vegOnly: boolean) {
  const veg = vegOnly || user.diet === 'veg' || user.diet === 'jain';
  if (veg && row.diet !== null && row.diet !== 'veg') return 'excluded';
  if (user.diet === 'eggetarian' && row.diet === 'nonveg') return 'excluded';
  if (user.diet === 'jain' && row.jain === false) return 'excluded';
  let unknown = (!row.diet && (veg || user.diet === 'eggetarian'))
    || (user.diet === 'jain' && row.jain === null);
  const contains = row.contains.map(normalize);
  const free = row.free_from.map(normalize);
  for (const allergen of user.allergens.map(normalize)) {
    if (contains.includes(allergen) && !free.includes(allergen)) return 'excluded';
    if (contains.includes(allergen) || !free.includes(allergen)) unknown = true;
  }
  return unknown ? 'unknown' : 'eligible';
}

export function qualify(rows: Candidate[], user: Principal, input: SearchInput): SearchOutput {
  const matches: Match[] = [];
  let limited = false;
  const cap = Math.min(user.budget_paise,
    input.max_price_inr === undefined ? Infinity : toPaise(input.max_price_inr),
    input.under_inr === undefined ? Infinity : toPaise(input.under_inr) - 1);
  for (const row of rows) {
    if (row.city !== user.city || (input.city && normalize(row.city) !== normalize(input.city))) continue;
    if (!row.available || !isOpen(row, row.local_time)) continue;
    if (row.rating < (input.min_rating ?? 0) || row.price_paise > cap) continue;
    if (input.cuisine && normalize(input.cuisine) !== normalize(row.cuisine)) continue;
    const eta = Math.ceil(row.prep_minutes + row.distance_m * 60 / 20_000);
    if (input.max_eta_minutes !== undefined && eta > input.max_eta_minutes) continue;
    const status = eligibility(row, user, input.veg_only ?? false);
    if (status === 'unknown') limited = true;
    if (status !== 'eligible') continue;
    const price = row.price_paise / 100;
    matches.push({
      restaurant_id: row.restaurant_id, restaurant_name: row.restaurant_name,
      city: row.city, rating: row.rating,
      dish_id: row.dish_id, dish_name: row.dish_name, cuisine: row.cuisine,
      labels: { diet: row.diet, jain: row.jain, contains: row.contains, free_from: row.free_from },
      price_inr: price, total_inr: price, prep_minutes: row.prep_minutes,
      distance_km: row.distance_m / 1000, eta_minutes: eta,
    });
  }
  matches.sort((a, b) => b.rating - a.rating || a.eta_minutes - b.eta_minutes ||
    a.total_inr - b.total_inr || a.dish_id.localeCompare(b.dish_id, 'en'));
  return searchOutput.parse({
    source: 'synthetic', currency: 'INR', coverage: limited ? 'limited_evidence' : 'complete', matches,
  });
}

export class Commerce {
  readonly db: Pool;
  constructor(db: Pool) {
    this.db = db;
  }

  async searchRestaurants(user: Principal, input: SearchInput) {
    const { rows } = await this.db.query<Candidate>(`
      SELECT r.id AS restaurant_id, r.name AS restaurant_name, r.city, r.rating,
             r.distance_m, r.always_open, r.opens_at, r.closes_at,
             (statement_timestamp() AT TIME ZONE 'Asia/Kolkata')::time::text AS local_time,
             d.id AS dish_id, d.name AS dish_name, d.cuisine, d.price_paise,
             d.prep_minutes, d.available, d.diet, d.jain, d.contains, d.free_from
      FROM restaurants r JOIN dishes d ON d.restaurant_id = r.id
      WHERE r.city = $1`, [user.city]);
    return qualify(rows, user, input);
  }
}
