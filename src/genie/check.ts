import type { SearchInput } from '../contract.ts';
import { plainWords } from '../names.ts';
import { alsoBy } from '../phrases.ts';
import { isKitchen, meaningOf, present, sameKitchen, settled, type Field, type Meaning, type Range, type Ranges } from '../wants.ts';
import { countsIn } from './change.ts';
import { above, eats, hotOrNot, hourIn, kitchenWishes, minutesIn, numbersIn, opens, priceIn, termsIn, withoutKitchens, type Term } from './heard.ts';
import { amountsIn } from './measure.ts';
import { numbers as fieldOf, type About, type Find, type Look } from './plan.ts';
import type { Requirement } from './store.ts';

// Compares a search with the customer's own words before anybody sees a dish. A wish that got lost, or was read the other way
// round, becomes a question with two buttons. Nothing is dropped without a word.

const single = (word: string) => word.replace(/(?<=[^s])s$/, '');
const tokens = (words: string[]) => new Set(words.flatMap(word => plainWords(word).split(' ')).map(single));
/** Whether a search has this wish: yes, the other way round, or not at all. */
export function inSearch(term: Term, search: SearchInput, parts: Requirement[] = []): boolean | null {
  const { with: all = [], with_any: any = [], without: none = [], query, cuisine, exclude_allergens = [], ranges = {} } = search;
  const wants = [...all, ...any, ...(query ? [query] : []), ...parts.map(part => part.name)];
  if (term.sort) {
    const { by } = term.sort;
    const bounded = by === 'total_inr' ? search.max_price_inr !== undefined || search.under_inr !== undefined : by === 'eta_minutes' ? search.max_eta_minutes !== undefined : by === 'distance_km' ? !!ranges.eta_minutes : false;
    return inOrderOf(by, search.sort_by) || (by === 'dish_rating' && !!ranges.rating) || !!ranges[by] || bounded ? true : null;
  }
  const m = term.meaning!;
  // "Indian" is more than "South Indian", and so it isn't what they said.
  const same = (word: string) => { const other = meaningOf(word); return m.is === 'cuisine' && other.is === 'cuisine' ? m.cuisines.length === other.cuisines.length && meets(m, other) : meets(m, other); };
  // "Egg biryani, but no egg" leaves the egg out. Then every egg biryani has a reason on its lid.
  if (m.is === 'allergen' && term.wants === false && m.labels.every(label => exclude_allergens.includes(label as never))) return false;
  // The word itself, such as "rice" in "fried rice".
  const own = term.said.split(' ').map(single);
  if (own.every(word => tokens(wants).has(word)) || wants.some(same)) return true;
  if (own.every(word => tokens(none).has(word)) || none.some(same)) return false;
  switch (m.is) {
    case 'allergen': return m.labels.every(label => exclude_allergens.includes(label as never)) ? false : null;
    case 'cuisine': return cuisine && m.cuisines.includes(cuisine) ? true : null;
    case 'mark':
      if (m.mark === 'veg') return search.veg_only || search.jain_only ? true : null;
      if (m.mark === 'jain') return search.jain_only ? true : null;
      if (m.mark === 'vegan') return search.veg_only && exclude_allergens.includes('dairy') ? true : null;
      if (m.mark === 'eggetarian') return none.some(word => plainWords(word) === 'meat') ? true : null;
      return wants.some(word => /\b(?:chicken|mutton|fish|prawn|crab|egg|rogan)\b/.test(plainWords(word))) ? true : search.veg_only || search.jain_only ? false : null;
    case 'taste': {
      const { spice_level } = ranges;
      if (!spice_level) return null;
      const [asked, has] = [hotOrNot(m.range), hotOrNot(spice_level)];
      return has === 'any' || asked === has ? true : false;
    }
    default: return null;
  }
}
function meets(a: Meaning, b: Meaning): boolean {
  if (a.is === 'allergen' && b.is === 'allergen') return a.labels.some(label => b.labels.includes(label));
  if (a.is === 'cuisine' && b.is === 'cuisine') return a.cuisines.some(name => b.cuisines.includes(name));
  if (a.is === 'mark' && b.is === 'mark') return a.mark === b.mark || [a.mark, b.mark].every(mark => mark === 'meat' || mark === 'nonveg');
  if (a.is === 'size' && b.is === 'size') return a.size === b.size;
  return a.is === 'name' && b.is === 'name' && a.names.some(name => b.names.includes(name));
}

