import type { Cart, SearchInput, SearchOutput } from '../contract.ts';
import { kindOf, plainWords } from '../names.ts';
import { listedAllergens } from '../policy.ts';
import type { Principal } from '../profile.ts';
import { inOrder, isKitchen, kitchensIn, meaningOf, noMeat, onScreen, present, settled, UNLISTED, wanted, type Facts as Meal, type Field, type Sort } from '../wants.ts';
import { join, short } from '../why.ts';
import { heading, hour, inOneLine, superlative } from '../wording.ts';
import type { Gateway } from './client.ts';
import { binding } from './intent.ts';
import { about, active, track, type Receipt } from './orders.ts';
import { numbers, type About, type Look, type NumberName } from './plan.ts';
import { dishName, dishWords, it, pointedAt, tidy } from './read.ts';
import type { Choice, State } from './store.ts';

// Answers to questions. They come from the menu, the labels, the bill and the orders, and never from a model: it only says what
// was asked. Looking never changes anything.

type Labelled = Pick<Choice, 'allergens' | 'veg_type' | 'dish_name' | 'dish_id'>;
export function blocked(meals: Labelled[], avoid: string[]) {
  const listed = new Set<string>(meals.flatMap(listedAllergens));
  return avoid.filter(label => listed.has(label));
}

export type Inquiry = Pick<Look, 'at' | 'about' | 'test' | 'sort' | 'open_at' | 'count'> & {
  /** Whether a dish is safe for them. Nobody can promise that, but the label can say no. */
  safe?: boolean;
  /** They ask what is in it. A label only knows the allergens, and nobody should take it for a recipe. */
  made?: boolean;
  /** "If I doubled it, how much?" The order stays as it is. */
  whatIf?: { count?: number; times?: number };
};
export type Told = {
  says: string;
  /** The dish they are talking about from now on. "Add it" means this one. */
  focus?: string;
  /** Nobody can tell which dish they mean, so the answer has to wait. */
  waits?: true;
  /** It can only be answered with dishes, so it is a search after all. */
  search?: SearchInput;
  /** Amounts that were worked out here from what the tools said. */
  worked?: number[];
};
export type Asking = {
  user: Principal; cart: Cart; choices: Choice[]; filters: SearchInput; open?: string; focus?: string; hi: boolean;
  /** They say that they have an allergy, now or before. */
  allergic?: boolean;
  /** Allergens they have only just named. They know best that such a dish isn't for them. */
  told?: string[];
  receipts: () => Promise<Receipt[]>;
};

type Kitchen = NonNullable<SearchOutput['catalog']>['kitchens'][number];
/** A dish with everything the menu says about it. Without a kitchen, it is every dish of this name. */
type Row = Omit<Meal, 'restaurant_name'> & { id?: string; name: string; price: number; most: number; restaurant_name?: string; open_hours?: string; is_open?: boolean; many?: boolean };

const rupees = (n: number) => '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
const plain = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 1 });
const spoken = (labels: string[]) => labels.map(label => label.replaceAll('_', ' '));
const known = (labels: string[]) => labels.filter(label => label !== UNLISTED);
const heat = { en: ["isn't spicy at all", 'is mild', 'is mild', 'is spicy', 'is quite spicy', 'is very spicy'], hi: ['bilkul teekha nahi hai', 'halka hai', 'halka hai', 'spicy hai', 'kaafi spicy hai', 'bahut spicy hai'] };
const marks = { en: { veg: 'is vegetarian', egg: 'has egg but no meat', nonveg: 'has meat or fish' }, hi: { veg: 'vegetarian hai', egg: 'mein anda hai, meat nahi', nonveg: 'mein meat ya fish hai' } };
const firstInHindi: Record<Field, [string, string]> = {
  total_inr: ['sabse sasti', 'sabse mehngi'], eta_minutes: ['sabse jaldi aane wali', 'sabse der se aane wali'], spice_level: ['sabse kam teekhi', 'sabse teekhi'],
  dish_rating: ['sabse kam rating wali', 'sabse achhi rating wali'], rating: ['sabse kam rating wale kitchen ki', 'sabse achhe kitchen ki'], distance_km: ['sabse paas ki', 'sabse door ki'],
  price_band: ['sabse saste kitchen ki', 'sabse mehnge kitchen ki'], prep_minutes: ['sabse jaldi banne wali', 'sabse der se banne wali'],
};
/** A number of a dish the way people say it: "₹240", "25 minutes", "4.5 out of 5". */
export function valueOf(field: Field, d: Partial<Record<Field, number>>, hi: boolean): string {
  const n = d[field];
  if (n === undefined) return hi ? 'pata nahi' : 'not known';
  switch (field) {
    case 'total_inr': return rupees(n);
    case 'eta_minutes': case 'prep_minutes': return plain(n) + (hi ? ' minute' : ' minutes');
    case 'distance_km': return plain(n) + ' km';
    case 'price_band': return 'price band ' + n;
    default: return hi ? `5 mein se ${plain(n)}` : `${plain(n)} out of 5`;
  }
}
const brief: Record<Field, (n: number) => string> = {
  total_inr: rupees, eta_minutes: n => plain(n) + ' min', spice_level: n => `spice ${plain(n)} of 5`, dish_rating: n => 'rated ' + plain(n), rating: n => 'kitchen rated ' + plain(n),
  distance_km: n => plain(n) + ' km away', price_band: n => 'price band ' + n, prep_minutes: n => `cooked in ${plain(n)} min`,
};

/** What a test asks, as the end of "is …": "vegetarian", "under ₹200", "from Dosa Point 12". */
export function testWords(test: SearchInput, many = false): string {
  const { limits, topic } = onScreen(test);
  const words = inOneLine(heading({ ...limits, avoid: [] }, topic)).replace(/^Something(?: of any taste)?(?:, | (?=\S)|$)/, '').replace(/ of any taste/, '')
    .replace(/(\w+) portion\b/, many ? '$1 portions' : 'a $1 portion').replace(/^with /, 'made with ');
  return /^(?:South|North|Chinese|Indian|Jain)\b/.test(words) ? words : words.slice(0, 1).toLowerCase() + words.slice(1);
}

