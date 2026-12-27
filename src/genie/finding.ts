import { isDeepStrictEqual } from 'node:util';
import { isDrink, isSweet } from '../close.ts';
import type { SearchInput } from '../contract.ts';
import { goesBy, onTheMenu, plainWords } from '../names.ts';
import { isKitchen, meaningOf, noMeat, onScreen, present, sameKitchen, settled, sweets } from '../wants.ts';
import { join } from '../why.ts';
import { capital, heading, inOneLine, inside } from '../wording.ts';
import { anyOfThese, doubts, exactly, inSearch, minus, plus, theirKitchens, type Doubt } from './check.ts';
import { anyKitchen, hourIn, kitchenWishes, minutesIn, priceIn, termsIn, withoutKitchens } from './heard.ts';
import { both, cap, holding } from './intent.ts';
import { kitchensIn } from './kitchens.ts';
import { count as numeral, narrows, numberIn, partsOf, tidy } from './read.ts';
import { numbers, type Find } from './plan.ts';
import type { Choice, Kept, Numbers, Option, Requirement, State } from './store.ts';

// Turns a wish into the search on the table. What holds for every search is put back in, whatever got lost is found again, and
// where two readings are left, the customer gets both of them as buttons.

export type Asked = { search: SearchInput; parts?: Requirement[]; kept: Kept; beside?: State['beside'];
  /** The numbers in it that only compare dishes. */
  passing?: Numbers };
/** The food on the order, as far as a new number is about something else than all of it. */
export type Food = { there: boolean; minutes: number };
const price = ['max_price_inr', 'under_inr'] as const;
const numbered = [...price, 'max_eta_minutes'] as const;
const numbersOf = (search: Numbers): Numbers => present(Object.fromEntries(numbered.map(name => [name, search[name]])));
/** A sweet or a drink, and nothing else. */
const isCool = ({ cuisine, with: all = [], with_any: any = [] }: SearchInput, parts: Requirement[] = []) => {
  const names = [...all, ...any, ...parts.map(part => part.name)].filter(word => !isKitchen(word) && ['name', 'cuisine', 'allergen', 'unsaid'].includes(meaningOf(word).is));
  return cuisine === sweets || (names.length > 0 && names.every(word => isDrink(word) || isSweet(word)));
};
/** They ask for meat, fish or eggs. */
export const meaty = /\b(?:chicken|mutton|lamb|goat|keema|fish|prawns?|shrimps?|crabs?|sea ?food|meat|non[- ]?veg\w*|eggs?|and[ae]|omelett?e|bhurji|bacon|ham|pork|beef)\b/i;
const withMeat = ({ cuisine = '', with: all = [], with_any: any = [] }: SearchInput, parts: Requirement[] = []) => meaty.test([cuisine, ...all, ...any, ...parts.map(part => part.name)].join(' '));
/**
 * The newest number takes the place of the old one. It holds for the whole order, unless there is food on it that it can't be about:
 * "something sweet under 150" after a curry for 286, or "in 20 minutes" after one that takes 28.
 */
function renewed({ one = {}, ...all }: Kept, own: Numbers, food: Food): Kept {
  const [every, each] = [{ ...all }, { ...one }];
  const now = numbersOf(own);
  if (price.some(name => now[name] !== undefined && now[name] !== all[name] && now[name] !== one[name])) {
    const only = present({ max_price_inr: now.max_price_inr, under_inr: now.under_inr });
    for (const name of price) delete each[name];
    if (food.there && cap(Infinity, only) < cap(Infinity, all)) Object.assign(each, only);
    else { for (const name of price) delete every[name]; Object.assign(every, only); }
  }
  const { max_eta_minutes: soon } = now;
  if (soon !== undefined && soon !== all.max_eta_minutes && soon !== one.max_eta_minutes) {
    delete each.max_eta_minutes;
    if (soon < food.minutes) each.max_eta_minutes = soon; else every.max_eta_minutes = soon;
  }
  return present({ ...every, one: Object.keys(each).length ? each : undefined });
}

/** "Under 200 each", "300 per head", "har ek 200 se kam": the price of one, however many they are. */
const forEach = /\d+ ?(?:rs|rupees?|rupaye|bucks|max)? ?(?:each|apiece|per (?:head|person|plate|portion|dish|piece|guest)|a (?:head|person|plate|portion|piece)|har ek|(?:ek|har) (?:plate|bande|insaan|aadmi)\w*)\b|\b(?:each|per (?:head|person|plate|portion|dish|piece|guest)|har ek|(?:har|ek) (?:plate|bande|insaan|aadmi|portion)\w*) (?:\w+ ){0,3}(?:under|below|within|max|less than|at most|up ?to|se kam|\d+)\b/;
/**
 * A new search with everything in it that they have asked for and not taken back: what they avoid, how they eat, what they pay, how
 * long they wait and how spicy they want it. What this wish says anew takes the place of the old. `passing` has numbers that only
 * compare dishes. Where the wish has the same ones, they are no limits of theirs.
 */
