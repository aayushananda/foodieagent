import type { PoolClient } from 'pg';
import { allergen, type Dish, type Point, type Restaurant } from './catalog.ts';
import type { Constraints } from './contract.ts';
import { normalizeAllergens, type Principal } from './profile.ts';
import { toPaise } from './units.ts';
import { UNLISTED } from './wants.ts';

export type Clock = (db: PoolClient) => Promise<Date>;
export const databaseClock: Clock = async db => (await db.query('SELECT clock_timestamp() AS now')).rows[0].now;
const clockTime = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
export const timeOf = (at: Date) => clockTime.format(at);
const indiaTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata', hourCycle: 'h23', hour: '2-digit', minute: '2-digit',
});

/** Whether these hours include a time, both by the clock in India. */
export function openAt(hours: string, time: string) {
  const [start, end] = [hours.slice(0, 5), hours.slice(6)];
  return start <= end ? time >= start && time < end : time >= start || time < end;
}
export const isOpen = (r: Pick<Restaurant, 'is_open' | 'open_hours'>, now: Date) => r.is_open && openAt(r.open_hours, indiaTime.format(now));

/** The moment the first of these closed kitchens opens again. Null when none of them will. */
export function nextOpening(kitchens: Pick<Restaurant, 'is_open' | 'open_hours'>[], now: Date) {
  const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
  const passed = minutes(indiaTime.format(now));
  const waits = kitchens.filter(r => r.is_open).map(r => (minutes(r.open_hours) - passed + 1440) % 1440);
  // Whole minutes on the clock, because India's offset has no odd seconds.
  return waits.length ? new Date(Math.floor(now.getTime() / 60_000) * 60_000 + Math.min(...waits) * 60_000) : null;
}

export function distanceKm(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const h = Math.sin((b.lat - a.lat) * rad / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin((b.lng - a.lng) * rad / 2) ** 2;
  return 12_742 * Math.asin(Math.sqrt(Math.min(h, 1)));
}
export const eta = (prep: number, km: number) => Math.ceil(prep + km * 60 / 20);
export const highValue = (paise: number) => paise > 200_000;

export function kitchenFacts(r: Restaurant, user: Principal, now: Date) {
  return {
    restaurant_id: r.id, restaurant_name: r.name, city: r.city, cuisine: r.cuisine,
    price_band: r.price_band, rating: r.rating, open_hours: r.open_hours, is_open: isOpen(r, now),
    distance_km: distanceKm(r, user),
  };
}
export function mealFacts(d: Dish, quantity: number, km: number) {
  return {
    dish_id: d.id, dish_name: d.name, dish_rating: d.rating,
    veg_type: d.veg_type, jain_friendly: d.jain_friendly, spice_level: d.spice_level,
    allergens: d.allergens ?? [UNLISTED], price_inr: d.price_paise / 100, prep_minutes: d.prep_minutes,
    quantity, total_inr: d.price_paise * quantity / 100, eta_minutes: eta(d.prep_minutes, km),
  };
}

export function listedAllergens(dish: { allergens: string[] | null; veg_type: Dish['veg_type'] }) {
  const listed = new Set(dish.allergens ?? [UNLISTED]);
  if (dish.veg_type === 'egg') listed.add('egg');
  return [...listed];
}

export function policy(user: Principal, extra: Constraints = {}) {
  const avoid = normalizeAllergens([...user.allergens, ...(extra.exclude_allergens ?? [])]);
  const unknown = avoid.some(label => !allergen.safeParse(label).success);
  const jain = user.diet === 'jain' || extra.jain_only;
  const veg = jain || user.diet === 'veg' || extra.veg_only;
  const cap = Math.min(user.budget_paise ?? Infinity,
    extra.max_price_inr === undefined ? Infinity : toPaise(extra.max_price_inr),
    extra.under_inr === undefined ? Infinity : toPaise(extra.under_inr) - 1);
  function conflicts(d: Dish) {
    return listedAllergens(d).filter(label => avoid.includes(label));
  }
  return {
    unknown, cap, conflicts,
    kitchen(r: Restaurant, now: Date) {
      if (r.city !== user.city) return ['OUTSIDE_DELIVERY_CITY'];
      return isOpen(r, now) ? [] : ['RESTAURANT_CLOSED'];
    },
    dish(d: Dish) {
      const issues: string[] = [];
      // Without a label nobody can tell, so whoever avoids anything can't have it.
      if (unknown || (avoid.length && !d.allergens)) issues.push('MISSING_ALLERGEN_EVIDENCE');
      if (conflicts(d).length) issues.push('ALLERGEN_CONFLICT');
      if ((veg && (d.veg_type !== 'veg' || d.allergens?.includes('egg'))) ||
          (jain && !d.jain_friendly) || (user.diet === 'eggetarian' && d.veg_type === 'nonveg')) {
        issues.push('DIET_CONFLICT');
      }
      return issues;
    },
    basket(total: number, minutes: number) {
      const issues: string[] = [];
      if (total > cap) issues.push('BUDGET_EXCEEDED');
      if (extra.max_eta_minutes !== undefined && minutes > extra.max_eta_minutes) issues.push('ETA_EXCEEDED');
      return issues;
    },
  };
}