/** A search with one more wish. */
export function plus(search: SearchInput, term: Term, wants = term.wants !== false): SearchInput {
  if (term.sort) return alsoBy(search, term.sort);
  const list = wants ? 'with' : 'without';
  return settled({ ...search, [list]: [...search[list] ?? [], term.said] });
}
/** The same without this word in it, whichever way round it was. */
export function minus(search: SearchInput, term: Term): SearchInput {
  const others = (words: string[] | undefined) => words?.filter(word => plainWords(word) !== term.said && !(term.meaning && meets(term.meaning, meaningOf(word))));
  const labels = term.meaning?.is === 'allergen' ? term.meaning.labels : [];
  const { spice_level, ...ranges } = search.ranges ?? {};
  return settled({ ...search, ranges: term.meaning?.is === 'taste' ? ranges : search.ranges, with: others(search.with), with_any: others(search.with_any), without: others(search.without), exclude_allergens: search.exclude_allergens?.filter(label => !labels.includes(label)) });
}

export type Doubt = {
  /** They said it, and the search doesn't have it. */
  missing: Term[];
  /** They said "with", and the search says "without", or the other way round. */
  turned: Term[];
  /** Limits with a number that got lost, ready to be added. */
  bounds: SearchInput;
  /** Numbers that nobody knows what to do with. */
  spare: number[];
};
/** What is left when a search is held against the words it was made from. */
const isFirst = (said: string, text: string) => /^(?:most|least|best|top|worst|highest|lowest|shortest|smallest)\b|est$|^sabse /.test(said) || new RegExp(`\\bsabse (?:zyada |kam |jyada )?${said}\\b`, 'i').test(text);
/** "Drop the 250 limit", "250 wali limit hata do" */
export const liftedLimit = /\b(?:forget|ignore|drop|remove|lift|scrap|clear|cancel|never ?mind|no more|without|not) (?:about )?(?:the |my |that |any |this )*(?:₹|rs\.? ?|inr ?)?(\d[\d,]*)(?: ?(?:rupees?|rs|min(?:ute)?s?|stars?|km))? (?:limit|cap|budget|filter|rule|restriction)\b|(?<!\S)(?:₹|rs\.? ?)?(\d[\d,]*)(?: ?(?:rupees?|rupaye|rs|min(?:ute)?s?))? (?:(?:ki|ka|ke|wal[aei]) )*(?:limit|cap|budget)(?: (?:ko|ab))? (?:hata|bhool|nikaa?l|rehne)/gi;
const inOrderOf = (by: Field, sort: SearchInput['sort_by']) => sort === by || (by === 'total_inr' && sort === 'price_band') || (by === 'dish_rating' && sort === 'rating');
export function doubts(text: string, search: SearchInput, parts?: Requirement[], free: Find['free'] = []): Doubt {
  const missing: Term[] = [];
  const turned: Term[] = [];
  // "The spice doesn't matter" is about spice, and asks for none of it.
  const lifted = (term: Term) => free.some(name => (term.sort ? name !== 'diet' && fieldOf[name] === term.sort.by : name === { taste: 'spice', mark: 'diet' }[term.meaning!.is as string]));
  const terms = termsIn(text);
  for (const term of terms) {
    if (lifted(term)) continue;
    // "Too heavy" says why, and nobody looks for heavy food with it.
    if (term.meaning?.is === 'unsaid' && new RegExp(`\\bto+ ${term.said}\\b`).test(plainWords(text))) continue;
    // "Dal makhani, and I don't eat bad dal": the dal is a part of what they want, and nothing to stay clear of.
    if (term.wants === false && term.meaning?.is === 'name' && terms.some(other => other !== term && other.wants !== false && other.said !== term.said && ` ${other.said} `.includes(` ${term.said} `))) continue;
    const has = inSearch(term, search, parts);
    // "The hottest" is the first in an order. Food that is spicy enough isn't that yet.
    if (has === null || (has && term.sort && isFirst(term.said, text) && !inOrderOf(term.sort.by, search.sort_by))) missing.push(term);
    else if (term.wants !== null && has !== term.wants) turned.push(term);
  }
  const { ranges = {} } = search;
  const numbers = new Set([search.max_price_inr, search.under_inr, search.max_eta_minutes, search.quantity, ...Object.values(ranges).flatMap(range => Object.values(range)), ...(parts ?? []).map(part => part.quantity),
    ...[...search.with ?? [], ...search.with_any ?? [], ...search.without ?? []].flatMap(numbersIn), ...(search.open_at ? [Number(search.open_at.slice(0, 2)), Number(search.open_at.slice(0, 2)) % 12 || 12, Number(search.open_at.slice(3))] : [])].filter(n => n !== undefined));
  // "Under 30 min" is up to 29, an hour is 60 minutes, and 2k is 2,000.
  // The 20 in "within 20-30 minutes" sets no limit.
  // "Forget about the 250 limit" lifts it, and sets none.
  const idle = [...amountsIn(text).filter(({ range }) => !Object.keys(range).length).map(({ n }) => n), ...(free.length ? [...text.matchAll(liftedLimit)].map(([, n, other]) => Number((n ?? other)!.replaceAll(',', ''))) : [])];
  const used = (n: number) => [n, n - 1, n * 60, n * 1000].some(same => numbers.has(same)) || (n === 0 && search.open_at?.endsWith(':00')) || idle.includes(n);
  const plain = withoutKitchens(text);
  // "Two desserts" is a number as well. "Two hundred" is one that only a model can read.
  const counts = spelled.test(plain) || /\b(?:both|dono)\b/i.test(plain) ? [] : countsIn(plain).filter(n => n > 1);
  const lost = [...numbersIn(plain), ...counts].filter(n => !used(n));
  const price = above.test(text) ? null : priceIn(text);
  const minutes = above.test(text) ? null : minutesIn(text);
  const hour = search.open_at === undefined && opens.test(text) ? hourIn(text) : null;
  const bounds: SearchInput = {
    ...(hour && { open_at: hour }),
    ...(price && lost.includes(price.inr) && (price.strict ? { under_inr: price.inr } : { max_price_inr: price.inr })),
    ...(minutes !== null && search.max_eta_minutes === undefined && !ranges.eta_minutes && { max_eta_minutes: minutes }),
  };
  return { missing, turned, bounds, spare: [...new Set(lost)].filter(n => n !== price?.inr && n !== minutes && n * 60 !== minutes) };
}