export async function look(api: Gateway, q: Inquiry, text: string, at: Asking): Promise<Told> {
  const { cart, choices, hi, open, focus, user } = at;
  const pick = (en: string, hindi: string) => (hi ? hindi : en);
  const says = (en: string, hindi: string): Told => ({ says: pick(en, hindi) });
  const labels = q.at.map(name => name.trim());
  // "Nuts" are two labels, and the answer names both.
  api.evidence.learn(labelsOf(q).labels);
  const spots = (letter: string, count: number) => labels.flatMap(label => { const n = Number(new RegExp(`^${letter}(\\d+)$`, 'i').exec(label)?.[1]); return n >= 1 && n <= count ? [n - 1] : []; });
  const has = (...names: string[]) => labels.some(label => names.includes(label.toLowerCase()));

  const orders = labels.some(label => /^R\d+$/i.test(label)) || has('orders', 'order', 'my order', 'my orders');
  // Nothing on the bill, and an order on its way: then "my order" is that one.
  if (orders || (has('bill', 'cart', 'basket') && !cart.lines.length && (await at.receipts()).some(active))) {
    const all = await at.receipts();
    // What is in a dish stands on its label, whether it is still on the menu or in a box already.
    if (all.length && (q.test || q.about.some(topic => ['label', 'diet', 'cuisine', 'size'].includes(topic)))) {
      const live = all.filter(active);
      const meant = about(all, text.toLowerCase()) ?? (spots('R', all.length).length ? spots('R', all.length).map(i => all[i]!) : live.length ? live : all.slice(-1));
      const names = [...new Set(meant.flatMap(order => order.lines.map(line => kindOf(line.name))))];
      const rows: Row[] = [];
      for (const name of names) {
        const { catalog } = await api.call('search_restaurants', { query: name, limit: 1 }, { catalog: true, bound: binding(cart) });
        const same = (catalog?.labels ?? []).filter(label => kindOf(label.dish_name) === name);
        if (same.length) rows.push(summary(name, same));
      }
      if (rows.length === names.length) return { says: answer(q, rows, at) };
    }
    return { says: aboutOrders(all, q, spots('R', 99), text, hi) };
  }
  const named = labels.filter(label => !/^[SBR]\d+$/i.test(label) && !['table', 'bill', 'cart', 'basket', 'kitchens', 'kitchen', 'restaurants', 'these', 'menu'].includes(label.toLowerCase()));
  const dishesOnly = labels.some(label => /^[SB]\d+$/i.test(label)) && !q.about.some(topic => ['hours', 'km', 'kitchen_rating', 'price_band'].includes(topic)) && !q.open_at;
  // "Is Masala Point 100 open?" names it, whether the model has passed the name on or not. "Is the first one open?" is about the
  // kitchen that makes it.
  const hours = !dishesOnly && (q.about.includes('hours') || !!q.open_at);
  const places = dishesOnly ? [] : [...named, ...(hours ? kitchensIn(text) : [])];
  const made = hours && !places.length ? pointedAt(text, { choices: choices as Labelled[], lines: cart.lines as Labelled[], open, focus }) : null;
  const makers = made && ['place', 'name', 'it', 'only'].includes(made.by) ? choices.filter(choice => made.dishes.some(dish => dish.dish_id === choice.dish_id)).map(choice => choice.restaurant_name)
    .concat(cart.restaurant_name && made.dishes.some(dish => cart.lines.some(line => line.dish_id === dish.dish_id)) ? cart.restaurant_name : []) : [];
  const place = places.length || makers.length ? (await kitchensOf(api, cart)).kitchens.filter(k => makers.includes(k.restaurant_name) || places.some(name => sameName(k.restaurant_name, name))) : [];
  if (place.length) return aboutKitchens(await kitchensOf(api, cart), q, place, at, text);
  if ((has('kitchens', 'restaurants', 'kitchen') && !dishesOnly) || (hours && !dishName(text))) return aboutKitchens(await kitchensOf(api, cart), q, null, at, text);
  if (has('bill', 'cart', 'basket') && !spots('B', cart.lines.length).length) return aboutBill(api, q, text, at);

  const shown = choices.flatMap<Labelled & { restaurant_id: string }>(choice => choice.items ?? [choice]);
  const pointed = pointedAt(text, { choices: choices as Labelled[], lines: cart.lines as Labelled[], open, focus });
  // "If I doubled it, how much?" is about what is on the bill, and so is "how much for four?" when nothing else is meant.
  const lines = spots('B', cart.lines.length).map(i => cart.lines[i]!);
  const line = lines.length === 1 ? lines[0] : cart.lines.length === 1 ? cart.lines[0] : cart.lines.find(line => pointed.dishes.length === 1 && line.dish_id === pointed.dishes[0]!.dish_id);
  const wantsPrice = q.about.includes('price') || q.about.includes('total');
  if (q.whatIf || (q.count && wantsPrice && (lines.length === 1 || (!pointed.dishes.length && !labels.length && !dishWords(text) && line)))) return whatIf(q, line, at);
  if (pointed.by === 'nowhere') return { waits: true, says: choices.length ? pick(`There ${choices.length === 1 ? 'is only one dish' : `are only ${choices.length} dishes`} on the table. Which one do you mean?`,
    `Table par sirf ${choices.length} dish hain. Kaunsi dish?`) : pick('There are no dishes on the table yet. What would you like to eat?', 'Table par abhi koi dish nahi hai. Kya khana hai?') };

  // Their own words come first. The model may only add to them, such as "compare it with the second one".
  // A dish that they name and that isn't here has to be looked up. What is on the table is no answer to that.
  // "Which of these has paneer?" asks all of these about paneer, and points at no paneer dish.
  const tested = has('table', 'these') ? [q.test?.with, q.test?.with_any, q.test?.without].flatMap(list => list ?? []).flatMap(word => plainWords(word).split(' ')) : [];
  const words = (named.map(dishName).find(Boolean) || dishName(text)).split(' ').filter(word => word && !tested.includes(plainWords(word))).join(' ');
  const elsewhere = !!words && !pointed.dishes.length;
  const hinted: Labelled[] = elsewhere ? [] : [...spots('S', choices.length).map(i => choices[i] as Labelled), ...lines, ...(has('table', 'these') || (!labels.length && (q.sort || q.test) && !pointed.dishes.length && !it.test(tidy(text))) ? choices as Labelled[] : [])];
  const own = pointed.dishes as Labelled[];
  const agree = own.every(dish => hinted.some(other => other.dish_id === dish.dish_id));
  const dishes = own.length && pointed.by !== 'all' && !agree ? own : hinted.length ? hinted : own;
  if (dishes.length) {
    const wantedIds = new Set(dishes.flatMap(dish => (dish as Choice).items?.map(item => item.dish_id) ?? [dish.dish_id]));
    // Read the menu again. What it says now is what counts.
    const kitchens = new Set([...shown.filter(dish => wantedIds.has(dish.dish_id)).map(dish => dish.restaurant_id),
      ...(cart.restaurant_id && cart.lines.some(line => wantedIds.has(line.dish_id)) ? [cart.restaurant_id] : [])]);
    const rows = await rowsOf(api, cart, [...kitchens], shown);
    for (const option of choices) if (option.items) option.allergens = [...new Set(option.items.flatMap(item => item.allergens))];
    const found = [...wantedIds].flatMap(id => rows.get(id) ?? []);
    if (found.length !== wantedIds.size) return says('That dish has just left the menu. Please pick another one.', 'Yeh dish abhi menu se hat gayi. Koi aur chunein.');
    // "Is this the cheapest?" is about one dish next to all the others.
    const all = q.sort && found.length === 1 && choices.length > 1 ? [...(await rowsOf(api, cart, [...new Set(shown.map(dish => dish.restaurant_id))], shown)).values()].filter(row => shown.some(dish => dish.dish_id === row.id)) : found;
    return { says: answer(q, found, at, all), ...times(q, found), ...(found.length === 1 ? { focus: found[0]!.id } : q.sort ? { focus: ranked(found, q.sort)[0]!.id } : {}) };
  }
  if (words) {
    // A question about many dishes is answered with dishes.
    if (q.sort || q.open_at || (q.test && !labelsOf(q).labels.length)) return { says: '', search: { ...q.test, with: [words, ...(q.test?.with ?? [])], ...(q.open_at && { open_at: q.open_at }), ...(q.sort && { sort_by: q.sort.by, sort_order: q.sort.down ? 'desc' : 'asc' }) } };
    // Nobody has to sell it at this moment, and it may well be something they can't have. The label still says what is in it.
    const { catalog } = await api.call('search_restaurants', { query: words, limit: 1 }, { catalog: true, bound: binding(cart) });
    const kinds = Map.groupBy(catalog?.labels ?? [], label => kindOf(label.dish_name));
    const rows = [...kinds].map(([name, all]) => summary(name, all));
    if (rows.length) return { says: answer(q, rows, at), ...times(q, rows) };
    return says(`No kitchen in ${user.city} has ${words}, so I can't read its label.`, `${user.city} mein kisi kitchen mein ${words} nahi hai, isliye label nahi dekh sakta.`);
  }
  return { waits: true, says: choices.length || cart.lines.length ? pick('Which dish do you mean?', 'Kaunsi dish?') : pick('Which dish do you mean? Tell me its name.', 'Kaunsi dish? Naam batao.') };
}

