import type { PoolClient } from 'pg';
import { cityDishes, menu, nearest, nothingFits, quickest, sift, type Row } from '../browse.ts';
import type { Together } from '../authority.ts';
import { evaluate, readBasket } from '../cart.ts';
import type { Restaurant } from '../catalog.ts';
import type { SearchOutput } from '../contract.ts';
import { inCourses, sameKind } from '../course.ts';
import { isOpen, kitchenFacts, mealFacts, nextOpening, type Clock } from '../policy.ts';
import { stricter, type Principal } from '../profile.ts';
import type { Why } from '../why.ts';
import type { Numbers } from '../genie/store.ts';
import { inOrder, searchArgs, sortOf } from '../wants.ts';
import { asked, plate, type Limits, type Plate, type Topic } from './shapes.ts';

type Match = SearchOutput['matches'][number];
const seats = 6;
/** The most dishes in one answer. */
export const most = 30;
const kind = (d: Match) => d.dish_name.replace(/\s*\([^)]*\)$/, '');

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
  limits: Limits; topic?: Topic; kitchen?: string;
  /** Dishes that must be on the first table if they fit, and dishes they have had in front of them already. */
  first?: string[]; skip?: string[];
  /** They write Hinglish. */
  hi?: boolean;
  /** They want to know what goes with these. None of them comes again. */
  beside?: string[];
  /** The line on the order that makes way for what they are looking for. */
  swap?: string;
  /** Numbers that only compare dishes. What doesn't keep to them is no answer, and no lid has a word for it. */
  passing?: Numbers;
};
/** Why none of these can be ordered, and the one thing that would help. */
export type Reason = {
  says: string;
  change: Why['change'];
  /** A dish that comes near to what no open kitchen has. */
  instead: Plate | null;
};

/** The food on the order, which counts for every dish from the same kitchen. */
async function onTheOrder(db: PoolClient, clock: Clock, user: Principal, { limits: { price }, swap }: Want): Promise<Together | undefined> {
  const most = Math.min(price ?? Infinity, (user.budget_paise ?? Infinity) / 100);
  const { cart } = await evaluate(db, clock, user, await readBasket(db, user.id));
  const lines = cart.lines.filter(line => line.line_id !== swap);
  return cart.restaurant_id && lines.length ? { kitchen: cart.restaurant_id, total: Math.round(lines.reduce((sum, line) => sum + line.total_inr, 0) * 100) / 100, dishes: lines.map(line => line.dish_id), price: most } : undefined;
}

/**
 * Chooses the dishes for the table with the same rules as search_restaurants. Every one of them is what they asked for. Those
 * that fit every limit come first, quickest first or in the order they asked for. When these don't fill a table, others that only cost or take a little more
 * take the empty places. When nothing fits at all, up to six show what stands in the way, the nearest first.
 */
