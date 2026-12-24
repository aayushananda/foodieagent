import type { Guard } from './authority.ts';
import type { PoolClient } from 'pg';
import type { Dish, Restaurant } from './catalog.ts';
import { type SearchInput, type SearchOutput } from './contract.ts';
import { Problem } from './errors.ts';
import { closeTo } from './close.ts';
import { goesBy } from './names.ts';
import { isOpen, kitchenFacts, listedAllergens, mealFacts, nextOpening, policy, type Clock } from './policy.ts';
import { normalizeAllergens, type Principal } from './profile.ts';
import { normalize } from './units.ts';
import { nearer, nowhere, shut, why, wishFor, type Case, type Kind, type Why, type Within } from './why.ts';

export type Row = { r: Restaurant; d: Dish };

export async function cityDishes(db: PoolClient, city: string) {
  const { rows } = await db.query<Row>(`
    SELECT row_to_json(r) AS r, row_to_json(d) AS d FROM restaurants r
    JOIN dishes d ON d.restaurant_id=r.id WHERE r.city=$1`, [city]);
  return rows;
}

// A word that some dish goes by never means a kitchen: "Biryani Express" may sell only sweets. A word that nothing goes by, such
// as "sushi", is a dish that nobody has.
async function meansKitchen(db: PoolClient, query: string) {
  const { rows } = await db.query<{ name: string; kitchen: boolean }>(`
    SELECT DISTINCT name, false AS kitchen FROM dishes UNION ALL SELECT name, true FROM restaurants`);
  return !rows.some(row => !row.kitchen && goesBy(row.name, query)) && rows.some(row => row.kitchen && normalize(row.name).includes(normalize(query)));
}

export async function search(db: PoolClient, clock: Clock, user: Principal, input: SearchInput, guard: Guard = {}) {
  const { query } = input;
  const kitchens = !!query && !guard.names && await meansKitchen(db, query);
  return qualify(await cityDishes(db, user.city), user, input, await clock(db), { ...guard, ...(kitchens && { kitchens }) });
}

const kindOf: Record<string, Kind> = { ALLERGEN_CONFLICT: 'avoid', DIET_CONFLICT: 'diet', BUDGET_EXCEEDED: 'price', ETA_EXCEEDED: 'minutes' };
type Match = SearchOutput['matches'][number];
/** A dish that is what they asked for, from a kitchen that is open, and what stands in the way of ordering it. */
export type Found = { meal: Match; issues: string[]; about: Case };
export type Asked = Pick<Guard, 'names' | 'kitchens'>;

const spoken = (label: string) => label.replaceAll('_', ' ');
/** Goes through the dishes of a city once. What they asked for and the limits they set are two different things. */
export function sift(rows: Row[], user: Principal, input: SearchInput, now: Date, { names, kitchens }: Asked = {}) {
  const rules = policy(user, input);
  const quantity = input.quantity ?? 1;
  const query = normalize(input.query ?? '');
  const words = names ?? (query && !kitchens ? [query] : []);
  const found: Found[] = [];
  /** Kitchens that have it and aren't open now, but will be. */
  const later = new Set<Restaurant>();
  for (const { r, d } of rows) {
    if (input.city && normalize(r.city) !== normalize(input.city)) continue;
    if (input.restaurant_id && r.id !== input.restaurant_id) continue;
    if (input.cuisine && normalize(input.cuisine) !== normalize(r.cuisine)) continue;
    if (kitchens ? !normalize(r.name).includes(query) : words.length && !words.some(word => goesBy(d.name, word))) continue;
    if (r.rating < (input.min_rating ?? 0) || d.rating < (input.min_dish_rating ?? 0)) continue;
    if (d.spice_level < (input.min_spice ?? 0) || d.spice_level > (input.max_spice ?? 5)) continue;
    if (rules.kitchen(r, now).length) {
      if (r.is_open) later.add(r);
      continue;
    }
    const kitchen = kitchenFacts(r, user, now);
    const meal = mealFacts(d, quantity, kitchen.distance_km);
    const issues = [...rules.dish(d), ...rules.basket(d.price_paise * quantity, meal.eta_minutes)];
    found.push({
      meal: { ...kitchen, ...meal }, issues,
      about: { name: d.name, price: meal.total_inr, minutes: meal.eta_minutes, has: rules.conflicts(d).map(spoken), breaks: issues.flatMap(issue => kindOf[issue] ?? []) },
    });
  }
  return { rules, found, later: [...later], words };
}

