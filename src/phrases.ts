/**
 * Phrases the way people say them, such as "north indian food", "gluten free" and "cheap biryani". The dictionary in wants.ts knows
 * what a word means. This takes a phrase apart first and puts every piece where it belongs, so that a search finds the same
 * dishes however it was written down. Only the server needs it.
 */
import type { SearchInput } from './contract.ts';
import { isDish, isFood } from './close.ts';
import { mend } from './genie/spelling.ts';
import { goesBy, onTheMenu, plainWords } from './names.ts';
import { countOf, isKitchen, isManner, listed, meaningOf, oneName, present, sortOf, tighter, type Field, type Range, type Ranges, type Sort } from './wants.ts';

/** "Lowest price", "least cost": each of the first words with each of the others. */
const each = (first: string, then: string) => first.split(',').flatMap(word => then.split(',').map(thing => `${word} ${thing}`)).join(',');
const [cost, wait, heat] = ['price,cost,rate,daam,keemat', 'time,wait,delivery time,cooking time,cook time,prep time,waiting time,samay,waqt', 'spicy,hot,spice,spiciness,heat,teekha,teekhi,teekhe,tikha,tikhi,tikhe,mirch,mirchi'];
/** Words for an order: whoever says "cheap" wants the cheapest first. */
export const orders = new Map(([
  ['total_inr', false, each('lowest,least,smallest,sabse kam', cost) + ',costs the least,cost the least,costs least,cost least,costing the least,costing least,least costly,by price,price wise,cheap,cheaper,cheapest,sasta,saste,sasti,affordable,lowest price,low price,lower price,lowest priced,lower priced,least expensive,less expensive,costs less,cost less,costing less,less money,budget friendly,kam daam,kam paise,kam keemat'],
  ['total_inr', true, each('highest,most,sabse zyada', cost) + ',costs the most,cost the most,costs most,cost most,costing the most,most costly,expensive,costly,costliest,priciest,most expensive,mehnga,mehenga,mehngi,mahanga'],
  ['eta_minutes', false, each('least,shortest,lowest,sabse kam', wait) + ',takes the shortest,takes the least,by time,sabse pehle aa,sabse pehle aaye,sabse pehle aayega,sabse pehle aayegi,sabse pehle pahunche,sabse pehle pahunchega,sabse pehle mile,sabse pehle mil,quick,quicker,quickest,fast,faster,fastest,soonest,sooner,less time,kam time,asap,jaldi,turant,earliest'],
  ['eta_minutes', true, 'slow,slowest,takes the longest,take the longest,takes longest,take longest,longest time,longest wait,most time'],
  ['dish_rating', true, each('highest,best,top,most,sabse achhi,sabse zyada', 'kitchen rating,restaurant rating,dish rating,food rating,customer rating,star rating') + ',rating sabse zyada,rating sabse achhi,rating sabse acchi,rating sabse upar,by rating,by ratings,rating wise,best,highest rating,best rating,top rating,most rating,most stars,highest stars,best stars,sabse achhi rating,sabse acchi rating,sabse zyada rating,top rated,best rated,better rated,rate highest,rate best,rated highest,rated best,highest rated,higher rated,well rated,high rated,highly rated,top,sabse accha,sabse achha,sabse acha,sabse acchi,sabse achhi,sabse achi,sabse acche,sabse achhe,sabse ache,sabse badhiya'],
  ['dish_rating', false, 'worst,worst rated,lowest rated,lowest rating,worst rating,least rated'],
  ['spice_level', false, each('least,lowest,less,kam,sabse kam', heat) + ',mildest,milder'],
  ['spice_level', true, each('most,highest,sabse,sabse zyada', heat) + ',spicier,hotter,spiciest,hottest,zyada teekha,zyada teekhi,zyada spicy'],
  ['distance_km', false, each('least,shortest,lowest,sabse kam', 'distance,door,way') + ',by distance,near,nearest,nearer,nearby,closest,closer,close by,nazdeek,sabse paas,zyada paas,sabse nazdeek,zyada nazdeek'], ['distance_km', true, 'farthest,furthest'],
] satisfies [Field, boolean, string][]).flatMap(([by, down, words]) => words.split(',').map(word => [word, { by, down }] as const)));

