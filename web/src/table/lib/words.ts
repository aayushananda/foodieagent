import type { Piece } from '../../../../src/wording.ts';
export { capital, dietWord, heading, upTo, type Piece } from '../../../../src/wording.ts';

// made once: building a formatter is far slower than using one, and prices are written many times while a slider moves
const whole = new Intl.NumberFormat('en-IN');
const exact = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// every kitchen is in India, so its hours are Indian hours wherever somebody looks at them
const time = new Intl.DateTimeFormat('en-IN', { timeStyle: 'short', timeZone: 'Asia/Kolkata' });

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
/** The day in India, which is 5:30 hours ahead of UTC all year. */
export const billDate = (at: Date) => {
  const [year, month, day] = new Date(+at + 19_800_000).toISOString().split(/[-T]/) as [string, string, string];
  return { day: `${+day} ${MONTHS[+month - 1]!}`, year: year.slice(2) };
};

/** Whether these answers fit on one line under Genie's words, next to the link to the conversation. */
export const oneLine = (asks: string[], phone: boolean) => asks.join('').length + 3 * asks.length <= (phone ? 34 : 64);
/** The heading in the pieces that stay together on a line. Every limit in it is a button, so "Urban Junction 109" is never broken in two. */
export const pieces = (heading: Piece[][]): string[] =>
  heading.flatMap((group, i) => group.map(({ text }, n) => cut(text) + (n === group.length - 1 && i < heading.length - 1 ? ',' : '')));
/** The longest piece has to fit on one line of a phone. */
export const cut = (text: string) => (text.length > 32 ? `${text.slice(0, 31).trimEnd()}…` : text);
