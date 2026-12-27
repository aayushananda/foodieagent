import type { Diet, Dish, Limits, Line } from '../types.ts';
import { inside } from '../../../../src/wants.ts';
import { against, asSaid, tidy, type Case, type Kind } from '../../../../src/why.ts';
import { heat } from '../../../../src/wording.ts';
import { capital, dietWord, list, minutes, rupees, shortName, upTo } from './words.ts';

export const NONE: Limits = { price: null, minutes: null, taste: null, diet: 'any', avoid: [] };
export const STRICT: Record<Diet, number> = { any: 0, eggetarian: 1, vegetarian: 2, jain: 3 };
export const lower = (a: number | null = null, b: number | null = null) => (a == null ? b : b == null ? a : Math.min(a, b));

/** Standing limits and this ask together. The stricter one always wins. */
export const together = (mine: Limits, ask: Limits): Limits => ({
  price: lower(mine.price, ask.price),
  minutes: lower(mine.minutes, ask.minutes),
  taste: ask.taste,
  diet: STRICT[mine.diet] >= STRICT[ask.diet] ? mine.diet : ask.diet,
  avoid: [...new Set([...mine.avoid, ...ask.avoid])],
});

/** A limit that counts for now and isn't saved, and the change that takes it away. */
export interface Now {
  label: string;
  without: Partial<Limits>;
}
/** What they told Genie, or chose for this ask, that goes further than their saved limits. */
export function onlyNow(asked: Limits, mine: Limits): Now[] {
  const now: Now[] = asked.avoid
    .filter((a) => !mine.avoid.includes(a))
    .map((a) => ({ label: `No ${a}`, without: { avoid: asked.avoid.filter((other) => other !== a) } }));
  if (STRICT[asked.diet] > STRICT[mine.diet]) now.push({ label: capital(dietWord(asked.diet)), without: { diet: 'any' } });
  if (asked.price != null && asked.price < (mine.price ?? Infinity)) now.push({ label: capital(upTo(asked.price).join(' ')), without: { price: null } });
  if (asked.minutes != null && asked.minutes < (mine.minutes ?? Infinity)) now.push({ label: `Within ${asked.minutes} min`, without: { minutes: null } });
  return now;
}

export interface Reason {
  /** A taste is what they asked for and no limit, so nothing has to be loosened for it. */
  kind: Kind | 'taste';
  /** A few words, such as "Has dairy" or "₹40 over". */
  short: string;
  text: string;
  /** The value that would let this dish in, rounded up to something tidy. */
  needs: number | null;
}

/** On a dish whose label nobody filled in. It is never free of anything. */
export const BLANK = 'not listed';

/** Everything that stands between a dish and these limits. The first reason weighs the most. */
export function reasons(d: Dish, l: Limits): Reason[] {
  const all: Reason[] = [];
  const add = (kind: Reason['kind'], short: string, text: string, needs: number | null = null) => void all.push({ kind, short, text, needs });
  const bad = d.allergens.filter((a) => l.avoid.includes(a));
  if (bad.length) add('avoid', `Has ${bad[0]!}`, `It has ${list(bad)} on its label`);
  else if (l.avoid.length && d.allergens.includes(BLANK)) add('avoid', 'Allergens not listed', `It doesn't say which allergens it has, and you avoid ${list(l.avoid)}`);
  if (l.diet === 'jain' && (!d.jain || d.mark !== 'veg')) add('diet', 'Not Jain', "It isn't marked Jain");
  if (l.diet === 'vegetarian' && (d.mark !== 'veg' || d.allergens.includes('egg'))) add('diet', 'Not veg', "It isn't vegetarian");
  if (l.diet === 'eggetarian' && d.mark === 'nonveg') add('diet', 'Meat or fish', 'It has meat or fish');
  const whole = wholeOf(d, l);
  const one = forOne(l);
  const [cost, most] = whole ? [whole, l.price!] : [costOf(d, l), one.price];
  if (most != null && cost > most) {
    const { price } = asSaid(most);
    const by = cost - price && rupees(cost - price) + ' over';
    add('price', by || `Exactly ${rupees(price)}`, (whole ? 'With it, your order is ' : "It's ") + (by ? `${by} your limit of ${rupees(price)}` : `exactly ${rupees(price)}, and you want to pay less`), tidy('price', cost));
  }
  if (one.minutes != null && d.minutes > one.minutes)
    add('minutes', `${d.minutes - one.minutes} min over`, `It takes ${minutes(d.minutes)}, and your limit is ${one.minutes}`, tidy('minutes', d.minutes));
  const word = l.taste && !d.taste.includes(l.taste) ? l.taste : 'spice' in d && !inside(Number(d.spice), l.spice) && heat(l.spice);
  if (word) add('taste', `Not ${word}`, `It isn't ${word}`);
  return all;
}
/**
 * Why a dish doesn't fit, or null when it does. This only decides whether a lid is on.
 * The server must check every rule again when a dish is added, reviewed and ordered.
 */
