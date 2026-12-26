import type { SearchInput } from '../contract.ts';
import { plainWords } from '../names.ts';
import { isKitchen, isManner, meaningOf, present, sameKitchen, settled, sortOf, tighter, type Field, type Range, type Ranges, type Sort } from '../wants.ts';
import { allOfThese, anyOfThese, asksHours, doubts, inSearch, plus, theirKitchens, asHotAsTheySay } from './check.ts';
import { countsIn } from './change.ts';
import { hourIn, kitchenWishes, numbersIn, termsIn, withoutKitchens, type Term } from './heard.ts';
import { amountsIn, measures, sideOf } from './measure.ts';
import { okay } from './exact.ts';
import { kitchensIn } from './kitchens.ts';
import type { About, Change, Find, Look, Plan } from './plan.ts';
import { asks, mine, picksOne, placesIn, tidy } from './read.ts';
import { mend } from './spelling.ts';
import type { Requirement } from './store.ts';

// Where their own words leave no doubt, those count, whatever a model has made of them. It mixes up things that lie close together:
// the dishes in front of somebody and all the others, a kitchen and its dishes, a rating and a rating, less and more. This holds
// its whole plan against the words before anybody acts on it. It never makes a wish of its own, and never makes a change.

export type Around = {
  /** The search on the table, without what holds for every search. */
  last: SearchInput;
  /** How many dishes are on the table, and whether anything is on the bill or on its way. */
  dishes: number; bill: boolean; orders: boolean;
};

/** Every limit of a search in one form, and back. */
const limitsOf = ({ max_price_inr, under_inr, max_eta_minutes, ranges = {} }: SearchInput): Ranges => ({ ...ranges,
  ...((max_price_inr ?? under_inr) !== undefined && { total_inr: present({ ...ranges.total_inr, at_most: max_price_inr, under: under_inr }) as Range }),
  ...(max_eta_minutes !== undefined && { eta_minutes: { ...ranges.eta_minutes, at_most: max_eta_minutes } }) });
const withLimits = ({ max_price_inr: _most, under_inr: _under, max_eta_minutes: _wait, ranges: _ranges, ...rest }: SearchInput, limits: Ranges): SearchInput =>
  settled(present({ ...rest, ranges: Object.keys(limits).length ? limits : undefined }) as SearchInput);
/** A model says "less than 30 minutes" with a 29, because minutes are whole. */
const isAbout = (value: number, n: number) => value === n || value === n - 1;

/** A search with every number where their words put it, when they say what it is a number of. A model may have lost it, or taken it for something else. */
function withTheirNumbers(text: string, search: SearchInput, last: SearchInput, lost: boolean): SearchInput {
  const amounts = amountsIn(text);
  if (!amounts.length) return search;
  const [before, limits] = [limitsOf(last), limitsOf(search)];
  for (const { n, field, range } of amounts) {
    let there = false;
    for (const [other, has] of Object.entries(limits) as [Field, Range][]) {
      const left = Object.fromEntries((Object.entries(has) as [keyof Range, number][]).filter(([, value]) => !(/_minutes$/.test(other) ? isAbout(value, n) || value === n * 60 : value === n)));
      if (Object.keys(left).length === Object.keys(has).length) continue;
      // The same number of something else can be from the search before.
      if (other !== field && JSON.stringify(has) === JSON.stringify(before[other])) continue;
      there = true;
      if (Object.keys(left).length) limits[other] = left; else delete limits[other];
    }
    if (!there && !lost) continue;
    // A new limit takes the place of the old one on the same side.
    const { at_most, under, at_least, over } = limits[field] ?? {};
    const [low, high] = ['at_least' in range || 'over' in range, 'at_most' in range || 'under' in range];
    limits[field] = present({ ...(!low && { at_least, over }), ...(!high && { at_most, under }), ...range }) as Range;
    if (!Object.keys(limits[field]).length) delete limits[field];
  }
  // "At most level 1" is no wish for the spiciest dish.
  const { sort_by, sort_order, ...rest } = search;
  const idle = sort_by && sort_by !== last.sort_by && amounts.some(({ field }) => field === sort_by) && !termsIn(text).some(term => term.sort) && !/\b(?:sort\w*|order(?:ed)? by|asc\w*|desc\w*|low(?:est)? (?:to|first)|high(?:est)? (?:to|first)|first|top|pehl[ae]|upar)\b/i.test(text);
  return withLimits((idle ? rest : search) as SearchInput, limits);
}