const sameName = (kitchen: string, name: string) => {
  const simple = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return !!simple(name) && (simple(kitchen) === simple(name) || simple(kitchen).replace(/ \d+$/, '') === simple(name));
};
const kitchensOf = async (api: Gateway, cart: Cart) => (await api.call('search_restaurants', { limit: 1 }, { catalog: true, bound: binding(cart) })).catalog!;

async function rowsOf(api: Gateway, cart: Cart, kitchens: string[], cards: Labelled[]) {
  const found = new Map<string, Row>();
  for (const restaurant_id of kitchens) {
    const { dishes, currency: _currency, ...kitchen } = await api.call('get_menu', { restaurant_id }, { bound: binding(cart) });
    for (const dish of dishes) {
      // Keep the card the same as the answer.
      const card = cards.find(other => other.dish_id === dish.dish_id);
      if (card) Object.assign(card, { allergens: dish.allergens, veg_type: dish.veg_type });
      found.set(dish.dish_id, { ...kitchen, ...dish, allergens: listedAllergens(dish), id: dish.dish_id, name: short(dish.dish_name), price: dish.price_inr, most: dish.price_inr });
    }
  }
  return found;
}

/** What several portions cost. No tool has said that. */
const times = ({ count }: Inquiry, rows: Row[]): Pick<Told, 'worked'> => (count ? { worked: rows.flatMap(row => [row.price * count, row.most * count]) } : {});

type Label = NonNullable<SearchOutput['catalog']>['labels'][number];
function summary(name: string, all: Label[]): Row {
  const prices = all.map(label => label.price_inr);
  const [first] = all;
  return { name, dish_name: name, cuisine: '', allergens: [...new Set(all.flatMap(label => label.allergens))], veg_type: first!.veg_type, jain_friendly: all.every(label => label.jain_friendly),
    price: Math.min(...prices), most: Math.max(...prices), ...(new Set(all.map(label => label.spice_level)).size === 1 && { spice_level: first!.spice_level }), many: true };
}

/** The allergens that a question names, and whether they hope that the dish is free of them. */
function labelsOf(q: Inquiry): { labels: string[]; without: boolean; rest: SearchInput | null } {
  const { exclude_allergens = [], with: all = [], with_any: any = [], ...rest } = q.test ?? {};
  const named = (word: string) => { const m = meaningOf(word); return m.is === 'allergen' ? m.labels : null; };
  const words = [...all, ...any];
  const labels = [...new Set([...words.flatMap(word => named(word) ?? []), ...exclude_allergens])];
  const left = present({ ...rest, with: all.filter(word => !named(word)), with_any: any.filter(word => !named(word)) });
  return { labels, without: exclude_allergens.length > 0 && !words.some(named), rest: Object.keys(left).length ? left : null };
}
const ranked = (rows: Row[], sort: Sort) => { const order = inOrder(sort); return [...rows].sort((a, b) => order({ ...a, total_inr: a.price }, { ...b, total_inr: b.price }) || a.name.localeCompare(b.name, 'en')); };