/** More of them, for a phrase that somebody searches for. In a message, "my budget is 500" asks for no order at all. */
const more = new Map(([
  ['total_inr', false, 'inexpensive,budget,low cost,economical,reasonable,reasonably priced,value for money,on a budget,at a good price'],
  ['eta_minutes', false, 'quickly,soon,fast delivery,quick delivery,express delivery'], ['dish_rating', true, 'good rating,good ratings,high rating,high ratings,good reviews,great reviews'],
] satisfies [Field, boolean, string][]).flatMap(([by, down, words]) => words.split(',').map(word => [word, { by, down }] as const)));
const orderIn = (words: string) => orders.get(plainWords(words)) ?? more.get(plainWords(words)) ?? more.get(words);

/** These say nothing about a dish, whatever they stand next to. */
const around = new Set(('food foods dish dishes meal meals item items option options thing things stuff bite bites something anything some any kind kinds type types cuisine recipe recipes tasty yummy delicious nice good ' +
  'portion portions serving servings size sized lunch dinner tonight delivery delivered for from of in with a an the my me us really please khana kuch koi wala wali wale ka ki ke').split(' '));
/** Two words that mean something else than each of them does. */
const whole = new Set('fast food,junk food,best seller,best sellers,best selling,comfort food,finger food,main course,side dish,side dishes'.split(','));
const onMenu = (word: string) => [...onTheMenu].some(name => goesBy(name, word));
const isSweet = (word: string) => { const m = listed(word); return m?.is === 'cuisine' && m.cuisines[0] === 'Desserts'; };
const isWhole = (phrase: string) => !!listed(phrase) || isManner(phrase) || isKitchen(phrase) || onTheMenu.has(plainWords(phrase)) || whole.has(plainWords(phrase)) || oneName.test(phrase.toLowerCase());
/** Whether the menu can do something with this word by itself. */
const means = (word: string) => !!listed(word) || !!orderIn(word) || onMenu(word);

/** "Fruits" are on no menu here, and "fruit" is. */
function known(phrase: string): string {
  if (isWhole(phrase) || onMenu(phrase)) return phrase;
  const one = plainWords(phrase).replace(/(?<=\p{L}{3})s\b/gu, '');
  return onMenu(one) || listed(one) ? one : phrase;
}
/** "Street food" keeps its second word, because "street" alone is nothing to eat. */
export const withoutFillers = (phrase: string) => phrase.split(/\s+/).filter((word, i, all) => !around.has(plainWords(word)) || (i > 0 && !listed(all[i - 1]!) && !!listed(`${all[i - 1]} ${word}`))).join(' ');
/** The same without the words that say nothing. Empty when there was nothing else. What nobody here understands stays as it was said. */
function bare(phrase: string): string {
  if (isWhole(phrase)) return phrase;
  const left = withoutFillers(phrase).split(' ').filter(Boolean);
  // "High in protein" and "protein rich" ask for protein.
  const amount = left.find(word => countOf(plainWords(word)));
  if (amount && !isManner(left.join(' '))) return amount;
  const said = left.join(' ');
  // Nobody has "rice with dal", and then it is called the way they said it.
  if (/ with /.test(phrase) && !onMenu(said) && left.every(word => isFood(word) && !listed(word))) return phrase.replace(/^(?:an?|the|some|any) /, '');
  return !left.length || isWhole(said) || isDish(said) || left.some(means) ? said : phrase;
}
const menu = [...onTheMenu].sort((a, b) => b.length - a.length);
/** Nobody sells one dish that is a dosa and an idli at the same time. Whoever names both wants each of them. */
const apart = (words: string[]) => words.length > 1 && !menu.some(name => words.every(word => goesBy(name, word)));
const number = '\\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten';
const counted = new RegExp(`\\b(?:and|aur|with|plus|an?|${number})\\b`, 'g');
/** Whole dishes next to each other, and nothing else: "dal makhani jeera rice", "one masala dosa and two idli sambar". */
function dishesIn(phrase: string): string[] | null {
  let left = ` ${plainWords(phrase)} `;
  const found: [at: number, name: string][] = [];
  for (const name of menu) {
    const at = left.indexOf(` ${name} `);
    if (at < 0) continue;
    found.push([at, name]);
    left = left.slice(0, at + 1) + ' '.repeat(name.length) + left.slice(at + 1 + name.length);
  }
  return found.length > 1 && !left.replace(counted, '').trim() ? found.sort(([a], [b]) => a - b).map(([, name]) => name) : null;
}
const split = (words: string, at: RegExp) => words.split(at).map(word => bare(word.trim())).filter(Boolean);

