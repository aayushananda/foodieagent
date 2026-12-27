/**
 * What to put on the table and what to say when a limit is changed by hand. No model is needed for this, so dragging a
 * slider never uses up Genie's daily limit. When someone types to Genie, show Genie's own words instead.
 */
import type { Dish, Limits } from '../types.ts';
import { inOrder, type Sort } from '../../../../src/wants.ts';
import { nearer, why, type Where, type Why, type Wish } from '../../../../src/why.ts';
import { caseOf, forOne, whyNot } from './limits.ts';
import { shortName } from './words.ts';

/** Whether a dish has the taste they asked for. */
const asked = (d: Dish, l: Limits) => !l.taste || d.taste.includes(l.taste);

/**
 * The dishes that fit, quickest first or in the order they asked for, and then those that break a limit, the nearest first. The
 * server uses the same order. It has already put dishes in order by numbers that aren't on this page, such as a distance.
 * A dish they didn't ask for always comes last, whatever it costs. With `keep`, dishes that are as good stay in the order they came in.
 */
export function rank<D extends Dish>(dishes: D[], l: Limits, sort: Sort | null = null, keep = false): D[] {
  const near = nearer(forOne(l));
  const cases = new Map(dishes.map((d) => [d, caseOf(d, l)]));
  const ordered = inOrder(sort);
  const numbers = (d: D) => ({ total_inr: d.price, eta_minutes: d.minutes, dish_rating: d.rating ?? 0, spice_level: 'spice' in d ? Number(d.spice) : 0 });
  const fits = (d: D) => !cases.get(d)!.breaks.length;
  return [...dishes].sort((a, b) => Number(asked(b, l)) - Number(asked(a, l)) || near(cases.get(a)!, cases.get(b)!) ||
    (sort && fits(a) && fits(b) ? ordered(numbers(a), numbers(b)) : 0) || (keep ? 0 : a.minutes - b.minutes));
}

export interface Answer {
  says: string;
  /** Set when nothing fits: the limits in the way, and the one change that would help. */
  why: Why | null;
}

const COUNT = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'];

export function answer(shown: Dish[], l: Limits, wish: Wish, where: Where = { here: true }): Answer {
  const fit = shown.filter((d) => !whyNot(d, l)).sort((a, b) => a.minutes - b.minutes);
  const [first] = fit;
  if (!first) {
    const reason = why(shown.filter((d) => asked(d, l)).map((d) => caseOf(d, l)), forOne(l), wish, where);
    // Only for as long as other dishes are on their way.
    return { says: reason?.says ?? (l.taste ? `None of these is ${l.taste}.` : ''), why: reason };
  }
  const name = shortName(first.name);
  const n = fit.length;
  if (n === 1) return { says: `Only ${name} fits. It takes ${first.minutes} minutes.`, why: null };
  const all = n < shown.length ? `${COUNT[n] ?? n} dishes fit` : n === 2 ? 'Both fit' : `All ${COUNT[n]?.toLowerCase() ?? n} fit`;
  return { says: `${all}. ${name} gets to you first, in ${first.minutes} minutes.`, why: null };
}