function whatIf(q: Inquiry, line: Cart['lines'][number] | undefined, { cart, filters, user, hi }: Asking): Told {
  const pick = (en: string, hindi: string) => (hi ? hindi : en);
  if (!cart.lines.length) return { says: pick('Your order is empty, so there is nothing to work out yet.', 'Order abhi khaali hai.') };
  if (!line) return { waits: true, says: pick(`Which one do you mean: ${join(cart.lines.map(l => short(l.dish_name)), 'or')}?`, `Kaunsi: ${join(cart.lines.map(l => short(l.dish_name)), 'ya')}?`) };
  const cap = Math.min((user.budget_paise ?? Infinity) / 100, filters.max_price_inr ?? Infinity, filters.under_inr === undefined ? Infinity : filters.under_inr - 0.01);
  const count = q.whatIf?.count ?? (q.whatIf?.times ? line.quantity * q.whatIf.times : q.count ?? line.quantity);
  if (count > 99) return { says: pick('I can work that out for up to 99.', '99 tak ka hisaab bata sakta hoon.') };
  const amount = Math.round((cart.total_inr + line.price_inr * (count - line.quantity)) * 100) / 100;
  const over = Math.round((amount - cap) * 100) / 100;
  return { focus: line.dish_id, worked: [amount, over], says: pick(`With ${count} ${short(line.dish_name)} your order would be ${rupees(amount)}${over > 0 ? `, which is ${rupees(over)} over your limit` : ''}. I haven't changed it.`,
    `${count} ${short(line.dish_name)} ke saath order ${rupees(amount)} ka hoga${over > 0 ? `, aapki limit se ${rupees(over)} zyada` : ''}. Maine kuch nahi badla.`) };
}

/** The answer about one dish or several. It says what is true of each, so that nobody has to read a yes the wrong way round. */
function answer(q: Inquiry, dishes: Row[], at: Asking, among = dishes): string {
  const { hi } = at;
  const pick = (en: string, hindi: string) => (hi ? hindi : en);
  const { labels, without, rest } = labelsOf(q);
  const name = (d: Row) => (d.many ? kindOf(d.name) : dishes.filter(other => kindOf(other.name) === kindOf(d.name)).length > 1 ? d.name : kindOf(d.name));
  const names = (rows: Row[]) => join([...new Set(rows.map(name))], hi ? 'aur' : 'and');
  const single = dishes.length === 1;
  const [d] = dishes as [Row];

  if (labels.length || q.about.includes('label')) return aboutLabels(q, dishes, labels, without, at);
  if (rest) {
    // Every number has to be there. A dish that comes from many kitchens has no single price.
    const fits = wanted(settled(rest));
    const { veg_only, jain_only, max_price_inr, under_inr, max_eta_minutes } = settled(rest);
    const meatless = noMeat(settled(rest));
    const ok = (row: Row) => fits({ ...row, restaurant_name: row.restaurant_name ?? '', total_inr: row.price * (q.count ?? 1) }) && (!veg_only || row.veg_type === 'veg') && (!jain_only || row.jain_friendly) && (!meatless || row.veg_type !== 'nonveg') &&
      row.price * (q.count ?? 1) <= (max_price_inr ?? Infinity) && row.price * (q.count ?? 1) < (under_inr ?? Infinity) && (row.eta_minutes ?? 0) <= (max_eta_minutes ?? Infinity);
    const field = fieldOf(rest);
    // After "no", the fact that it was about: a dish that isn't Chinese is something else.
    const words = [...rest.with ?? [], ...rest.with_any ?? [], ...rest.without ?? []];
    const kind: About = field ? field === 'total_inr' ? 'price' : nameOf(field) : rest.cuisine || words.some(word => meaningOf(word).is === 'cuisine') ? 'cuisine' : words.some(word => meaningOf(word).is === 'size') ? 'size' : words.some(isKitchen) ? 'kitchen' : 'diet';
    const why = (row: Row) => (field || veg_only || jain_only || words.length || rest.cuisine ? sentence(kind, row, q, hi, true) : '');
    if (single) {
      const yes = ok(d);
      return pick(`${yes ? 'Yes' : 'No'}, ${name(d)} ${yes ? 'is' : "isn't"} ${testWords(rest)}. ${yes && !field ? '' : why(d)}`, `${yes ? 'Haan' : 'Nahi'}, ${name(d)} ${testWords(rest)} ${yes ? 'hai' : 'nahi hai'}. ${yes && !field ? '' : why(d)}`).trim();
    }
    const yes = dishes.filter(ok);
    const listed = (rows: Row[]) => join(rows.map(row => name(row) + (field ? ` (${valueOf(field, { ...row, total_inr: row.price * (q.count ?? 1) }, hi)})` : '')), hi ? 'aur' : 'and');
    if (!yes.length) {
      const [near] = field ? ranked(dishes, nearestTo(rest, field)) : [];
      return pick(`None of these is ${testWords(rest)}.`, `Inme se koi ${testWords(rest)} nahi hai.`) + (near ? pick(` The closest is ${name(near)}, ${valueOf(field!, { ...near, total_inr: near.price }, hi)}.`, ` Sabse kareeb ${name(near)} hai, ${valueOf(field!, { ...near, total_inr: near.price }, hi)}.`) : '');
    }
    if (yes.length === dishes.length) return pick(`Yes, all of these are ${testWords(rest, true)}.`, `Haan, yeh sab ${testWords(rest, true)} hain.`);
    const [best] = q.sort ? ranked(yes, q.sort) : [];
    if (best) return first(best, yes, q.sort!, name, hi);
    return pick(`${listed(yes)} ${yes.length > 1 ? 'are' : 'is'} ${testWords(rest, yes.length > 1)}. The ${dishes.length - yes.length > 1 ? "others aren't" : "other one isn't"}.`,
      `${listed(yes)} ${testWords(rest, yes.length > 1)} ${yes.length > 1 ? 'hain' : 'hai'}. Baaki nahi.`);
  }
  if (q.sort) {
    const order = ranked(among, q.sort);
    if (single && among.length > 1) {
      const is = inOrder(q.sort)({ ...d, total_inr: d.price }, { ...order[0]!, total_inr: order[0]!.price }) === 0;
      if (is) return pick(`Yes, ${name(d)} is the ${superlative(q.sort.by, q.sort.down)} of these, ${valueOf(q.sort.by, { ...d, total_inr: d.price }, hi)}.`, `Haan, ${name(d)} inme ${firstInHindi[q.sort.by][q.sort.down ? 1 : 0]} hai, ${valueOf(q.sort.by, { ...d, total_inr: d.price }, hi)}.`);
      return pick('No. ', 'Nahi. ') + first(order[0]!, order, q.sort, name, hi);
    }
    return first(order[0]!, order, q.sort, name, hi);
  }
  const about: About[] = q.about.length ? q.about : single ? ['everything'] : ['price', 'minutes', 'spice', 'rating'];
  if (single) return about.map(topic => sentence(topic, d, q, hi)).join(' ');
  if (about.length === 1 && about[0] === 'spice') return pick('Spice levels: ', 'Spice level: ') + dishes.map(row => `${name(row)} ${row.spice_level ?? '?'} of 5`).join(', ') + '.';
  return [...new Map(dishes.map(row => [row.id ?? row.name, `${name(row)}: ${about.map(topic => facet(topic, row, q, hi)).join(', ')}.`])).values()].join(' ');
}
const nameOf = (field: Field) => Object.entries(numbers).find(([, other]) => other === field)![0] as NumberName;
/** The number that a test is about, when it is about one number and nothing else. */
function fieldOf(test: SearchInput): Field | null {
  const { ranges = {}, max_price_inr, under_inr, max_eta_minutes, ...others } = settled(test);
  const all = [...new Set([...(max_price_inr !== undefined || under_inr !== undefined ? ['total_inr' as const] : []), ...(max_eta_minutes !== undefined ? ['eta_minutes' as const] : []), ...Object.keys(ranges) as Field[]])];
  return all.length === 1 && !Object.keys(others).length ? all[0]! : null;
}
/** The dish that comes nearest to a bound: the cheapest for "under", the dearest for "over". */
function nearestTo(test: SearchInput, field: Field): Sort {
  const { ranges = {} } = settled(test);
  const range = ranges[field];
  return { by: field, down: range?.at_least !== undefined || range?.over !== undefined };
}
function first(best: Row, rows: Row[], sort: Sort, name: (d: Row) => string, hi: boolean) {
  const value = (row: Row) => valueOf(sort.by, { ...row, total_inr: row.price }, hi);
  const same = rows.filter(row => value(row) === value(best));
  const word = superlative(sort.by, sort.down);
  if (same.length > 1) {
    const all = join([...new Set(same.map(name))], hi ? 'aur' : 'and');
    if (same.length === rows.length) return hi ? `Sab barabar hain, ${value(best)}.` : `They are all the same, ${value(best)}.`;
    return hi ? `${all} barabar hain: ${firstInHindi[sort.by][sort.down ? 1 : 0]}, ${value(best)}.` : `${all} are equally the ${word}, ${value(best)} each.`;
  }
  const from = best.restaurant_name ? (hi ? `, ${best.restaurant_name} se` : ` from ${best.restaurant_name}`) : '';
  return hi ? `${firstInHindi[sort.by][sort.down ? 1 : 0].replace(/^./, c => c.toUpperCase())} ${name(best)} hai${from}, ${value(best)}.` : `The ${word} is ${name(best)}${from}, ${value(best)}.`;
}