const most = 'for|under|below|less than|cheaper than|up ?to|at most|within|in|max(?:imum)?(?: of)?|(?:not|no) more than';
const least = 'over|above|more than|at least|min(?:imum)?(?: of)?';
/** "Between 200 and 300", "200 to 300 rupees", "30-40 minutes". */
const span = /\b(?:between|from)? ?(?:₹|rs\.?|inr)? ?(\d[\d,]*(?:\.\d+)?) ?(?:and|to|-|–) ?(?:₹|rs\.?|inr)? ?(\d[\d,]*(?:\.\d+)?)(?: ?(rupees?|rs|inr|bucks|₹|min(?:ute)?s?|stars?|rating))?(?![\w.])/;
/** "4 star", "rated 4+", "4.5 and above". */
const stars = /\b(?:(?:rated|rating(?: of)?) (\d(?:\.\d)?)(?:\+| (?:and|or) (?:above|more|higher|up))?|(\d(?:\.\d)?)\+?[ -]?(?:stars?|rated|rating)(?: (?:and|or) (?:above|more|higher|up))?)(?![\w.])/;
/** "300 max", "300 or less". */
const after = /(?:₹|rs\.?|inr)? ?(\d[\d,]*)(?: ?(rupees?|rs|inr|bucks|₹|min(?:ute)?s?))? (?:max(?:imum)?|or (?:less|under|below)|at most)(?![\w.])/;
const bound = new RegExp(`(?:\\b(rated|rating) )?\\b(?:(${most})|(${least})) (?:₹|rs\\.?|inr)? ?(\\d[\\d,]*(?:\\.\\d+)?)(?: ?(rupees?|rs|inr|bucks|₹|min(?:ute)?s?|stars?|rating))?(?![\\w.])`);
/** "Under 300", "within 30 minutes" and "rated above 4" are numbers, and a search has its own place for those. */
function boundIn(text: string): { left: string; ranges: Ranges } | null {
  const without = (part: string) => text.replace(part, ' ').replace(/\s+/g, ' ').trim();
  const [pair, low, high, kind = ''] = span.exec(text) ?? [];
  if (pair && Number(low!.replaceAll(',', '')) < Number(high!.replaceAll(',', '')) && (kind || /^(?:between|from)\b|₹|rs|inr/.test(pair.trim()) || Number(low) >= 50)) {
    const range = { at_least: Number(low!.replaceAll(',', '')), at_most: Number(high!.replaceAll(',', '')) };
    return { left: without(pair), ranges: { [kind.startsWith('min') ? 'eta_minutes' : /^(?:star|rating)/.test(kind) || range.at_most <= 5 ? 'dish_rating' : 'total_inr']: range } };
  }
  const [all, rated, up, down, digits, unit = ''] = bound.exec(text) ?? [];
  if (!all) {
    const [asStars, one, two] = stars.exec(text) ?? [];
    if (asStars && Number(one ?? two) <= 5) return { left: without(asStars), ranges: { dish_rating: { at_least: Number(one ?? two) } } };
    const [closing, end, of = ''] = after.exec(text) ?? [];
    if (closing && Number(end!.replaceAll(',', '')) >= 5) return { left: without(closing), ranges: { [of.startsWith('min') ? 'eta_minutes' : 'total_inr']: { at_most: Number(end!.replaceAll(',', '')) } } };
    return null;
  }
  const n = Number(digits!.replaceAll(',', ''));
  const field: Field = unit.startsWith('min') ? 'eta_minutes' : rated || /^(?:star|rating)/.test(unit) ? 'dish_rating' : 'total_inr';
  // "In 5" could be anything, and nobody pays ₹5 for a meal.
  if (field === 'total_inr' && !unit && !/₹|rs|inr/.test(all) && (n < (up === 'for' ? 50 : 20) || up === 'in')) return null;
  const strict = /^(?:under|below|less|cheaper|over|above|more)/.test(up ?? down!);
  const range: Range = up ? (strict ? { under: n } : { at_most: n }) : strict ? { over: n } : { at_least: n };
  return { left: without(all), ranges: { [field]: range } };
}

