/**
 * The words for a search. The heading over the table and the reasons under it are made from the search itself, so they always say
 * what was looked for. The tools send the same words back. The browser uses this too.
 */
import type { SearchInput } from './contract.ts';
import { plainWords } from './names.ts';
import { isKitchen, isManner, meaningOf, onScreen, present, sortOf, spicy, type Field, type Limits, type Range, type Topic } from './wants.ts';
import { asSaid, join, type Diet, type Wish } from './why.ts';

const number = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
const plain = (n: number) => number.format(n);
const rupees = (n: number) => '₹' + plain(n);
export const capital = (words: string) => words.slice(0, 1).toUpperCase() + words.slice(1);

type Noun = { one: string; any: string; many?: boolean };
/** What people call a cuisine: in front of a dish, one of its dishes, and all of them. */
const kinds: Record<string, [string, string, string]> = {
  Desserts: ['sweet', 'sweet', 'anything sweet'], Biryani: ['biryani', 'biryani', 'biryani'], Seafood: ['seafood', 'seafood dish', 'seafood'],
  'Street Food': ['street food', 'street food dish', 'street food'], Healthy: ['healthy', 'healthy dish', 'healthy food'],
};
const official = ['South Indian', 'North Indian', 'Chinese', ...Object.keys(kinds)];
function kindOfFood(cuisines: string[]): [string, string, string] {
  const name = cuisines.length > 1 ? 'Indian' : official.find(c => c.toLowerCase() === cuisines[0]!.toLowerCase()) ?? cuisines[0]!;
  return kinds[name] ?? [name, name + ' dish', name + ' food'];
}
/** These come last in a name: a "chicken biryani" is a biryani. */
const last = new Set('biryani rice dosa curry salad bowl roll noodles thali paratha chaat fry bhaji khichdi sambar vada upma masala pav puri jamun custard brownie chikki manchurian bhature makhani josh'.split(' '));

/** Places and people keep their capital letter in the middle of a sentence. */
const places = 'hyderabadi|mysore|chettinad|schezwan|hakka|kung pao|manchurian';
const inName = new RegExp(`\\b(?:${places})\\b`, 'g');
const proper = (words: string) => words.replace(inName, name => name.replace(/\b\w/g, letter => letter.toUpperCase()));
const starts = new RegExp(`^(?:${places}|jain|south|north|chinese|indian)\\b`, 'i');
/** The words of a heading or a button, for the middle of a sentence. */
export const inside = (words: string) => (starts.test(words) ? words : words.slice(0, 1).toLowerCase() + words.slice(1));

/** "dosa point 12" the way it is written on the door. */
export const kitchenName = (word: string) => word.trim().replace(/\b[a-z]/g, c => c.toUpperCase());
/** One word the way people say it, such as "nuts", "meat or fish" and "paneer". */
function said(word: string): string {
  const m = meaningOf(word);
  if (m.is === 'cuisine') return m.cuisines[0] === 'Desserts' ? 'sweets' : kindOfFood(m.cuisines)[2];
  return m.is === 'mark' && m.mark === 'nonveg' ? 'meat or fish' : isKitchen(word) ? kitchenName(word) : m.said === 'prawn' ? 'prawns' : proper(m.said);
}
const many = (words: string) => /[^s]s$/.test(words);

/** The dish they asked for, and what has to be in it: "chicken biryani" and "with nuts". */
function askedFor({ query, cuisine, with: all = [], with_any: any = [], parts }: Topic): { noun: Noun | null; has: string; from: string[]; size: string } {
  const words = all.map(word => ({ word, m: meaningOf(word) }));
  const from = words.filter(({ word, m }) => m.is === 'name' && isKitchen(word)).map(({ word }) => kitchenName(word));
  const names = [...(query ? [plainWords(query)] : []), ...words.filter(({ word, m }) => m.is === 'name' && !isKitchen(word)).map(({ m }) => m.said)]
    .sort((a, b) => Number(last.has(a)) - Number(last.has(b)));
  const cuisines = [...(cuisine ? [[cuisine]] : []), ...words.flatMap(({ m }) => (m.is === 'cuisine' ? [m.cuisines] : []))].map(kindOfFood);
  const has = words.filter(({ m }) => m.is === 'allergen' || m.is === 'mark').map(({ word }) => said(word));
  const size = words.flatMap(({ m }) => (m.is === 'size' ? [m.size.toLowerCase()] : [])).join(' ');
  let noun: Noun | null = null;
  if (parts) {
    const each = join(parts.map(part => (part.quantity > 1 ? part.quantity + ' ' : '') + part.name));
    noun = { one: each, any: each };
  } else if (names.length) {
    const name = proper([...cuisines.map(([front]) => front), ...names].join(' '));
    noun = { one: name, any: name, many: many(name) };
  } else if (cuisines.length) {
    const [[, one, food], ...more] = [cuisines.at(-1)!, ...cuisines.slice(0, -1)] as [[string, string, string], ...[string, string, string][]];
    const front = more.map(([word]) => word + ' ').join('');
    noun = { one: front + one, any: front && food === 'anything sweet' ? front + 'sweets' : front + food };
  }
  if (any.length) {
    const either = join(any.map(said), 'or');
    // "Biryani or dosa" are dishes. "Dairy or egg" is in them.
    if (!noun && any.every(word => ['name', 'cuisine'].includes(meaningOf(word).is) && !isKitchen(word))) noun = { one: either, any: either, many: true };
    else if (any.every(isKitchen)) from.push(either);
    else has.push(either);
  }
  const unsaid = words.filter(({ m }) => m.is === 'unsaid').map(({ m }) => m.said);
  const [like, much] = [unsaid.filter(isManner), unsaid.filter(word => !isManner(word))];
  return { noun, has: [...(has.length + much.length ? ['with ' + join([...has, ...much])] : []), ...(like.length ? ["that's " + join(like)] : [])].join(' '), from, size };
}