/** A search with every number on the side where their words put it: "nothing before 45 minutes" starts there, and "in 30 minutes" takes a dish of exactly 30. */
function onTheirSide(text: string, search: SearchInput): SearchInput {
  const limits = limitsOf(search);
  let turned = false;
  for (const n of numbersIn(withoutKitchens(text))) {
    const side = sideOf(text, n);
    if (!side) continue;
    for (const [field, range] of Object.entries(limits) as [Field, Range][]) {
      const [end] = (Object.entries(range) as [keyof Range, number][]).filter(([, value]) => (field === 'eta_minutes' ? isAbout(value, n) : value === n)).map(([key]) => key);
      const key = side.least ? side.strict ? 'over' : 'at_least' : side.strict ? 'under' : 'at_most';
      if (!end || (end === key && range[end] === n)) continue;
      const { [end]: _wrong, ...others } = range;
      limits[field] = { ...others, [key]: n };
      turned = true;
    }
  }
  return turned ? withLimits(search, limits) : search;
}

/** A search that measures what they speak about: the rating of a kitchen instead of a dish, and the time it cooks instead of the time until it's here. */
function onTheirScale(text: string, search: SearchInput, last: SearchInput): SearchInput {
  const [before, limits] = [limitsOf(last), limitsOf(search)];
  let { sort_by } = search;
  for (const [from, to] of Object.entries(measures(text)) as [Field, Field][]) {
    // What was there before stays what it was.
    if (sort_by === from && (last.sort_by !== from || termsIn(text).some(term => term.sort?.by === to))) sort_by = to;
    const range = limits[from];
    if (!range || JSON.stringify(range) === JSON.stringify(before[from])) continue;
    limits[to] = tighter(limits[to], range);
    delete limits[from];
  }
  return withLimits(present({ ...search, sort_by }) as SearchInput, limits);
}

/** "Not so spicy" after "spicy" turns the spice around. A model may keep the old side next to the new one, and no dish is on both. */
function withoutTheOther(search: SearchInput, last: SearchInput): SearchInput {
  const [before, limits] = [limitsOf(last), limitsOf(search)];
  let changed = false;
  for (const [field, range] of Object.entries(limits) as [Field, Range][]) {
    const [low, high] = [range.at_least ?? range.over, range.at_most ?? range.under];
    if (low === undefined || high === undefined || low < high || (low === high && range.over === undefined && range.under === undefined)) continue;
    const left = Object.fromEntries(Object.entries(range).filter(([end, value]) => before[field]?.[end as keyof Range] !== value));
    if (!Object.keys(left).length || Object.keys(left).length === Object.keys(range).length) continue;
    limits[field] = left;
    changed = true;
  }
  return changed ? withLimits(search, limits) : search;
}

