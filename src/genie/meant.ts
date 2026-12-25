import type { SearchInput } from '../contract.ts';
import { plainWords } from '../names.ts';
import { kitchensIn, isKitchen, meaningOf, present, sameKitchen, settled, sortOf, tighter, type Field, type Range, type Ranges, type Sort } from '../wants.ts';
import { anyOfThese, doubts, plus, theirKitchens } from './check.ts';
import { numbersIn, termsIn, withoutKitchens } from './heard.ts';
import { measures, sideOf } from './measure.ts';
import type { About, Find, Look, Plan } from './plan.ts';
import { asks, mine, picksOne, placesIn, tidy } from './read.ts';
import { mend } from './spelling.ts';
import type { Requirement } from './store.ts';

// Where their own words leave no doubt, those count, whatever a model has made of them. It mixes up things that lie close together:
// the dishes in front of somebody and all the others, a kitchen and its dishes, a rating and a rating, less and more. This holds
// its whole plan against the words before anybody acts on it. It never makes a wish of its own, and never touches a change.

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
const beyond = /\b(?:any|anything|something|is there|are there|do you have|got|koi|kuch|aur)\b.*\b(?:cheaper|costs? less|less (?:expensive|spicy|time)|quicker|faster|sooner|earlier|milder|spicier|nearer|closer|(?:better|higher) rated|sast[aei]|jaldi)\b/;
/** Words that point at the dishes on the table. */
const pointing = /\b(?:these|those|them|they|ones?|here|table|inme(?:in)?|in ?mein|in (?:sab|dono|teeno)|yeh?|yahan|wal[aei]|which|kaun ?s[aei]|kis\w*)\b/;
const atKitchens = (at: string[]) => at.some(label => /^(?:kitchens?|restaurants?)$/i.test(label));
const isLabel = (label: string) => /^(?:[SBR]\d+|table|these|bill|cart|basket|orders?)$/i.test(label);
/** What a question tests and compares, as a search. */
export const asSearch = ({ test, sort, open_at }: Pick<Look, 'test' | 'sort' | 'open_at'>): SearchInput => present({ ...test, open_at, ...(sort && { sort_by: sort.by, sort_order: sort.down ? 'desc' : 'asc' }) }) as SearchInput;

function meantBySearch(plan: Find, text: string, { last, dishes }: Around): Find | Look {
  const search = withoutTheOther(onTheirScale(text, onTheirSide(text, plan.search), last), last);
  // A model looks for food that is there at 1 am, and they have asked who is open.
  if (search.open_at && Object.keys(search).length === 1 && !plan.parts && listsKitchens.test(tidy(text))) return { do: 'look', at: ['kitchens'], about: ['hours'], test: null, sort: null, open_at: search.open_at, ...(plan.rest && { rest: plan.rest }) };
  // "Which of these are Chinese?" is about the dishes in front of them, and looks for no others.
  if (dishes && picksOne(text)) {
    const own = ofThisMessage(text, search, last);
    if (own.test || own.sort) return { do: 'look', at: ['table'], about: [], ...own, ...(plan.rest && { rest: plan.rest }) };
  }
  return { ...plan, search };
}

