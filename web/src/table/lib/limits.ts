import type { Diet, Dish, Limits, Line } from '../types.ts';
import { list, minutes, rupees, shortName } from './words.ts';

export const NONE: Limits = { price: null, minutes: null, taste: null, diet: 'any', avoid: [] };
const STRICT: Record<Diet, number> = { any: 0, eggetarian: 1, vegetarian: 2, jain: 3 };
const lower = (a: number | null, b: number | null) => (a == null ? b : b == null ? a : Math.min(a, b));

/** Standing limits and this ask together. The stricter one always wins. */
export const together = (mine: Limits, ask: Limits): Limits => ({
  price: lower(mine.price, ask.price),
  minutes: lower(mine.minutes, ask.minutes),
  taste: ask.taste,
  diet: STRICT[mine.diet] >= STRICT[ask.diet] ? mine.diet : ask.diet,
  avoid: [...new Set([...mine.avoid, ...ask.avoid])],
});

export interface Reason {
  kind: 'avoid' | 'diet' | 'price' | 'minutes' | 'taste';
  /** Painted on the lid: a big word and a small one. */
  lid: [string, string];
  text: string;
  /** The value that would let this dish in, rounded up to something tidy. */
  needs: number | null;
}

/**
 * Why a dish doesn't fit, or null when it does. This only decides whether a lid is on.
 * The server must check every rule again when a dish is added, reviewed and ordered.
 */
export function whyNot(d: Dish, l: Limits): Reason | null {
  const bad = d.allergens.find((a) => l.avoid.includes(a));
  if (bad) return { kind: 'avoid', lid: [`Has ${bad}`, ''], text: `It has ${bad} on the label`, needs: null };
  if (l.diet === 'jain' && !d.jain) return { kind: 'diet', lid: ['Not Jain', ''], text: "It isn't marked Jain", needs: null };
  if (l.diet === 'vegetarian' && d.mark !== 'veg') return { kind: 'diet', lid: ['Not veg', ''], text: "It isn't vegetarian", needs: null };
  if (l.diet === 'eggetarian' && d.mark === 'nonveg')
    return { kind: 'diet', lid: ['Has meat', ''], text: 'It has meat or fish', needs: null };
  if (l.price != null && d.price > l.price)
    return {
      kind: 'price',
      lid: [rupees(d.price), `over ${rupees(l.price)}`],
      text: `It's ${rupees(d.price - l.price)} over your ${rupees(l.price)} budget`,
      needs: Math.ceil(d.price / 10) * 10,
    };
  if (l.minutes != null && d.minutes > l.minutes)
    return {
      kind: 'minutes',
      lid: [`${d.minutes} min`, `over ${l.minutes}`],
      text: `It takes ${minutes(d.minutes)}, and your limit is ${l.minutes}`,
      needs: Math.ceil(d.minutes / 5) * 5,
    };
  if (l.taste && !d.taste.includes(l.taste))
    return { kind: 'taste', lid: [`Not ${l.taste}`, ''], text: `It isn't ${l.taste}`, needs: null };
  return null;
}

/**
 * The first dish on a bill that they avoid or don't eat, and why. These two limits never give way, so the dish has to go
 * before anything can be ordered. The server refuses the whole order while it is there.
 */
export function mustGo(lines: Line[], { diet, avoid }: Limits): { dish: Dish; why: string } | null {
  for (const { dish } of lines) {
    const reason = whyNot(dish, { ...NONE, diet, avoid });
    if (!reason) continue;
    const labels = list(dish.allergens.filter((a) => avoid.includes(a)));
    return { dish, why: `${shortName(dish.name)}${labels ? ` has ${labels} on its label` : reason.text.slice(2)}.` };
  }
  return null;
}

/** The words on the button that would let a dish in, or '' when nothing should be offered (allergens and diet). */
export function fixLabel(r: Reason, mine: Limits): string {
  if (r.kind === 'price' && r.needs != null)
    return `Raise my ${mine.price != null && mine.price < r.needs ? 'cap' : 'budget'} to ${rupees(r.needs)}`;
  if (r.kind === 'minutes' && r.needs != null) return `Allow ${r.needs} minutes`;
  return r.kind === 'taste' ? 'Any taste is fine' : '';
}