export function together(plan: Pick<Find, 'search' | 'parts' | 'free' | 'always'>, avoid: string[], before: Kept = {}, food: Food = { there: false, minutes: 0 }, passing: Numbers = {}): Asked {
  const { parts, always, free } = plan;
  const own = settled(plan.search);
  const brief = numbersOf(Object.fromEntries(numbered.map(name => [name, passing[name] === own[name] ? own[name] : undefined])));
  const lasting: Numbers = present(Object.fromEntries(numbered.map(name => [name, brief[name] === undefined ? own[name] : undefined])));
  let kept: Kept = { ...before, one: { ...before.one } };
  if (always || free.includes('diet')) { delete kept.veg_only; delete kept.jain_only; delete kept.eggs; delete kept.loose; }
  if (always) Object.assign(kept, { veg: { veg_only: true }, vegan: { veg_only: true }, jain: { jain_only: true }, eggetarian: { eggs: true } }[always]);
  // "I'm vegetarian" holds until they take it back. "Something veg" holds until they ask for chicken.
  if ((own.veg_only || own.jain_only) && (kept.loose || !(kept.veg_only || kept.jain_only))) Object.assign(kept, { veg_only: own.veg_only, jain_only: own.jain_only, loose: true });
  else if (kept.loose && withMeat(own, parts)) { delete kept.veg_only; delete kept.jain_only; delete kept.loose; }
  if (noMeat(own) && !kept.veg_only && !kept.jain_only) kept.eggs = true;
  for (const [name, fields] of [['price', price], ['minutes', ['max_eta_minutes']]] as const) if (free.includes(name)) for (const field of fields) { delete kept[field]; delete kept.one![field]; }
  kept = renewed(kept, lasting, food);
  // "Less spicy" is over with spicy, and says nothing about anything else.
  const { spice_level: heat } = own.ranges ?? {};
  if (heat) kept.spice = heat;
  else if (free.includes('spice')) delete kept.spice;
  else if (kept.spice && own.sort_by === 'spice_level') {
    const { at_least, over, at_most, under } = kept.spice;
    const rest = present(own.sort_order === 'asc' ? { at_most, under } : { at_least, over });
    if (Object.keys(rest).length) kept.spice = rest; else delete kept.spice;
  }
  if (!isDeepStrictEqual(kept.spice, before.spice)) delete kept.met;
  const rest = { ...own, exclude_allergens: [...avoid, ...own.exclude_allergens ?? [], ...(always === 'vegan' ? ['dairy', 'egg'] as const : [])] as SearchInput['exclude_allergens'] };
  for (const name of numbered) if (brief[name] === undefined) delete rest[name];
  return { kept, ...(parts && { parts }), ...(Object.keys(brief).length && { passing: brief }), search: both(holding(kept, isCool(own, parts)), rest) };
}
/** The same wish with a limit that a model had left out. */
function withLimits(asked: Asked, bounds: SearchInput, food: Food): Asked {
  const own = settled(bounds);
  const kept = renewed(asked.kept, own, food);
  const [rest, more] = [{ ...asked.search, ranges: { ...asked.search.ranges, ...own.ranges } }, { ...own, ranges: undefined }];
  for (const name of numbered) { delete rest[name]; delete more[name]; }
  return { ...asked, kept, search: both(both(holding(kept, isCool(asked.search, asked.parts)), { ...rest, ...present(more) }), asked.passing ?? {}) };
}

/** A search of theirs with everything in it that holds. */
export const held = (own: SearchInput, kept: Kept, avoid: string[], parts?: Requirement[]): SearchInput => both(holding(kept, isCool(own, parts)), { ...own, exclude_allergens: avoid as SearchInput['exclude_allergens'] });

/** The search on the table without what holds for every search. A follow-up starts from this. */
export function ownPart(search: SearchInput, kept: Kept = {}): SearchInput {
  const { exclude_allergens: _avoid, restaurant_id: _kitchen, ...own } = settled(search);
  const all = holding(kept);
  for (const name of numbered) if (own[name] === all[name]) delete own[name];
  if (all.veg_only) delete own.veg_only;
  if (all.jain_only) delete own.jain_only;
  if (kept.eggs) own.without = own.without?.filter(word => plainWords(word) !== 'meat');
  if (kept.spice && isDeepStrictEqual(own.ranges?.spice_level, kept.spice)) { const { spice_level: _spice, ...ranges } = own.ranges!; own.ranges = Object.keys(ranges).length ? ranges : undefined; }
  return present(own);
}

const simple = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const there = /\b(?:there|here|this|that|same|their|they|them|it|its|kitchen|restaurant|place|wahi|wahin|wahan|yahi|yahan|us|usi|is|isi|inka|unka|unke)\b/;
const nameless = /^\s*(?:the )?(?:same|one|single|this|that|any|some|each|every|both|two|another|other|different|which|what|a|an|my|your|their|good|nice|best|better|nearest|closest|cheapest|new|open|whole) (?:kitchen|restaurant|place|house|hotel|point)s?\s*$/i;
/** Drops every kitchen that a model has made up. Theirs is in their words, in the last search, or in front of them while they say "there". */
export function realKitchens(search: SearchInput, text: string, around: { last: SearchInput; kitchen?: string; choices: Pick<Choice, 'restaurant_name'>[]; bill?: string | null }): SearchInput {
  const said = ' ' + simple(text) + ' ';
  const before = [...around.last.with ?? [], ...around.last.with_any ?? [], ...around.last.without ?? [], ...(around.kitchen ? [around.kitchen] : [])].filter(isKitchen);
  const close = [...around.choices.map(choice => choice.restaurant_name), ...(around.bill ? [around.bill] : []), ...before];
  // "From any kitchen" leaves the one they were looking at.
  const stays = !anyKitchen.test(said);
  // "The same kitchen" is no name.
  const real = (word: string) => !isKitchen(word) || (!nameless.test(word) && (said.includes(' ' + simple(word) + ' ') || said.includes(' ' + simple(word).replace(/ \d+$/, '') + ' ') ||
    (stays && (before.some(name => sameKitchen(name, word)) || (there.test(said) && close.some(name => sameKitchen(name, word)))))));
  return present({ ...search, with: search.with?.filter(real), with_any: search.with_any?.filter(real), without: search.without?.filter(real) });
}

