import type { PoolClient } from 'pg';
import { cityDishes, menu, qualify, type Row } from '../browse.ts';
import type { SearchOutput } from '../contract.ts';
import { isOpen, kitchenFacts, mealFacts, nextOpening, type Clock } from '../policy.ts';
import { stricter, type Principal } from '../profile.ts';
import { normalize } from '../units.ts';
import { asked, plate, searchArgs, spicy, sweets, type Limits, type Topic } from './shapes.ts';

type Match = SearchOutput['matches'][number];
const seats = 6;
/** The most dishes in one answer. */
export const most = 30;
const kind = (d: Match) => d.dish_name.replace(/\s*\([^)]*\)$/, '');
const quickest = (a: Match, b: Match) => a.eta_minutes - b.eta_minutes || b.dish_rating - a.dish_rating ||
  a.total_inr - b.total_inr || a.dish_id.localeCompare(b.dish_id, 'en');

// Fill one table after another from a sorted queue. No table has the same dish twice, or more than two from one
// kitchen, unless nothing else is left. The first in the queue always comes first.
function seat(queue: Match[], count: number, started: Match[] = []) {
  const left = [...queue];
  const all = [...started];
  while (left.length && all.length < count) {
    const table = all.splice(all.length - all.length % seats);
    const fresh = (d: Match) => !table.some(t => kind(t) === kind(d));
    const spread = (d: Match) => table.filter(t => t.restaurant_id === d.restaurant_id).length < 2;
    for (const suits of [(d: Match) => fresh(d) && spread(d), fresh, () => true]) {
      for (let i = 0; i < left.length && table.length < seats;) {
        if (suits(left[i]!)) table.push(...left.splice(i, 1));
        else i++;
      }
    }
    all.push(...table);
  }
  return all;
}

export function facts({ r, d }: Row, user: Principal, now: Date, quantity = 1): Match {
  const kitchen = kitchenFacts(r, user, now);
  return { ...kitchen, ...mealFacts(d, quantity, kitchen.distance_km) };
}

export type Want = {
  limits: Limits; topic?: Topic; kitchen?: string; offset?: number;
  /** Dishes that must be on the first table, and dishes that must not come back. */
  first?: string[]; skip?: string[];
};

/**
 * Chooses the dishes for the table with the same rules as search_restaurants. When fewer than six fit, the nearest others
 * fill the table. Those may break the price, the time or the taste, but never the diet or an allergy.
 */
export async function lay(db: PoolClient, clock: Clock, user: Principal, want: Want) {
  const { limits, topic = {}, offset = 0, first = [], skip = [] } = want;
  const now = await clock(db);
  if (want.kitchen) {
    const { dishes, ...kitchen } = await menu(db, clock, user, want.kitchen);
    const opens = kitchen.is_open ? null : nextOpening([{ is_open: true, open_hours: kitchen.open_hours }], now);
    // What they asked for by name comes first. The page puts the rest of the menu in order, because it depends on the limits.
    const asked = (dish: { dish_id: string; dish_name: string }) => first.includes(dish.dish_id) ||
      (!!topic.query && !skip.includes(dish.dish_id) && normalize(dish.dish_name).includes(normalize(topic.query)));
    const front = dishes.filter(asked).sort((a, b) => Number(first.includes(b.dish_id)) - Number(first.includes(a.dish_id)));
    return {
      dishes: [...front, ...dishes.filter(dish => !front.includes(dish))].map(dish => plate({ ...kitchen, ...dish })),
      fixed: front.length, kitchen: { id: kitchen.restaurant_id, name: kitchen.restaurant_name },
      topic, checked: dishes.length, next: null, closed: !kitchen.is_open, opens: opens?.toISOString() ?? null,
    };
  }
  const rows = await cityDishes(db, user.city);
  const kitchens = [...new Map(rows.map(({ r }) => [r.id, r])).values()];
  // At night nothing can be ordered, but people can still look at what there will be when the kitchens open.
  const closed = !kitchens.some(r => isOpen(r, now));
  const opens = closed ? nextOpening(kitchens, now) : null;
  const at = opens ?? now;
  const shopper = stricter(user, asked(limits));
  const names = topic.parts?.map(part => normalize(part.name));
  const about = names ? rows.filter(({ d }) => names.some(name => normalize(d.name).includes(name))) : rows;
  const find = (l: Limits, who: Principal, quantity?: number) =>
    qualify(about, who, { ...searchArgs(l, { ...topic, quantity }), limit: Infinity }, at).matches;

  const fits = find(limits, shopper, topic.quantity).sort(quickest);
  const near = find({ ...limits, price: null, minutes: null, taste: null }, { ...shopper, budget_paise: null });
  // Nothing goes by that name, so show what there is and leave the name out from here on.
  if (!near.length && Object.keys(topic).length) return lay(db, clock, user, { ...want, topic: {} });

  const price = Math.min(limits.price ?? Infinity, (user.budget_paise ?? Infinity) / 100);
  const wrong = { spicy: (d: Match) => d.spice_level < spicy, sweet: (d: Match) => d.cuisine !== sweets };
  const far = (d: Match) => (d.price_inr > price ? (d.price_inr - price) / 60 + 1 : 0) +
    (d.eta_minutes > (limits.minutes ?? Infinity) ? (d.eta_minutes - limits.minutes!) / 6 + 1 : 0) +
    (limits.taste && wrong[limits.taste](d) ? 6 : 0);
  const leading = first.flatMap(id => rows.filter(({ d }) => d.id === id).map(row => facts(row, user, at)));
  const used = new Set([...leading.map(d => d.dish_id), ...skip]);
  const queue = fits.filter(d => !used.has(d.dish_id));
  let chosen = seat(queue, offset + most, leading);
  if (chosen.length === leading.length + queue.length && (chosen.length % seats || !chosen.length)) {
    const taken = new Set([...skip, ...[...chosen, ...fits].map(d => d.dish_id)]);
    const others = near.filter(d => !taken.has(d.dish_id)).sort((a, b) => far(a) - far(b) || quickest(a, b));
    chosen = seat(others, chosen.length + seats - chosen.length % seats, chosen);
  }
  const page = chosen.slice(offset, offset + most);
  return {
    // `fixed` is how many dishes at the front already stand where they should.
    dishes: page.map(plate), fixed: page.length, kitchen: null, topic, checked: rows.length,
    next: leading.length + queue.length > offset + most ? offset + most : null,
    closed, opens: opens?.toISOString() ?? null,
  };
}
export type Laid = Awaited<ReturnType<typeof lay>>;