const clockTime = new Intl.DateTimeFormat('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
export const timeOf = (at: Date) => clockTime.format(at);

/** The limits of the profile and of this search together, for the words. */
function within(user: Principal, input: SearchInput): Within {
  const caps = [{ price: user.budget_paise === null ? undefined : user.budget_paise / 100 }, { price: input.max_price_inr }, { price: input.under_inr, under: true }]
    .filter((c): c is { price: number; under?: boolean } => c.price !== undefined).sort((a, b) => a.price - b.price || Number(!!b.under) - Number(!!a.under));
  return {
    price: caps[0]?.price ?? null, under: caps[0]?.under, minutes: input.max_eta_minutes ?? null, portions: input.quantity,
    diet: user.diet === 'jain' || input.jain_only ? 'jain' : user.diet === 'veg' || input.veg_only ? 'vegetarian' : user.diet === 'eggetarian' ? 'eggetarian' : 'any',
    avoid: normalizeAllergens([...user.allergens, ...(input.exclude_allergens ?? [])]).map(spoken),
  };
}
const tasteOf = ({ min_spice, max_spice }: SearchInput) => (min_spice !== undefined && min_spice >= 3 ? 'spicy' : max_spice !== undefined && max_spice <= 2 ? 'mild' : null);

export type Nothing = {
  /** The limit in the way, or why there is nothing to order at all. */
  code: string; says: string;
  why: Why | null; opens: Date | null;
  /** A dish that comes near to what nobody has. It fits every limit. */
  instead: Match | null;
};
/**
 * Why nobody can order what they asked for, or null when somebody can. `later` is set when every kitchen is closed and `now` is
 * the moment the first one opens.
 */
export function nothingFits(rows: Row[], user: Principal, input: SearchInput, now: Date, asked: Asked = {}, { later = false, hi = false } = {}): Nothing | null {
  const { rules, found, later: closed, words } = sift(rows, user, input, now, asked);
  if (found.some(({ issues }) => !issues.length)) return null;
  const nothing = { why: null, opens: null, instead: null };
  const { city } = user;
  if (rules.unknown) return { ...nothing, code: 'MISSING_ALLERGEN_EVIDENCE', says: hi ? 'Yahan ke labels us allergy ke baare mein kuch nahi batate, isliye koi dish safe nahi bata sakta.'
    : "The labels here don't mention that allergy, so nobody can tell which dishes are safe for you." };
  if (input.city && normalize(input.city) !== normalize(city)) return { ...nothing, code: 'OUTSIDE_DELIVERY_CITY',
    says: `Your account is set to ${city}, so only kitchens in ${city} can deliver to you.` };

  const kitchens = [...new Map(rows.map(({ r }) => [r.id, r])).values()];
  const named = input.restaurant_id ? kitchens.find(r => r.id === input.restaurant_id) : undefined;
  if (input.restaurant_id && !named) return { ...nothing, code: 'OUTSIDE_DELIVERY_CITY', says: `That kitchen isn't in ${city}, so it can't deliver to you.` };
  const called = asked.kitchens ? kitchens.filter(r => normalize(r.name).includes(normalize(input.query!))) : [];
  if (asked.kitchens && !called.length) return { ...nothing, code: 'NOT_AVAILABLE',
    says: hi ? `${city} mein “${input.query}” naam ka koi kitchen nahi hai.` : `There's no kitchen called “${input.query}” in ${city}.` };
  const inPlay = named ? [named] : called.length ? called : kitchens;
  const place = { city, kitchen: named?.name ?? (called.length === 1 ? called[0]!.name : undefined), later };
  if (!inPlay.some(r => isOpen(r, now))) {
    const opens = nextOpening(inPlay, now);
    return { ...nothing, code: 'RESTAURANT_CLOSED', opens, says: shut(place, opens && timeOf(opens), hi) };
  }
  const wish = wishFor({ names: words, cuisine: input.cuisine, taste: tasteOf(input), rated: input.min_dish_rating ?? input.min_rating }, hi);
  if (!found.length) {
    const opens = nextOpening(closed, now);
    const others = sift(rows, user, { ...limitsOf(input), restaurant_id: input.restaurant_id, quantity: input.quantity }, now).found.filter(({ issues }) => !issues.length);
    const instead = closeTo([...words, input.cuisine ?? ''].join(' '), others.map(({ meal }) => meal), wish.one === 'sweet' ? 'sweet' : tasteOf(input)) ?? null;
    return { ...nothing, code: opens ? 'RESTAURANT_CLOSED' : 'NOT_AVAILABLE', opens, instead,
      says: nowhere(wish, place, opens && timeOf(opens), instead?.dish_name ?? null, hi) };
  }
  const reason = why(found.map(({ about }) => about), within(user, input), wish, place, hi)!;
  return { ...nothing, why: reason, says: reason.says, code: reason.because.length > 1 ? 'SEVERAL_LIMITS' : Object.keys(kindOf).find(code => kindOf[code] === reason.because[0])! };
}
const limitsOf = ({ exclude_allergens, veg_only, jain_only, under_inr, max_price_inr, max_eta_minutes }: SearchInput): SearchInput =>
  ({ exclude_allergens, veg_only, jain_only, under_inr, max_price_inr, max_eta_minutes });
/** The nearest dish first. Dishes that are as near as each other come quickest first. */
export function nearest(found: Found[], user: Principal, input: SearchInput) {
  const near = nearer(within(user, input));
  return [...found].sort((a, b) => near(a.about, b.about) || quickest(a.meal, b.meal));
}
export const quickest = (a: Match, b: Match) => a.eta_minutes - b.eta_minutes || b.dish_rating - a.dish_rating ||
  a.total_inr - b.total_inr || a.dish_id.localeCompare(b.dish_id, 'en');

export function qualify(rows: Row[], user: Principal, input: SearchInput, now: Date, guard: Guard = {}): SearchOutput {
  const { rules, found } = sift(rows, user, input, now, guard);
  const matches = found.filter(({ issues }) => !issues.length).map(({ meal }) => meal);
  // Private Genie suggestions rank dishes before pagination. The public
  // search keeps its established restaurant ranking and argument schema.
  matches.sort((a, b) => (guard.rankByDish ? b.dish_rating - a.dish_rating : 0) || b.rating - a.rating || a.eta_minutes - b.eta_minutes ||
    a.total_inr - b.total_inr || a.dish_id.localeCompare(b.dish_id, 'en'));
  const offset = input.offset ?? 0;
  const end = offset + (input.limit ?? 10);
  const nothing = matches.length ? null : nothingFits(rows, user, input, now, guard, { hi: guard.hi });
  return {
    currency: 'INR', coverage: rules.unknown ? 'limited_evidence' :
      (offset > 0 || end < matches.length ? 'partial' : 'complete'),
    total_matches: matches.length, next_offset: end < matches.length ? end : null,
    matches: matches.slice(offset, end), ...(nothing && { nothing_fits: publicReason(nothing, found, user, input) }),
    ...(guard.catalog && { catalog: catalogOf(rows, input, now) }),
  };
}

/** The same for programs, which need the numbers and the names of the limits as well as the words. */
function publicReason({ code, says, why, opens, instead }: Nothing, found: Found[], user: Principal, input: SearchInput): NonNullable<SearchOutput['nothing_fits']> {
  const { price } = within(user, input);
  const cap = (user.budget_paise ?? Infinity) / 100;
  const inTheWay = (kind: Kind): string[] => {
    const both = (saved: boolean, asked: string[]) => [...(saved ? ['profile ' + { price: 'budget', avoid: 'allergens', diet: 'diet', minutes: '' }[kind]] : []), ...asked];
    switch (kind) {
      case 'price': return both(cap === price, (['max_price_inr', 'under_inr'] as const).filter(name => input[name] === price));
      case 'minutes': return ['max_eta_minutes'];
      case 'avoid': return both(why!.labels.some(label => user.allergens.map(spoken).includes(label)), input.exclude_allergens?.length ? ['exclude_allergens'] : []);
      case 'diet': return both(user.diet !== 'nonveg', (['veg_only', 'jain_only'] as const).filter(name => input[name]));
    }
  };
  const near = nearest(found, user, input).slice(0, 3);
  const { change } = why ?? {};
  const first = near[0]?.meal;
  return {
    code, message: says, limits: (why?.because ?? []).flatMap(inTheWay),
    ...(why?.labels.length && { conflicting_allergens: why.labels.map(label => label.replaceAll(' ', '_')) }),
    ...(change && change.kind !== 'avoid' && first && { enough: change.kind === 'price' ? { max_price_inr: first.total_inr } : { max_eta_minutes: first.eta_minutes } }),
    ...(opens && { opens_at: opens.toISOString() }),
    closest: near.map(({ meal, issues }) => ({ ...meal, issues })), ...(instead && { instead }),
  };
}

function catalogOf(rows: Row[], input: SearchInput, now: Date): SearchOutput['catalog'] {
  const query = normalize(input.query ?? '');
  const here = rows.filter(({ r }) => !input.restaurant_id || r.id === input.restaurant_id);
  return {
    local_time: new Intl.DateTimeFormat('en-GB', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' }).format(now),
    kitchens: [...new Map(here.map(({ r }) => [r.id, r])).values()].map(r => ({ restaurant_id: r.id, restaurant_name: r.name, open_hours: r.open_hours,
      enabled: r.is_open, is_open: isOpen(r, now) })),
    labels: query ? here.filter(({ d }) => goesBy(d.name, query)).map(({ r, d }) => ({ dish_name: d.name, allergens: listedAllergens(d), veg_type: d.veg_type,
      jain_friendly: d.jain_friendly, spice_level: d.spice_level, price_inr: d.price_paise / 100, restaurant_id: r.id })) : [],
  };
}

export async function menu(db: PoolClient, clock: Clock, user: Principal, restaurantId: string) {
  const { rows } = await db.query<Row>(`
    SELECT row_to_json(r) AS r, row_to_json(d) AS d FROM restaurants r
    JOIN dishes d ON d.restaurant_id=r.id WHERE r.id=$1 ORDER BY d.id`, [restaurantId]);
  const r = rows[0]?.r;
  if (!r) throw new Problem('RESTAURANT_NOT_FOUND', 'Unknown restaurant.', 404);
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
