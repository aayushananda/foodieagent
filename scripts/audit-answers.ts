/**
 * What the table and Genie should answer, worked out from the database with code of its own. Nothing in here comes from the app:
 * not its search, its order, its reasons or its words. If both make the same mistake, somebody has made it twice.
 */

import type { Ask } from './audit-app.ts';

/** Anything that can run a query, so that this needs nothing from the app to read the menu. */
type Database = { query: (sql: string) => Promise<{ rows: Record<string, any>[] }> };

export type Kitchen = { id: string; name: string; city: string; cuisine: string; rating: number; band: number; km: number; from: string; to: string; on: boolean };
export type Dish = {
  id: string; name: string;
  /** The name without its size, and the size. A dish that names no size is a regular one. */
  kind: string; size: string;
  mark: 'veg' | 'egg' | 'nonveg'; jain: boolean; spice: number;
  /** Null when nobody has filled in the label. */
  label: string[] | null;
  price: number; cooking: number; minutes: number; rating: number; kitchen: Kitchen;
};
export type Person = { city: string; diet: 'nonveg' | 'eggetarian' | 'veg' | 'jain'; avoid: string[]; budget: number | null };

/** Reads the whole menu. Somebody who hasn't said where they are is in the middle of the city's kitchens. */
export async function readMenu(db: Database): Promise<Dish[]> {
  const kitchens = (await db.query('SELECT id, name, city, cuisine, lat, lng, rating, open_hours, is_open, price_band FROM restaurants')).rows;
  const dishes = (await db.query('SELECT id, restaurant_id, name, veg_type, jain_friendly, spice_level, allergens, price_paise, prep_minutes, rating FROM dishes')).rows;
  const middle = new Map<string, { lat: number; lng: number }>();
  for (const city of new Set(kitchens.map(k => k.city as string))) {
    const own = kitchens.filter(k => k.city === city);
    const mean = (name: string) => Math.round(own.reduce((sum, k) => sum + k[name], 0) / own.length * 1e6) / 1e6;
    middle.set(city, { lat: mean('lat'), lng: mean('lng') });
  }
  const rad = (degrees: number) => degrees * Math.PI / 180;
  const places = new Map(kitchens.map(k => {
    const { lat, lng } = middle.get(k.city)!;
    const a = Math.sin(rad(k.lat - lat) / 2) ** 2 + Math.cos(rad(lat)) * Math.cos(rad(k.lat)) * Math.sin(rad(k.lng - lng) / 2) ** 2;
    const [from, to] = k.open_hours.split('-') as [string, string];
    return [k.id as string, { id: k.id, name: k.name, city: k.city, cuisine: k.cuisine, rating: k.rating, band: k.price_band, km: 2 * 6371 * Math.asin(Math.sqrt(a)), from, to, on: k.is_open } as Kitchen];
  }));
  return dishes.map(d => {
    const kitchen = places.get(d.restaurant_id)!;
    const [, kind, size] = /^(.*?)(?: \(Coastal\))?(?: \((Large|Combo|Special|Regular)\))?$/.exec(d.name)!;
    return {
      id: d.id, name: d.name, kind: kind!, size: size?.toLowerCase() ?? 'regular', mark: d.veg_type, jain: d.jain_friendly, spice: d.spice_level,
      label: d.allergens, price: d.price_paise / 100, cooking: d.prep_minutes, minutes: Math.ceil(d.prep_minutes + kitchen.km / 20 * 60), rating: d.rating, kitchen,
    };
  });
}

/** Whether a kitchen takes orders at a time such as "19:30". One that closes at two in the morning is open past midnight. */
export const isOpen = (k: Kitchen, at: string) => k.on && (k.from < k.to ? at >= k.from && at < k.to : at >= k.from || at < k.to);

const labels: Record<string, string[]> = {
  dairy: ['dairy'], milk: ['dairy'], egg: ['egg'], gluten: ['gluten'], wheat: ['gluten'], peanut: ['peanut'], shellfish: ['shellfish'], prawn: ['shellfish'], soy: ['soy'], 'tree nut': ['tree_nut'], cashew: ['tree_nut'],
  nut: ['peanut', 'tree_nut'],
};
const cuisines: Record<string, string> = {
  sweet: 'Desserts', dessert: 'Desserts', 'south indian': 'South Indian', 'north indian': 'North Indian', chinese: 'Chinese', 'street food': 'Street Food', snack: 'Street Food', healthy: 'Healthy',
};
const ones = new Map<string, string>();
/** Lower case, and each word in the singular. The same few words come thousands of times. */
function one(word: string): string {
  let plain = ones.get(word);
  if (plain === undefined) ones.set(word, plain = word.toLowerCase().trim().split(/\s+/).map(part => part.replace(/([^s])s$/, '$1')).join(' '));
  return plain;
}
/** The allergens that a dish is known to have. An egg mark says egg as well. */
export const has = (d: Dish) => new Set([...d.label ?? [], ...(d.mark === 'egg' ? ['egg'] : [])]);

/** Whether a dish is what one word asks for. */
export function is(d: Dish, said: string): boolean {
  const word = one(said);
  const name = one(d.kind).split(' ');
  if (labels[word] && word !== 'prawn') return labels[word].some(label => has(d).has(label));
  if (cuisines[word]) return d.kitchen.cuisine === cuisines[word];
  switch (word) {
    // A veg thali from a coastal kitchen is no seafood.
    case 'seafood': return d.kitchen.cuisine === 'Seafood' && d.mark === 'nonveg';
    case 'veg': case 'vegetarian': return d.mark === 'veg';
    case 'egg dish': return d.mark === 'egg';
    // Fish is no veg food either, and nobody calls it meat.
    case 'meat': return d.mark === 'nonveg' && d.kitchen.cuisine !== 'Seafood';
    case 'nonveg': return d.mark === 'nonveg';
    case 'jain': return d.jain;
    case 'spicy': return d.spice >= 3;
    case 'mild': return d.spice <= 2;
    case 'large': case 'combo': case 'special': case 'regular': return d.size === word;
    case 'rice': return name.includes('rice') || name.includes('biryani');
    case 'chaat': return name.includes('chaat') || ['Bhel Puri', 'Pani Puri', 'Dabeli'].includes(d.kind);
  }
  if (/ \d+$/.test(said)) return d.kitchen.name.toLowerCase() === said.toLowerCase();
  return word.split(' ').every(part => name.includes(part)) || d.kitchen.name.toLowerCase().replace(/ \d+$/, '') === said.toLowerCase();
}
/** Whether a dish is free of something. A label that nobody has filled in is free of nothing. */
export const isFree = (d: Dish, said: string) => {
  const word = one(said);
  if (labels[word]) return d.label !== null && !labels[word].some(label => has(d).has(label));
  // Whoever wants no meat wants no fish either, and still eats eggs.
  if (word === 'meat') return d.mark !== 'nonveg';
  // Next to "no", a kitchen that cooks seafood is out as a whole.
  return word === 'seafood' ? d.kitchen.cuisine !== 'Seafood' : !is(d, said);
};