/** The heading always says something about the taste. A button and a question only do when it matters. */
const anyTaste = / of any taste\b/g;
/** Every group of the heading by itself, the way a button says it: "With dairy", "Under ₹300", "Paneer". */
function groupsOf({ search, parts }: Pick<Asked, 'search' | 'parts'>): string[] {
  const { limits, topic } = onScreen(search);
  return heading(limits, parts ? { ...topic, parts } : topic).map(group => inOneLine([group]).replace(anyTaste, '').replace(/^Something\s*/, '').replace(/^no (?=\w)/, 'without ')).filter(Boolean);
}
/** Words that go on from the last search, words that may well start another one, and words that leave no doubt that they do. */
const goesOn = /\b(?:take|filter|leave|throw|weed|rule|cut) (?:\w+ )?out\b|\b(?:remove|hide|exclude|get rid of|hata\w*|nikaa?l\w*)\b|\b(?:[iu]tn[aei] (?:sast|me?he?ng|teekh|tikh|spicy|der|late|door|zyada|kam)\w*|cheaper|costlier|spicier|milder|quicker|faster|sooner|closer|nearer|better|same|still|ones?|it|them|these|those|wal[aei]|w[ao]h[ai]|y[ae]h[ai]|yehi|yeh|(?:is|us|in|un)(?:ko|mein|me)|(?:in|un)he|isse|usse|is se|us se)\b|\bkeep\b.*\b(?:only|just)\b|\b(?:only|just|sirf|bas) the\b|\b(?:filter|narrow)\b|\bless (?:spicy|expensive|hot|costly|money|time|spice|mirch)\b|\b(?:costs?|costing|takes?) less\b|\blower (?:price|priced)\b|\bmore expensive\b|\baur (?:sast|teekh|tikh|jaldi|kam|spicy|halk)/;
const leavesIt = /\b(?:forget|instead|actually|new|start (?:over|again)|never ?mind|leave (?:it|that|this)|rehne do|ja+ne do|chh?odo|chh?od do)\b|\b(?:something|anything|kuch) (?:else|different|alag|aur(?! (?:sast|teekh|tikh|jaldi|kam|spicy|halk)))/;
const startsNew = /\b(?:something|anything|everything|all|some|kuch|koi|sab|food|khana|khane|eat|dish(?:es)?|items?|options?|meals?|menu|things?|want|need|looking|craving|feel|mood|hungry|bhook|chahiye|have|got|sell|breakfast|lunch|dinner|snacks?|supper)\b/;
/**
 * "Cheaper" after "biryani" is cheaper biryani. A model should give the whole new search, and sometimes it gives only the change.
 * Then the rest of the last search goes back in. That needs a message without any food of its own, and a plan that has lost all of it.
 */
export function onTop(raw: string, plan: Find, before: SearchInput, parts: Asked['parts']): Find {
  // The page says "spicy" with a word, and a plan has a range for it.
  const last = settled(before);
  const text = ' ' + tidy(raw) + ' ';
  const terms = termsIn(raw);
  const food = (s: SearchInput) => !!s.cuisine || !!s.restaurant_id || [...s.with ?? [], ...s.with_any ?? []].some(word => !['mark', 'size'].includes(meaningOf(word).is));
  const picked = narrows.test(text) && !parts?.length;
  const how = saysHow(raw, plan, last);
  if (plan.more || plan.parts || (plan.always && !how) || (food(plan.search) && !picked) || !(plan.always || plan.free.length || Object.values(plan.search).flat().length)) return plan;
  // Whoever lifts a limit goes on, and "kuch bhi ho" is no wish for something.
  const lifts = plan.free.length > 0 && !Object.values(plan.search).flat().length;
  if (!how && (leavesIt.test(text) || (startsNew.test(text) && !goesOn.test(text) && !lifts))) return plan;
  const wished = terms.filter(({ meaning, wants }) => wants !== false && !!meaning && ['name', 'cuisine', 'allergen'].includes(meaning.is));
  if (kitchenWishes(raw).some(({ wants }) => wants) || (wished.length && !picked)) return plan;
  if (parts?.length) return { ...plan, parts };
  const fields = ({ max_price_inr, under_inr, max_eta_minutes, ranges = {}, veg_only, jain_only, open_at, without }: SearchInput) => ({
    price: max_price_inr !== undefined || under_inr !== undefined || !!ranges.total_inr, minutes: max_eta_minutes !== undefined || !!ranges.eta_minutes, diet: !!veg_only || !!jain_only, spice: !!ranges.spice_level,
    rating: !!ranges.dish_rating || !!ranges.rating, km: !!ranges.distance_km, hour: open_at !== undefined, out: !!without?.length,
  });
  const [had, has] = [fields(last), fields(plan.search)];
  const names = Object.keys(had) as (keyof typeof had)[];
  const spoken: typeof had = {
    price: priceIn(raw) !== null, minutes: minutesIn(raw) !== null, diet: terms.some(term => term.meaning?.is === 'mark'), spice: terms.some(term => term.meaning?.is === 'taste'), rating: /\brat(?:ed|ing)|\bstar/.test(text),
    km: /\bkm\b|\bkilomet/.test(text), hour: hourIn(raw) !== null, out: terms.some(term => term.wants === false) || kitchenWishes(raw).some(({ wants }) => !wants),
  };
  // With no food to lose, a plan has the last search when it has a part of it that they don't speak about now.
  if (!food(last) && (!names.some(name => had[name]) || names.some(name => had[name] && has[name] && !spoken[name]))) return plan;
  const { with: all = [], with_any: any, without = [], ranges, exclude_allergens = [], ...rest } = plan.search;
  const left: SearchInput = { ...terms.reduce((search, term) => (term.sort ? search : minus(search, term)), last) };
  // "Chinese or North Indian" is over once they pick one of the two.
  if ((left.with_any?.length ?? 0) < (last.with_any?.length ?? 0)) delete left.with_any;
  // A new number takes the place of the old one, and "any price" lifts it.
  const gone = (name: 'price' | 'minutes' | 'spice') => has[name] || plan.free.includes(name);
  const kept = { ...left.ranges };
  if (gone('price')) { delete left.max_price_inr; delete left.under_inr; delete kept.total_inr; }
  if (gone('minutes')) { delete left.max_eta_minutes; delete kept.eta_minutes; }
  if (gone('spice')) delete kept.spice_level;
  for (const name of plan.free) if (name !== 'diet') delete kept[numbers[name]];
  if (plan.free.includes('diet') || all.some(word => { const m = meaningOf(word); return m.is === 'mark' && ['nonveg', 'meat'].includes(m.mark); })) { delete left.veg_only; delete left.jain_only; }
  return { ...plan, search: settled(present({
    ...left, ...rest, ranges: { ...kept, ...ranges }, with: [...left.with ?? [], ...all], with_any: any ?? left.with_any, without: [...left.without ?? [], ...without],
    exclude_allergens: [...left.exclude_allergens ?? [], ...exclude_allergens],
  }) as SearchInput) };
}

