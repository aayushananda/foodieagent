/**
 * Phrases the way people say them, such as "north indian food", "gluten free" and "cheap biryani". The dictionary in wants.ts knows
 * what a word means. This takes a phrase apart first and puts every piece where it belongs, so that a search finds the same
 * dishes however it was written down. Only the server needs it.
 */
import type { SearchInput } from './contract.ts';
import { isDish } from './close.ts';
import { goesBy, onTheMenu, plainWords } from './names.ts';
import { countOf, isKitchen, isManner, listed, oneName, present, tighter, type Field, type Range, type Ranges, type Sort } from './wants.ts';

/** Words for an order: whoever says "cheap" wants the cheapest first. */
export const sorts = new Map(([
  ['total_inr', false, 'cheap,cheaper,cheapest,sasta,saste,sasti,affordable,lowest price,low price,lowest priced,least expensive,budget friendly,kam daam'],
  ['total_inr', true, 'expensive,costly,costliest,priciest,most expensive,mehnga,mehenga,mehngi,mahanga'],
  ['eta_minutes', false, 'quick,quicker,quickest,fast,faster,fastest,soonest,asap,jaldi,turant,earliest'],
  ['eta_minutes', true, 'slow,slowest'],
  ['dish_rating', true, 'best,top rated,best rated,highest rated,well rated,high rated,highly rated,top,sabse accha,sabse achha,sabse acchi,sabse achhi,sabse badhiya'],
  ['dish_rating', false, 'worst,worst rated,lowest rated'],
  ['spice_level', false, 'least spicy,least spice,mildest,milder,less spicy,kam teekha,kam teekhi,kam teekhe,kam tikha,kam mirch,kam spicy,sabse kam teekha,sabse kam spicy'],
  ['spice_level', true, 'spicier,spiciest,most spicy,most spice,hottest,sabse teekha,sabse tikha,sabse spicy,zyada teekha,zyada spicy'],
  ['distance_km', false, 'near,nearest,nearby,closest,close by,nazdeek,sabse paas'], ['distance_km', true, 'farthest,furthest'],
] satisfies [Field, boolean, string][]).flatMap(([by, down, words]) => words.split(',').map(word => [word, { by, down }] as const)));

/** These say nothing about a dish, whatever they stand next to. */
const around = new Set(('food foods dish dishes meal meals item items option options thing things stuff bite bites something anything some any kind kinds type types cuisine recipe recipes tasty yummy delicious nice good ' +
  'lunch dinner tonight delivery delivered for from of in with a an the my me us really please khana kuch koi wala wali wale ka ki ke').split(' '));
/** Two words that mean something else than each of them does. */
const whole = new Set('fast food,junk food,best seller,best sellers,best selling,comfort food,finger food,main course,side dish,side dishes'.split(','));
const onMenu = (word: string) => [...onTheMenu].some(name => goesBy(name, word));
const isWhole = (phrase: string) => !!listed(phrase) || isManner(phrase) || isKitchen(phrase) || onTheMenu.has(plainWords(phrase)) || whole.has(plainWords(phrase)) || oneName.test(phrase.toLowerCase());
/** Whether the menu can do something with this word by itself. */
const means = (word: string) => !!listed(word) || sorts.has(plainWords(word)) || onMenu(word);

/** "Fruits" are on no menu here, and "fruit" is. */
function known(phrase: string): string {
  if (isWhole(phrase) || onMenu(phrase)) return phrase;
  const one = plainWords(phrase).replace(/(?<=\p{L}{3})s\b/gu, '');
  return onMenu(one) ? one : phrase;
}
export const withoutFillers = (phrase: string) => phrase.split(/\s+/).filter(word => !around.has(plainWords(word))).join(' ');
/** The same without the words that say nothing. Empty when there was nothing else. What nobody here understands stays as it was said. */
function bare(phrase: string): string {
  if (isWhole(phrase)) return phrase;
  const left = withoutFillers(phrase).split(' ').filter(Boolean);
  // "High in protein" and "protein rich" ask for protein.
  const amount = left.find(word => countOf(plainWords(word)));
  if (amount && !isManner(left.join(' '))) return amount;
  return !left.length || isWhole(left.join(' ')) || isDish(left.join(' ')) || left.some(means) ? left.join(' ') : phrase;
}
const split = (words: string, at: RegExp) => words.split(at).map(word => bare(word.trim())).filter(Boolean);

const most = 'under|below|less than|cheaper than|up ?to|at most|within|in|max(?:imum)?(?: of)?|(?:not|no) more than';
const least = 'over|above|more than|at least|min(?:imum)?(?: of)?';
const bound = new RegExp(`(?:\\b(rated|rating) )?\\b(?:(${most})|(${least})) (?:₹|rs\\.?|inr)? ?(\\d[\\d,]*(?:\\.\\d+)?)(?: ?(rupees?|rs|inr|bucks|₹|min(?:ute)?s?|stars?|rating))?(?![\\w.])`);
/** "Under 300", "within 30 minutes" and "rated above 4" are numbers, and a search has its own place for those. */
function boundIn(text: string): { left: string; ranges: Ranges } | null {
  const [all, rated, up, down, digits, unit = ''] = bound.exec(text) ?? [];
  if (!all) return null;
  const n = Number(digits!.replaceAll(',', ''));
  const field: Field = unit.startsWith('min') ? 'eta_minutes' : rated || /^(?:star|rating)/.test(unit) ? 'dish_rating' : 'total_inr';
  // "In 5" could be anything, and nobody pays ₹5 for a meal.
  if (field === 'total_inr' && !unit && !/₹|rs|inr/.test(all) && (n < 20 || up === 'in')) return null;
  const strict = /^(?:under|below|less|cheaper|over|above|more)/.test(up ?? down!);
  const range: Range = up ? (strict ? { under: n } : { at_most: n }) : strict ? { over: n } : { at_least: n };
  return { left: text.replace(all, ' ').replace(/\s+/g, ' ').trim(), ranges: { [field]: range } };
}

