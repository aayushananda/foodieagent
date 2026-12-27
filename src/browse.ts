import type { Guard } from './authority.ts';
import type { PoolClient } from 'pg';
import type { Dish, Restaurant } from './catalog.ts';
import { type SearchInput, type SearchOutput } from './contract.ts';
import { inCourses, sameKind } from './course.ts';
import { Problem } from './errors.ts';
import { closeTo, isDish, isDrink, isFood } from './close.ts';
import { goesBy, kindOf as kindOfDish, plainWords } from './names.ts';
import { nearly, notThen, type Short } from './nearly.ts';
import { eachDish, phrased } from './phrases.ts';
import { isOpen, kitchenFacts, listedAllergens, mealFacts, nextOpening, openAt, policy, timeOf, type Clock } from './policy.ts';
import { normalizeAllergens, resolveCity, type Principal } from './profile.ts';
import { normalize } from './units.ts';
import { elsewhere, isQuality, nobodySays, unsaid } from './silent.ts';
import { inOrder, isKitchen, limitsOf, listed, meaningOf, noMeat, onScreen, present, sameKitchen, settled, sortOf, wanted, type Field, type Range } from './wants.ts';
import { heat, understood, wishOf } from './wording.ts';
import { join, nearer, nowhere, shut, why, type Case, type Kind, type Why, type Within } from './why.ts';

export type Row = { r: Restaurant; d: Dish };

export async function cityDishes(db: PoolClient, city: string) {
  const { rows } = await db.query<Row>(`
    SELECT row_to_json(r) AS r, row_to_json(d) AS d FROM restaurants r
    JOIN dishes d ON d.restaurant_id=r.id WHERE r.city=$1`, [city]);
  return rows;
}

// A word that some dish goes by never means a kitchen: "Biryani Express" may sell only sweets. A word that nothing goes by, such
// as "sushi", is a dish that nobody has.
async function namedBy(db: PoolClient, query: string): Promise<'dish' | 'kitchen' | null> {
  const { rows } = await db.query<{ name: string; kitchen: boolean }>(`
    SELECT DISTINCT name, false AS kitchen FROM dishes UNION ALL SELECT name, true FROM restaurants`);
  // Whoever asks for "sweet" wants no prawns from Sweet Corner 85.
  return rows.some(row => !row.kitchen && goesBy(row.name, query)) ? 'dish' : !listed(query) && rows.some(row => row.kitchen && normalize(row.name).includes(normalize(query))) ? 'kitchen' : null;
}

export async function search(db: PoolClient, clock: Clock, user: Principal, asked: SearchInput, guard: Guard = {}) {
  const { query, cuisine: kind, exclude_allergens, ...more } = asked;
  const others: SearchInput = { ...more, ...(exclude_allergens && { exclude_allergens: normalizeAllergens(exclude_allergens) as never }) };
  const cuisine = kind && /^(?:all|any|every|everything)$/i.test(kind) ? undefined : kind;
  const rows = await cityDishes(db, user.city);
  // "Veg" is part of a few names, and says much more on its own.
  const name = query && listed(query)?.is !== 'mark' ? await namedBy(db, query) : null;
  // "Spicy food" and "gluten free" are the name of nothing, and "sea food" is no cuisine the way it is written on the menu. They
  // still say what somebody wants.
  const official = !cuisine || rows.some(({ r }) => normalize(r.cuisine) === normalize(cuisine));
  const loose = [...(query && !name ? [query] : []), ...(cuisine && !official ? [cuisine] : [])];
  const said = eachDish(phrased(loose.length ? { ...others, ...(name && { query }), ...(official && { cuisine }), with: [...others.with ?? [], ...loose] } : present({ ...others, query, cuisine })));
  // "Sweet dish" next to the cuisine Desserts says the same thing twice.
  const again = (word: string) => { const m = listed(word); return m?.is === 'cuisine' && m.cuisines.some(kind => normalize(kind) === normalize(said.cuisine ?? '')); };
  const input: SearchInput = said.cuisine && said.with?.some(again) ? { ...said, with: said.with.filter(word => !again(word)) } : said;
  const kitchens = name === 'kitchen';
  // Whoever asks for a kitchen in another city should hear which one it is.
  const { restaurant_id } = input;
  const { rows: [elsewhere] } = restaurant_id && !rows.some(({ r }) => r.id === restaurant_id)
    ? await db.query<{ name: string; city: string }>('SELECT name, city FROM restaurants WHERE id=$1', [restaurant_id]) : { rows: [] };
  return qualify(rows, user, input, await clock(db), { ...guard, ...(kitchens && { kitchens }), elsewhere });
}