export async function lay(db: PoolClient, clock: Clock, user: Principal, want: Want) {
  const { limits, topic = {}, first = [], skip = [], hi, passing = {} } = want;
  const now = await clock(db);
  const answers = (d: Pick<Match, 'total_inr' | 'eta_minutes'>) => d.total_inr <= (passing.max_price_inr ?? Infinity) && d.total_inr < (passing.under_inr ?? Infinity) && d.eta_minutes <= (passing.max_eta_minutes ?? Infinity);
  if (want.kitchen) {
    const { dishes, ...kitchen } = await menu(db, clock, user, want.kitchen);
    // One that has been switched off has hours too, but it doesn't open again by itself.
    const opens = kitchen.is_open ? null : nextOpening((await db.query<Restaurant>('SELECT is_open, open_hours FROM restaurants WHERE id=$1', [want.kitchen])).rows, now);
    // The whole menu. The page picks what they asked for and puts it in order, because that depends on limits they change by hand.
    const others = dishes.filter(dish => answers(dish) && !want.beside?.some(name => sameKind(name, dish.dish_name)));
    const front = first.flatMap(id => others.filter(dish => dish.dish_id === id));
    const rest = others.filter(dish => !front.includes(dish)).map(dish => ({ ...kitchen, ...dish }));
    return {
      dishes: [...front.map(dish => ({ ...kitchen, ...dish })), ...(want.beside ? inCourses(rest.sort((a, b) => b.dish_rating - a.dish_rating)) : rest)].map(plate),
      // What goes with a dish has its own order, and the page keeps it.
      fixed: want.beside ? others.length : 0, kitchen: { id: kitchen.restaurant_id, name: kitchen.restaurant_name },
      topic, checked: dishes.length, fit: 0, more: false, closed: !kitchen.is_open, opens: opens?.toISOString() ?? null, why: null as Reason | null,
    };
  }
  const rows = await cityDishes(db, user.city);
  const kitchens = [...new Map(rows.map(({ r }) => [r.id, r])).values()];
  // At night nothing can be ordered, but people can still look at what there will be when the kitchens open.
  const closed = !kitchens.some(r => isOpen(r, now));
  const opens = closed ? nextOpening(kitchens, now) : null;
  const at = opens ?? now;
  const shopper = stricter(user, asked(limits));
  const input = searchArgs(limits, topic);
  const order = await onTheOrder(db, clock, user, want);
  let { found: all, rules, search } = sift(rows, shopper, input, at, { order });
  // Nobody makes it as hot or as mild as they asked. The closest are the same dishes, and their lids say what is missing.
  if (!all.length && search.ranges?.spice_level) {
    const { spice_level: _spice, ...ranges } = search.ranges;
    all = sift(rows, shopper, { ...search, ranges }, at, { order }).found.map(found => ({ ...found, issues: [...found.issues, 'SPICE_CONFLICT'] }));
  }
  // Nobody can tell which dishes are safe when no label mentions the allergy, so none of them is worth showing.
  const found = rules.unknown ? [] : all.filter(({ meal }) => answers(meal));

  const sort = sortOf(topic);
  const ordered = inOrder(sort);
  const fits = found.filter(({ issues }) => !issues.length).map(({ meal }) => meal).sort((a, b) => ordered(a, b) || quickest(a, b));
  const leading = first.flatMap(id => (skip.includes(id) ? [] : fits.filter(meal => meal.dish_id === id)));
  const used = new Set([...leading.map(d => d.dish_id), ...skip]);
  const queue = fits.filter(d => !used.has(d.dish_id));
  // "The cheapest six" are the cheapest six, even when they are alike.
  let chosen = sort ? [...leading, ...queue].slice(0, most) : seat(queue, most, leading);
  const more = chosen.length < leading.length + queue.length;
  if (!more && (chosen.length % seats || !chosen.length)) {
    const taken = new Set([...skip, ...chosen.map(d => d.dish_id)]);
    const near = nearest(found.filter(({ meal, issues }) => issues.length && !taken.has(meal.dish_id)), shopper, input, order);
    // An allergy or a diet is never a near miss. Such a dish is only here to show why nothing fits.
    const soft = near.filter(({ about }) => !about.breaks.includes('avoid') && !about.breaks.includes('diet'));
    const others = fits.length ? soft : near;
    chosen = seat(others.map(({ meal }) => meal), chosen.length + seats - chosen.length % seats, chosen);
  }
  const nothing = nothingFits(rows, shopper, input, at, { order }, { later: closed, hi });
  return {
    // `fixed` is how many dishes at the front already stand where they should.
    // `fit` is how many dishes fit every limit, for whoever can't see the table.
    dishes: chosen.map(plate), fixed: chosen.length, kitchen: null, topic, checked: rows.length, fit: fits.length, more,
    closed, opens: opens?.toISOString() ?? null,
    why: nothing && { says: nothing.says, change: nothing.why?.change ?? null, instead: nothing.instead && plate(nothing.instead) },
  };
}
export type Laid = Awaited<ReturnType<typeof lay>>;