/** One fact about one dish, as a sentence. `again` is for a second sentence, which doesn't repeat the name. */
function sentence(topic: About, d: Row, q: Inquiry, hi: boolean, again = false): string {
  const pick = (en: string, hindi: string) => (hi ? hindi : en);
  const name = again ? pick('It', 'Yeh') : d.name;
  const count = q.count ?? 1;
  const kitchen = d.restaurant_name;
  const many = pick(`More than one kitchen makes ${d.name}, so that depends on the kitchen.`, `${d.name} kai kitchens mein milta hai, isliye yeh kitchen par depend karta hai.`);
  switch (topic) {
    case 'price': case 'total': {
      const range = d.price === d.most ? rupees(d.price * count) : pick(`${rupees(d.price * count)} to ${rupees(d.most * count)}`, `${rupees(d.price * count)} se ${rupees(d.most * count)} tak`);
      return count > 1 ? pick(`${count} portions of ${d.name} cost ${range}.`, `${count} ${d.name} ka daam ${range} hai.`) : pick(`${name} costs ${range}.`, `${again ? 'Iska' : d.name + ' ka'} daam ${range} hai.`);
    }
    case 'minutes': return d.eta_minutes === undefined ? pick(`That depends on the kitchen. Ask me to show you ${d.name} and you'll see the time for each one.`, `${d.name} ka time kitchen par depend karta hai. Kaho toh ${d.name} dikhaun.`)
      : pick(`${name} takes about ${d.eta_minutes} minutes to reach you.`, `${again ? 'Ismein' : d.name + ' mein'} ${d.eta_minutes} minute lagenge.`);
    case 'spice': return d.spice_level === undefined ? many : `${name} ${heat[hi ? 'hi' : 'en'][d.spice_level]}, ${valueOf('spice_level', d, hi)}.`;
    case 'rating': return d.dish_rating === undefined ? pick('The rating is different at each kitchen.', 'Rating har kitchen mein alag hai.') : pick(`${name} is rated ${valueOf('dish_rating', d, hi)}.`, `${again ? 'Iski' : d.name + ' ki'} rating ${valueOf('dish_rating', d, hi)} hai.`);
    case 'kitchen_rating': return !kitchen ? many : pick(`${name} comes from ${kitchen}, which is rated ${valueOf('rating', d, hi)}.`, `${name} ${kitchen} se hai, jiski rating ${valueOf('rating', d, hi)} hai.`);
    case 'km': return !kitchen ? many : pick(`${name} comes from ${kitchen}, ${valueOf('distance_km', d, hi)} away.`, `${name} ${kitchen} se hai, ${valueOf('distance_km', d, hi)} door.`);
    case 'price_band': return !kitchen ? many : pick(`${name} comes from ${kitchen}, which is in price band ${d.price_band}.`, `${name} ${kitchen} se hai, price band ${d.price_band}.`);
    case 'cooking': return d.prep_minutes === undefined ? many : pick(`${name} takes ${d.prep_minutes} minutes to cook.`, `${name} ${d.prep_minutes} minute mein banta hai.`);
    case 'diet': return `${name} ${marks[hi ? 'hi' : 'en'][d.veg_type]}${d.jain_friendly ? pick(' and marked Jain', ' aur Jain bhi') : ''}.`;
    case 'size': { const size = /\(([^)]+)\)\s*$/.exec(d.dish_name)?.[1]?.toLowerCase(); return size && size !== 'coastal' ? pick(`${name} is a ${size} portion.`, `${name} ${size} portion hai.`) : pick(`${name} is a regular portion.`, `${name} regular portion hai.`); }
    case 'kitchen': return kitchen ? pick(`${name} comes from ${kitchen}.`, `${name} ${kitchen} se hai.`) : pick(`More than one kitchen makes ${d.name}.`, `${d.name} kai kitchens mein milta hai.`);
    case 'cuisine': return d.cuisine ? pick(`${name} is ${d.cuisine === 'Desserts' ? 'a sweet' : d.cuisine === 'Street Food' || d.cuisine === 'Seafood' ? d.cuisine.toLowerCase() : d.cuisine === 'Biryani' ? 'a biryani' : d.cuisine + ' food'}.`, `${name} ${d.cuisine} hai.`) : many;
    case 'hours': return kitchen && d.open_hours ? pick(`${kitchen} is open from ${hour(d.open_hours.slice(0, 5))} to ${hour(d.open_hours.slice(6))}.`, `${kitchen} ${hour(d.open_hours.slice(0, 5))} se ${hour(d.open_hours.slice(6))} tak khula rehta hai.`) : many;
    case 'status': case 'label': case 'everything': {
      const label = known(d.allergens);
      const diet = pick(d.veg_type === 'nonveg' ? 'It has meat or fish' : d.veg_type === 'egg' ? 'It has egg' : "It's vegetarian", d.veg_type === 'nonveg' ? 'Ismein meat ya fish hai' : d.veg_type === 'egg' ? 'Ismein anda hai' : 'Yeh vegetarian hai') +
        (d.allergens.includes(UNLISTED) ? pick(', and its label says nothing about allergens.', ', aur label par allergens ke baare mein kuch nahi likha.')
          : label.length ? pick(`, and its label has ${join(spoken(label))}.`, `, aur label par ${join(spoken(label), 'aur')} hai.`) : pick(', and its label has no allergens.', ', aur label par koi allergen nahi hai.'));
      if (!kitchen) return pick(`${d.name} costs from ${rupees(d.price)}. `, `${d.name} ka daam ${rupees(d.price)} se hai. `) + diet;
      return pick(`${d.name} from ${kitchen} costs ${rupees(d.price)} and takes about ${d.eta_minutes} minutes. `, `${d.name} ${kitchen} se hai, ${rupees(d.price)}, ${d.eta_minutes} minute. `) + diet;
    }
  }
}
/** The same in a few words, next to other dishes. */
function facet(topic: About, d: Row, q: Inquiry, hi: boolean): string {
  if (topic === 'price' || topic === 'total') return d.price === d.most ? rupees(d.price * (q.count ?? 1)) : `${rupees(d.price)} ${hi ? 'se' : 'to'} ${rupees(d.most)}`;
  if (topic in numbers) { const field = numbers[topic as NumberName]; return d[field] === undefined ? (hi ? 'kitchen par depend' : 'depends on the kitchen') : brief[field](d[field]); }
  switch (topic) {
    case 'diet': return { veg: 'vegetarian', egg: hi ? 'anda hai' : 'has egg', nonveg: hi ? 'meat ya fish hai' : 'has meat or fish' }[d.veg_type] + (d.jain_friendly ? ', Jain' : '');
    case 'kitchen': return d.restaurant_name ?? (hi ? 'kai kitchens' : 'more than one kitchen');
    case 'cuisine': return d.cuisine;
    case 'size': return /\(([^)]+)\)\s*$/.exec(d.dish_name)?.[1]?.toLowerCase() ?? 'regular';
    case 'hours': return d.open_hours ? `${hour(d.open_hours.slice(0, 5))} ${hi ? 'se' : 'to'} ${hour(d.open_hours.slice(6))}` : hi ? 'kitchen par depend' : 'depends on the kitchen';
    default: return [rupees(d.price), ...(d.eta_minutes ? [`${d.eta_minutes} min`] : []), join(spoken(known(d.allergens))) || (hi ? 'koi allergen nahi likha' : 'no allergens listed')].join(', ');
  }
}