/** "Not dosa, show me idli" and "make it street food" let go of what they were looking at. A model may keep it next to the new wish. */
function withoutTheOld(text: string, search: SearchInput, last: SearchInput): SearchInput {
  const terms = termsIn(text);
  const among = (word: string, words: string[] = []) => words.some(other => plainWords(other) === plainWords(word));
  const old = (word: string) => among(word, [...last.with ?? [], ...last.with_any ?? [], ...(last.cuisine ? [last.cuisine] : [])]);
  // "Teekhe wale" are the spicy ones.
  const has = (word: string, term: Term) => inSearch(term, { with: [word] }) === true || inSearch(term, settled({ with: [word] })) === true;
  const more = /\b(?:both|also|too|along|together|plus|bhi|dono|or|and|as well|besides|aur|ya|either)\b/.test(tidy(text));
  const spoken = (word: string) => terms.some(term => !term.sort && has(word, term));
  const cuisine = !/\b(?:both|also|too|along|together|plus|bhi|dono)\b/.test(tidy(text)) && terms.some(term => term.meaning?.is === 'cuisine' && term.wants !== false);
  const goes = (word: string) => old(word) && !isKitchen(word) && (terms.some(term => !term.sort && term.wants === false && has(word, term)) ||
    (cuisine && meaningOf(word).is === 'cuisine' && !spoken(word)));
  // Dosa, and then "what about idli?" is no wish for either of them, unless they say so.
  const either = !more && search.with_any?.some(word => !old(word) && spoken(word)) && !last.with_any?.length;
  const gives = (word: string) => goes(word) || (either && old(word) && !isKitchen(word) && !spoken(word));
  // "Only the vegetarian ones" narrows what they had. A model that asks for either of the two would show them everything else as well.
  const held = (word: string) => !more && !spoken(word) && !among(word, last.with_any) && !goes(word) && (old(word) || termsIn(word).some(term => !term.sort && inSearch(term, last) === true));
  const { with_any: any = [] } = search;
  const alike = (a: string, b: string) => meaningOf(a).is === meaningOf(b).is;
  // The same after "dosa or idli": both are fine, as long as they are vegetarian.
  const choice = any.filter(word => among(word, last.with_any));
  const narrows = (word: string) => !more && choice.length > 1 && spoken(word) && !old(word) && !choice.some(other => alike(word, other));
  const stays = any.filter(word => narrows(word) || (held(word) && !any.some(other => spoken(other) && alike(word, other))));
  if (stays.length) search = settled({ ...search, with: [...search.with ?? [], ...stays], with_any: any.filter(word => !stays.includes(word)) });
  const [one] = search.cuisine && goes(search.cuisine) ? [undefined] : [search.cuisine];
  if (one === search.cuisine && !search.with?.some(goes) && !search.with_any?.some(gives)) return search;
  // Leaving out what they don't want any more would be right as well, and says nothing new.
  const gone = (words?: string[]) => words?.filter(word => !terms.some(term => !term.sort && term.wants === false && has(word, term) && old(word)));
  return settled(present({ ...search, cuisine: one, with: search.with?.filter(word => !goes(word)), with_any: search.with_any?.filter(word => !gives(word)), without: gone(search.without) }) as SearchInput);
}

/** A model may keep "street" of "street food". Then the whole phrase counts, as they have said it. */
function inFull(text: string, search: SearchInput): SearchInput {
  let full = search;
  for (const term of termsIn(text)) {
    const said = term.said.split(' ');
    // "Fried" and "rice" find nothing, because no menu tells what is fried.
    const torn = [...full.with ?? [], ...full.with_any ?? [], ...full.without ?? []].some(word => isManner(word) && said.includes(plainWords(word)));
    if (term.sort || said.length < 2 || (inSearch(term, full) !== null && !torn)) continue;
    const isPart = (word: string) => { const parts = plainWords(word).split(' '); return parts.length < said.length && parts.every(part => said.includes(part)) && !termsIn(text).some(other => other.said === parts.join(' ')); };
    for (const list of ['with', 'with_any', 'without'] as const) {
      const words = full[list];
      if (words?.some(isPart)) full = { ...full, [list]: [...words.filter(word => !isPart(word)), term.said] };
    }
  }
  return full === search ? search : settled(full);
}

/** The part of a search that this message speaks about. A model also sends what they were looking at before. */
function ofThisMessage(text: string, search: SearchInput, last: SearchInput): { test: SearchInput | null; sort: Sort | null } {
  const terms = termsIn(text);
  const spoken = new Set(plainWords(tidy(text)).split(' '));
  const known = terms.filter(term => !term.sort).reduce((all, term) => plus(all, term), {} as SearchInput);
  // A word that no menu knows is still a word of theirs.
  const others = (words: string[] = []) => words.filter(word => !isKitchen(word) && plainWords(word).split(' ').every(part => spoken.has(part)) && !terms.some(term => plainWords(word) === term.said));
  const numbers = numbersIn(withoutKitchens(text));
  const limits = Object.fromEntries((Object.entries(limitsOf(search)) as [Field, Range][]).filter(([, range]) => (Object.values(range) as number[]).some(value => numbers.some(n => isAbout(value, n)))));
  const words = theirKitchens(text, anyOfThese(text, known));
  const test = withLimits(present({ ...words, with: [...words.with ?? [], ...others(search.with)], with_any: [...words.with_any ?? [], ...others(search.with_any)], without: [...words.without ?? [], ...others(search.without)] }) as SearchInput, { ...limitsOf(words), ...limits });
  const sort = sortOf(search);
  return { test: Object.keys(test).length ? test : null, sort: terms.find(term => term.sort)?.sort ?? (sort && sort.by !== last.sort_by ? sort : null) };
}