const kindOf: Record<string, Kind> = { ALLERGEN_CONFLICT: 'avoid', MISSING_ALLERGEN_EVIDENCE: 'avoid', DIET_CONFLICT: 'diet', BUDGET_EXCEEDED: 'price', ETA_EXCEEDED: 'minutes' };
type Match = SearchOutput['matches'][number];
/** A dish that is what they asked for, from a kitchen that is open, and what stands in the way of ordering it. */
export type Found = { meal: Match; issues: string[]; about: Case };
export type Asked = Pick<Guard, 'kitchens' | 'besides' | 'goesWith' | 'order'> & { elsewhere?: { name: string; city: string } };

const spoken = (label: string) => label.replaceAll('_', ' ');
/** Words that neither a name nor a label here can answer. Leaving one out without a word would be a lie. */
function unanswered(rows: Row[], { with: all = [], with_any: any = [], without: none = [] }: SearchInput) {
  const nameless = (word: string) => !rows.some(({ r, d }) => goesBy(d.name, word) || sameKitchen(r.name, word));
  const open = (word: string, out: boolean) => {
    const m = meaningOf(word);
    if (m.is === 'unsaid') return true;
    // Lassi has dairy in it, and whoever wants one wants a drink. Nobody sells those.
    if (!out && isDrink(word)) return false;
    // Prawns and crabs are dishes here. Where no name has them, there are none.
    const partly = m.is === 'allergen' && m.part && !m.labels.includes('shellfish');
    if (m.is !== 'name' && !partly) return false;
    // Nobody sells sushi, so there is none, and everything is without it. Kiwi could be in anything, and "romantic" is on no menu.
    if (!nameless(word) || isKitchen(word) || (out && elsewhere(word))) return false;
    return unsaid(word) || isQuality(word) || !(isDish(word) || word.split(/\s+/).some(part => isFood(plainWords(part))));
  };
  // "Idli or something light" has an answer as long as there is idli.
  const either = any.filter(word => open(word, false));
  return [...all.filter(word => open(word, false)), ...(either.length === any.length ? either : []), ...none.filter(word => open(word, true))];
}
/** "No meat" in a search is the same as an account that says so. */
const eater = (user: Principal, search: SearchInput): Principal => (user.diet === 'nonveg' && noMeat(search) ? { ...user, diet: 'eggetarian' } : user);
/** Goes through the dishes of a city once. What they asked for and the limits they set are two different things. */
export function sift(rows: Row[], user: Principal, input: SearchInput, now: Date, { kitchens, goesWith, order }: Asked = {}) {
  const search = settled(input);
  const rules = policy(eater(user, search), search);
  const quantity = search.quantity ?? 1;
  const query = normalize(search.query ?? '');
  const isWanted = wanted(search);
  const silent = unanswered(rows, search);
  const found: Found[] = [];
  /** Kitchens that have it and aren't open now, but will be. */
  const later = new Set<Restaurant>();
  /** One that takes no orders at all has it. */
  let off = false;
  const places = new Map<string, { kitchen: ReturnType<typeof kitchenFacts>; open: boolean }>();
  for (const { r, d } of silent.length ? [] : rows) {
    if (search.city && r.city !== resolveCity(search.city)) continue;
    if (search.restaurant_id && r.id !== search.restaurant_id) continue;
    if (goesWith?.some(name => sameKind(name, d.name))) continue;
    if (query && !(kitchens ? normalize(r.name).includes(query) : goesBy(d.name, query))) continue;
    if (search.open_at && !openAt(r.open_hours, search.open_at)) continue;
    const place = places.get(r.id) ?? { kitchen: kitchenFacts(r, user, now), open: !rules.kitchen(r, now).length };
    places.set(r.id, place);
    const meal = { ...place.kitchen, ...mealFacts(d, quantity, place.kitchen.distance_km) };
    if (!isWanted(meal)) continue;
    if (!place.open) {
      if (r.is_open) later.add(r);
      else off = true;
      continue;
    }
    // Next to the food on the order, it is all of it together that has to keep to the price.
    const whole = order?.kitchen === r.id && !order.dishes.includes(d.id) ? Math.round((order.total + meal.total_inr) * 100) / 100 : 0;
    const much = whole > (order?.price ?? Infinity) || (!!order?.under && whole === order.price);
    const issues = [...new Set([...rules.dish(d), ...rules.basket(d.price_paise * quantity, meal.eta_minutes), ...(much ? ['BUDGET_EXCEEDED'] : [])])];
    found.push({
      meal, issues,
      about: { name: d.name, price: meal.total_inr, ...(much && { whole }), minutes: meal.eta_minutes, has: rules.conflicts(d).map(spoken), ...(!d.allergens && { unlisted: true }),
        breaks: [...new Set(issues.flatMap(issue => kindOf[issue] ?? []))] },
    });
  }
  return { search, rules, found, later: [...later], off, silent };
}