/** The fact of a dish that a word speaks about. A name may only say which dish they mean. */
const factOf = { mark: 'diet', taste: 'spice', size: 'size', cuisine: 'cuisine', allergen: 'label' } as const satisfies Partial<Record<Meaning['is'], About>>;
/** "Is the first one a combo?" with the combo in its test. A model may only have passed on which dish it is, and then nobody hears a no. */
export function asTested(text: string, plan: Look): Look {
  const facts: About[] = [...Object.values(factOf), 'everything'];
  if (plan.at.some(label => !/^(?:[SB]\d+|table|these)$/i.test(label)) || plan.about.some(topic => !facts.includes(topic))) return plan;
  const plain = ' ' + plainWords(text) + ' ';
  const missing = termsIn(text).filter(({ said, meaning, sort, wants }) => {
    const fact = sort || !meaning || !(meaning.is in factOf) ? null : factOf[meaning.is as keyof typeof factOf];
    // "Is the spicy one vegetarian?" points at a dish with its first word, and asks about it with the second.
    return fact && !plan.about.includes(fact) && !new RegExp(` (?:the|that|this) ${said} (?:one|dish|portion)s? | ${said} wal[aei] `).test(plain) && inSearch({ said, meaning, wants }, plan.test ?? {}) === null;
  });
  if (!missing.length) return plan;
  // Nobody spoke of its label.
  // A yes or a no is enough, unless they want to know more.
  const about = plan.about.filter(topic => (topic === 'label' ? missing.some(term => term.meaning?.is === 'allergen') || /\b(?:label|ingredient|allergen|contain)/.test(plain) : topic !== 'everything' || /\b(?:everything|details?|more|about|sab kuch|sab batao)\b/.test(plain)));
  return { ...plan, about, test: missing.reduce((all, term) => plus(all, term), plan.test ?? {}) };
}

