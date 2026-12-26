import type { Sort } from '../wants.ts';
import { unread } from './exact.ts';
import { termsIn } from './heard.ts';
import { asks, placesIn, tidy } from './read.ts';

// "A cheaper one", said on the page of a dish, is cheaper than that dish, and not only the cheapest there is.

const kinds: [says: RegExp, sort: Sort, en: string, hindi: string][] = [
  [/\b(?:cheaper|costs? less|less (?:expensive|costly|pricey)|(?:kam|less) (?:price|daam|paise)(?: (?:ka|ki|wal[aei]))*|sast[aei])\b/, { by: 'total_inr', down: false }, 'cheaper', 'sasta'],
  [/\b(?:quicker|faster|sooner|(?:takes? )?less time|jaldi (?:aane |wal[aei]|aaye)\w*)\b/, { by: 'eta_minutes', down: false }, 'quicker', 'jaldi aane wala'],
  [/\b(?:milder|less (?:spicy|hot|spice)|kam (?:teekh[aei]|tikh[aei]|spicy|mirch))\b/, { by: 'spice_level', down: false }, 'milder', 'kam teekha'],
  [/\b(?:spicier|hotter|more spicy|(?:zyada|aur) (?:teekh[aei]|tikh[aei]|spicy))\b/, { by: 'spice_level', down: true }, 'spicier', 'zyada teekha'],
];
/** Another dish or a number to compare with, a choice between two, or the one that beats all others. Then the open dish isn't the measure. */
const another = /\b(?:than (?!(?:this|it|that)\b)|cheapest|quickest|fastest|mildest|spiciest|sabse|most|least|make (?:it|this)|why|kyu?o?n?|when|how|add|order|swap|replace|instead of)\b|\d/;
/** "Is it cheaper?" asks about the dish. "Is there a cheaper one?" and "do you have something cheaper?" look for one. */
const looks = /^(?:is|are) there\b|\b(?:do (?:you|they|we)|have you|can (?:i|you|we)|could (?:i|you|we)|got|any|show|find|get|give|kuch|koi|milega|dikha\w*|hai kya)\b/;

export type Than = { sort: Sort; en: string; hindi: string };
/** What would be better than the dish that is open, in their own words. `sure` when nothing else is said that code can't read. */
export function thanIt(raw: string): (Than & { sure: boolean }) | null {
  const text = tidy(raw);
  const found = kinds.filter(([says]) => says.test(text));
  if (found.length !== 1 || another.test(text) || placesIn(text, 6).length || (asks.test(text.replace(/\?$/, '')) && !looks.test(text))) return null;
  const [says, sort, en, hindi] = found[0]!;
  const rest = text.replace(says, ' ').replace(/\b(?:than (?:this|it|that)|isse|version|option|alternative|like (?:this|it)|aisa|jaisa)\b/g, ' ').replace(/\s+/g, ' ').trim();
  return { sort, en, hindi, sure: !unread(rest).length && !termsIn(rest).some(term => term.sort) };
}