const premises = /\b(?:kitchens?|restaurants?|places?|outlets?|who|where|kahan)\b/;
/** "Which restaurants are open at 1 am?" asks for kitchens, and "food from a kitchen that is open at 1 am" for food. */
const listsKitchens = /\b(?:which|what|any|all|list|kaun ?s[aei]|kaun kaun s[aei]|koi) (?:of the |other )?(?:kitchens?|restaurants?|places?|outlets?)\b/;
/** "Sort them by rating" is no question. */
const puts = /\b(?:sort|arrange|rank|order(?: them| these| those| it)? by|line them up)\b|\bfirst\s*(?:$|[.!,]|please|pls)/;
/** "Is there one that comes sooner?" looks further than the dishes in front of them, and "which one comes first?" doesn't. */
const beyond = /\bisse (?:jaldi|sast[aei]|kam|achh?[aei]|teekh[aei]|halk[aei])\b|\b(?:any|anything|something|is there|are there|do you have|got|koi|kuch|aur)\b.*\b(?:cheaper|costs? less|less (?:expensive|spicy|time)|quicker|faster|sooner|earlier|milder|spicier|nearer|closer|(?:better|higher) rated|sast[aei]|jaldi)\b/;
/** "The best rated ones, please", "cheaper, please" and "sirf veg dikhao" want to see dishes, and "the best rated one" is a single dish. */
const wantsToSee = /\b(?:ones|dishes|items|options|wale|show|dikha\w*|want|need|chahiye|only|just|sirf|bas|keval|cheaper|quicker|faster|sooner|milder|spicier|nearer|closer|better|less)\b|\b(?:thod[aei]|aur|zyada|bit|isse) (?:sast[aei]|kam|jaldi|teekh[aei]|tikh[aei]|paas|mild|spicy)\b/;
/** Words that point at the dishes on the table. */
const pointing = /\b(?:these|those|them|they|ones?|here|in there|table|inme(?:in)?|in ?mein|in (?:sab|dono|teeno)|yeh?|yahan|wal[aei]|which|kaun ?s[aei]|kis\w*)\b/;
/** What somebody asks who wants to see the food of a kitchen, and not hear about the kitchen. */
const serves = /\b(?:what (?:all )?(?:can i (?:get|have|order|eat)|do (?:they|you) (?:have|serve|sell|make)|does (?:it|\w+(?: \w+)?) (?:have|serve|sell|make)|is there(?: to eat)?)|kya(?: kya)? (?:mil(?:ta|te|ega|enge|raha|sakta)|hai|kha sakt[ei])(?: hai| hain)?|menu)\b/;
const whenOpen = /\b(?:when|what time|how (?:early|late|soon)|kab|kitne baje|kis (?:time|waqt))\b/;
const atKitchens = (at: string[]) => at.some(label => /^(?:kitchens?|restaurants?)$/i.test(label));
const isLabel = (label: string) => /^(?:[SBR]\d+|table|these|bill|cart|basket|orders?)$/i.test(label);
/** What a question tests and compares, as a search. */
export const asSearch = ({ test, sort, open_at }: Pick<Look, 'test' | 'sort' | 'open_at'>): SearchInput => present({ ...test, open_at, ...(sort && { sort_by: sort.by, sort_order: sort.down ? 'desc' : 'asc' }) }) as SearchInput;

/** The search that their own words make, when nothing in them can be read two ways. */
function inTheirWords(text: string): SearchInput | null {
  const amounts = amountsIn(text);
  // "Spice level 4" asks for a number, and not for something spicy.
  const terms = termsIn(text).filter(term => !(term.meaning?.is === 'taste' && amounts.some(({ field }) => field === 'spice_level')));
  // Nobody knows whether "dairy" alone is wanted or to be left out.
  if (terms.some(term => !term.sort && term.wants === null && term.meaning?.is === 'allergen')) return null;
  const [hour, counts] = [hourIn(text), countsIn(text).filter(n => n > 1 && n < 100 && !amounts.some(amount => amount.n === n))];
  const search = present({ ...theirKitchens(text, anyOfThese(text, terms.reduce((all, term) => plus(all, term), {} as SearchInput))), open_at: hour ?? undefined, quantity: counts.length === 1 ? counts[0] : undefined }) as SearchInput;
  return terms.length || amounts.length || Object.keys(search).length ? search : null;
}

/** "Meat is fine too" lifts a limit, and asks for no meat. */
const meatIsFine = new RegExp(`\\b(?:meat|non[ -]?veg\\w*) ${okay}|\\b(?:don'?t|do not) mind (?:any |some |the )?(?:meat|non[ -]?veg\\w*)\\b`);