/** What a question asks about, when it says so in plain words. */
const topics: [About, RegExp][] = [
  ['km', /\bhow far\b|\bhow many (?:kms?|kilomet\w+)\b|\bdistance\b|\bfar (?:away|is|from)\b|\bkitn[aei] door\b|\bdoori\b/],
  ['minutes', /\bhow (?:long|soon|quickly|many minutes)\b(?!.*\bopen\b)|\bdelivery time\b|\bkitn[aei] (?:der|time|samay|waqt|minute|min)\b|\bkab (?:tak )?(?:aa|mil|pahun)\w*/],
  ['price', /\b(?:price(?! bands?)|cost|costs|daam)\b|\bhow much\b(?! (?:time|longer|spic))|\bkitne (?:ka|ki|ke|rupaye|paise)\b/],
  ['rating', /\b(?:ratings?|rated|stars?)\b/], ['spice', /\bhow (?:spicy|hot)\b|\bspice level\b|\bkitn[aei] (?:teekh|tikh|spicy|mirch)\w*/],
  ['hours', /\bopening (?:hours|times?)\b|\b(?:earliest|first|next) (?:opening|to open)\b|\bhow (?:long|late)\b.*\b(?:open|(?:i|we|you) (?:still |also )?(?:order|deliver))\b|\b(?:when|what time) (?:do|does|will|is|are|can) .*\b(?:open\w*|clos\w*|serv\w*|start\w*|begin\w*)\b|\b(?:kab|kitne baje)(?: tak)? (?:\w+ )?(?:khul|band|shuru)\w*/],
];
/** "Earliest opening, please" and "kitchens kab khulte hain?" */
export const asksHours = (text: string) => topics.some(([topic, says]) => topic === 'hours' && says.test(text.toLowerCase()));
/** A question the way they asked it. A model may have heard a price in "kitna door hai?", or have left out the hour. */
export function asAsked(text: string, plan: Look): Look {
  const plain = text.toLowerCase();
  const named = topics.filter(([, says]) => says.test(plain)).map(([topic]) => topic);
  const time = plan.open_at === undefined && opens.test(plain) ? hourIn(plain) : null;
  const plainly = plan.about.length > 0 || (!plan.test && !plan.sort);
  const other = named.length > 0 && plainly && !plan.about.some(topic => named.includes(topic) || (topic === 'kitchen_rating' && named.includes('rating')));
  // "Which is the cheapest, and how far is it?" is two questions.
  const same: Partial<Record<About, About>> = { rating: 'kitchen_rating', price: 'total' };
  // "From a kitchen rated 4 or higher" is about the kitchen, and the test has it already.
  const tested = (topic: About | undefined) => !!topic && topic in fieldOf && !!plan.test?.ranges?.[fieldOf[topic as keyof typeof fieldOf]];
  const missing = named.filter(topic => !plan.about.includes(topic) && !plan.about.includes(same[topic]!) && !tested(topic) && !tested(same[topic]) && !(plan.sort && fieldOf[topic as keyof typeof fieldOf] === plan.sort.by));
  return { ...plan, ...(other ? { about: named } : missing.length > 0 && { about: [...plan.about, ...missing] }), ...(time && { open_at: time }) };
}