/** "It doesn't have to be veg" and "as spicy as you like" name something that they can do without. */
const canDoWithout = /\b(?:not necessarily|(?:doesn'?t|don'?t|need ?n'?t) (?:have to|need to|matter|mind|care)|no need|optional|either way|as \w+ as|zaroori|fara?k|chahe|whatever|(?:it )?can (?:also )?be|bhi chalega|bhi chalegi)\b/;
/** Words around "vegetarian" or "spicy" that name no food: "make it vegetarian", "but spicy, please". */
const howOnly = new Set(('make it them that this these those keep in but and please pls plz be should can could must to all both everything just mein main me chahiye hona kar karo do de dikhao dikha ones one only though by the way i m am we re are is will ll d would like want prefer need so also too then ok okay yes no ' +
  'actually sorry bhai yaar ji ho hai hoon hun hu hain hum sirf bas thoda thodi thode zara sa si a an bit little very more really extra super quite pure strictly strict fully completely options option version').split(' '));
/** "Make it vegetarian" only says how the dishes should be, so it goes on from the last search. Butter chicken can't be, and then a new search is better. */
function saysHow(text: string, { search: { with: all = [], with_any: any = [], without = [], cuisine }, parts }: Pick<Find, 'search' | 'parts'>, last: SearchInput): boolean {
  const own = termsIn(text);
  const how = (is?: string) => is === 'mark' || is === 'taste';
  if (!own.length || parts || cuisine || without.length || !own.every(term => !term.sort && term.wants !== false && how(term.meaning?.is)) || ![...all, ...any].every(word => how(meaningOf(word).is))) return false;
  const rest = own.reduce((left, term) => left.replace(new RegExp(`(?<= )${plainWords(term.said)}(?= )`), ''), ` ${plainWords(tidy(text).replace(/[^\p{L}\p{N}]+/gu, ' '))} `);
  return rest.split(' ').every(word => !word || howOnly.has(word)) && !(own.some(term => term.meaning?.is === 'mark') && withMeat(last));
}
/** "150 se kam mein dikha" has a limit and nothing else. It says no food of its own, so it goes on from the last search. */
const onlyLimits = (text: string, { search: { with: all = [], with_any: any = [], without = [], cuisine }, parts, always }: Find) => !parts && !always && !all.length && !any.length && !without.length && !cuisine && !termsIn(text).some(term => !term.sort) && !kitchensIn(text).length &&
  !/\b(?:something|anything|everything|kuch|koi|what|whats|which|kya|else|new|start|fresh|nay[aei]|instead)\b/.test(tidy(text));
/** Whether their words begin a wish of their own: "whats the quickest veg thing u have" after "anything but paneer". */
const startsOver = (raw: string) => { const text = ` ${tidy(raw)} `; return leavesIt.test(text) || (startsNew.test(text) && !goesOn.test(text)); };
/** Whether a model has carried the food of the last search over. Then it goes on from there, whatever else it says. */
function goesOnWith(text: string, { search, parts }: Find, last: SearchInput): boolean {
  const said = ` ${plainWords(tidy(text))} `;
  const old = new Set([...last.with ?? [], ...last.with_any ?? [], ...(last.cuisine ? [last.cuisine] : [])].filter(word => !['mark', 'taste'].includes(meaningOf(word).is)).map(plainWords));
  return [...search.with ?? [], ...search.with_any ?? [], ...(search.cuisine ? [search.cuisine] : []), ...(parts ?? []).map(part => part.name)].some(word => old.has(plainWords(word)) && !said.includes(` ${plainWords(word)} `));
}
/** "Not the biryanis" speaks of what they are looking at, and wants the others. */
const refusesThese = /^\W*(?:(?:no|nah|hmm+|ok|okay|but|oh)[, ]+)?(?:not|skip|minus|except|without|anything but|everything but) (?:any of )?(?:the|those|these|that)\b(?!.*\b(?:show|find|want|need|give|get|looking|chahiye|dikha\w*)\b)/;
/** "Meat is fine too" and "non veg bhi chalega" take something back, and ask for the same dishes. */
const alsoFine = /\b(?:is|are|would be) (?:also )?(?:fine|ok(?:ay)?|good|al ?right)(?: (?:too|also|as well))?[.! ]*$|\b(?:bhi|also) (?:chal(?:eg[ai]|t[ai])|theek|thik|ok(?:ay)?|fine)\b/;
/** A new wish starts a new search, and "just the veg ones" picks from the last one. Whatever a model has kept of the last one goes, unless they say it again. */
export function fromNow(text: string, given: Find, last: SearchInput, picked = false): Find {
  const before = settled(last);
  // They have taken one of those dishes, so "something spicy" is about the next one, even when a model still thinks of the first.
  const fresh = !given.more && !saysHow(text, given, before) && ((given.fresh && !onlyLimits(text, given)) || startsOver(text)) && (picked || !goesOnWith(text, given, before)) && !refusesThese.test(tidy(text)) && !narrows.test(tidy(text)) && !alsoFine.test(tidy(text));
  const plan: Find = { ...given, fresh: fresh || undefined };
  if (!fresh) return plan;
  const [terms, said] = [termsIn(text), ` ${plainWords(tidy(text))} `];
  const was = new Set([before.with, before.with_any, before.without].flatMap(words => words ?? []).map(plainWords));
  const says = (is: string) => terms.some(term => !term.sort && term.meaning?.is === is);
  const left = (words?: string[]) => words?.filter(word => !was.has(plainWords(word)) || said.includes(` ${plainWords(word)} `) || terms.some(term => !term.sort && inSearch(term, settled({ with: [word] })) === true));
  const { with: all, with_any: any, without, ranges = {}, veg_only, jain_only, cuisine, sort_by, sort_order, ...others } = plan.search;
  // Somebody whose night shift ends at 12:45 doesn't want lunch.
  if (others.open_at?.startsWith('12:') && /\b(?:night|raat|midnight|late)\b/.test(tidy(text)) && !/\b(?:noon|afternoon|lunch|dopahar|pm|din)\b/.test(tidy(text))) others.open_at = '00' + others.open_at.slice(2);
  const ordered = sort_by !== before.sort_by || terms.some(term => term.sort);
  const marked = says('mark');
  const { spice_level: spice, ...rest } = ranges;
  const hot = spice && (says('taste') || terms.some(term => term.sort?.by === 'spice_level') || JSON.stringify(spice) !== JSON.stringify(before.ranges?.spice_level));
  return { ...plan, search: present({
    ...others, with: left(all), with_any: left(any), without: left(without), ranges: hot || Object.keys(rest).length ? { ...rest, ...(hot && { spice_level: spice }) } : undefined,
    cuisine: cuisine === before.cuisine && !says('cuisine') ? undefined : cuisine, veg_only: before.veg_only && !marked ? undefined : veg_only, jain_only: before.jain_only && !marked ? undefined : jain_only,
    ...(ordered && { sort_by, sort_order }),
  }) as SearchInput };
}

/** "And dosa?" after paneer asks for dosa. A model may keep the old dish next to it, and nobody makes a dosa that is paneer as well. */
export function inItsPlace(text: string, plan: Find, last: SearchInput, picked = false): Find {
  const plain = plainWords(tidy(text));
  // "What about something with egg?" after chicken is another dish as well, and none with both.
  const named = termsIn(text).filter(({ meaning, wants }) => (meaning?.is === 'name' || (meaning?.is === 'allergen' && wants === true)) && wants !== false).map(term => term.said);
  if (!named.length || plan.parts || !picked && /\b(?:with|along|both|also|too|together|plus|saath|sath|bhi|dono)\b/.test(plain.replace(/\b(?:something|anything|dish(?:es)?|food|one|ones|any|some) with\b/g, ' '))) return plan;
  const old = [...last.with ?? [], ...last.with_any ?? []].filter(word => meaningOf(word).is === 'name' && !isKitchen(word) && !` ${plain} `.includes(` ${plainWords(word)} `));
  const goes = (word: string) => old.includes(word) && ![...onTheMenu].some(name => goesBy(name, word) && named.some(other => goesBy(name, other)));
  const { with: all, with_any: any } = plan.search;
  return [...all ?? [], ...any ?? []].some(goes) ? { ...plan, search: present({ ...plan.search, with: all?.filter(word => !goes(word)), with_any: any?.filter(word => !goes(word)) }) } : plan;
}

export const doesNotMatter = "Doesn't matter";
/** What makes the difference between two searches, as the labels of two buttons. */
export function apart(one: Pick<Asked, 'search' | 'parts'>, two: Pick<Asked, 'search' | 'parts'>): [string, string] {
  const [a, b] = [groupsOf(one), groupsOf(two)];
  const only = (some: string[], others: string[]) => capital(some.filter(group => !others.includes(group)).join(', '));
  const [here, there] = [only(a, b) || doesNotMatter, only(b, a) || doesNotMatter];
  // "With nuts" goes with "Without nuts", and not with the names on the labels.
  const [, thing = ''] = here.match(/^With (\w+)$/) ?? [];
  const m = meaningOf(thing);
  return [here, m.is === 'allergen' && there === 'Without ' + join(m.labels.map(label => label.replaceAll('_', ' ')), 'or') ? 'Without ' + thing : there];
}

/** Between a number and its dish: "2 plates of spicy dosa". */
const between = '(?:(?:x|plates?|portions?|servings?|pieces?|cups?|glass|glasses|bowls?|of|the|ka|ki|ke|large|regular|small|full|special|combo|spicy|mild|hot|veg|sweet|cold|good|nice) ){0,3}';
/** "3 dosas" and "dosa x2": how many they want of the one dish that they name. */
function countOfDish(text: string): number | undefined {
  const plain = plainWords(tidy(withoutKitchens(text)));
  const dishes = termsIn(text).filter(({ meaning, wants, sort }) => !sort && wants !== false && (meaning?.is === 'name' || meaning?.is === 'cuisine')).map(term => term.said);
  const found = [...new Set(dishes.flatMap(said => {
    const [, n] = new RegExp(`\\b${numeral} ${between}${said}s?\\b`).exec(plain) ?? new RegExp(`\\b${said}s? x ?(\\d{1,2})\\b`).exec(plain) ?? [];
    return n ? [numberIn(n)] : [];
  }))];
  return found.length === 1 && found[0]! > 1 && found[0]! <= 99 ? found[0] : undefined;
}

export type Either = { asks: string; options: Option[] };
export const optionOf = (label: string, { search, parts, kept, passing }: Asked): Option => ({ label, search, kept, ...(parts && { parts }), ...(passing && { passing }) });
/** Both readings of a message as one short question. Null when they come to the same. */
export function either(one: Asked, two: Asked, hi: boolean): Either | null {
  const [a, b] = apart(one, two);
  if (a === b) return null;
  const options = [optionOf(a, one), optionOf(b, two)];
  if (a === doesNotMatter) return either(two, one, hi);
  if (b === doesNotMatter) return { options, asks: hi ? `${a} chahiye, ya koi farak nahi padta?` : `Should it be ${inside(a)}, or doesn't that matter?` };
  const [or, ya] = / (?:or|ya) /.test(a + b) ? [', or', ', ya'] : [' or', ' ya'];
  // On a button "Sweet" is enough.
  const [this_, that] = [a, b].map(label => inside(label).replace(/^(?:sweet|spicy|mild)$/, hi ? 'kuch $&' : 'something $&'));
  return { options, asks: hi ? `Aapka matlab ${this_}${ya} ${that}?` : `Did you mean ${this_}${or} ${that}?` };
}

/** Whether they say how they eat, next to the name of a dish such as "veg thali". */
const saysVeg = (text: string) => termsIn(text).some(term => term.meaning?.is === 'mark' && term.wants !== false);
const list = /^(?:the|an?|some|any|please|pls|with|and|or|only|just|something|anything|want|like|i|we|need|give|show|me|us|kuch|chahiye|dikhao|wal[aei]|mein|hi|bhi|aur|thoda|very|really|quite|bit|food|dish(?:es)?|khana|it|should|be|is|must|has|have|to)$/;
/**
 * "Dessert can wait, show us dosas" and "enough street food, what is the hottest thing you have?" name something that they don't
 * want now. A model that leaves it out has understood it, as long as it has heard another part. A diet or an allergen always counts.
 */
function setAside(text: string, term: Doubt['missing'][number], search: SearchInput): boolean {
  if (term.sort || term.wants !== null || ['allergen', 'mark'].includes(term.meaning!.is)) return false;
  const clauses = tidy(text).split(/\s*(?:[,;.!?]+|\b(?:but|now|instead|lekin|magar|ab)\b)\s*/).filter(Boolean);
  const own = clauses.find(clause => plainWords(clause).includes(term.said));
  if (!own || clauses.length < 2) return false;
  const heard = (clause: string) => termsIn(clause).some(other => (other.sort ? search.sort_by === other.sort.by : inSearch(other, search) === true));
  const left = plainWords(own).split(' ').filter(word => !term.said.split(' ').includes(word) && !list.test(word));
  return left.length > 0 && !heard(own) && clauses.some(clause => clause !== own && heard(clause));
}
/**
 * Holds a model's search against the customer's own words. What they said clearly is put back in. What could be meant another way
 * comes back as a question, and so does a number that has no place yet.
 */
export function inTheirWords(text: string, given: Asked, hi: boolean, free: Find['free'] = [], food: Food = { there: false, minutes: 0 }): Asked & { question?: Either; spare?: number } {
  let asked = given;
  let search = anyOfThese(text, theirKitchens(text, exactly(text, asked.search)));
  let doubt: Doubt = doubts(text, search, asked.parts, free);
  if (Object.keys(doubt.bounds).length) { asked = withLimits({ ...asked, search }, doubt.bounds, food); ({ search } = asked); }
  // "Without nuts" is plain enough. Nobody has to ask about it, and leaving it out could hurt somebody. The search itself says it
  // when the menu knows nothing about a word, such as "light".
  // Neither has anybody to ask about a dish that they call by its whole name. It takes the place of one from the last search.
  const said = ' ' + plainWords(text) + ' ';
  for (const term of doubt.missing) {
    if (setAside(text, term, search)) continue;
    const whole = onTheMenu.has(term.said) && term.wants !== false;
    // A model may have made "veg" and "manchurian" of a veg manchurian.
    const others = (words?: string[]) => words?.filter(word => meaningOf(word).is !== 'name' || isKitchen(word) || (said.includes(' ' + plainWords(word) + ' ') && !plainWords(word).split(' ').every(part => term.said.split(' ').includes(part))));
    if (whole) search = present({ ...search, with: others(search.with), with_any: others(search.with_any), ...(term.said.startsWith('veg ') && !asked.kept.veg_only && !saysVeg(text) && { veg_only: undefined }) });
    // They have said it, and the model has left it out. Only "dairy" alone can be a wish as well as the opposite of one.
    if (whole || term.wants !== null || term.sort || (term.meaning!.is !== 'allergen' && (term.meaning!.is === 'unsaid' || !canDoWithout.test(tidy(text))))) search = plus(search, term);
  }
  doubt = doubts(text, search, asked.parts, free);
  doubt.missing = doubt.missing.filter(term => !setAside(text, term, search));
  // "3 dosas, please": the number in front of a dish is how many they want.
  const count = asked.parts || search.quantity !== undefined ? undefined : countOfDish(text);
  if (count !== undefined && doubt.spare.includes(count)) {
    search = { ...search, quantity: count };
    doubt = doubts(text, search, asked.parts, free);
  }
  // A limit for each of them is a limit for one portion.
  if (search.quantity !== undefined && forEach.test(tidy(text))) {
    const [n, all] = [search.quantity, (price: number | undefined) => (price === undefined ? undefined : price * search.quantity!)];
    const range = search.ranges?.total_inr;
    const every = <T extends Numbers>(limits: T): T => present({ ...limits, max_price_inr: all(limits.max_price_inr), under_inr: all(limits.under_inr) }) as T;
    if (n > 1) search = present({ ...every(search), ...(range && { ranges: { ...search.ranges, total_inr: Object.fromEntries(Object.entries(range).map(([side, price]) => [side, price * n])) } }) }) as SearchInput;
    if (n > 1) asked = { ...asked, kept: { ...every(asked.kept), ...(asked.kept.one && { one: every(asked.kept.one) }) } };
  }
  // Whatever their words have added to the search holds from now on as well.
  const heard = (search: SearchInput): Asked => ({ ...asked, ...together({ search, parts: asked.parts, free: [] }, [], asked.kept, food, asked.passing) });
  const now = heard(search);
  if (doubt.turned.length) {
    // Their words first, and then what the model makes of them.
    const read = (theirs: boolean) => heard(anyOfThese(text, doubt.turned.reduce((all, term) => plus(minus(all, term), term, (term.wants !== false) === theirs), search)));
    const question = either(read(true), read(false), hi);
    if (question) return { ...now, question };
  }
  const [missing] = doubt.missing;
  if (missing) {
    const question = either(heard(doubt.missing.reduce((all, term) => plus(all, term), search)), now, hi);
    if (question) return { ...now, question };
  }
  return { ...now, ...(doubt.spare.length && { spare: doubt.spare[0] }) };
}

/** A search as part of a sentence: "something with dairy, under ₹300". What they avoid goes without saying. */
export function titleOf(search: SearchInput): string {
  const { limits, topic } = onScreen({ ...search, exclude_allergens: undefined });
  return inside(inOneLine(heading(limits, topic)).replace(anyTaste, '').replace(/^Something, /, 'Something '));
}

/** What Genie could show in the place of words that no menu can answer, the best idea first. Whether there is any of it is another question. */
export function instead(silent: string[], { search, parts, kept }: Asked, avoid: string[], hi: boolean, before: Kept = kept): Either[] {
  const gone = new Set(silent.map(word => plainWords(word)));
  const left = (words?: string[]) => words?.filter(word => !gone.has(plainWords(word)));
  const rest = present({ ...search, with: left(search.with), with_any: left(search.with_any), without: left(search.without) }) as SearchInput;
  const wants = (words?: string[]) => (words ?? []).filter(word => gone.has(plainWords(word)));
  const one = (label: string, more: SearchInput, asks: string): Either => ({ asks, options: [optionOf(label, { search: settled({ ...rest, ...more }), parts, kept })] });
  const ideas: Either[] = [];
  // A label knows dairy, and not cheese.
  const part = [...wants(search.with), ...wants(search.with_any)].map(meaningOf).find(m => m.is === 'allergen' && !isDrink(m.said));
  const whole = part?.is === 'allergen' ? part.labels[0]! : null;
  if (whole && !avoid.includes(whole)) {
    const name = whole.replaceAll('_', ' ');
    ideas.push(one(`With ${name}`, { with: [...rest.with ?? [], name] }, hi ? `${capital(name)} wali dishes dikhaun?` : `Shall I show you dishes with ${name}?`));
  }
  if (wants(search.without).some(word => /^(?:onions?|garlic|pyaa?z|lahsun|lehsun)$/.test(plainWords(word)))) ideas.push(one('Jain dishes', { jain_only: true }, hi ? 'Jain dishes inke bina banti hain. Woh dikhaun?' : 'Jain dishes are made without onion and garlic. Shall I show you those?'));
  // "Haggis under 200" still has the price.
  const own = ownPart(rest, before);
  return [...ideas, Object.keys(own).length || parts ? one('Show them anyway', {}, hi ? `Phir bhi ${titleOf(rest)} dikhaun?` : `Shall I show you ${titleOf(rest)} anyway?`)
    : one('Best rated first', { sort_by: 'dish_rating', sort_order: 'desc' }, hi ? 'Sabse achhi rating wali dishes dikhaun?' : 'Shall I show you the best rated dishes?')];
}

/** No dish is two dishes at once. "Dal makhani with jeera rice" is a set, with as many of each as they say. */
export function asSet<T extends { search: SearchInput; parts?: Requirement[] }>(text: string, plan: T): T {
  const { with: all = [] } = plan.search;
  const whole = [...new Set(all.map(plainWords))].filter(word => onTheMenu.has(word));
  if (whole.length < 2 || plan.parts) return plan;
  const { quantity, ...search } = plan.search;
  return { ...plan, search: present({ ...search, with: all.filter(word => !whole.includes(plainWords(word))) }), parts: whole.map(name => ({ name, quantity: countOfDish(partsOf(text).find(part => plainWords(part).includes(name)) ?? '') ?? 1 })) };
}

/** The parts of a message that don't speak of what was put aside. A model may have said the verb again: "add one pav bhaji" for "and one pav bhaji". */
function partsWithout(text: string, rest: string): string[] | null {
  const aside = new Set(termsIn(rest).filter(term => !term.sort).map(term => term.said));
  const parts = partsOf(text);
  const own = parts.filter(part => { const said = termsIn(part).map(term => term.said); return !said.length || !said.every(word => aside.has(word)); });
  // "Remove it" names no dish, and has something to do in it all the same.
  return aside.size && own.length < parts.length && own.some(part => termsIn(part).length || /\b(?:remove|delete|drop|cancel|take (?:it|this|that|them) (?:off|out|away)|hata\w*|nikaa?l\w*)\b/i.test(part)) ? own : null;
}
/** Their words for what is done now, without the ones that a model has put aside for later. */
export function withoutRest(text: string, rest: string | undefined): string {
  if (!rest) return text;
  const at = text.toLowerCase().indexOf(rest.toLowerCase());
  const tidied = (words: string) => words.replace(/^[\s,;.]*(?:(?:and then|and also|and|then|also|aur phir|aur|phir|plus)\b[\s,;.]*)*/i, '').replace(/(?:[\s,;.]*\b(?:and then|and also|and|then|also|aur phir|aur|phir|plus))*[\s,;.]*$/i, '').trim();
  if (at >= 0) return tidied(text.slice(0, at) + ' ' + text.slice(at + rest.length)) || text;
  const others = partsWithout(text, rest);
  if (others) return others.join(', ');
  // A model may have put the name of a dish in the place of "it".
  const aside = new Set(plainWords(tidy(rest)).split(' '));
  const own = partsOf(text).filter(part => { const words = plainWords(part).split(' '); return words.filter(word => aside.has(word)).length * 2 <= words.length; });
  return own.length && own.length < partsOf(text).length ? own.join(', ') : text;
}

const starts = { find: /^(?:show|find|search|suggest|recommend|dikha\w*|dhoond\w*|give me something|i (?:also )?want something)\b/, change: /^(?:add|remove|delete|swap|replace|cancel|empty|make it (?=\d|one\b|two|three|four|five|six|seven|eight|nine|ten|double|triple)|hata\w*|daal\w*|nikaal\w*)\b/ };
/** The part of a message that is a thing of its own and hasn't been done yet. `found` has what was looked for: adding that comes next anyway. */
export function leftOver(text: string, did: 'find' | 'look' | 'change', found: string[] = []): string | undefined {
  const parts = tidy(text).replace(/[.!?]+$/, '').split(/\s*(?:[,;.]|\b(?:and then|and also|then|and|also|phir|aur phir|aur|plus)\b)\s*/).filter(part => part && !/^(?:please|pls|thanks|thank you|ok|okay|genie|yaar|bhai|hey|hi|hello|so|well|sorry)$/.test(part));
  if (parts.length < 2) return undefined;
  const names = found.map(plainWords);
  const others = parts.filter(part => (did !== 'find' && starts.find.test(part)) || (did !== 'change' && starts.change.test(part) && !names.some(name => plainWords(part).includes(name))));
  return others.length && others.length < parts.length ? others.join(' and ') : undefined;
}
/**
 * A message without the dish that has been put aside for later, such as "and a coke". Only another dish is a thing of its own:
 * a limit or an allergy belongs to everything they say.
 */
export function apartFrom(text: string, rest: string | undefined): string {
  if (!rest) return text;
  const at = text.toLowerCase().indexOf(rest.toLowerCase());
  const own = at < 0 ? partsWithout(text, rest) : null;
  if (at < 0 && !own) return text;
  const left = own ? own.join(', ') : (text.slice(0, at) + ' ' + text.slice(at + rest.length)).replace(/[\s,]*\b(?:and|aur|plus|with)?\s*$/i, '');
  const dish = ({ meaning, wants, sort }: ReturnType<typeof termsIn>[number]) => !sort && wants !== false && (meaning?.is === 'name' || meaning?.is === 'cuisine');
  const aside = termsIn(rest!);
  // "Wrap them as a present" has something to do in it, and no wrap to eat.
  const [, verb] = /^\W*(?:(?:and|also|then|please|aur) )*(\w+) (?:them|it|this|that|these|those|everything|both)\b/i.exec(rest!) ?? [];
  if (verb && aside.length > 0 && aside.every(term => term.said === verb.toLowerCase())) return left;
  // What they avoid is heard in the whole message, wherever it stands.
  const avoided = ({ meaning, wants }: ReturnType<typeof termsIn>[number]) => wants === false && meaning?.is === 'allergen';
  return aside.some(dish) && aside.every(term => dish(term) || avoided(term)) && termsIn(left).some(dish) ? left : text;
}