/** A search in plain words, the same way Genie's model writes one. */
export type Wish = {
  with?: string[]; any?: string[]; without?: string[]; limits?: string[]; sort?: string; open_at?: string; count?: number; always?: string[];
};
const numbers: Record<string, (d: Dish) => number> = {
  price: d => d.price, minutes: d => d.minutes, spice: d => d.spice, rating: d => d.rating, kitchen_rating: d => d.kitchen.rating, km: d => d.kitchen.km, price_band: d => d.kitchen.band, cooking: d => d.cooking,
};
/** Whether a dish keeps to a limit such as "price<300" or "minutes 20-30". The price is for all portions together. */
export function keeps(d: Dish, limit: string, count = 1): boolean {
  const [, name, sign, low, high] = /^([a-z_]+)\s*(<=|>=|<|>|=)?\s*([\d.]+)(?:-([\d.]+))?$/.exec(limit) ?? [];
  if (!name || !numbers[name]) throw new Error('Not a limit: ' + limit);
  const value = numbers[name](d) * (name === 'price' ? count : 1);
  const n = Number(low);
  if (high) return value >= n && value <= Number(high);
  return sign === '<' ? value < n : sign === '>' ? value > n : sign === '<=' ? value <= n : sign === '>=' ? value >= n : value === n;
}
/** The number that an order such as "least price" goes by, the smallest first. */
export function orderOf(sort: string): (d: Dish) => number {
  const [, way, name] = /^(least|most) (.+)$/.exec(sort) ?? [];
  if (!name || !numbers[name]) throw new Error('Not an order: ' + sort);
  return d => (way === 'most' ? -1 : 1) * numbers[name]!(d);
}

/** Two kitchens in one wish mean either of them, because a dish only comes from one. */
const kitchensIn = (w: Wish) => (w.with ?? []).filter(word => / (?:Cafe|Co|Corner|Darbar|Express|House|Hub|Junction|Kitchen|Point)(?: \d+)?$/.test(word));
const foodIn = (w: Wish) => (w.with ?? []).filter(word => !kitchensIn(w).includes(word));
/** Whether a dish is what they asked for, whatever it costs, however long it takes and whoever may eat it. */
export const isWish = (d: Dish, w: Wish) => foodIn(w).every(word => is(d, word)) && (!kitchensIn(w).length || kitchensIn(w).some(word => is(d, word))) && (!w.any?.length || w.any.some(word => is(d, word))) && (w.without ?? []).every(word => isFree(d, word)) &&
  (w.limits ?? []).filter(limit => !/^(?:price|minutes)\b/.test(limit)).every(limit => keeps(d, limit));
/** Whether somebody eats this at all, with what they have saved. */
export const eats = (d: Dish, p: Pick<Person, 'diet' | 'avoid'>) => (p.diet === 'nonveg' || (p.diet === 'eggetarian' ? d.mark !== 'nonveg' : d.mark === 'veg' && (p.diet === 'veg' || d.jain))) &&
  p.avoid.every(label => d.label !== null && !has(d).has(label));

/** Every dish they could order right now that is what they asked for and keeps to every limit, in the order they asked for. */
export function right(menu: Dish[], p: Person, w: Wish, at: string): Dish[] {
  const [always] = w.always ?? [];
  const found = menu.filter(d => d.kitchen.city === p.city && isOpen(d.kitchen, at) && (!w.open_at || isOpen(d.kitchen, w.open_at)) && isWish(d, w) && eats(d, p) &&
    (!always || eats(d, { diet: ({ veg: 'veg', jain: 'jain', egg: 'eggetarian', vegan: 'veg' } as const)[always]!, avoid: always === 'vegan' ? ['dairy'] : [] })) &&
    (p.budget === null || d.price * (w.count ?? 1) <= p.budget) && (w.limits ?? []).every(limit => keeps(d, limit, w.count)));
  if (!w.sort) return found;
  const by = orderOf(w.sort);
  return found.sort((a, b) => by(a) - by(b));
}

// ---- Part A of the audit: a question, everything that the customer sees, and what is wrong with it.

export type Limits = Pick<Person, 'diet' | 'avoid'> & { price: number | null; minutes: number | null };
/** One of the things people ask for. `one` and `any` are what a sentence about it may call it: "every biryani", "nobody has biryani". */
export type Food = { name: string; wish: Wish; one: RegExp; any: RegExp };
export type Question = {
  city: string; at: string; food: Food;
  /** What they have saved in My limits, and what they say this time. The stricter one counts. */
  saved: Limits; asked: Limits;
};
export type Seat = { id: string; name: string; price: number; minutes: number; kitchen: string; mark: string; jain: boolean; spice?: number; rating: number | null; allergens: string[]; lid: string | null };
export type Offer = { label: string; does: string; to?: number | null; dish?: string };
/** What stands on the table: up to six dishes with or without a lid, the sentence above them and the button under it. */
export type Shown = { seats: Seat[]; more: boolean; heading: string; says: string; offer: Offer | null };
export type Kind = 'avoid' | 'diet' | 'price' | 'minutes';