/** What to do besides reading a label, for somebody whose health depends on it. */
export const careful = (hi: boolean) => (hi ? ' Agar allergy serious hai, toh kitchen se bhi pooch lein. Labels mein shared pans ki baat nahi hoti.'
  : " If your allergy is serious, check with the kitchen too. Labels don't cover shared pans.");
function aboutLabels(q: Inquiry, dishes: Row[], asked: string[], without: boolean, { user, filters, hi, told = [], allergic = false }: Asking): string {
  const pick = (en: string, hindi: string) => (hi ? hindi : en);
  const avoid = known([...new Set([...user.allergens, ...filters.exclude_allergens ?? []])]);
  const labels = asked.length ? asked : q.safe ? avoid : [];
  const names = (rows: Row[]) => join([...new Set(rows.map(row => kindOf(row.name)))], hi ? 'aur' : 'and');
  const count = (rows: Row[]) => new Set(rows.map(row => kindOf(row.name))).size;
  const missing = (d: Row) => d.allergens.includes(UNLISTED);
  const has = (d: Row) => spoken(labels.filter(label => d.allergens.includes(label)));
  const what = join(spoken(labels), hi ? 'ya' : 'or');
  const serious = allergic || labels.some(label => avoid.includes(label)) ? careful(hi) : '';
  const nobodyKnows = (d: Row) => pick(`The label of ${d.name} doesn't say which allergens it has, so I can't tell.`, `${d.name} ke label par allergens nahi likhe, isliye pata nahi.`);
  if (dishes.length === 1) {
    const [d] = dishes as [Row];
    if (missing(d)) return nobodyKnows(d) + serious;
    const bad = spoken(avoid.filter(label => d.allergens.includes(label) && !told.includes(label)));
    const warning = bad.length ? pick(` You avoid ${join(bad)}, so this one isn't for you.`, ` Aapko ${join(bad, 'aur')} nahi chahiye, isliye yeh aapke liye nahi hai.`) : '';
    if (!labels.length) {
      const own = known(d.allergens);
      const more = q.safe ? pick(' What do you avoid?', ' Aap kya avoid karte hain?') : own.length && warning ? warning : q.made ? pick(" Labels here don't list every ingredient.", ' Label par har ingredient nahi likha hota.') : '';
      return (own.length ? pick(`${d.name} has ${join(spoken(own))} on its label.`, `${d.name} ke label par ${join(spoken(own), 'aur')} hai.`) : pick(`${d.name} has no allergens on its label.`, `${d.name} ke label par koi allergen nahi hai.`)) + more;
    }
    if (has(d).length) return pick(`${d.name} has ${join(has(d))} on its label.`, `${d.name} ke label par ${join(has(d), 'aur')} hai.`) + (q.safe && told.length ? pick(" It isn't for you.", ' Yeh aapke liye nahi hai.') : warning);
    if (q.safe && !asked.length) return pick(`${d.name} has nothing you avoid on its label.`, `${d.name} ke label par aisa kuch nahi jo aap avoid karte hain.`) + careful(hi);
    return pick(`${d.name} has no ${what} on its label.`, `${d.name} ke label par ${what} nahi hai.`) + serious;
  }
  if (!labels.length) return dishes.map(d => `${kindOf(d.name)}: ${missing(d) ? pick('allergens not listed', 'allergens nahi likhe') : join(spoken(known(d.allergens))) || pick('no allergens listed', 'koi allergen nahi likha')}`).filter((line, i, all) => all.indexOf(line) === i).join('. ') + '.';
  const unclear = dishes.filter(missing);
  const yes = dishes.filter(d => has(d).length);
  const no = dishes.filter(d => !has(d).length && !missing(d));
  const rest = unclear.length ? pick(` The label of ${names(unclear)} doesn't say.`, ` ${names(unclear)} ke label par nahi likha.`) : '';
  const haveNone = (rows: Row[]) => pick(`${names(rows)} ${count(rows) > 1 ? 'have' : 'has'} no ${what} on ${count(rows) > 1 ? 'their labels' : 'its label'}.`, `${names(rows)} ke label par ${what} nahi hai.`);
  const haveIt = (rows: Row[]) => pick(`${names(rows)} ${count(rows) > 1 ? 'have' : 'has'} ${what} on ${count(rows) > 1 ? 'their labels' : 'its label'}.`, `${names(rows)} ke label par ${what} hai.`);
  if (!yes.length) return pick(`None of these has ${what} on its label.`, `Inme se kisi ke label par ${what} nahi hai.`) + rest + serious;
  if (!no.length) return pick(`All of these have ${what} on their labels.`, `Sabke label par ${what} hai.`) + rest;
  return (without ? haveNone(no) + ' ' + haveIt(yes) : haveIt(yes) + ' ' + haveNone(no)) + rest + serious;
}