function meantBySearch(plan: Find, text: string, { last, dishes }: Around): Find | Look | Change {
  if ((last.veg_only || last.jain_only) && meatIsFine.test(tidy(text))) return { do: 'change', what: 'allow', words: ['meat'], ...(plan.rest && { rest: plan.rest }) };
  let { search } = plan;
  // "Earliest opening, please" asks for an hour, and for no food.
  if (asksHours(text) && hourIn(text) === null && !termsIn(text).some(term => !term.sort)) {
    const named = kitchensIn(text);
    return { do: 'look', at: named.length ? named : ['kitchens'], about: ['hours'], test: null, sort: null, ...(plan.rest && { rest: plan.rest }) };
  }
  // A model that sends nothing at all has lost what they said. Then their own words are the search.
  if (!Object.values(search).flat().length && !plan.parts && !plan.always && !plan.free.length) {
    const own = inTheirWords(text);
    if (own) [plan, search] = [{ ...plan, more: false }, own];
  }
  search = withTheirNumbers(text, inFull(text, withoutTheOld(text, allOfThese(text, search, last), last)), last, true);
  search = asHotAsTheySay(text, withoutTheOther(onTheirScale(text, onTheirSide(text, search), last), last));
  // "A bit less spicy" after something spicy is milder than that, whatever number a model puts there.
  const { at_least: hot } = last.ranges?.spice_level ?? {};
  if (hot && /\b(?:less (?:spicy|hot|heat|spice)|milder|kam (?:spicy|teekh\w*|tikh\w*|mirch\w*))\b/.test(tidy(text)) && !numbersIn(text).length) search = present({ ...search, ranges: { ...search.ranges, spice_level: { under: hot } } }) as SearchInput;
  // "Sweets, but no combos" says again what they are looking at. It got lost, and it isn't in question.
  for (const term of doubts(text, search, plan.parts, plan.free).missing) if (!term.sort && term.wants !== false && inSearch(term, last)) search = plus(search, term);
  // A model looks for food that is there at 1 am, and they have asked who is open.
  if (search.open_at && Object.keys(search).length === 1 && !plan.parts && listsKitchens.test(tidy(text))) return { do: 'look', at: ['kitchens'], about: ['hours'], test: null, sort: null, open_at: search.open_at, ...(plan.rest && { rest: plan.rest }) };
  // "Which of these are Chinese?" is about the dishes in front of them, and looks for no others.
  // "Show me only the North Indian ones of these" wants to see them.
  if (dishes && picksOne(text) && (asks.test(tidy(text)) || !/\b(?:only|just|sirf|bas|keval|show|dikha\w*)\b/.test(tidy(text)))) {
    const own = ofThisMessage(text, search, last);
    if (own.test || own.sort) return { do: 'look', at: ['table'], about: [], ...own, ...(plan.rest && { rest: plan.rest }) };
  }
  return { ...plan, search };
}