export const whyNot = (d: Dish, l: Limits): Reason | null => reasons(d, l)[0] ?? null;

/** What they would pay for as many as they want. */
const costOf = (d: Dish, l: Limits) => d.price * (l.portions ?? 1);
/** What is on the bill already, when this dish would go next to it. */
const nextTo = (d: Dish, { bill }: Limits) => (bill?.lines[0]?.dish.kitchen === d.kitchen && !bill.lines.some((x) => x.dish.id === d.id) ? bill.total : 0);
/** What the order would come to with it, when that is more than they want to pay for all of it. */
export function wholeOf(d: Dish, l: Limits) {
  const rest = nextTo(d, l);
  return rest && l.price != null && rest + costOf(d, l) > l.price ? rest + costOf(d, l) : 0;
}
/** What is left of the price after this dish. */
export const roomAfter = (d: Dish, l: Limits) => lower(l.price && l.price - nextTo(d, l) - d.price, l.one?.price && l.one.price - d.price) ?? 0;
/** The limits for one dish by itself, and `all` for the whole order. */
export const forOne = (l: Limits) => ({ ...l, price: lower(l.price, l.one?.price), minutes: lower(l.minutes, l.one?.minutes), all: { price: l.price ?? 0 } });

/** Painted on the lid: a big word and a small one, for a second reason. */
export function lidOf(all: Reason[]): [string, string] {
  const [first, second] = all;
  return [first?.short ?? '', second ? `and ${second.short.slice(0, 1).toLowerCase()}${second.short.slice(1)}` : ''];
}

/** The same dish for the module that finds the words. Taste is no limit, so it isn't there. */
export const caseOf = (d: Dish, l: Limits): Case => ({
  name: d.name, price: costOf(d, l), minutes: d.minutes, has: d.allergens.filter((a) => l.avoid.includes(a)), ...(d.allergens.includes(BLANK) && { unlisted: true }),
  breaks: reasons(d, { ...l, taste: null, spice: undefined }).map((r) => r.kind as Kind), whole: wholeOf(d, l) || undefined,
});
/** Everything that is wrong with one dish, as a sentence for its own page. */
export function verdict(d: Dish, l: Limits): string {
  const [first, ...more] = reasons(d, l);
  if (!first) return '';
  return more.length ? `It ${against(caseOf(d, l), forOne(l))}.` : `${first.text}.`;
}

/**
 * The first dish on a bill that they avoid or don't eat, and why. These two limits never give way, so the dish has to go
 * before anything can be ordered. The server refuses the whole order while it is there.
 */
export function mustGo(lines: Line[], { diet, avoid }: Limits): { dish: Dish; why: string } | null {
  for (const { dish } of lines) {
    const reason = whyNot(dish, { ...NONE, diet, avoid });
    if (reason) return { dish, why: `${shortName(dish.name)}${reason.text.slice(2)}.` };
  }
  return null;
}

/** The words on the button that would let a dish in. An allergy or a diet can only be changed by hand, in "My limits". */
export function fixLabel(kind: Reason['kind'], needs: number | null, mine: Limits): string {
  if (kind === 'price' && needs != null) return `${mine.price != null && mine.price < needs ? 'Raise my cap' : 'Raise it'} to ${rupees(needs)}`;
  if (kind === 'minutes' && needs != null) return `${mine.minutes != null && mine.minutes < needs ? 'Raise my limit to' : 'Allow'} ${needs} minutes`;
  return kind === 'taste' ? '' : 'Change what I avoid';
}
