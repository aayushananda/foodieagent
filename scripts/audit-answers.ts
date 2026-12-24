/**
 * What the table and Genie should answer, worked out from the database with code of its own. Nothing in here comes from the app:
 * not its search, its order, its reasons or its words. If both make the same mistake, somebody has made it twice.
 */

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
    const [, kind, size] = /^(.*?)(?: \((\w+)\))?$/.exec(d.name)!;
    return {
      id: d.id, name: d.name, kind: kind!, size: /^(?:Large|Combo|Special)$/.test(size ?? '') ? size!.toLowerCase() : 'regular', mark: d.veg_type, jain: d.jain_friendly, spice: d.spice_level,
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
const one = (word: string) => word.toLowerCase().trim().split(/\s+/).map(part => part.replace(/([^s])s$/, '$1')).join(' ');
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