const joined = /\s*[,&]\s*|\b(?:and|aur)\b/;
/** Kitchens of different kinds: nobody makes Chinese South Indian food. "Healthy and sweet" only says what it should be like. */
function kindsApart(words: string[]) {
  const kinds = words.map(word => { const m = listed(word); return plainWords(word) === 'biryani' ? ['Biryani'] : m?.is === 'cuisine' && !/^(?:sweet|healthy|meeth\w*)$/i.test(word) ? m.cuisines : null; });
  return words.length > 1 && kinds.every((some, i) => some?.length && !kinds.slice(0, i).some(before => before!.some(cuisine => some.includes(cuisine))));
}
const isMark = (word: string) => ['mark', 'taste', 'size'].includes(listed(word)?.is ?? '');
/** Whether a list holds things that no single dish can be. */
const twoWishes = (words: string[], text: string) => apart(words) && (kindsApart(words) ||
  /(?:\b(?:and|aur|with|plus)|[,&+]) ?(?:something|some|an?|kuch) /.test(text) || (words.every(word => (onMenu(word) && !isMark(word)) || isSweet(word)) && words.some(onMenu)));
/** What is good enough when something else sets the order: "cheap and best" is the cheapest of the dishes rated 4 or more. */
const enough = ({ by, down }: Sort): Ranges => (by === 'dish_rating' && down ? { dish_rating: { at_least: 4 } } : by === 'eta_minutes' && !down ? { eta_minutes: { at_most: 30 } } :
  by === 'spice_level' ? { spice_level: down ? { at_least: 3 } : { at_most: 2 } } : by === 'distance_km' && !down ? { distance_km: { at_most: 5 } } : {});

type Pieces = { yes: string[]; any: string[]; no: string[]; sorts: Sort[]; ranges?: Ranges; portions?: number };
/** What says nothing about a dish: every kitchen here is open now, and no menu says how many a dish is for. */
const asides = new RegExp(`\\b(?:please|pls|plz|mujhe|hame?in|humein|chahiye|dikhao|dikha do|milega|but|only|costing|priced(?: at)?|arriving|delivered|(?:that|which) (?:costs?|contains?|has|have|arrives?|comes?|reach(?:es)?|will (?:come|arrive|reach)|can be delivered))\\b|\\b(?:that(?:'s| is| are) |which (?:is|are) |currently )?(?:open|available|serving|delivering)(?: right)? now\\b|\\b(?:currently|right now)\\b|\\b(?:that|which) (?:is|are)\\b|\\bfor (?:${number})(?: (?:people|persons?|adults|friends|guests|of us))?(?=$|[^\\w ]| (?:and|with|for|under|up|within|from|below|less|at)\\b)`, 'g');
/** "Show me", "I want", "places that serve". */
const opening = /^(?:something like |(?:an? |one )?(?:plate|bowl|serving) of |please |can (?:i|you|we) |could (?:i|you|we) |i(?:'d| would) (?:like|love) (?:to )?|i(?:'m| am) (?:looking for|searching for|craving|in the mood for) |(?:looking|searching|search|craving) (?:for )?|(?:i|we) (?:want|need|feel like) (?:to )?|either |(?:show|find|get|give|bring|order|buy|have|eat|fetch|suggest|recommend)(?: me| us)? |(?:the )?(?:restaurants?|places?|kitchens?|eateries|outlets|joints) (?:with|for|serving|selling|offering|(?:that|which) (?:have|has|serves?|sells?|offers?|makes?|do|does)) )+/;
/** "Biryani places". A kitchen can have such a word in its name. */
const closing = / (?:restaurants?|places?|kitchens|eatery|eateries|outlets?|joints?)$/;
/** "Two biryanis", "3 plates of idli". */
const several = new RegExp(`^(${number}) (?:x |(?:plates?|portions?|servings?|orders?) (?:of )?)?(?=\\p{L})`, 'u');
const units = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

