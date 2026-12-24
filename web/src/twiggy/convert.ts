/** Turns what the server sends into what the screens need: once, when it arrives. And the limits back again. */
import type { Diet, Dish, Limits, Line, Order, Step, Taste, Turn } from '../table/types.ts';
import { CITIES, cityOf } from '../table/data/cities.ts';
import { pictureFor } from '../table/data/pictures.ts';
import { stepFor, TOOLS, type Tool } from '../table/data/tools.ts';
import { rank } from '../table/lib/answers.ts';
import { BLANK, whyNot } from '../table/lib/limits.ts';
import { clockTime, heading, list, rupees } from '../table/lib/words.ts';
import { goesBy } from '../../../src/names.ts';
import { searchArgs, settled, wanted, type Sort } from '../../../src/wants.ts';
import type { Answer, Asked, Laid, Person, Receipt, Topic, Tray } from './api.ts';

/** The screens know a kitchen by its name. Two kitchens are only the same when their ids are. */
export interface TableDish extends Dish {
  kitchenId: string;
  cuisine: string;
  /** How spicy it is, from 0 to 5. */
  spice: number;
}
export interface TableLine extends Line {
  dish: TableDish;
}
export interface Placed extends Order {
  lines: TableLine[];
  /** The order may be on its way in another city than the one on the screen. */
  city: ReturnType<typeof cityNamed>;
  /** The review it was placed from. */
  review: string;
}

/** The most an account can hold, which the server uses for "no limit". */
export const NO_CAP = 21_474_836.47;
/** An allergy that no label in the catalogue mentions. The server refuses every order while it is there. */
export const UNLISTED = 'unlisted allergen';
const spicy = 3;

const labelled = (name: string) => (name === 'unverified_exclusion' ? UNLISTED : name.replaceAll('_', ' '));
const unlabelled = (name: string) => (name === UNLISTED ? 'unverified_exclusion' : name.replaceAll(' ', '_'));
/** Allergen names, such as "tree nut". */
export const allergensFrom = (names: string[]) => names.map(labelled);

export function dishFrom(d: Laid['dishes'][number]): TableDish {
  const taste: Taste[] = [];
  if (d.spice >= spicy) taste.push('spicy');
  if (d.cuisine === 'Desserts') taste.push('sweet');
  return {
    id: d.id,
    name: d.name,
    kitchen: d.kitchen,
    kitchenId: d.kitchen_id,
    cuisine: d.cuisine,
    spice: d.spice,
    price: d.price,
    minutes: d.minutes,
    rating: d.rating || null,
    picture: pictureFor(d.name, d.cuisine),
    mark: d.mark,
    taste,
    jain: d.jain,
    allergens: d.allergens.map(labelled),
  };
}

export const limitsFrom = (l: Asked): Limits => ({ ...l, avoid: l.avoid.map(labelled) });
export const limitsTo = (l: Limits): Asked => ({ ...l, avoid: l.avoid.map(unlabelled) });

const DIETS = { nonveg: 'any', eggetarian: 'eggetarian', veg: 'vegetarian', jain: 'jain' } as const satisfies Record<Person['diet'], Diet>;
/** The limits that are saved in the account. The longest wait has no place there. */
export const savedFrom = (p: Pick<Person, 'diet' | 'allergens' | 'budget'>) => ({
  price: p.budget == null || p.budget >= Math.floor(NO_CAP) ? null : p.budget,
  diet: DIETS[p.diet],
  avoid: p.allergens.map(labelled),
});
export const savedTo = (l: Limits) => ({
  budget: l.price ?? NO_CAP,
  diet: (Object.keys(DIETS) as Person['diet'][]).find((diet) => DIETS[diet] === l.diet)!,
  allergens: l.avoid.map(unlabelled),
});

export const cityNamed = (name: string) => (CITIES.find((c) => c.name === name) ?? CITIES[0]!).id;

/** Whether a dish is what they asked for. The server checks this for a search, and the browser for a menu, which comes whole. */
export function isAsked(topic: Topic, taste: Limits['taste']): (d: TableDish) => boolean {
  const fits = wanted(settled(searchArgs({ price: null, minutes: null, taste, diet: 'any', avoid: [] }, topic)));
  return (d) =>
    (!topic.query || goesBy(d.name, topic.query)) &&
    fits({
      dish_name: d.name, restaurant_name: d.kitchen, cuisine: d.cuisine, veg_type: d.mark, jain_friendly: d.jain, allergens: d.allergens.map(unlabelled),
      total_inr: d.price * (topic.quantity ?? 1), eta_minutes: d.minutes, spice_level: d.spice, dish_rating: d.rating ?? 0,
    });
}

/**
 * The dishes in the order they should be shown, six at a time. The server decides who shares a table. Inside a table the best
 * fit stands first. A whole menu is put in order here.
 */