const namesFood = ({ with: all = [], with_any: any = [], cuisine }: SearchInput) => !!cuisine || [...all, ...any].some(word => !isKitchen(word) && ['name', 'cuisine'].includes(meaningOf(word).is));
function meantByQuestion(plan: Look, text: string, { last, dishes, bill, orders }: Around): Find | Look {
  const plain = tidy(text);
  let { at, test, sort, about, open_at } = plan;
  // "When do they open tomorrow morning?" asks for an hour. A model may put in one of its own.
  if (open_at && whenOpen.test(plain) && hourIn(text) !== open_at && !numbersIn(text).some(n => n === Number(open_at!.slice(0, 2)) || n === (Number(open_at!.slice(0, 2)) % 12 || 12))) [open_at, about] = [undefined, [...new Set([...about, 'hours' as const])]];
  if (test) test = onTheirScale(text, onTheirSide(text, withTheirNumbers(text, inFull(text, test), {}, false)), {});
  const scale = measures(text);
  sort &&= { ...sort, by: scale[sort.by] ?? sort.by };
  about = about.map((topic): About => (topic === 'rating' && scale.dish_rating ? 'kitchen_rating' : topic === 'minutes' && scale.eta_minutes ? 'cooking' : topic === 'cooking' && scale.prep_minutes ? 'minutes' : topic));
  // "The first or the second, which is nearer?" compares these two, and no others.
  const spots = dishes ? placesIn(plain, dishes) : [];
  if (spots.length > 1 && at.length && at.every(label => /^(?:table|these)$/i.test(label))) at = spots.map(spot => 'S' + spot);
  // "Which of these are Chinese?" is about all of them, and not about the first.
  // Two of them are what a model has picked out: "which of the two veg ones comes first?"
  if (dishes && !spots.length && picksOne(text) && at.length === 1 && at.every(label => /^S\d+$/i.test(label))) at = ['table'];
  // "Is the second one less than 150?" wants a yes or a no.
  const onlyDishes = at.length > 0 && at.every(label => /^(?:S\d+|table|these)$/i.test(label));
  if (!test && !sort && onlyDishes && asks.test(plain) && about.every(topic => ['everything', 'price', 'minutes', 'rating', 'spice', 'km'].includes(topic))) {
    const own = withTheirNumbers(text, {}, {}, true);
    if (Object.keys(own).length) [test, about] = [own, []];
  }
  // "Is the first one Chinese?" and "which of these are large?" want a yes or a no as well, and not only what it is.
  const values: Partial<Record<About, string>> = { cuisine: 'cuisine', diet: 'mark', size: 'size' };
  if (!test && !sort && onlyDishes && about.length === 1 && values[about[0]!] && (picksOne(text) || (asks.test(plain) && !/\b(?:how|what|which|why|kitn\w*|kais\w*)\b/.test(plain))) && termsIn(text).some(term => !term.sort && term.meaning?.is === values[about[0]!])) {
    [test, about] = [ofThisMessage(text, {}, {}).test, []];
  }
  // "Bada wala dikhao" wants to see the large ones, and nothing about the one that a model has picked out.
  const like = termsIn(text).filter(term => !term.sort && term.wants !== false && ['size', 'mark', 'cuisine', 'taste'].includes(term.meaning?.is ?? ''));
  if (!test && !sort && !about.length && !open_at && onlyDishes && !spots.length && like.length && wantsToSee.test(plain) && !asks.test(plain) && !plan.unknown) {
    return { do: 'find', search: like.reduce((all, term) => plus(all, term), {} as SearchInput), free: [], ...(plan.rest && { rest: plan.rest }) };
  }
  // "Which one is hotter?" compares them. Both may be spicy.
  const compares = termsIn(text).find(term => term.sort)?.sort;
  if (compares && !sort && test && onlyDishes && Object.keys(limitsOf(test)).join() === compares.by && !amountsIn(text).length) {
    [sort, test] = [compares, withLimits(test, {})];
    if (!Object.keys(test).length) test = null;
  }
  // The kitchens that they name are the ones they ask about, unless they point at a dish.
  const named = kitchensIn(text);
  if (named.length && !at.some(isLabel) && (atKitchens(at) || !at.length || at.some(isKitchen))) {
    at = named;
    const others = (words?: string[]) => words?.filter(word => !named.some(name => sameKitchen(name, word)));
    if (test) test = present({ ...test, with: others(test.with), with_any: others(test.with_any), without: others(test.without) }) as SearchInput;
    if (test && !Object.keys(test).length) test = null;
  }
  // "From Masala Kitchen 17 or Spice Express 89" and "what can I get from there?" ask for their food, and compare nothing.
  if (named.length && at.every(isKitchen) && !wordsIn(withoutKitchens(text).replace(serves, ' ')).length &&
    (serves.test(plain) || (!asks.test(plain) && /\b(?:from|se|food|khana|something|anything|kuch|show|dikha\w*)\b/.test(plain)))) {
    const [wanted, others] = [true, false].map(yes => kitchenWishes(text).filter(({ wants }) => wants === yes).map(({ name }) => name)) as [string[], string[]];
    return { do: 'find', search: present({ ...(wanted.length > 1 ? { with_any: wanted } : { with: wanted }), without: others }) as SearchInput, free: [], ...(plan.rest && { rest: plan.rest }) };
  }
  // A kitchen has one rating.
  if (sort?.by === 'dish_rating' && (atKitchens(at) || at.some(isKitchen))) sort = { ...sort, by: 'rating' };
  // "Where is my food?" is about the order that is on its way, and not about the dishes on the table.
  // And so is "how long till my dosas are here?".
  if (orders && (mine.test(plain) || (/\b(?:my|our|mera|meri|mere|hamar[aei])\b/.test(plain) && termsIn(text).some(term => term.meaning?.is === 'name'))) && about.some(topic => topic === 'status' || topic === 'minutes') && !test && !sort && at.every(label => /^(?:table|these)$/i.test(label))) at = ['orders'];
  if (!at.length && about.includes('status') && orders) at = ['orders'];
  // "Are any of these places even open?" is about their hours. Only an order has a status.
  if (about.includes('status') && /\b(?:open|clos\w+|shut|khul\w*|band)\b/.test(plain) && !at.some(label => /^(?:R\d+|orders?|bill|B\d+)$/i.test(label))) about = [...new Set(about.map(topic => (topic === 'status' ? 'hours' as const : topic)))];
  const asked: Look = { ...plan, at, about, test, sort, open_at };
  const wish = test || sort || open_at;
  const atTable = dishes > 0 && at.length > 0 && at.every(label => /^(?:table|these)$/i.test(label));
  // "Sort them by rating" lays the same dishes in another order, and "only the veg ones" lays fewer of them.
  if (atTable && (test || sort) && (puts.test(plain) || (!picksOne(text) && (beyond.test(plain) || (wantsToSee.test(plain) && !asks.test(plain)))))) {
    return { do: 'find', search: test ? asSearch(asked) : settled({ ...last, ...asSearch(asked) }), free: [], ...(plan.rest && { rest: plan.rest }) };
  }
  // "And dosa?" doesn't point at the table, so it's no question about what is on it.
  if (atTable && test && !sort && !pointing.test(plain) && namesFood(test)) return { do: 'find', search: asSearch(asked), free: [], ...(plan.rest && { rest: plan.rest }) };
  // "Which one is nearest?" is about the dishes here, and "what can I order at 1 am?" about dishes as well.
  if (atKitchens(at) && !premises.test(plain) && wish) {
    if (dishes && picksOne(text)) return { ...asked, at: ['table'] };
    return { do: 'find', search: asSearch(asked), free: [], ...(plan.rest && { rest: plan.rest }) };
  }
  // "Dosa or idli" speaks of food, and of no kitchen.
  if ((atKitchens(at) || at.every(label => /^menu$/i.test(label))) && !wish && !about.length && !premises.test(plain) && inTheirWords(text)) return meantBySearch({ do: 'find', search: {}, free: [], ...(plan.rest && { rest: plan.rest }) }, text, { last, dishes, bill, orders }) as Find | Look;
  // "The nearest kitchen, please" asks for its food.
  if (atKitchens(at) && sort && !test && !open_at && !asks.test(plain)) return { do: 'find', search: asSearch(asked), free: [], ...(plan.rest && { rest: plan.rest }) };
  // With nothing in front of them, "what gets here fastest?" is a wish to see something.
  if (!dishes && !bill && !orders && wish && !named.length && at.every(label => /^(?:S\d+|table|these|menu)$/i.test(label))) return { do: 'find', search: asSearch(asked), free: [], ...(plan.rest && { rest: plan.rest }) };
  return asked;
}