/** Signs, hours and Hinglish around a number in the words that `boundIn` knows. */
const spoken = (text: string) => text.replace(/\/-/g, ' ').replace(/<=|≤/g, ' at most ').replace(/>=|≥/g, ' at least ').replace(/</g, ' under ').replace(/>/g, ' over ')
  .replace(/\bhalf an? hour\b/g, '30 minutes').replace(/\b(?:an|one) hour\b/g, '60 minutes').replace(/\b(\d(?:\.\d)?) ?(?:hours?|hrs?)\b/g, (_, n) => `${Number(n) * 60} minutes`)
  .replace(/(\d[\d,]*)(?: ?(rupaye|rupees?|rs|min(?:ute)?s?))? se (?:kam|neeche|niche)\b/g, (_, n, unit = '') => `under ${n} ${unit === 'rupaye' ? 'rupees' : unit}`.trim())
  .replace(/(\d[\d,]*)(?: ?(rupaye|rupees?|rs|min(?:ute)?s?))? (?:tak|ke andar)\b/g, (_, n, unit = '') => `at most ${n} ${unit === 'rupaye' ? 'rupees' : unit}`.trim())
  .replace(/\beggless\b/g, 'egg free').replace(/\b(?:good|high|great|nice|excellent) (?:ratings?|reviews?)\b/g, 'best rated')
  // "Around 300" is up to 300, the way Genie reads it.
  .replace(/\b(?:around|about|approx(?:imately)?\.?|roughly|close to) (?:₹|rs\.? ?|inr )?(\d[\d,]*)(?: ?(rupees?|rs|min(?:ute)?s?))?(?![\w.])/g, (_, n, unit = '') => `at most ${n} ${unit || 'rupees'}`);