export const free: Limits = { price: null, minutes: null, diet: 'nonveg', avoid: [] };
const strict = { nonveg: 0, eggetarian: 1, veg: 2, jain: 3 };
const least = (a: number | null, b: number | null) => (a === null ? b : b === null ? a : Math.min(a, b));
export const both = (a: Limits, b: Limits): Limits => ({
  price: least(a.price, b.price), minutes: least(a.minutes, b.minutes), diet: strict[a.diet] >= strict[b.diet] ? a.diet : b.diet, avoid: [...new Set([...a.avoid, ...b.avoid])],
});
/** The kinds of limits that a dish breaks. */
export const breaks = (d: Dish, l: Limits): Kind[] => [
  ...(eats(d, { diet: 'nonveg', avoid: l.avoid }) ? [] : ['avoid'] as const), ...(eats(d, { diet: l.diet, avoid: [] }) ? [] : ['diet'] as const),
  ...(l.price !== null && d.price > l.price ? ['price'] as const : []), ...(l.minutes !== null && d.minutes > l.minutes ? ['minutes'] as const : []),
];
/** When the first of these kitchens opens. After the last one has opened, that is tomorrow. */
function opening(kitchens: Kitchen[], at: string): string | null {
  const times = kitchens.filter(k => k.on).map(k => k.from).sort();
  return times.find(time => time > at) ?? times[0] ?? null;
}
/** "18:00" the way people write it. */
const spoken = (time: string) => { const [h, m] = time.split(':'); return `${Number(h) % 12 || 12}:${m} ${Number(h) < 12 ? 'am' : 'pm'}`; };

/** Everything the menu says about a question. When every kitchen is closed, it is about the moment when the first one opens. */
export function truth(menu: Dish[], { city, at, food, saved, asked }: Question) {
  const limits = both(saved, asked);
  const here = menu.filter(d => d.kitchen.city === city);
  const kitchens = [...new Set(here.map(d => d.kitchen))];
  const closed = !kitchens.some(k => isOpen(k, at));
  const moment = closed ? opening(kitchens, at)! : at;
  const all = here.filter(d => isWish(d, food.wish));
  const open = all.filter(d => isOpen(d.kitchen, moment));
  return {
    city, limits, closed, moment, all, open, menu: here, fits: open.filter(d => !breaks(d, limits).length),
    later: open.length ? null : opening(all.map(d => d.kitchen), moment),
  };
}
export type Truth = ReturnType<typeof truth>;

const amount = (text: string) => Number(text.replaceAll(',', ''));
const listed = (text: string) => text.split(/, | or | and /).map(label => label.trim().replaceAll(' ', '_'));
const labelNames = '(?:dairy|egg|gluten|peanut|shellfish|soy|tree nut)';
const labelList = `${labelNames}(?:, ${labelNames})*(?:,? (?:or|and) ${labelNames})?`;
const least1 = (all: Dish[], by: (d: Dish) => number) => all.reduce((low, d) => Math.min(low, by(d)), Infinity);
const jain = (d: Dish) => d.jain && d.mark === 'veg';