/** The limits of the profile and of this search together, for the words. */
function within(account: Principal, input: SearchInput, order?: Guard['order']): Within {
  const user = eater(account, input);
  const caps = [{ price: user.budget_paise === null ? undefined : user.budget_paise / 100 }, { price: input.max_price_inr }, { price: input.under_inr, under: true }]
    .filter((c): c is { price: number; under?: boolean } => c.price !== undefined).sort((a, b) => a.price - b.price || Number(!!b.under) - Number(!!a.under));
  return {
    price: caps[0]?.price ?? null, under: caps[0]?.under, minutes: input.max_eta_minutes ?? null, portions: input.quantity, ...(order && { all: order }),
    diet: user.diet === 'jain' || input.jain_only ? 'jain' : user.diet === 'veg' || input.veg_only ? 'vegetarian' : user.diet === 'eggetarian' ? 'eggetarian' : 'any',
    avoid: normalizeAllergens([...user.allergens, ...(input.exclude_allergens ?? [])]).map(spoken),
  };
}
export type Nothing = {
  /** The limit in the way, or why there is nothing to order at all. */
  code: string; says: string;
  why: Why | null; opens: Date | null;
  /** Waiting for that hour doesn't help, because nothing fits by then either. */
  vain?: boolean;
  /** A dish that comes near to what nobody has. It fits every limit. */
  instead: Match | null;
  /** Words that the menu can't answer. */
  silent?: string[];
  /** The number or the hour in the way, when a dish would fit without it. */
  short?: Field | 'open_at';
};
/** The one number that no dish reaches, such as a kitchen rated 4.9. */
function shortOf(rows: Row[], user: Principal, search: SearchInput, now: Date, asked: Asked): Short | null {
  for (const [field, range] of Object.entries(search.ranges ?? {}) as [Field, Range][]) {
    // "Spicy" is a word like any other. Nobody asked for a number. Whoever wants it mild should hear how hot the mildest one is.
    if (field === 'spice_level' && heat(range) && (range.at_least ?? range.over) !== undefined) continue;
    const { [field]: _gone, ...ranges } = search.ranges!;
    const { found } = sift(rows, user, { ...search, ranges }, now, asked);
    const off = (d: Match) => Math.max((range.at_least ?? range.over ?? -Infinity) - d[field], d[field] - (range.at_most ?? range.under ?? Infinity));
    const [meal] = found.filter(({ issues }) => !issues.length).map(({ meal }) => meal).sort((a, b) => off(a) - off(b) || quickest(a, b));
    if (meal) return { field, range, meal, within: found.some(({ meal: other }) => off(other) < off(meal)) };
  }
  return null;
}
/**
 * Why nobody can order what they asked for, or null when somebody can. `later` is set when every kitchen is closed and `now` is
 * the moment the first one opens.
 */