/** "Set a spending cap of 350" and "keep it within 30 minutes" name a limit and no dish. That's a search, whatever a model calls it. */
function meantByChange(plan: Change, text: string, around: Around): Plan {
  const plain = tidy(text);
  if (['add', 'swap', 'cancel', 'order'].includes(plan.what) || /\b(?:if|unless|agar|only when|as long as)\b/.test(plain)) return plan;
  const limits = amountsIn(text).filter(({ field }) => field === 'total_inr' || field === 'eta_minutes');
  const dish = termsIn(text).some(term => !term.sort && term.wants !== false) || (around.dishes > 0 && placesIn(plain, around.dishes).length > 0) || countsIn(text).some(n => !limits.some(limit => limit.n === n));
  return limits.length && !dish ? meantBySearch({ do: 'find', search: {}, free: [] }, text, around) : plan;
}

/** Words around a wish that ask for nothing by themselves, and a time to eat that every dish here is right for. */
const idle = new Set(('same before previous last search as like instead but with without no not only just also too still again now then please fine ok okay good great any every all kind of matter mind really actually ' +
  'is are was be it its this that these those the a an and or to for from in on at by i me my we us you your do does did which what who whose one ones thing things something anything dish dishes food kitchen kitchens restaurant place ' +
  'when will would can could shall should how much many time times let lets tell say said kab kaise kitna kitne kitni kahan portion portions plate plates serving servings size sized breakfast lunch dinner supper brunch meal meals tonight today evening morning night noon nashta raat subah shaam dopahar hungry bhookh bhookha tasty yummy delicious nice ' +
  'show give get find want need look see have has hai hain ho ka ke ki ko se mein me main bhi toh aur ya kya kuch koi wala wali wale chahiye dikhao wahi par pe sirf bas bina nahi nahin alawa keval').split(' '));