function piecesOf(phrase: string): Pieces {
  // "Biryani restaurant" is no name of a kitchen.
  const ends = phrase.toLowerCase().trim().replace(closing, '');
  if (ends !== phrase.toLowerCase().trim() && (isDish(ends) || onMenu(ends) || listed(ends))) return piecesOf(ends);
  if (isWhole(phrase)) return { yes: [phrase], any: [], no: [], sorts: [] };
  const none: Pieces = { yes: [], any: [], no: [], sorts: [] };
  const clear = spoken(phrase.toLowerCase());
  if (clear !== phrase.toLowerCase()) return piecesOf(clear.replace(/\s+/g, ' ').trim());
  const bounds = boundIn(phrase.toLowerCase());
  if (bounds) {
    const rest = bounds.left ? piecesOf(bounds.left) : none;
    return { ...rest, ranges: both(bounds.ranges, rest.ranges) };
  }
  const short = phrase.toLowerCase().replace(/[’‘`´]/g, "'").replace(asides, ' ').replace(/\s+/g, ' ').trim().replace(opening, '');
  if (/^(?:all|any|every|everything)?$/.test(short)) return none;
  if (short !== phrase.toLowerCase().trim()) return piecesOf(short);
  const [front, count] = several.exec(short) ?? [];
  if (front && [isDish, onMenu, listed].some(food => food(short.slice(front.length)))) return { ...piecesOf(short.slice(front.length)), portions: Number(count) || units.indexOf(count!) };
  // "Masala dosa from Dosa Express 24"
  const [, what, where] = /^(.+?) (?:from|at) (?:the )?(.+)$/.exec(phrase.trim()) ?? [];
  if (where && isKitchen(where)) { const rest = piecesOf(what!); return { ...rest, yes: [...rest.yes, where] }; }
  const no: string[] = [];
  /** "No nuts" ends there. "Non spicy biryani" and "bina nuts ka biryani" go on with what they do want. */
  const out = (words: string) => {
    const all = words.split(' ');
    for (let n = Math.min(3, all.length - 1); n && !isWhole(words); n--) {
      const [front, rest] = [all.slice(0, n).join(' '), all.slice(n).join(' ').replace(/^(?:k[aei]|wal[aei]) /, '')];
      if (listed(front) && !/^(?:(?:and|or|nor|aur|ya)\b|&|,)/.test(rest) && !front.endsWith(',') && piecesOf(rest).yes.some(means)) { no.push(front); return ` ${rest} `; }
    }
    no.push(...split(words, /\s*[,&]\s*|\b(?:and|or|nor|aur|ya|no|not|without)\b/));
    return ' ';
  };
  // "Nut allergy" never asks for nuts. "Gluten free noodles", "free of nuts", "rice without egg", "no onion no garlic". "Non veg" is one word.
  let text = phrase.toLowerCase().replace(/[’‘`´]/g, "'").replace(/[-–]/g, ' ').replace(/\s+/g, ' ').trim()
    .replace(/\b(?:allerg\w+|intoleran\w+) (?:to|for|from) (.+)$/, (_, words) => out(words)).replace(/^(.+?) (?:allerg\w+|intoleran\w+)$/, (_, words) => out(words))
    .replace(/\bfree (?:from|of) (.+)$/, (_, words) => out(words))
    .replace(/\b((?:[a-z]+(?: and | or | & |, ?))*(?:tree nuts?|[a-z]+)) free\b/g, (_, words) => out(words))
    .replace(/(?:^|\s)(?:without|no|not|non(?! ?veg)|zero|bina|minus|except)\s+(?:any |too |very |so |much )*(.+)$/, (_, words) => out(words)).trim();
  if (no.length) text = bare(text);
  const list = (at: RegExp) => { const each = split(text, at); return each.length > 1 && each.every(means) ? each : null; };
  // "Veg and non-veg" is everything.
  if (/^veg(?:etarian)?(?: | ?\/ ?)(?:(?:and|or|both|aur|ya) )?non ?veg(?:etarian)?(?: both)?$/.test(text)) return { yes: [], any: [], no, sorts: [] };
  const any = isWhole(text) ? null : list(/\s*\/\s*|\b(?:or|ya)\b/);
  if (any) return { yes: [], any, no, sorts: [] };
  const all = isWhole(text) ? null : list(joined);
  // "Paneer with rice", "biryani and something sweet". "Idli with sambar" is one dish.
  const beside = isWhole(text) ? null : list(/\s*[,&+]\s*|\b(?:and|aur|with|plus)\b/);
  const each = isWhole(text) ? null : dishesIn(text) ?? (beside?.some(word => onTheMenu.has(plainWords(word)) || isSweet(word)) ? beside : all);
  if (each && twoWishes(each, text)) return { yes: [], any: each, no, sorts: [] };
  // "Veg and tasty" is one wish that a menu can answer, and "dessert and drinks" are two. Nobody has "dosa and coke", and that is one answer.
  const loose = all || isWhole(text) || !joined.test(text) ? [] : split(text, joined);
  const yes = all ?? (loose.length === 1 || loose.some(word => !means(word) && !isDish(word) && !isFood(plainWords(word))) ? loose : [bare(text)]);
  const sorts: Sort[] = [];
  /** "Cheap", "best" and "quickest" at either end say in which order, and what is left says what. */
  const without = (piece: string): string[] => {
    if (!piece || isWhole(piece)) return piece ? [piece] : [];
    const words = piece.split(' ');
    for (const n of [3, 2, 1]) for (const [some, rest] of [[words.slice(0, n), words.slice(n)], [words.slice(-n), words.slice(0, -n)]] as const) {
      const order = some.length === n ? orderIn(some.join(' ')) : undefined;
      if (!order) continue;
      sorts.push(order);
      return without(bare(rest.join(' ').replace(/^(?:and|aur|or|with) | (?:and|aur|or|with)$/g, '')));
    }
    return [piece];
  };
  return { yes: yes.flatMap(without).map(known), any: [], no: no.map(known), sorts };
}