export function nothingFits(rows: Row[], user: Principal, input: SearchInput, now: Date, asked: Asked = {}, { later = false, hi = false } = {}): Nothing | null {
  const { search, rules, found, later: closed, off, silent } = sift(rows, user, input, now, asked);
  if (found.some(({ issues }) => !issues.length)) return null;
  const nothing = { why: null, opens: null, instead: null };
  const { city } = user;
  if (rules.unknown) return { ...nothing, code: 'MISSING_ALLERGEN_EVIDENCE', says: hi ? 'Yahan ke labels us allergy ke baare mein kuch nahi batate, isliye koi dish safe nahi bata sakta.'
    : "The labels here don't mention that allergy, so nobody can tell which dishes are safe for you." };
  if (input.city && resolveCity(input.city) !== city) return { ...nothing, code: 'OUTSIDE_DELIVERY_CITY',
    says: `Your account is set to ${city}, so only kitchens in ${city} can deliver to you.` };

  if (silent.length) {
    // Nobody sells coffee, so nobody has cold coffee either. Whether it's cold makes no difference.
    const known = (words?: string[]) => words?.filter(word => !silent.includes(word));
    const rest: SearchInput = present({ ...search, with: known(search.with), with_any: known(search.with_any), without: known(search.without) });
    const { ranges, open_at, ...dish } = rest;
    const sold = sift(rows, user, dish, now, asked);
    if (!sold.found.length && !sold.later.length) return nothingFits(rows, user, rest, now, asked, { later, hi });
  }
  if (silent.length) return { ...nothing, silent, code: 'MENU_DOES_NOT_SAY', says: nobodySays(silent, { city }, hi, word => !!search.without?.includes(word)) };

  const kitchens = [...new Map(rows.map(({ r }) => [r.id, r])).values()];
  const named = input.restaurant_id ? kitchens.find(r => r.id === input.restaurant_id) : undefined;
  if (input.restaurant_id && !named) return asked.elsewhere ? { ...nothing, code: 'OUTSIDE_DELIVERY_CITY', says: `${asked.elsewhere.name} is in ${asked.elsewhere.city} and doesn't deliver to ${city}.` }
    : { ...nothing, code: 'NOT_AVAILABLE', says: 'No kitchen has this ID.' };
  const called = asked.kitchens ? kitchens.filter(r => normalize(r.name).includes(normalize(input.query!))) : [];
  if (asked.kitchens && !called.length) return { ...nothing, code: 'NOT_AVAILABLE',
    says: hi ? `${city} mein “${input.query}” naam ka koi kitchen nahi hai.` : `There's no kitchen called “${input.query}” in ${city}.` };
  const inPlay = named ? [named] : called.length ? called : kitchens;
  const place = { city, kitchen: named?.name ?? (called.length === 1 ? called[0]!.name : undefined), later };
  if (!inPlay.some(r => isOpen(r, now))) {
    const opens = nextOpening(inPlay, now);
    // Waiting only helps when there is something for them by then.
    const then = opens && nothingFits(rows, user, input, opens, asked, { later: true, hi });
    return { ...nothing, code: 'RESTAURANT_CLOSED', opens, vain: !!then, says: shut(place, opens && timeOf(opens), hi, then?.says) };
  }
  const { limits: { taste }, topic } = onScreen(search);
  const { open_at, ...anyTime } = topic;
  // When nobody has it at any hour, the hour isn't the reason.
  const wish = wishOf(found.length ? topic : anyTime, taste, hi);
  if (hi) for (const way of ['one', 'any'] as const) wish[way] = wish[way].replace(/ or /g, ' ya ');
  if (!found.length) {
    const opens = nextOpening(closed, now);
    if (open_at && sift(rows, user, { ...search, open_at: undefined }, now, asked).found.length) {
      return { ...nothing, code: opens ? 'RESTAURANT_CLOSED' : 'NOT_AVAILABLE', opens, short: 'open_at', says: notThen(open_at, wishOf(anyTime, taste, hi), place, opens && timeOf(opens), hi) };
    }
    const short = opens ? null : shortOf(rows, user, search, now, asked);
    if (short) {
      const { [short.field]: _gone, ...ranges } = topic.ranges!;
      return { ...nothing, code: 'NOT_AVAILABLE', instead: short.meal, short: short.field,
        says: nearly(short, wishOf({ ...topic, ranges }, short.field === 'spice_level' ? null : taste, hi), hi) + (hi ? ` ${kindOfDish(short.meal.dish_name)} chalega?` : ` Would you like ${kindOfDish(short.meal.dish_name)}?`) };
    }
    const { query = '', cuisine = '', with: all = [], with_any: any = [], quantity } = search;
    const others = sift(rows, user, { ...limitsOf(search), restaurant_id: input.restaurant_id, quantity }, now, { order: asked.order }).found.filter(({ meal, issues }) => !issues.length && !asked.besides?.includes(meal.dish_id));
    const like = taste ?? (heat(search.ranges?.spice_level) === 'mild' ? 'mild' : null);
    const instead = closeTo([query, cuisine, ...all, ...any].join(' '), others.map(({ meal }) => meal), like, !!input.restaurant_id || !!called.length) ?? null;
    // "Anything with lassi" is a dish. They want the drink.
    const [drink, more] = [query, cuisine, ...all, ...any].filter(Boolean);
    return { ...nothing, code: opens ? 'RESTAURANT_CLOSED' : 'NOT_AVAILABLE', opens, instead,
      says: nowhere(drink && !more && isDrink(drink) ? { one: drink, any: drink } : wish, { ...place, off }, opens && timeOf(opens), instead?.dish_name ?? null, hi) };
  }
  const reason = why(found.map(({ about }) => about), within(user, search, asked.order), wish, place, hi)!;
  return { ...nothing, why: reason, says: reason.says, code: reason.because.length > 1 ? 'SEVERAL_LIMITS' : reason.because[0] === 'avoid' && !reason.labels.length ? 'MISSING_ALLERGEN_EVIDENCE' : Object.keys(kindOf).find(code => kindOf[code] === reason.because[0])! };
}
/** The nearest dish first. Dishes that are as near as each other come quickest first. */
export function nearest(found: Found[], user: Principal, input: SearchInput, order?: Guard['order']) {
  const near = nearer(within(user, settled(input), order));
  return [...found].sort((a, b) => near(a.about, b.about) || quickest(a.meal, b.meal));
}
export const quickest = (a: Match, b: Match) => a.eta_minutes - b.eta_minutes || b.dish_rating - a.dish_rating ||
  a.total_inr - b.total_inr || a.dish_id.localeCompare(b.dish_id, 'en');