/** The dishes that some words stand for, such as "Jain sweet without dairy up to ₹300 that's open now". */
function meant(words: string, { food }: Question, t: Truth): { dishes: Dish[]; wrong: string[] } {
  const wrong: string[] = [];
  let left = words;
  let dishes = t.open;
  const take = (shape: RegExp, only: (found: RegExpExecArray) => ((d: Dish) => boolean) | string) => {
    const found = shape.exec(left);
    if (!found) return;
    left = left.replace(shape, '');
    const kept = only(found);
    if (typeof kept === 'string') wrong.push(kept);
    else dishes = dishes.filter(kept);
  };
  const { price, minutes } = t.limits;
  take(/ (?:that's|that are) open now$/, () => (t.closed ? 'nothing is open now' : () => true));
  take(/ then$/, () => (t.closed ? () => true : '“then” is for when every kitchen is closed'));
  take(/ within (\d+) minutes$/, ([, n]) => (Number(n) === minutes ? d => d.minutes <= minutes! : `their limit isn't ${n} minutes`));
  take(/ up to ₹([\d,.]+)$/, ([, n]) => (amount(n!) === price ? d => d.price <= price! : `their limit isn't ₹${n}`));
  take(/ under ₹([\d,.]+)$/, ([, n]) => (amount(n!) - 1 === price ? d => d.price <= price! : `their limit isn't under ₹${n}`));
  take(new RegExp(` without (${labelList})$`), ([, labels]) => (listed(labels!).every(label => t.limits.avoid.includes(label)) ? d => d.label !== null && !listed(labels!).some(label => has(d).has(label)) : `they don't avoid all of ${labels}`));
  take(/ without meat$/, () => (t.limits.diet === 'eggetarian' ? d => d.mark !== 'nonveg' : "they don't mind meat"));
  take(/^Jain /, () => (t.limits.diet === 'jain' ? jain : "they aren't Jain"));
  take(/^vegetarian /, () => (t.limits.diet === 'veg' ? d => d.mark === 'veg' : "they aren't vegetarian"));
  if (!food.one.test(left)) wrong.push(`“${left}” isn't what they asked for`);
  return { dishes, wrong };
}

/** What is wrong with one dish, in words such as "has dairy, isn't vegetarian and costs ₹40 more than your limit", or null when this isn't such a sentence. */
function charges(words: string): ((d: Dish, l: Limits) => boolean)[] | null {
  const shapes: [RegExp, (found: RegExpExecArray) => (d: Dish, l: Limits) => boolean][] = [
    [new RegExp(`^has (${labelList})$`), ([, labels]) => (d, l) => { const all = l.avoid.filter(label => has(d).has(label)); return all.length === listed(labels!).length && listed(labels!).every(label => all.includes(label)); }],
    [/^isn't marked Jain$/, () => (d, l) => l.diet === 'jain' && !jain(d)],
    [/^isn't vegetarian$/, () => (d, l) => l.diet === 'veg' && d.mark !== 'veg'],
    [/^has meat or fish$/, () => (d, l) => l.diet === 'eggetarian' && d.mark === 'nonveg'],
    [/^costs ₹([\d,.]+) more than your limit$/, ([, n]) => (d, l) => l.price !== null && [l.price, l.price + 1].includes(d.price - amount(n!))],
    [/^costs exactly ₹([\d,.]+)$/, ([, n]) => (d, l) => d.price === amount(n!) && l.price === d.price - 1],
    [/^takes (\d+) minutes? longer than your limit$/, ([, n]) => (d, l) => l.minutes !== null && d.minutes - l.minutes === Number(n)],
  ];
  const parts = words.replace(new RegExp(`has ${labelList}`), labels => labels.replaceAll(', ', '|').replaceAll(' and ', '&')).split(/, | and /).map(part => part.replaceAll('|', ', ').replaceAll('&', ' and '));
  const all = parts.map(part => { for (const [shape, holds] of shapes) { const found = shape.exec(part); if (found) return holds(found); } return null; });
  return all.includes(null) ? null : all as ((d: Dish, l: Limits) => boolean)[];
}

/** Checks one sentence against the menu. Gives back what is wrong with it, or null when it knows no such sentence. */
function checked(sentence: string, q: Question, t: Truth, { seats, offer }: Shown): string[] | null {
  const { limits } = t;
  const lids = seats.filter(seat => seat.lid === null);
  let m: RegExpExecArray | null;
  const about = (words: string, holds: (all: Dish[]) => string | false) => {
    const { dishes, wrong } = meant(words, q, t);
    const more = dishes.length ? holds(dishes) : 'there is no such dish';
    return more ? [...wrong, more] : wrong;
  };
  const one = (word: string, all: Dish[]) => (word === 'only' && all.length !== 1 ? `there are ${all.length} of them` : false);
  const quickest = (name: string, minutes: string): string[] => {
    const low = least1(t.fits, d => d.minutes);
    if (Number(minutes) !== low) return [`the quickest one takes ${low} minutes`];
    return t.fits.some(d => d.minutes === low && d.name.replace(' (Regular)', '') === name) ? [] : [`${name} isn't the quickest`];
  };
  if ((m = /^(All (?:three|four|five|six)|Both|Two|Three|Four|Five)( dishes)? fit$/.exec(sentence))) {
    const count = ['', '', 'two', 'three', 'four', 'five', 'six'].indexOf(m[1] === 'Both' ? 'two' : m[1]!.replace('All ', '').toLowerCase());
    if (count !== lids.length) return [`${lids.length} lids are open`];
    return !m[2] === (count === seats.length) ? [] : [`${seats.length} dishes are on the table`];
  }
  if ((m = /^(.+) gets to you first, in (\d+) minutes$/.exec(sentence))) return quickest(m[1]!, m[2]!);
  if ((m = /^Your saved cap is ₹([\d,.]+), so I looked up to that$/.exec(sentence))) return amount(m[1]!) === q.saved.price && (q.asked.price ?? 0) > q.saved.price ? [] : ['their cap has nothing to do with it'];
  if (/^You can raise your cap in My limits$/.test(sentence)) return alone(t).has('price') && (q.asked.price ?? 0) > (q.saved.price ?? Infinity) ? [] : ['that would not help'];
  // Genie's own words for the same.
  if ((m = /^Here's what fits$/.exec(sentence))) return lids.length > 1 ? [] : [`${lids.length} lids are open`];
  if (/^Which one would you like\?$|^Say “add it” if you'd like it$/.test(sentence)) return [];
  if ((m = /^Only one dish fits: (.+) from (.+), ₹([\d,.]+)$/.exec(sentence))) {
    const [d] = t.fits;
    return t.fits.length === 1 && d!.name.replace(' (Regular)', '') === m[1] && d!.kitchen.name === m[2] && d!.price === amount(m[3]!) ? [] : [`${t.fits.length} dishes fit`];
  }
  if ((m = /^Only (.+) fits$/.exec(sentence))) return lids.length === 1 && lids[0]!.name.replace(' (Regular)', '') === m[1] ? [] : ["that isn't the only open lid"];
  if ((m = /^It takes (\d+) minutes$/.exec(sentence))) return lids.length === 1 && lids[0]!.minutes === Number(m[1]) ? [] : ["that isn't its time"];

  if ((m = /^The (cheapest|only) (.+?) costs? ₹([\d,.]+), and (your limit is|you want to pay less than) ₹([\d,]+(?:\.\d+)?)$/.exec(sentence))) {
    const [, word, words, price, under, cap] = m;
    if (amount(cap!) !== (under === 'your limit is' ? limits.price : (limits.price ?? 0) + 1)) return [`their limit is ₹${limits.price}`];
    return about(words!, all => (least1(all, d => d.price) !== amount(price!) ? `the cheapest one costs ₹${least1(all, d => d.price)}` : one(word!, all)));
  }
  if ((m = /^The (quickest|only) (.+?) takes? (\d+) minutes, and your limit is (\d+)$/.exec(sentence))) {
    const [, word, words, minutes, cap] = m;
    if (Number(cap) !== limits.minutes) return [`their limit is ${limits.minutes} minutes`];
    return about(words!, all => (least1(all, d => d.minutes) !== Number(minutes) ? `the quickest one takes ${least1(all, d => d.minutes)} minutes` : one(word!, all)));
  }
  if ((m = new RegExp(`^(Every|All|The only) (.+?) (?:has|have) (${labelList}), and you avoid (it|both|all of them|${labelNames})$`).exec(sentence))) {
    const labels = listed(m[3]!);
    if (labels.some(label => !limits.avoid.includes(label))) return [`they don't avoid all of ${m[3]}`];
    return about(m[2]!, all => (all.every(d => labels.some(label => has(d).has(label))) ? one(m![1] === 'The only' ? 'only' : '', all) : `one of them has no ${m![3]}`));
  }
  if ((m = /^(Every|All|The only) (.+?) (?:has|have) meat or fish, and you don't eat that$/.exec(sentence))) {
    return about(m[2]!, all => (limits.diet === 'eggetarian' && all.every(d => d.mark === 'nonveg') ? one(m![1] === 'The only' ? 'only' : '', all) : 'that isn’t true'));
  }
  if ((m = /^No (.+?) (?:is|are) (marked Jain|vegetarian), and you only eat (Jain|vegetarian) food$/.exec(sentence))) {
    const suits = m[2] === 'vegetarian' ? (d: Dish) => d.mark === 'veg' : jain;
    if (limits.diet !== (m[2] === 'vegetarian' ? 'veg' : 'jain')) return ["that isn't what they eat"];
    return about(m[1]!, all => (all.some(suits) ? 'there is one' : false));
  }
  if ((m = /^The closest (.+?)(?: is (.+?), but it)? ((?:has|isn't|costs|takes) .+)$/.exec(sentence))) {
    const against = charges(m[3]!);
    if (!against) return null;
    const near = t.open.filter(d => (!m![2] || d.name.replace(' (Regular)', '') === m![2]) && against.every(holds => holds(d, limits)) && breaks(d, limits).length === against.length);
    if (!near.length) return ['no dish is like that'];
    if (!(q.food.one.test(m[1]!) || m[1] === 'match')) return [`“${m[1]}” isn't what they asked for`];
    return least1(t.open, d => breaks(d, limits).length) < against.length ? ['another dish breaks fewer limits'] : [];
  }
  if ((m = /^No (open )?kitchen in (.+?) has (.+?)( right now| until (.+))?$/.exec(sentence))) {
    const [, open, city, words, end, time] = m;
    const wrong: string[] = [];
    if (city !== q.city) wrong.push(`they are in ${q.city}`);
    if (!q.food.any.test(words!)) wrong.push(`“${words}” isn't what they asked for`);
    if (t.open.length) wrong.push('there is one');
    if ((time ?? null) !== (t.later && spoken(t.later))) wrong.push(t.later ? `one has it from ${spoken(t.later)}` : 'nobody will have it later');
    if (t.closed ? open || end === ' right now' : !open) wrong.push(t.closed ? 'no kitchen is open' : 'some kitchens are closed');
    if (end === ' right now' && !t.all.length) wrong.push('nobody has it at any other time either');
    return wrong;
  }
  // Nobody ever has it, and the closed ones don't have it either.
  if ((m = /^No restaurant in (.+?) has (.+)$/.exec(sentence))) {
    return [...(m[1] === q.city ? [] : [`they are in ${q.city}`]), ...(q.food.any.test(m[2]!) ? [] : [`“${m[2]}” isn't what they asked for`]), ...(t.all.length ? ['one of them has it'] : []), ...(t.closed ? ['no kitchen is open'] : [])];
  }
  // A word that nobody here knows. No kitchen may have it, closed ones included.
  if ((m = /^No menu in (.+?) mentions “(.+)”$/.exec(sentence))) {
    return [...(m[1] === q.city ? [] : [`they are in ${q.city}`]), ...(q.food.any.test(m[2]!) ? [] : [`“${m[2]}” isn't what they asked for`]), ...(t.all.length ? ['a menu has it'] : [])];
  }
  // What Genie offers in the place of a word that nobody knows: the rest of what they said, and there has to be something to show.
  if ((m = /^Shall I show you (?:the best rated dishes|something (.+) anyway)\?$/.exec(sentence))) {
    const { price, minutes, diet } = q.asked;
    const said = new Set([...(price !== null ? [`up to ₹${price}`, `under ₹${price + 1}`] : []), ...(minutes !== null ? [`within ${minutes} min`] : []), { veg: 'vegetarian', jain: 'Jain', eggetarian: 'eggs are fine', nonveg: '' }[diet]]);
    return [...(m[1]?.split(', ') ?? []).filter(part => !said.has(part)).map(part => `they never said “${part}”`),
      ...(t.menu.some(d => isOpen(d.kitchen, t.moment) && !breaks(d, limits).length) ? [] : ['no dish here fits their limits'])];
  }
  if (sentence === 'Nothing else fits your limits either') return t.menu.some(d => isOpen(d.kitchen, t.moment) && !breaks(d, limits).length) ? ['something does'] : [];
  if (sentence === 'You can change them above') return [];
  if ((m = /^Would you like (.+) instead\?$/.exec(sentence))) {
    const dish = t.menu.find(d => d.id === offer?.dish);
    return dish && dish.kind === m[1] && isOpen(dish.kitchen, t.moment) && !breaks(dish, limits).length ? [] : ["that isn't a dish they could have"];
  }
  if ((m = /^Every kitchen in (.+?) is closed (?:right now|until (.+?)(?:, and none of them has (.+?)(?: until (.+))?)?)$/.exec(sentence))) {
    const [, city, until, words, time] = m;
    const wrong: string[] = [];
    if (!t.closed || city !== q.city) wrong.push('some are open');
    if (until && until !== spoken(t.moment)) wrong.push(`the first one opens at ${spoken(t.moment)}`);
    if (words) {
      if (!q.food.any.test(words)) wrong.push(`“${words}” isn't what they asked for`);
      if (t.open.length) wrong.push('there is one');
      if ((time ?? null) !== (t.later && spoken(t.later))) wrong.push(t.later ? `one has it from ${spoken(t.later)}` : 'nobody will have it later');
    }
    return wrong;
  }
  if ((m = /^(?:You can look around, and order from|The first one opens at|Kitchens open at) (.+)$/.exec(sentence))) return m[1] === spoken(t.moment) ? [] : [`the first one opens at ${spoken(t.moment)}`];
  return null;
}
/** Sentences end with a full stop or a question mark. The one in "₹99.50" is neither. */
const sentences = (words: string) => words.split(/(?<=[.?!])\s+(?=[A-Z₹])/).map(part => part.replace(/\.$/, ''));

/** Whether a lid says something true about its dish. Null when these are no words for a lid. */
function painted(lid: string, d: Dish, l: Limits): boolean | null {
  const all = lid.split(' and ').map(word => {
    let m: RegExpExecArray | null;
    if ((m = new RegExp(`^has (${labelNames})$`, 'i').exec(word))) return l.avoid.includes(listed(m[1]!)[0]!) && has(d).has(listed(m[1]!)[0]!);
    if (/^allergens not listed$/i.test(word)) return d.label === null && l.avoid.length > 0;
    if (/^not jain$/i.test(word)) return l.diet === 'jain' && !jain(d);
    if (/^not veg$/i.test(word)) return l.diet === 'veg' && d.mark !== 'veg';
    if (/^(?:has meat|meat or fish)$/i.test(word)) return l.diet === 'eggetarian' && d.mark === 'nonveg';
    if ((m = /^₹([\d,.]+) over$/.exec(word))) return l.price !== null && [l.price, l.price + 1].includes(d.price - amount(m[1]!));
    if ((m = /^₹([\d,.]+) over ₹([\d,.]+)$/.exec(word))) return d.price === amount(m[1]!) && l.price === amount(m[2]!) && d.price > l.price;
    if ((m = /^exactly ₹([\d,.]+)$/i.exec(word))) return d.price === amount(m[1]!) && l.price === d.price - 1;
    if ((m = /^(\d+) min over$/.exec(word))) return l.minutes !== null && d.minutes - l.minutes === Number(m[1]);
    if ((m = /^(\d+) min over (\d+)$/.exec(word))) return d.minutes === Number(m[1]) && l.minutes === Number(m[2]) && d.minutes > l.minutes;
    return null;
  });
  return all.includes(null) ? null : all.every(Boolean);
}

export type Fault = { rule: number; what: string };
/** The kinds of limits that are in the way of a dish all by themselves, so that one change is enough. */
export const alone = (t: Truth) => new Set(t.open.flatMap(d => { const all = breaks(d, t.limits); return all.length === 1 ? all : []; }));

/**
 * Everything that is wrong with an answer, by the rules of the audit. `strict` is for the version that has these sentences. Of an older one
 * it is enough when the words name the limit in the way.
 */
export function judge(q: Question, t: Truth, shown: Shown, strict = true): Fault[] {
  const { seats, offer, says, heading } = shown;
  const { limits, fits, open } = t;
  const faults: Fault[] = [];
  const fault = (rule: number, what: string) => void faults.push({ rule, what });
  const byId = new Map(t.menu.map(d => [d.id, d]));
  const fitting = new Set(fits.map(d => d.id));
  const lids = seats.filter(seat => seat.lid === null);

  for (const seat of seats) {
    const d = byId.get(seat.id);
    if (!d) { fault(6, `${seat.name} isn't on a menu in ${q.city}`); continue; }
    if (!isWish(d, q.food.wish)) fault(1, `${d.name} isn't what they asked for`);
    if (seat.lid === null && !fitting.has(d.id)) fault(2, `the lid of ${says_(d)} is open, but it ${isOpen(d.kitchen, t.moment) ? 'breaks ' + breaks(d, limits).join(' and ') : 'comes from a closed kitchen'}`);
    if (seat.lid !== null && fitting.has(d.id)) fault(2, `${says_(d)} fits, and its lid is closed`);
    else if (seat.lid !== null && painted(seat.lid, d, limits) !== true) fault(2, `the lid of ${says_(d)} says “${seat.lid}”`);
    if (seat.name !== d.name || seat.price !== d.price || seat.minutes !== d.minutes || seat.kitchen !== d.kitchen.name || seat.mark !== d.mark || seat.jain !== d.jain || (seat.spice ?? d.spice) !== d.spice ||
        (seat.rating ?? 0) !== d.rating || [...seat.allergens].sort().join() !== [...d.label ?? ['not listed']].map(label => label.replaceAll('_', ' ')).sort().join()) fault(6, `${says_(d)} is shown as ${JSON.stringify(seat)}`);
  }
  if (new Set(seats.map(seat => seat.id)).size < seats.length) fault(7, 'a dish is on the table twice');
  if (fits.length && !lids.length) fault(3, `${fits.length} dishes fit, and every lid is closed`);
  else if (lids.length < Math.min(6, fits.length)) fault(3, `${fits.length} dishes fit, and only ${lids.length} lids are open`);
  if (!fits.length && open.length && seats.length < Math.min(6, open.length)) fault(4, `nothing fits, and only ${seats.length} of ${open.length} dishes are there to show why`);
  if (!says) fault(6, 'there are no words');

  if (!strict) {
    const named = { avoid: new RegExp(limits.avoid.map(label => label.replaceAll('_', '.')).join('|') || 'x^', 'i'), diet: /vegetarian|jain|diet|meat|\bveg\b/i, price: /₹|budget|price|cost/i, minutes: /\bmin/i };
    if (!fits.length && open.length && ![...new Set(open.flatMap(d => breaks(d, limits)))].some(kind => named[kind].test(says))) fault(4, `the words don't say why: “${says}”`);
    if (!open.length && !t.closed && !/\b(?:no|not|none|nothing|doesn't|isn't)\b/i.test(says)) fault(4, `the words don't say that nobody has it: “${says}”`);
  } else {
    for (const sentence of sentences(says)) {
      const wrong = checked(sentence, q, t, shown);
      if (!wrong) fault(6, `nobody knows this sentence: “${sentence}”`);
      else for (const what of wrong) fault(6, `“${sentence}”: ${what}`);
    }
    if (!fits.length && open.length && !/\b(?:limit|less than|avoid|you only eat|you don't eat|marked Jain|vegetarian|meat|exactly)\b/.test(says)) fault(4, `the words don't say why: “${says}”`);
    if (!open.length && !/^(?:Every kitchen .* )?No (?:(?:open )?kitchen|restaurant|menu in .+ mentions)|^Every kitchen .*, and none of them has /.test(says)) fault(4, `nobody has it, and the words don't say so: “${says}”`);
    // The line at the top says how the request was read.
    const { price, minutes, diet, avoid } = limits;
    const parts = [
      ...(price !== null ? [price % 10 === 9 ? `under ₹${price + 1}` : `up to ₹${price}`] : []), ...(minutes !== null ? [`within ${minutes} min`] : []),
      ...(diet === 'nonveg' ? [] : [{ eggetarian: 'eggs are fine', veg: 'vegetarian', jain: 'Jain' }[diet]]), ...avoid.map(label => label.replaceAll('_', ' ')),
    ];
    for (const part of parts) if (!heading.includes(part)) fault(6, `the heading “${heading}” doesn't say “${part}”`);
    if (!q.food.any.test(heading.split(',')[0]!.replace(/^Something /, 'anything ').replace(/ of any taste$/, ''))) fault(6, `the heading “${heading}” doesn't name what they asked for`);
  }

  const single = alone(t);
  if (!fits.length && open.length) {
    if (offer?.does === 'price' || offer?.does === 'minutes') {
      const kind = offer.does;
      const values = open.filter(d => breaks(d, limits).join() === kind).map(d => d[kind]);
      const step = kind === 'price' ? 10 : 5;
      const enough = Math.ceil(Math.min(...values) / step) * step;
      if (!values.length) fault(5, `“${offer.label}” wouldn't open a lid`);
      else if (offer.to !== enough) fault(5, `“${offer.label}”, and ${enough} would be enough`);
      else if (!offer.label.includes(enough.toLocaleString('en-IN'))) fault(5, `“${offer.label}” doesn't name ${enough}`);
    } else if (offer?.does === 'limits') {
      if (!single.has('avoid') && !single.has('diet')) fault(5, `“${offer.label}” wouldn't open a lid`);
    } else if (single.size) fault(5, `changing ${[...single].join(' or ')} would help, and ${offer ? `the button says “${offer.label}”` : 'there is no button'}`);
    else if (offer) fault(5, `no single change helps, and the button says “${offer.label}”`);
  } else if (!open.length && offer?.does === 'open') {
    const dish = byId.get(offer.dish!);
    if (!dish || !isOpen(dish.kitchen, t.moment) || breaks(dish, limits).length) fault(5, `“${offer.label}” opens a dish they can't have`);
    // They asked for more than their own cap allows, and Genie kept to the cap.
  } else if (offer?.does === 'price' && (q.asked.price ?? 0) > (q.saved.price ?? Infinity)) {
    if (offer.to !== Math.ceil(q.asked.price! / 10) * 10) fault(5, `“${offer.label}”, and they asked for ₹${q.asked.price}`);
  } else if (offer && ['price', 'minutes', 'limits'].includes(offer.does)) fault(5, `“${offer.label}” changes nothing here`);
  return faults;
}
const says_ = (d: Dish) => `${d.name} (₹${d.price}, ${d.minutes} min)`;

// ---- Part A as a program: node scripts/audit-answers.ts [folder of an older version]

const taste = (name: string, word: string): [Food, Ask] => [
  { name, wish: { with: [word] }, one: new RegExp(name === 'sweet' ? '^(?:sweet|dessert)$' : `^${name} dish$`), any: new RegExp(`^anything ${name}$`) }, { taste: name as 'sweet' | 'spicy', topic: {} }];
const cuisine = (name: string, one: string, any: string): [Food, Ask] => [
  { name: any, wish: { with: [name.toLowerCase()] }, one: new RegExp(`^${one}$`), any: new RegExp(`^${any}$`, 'i') }, name === 'Desserts' ? { taste: 'sweet', topic: {} } : { taste: null, topic: { with: [name.toLowerCase()] }, before: { cuisine: name } }];
const dish = (name: string): [Food, Ask] => [
  { name, wish: { with: [name] }, one: new RegExp(`^${name}$`, 'i'), any: new RegExp(`^${name}$`, 'i') }, { taste: null, topic: { with: [name] }, before: { query: name } }];
/** Sweet, spicy, every cuisine, the forty most common dishes and ten things that nobody sells. */
function requests(menu: Dish[]): [Food, Ask][] {
  const count = new Map<string, number>();
  for (const d of menu) count.set(d.kind, (count.get(d.kind) ?? 0) + 1);
  const common = [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 40).map(([name]) => name.toLowerCase());
  return [
    taste('sweet', 'sweet'), taste('spicy', 'spicy'),
    cuisine('Biryani', 'biryani', 'biryani'), cuisine('Chinese', 'Chinese dish', 'Chinese food'), cuisine('Desserts', 'sweet', 'anything sweet'), cuisine('Healthy', 'healthy dish', 'healthy food'),
    cuisine('North Indian', 'North Indian dish', 'North Indian food'), cuisine('Seafood', 'seafood dish', 'seafood'), cuisine('South Indian', 'South Indian dish', 'South Indian food'),
    cuisine('Street Food', 'street food dish', 'street food'),
    ...common.map(name => dish(name.replace(' (coastal)', ''))), ...['sushi', 'pizza', 'burger', 'pasta', 'momos', 'tacos', 'shawarma', 'ramen', 'croissant', 'haggis'].map(dish),
  ];
}
const cities = ['Bengaluru', 'Chennai', 'Delhi', 'Hyderabad', 'Mumbai', 'Pune'];
const times = ['10:30', '13:00', '20:00', '22:45', '03:00'];
const prices = [100, 150, 300, 500];
const waits = [20, 30, 45];
const eaters = ['nonveg', 'eggetarian', 'veg', 'jain'] as const;
const avoided = [['dairy'], ['peanut'], ['gluten'], ['egg'], ['dairy', 'peanut']];
const singles: Partial<Limits>[] = [{}, ...prices.map(price => ({ price })), ...waits.map(minutes => ({ minutes })), ...eaters.map(diet => ({ diet })), ...avoided.map(avoid => ({ avoid }))];

/** The same numbers every time, so that a fault can be looked at again. */
function dice(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** What somebody would type for it. */
function typed({ food, asked: { price, minutes, diet, avoid } }: Question): string {
  const name = food.name.startsWith('anything ') || !['sweet', 'spicy'].includes(food.name) ? food.name : 'something ' + food.name;
  return [
    name, ...(price === null ? [] : [`under ${price + 1}`]), ...(minutes === null ? [] : [`within ${minutes} minutes`]), ...(avoid.length ? ['no ' + avoid.join(' or ')] : []),
    // "I eat eggs" and "no egg" in one message would be two different things.
    ...(diet === 'nonveg' ? [] : [{ eggetarian: avoid.includes('egg') ? 'no meat' : 'I eat eggs but no meat', veg: 'vegetarian', jain: 'jain' }[diet]]),
  ].join(', ');
}

type Tally = { compared: number; wrong: number; faults: Record<string, { count: number; examples: string[] }> };
const nothing = (): Tally => ({ compared: 0, wrong: 0, faults: {} });
function add(to: Tally, more: Tally) {
  to.compared += more.compared;
  to.wrong += more.wrong;
  for (const [name, { count, examples }] of Object.entries(more.faults)) {
    const own = to.faults[name] ??= { count: 0, examples: [] };
    own.count += count;
    own.examples = [...own.examples, ...examples].slice(0, 6);
  }
}

/**
 * One share of all questions: some pairs of a city and a time, each with every request and every limit, and random mixes of limits. A
 * quarter of the mixes is typed to Genie as well. The normal tests only take a few of the mixes.
 */
export async function audit({ folder = '.', share = 0, shares = 1, mixes = 3000, every = true, words = false, seed = 0 }: {
  folder?: string; share?: number; shares?: number; mixes?: number; every?: boolean;
  /** Types every mix instead of a quarter of them. Another seed gives other questions. */
  words?: boolean; seed?: number;
} = {}): Promise<Tally> {
  const { openApp } = await import('./audit-app.ts');
  const app = await openApp(folder);
  const strict = folder === '.';
  const tally = nothing();
  try {
    const menu = await readMenu(app.db);
    const foods = requests(menu);
    const pairs = cities.flatMap(city => times.map(at => ({ city, at })));
    for (const [n, { city, at }] of pairs.entries()) {
      if (n % shares !== share) continue;
      const random = dice(seed * 100 + n + 1);
      const some = <T>(all: readonly T[]) => all[Math.floor(random() * all.length)]!;
      app.at(at);
      const ask = async (question: Question, page: Ask, how: { typed?: boolean; again?: boolean }) => {
        const t = truth(menu, question);
        const text = how.typed ? typed(question) : null;
        const shown = text ? await app.type(text) : await app.look(question, page);
        const faults = judge(question, t, shown, strict);
        if (!text) {
          const { offer } = shown;
          if (offer && !t.fits.length && t.open.length && (offer.does === 'price' || offer.does === 'minutes')) {
            const after = await app.loosen(offer);
            if (!after.seats.some(seat => seat.lid === null)) faults.push({ rule: 5, what: `after “${offer.label}” every lid is still closed` });
          } else {
            const all = how.again ? await app.all() : null;
            if (all) {
              const front = new Set(all.slice(0, t.fits.length));
              if (new Set(all).size < all.length) faults.push({ rule: 7, what: `“More dishes” repeats ${all.length - new Set(all).size} of ${all.length}` });
              const lost = t.fits.filter(d => !front.has(d.id));
              if (lost.length) faults.push({ rule: 7, what: `“More dishes” leaves out ${lost.length} of the ${t.fits.length} that fit` });
            }
            if (how.again && JSON.stringify(await app.again()) !== JSON.stringify(shown)) faults.push({ rule: 7, what: 'the same request gave another answer' });
          }
        }
        tally.compared++;
        if (!faults.length) return;
        tally.wrong++;
        const { saved, asked } = question;
        for (const { rule, what } of faults.filter((f, i) => faults.findIndex(other => other.rule === f.rule) === i)) {
          const own = tally.faults[`rule ${rule}${text ? ', typed' : ''}`] ??= { count: 0, examples: [] };
          own.count++;
          if (own.examples.length < 6 && !own.examples.some(example => example.endsWith(what))) {
            own.examples.push(`${city} ${at}, ${text ? `“${text}”` : `${question.food.name} ${JSON.stringify(asked)}`}, saved ${JSON.stringify(saved)}\n      “${shown.says}”${shown.offer ? ` [${shown.offer.label}]` : ''}\n      ${what}`);
          }
        }
      };
      for (const [i, single] of every ? singles.entries() : []) {
        // Half of the limits are saved in My limits, and half of them are said this time.
        const own = random() < 0.5;
        const saved = own ? { ...free, ...single } : free;
        const asked = own ? free : { ...free, ...single };
        await app.person({ city, at, food: foods[0]![0], saved, asked });
        for (const [k, [food, page]] of foods.entries()) await ask({ city, at, food, saved, asked }, page, { again: (i + k) % 5 === 0 });
      }
      for (let i = 0; i < Math.round(mixes / pairs.length); i++) {
        const limits = (): Limits => ({ price: random() < 0.5 ? some(prices) : null, minutes: random() < 0.5 ? some(waits) : null, diet: some(eaters), avoid: random() < 0.6 ? some(avoided) : [] });
        const [food, page] = some(foods);
        const saved = random() < 0.6 ? { ...limits(), minutes: null } : free;
        const asked = random() < 0.8 ? limits() : free;
        await app.person({ city, at, food, saved, asked });
        const question = { city, at, food, saved, asked };
        if (!words) await ask(question, page, {});
        if (words || i % 4 === 0) await ask({ ...question, asked: { ...asked, price: asked.price && asked.price - 1 } }, page, { typed: true });
      }
    }
  } finally {
    await app.close();
  }
  return tally;
}

if (import.meta.main) {
  const [folder = '.', share, shares, mixes = '3000'] = process.argv.slice(2);
  if (share && shares) console.log(JSON.stringify(await audit({ folder, share: Number(share), shares: Number(shares), mixes: Number(mixes) })));
  else {
    const { spawn } = await import('node:child_process');
    const { availableParallelism } = await import('node:os');
    const count = Math.max(1, Math.min(10, availableParallelism() - 2));
    const total = nothing();
    const started = Date.now();
    await Promise.all(Array.from({ length: count }, (_, i) => new Promise<void>((done, failed) => {
      const child = spawn(process.execPath, [import.meta.filename, folder, String(i), String(count), mixes], { stdio: ['ignore', 'pipe', 'inherit'] });
      let out = '';
      child.stdout.on('data', chunk => { out += chunk; });
      child.on('close', code => {
        if (code) return failed(new Error(`Share ${i} stopped with ${code}`));
        add(total, JSON.parse(out.trim().split('\n').at(-1)!));
        done();
      });
    })));
    for (const [name, { count, examples }] of Object.entries(total.faults).sort()) console.log(`${name}: ${count}\n    ${examples.join('\n    ')}`);
    console.log(`${total.compared.toLocaleString('en-IN')} answers compared, ${total.wrong.toLocaleString('en-IN')} wrong, ${Math.round((Date.now() - started) / 1000)} s`);
    process.exitCode = total.wrong ? 1 : 0;
  }
}