const both = (a: Ranges = {}, b: Ranges = {}): Ranges => Object.fromEntries(([...new Set([...Object.keys(a), ...Object.keys(b)])] as Field[]).map(field => [field, tighter(a[field], b[field])]));

/** "All of these" can't be two whole dishes, or the food of two kinds of kitchens. They get either. */
export function eachDish(input: SearchInput): SearchInput {
  const words = [...new Set(input.with)];
  const either = [words.filter(word => onTheMenu.has(plainWords(word))), words.filter(word => listed(word)?.is === 'cuisine')].find((some, i) => (i ? kindsApart(some) : apart(some)));
  return !either || input.with_any?.length ? input : present({ ...input, with: words.filter(word => !either.includes(word)), with_any: either }) as SearchInput;
}

/** The same search with one more order. A search has one. The price goes first, and the other becomes a limit that everybody can see. */
export function alsoBy(search: SearchInput, sort: Sort): SearchInput {
  const now = sortOf(search);
  if (now?.by === sort.by) return search;
  const [first, second] = now && sort.by !== 'total_inr' ? [now, sort] : [sort, now];
  const ranges = both(search.ranges, second ? enough(second) : {});
  return present({ ...search, sort_by: first.by, sort_order: first.down ? 'desc' : 'asc', ranges: Object.keys(ranges).length ? ranges : undefined }) as SearchInput;
}

/** "Dessert" and "sweet" are one wish, and so are "milk" and "dairy". A word that no menu knows is only like itself. */
const sense = (word: string) => { const { said, ...m } = meaningOf(word); return JSON.stringify(Object.keys(m).length > 1 ? m : { ...m, said }); };
const onceEach = (words: string[]) => [...new Map(words.map(word => [sense(word), word] as const).reverse()).values()].reverse();
/** A search with every phrase in its lists taken apart. Doing it twice changes nothing. */
export function phrased(input: SearchInput): SearchInput {
  const { with: given, with_any: some, without: none } = input;
  if (!given?.length && !some?.length && !none?.length) return input;
  const [every, any, never] = [given ?? [], some ?? [], none ?? []].map(words => words.map(mend).map(word => ({ word, ...piecesOf(word) }))) as [(Pieces & { word: string })[], (Pieces & { word: string })[], (Pieces & { word: string })[]];
  const yes: string[] = [], no = never.flatMap(piece => [...piece.no, ...piece.yes, ...piece.any]);
  let either = any.flatMap(piece => (piece.no.length || piece.ranges ? [piece.word] : [...piece.yes, ...piece.any]));
  let ranges = input.ranges;
  for (const piece of every) {
    yes.push(...piece.yes);
    no.push(...piece.no);
    if (piece.ranges) ranges = both(ranges, piece.ranges);
    if (piece.any.length) { if (either.length) yes.push(piece.word); else either = piece.any; }
  }
  // An order that was chosen for the whole search stays.
  const sorts = [...every, ...any].flatMap(piece => piece.sorts);
  const order = sortOf(input) ?? sorts.find(sort => sort.by === 'total_inr') ?? sorts[0];
  for (const sort of sorts) if (sort.by !== order!.by) ranges = both(ranges, enough(sort));
  const portions = input.quantity ?? every.find(piece => piece.portions)?.portions;
  return present({ ...input, ...(portions && { quantity: portions }), with: onceEach(yes), with_any: onceEach(either), without: onceEach(no), ...(ranges && Object.keys(ranges).length && { ranges }), ...(order && !input.sort_by && { sort_by: order.by, sort_order: order.down ? 'desc' : 'asc' }) }) as SearchInput;
}