export function qualify(rows: Row[], user: Principal, input: SearchInput, now: Date, guard: Guard & Asked = {}): SearchOutput {
  const { rules, found, search } = sift(rows, user, input, now, guard);
  const best = found.filter(({ issues }) => !issues.length).map(({ meal }) => meal);
  // Private Genie suggestions rank dishes before pagination. The public
  // search keeps its established restaurant ranking and argument schema.
  const asked = inOrder(sortOf(search));
  best.sort((a, b) => asked(a, b) || (guard.rankByDish ? b.dish_rating - a.dish_rating : 0) || b.rating - a.rating || a.eta_minutes - b.eta_minutes ||
    a.total_inr - b.total_inr || a.dish_id.localeCompare(b.dish_id, 'en'));
  const matches = guard.goesWith && !sortOf(search) ? inCourses(best) : best;
  const offset = input.offset ?? 0;
  const end = offset + (input.limit ?? 10);
  const nothing = matches.length ? null : nothingFits(rows, user, input, now, guard, { hi: guard.hi });
  // Every kitchen that has it is closed. Then the closest dishes are the ones that it will be possible to order, in the order they asked for.
  const then = nothing?.opens && !nothing.vain && nothing.opens > now ? qualify(rows, user, { ...input, offset: undefined, limit: 3 }, nothing.opens, { ...guard, catalog: undefined }).matches : [];
  return {
    currency: 'INR', understood: understood(search, rows.find(({ r }) => r.id === input.restaurant_id)?.r.name), coverage: rules.unknown ? 'limited_evidence' :
      (offset > 0 || end < matches.length ? 'partial' : 'complete'),
    total_matches: matches.length, next_offset: end < matches.length ? end : null,
    matches: matches.slice(offset, end), ...(nothing && { nothing_fits: { ...publicReason(nothing, found, user, input, guard.order), ...(then.length && { closest: then.map(meal => ({ ...meal, is_open: false, issues: ['RESTAURANT_CLOSED'] })) }) } }),
    ...(guard.catalog && { catalog: catalogOf(rows, user, input, now) }),
  };
}