/** "Under 300" leaves out exactly ₹300, and "up to 300" doesn't. Their own words say which one it is. */
export function exactly(text: string, search: SearchInput): SearchInput {
  const price = above.test(text) ? null : priceIn(text);
  const { under_inr, max_price_inr, ...rest } = search;
  if (!price || (under_inr !== price.inr && max_price_inr !== price.inr)) return search;
  return { ...rest, ...(price.strict ? { under_inr: price.inr } : { max_price_inr: price.inr }) };
}

/** "No spice at all" is less than mild, and "very spicy" is more than spicy, whatever a model makes of it. */
export function asHotAsTheySay(text: string, search: SearchInput): SearchInput {
  const { spice_level: has } = search.ranges ?? {};
  const said = termsIn(text).filter(({ sort, meaning, wants }) => !sort && meaning?.is === 'taste' && wants !== false).map(term => (term.meaning as Extract<Meaning, { is: 'taste' }>).range);
  if (!has || said.length !== 1 || amountsIn(text).some(({ field }) => field === 'spice_level')) return search;
  const [asks] = said as [Range];
  const [low, high] = [(r: Range) => r.at_least ?? (r.over ?? -1) + 1, (r: Range) => r.at_most ?? (r.under ?? 9) - 1];
  const stricter = hotOrNot(asks) === 'mild' ? high(asks) < high(has) : low(asks) > low(has);
  return hotOrNot(asks) === hotOrNot(has) && stricter ? { ...search, ranges: { ...search.ranges, spice_level: asks } } : search;
}

/** These leave a choice, and with these somebody may speak about two dishes. */
const choice = /\b(?:or|ya|either|whichever|any (?:one )?of|else|otherwise|warna|(?:nahi|if not) toh?|mein se)\b|\//i;
const added = /\b(?:and|n|aur|plus|also|bhi|with|along)\b|&/i;
/** "Spicy north indian" is one dish that is both. A model may have asked for either. */
export function allOfThese(text: string, search: SearchInput, last: SearchInput = {}): SearchInput {
  const { with_any: any = [], ...rest } = search;
  if (any.length < 2 || choice.test(text)) return search;
  // "Fish or prawns", and then "in 45 minutes": it is still either of the two.
  if (last.with_any && any.every(word => last.with_any!.some(other => plainWords(other) === plainWords(word)))) return search;
  // "Isn't hot" asks for something mild, and so does "too spicy".
  const cool = (term: Term): Term => (term.wants === false && term.meaning?.is === 'taste' && hotOrNot(term.meaning.range) === 'hot' ? { ...term, meaning: meaningOf('mild'), wants: true } : term);
  const terms = termsIn(text).map(cool).filter(term => term.wants !== false);
  // "Less spicy" is an order as well as a taste.
  const goes = (word: string, m: Meaning) => ({ said, meaning, sort }: Term) => said === plainWords(word) || (!!meaning && meets(meaning, m)) ||
    (m.is === 'taste' && (meaning?.is === 'taste' ? hotOrNot(m.range) === hotOrNot(meaning.range) : sort?.by === 'spice_level' && hotOrNot(m.range) === (sort.down ? 'hot' : 'mild')));
  // "Too spicy, tone it down" after "paneer" keeps the paneer.
  const old = (word: string) => [...last.with ?? [], ...last.with_any ?? []].some(other => plainWords(other) === plainWords(word));
  const kinds = any.map(word => { const m = meaningOf(word); return terms.some(goes(word, m)) || old(word) ? m.is : undefined; });
  // No dish is two dishes, so "idli dosa" can only be one or the other. "Paneer and something sweet" may be two.
  const foods = kinds.filter(kind => kind === 'name' || kind === 'cuisine').length;
  return kinds.includes(undefined) || new Set(kinds).size < kinds.length || (foods > 1 && added.test(text)) ? search : settled({ ...rest, with: [...rest.with ?? [], ...any] });
}
/** "Idli or prawns" asks for one of the two. A model may have asked for both at once, and then nothing fits. */
export function anyOfThese(text: string, asked: SearchInput, looks = false): SearchInput {
  const search = allOfThese(text, asked);
  const groups: Term[][] = [];
  for (const term of termsIn(text)) if (term.or) groups.at(-1)?.push(term); else groups.push([term]);
  const [group, ...others] = groups.filter(group => group.length > 1 && group.every(term => term.wants !== false && ['name', 'allergen', 'cuisine', 'size', 'taste', ...(looks ? ['diet', 'mark'] : [])].includes(term.meaning?.is ?? '')));
  if (!group || others.length) return search;
  const wants = (word: string) => group.some(term => plainWords(word) === term.said || meets(term.meaning!, meaningOf(word)));
  const one = search.cuisine && wants(search.cuisine) ? undefined : search.cuisine;
  // "Spicy or sweet": how hot it is has become a number by now.
  const { spice_level, ...ranges } = search.ranges ?? {};
  const hot = !!spice_level && group.some(term => term.meaning!.is === 'taste');
  if (!search.with?.some(wants) && one === search.cuisine && !hot) return search;
  if (search.with_any?.some(word => !wants(word))) return search;
  return present({ ...search, cuisine: one, ...(hot && { ranges: Object.keys(ranges).length ? ranges : undefined }), with: search.with?.filter(word => !wants(word)), with_any: group.map(term => term.said) });
}