export function arrange(dishes: TableDish[], limits: Limits, whole: boolean, sort: Sort | null = null): TableDish[] {
  if (whole) return rank(dishes, limits, sort);
  const tables: TableDish[] = [];
  for (let at = 0; at < dishes.length; at += 6) tables.push(...rank(dishes.slice(at, at + 6), limits, sort));
  return tables;
}

const lineFrom = (l: Tray['lines'][number]): TableLine => ({ dish: dishFrom(l.dish), qty: l.quantity });
/** The clock time an order would arrive. It counts from the server's clock, because a visitor's can be wrong. */
export const arrives = (from: string, minutes: number | null) => (minutes == null ? '' : clockTime(Date.parse(from) + minutes * 60_000));

export interface Basket {
  id: string;
  number: string;
  /** Goes up with every edit. */
  revision: number;
  /** Changes with the limits in the account. */
  profile: number;
  kitchen: string;
  kitchenId: string | null;
  lines: TableLine[];
  total: number;
  arrives: string;
  at: string;
}
export const basketFrom = (t: Tray): Basket => ({
  id: t.id,
  number: t.number,
  revision: t.revision,
  profile: t.profile_revision,
  kitchen: t.kitchen ?? '',
  kitchenId: t.kitchen_id,
  lines: t.lines.map(lineFrom),
  total: t.total,
  arrives: arrives(t.at, t.minutes),
  at: t.at,
});

const STAGE = { PLACED: 0, ACCEPTED: 1, PREPARING: 2, OUT_FOR_DELIVERY: 3, DELIVERED: 4 } as const;
/** `null` for an order that was cancelled. */
export function orderFrom(o: Receipt): Placed | null {
  if (o.status === 'CANCELLED') return null;
  const city = cityNamed(o.city);
  return {
    id: o.id,
    code: codeOf(o),
    number: tail(o),
    kitchen: o.kitchen,
    lines: o.lines.map(lineFrom),
    total: o.total,
    stage: STAGE[o.status],
    arrives: arrives(o.placed_at, o.minutes),
    placedOn: new Date(o.placed_at),
    canCancel: o.can_cancel,
    city,
    review: o.review,
  };
}
const tail = (o: Pick<Receipt, 'id'>) => o.id.slice(-4).toUpperCase();
/** Short enough to read out loud, such as "BLR 8F16". */
export const codeOf = (o: Pick<Receipt, 'id' | 'city'>) => `${cityOf(cityNamed(o.city)).short} ${tail(o)}`;

export const FAILED = {
  off: "Genie can't answer right now. You can still look around and order.",
  'used-up': 'Genie has answered all it can today. You can still look around and order.',
  paused: 'Genie needs a short break. Ask again in a minute, or keep looking around.',
  silent: "Genie didn't answer. Nothing was ordered.",
} as const;
const NTH = ['The first', 'The second', 'The third'];

/** What Genie says. When it's away but found some dishes by itself, a note says the rest. */
export function saidBy({ says, failure, table, away, sets }: Answer): string {
  // What Genie itself says about being away stands in front. The words above take its place.
  const words = failure && away && says.startsWith(away) ? says.slice(away.length).trim() : says;
  if (failure && !table) return `${FAILED[failure]} ${words}`.trim();
  if (!sets.length) return words;
  const each = sets.map((s, i) => `${NTH[i]} is ${s.name} from ${s.kitchen}, ${rupees(s.total)}, in ${s.minutes} minutes.`);
  return `${words} ${each.join(' ')}`;
}

/** The parts of a search. "Something of any taste" says nothing here. */
const inWords = (l: Limits, t: Topic = {}) =>
  heading(l, t).map((group) => group.filter((p) => p.text !== 'Something' && p.text !== 'of any taste').map((p) => p.text).join(' ')).filter(Boolean);

/** The two lines that explain a search: what was asked for, and how many of the dishes on the table fit. */
export function searchSteps(o: { city: string; limits: Limits; topic?: Topic; kitchen?: string | null; checked: number; six: Dish[] }): Step[] {
  const fit = o.six.filter((d) => !whyNot(d, o.limits)).length;
  return [
    o.kitchen ? stepFor('get_menu', o.kitchen) : stepFor('search_restaurants', [o.city, ...inWords(o.limits, o.topic)].join(', ')),
    {
      icon: 'check',
      title: `Checked ${o.checked} dishes`,
      detail: (o.six.length ? `${fit} of the ${o.six.length} on your table ${fit === 1 ? 'fits' : 'fit'}. ` : '') + 'A dish that breaks a limit keeps its lid on.',
    },
  ];
}

const dishes = (n: number) => `${n} dish${n === 1 ? '' : 'es'}`;
export const basketWords = (b: Pick<Basket, 'lines' | 'total'>) =>
  b.lines.length ? `${dishes(b.lines.length)}, ${rupees(b.total)}` : 'nothing in it yet';