/** The names of the arguments that hold this number. */
const argumentsFor = (field: Field | 'open_at', input: SearchInput): string[] => field === 'open_at' ? ['open_at'] : [
  ...({ rating: ['min_rating'], dish_rating: ['min_dish_rating'], spice_level: ['min_spice', 'max_spice'] } as Partial<Record<Field, (keyof SearchInput)[]>>)[field]?.filter(name => input[name] !== undefined) ?? [],
  ...(input.ranges?.[field] ? ['ranges.' + field] : []),
];
/** The same for programs, which need the numbers and the names of the limits as well as the words. */
function publicReason({ code, says, why, opens, vain, instead, silent, short }: Nothing, found: Found[], user: Principal, input: SearchInput, order?: Guard['order']): NonNullable<SearchOutput['nothing_fits']> {
  const { price, under } = within(user, settled(input));
  const cap = (user.budget_paise ?? Infinity) / 100;
  const { ranges: { total_inr, eta_minutes } = {} } = input;
  const inTheWay = (kind: Kind): string[] => {
    const both = (saved: boolean, asked: string[]) => [...(saved ? ['profile ' + { price: 'budget', avoid: 'allergens', diet: 'diet', minutes: '' }[kind]] : []), ...asked];
    switch (kind) {
      // "Under 184" is in the way of a dish for 184, and "up to 184" isn't.
      case 'price': return both(!under && cap === price, [...(['max_price_inr', 'under_inr'] as const).filter(name => input[name] === price && (!under || name === 'under_inr')),
        ...(total_inr && [total_inr.at_most, total_inr.under].includes(price!) ? ['ranges.total_inr'] : [])]);
      case 'minutes': return [...(input.max_eta_minutes !== undefined ? ['max_eta_minutes'] : []), ...(eta_minutes ? ['ranges.eta_minutes'] : [])];
      case 'avoid': return both(!why!.labels.length || why!.labels.some(label => user.allergens.map(spoken).includes(label)),
        [...(input.exclude_allergens?.length ? ['exclude_allergens'] : []), ...(input.without?.some(word => meaningOf(word).is === 'allergen') ? ['without'] : [])]);
      case 'diet': return both(user.diet !== 'nonveg', [...(['veg_only', 'jain_only'] as const).filter(name => input[name]), ...(noMeat(settled(input)) && !input.with?.some(word => meaningOf(word).is === 'mark') ? ['without'] : []), ...(input.with?.some(word => meaningOf(word).is === 'mark') ? ['with'] : [])]);
    }
  };
  const near = nearest(found, user, input, order).slice(0, 3);
  const { change } = why ?? {};
  const first = near[0]?.meal;
  return {
    code, message: says, limits: short ? argumentsFor(short, input) : (why?.because ?? []).flatMap(inTheWay),
    ...(why?.labels.length && { conflicting_allergens: why.labels.map(label => label.replaceAll(' ', '_')) }),
    ...(change && change.kind !== 'avoid' && first && { enough: change.kind === 'price' ? { max_price_inr: near[0]!.about.whole ?? first.total_inr } : { max_eta_minutes: first.eta_minutes } }),
    ...(silent && { unanswered: silent }), ...(opens && !vain && { opens_at: opens.toISOString() }),
    closest: near.map(({ meal, issues }) => ({ ...meal, issues })), ...(instead && { instead }),
  };
}

function catalogOf(rows: Row[], user: Principal, input: SearchInput, now: Date): SearchOutput['catalog'] {
  const query = normalize(input.query ?? '');
  const here = rows.filter(({ r }) => !input.restaurant_id || r.id === input.restaurant_id);
  return {
    local_time: new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(now),
    kitchens: [...new Map(here.map(({ r }) => [r.id, r])).values()].map(r => {
      const { city: _city, ...facts } = kitchenFacts(r, user, now);
      return { ...facts, enabled: r.is_open };
    }),
    labels: query ? here.filter(({ d }) => goesBy(d.name, query)).map(({ r, d }) => ({ dish_name: d.name, allergens: listedAllergens(d), veg_type: d.veg_type,
      jain_friendly: d.jain_friendly, spice_level: d.spice_level, price_inr: d.price_paise / 100, restaurant_id: r.id })) : [],
  };
}

export async function menu(db: PoolClient, clock: Clock, user: Principal, restaurantId: string) {
  const { rows } = await db.query<Row>(`
    SELECT row_to_json(r) AS r, row_to_json(d) AS d FROM restaurants r
    JOIN dishes d ON d.restaurant_id=r.id WHERE r.id=$1 ORDER BY d.id`, [restaurantId]);
  const r = rows[0]?.r;
  if (!r) throw new Problem('RESTAURANT_NOT_FOUND', 'No kitchen has this ID. Search again to get one.', 404);
  const now = await clock(db);
  const rules = policy(user);
  const kitchen = kitchenFacts(r, user, now);
  const dishes = rows.map(({ d }) => {
    const meal = mealFacts(d, 1, kitchen.distance_km);
    const issues = [...rules.kitchen(r, now), ...rules.dish(d), ...rules.basket(d.price_paise, meal.eta_minutes)];
    return { ...meal, eligible: issues.length === 0, issues };
  });
  return { ...kitchen, currency: 'INR', dishes };
}
