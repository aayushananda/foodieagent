import type { Limits } from '../types.ts';
import { asSaid } from '../../../../src/why.ts';

// made once: building a formatter is far slower than using one, and prices are written many times while a slider moves
const whole = new Intl.NumberFormat('en-IN');
const exact = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const time = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });

/** Whole rupees stay whole. Paise show only when there are any. */
export const rupees = (n: number) => `₹${(Number.isInteger(n) ? whole : exact).format(n)}`;
/** A clock time, such as "5:04 pm". */
export const clockTime = (d: Date | number) => time.format(d);
export const paise = (n: number) => String(Math.round((n % 1) * 100)).padStart(2, '0');
export const minutes = (n: number) => `${n} minute${n === 1 ? '' : 's'}`;
export const list = (a: string[], join = 'and') =>
  a.length < 2 ? (a[0] ?? '') : `${a.slice(0, -1).join(', ')} ${join} ${a[a.length - 1]!}`;
export const px = (n: number) => `${Math.round(n * 10) / 10}px`;
export const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

/** The catalogue adds "(Regular)" to most names. It only matters on the dish page and on the bill. */
export const shortName = (name: string) => name.replace(/\s*\(regular\)\s*$/i, '');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'June', 'July', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
export const billDate = (d: Date) => ({ day: `${d.getDate()} ${MONTHS[d.getMonth()]!}`, year: String(d.getFullYear()).slice(2) });

export const dietWord = (l: Limits) => ({ any: '', eggetarian: 'eggs are fine', vegetarian: 'vegetarian', jain: 'Jain' })[l.diet];

/** "under ₹300" or "up to ₹310", in two pieces. */
export function upTo(price: number): [string, string] {
  const said = asSaid(price);
  return [said.under ? 'under' : 'up to', rupees(said.price)];
}
export const capital = (words: string) => words.slice(0, 1).toUpperCase() + words.slice(1);

/** What they asked for: a dish or a cuisine by name, and whether it has to be mild. */
export interface Wanted {
  wish: string | null;
  mild: boolean;
}
/** How the heading begins, in pieces: "Something spicy", "Biryani of any taste" or "Spicy biryani". */
export function begins(l: Limits, { wish, mild }: Wanted): { word: string; is: 'taste' | 'wish' | null }[] {
  const taste = l.taste ?? (mild ? 'mild' : null);
  if (!wish) return [{ word: 'Something', is: null }, { word: taste ?? 'of any taste', is: 'taste' }];
  return taste ? [{ word: capital(taste), is: 'taste' }, { word: wish, is: 'wish' }] : [{ word: capital(wish), is: 'wish' }, { word: 'of any taste', is: 'taste' }];
}
/**
 * The heading of the results page: the limits as one sentence, in the pieces that stay together on a line. Every limit in it is
 * a button, so "Urban Junction 109" is never broken in two.
 */
export function sentence(l: Limits, wanted: Wanted, kitchen: string | null = null): string[] {
  const p = [[...begins(l, wanted).map((piece) => piece.word), ...(kitchen ? ['from', kitchen] : [])]];
  if (l.diet !== 'any') p.push([dietWord(l)]);
  if (l.price != null) p.push(upTo(l.price));
  if (l.minutes != null) p.push(['within', `${l.minutes} min`]);
  if (l.avoid.length) p.push(['no', l.avoid.join(' or ')]);
  return p.flatMap((part, i) => (i < p.length - 1 ? [...part.slice(0, -1), `${part[part.length - 1]!},`] : part));
}