/** The bill: what is on it, what it costs, and any question about its dishes. */
async function aboutBill(api: Gateway, q: Inquiry, text: string, at: Asking): Promise<Told> {
  const { cart, hi } = at;
  const pick = (en: string, hindi: string) => (hi ? hindi : en);
  if (!cart.lines.length) return { says: pick('Your order is empty. What would you like to eat?', 'Aapka order khaali hai. Kya khana hai?') };
  if (q.whatIf || q.count) return whatIf(q, cart.lines.length === 1 ? cart.lines[0] : undefined, at);
  const about = q.about.filter(topic => !['total', 'everything', 'price', 'minutes', 'kitchen'].includes(topic));
  if (q.sort || q.test || about.length) {
    const rows = await rowsOf(api, cart, [cart.restaurant_id!], []);
    const found = cart.lines.flatMap(line => rows.get(line.dish_id) ?? []);
    if (found.length === cart.lines.length) return { says: answer({ ...q, about }, found, at) };
  }
  const list = join(cart.lines.map(line => (line.quantity > 1 ? line.quantity + ' ' : '') + short(line.dish_name)), hi ? 'aur' : 'and');
  return { says: pick(`Your order has ${list} from ${cart.restaurant_name}. It comes to ${rupees(cart.total_inr)} and takes about ${cart.eta_minutes} minutes.`,
    `Aapke order mein ${cart.restaurant_name} se ${list} hai. Total ${rupees(cart.total_inr)} hai, ${cart.eta_minutes} minute lagenge.`) };
}

function aboutOrders(orders: Receipt[], q: Inquiry, spots: number[], text: string, hi: boolean): string {
  // Their own words come first. A model that points at the wrong order doesn't count.
  const chosen = about(orders, text.toLowerCase()) ?? (spots.length ? spots.flatMap(i => orders[i] ?? []) : orders);
  if (!chosen.length || q.about.every(topic => ['status', 'minutes', 'everything'].includes(topic)) && !q.sort) return track(chosen.length ? chosen : orders, text.toLowerCase(), hi);
  const list = (order: Receipt) => join(order.lines.map(line => (line.quantity > 1 ? line.quantity + ' ' : '') + short(line.name)), hi ? 'aur' : 'and');
  const costs = (order: Receipt) => (hi ? `${order.restaurant} ka order ${rupees(order.total)} ka tha: ${list(order)}.` : `Your order from ${order.restaurant} was ${rupees(order.total)}: ${list(order)}.`);
  if (q.sort?.by === 'total_inr') return costs([...chosen].sort((a, b) => (q.sort!.down ? b.total - a.total : a.total - b.total))[0]!);
  return chosen.map(costs).join(' ');
}