/** Puts the kitchens they name in full on the right side of the search, whatever a model has done with them. */
export function theirKitchens(text: string, search: SearchInput): SearchInput {
  let found = search;
  for (const { name, wants } of kitchenWishes(text)) {
    const others = (words?: string[]) => words?.filter(word => !isKitchen(word) || !sameKitchen(name, word));
    if ([...found.with ?? [], ...found.with_any ?? []].some(word => isKitchen(word) && sameKitchen(name, word)) && wants) continue;
    const list = wants ? 'with' : 'without';
    found = present({ ...found, with: others(found.with), with_any: others(found.with_any), without: others(found.without) }) as SearchInput;
    found = { ...found, [list]: [...found[list] ?? [], name] };
  }
  return found;
}

/** Numbers in words, such as "five hundred" and "do sau". A model can read them, and this can't. */
const spelled = /\b(?:hundreds?|thousand|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|sau|hazaa?r|bees|tees|chaa?lis|pach(?:aa?s|ees)|saath|half|quarter|aadh[aei]|dozen|k)\b|\d\s*k\b/i;
const when = /\d|\b(?:open|khul[aei]|midnight|noon|night|tonight|raat|subah|morning|evening|shaam|sham|dopahar|afternoon|breakfast|lunch|dinner|late|baje|tomorrow|kal)\b/i;
const about: Record<string, RegExp> = {
  price: /\d|₹|\b(?:price|budget|cost\w*|cap|limits?|money|pais[ae]|daam|expensive|cheap\w*|meh?e?nga|sasta|rupees?|rupaye|filters?)\b/i,
  minutes: /\d|\b(?:time|hurry|rush|jaldi|min\w*|hours?|long|wait|der|late|slow\w*|quick\w*|fast\w*|limits?|filters?)\b/i,
  diet: /\b(?:veg\w*|non\w*|meat|chicken|mutton|fish|prawns?|crab|seafood|eggs?|and[ae]|jain|diet|limits?|filters?)\b/i,
};
const excludes = /\b(?:no|not|non|none|never|nothing|without|free|except|avoid\w*|allerg\w*|intoleran\w*|exclud\w*|leave|skip|minus|vegan|bina|nahi|nahin|na|mat|chhod\w*|alawa)\b|n['’]?t\b/i;
/**
 * A model's search without the things that it made up. A limit has to have its number in their words or in the last search. What
 * lasts longer than one wish has to be in their words as well: how they eat, a limit that no longer counts, and an allergen to
 * leave out.
 */
export function backed(plan: Find, text: string, before: SearchInput, kept: SearchInput): Find {
  const known = new Set([...numbersIn(text), ...countsIn(text)].flatMap(n => [n, n - 1, n * 60, n * 60 - 1, n * 1000]));
  const words = spelled.test(text);
  const last = settled(before);
  const near = (n: number | undefined, old: (number | undefined)[]) => n === undefined || words || known.has(n) || old.includes(n);
  const all = (r: Range | undefined) => Object.values(r ?? {}) as number[];
  const { max_price_inr, under_inr, max_eta_minutes, quantity, open_at, exclude_allergens, ranges, ...rest } = plan.search;
  const prices = [last.max_price_inr, last.under_inr, kept.max_price_inr];
  const free: Partial<Ranges> = {};
  // "Under 400" is on the screen as ₹399, and a model may take the 400 from an older message. That is the limit from before, and it
  // must not disappear without a word. Any other number is made up.
  const same = (n: number | undefined, old: (number | undefined)[]) => near(n, old) || old.some(was => was !== undefined && Math.abs(was - n!) <= 1);
  const slowest = [last.max_eta_minutes, kept.max_eta_minutes];
  const old = { price: { max_price_inr: last.max_price_inr ?? kept.max_price_inr, under_inr: last.under_inr }, minutes: slowest[0] ?? slowest[1] };
  let price: Pick<SearchInput, 'max_price_inr' | 'under_inr'> = near(max_price_inr, prices) && near(under_inr, prices) ? { max_price_inr, under_inr } : same(max_price_inr, prices) && same(under_inr, prices) ? old.price : {};
  let minutes = near(max_eta_minutes, slowest) ? max_eta_minutes : same(max_eta_minutes, slowest) ? old.minutes : undefined;
  for (const [field, range] of Object.entries(ranges ?? {}) as [Field, Range][]) {
    // "Well rated" and "less spicy" come without a number.
    const loose = ['spice_level', 'dish_rating', 'rating'].includes(field);
    const before = all(last.ranges?.[field]);
    if (loose || all(range).every(n => near(n, before))) free[field] = range;
    else if (all(range).every(n => same(n, [...before, ...(field === 'total_inr' ? prices : field === 'eta_minutes' ? slowest : [])]))) {
      if (last.ranges?.[field]) free[field] = last.ranges[field];
      if (field === 'total_inr') price = old.price;
      if (field === 'eta_minutes') minutes = old.minutes;
    }
  }
  // "Veg biryani" is about this one dish. "I'm vegetarian" is about every dish from now on.
  const once = plan.always && plan.always !== eats(text) && !/\b(?:i|i'm|im|we|we're|main|mai|hum|mera|hamara|always|hamesha|khat[aei])\b/i.test(text);
  const how = eats(text);
  // "I eat eggs but no meat" is how they eat. It asks for no dish with egg in it, whatever a model makes of it.
  if (how === 'eggetarian' && !termsIn(text).some(term => term.said === 'egg')) {
    const others = (words?: string[]) => words?.filter(word => plainWords(word) !== 'egg');
    Object.assign(rest, { with: others(rest.with), with_any: others(rest.with_any) });
  }
  return {
    ...plan, always: once ? undefined : plan.always ?? how ?? undefined, free: plan.free.filter(name => (about[name] ?? /./).test(text)),
    search: settled(present({
      ...rest, ...(once && plan.always !== 'eggetarian' && { with: [...rest.with ?? [], plan.always!] }),
      ...price, max_eta_minutes: minutes,
      quantity: near(quantity, [last.quantity]) ? quantity : undefined, open_at: open_at === last.open_at || when.test(text) ? open_at : undefined,
      exclude_allergens: excludes.test(text) || termsIn(text).some(term => term.meaning?.is === 'allergen') ? exclude_allergens : exclude_allergens?.filter(label => last.exclude_allergens?.includes(label)),
      ranges: Object.keys(free).length ? free as Ranges : undefined,
    }) as SearchInput),
  };
}