type Pieces = { yes: string[]; any: string[]; no: string[]; sort?: Sort; ranges?: Ranges };
function piecesOf(phrase: string): Pieces {
  if (isWhole(phrase)) return { yes: [phrase], any: [], no: [] };
  const number = boundIn(phrase.toLowerCase());
  if (number) {
    const rest = number.left ? piecesOf(number.left) : { yes: [], any: [], no: [] };
    return { ...rest, ranges: both(number.ranges, rest.ranges) };
  }
  const no: string[] = [];
  const out = (words: string) => { no.push(...split(words, /\s*[,&]\s*|\b(?:and|or|nor|aur|ya|no|not|without)\b/)); return ' '; };
  // "Nut allergy" never asks for nuts. "Gluten free noodles", "free of nuts", "rice without egg", "no onion no garlic". "Non veg" is one word.
  let text = phrase.toLowerCase().replace(/[’‘`´]/g, "'").replace(/[-–]/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/\b(?:allerg\w+|intoleran\w+) (?:to|for|from) (.+)$/, (_, words) => out(words)).replace(/^(.+?) (?:allerg\w+|intoleran\w+)$/, (_, words) => out(words))
    .replace(/\bfree (?:from|of) (.+)$/, (_, words) => out(words))
    .replace(/\b((?:[a-z]+(?: and | or | & |, ?))*(?:tree nuts?|[a-z]+)) free\b/g, (_, words) => out(words))
    .replace(/(?:^|\s)(?:without|no|not|non(?! ?veg)|zero|bina|minus|except)\s+(?:any |too |very |so |much )*(.+)$/, (_, words) => out(words)).trim();
  if (no.length) text = bare(text);
  const list = (at: RegExp) => { const each = split(text, at); return each.length > 1 && each.every(means) ? each : null; };
  const any = isWhole(text) ? null : list(/\b(?:or|ya)\b/);
  if (any) return { yes: [], any, no };
  let sort: Sort | undefined;
  const all = isWhole(text) ? null : list(/\s*[,&]\s*|\b(?:and|aur)\b/);
  // No dish is a dosa and an idli at the same time, so they want either.
  if (all?.every(onMenu) && ![...onTheMenu].some(name => all.every(word => goesBy(name, word)))) return { yes: [], any: all, no };
  const yes = all ?? [bare(text)];
  const left = yes.flatMap(piece => {
    if (!piece || isWhole(piece)) return piece || [];
    const words = piece.split(' ');
    for (const n of [3, 2, 1]) for (const [front, rest] of [[words.slice(0, n), words.slice(n)], [words.slice(-n), words.slice(0, -n)]] as const) {
      const order = front.length === n ? sorts.get(plainWords(front.join(' '))) : undefined;
      if (!order || sort) continue;
      sort = order;
      return rest.length ? [bare(rest.join(' '))].filter(Boolean) : [];
    }
    return piece;
  });
  return { yes: left.map(known), any: [], no: no.map(known), ...(sort && { sort }) };
}

const both = (a: Ranges = {}, b: Ranges = {}): Ranges => Object.fromEntries(([...new Set([...Object.keys(a), ...Object.keys(b)])] as Field[]).map(field => [field, tighter(a[field], b[field])]));

/** A search with every phrase in its lists taken apart. Doing it twice changes nothing. */
export function phrased(input: SearchInput): SearchInput {
  const { with: given, with_any: some, without: none } = input;
  if (!given?.length && !some?.length && !none?.length) return input;
  const [every, any, never] = [given ?? [], some ?? [], none ?? []].map(words => words.map(word => ({ word, ...piecesOf(word) }))) as [(Pieces & { word: string })[], (Pieces & { word: string })[], (Pieces & { word: string })[]];
  const yes: string[] = [], no = never.flatMap(piece => [...piece.no, ...piece.yes, ...piece.any]);
  let either = any.flatMap(piece => (piece.no.length || piece.sort || piece.ranges ? [piece.word] : [...piece.yes, ...piece.any]));
  let order: Sort | undefined;
  let ranges = input.ranges;
  for (const piece of every) {
    // A search has one order. A second one stays a word, and then the answer says that no menu knows it.
    if (piece.sort && (order || input.sort_by)) { yes.push(piece.word); continue; }
    order ??= piece.sort;
    yes.push(...piece.yes);
    no.push(...piece.no);
    if (piece.ranges) ranges = both(ranges, piece.ranges);
    if (piece.any.length) { if (either.length) yes.push(piece.word); else either = piece.any; }
  }
  return present({ ...input, with: yes, with_any: either, without: [...new Set(no)], ...(ranges && { ranges }), ...(order && { sort_by: order.by, sort_order: order.down ? 'desc' : 'asc' }) }) as SearchInput;
}
