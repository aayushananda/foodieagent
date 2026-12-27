import type { SearchInput } from '../contract.ts';
import { plainWords } from '../names.ts';

// No menu says which dishes are light. Whoever asks for it gets the food of the healthy kitchens. This is the one rule for that: Genie's button
// "Something light" runs this search, and so do the words "something light", "kuch halka sa" and "कुछ हल्का", whoever has read them.

/** What light food is here. */
export const light = { cuisine: 'Healthy' } as const satisfies SearchInput;
/** Where no healthy kitchen is open, mild dishes come nearest. */
export const nearest = { with: ['mild'] } satisfies SearchInput;

const word = "(?:lighte?r?|lite|halk[aei](?:[ -]?phulk[aei])?)(?: (?:sa|si|se)(?= |$|[,.!?]))?|(?:not|nothing|isn't|no) (?:(?:too|so|very|that) )?heavy|(?:(?:zyada|jyada|bahut) )?heavy (?:nahi|na|mat)(?: ho)?";
const words = new RegExp(`(?<![\\w'])(?:${word})(?![\\w'])`, 'gi');
/** "Lightly spiced" and "halka teekha" are about the spice, and mean a mild dish. */
const lightSpice = /\b(?:light(?:ly)?[ -](?:spiced|spicy|seasoned|spices?|masal\w*)|light(?:ly)? (?:on|in|with) (?:the )?(?:spices?|spiciness|masal\w*|chill?i(?:es)?|heat)|halk[aei] (?:sa |si |se )?(?:t[ei]+kh[aei]|spicy|mirch\w*|masal\w*))(?: wal[aei])?\b/gi;
/** "Itna teekha nahi, thoda halka" is about the spice as well. "Light but spicy" is about both. */
const ofSpice = /\b(?:spic\w*|t[ei]+kh\w*|mirch\w*|masal\w*|chatpat\w*)\b/;
const hot = '(?:spicy|hot|t[ei]+kh[aei]|chatpat[aei])', and = '(?:and|but|aur|par|lekin) (?:\\w+ )?';
const both = new RegExp(`\\b(?:${word}) ${and}${hot}\\b|\\b${hot} ${and}(?:${word})\\b`);
/** "Is the first one light?" asks about a dish, and no menu can say. "Is there something light?" wants some. */
const ofADish = /^(?:(?:and|so|but|ok|okay|hey|genie)[, ]+)*(?:is|are|was|were|does|do (?:they|these|those)|which|how|why|kaun\w*|kya (?:yeh?|woh?|is|us|pehl\w*|doosr\w*|teesr\w*))\b|\b(?:light|halk[aei]) (?:hai|hain|hoga|hogi|hote|lagta|lagega)\b/;
const wanted = /\b(?:something|anything|some|any|kuch|koi|there)\b/;
/** A light in the street, and a light colour. */
const noFood = /\b(?:traffic|street|green|red|moon|sun|day|flash) ?light\b|\blight (?:is|was|on|off|up|bulb|rain|brown|blue|green|yellow|pink)\b/;

/** Their words with "light" read as what it stands for, and whether that is about the spice. Null when they don't ask for either. */
export function lightIn(raw: string): { text: string; spice: boolean } | null {
  const mild = raw.replace(lightSpice, 'mild');
  if (mild !== raw) return { text: mild, spice: true };
  const lower = raw.toLowerCase();
  let left = raw.match(words)?.length ?? 0;
  if (!left || noFood.test(lower) || (ofSpice.test(lower) && !both.test(lower)) || (ofADish.test(lower) && !wanted.test(lower))) return null;
  // "Not too heavy, something light" says it twice, and wants it once.
  return { text: raw.replace(words, () => (--left ? '' : light.cuisine.toLowerCase())).replace(/^[\s,]+/, ''), spice: false };
}

/**
 * A model writes "light" as they have said it, or takes it for mild, and code knows what it is. For light food only what they have said
 * themselves counts about the spice.
 */
export function asLight({ with: all, with_any: any, ranges: { spice_level, ...ranges } = {}, ...search }: SearchInput, said: { text: string; spice: boolean }): SearchInput {
  const theirs = said.spice || ofSpice.test(said.text.toLowerCase());
  const others = (names?: string[]) => names?.filter(name => !/^(?:lighte?r?|lite|halk[aei]|healthy|heavy)$/.test(plainWords(name)) && (theirs || !/^(?:mild|less spicy|not spicy|low spice)$/.test(plainWords(name))));
  const numbers = { ...ranges, ...(theirs && spice_level && { spice_level }) };
  return { ...search, ...(!said.spice && light), with: others(all), with_any: others(any), ...(Object.keys(numbers).length && { ranges: numbers }) };
}