/** "Over ₹300", "4 or higher". */
function bounds(r: Range, value: (n: number) => string, more = 'more'): string {
  const [low, high] = [r.at_least ?? r.over, r.at_most ?? r.under];
  if (low !== undefined && high !== undefined) return low === high ? value(low) : `${value(low)} to ${value(high)}`;
  if (r.over !== undefined) return 'over ' + value(r.over);
  if (r.under !== undefined) return 'under ' + value(r.under);
  return low !== undefined ? `${value(low)} or ${more}` : 'up to ' + value(high!);
}
/** How spicy a dish has to be, when there is a word for it. */
export function heat(r: Range | undefined): string | null {
  if (!r) return null;
  // Spice is counted in whole steps, so less than 3 is up to 2.
  const low = Math.max(r.at_least ?? 0, r.over === undefined ? 0 : Math.floor(r.over) + 1);
  const high = Math.min(r.at_most ?? 5, r.under === undefined ? 5 : Math.ceil(r.under) - 1);
  if (high >= 5 && low >= spicy) return ['spicy', 'very spicy', 'extremely spicy'][low - spicy] ?? null;
  return low <= 0 && high >= 0 && high < spicy ? ['not spicy at all', 'very mild', 'mild'][high]! : null;
}
function bounded(field: Field, r: Range): string {
  switch (field) {
    case 'total_inr': return bounds(r, rupees);
    case 'eta_minutes': return bounds(r, n => plain(n) + ' min');
    case 'spice_level': return 'spice ' + bounds(r, plain) + ' out of 5';
    case 'dish_rating': return 'rated ' + bounds(r, plain, 'higher');
    case 'rating': return 'kitchen rated ' + bounds(r, plain, 'higher');
    case 'distance_km': return bounds(r, n => plain(n) + ' km') + ' away';
    case 'price_band': return 'kitchen in price band ' + bounds(r, plain);
    case 'prep_minutes': return 'cooked in ' + bounds(r, n => plain(n) + ' min');
  }
}
/** What comes first in this order, by the low end and by the high end. */
const orders: Record<Field, [string, string]> = {
  total_inr: ['cheapest', 'most expensive'], eta_minutes: ['quickest', 'slowest'], spice_level: ['least spicy', 'spiciest'], dish_rating: ['lowest rated', 'best rated'],
  rating: ['lowest rated kitchen', 'best kitchen'], distance_km: ['nearest', 'farthest'], price_band: ['cheapest kitchen', 'most expensive kitchen'], prep_minutes: ['quickest to cook', 'slowest to cook'],
};
export const superlative = (field: Field, down: boolean) => orders[field][down ? 1 : 0];
export function hour(time: string) {
  const [h = 0, m = 0] = time.split(':').map(Number);
  return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'am' : 'pm'}`;
}

/** Everything that has no other place in the heading, a few words each. `left` is the rest of the search when this is taken away. */
export function extras(t: Topic): { text: string; left: Topic }[] {
  const all: { text: string; left: Topic }[] = [];
  const add = (text: string, change: Topic) => void all.push({ text, left: present({ ...t, ...change }) });
  const { size, from } = askedFor(t);
  const ranges = Object.entries(t.ranges ?? {}).filter(([field, range]) => field !== 'spice_level' || !heat(range)) as [Field, Range][];
  if (size) add(size + ' portion', { with: t.with!.filter(word => meaningOf(word).is !== 'size') });
  if (from.length) add('from ' + join(from, 'or'), { with: t.with?.filter(word => !isKitchen(word)), with_any: t.with_any?.every(isKitchen) ? undefined : t.with_any });
  const [kitchens, others] = [t.without?.filter(isKitchen) ?? [], t.without?.filter(word => !isKitchen(word)) ?? []];
  if (others.length) add('no ' + join(others.map(said), 'or'), { without: kitchens });
  if (kitchens.length) add('not from ' + join(kitchens.map(said), 'or'), { without: others });
  for (const [field, range] of ranges) {
    const { [field]: _gone, ...others } = t.ranges!;
    add(bounded(field, range), { ranges: Object.keys(others).length ? others : undefined });
  }
  if (t.open_at) add('open at ' + hour(t.open_at), { open_at: undefined });
  if ((t.quantity ?? 1) > 1) add(t.quantity + ' portions', { quantity: undefined });
  const sort = sortOf(t);
  if (sort) add(superlative(sort.by, sort.down) + ' first', { sort_by: undefined, sort_order: undefined });
  return all;
}

export const dietWord = (diet: Diet) => ({ any: '', eggetarian: 'eggs are fine', vegetarian: 'vegetarian', jain: 'Jain' })[diet];
/** "under ₹300" or "up to ₹310", in two pieces. */
export function upTo(price: number): [string, string] {
  const { under, price: value } = asSaid(price);
  return [under ? 'under' : 'up to', rupees(value)];
}
/** `is` says what can be changed by pressing this piece. A plain word can't be pressed. */
export interface Piece { text: string; is?: 'taste' | 'wish' | 'kitchen' | 'diet' | 'price' | 'minutes' | 'avoid' | 'extra'; left?: Topic }
const wordless = ({ query: _q, cuisine: _c, with: _w, with_any: _a, parts: _p, ...left }: Topic): Topic => left;
/** What they asked for in groups with a comma between them, such as "Something with dairy, vegetarian, under ₹500". */
export function heading({ price, minutes, taste, diet, avoid }: Limits, t: Topic, kitchen: string | null = null): Piece[][] {
  const { noun, has } = askedFor(t);
  const like = taste ?? heat(t.ranges?.spice_level);
  const wish = (text: string): Piece => ({ is: 'wish', text, left: wordless(t) });
  // Sweets are a taste on this table. They are only here as a dish when the food has to be spicy as well.
  const name = noun?.any.replace('anything sweet', 'sweets');
  const start: Piece[] = name ? (like ? [{ is: 'taste', text: capital(like) }, wish(name)] : [wish(capital(name))]) : [{ text: 'Something' }];
  if (!name && like) start.push({ is: 'taste', text: like });
  if (has) start.push(wish(has));
  // A dish or a kind of food says enough.
  if (!like && !has && !name) start.push({ is: 'taste', text: 'of any taste' });
  if (kitchen) start.push({ text: 'from' }, { is: 'kitchen', text: kitchen });
  const groups = [start];
  if (diet !== 'any') groups.push([{ is: 'diet', text: dietWord(diet) }]);
  if (price != null) groups.push([{ text: upTo(price)[0] }, { is: 'price', text: upTo(price)[1] }]);
  if (minutes != null) groups.push([{ text: 'within' }, { is: 'minutes', text: minutes + ' min' }]);
  if (avoid.length) groups.push([{ text: 'no' }, { is: 'avoid', text: join(avoid.map(label => label.replaceAll('_', ' ')), 'or') }]);
  for (const extra of extras(t)) groups.push([{ is: 'extra', ...extra }]);
  return groups;
}
export const inOneLine = (groups: Piece[][]) => groups.map(group => group.map(piece => piece.text).join(' ')).join(', ');
/** The same for a search that came from a program. */
export function understood(search: SearchInput, kitchen?: string): string {
  const { limits, topic } = onScreen(search);
  return inOneLine(heading(limits, topic, kitchen));
}

/** What they asked for, as part of a sentence about it: "anything spicy", "the cheapest chicken biryani with nuts". */
export function wishOf(t: Topic, taste: Limits['taste'] = null, hi = false): Wish {
  const { noun: named, has } = askedFor(t);
  const sweet = taste === 'sweet' || named?.any === 'anything sweet';
  const noun = named && named.any !== 'anything sweet' ? named : null;
  const hot = taste === 'spicy' ? 'spicy' : heat(t.ranges?.spice_level);
  const { quantity: _q, sort_by: _s, ...rest } = t;
  const tail = [has, ...extras(rest).map(({ text }) => text.replace(/^no(?=\s)/, hi ? 'bina' : 'without').replace(/^not from/, 'from another kitchen than').replace(/^\w+ portion$/, 'in a $&').replace(/^(?=kitchen )/, 'from a ').replace(/^(?=open at )/, 'from a kitchen '))]
    .map(words => words && ' ' + words).join('');
  const labels = [...new Set([...t.with ?? [], ...(t.with_any?.length === 1 ? t.with_any : [])].flatMap(word => { const m = meaningOf(word); return m.is === 'allergen' && !m.part ? m.labels : []; }))];
  const more = { ...(noun?.many && { many: true }), ...(labels.length && { labels }) };
  const front = hot ? hot + ' ' : '';
  if (noun) return { one: front + (sweet ? 'sweet ' : '') + noun.one + tail, any: front + (sweet ? 'sweet ' : '') + noun.any + tail, ...more };
  if (sweet) return { one: front + 'sweet' + tail, any: (hi ? 'kuch meetha' + (hot ? ' aur ' + hot.replace('spicy', 'teekha') : '') : hot ? 'anything both sweet and ' + hot : 'anything sweet') + tail, ...more };
  return { one: front + 'dish' + tail, any: (hi ? 'kuch' : 'anything') + (hot ? ' ' + hot : '') + tail, ...more };
}