/** When a kitchen opens, how good it is and how far away, for one kitchen or all of them. */
function aboutKitchens({ kitchens, local_time }: NonNullable<SearchOutput['catalog']>, q: Inquiry, named: Kitchen[] | null, { user, hi }: Asking, text: string): Told {
  const tomorrow = /\b(?:tomorrow|kal|next day)\b/i.test(text);
  const pick = (en: string, hindi: string) => (hi ? hindi : en);
  const facts = (k: Kitchen) => ({ rating: k.rating, distance_km: k.distance_km, price_band: k.price_band });
  const openThen = (k: Kitchen) => { const [start, end] = [k.open_hours.slice(0, 5), k.open_hours.slice(6)]; return k.enabled && (start <= end ? q.open_at! >= start && q.open_at! < end : q.open_at! >= start || q.open_at! < end); };
  if (named?.length === 1 && !q.sort) {
    const [k] = named as [Kitchen];
    if (q.open_at) return { says: openThen(k) ? pick(`Yes, ${k.restaurant_name} is open at ${hour(q.open_at)}.`, `Haan, ${k.restaurant_name} ${hour(q.open_at)} ko khula rehta hai.`) : pick(`No, ${k.restaurant_name} isn't open at ${hour(q.open_at)}.`, `Nahi, ${k.restaurant_name} ${hour(q.open_at)} ko khula nahi rehta.`) + (k.enabled ? pick(` It's open from ${hour(k.open_hours.slice(0, 5))} to ${hour(k.open_hours.slice(6))}.`, ` ${hour(k.open_hours.slice(0, 5))} se ${hour(k.open_hours.slice(6))} tak khulta hai.`) : '') };
    const tells = q.about.flatMap(topic => (topic === 'kitchen_rating' || topic === 'rating' ? [pick(`${k.restaurant_name} is rated ${plain(k.rating)} out of 5.`, `${k.restaurant_name} ki rating 5 mein se ${plain(k.rating)} hai.`)]
      : topic === 'km' ? [pick(`${k.restaurant_name} is ${plain(k.distance_km)} km away.`, `${k.restaurant_name} ${plain(k.distance_km)} km door hai.`)]
      : topic === 'price_band' ? [pick(`${k.restaurant_name} is in price band ${k.price_band}.`, `${k.restaurant_name} price band ${k.price_band} mein hai.`)]
      : topic === 'cuisine' ? [pick(`${k.restaurant_name} makes ${k.cuisine === 'Desserts' ? 'sweets' : k.cuisine + (/Food|food/.test(k.cuisine) ? '' : ' food')}.`, `${k.restaurant_name} mein ${k.cuisine} milta hai.`)] : []));
    return { says: tells.length ? tells.join(' ') : opening({ kitchens, local_time }, user.city, hi, k, tomorrow) };
  }
  const range = q.test ? settled(q.test).ranges ?? {} : {};
  const all = (named ?? kitchens).filter(k => k.enabled && (q.open_at ? openThen(k) : q.about.includes('hours') || k.is_open) &&
    wanted({ ranges: range })({ dish_name: '', restaurant_name: k.restaurant_name, cuisine: k.cuisine, veg_type: 'veg', jain_friendly: true, allergens: [], ...facts(k) }) &&
    (!q.test?.cuisine || k.cuisine.toLowerCase() === q.test.cuisine.toLowerCase()));
  if (q.sort) {
    const { by, down } = q.sort;
    if (!all.length || !['rating', 'distance_km', 'price_band'].includes(by)) return { says: pick('I can compare kitchens by rating, distance and price band.', 'Kitchens ko rating, doori aur price band se compare kar sakta hoon.') };
    const [best] = [...all].sort((a, b) => inOrder({ by, down })(facts(a), facts(b)) || a.restaurant_name.localeCompare(b.restaurant_name, 'en')) as [Kitchen];
    const word = { rating: down ? 'best rated' : 'lowest rated', distance_km: down ? 'farthest' : 'nearest', price_band: down ? 'most expensive' : 'cheapest' }[by as 'rating'];
    return { says: pick(`The ${word} kitchen that's open now is ${best.restaurant_name}, ${by === 'distance_km' ? plain(best.distance_km) + ' km away' : by === 'rating' ? plain(best.rating) + ' out of 5' : 'price band ' + best.price_band}.`,
      `Abhi khule kitchens mein ${{ rating: down ? 'sabse achhi rating' : 'sabse kam rating', distance_km: down ? 'sabse door' : 'sabse paas', price_band: down ? 'sabse mehnga' : 'sabse sasta' }[by as 'rating']} ${best.restaurant_name} hai, ${by === 'distance_km' ? plain(best.distance_km) + ' km' : by === 'rating' ? '5 mein se ' + plain(best.rating) : 'price band ' + best.price_band}.`) };
  }
  if (q.about.includes('hours') && !q.open_at) return { says: opening({ kitchens, local_time }, user.city, hi, undefined, tomorrow) };
  const when = q.open_at ? pick('at ' + hour(q.open_at), hour(q.open_at) + ' ko') : pick('now', 'abhi');
  if (!all.length) return { says: pick(`No kitchen in ${user.city} is open ${when}.`, `${user.city} mein ${when} koi kitchen khula nahi.`) };
  const list = join(all.slice(0, 4).map(k => k.restaurant_name), hi ? 'aur' : 'and');
  return { says: all.length > 4 ? pick(`${all.length} kitchens in ${user.city} are open ${when}. What would you like to eat?`, `${user.city} mein ${when} ${all.length} kitchens khule hain. Kya khana hai?`)
    : pick(`${list} ${all.length > 1 ? 'are' : 'is'} open ${when} in ${user.city}.`, `${user.city} mein ${when} ${list} ${all.length > 1 ? 'khule hain' : 'khula hai'}.`) };
}

const clock = (time: string) => { const [h, m] = time.split(':').map(Number) as [number, number]; return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
/** When a kitchen opens, or the first one in the city. */
export function opening({ kitchens, local_time }: Pick<NonNullable<SearchOutput['catalog']>, 'kitchens' | 'local_time'>, city: string, hi: boolean, kitchen?: Kitchen, tomorrow = false) {
  const pick = (en: string, hindi: string) => (hi ? hindi : en);
  if (kitchen && !kitchen.enabled) return pick(`${kitchen.restaurant_name} isn't taking orders, and I don't know when it will.`, `${kitchen.restaurant_name} abhi order nahi le raha, aur kab lega yeh pata nahi.`);
  const enabled = kitchens.filter(k => k.enabled);
  const times = enabled.map(k => k.open_hours.slice(0, 5)).sort();
  if (!times.length) return pick(`No kitchen in ${city} is taking orders right now.`, `${city} mein abhi koi kitchen order nahi le raha.`);
  const local = local_time.slice(-5);
  const start = kitchen?.open_hours.slice(0, 5) ?? (tomorrow ? times[0]! : times.find(t => t > local) ?? times[0]!);
  const day = tomorrow || start <= local ? pick('tomorrow', 'kal') : pick('today', 'aaj');
  if (tomorrow) return pick(`${kitchen ? kitchen.restaurant_name : `The first kitchen in ${city}`} opens tomorrow at ${clock(start)}.`, `${kitchen ? kitchen.restaurant_name : `${city} mein pehla kitchen`} kal ${clock(start)} par khulega.`);
  if (kitchen?.is_open) return pick(`${kitchen.restaurant_name} is open now, until ${clock(kitchen.open_hours.slice(6))}.`, `${kitchen.restaurant_name} abhi khula hai, ${clock(kitchen.open_hours.slice(6))} tak.`);
  if (!kitchen) {
    const open = enabled.filter(k => k.is_open).length;
    if (open) return pick(`${open} kitchens in ${city} are open now. What would you like to eat?`, `${city} mein abhi ${open} kitchens khule hain. Kya khana hai?`);
  }
  return kitchen ? pick(`${kitchen.restaurant_name} is closed right now. It opens ${day} at ${clock(start)}.`, `${kitchen.restaurant_name} abhi band hai. ${day} ${clock(start)} par khulega.`)
    : pick(`Every kitchen in ${city} is closed right now. The first one opens ${day} at ${clock(start)}.`, `${city} mein abhi sab kitchens band hain. Pehla ${day} ${clock(start)} par khulega.`);
}

/** The dish they talked about last, as long as it is still in front of them. */
export const focused = (state: State, choices: Choice[], cart: Cart) =>
  [...choices, ...cart.lines].some(dish => dish.dish_id === state.focus) ? state.focus : undefined;

