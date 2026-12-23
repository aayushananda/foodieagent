/**
 * What to put on the table and what to say when a limit is changed by hand. No model is needed for this, so dragging a
 * slider never uses up Genie's daily limit. When someone types to Genie, show Genie's own words instead.
 */
import type { Dish, Limits } from '../types.ts';
import { fixLabel, whyNot, type Reason } from './limits.ts';
import { shortName } from './words.ts';

/** How far a dish is from fitting. Zero fits. An allergy or a diet is never "near". */
export function miss(d: Dish, l: Limits): number {
  let cost = 0;
  let left = l;
  for (let r = whyNot(d, left); r; r = whyNot(d, left)) {
    if (r.kind === 'avoid' || r.kind === 'diet') return 99;
    if (r.kind === 'price') cost += (d.price - (left.price ?? 0)) / 60 + 1;
    if (r.kind === 'minutes') cost += (d.minutes - (left.minutes ?? 0)) / 6 + 1;
    if (r.kind === 'taste') cost += 6;
    left = { ...left, [r.kind]: null };
  }
  return cost;
}

/** The dishes that fit, quickest first, and then the nearest misses. A dish that was asked for by name stands first. */
export const rank = (dishes: Dish[], l: Limits, named: Dish | null = null) =>
  [...dishes].sort((a, b) => (a === named ? -1 : b === named ? 1 : miss(a, l) - miss(b, l) || a.minutes - b.minutes));

export interface Answer {
  says: string;
  /** Set when nothing fits: the one change that would open the closest dish, and the words for its button. */
  fix: { reason: Reason; label: string } | null;
}

const COUNT = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six'];

export function answer(shown: Dish[], l: Limits, mine: Limits, hinglish = false): Answer {
  const fit = shown.filter((d) => !whyNot(d, l)).sort((a, b) => a.minutes - b.minutes);
  const [first] = fit;
  if (!first) {
    const near = shown[0];
    const reason = near ? whyNot(near, l) : null;
    if (!near || !reason || reason.kind === 'avoid' || reason.kind === 'diet')
      return { says: 'Nothing fits all of that. Try removing a limit.', fix: null };
    const name = shortName(near.name);
    return {
      says: hinglish
        ? `Sab kuch ek saath fit nahi ho raha. Sabse kareeb ${name} hai.`
        : `Nothing fits all of that. ${name} is the closest. ${reason.text}.`,
      fix: { reason, label: fixLabel(reason, mine) },
    };
  }
  const name = shortName(first.name);
  const n = fit.length;
  if (hinglish)
    return {
      says:
        n === 1
          ? `Sirf ${name} fit hai. ${first.minutes} minute mein aa jayega.`
          : `${n} dishes fit hain. ${name} sabse pehle aayega, ${first.minutes} minute mein.`,
      fix: null,
    };
  if (n === 1) return { says: `Only ${name} fits. It takes ${first.minutes} minutes.`, fix: null };
  const all = n < shown.length ? `${COUNT[n]!} dishes fit` : n === 2 ? 'Both fit' : `All ${COUNT[n]!.toLowerCase()} fit`;
  return { says: `${all}. ${name} gets to you first, in ${first.minutes} minutes.`, fix: null };
}