const namesFood = ({ with: all = [], with_any: any = [], cuisine }: SearchInput) => !!cuisine || [...all, ...any].some(word => !isKitchen(word) && ['name', 'cuisine'].includes(meaningOf(word).is));
function meantByQuestion(plan: Look, text: string, { last, dishes, bill, orders }: Around): Find | Look {
  const plain = tidy(text);
  let { at, test, sort, about } = plan;
  if (test) test = onTheirScale(text, onTheirSide(text, test), {});
  const scale = measures(text);
  sort &&= { ...sort, by: scale[sort.by] ?? sort.by };
  about = about.map((topic): About => (topic === 'rating' && scale.dish_rating ? 'kitchen_rating' : topic === 'minutes' && scale.eta_minutes ? 'cooking' : topic));
  // The kitchens that they name are the ones they ask about, unless they point at a dish.
  const named = kitchensIn(text);
  if (named.length && !at.some(isLabel) && (atKitchens(at) || !at.length || at.some(isKitchen))) {
    at = named;
    const others = (words?: string[]) => words?.filter(word => !named.some(name => sameKitchen(name, word)));
    if (test) test = present({ ...test, with: others(test.with), with_any: others(test.with_any), without: others(test.without) }) as SearchInput;
    if (test && !Object.keys(test).length) test = null;
  }
  // A kitchen has one rating.
  if (sort?.by === 'dish_rating' && (atKitchens(at) || at.some(isKitchen))) sort = { ...sort, by: 'rating' };
  // "Where is my food?" is about the order that is on its way, and not about the dishes on the table.
  if (orders && mine.test(plain) && about.some(topic => topic === 'status' || topic === 'minutes') && !test && !sort && at.every(label => /^(?:table|these)$/i.test(label))) at = ['orders'];
  if (!at.length && about.includes('status') && orders) at = ['orders'];
  const asked: Look = { ...plan, at, about, test, sort };
  const wish = test || sort || plan.open_at;
  const atTable = dishes > 0 && at.length > 0 && at.every(label => /^(?:table|these)$/i.test(label));
  // "Sort them by rating" lays the same dishes in another order.
  if (atTable && sort && !test && (puts.test(plain) || (beyond.test(plain) && !picksOne(text)))) return { do: 'find', search: settled({ ...last, ...asSearch(asked) }), free: [], ...(plan.rest && { rest: plan.rest }) };
  // "And dosa?" doesn't point at the table, so it's no question about what is on it.
  if (atTable && test && !sort && !pointing.test(plain) && namesFood(test)) return { do: 'find', search: asSearch(asked), free: [], ...(plan.rest && { rest: plan.rest }) };
  // "Which one is nearest?" is about the dishes here, and "what can I order at 1 am?" about dishes as well.
  if (atKitchens(at) && !premises.test(plain) && wish) {
    if (dishes && picksOne(text)) return { ...asked, at: ['table'] };
    return { do: 'find', search: asSearch(asked), free: [], ...(plan.rest && { rest: plan.rest }) };
  }
  // "The nearest kitchen, please" asks for its food.
  if (atKitchens(at) && sort && !test && !plan.open_at && !asks.test(plain)) return { do: 'find', search: asSearch(asked), free: [], ...(plan.rest && { rest: plan.rest }) };
  // With nothing in front of them, "what gets here fastest?" is a wish to see something.
  if (!dishes && !bill && !orders && wish && !named.length && at.every(label => /^(?:S\d+|table|these|menu)$/i.test(label))) return { do: 'find', search: asSearch(asked), free: [], ...(plan.rest && { rest: plan.rest }) };
  return asked;
}

/** Words around a wish that ask for nothing by themselves, and a time to eat that every dish here is right for. */
const idle = new Set(('same before previous last search as like instead but with without no not only just also too still again now then please fine ok okay good great any every all kind of matter mind really actually ' +
  'is are was be it its this that these those the a an and or to for from in on at by i me my we us you your do does did which what who whose one ones thing things something anything dish dishes food kitchen kitchens restaurant place ' +
  'when will would can could shall should how much many time times let lets tell say said kab kaise kitna kitne kitni kahan breakfast lunch dinner supper brunch meal meals tonight today evening morning night noon nashta raat subah shaam dopahar hungry bhookh bhookha tasty yummy delicious nice ' +
  'show give get find want need look see have has hai hain ho ka ke ki ko se mein me main bhi toh aur ya kya kuch koi wala wali wale chahiye dikhao wahi par pe').split(' '));
const wordsIn = (text: string) => plainWords(tidy(text)).split(' ').filter(word => word && !idle.has(word));
/** Whether something that a model has put aside is all that they said. Then there is nothing else that it left out. */
export const wholeOf = (text: string, rest: string) => { const aside = new Set(wordsIn(mend(rest))); return wordsIn(text).every(word => aside.has(word)); };
/** Whether something put aside is in the search or in the question already, such as "nearest kitchen" next to "nearest first". */
export function settledAlready(rest: string, search: SearchInput, parts?: Requirement[], at: string[] = []): boolean {
  const { missing, turned, bounds, spare } = doubts(rest, search, parts);
  if (missing.length || turned.length || spare.length || Object.keys(bounds).length) return false;
  const kitchens = [...search.with ?? [], ...search.with_any ?? [], ...search.without ?? [], ...at];
  if (kitchensIn(rest).some(name => !kitchens.some(other => isKitchen(other) && sameKitchen(name, other)))) return false;
  const said = new Set(termsIn(rest).flatMap(term => term.said.split(' ')));
  return wordsIn(withoutKitchens(rest)).every(word => said.has(word) || /^\d/.test(word));
}

/** A model's plan the way their words mean it. */
export function asMeant(plan: Plan, text: string, { last, ...others }: Around): Plan {
  const around = { ...others, last: settled(last) };
  switch (plan.do) {
    case 'find': return meantBySearch(plan, text, around);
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
    default: return plan;
  }
}