/** Each tool that Genie used, in plain words. Repeated looks at the same thing are one line. */
export function turnFrom(answer: Answer, you: string, genie: string, now: { id: string; city: string; limits: Limits; kitchen: string | null; six: Dish[]; before: Basket; basket: Basket }): Turn {
  const steps: Step[] = [];
  let last: Answer['steps'][number] | null = null;
  const placed = answer.orders.find((o) => o.id === answer.order);
  for (const step of answer.steps) {
    const { tool, ok, lookup } = step;
    const like = (s: typeof last) => s?.tool === tool && s.lookup === lookup;
    if (like(last) || !(tool in TOOLS)) continue;
    // A look that failed and then worked is one look.
    const worked = ok || answer.steps.some((s) => like(s) && s.ok);
    last = step;
    if (tool === 'search_restaurants' && lookup) {
      steps.push(stepFor(tool, `opening hours and labels in ${now.city}`, worked, 'Checked the kitchens'));
      continue;
    }
    if ((tool === 'search_restaurants' || tool === 'get_menu') && !lookup && worked && answer.table) {
      steps.push(...searchSteps({ ...now, topic: answer.topic, kitchen: tool === 'get_menu' ? now.kitchen : null, checked: answer.table.checked }));
      continue;
    }
    const detail = {
      search_restaurants: [now.city, ...inWords(now.limits)].join(', '),
      get_menu: now.kitchen ?? 'the labels of these dishes',
      view_cart: basketWords(now.before),
      add_to_cart: worked ? changed(now.before, now.basket) : 'your order is as it was',
      preview_order: worked ? `${rupees(answer.cart.total)}, arrives ${now.basket.arrives}` : 'your order is as it was',
      place_order: worked && placed ? `${codeOf(placed)}, ${rupees(placed.total)}` : 'nothing was ordered',
      track_order: answer.orders.length ? list([...new Set(answer.orders.slice(0, 3).map(codeOf))]) : 'no orders',
      cancel_order: worked ? 'nothing was charged' : 'the order is as it was',
    }[tool];
    steps.push(stepFor(tool, detail, worked));
  }
  return { id: now.id, you, genie, steps };
}

/** What is different about an order, such as "2 Kadai Paneer (Regular), ₹544". */
export function changed(before: Pick<Basket, 'lines'>, after: Pick<Basket, 'lines'>): string {
  const was = new Map(before.lines.map((l) => [l.dish.id, l.qty]));
  const more = after.lines.filter((l) => was.get(l.dish.id) !== l.qty).map((l) => `${l.qty} ${l.dish.name}, ${rupees(l.dish.price * l.qty)}`);
  const gone = before.lines.filter((l) => !after.lines.some((a) => a.dish.id === l.dish.id)).map((l) => `no ${l.dish.name}`);
  return [...more, ...gone].join(', ') || 'your order is as it was';
}

const who = (b: Pick<Basket, 'lines'>, labels: string[]) => {
  const has = b.lines.filter((l) => l.dish.allergens.some((a) => labels.includes(a))).map((l) => l.dish.name);
  return has.length ? list(has) : 'It';
};
/** Why the server refused something, in plain words, and what to do next. */
export function refusal(code: string, o: { labels?: string[]; kitchen?: string; total?: number; cap?: number | null; basket?: Pick<Basket, 'lines'> } = {}): string {
  const kitchen = o.kitchen || 'That kitchen';
  const labels = (o.labels ?? []).map(labelled);
  switch (code) {
    case 'ALLERGEN_CONFLICT':
      return labels.length
        ? `${who(o.basket ?? { lines: [] }, labels)} lists ${list(labels)}, and you avoid that. It can't be ordered.`
        : "It lists something you avoid, so it can't be ordered.";
    case 'MISSING_ALLERGEN_EVIDENCE': {
      const blank = o.basket?.lines.find((l) => l.dish.allergens.includes(BLANK));
      if (blank) return `${blank.dish.name} doesn't say which allergens it has, and you avoid some. It can't be ordered.`;
      return "The labels can't rule out an allergy you told Genie about, so nothing can be ordered.";
    }
    case 'DIET_CONFLICT':
      return "That doesn't match what you eat, so it can't be ordered.";
    case 'BUDGET_EXCEEDED':
      return o.total != null && o.cap != null
        ? `That comes to ${rupees(o.total)}, and your limit is ${rupees(o.cap)}.`
        : 'That costs more than your limit.';
    case 'ETA_EXCEEDED':
      return 'That takes longer than your time limit.';
    case 'RESTAURANT_CLOSED':
      return `${kitchen} is closed right now.`;
    case 'OUTSIDE_DELIVERY_CITY':
      return `${kitchen} doesn't deliver to your city.`;
    case 'MULTIPLE_RESTAURANTS':
      return 'An order can hold one kitchen. Yours has dishes from another one.';
    case 'DISH_NOT_FOUND':
    case 'RESTAURANT_NOT_FOUND':
      return "That isn't on the menu any more.";
    case 'TOO_LATE_TO_CANCEL':
      return `${kitchen} is already cooking, so it can't be cancelled.`;
    case 'BUSY':
      return 'Too many people at once. Try again in a moment.';
    default:
      return "That didn't work. Nothing was ordered. Try again.";
  }
}