const wordsIn = (text: string) => plainWords(tidy(text)).split(' ').filter(word => word && !idle.has(word));
/** Whether something that a model has put aside is all that they said. Then there is nothing else that it left out. */
export const wholeOf = (text: string, rest: string) => {
  const [aside, numbers] = [new Set(wordsIn(mend(rest))), new Set(rest.match(/\d+/g) ?? [])];
  // "The ones under ₹300, and wrap them" has a price in front of what is left for later.
  return wordsIn(text).every(word => aside.has(word)) && (text.match(/\d+/g) ?? []).every(n => numbers.has(n));
};
/** Whether something put aside is in the search or in the question already, such as "nearest kitchen" next to "nearest first". */
export function settledAlready(rest: string, search: SearchInput, parts?: Requirement[], at: string[] = []): boolean {
  const { missing, turned, bounds, spare } = doubts(rest, search, parts);
  if (missing.length || turned.length || spare.length || Object.keys(bounds).length) return false;
  const kitchens = [...search.with ?? [], ...search.with_any ?? [], ...search.without ?? [], ...at];
  if (kitchensIn(rest).some(name => !kitchens.some(other => isKitchen(other) && sameKitchen(name, other)))) return false;
  const said = new Set(termsIn(rest).flatMap(term => term.said.split(' ')));
  return wordsIn(withoutKitchens(rest)).every(word => said.has(word) || /^\d/.test(word) || everyOrder.test(word));
}
/** "Dinner, delivery": every order is a meal, and every one of them is delivered. */
const everyOrder = /^(?:breakfast|brunch|lunch|dinner|supper|meals?|khana|food|delivery|delivered|order)$/;

/** A model's plan the way their words mean it. */
/** "She eats eggs but no meat" says how somebody eats, and wishes for no egg in the dish. */
function howTheyEat(plan: Find, text: string): Find {
  const { with: all = [], without = [] } = plan.search;
  const egg = (word: string) => /^eggs?$|^anda$|^ande$/i.test(word);
  if (!all.some(egg) || !termsIn(text).some(({ meaning, wants }) => meaning?.is === 'mark' && meaning.mark === 'eggetarian' && wants !== false)) return plan;
  const others = without.filter(word => { const m = meaningOf(word); return !(m.is === 'mark' && ['meat', 'nonveg'].includes(m.mark)) && !/^(?:meat|fish|chicken|mutton)$/i.test(word); });
  return { ...plan, search: present({ ...plan.search, with: [...all.filter(word => !egg(word)), 'eggetarian'], without: others }) as SearchInput };
}
export function asMeant(plan: Plan, text: string, { last, ...others }: Around): Plan {
  const around = { ...others, last: settled(last) };
  switch (plan.do) {
    case 'find': return meantBySearch(howTheyEat(plan, text), text, around);
    case 'look': return meantByQuestion(plan, text, around);
    case 'ask': {
      // "Is the first one spicier than the second?" leaves no doubt what it's about.
      const spots = around.dishes ? placesIn(tidy(text), around.dishes) : [];
      if (spots.length && asks.test(tidy(text))) {
        const own = ofThisMessage(text, {}, around.last);
        return meantByQuestion({ do: 'look', at: spots.map(spot => 'S' + spot), about: [], ...own }, text, around);
      }
      // "Dairy or egg" takes either, and is no question which of the two they mean.
      const [one] = plan.options;
      const search = anyOfThese(text, one.search);
      return search === one.search ? { ...plan, options: plan.options.map(option => ({ ...option, search: onTheirScale(text, onTheirSide(text, option.search), around.last) })) as [Find, Find] } : meantBySearch({ ...one, search }, text, around);
    }
    case 'change': return meantByChange(plan, text, around);
    default: {
      // "Large or special" is no small talk, whatever a model thinks of it.
      const own = plan.do === 'talk' && ['hello', 'thanks', 'no', 'other'].includes(plan.about) && !plan.cant && !plan.unknown && !asks.test(tidy(text)) ? inTheirWords(text) : null;
      return own && settledAlready(text, own) ? meantBySearch({ do: 'find', search: own, free: [] }, text, around) : plan;
    }
  }
}
