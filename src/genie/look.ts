import { isDish } from '../close.ts';
import type { Cart, SearchInput, SearchOutput } from '../contract.ts';
import { goesBy, kindOf, onTheMenu, plainWords } from '../names.ts';
import { listedAllergens } from '../policy.ts';
import type { Principal } from '../profile.ts';
import { elsewhere, nobodySays, unsaid } from '../silent.ts';
import { has as goesFor, inOrder, inside, isKitchen, meaningOf, noMeat, present, settled, UNLISTED, wanted, type Facts as Meal, type Field, type Range, type Sort } from '../wants.ts';
import { ifKnown, join, short, takesAbout } from '../why.ts';
import { heat as howSpicy, hour, kitchenName, superlative } from '../wording.ts';
import type { Gateway } from './client.ts';
import { binding } from './intent.ts';
import { kitchensIn } from './kitchens.ts';
import { about, active, track, type Receipt } from './orders.ts';
import { numbers, type About, type Look, type NumberName } from './plan.ts';
import { asksInside, dishName, dishWords, it, ofKitchen, placesIn, pointedAt, tidy } from './read.ts';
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
  /** "Does it have rice?" asks what is in a dish, and "is it a rice dish?" what it is. */
  inside?: boolean;
  /** "Veg or non veg?" has no yes or no for an answer. */
  which?: boolean;
  /** "If I doubled it, how much?" The order stays as it is. */
  whatIf?: { count?: number; times?: number };
};
export type Told = {
  says: string;
  /** The dish they are talking about from now on. "Add it" means this one. */
  focus?: string;
  /** Nobody can tell which dish they mean, so the answer has to wait. */
  waits?: true;
  /** Nobody here has the dish that this is about, so no label was read. */
  missed?: true;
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

/** A number with its bounds: "under ₹200", "4 or higher", "between ₹150 and ₹250". */
function bound(r: Range, value: (n: number) => string, hi: boolean, more = 'more', between = true): string {
  const [low, high] = [r.at_least ?? r.over, r.at_most ?? r.under];
  if (low !== undefined && high !== undefined) return low === high ? value(low) : hi ? `${value(low)} se ${value(high)} tak` : between ? `between ${value(low)} and ${value(high)}` : `${value(low)} to ${value(high)}`;
  if (r.over !== undefined) return hi ? value(r.over) + ' se zyada' : 'over ' + value(r.over);
  if (r.under !== undefined) return hi ? value(r.under) + ' se kam' : 'under ' + value(r.under);
  return low !== undefined ? (hi ? value(low) + ' ya zyada' : `${value(low)} or ${more}`) : hi ? value(high!) + ' tak' : 'up to ' + value(high!);
}
/** How far away or how long from now: "within 3 km", "more than 45 minutes away". */
function away(r: Range, unit: string, hi: boolean): string {
  const [low, high] = [r.at_least ?? r.over, r.at_most ?? r.under];
  if (hi) return low === undefined && r.at_most !== undefined ? `${plain(r.at_most)} ${unit} ke andar` : bound(r, n => `${plain(n)} ${unit}`, true) + (unit === 'km' ? ' door' : ' wali dish');
  if (low !== undefined && high !== undefined) return `${plain(low)} to ${plain(high)} ${unit} away`;
  if (low !== undefined) return r.over !== undefined ? `more than ${plain(low)} ${unit} away` : `${plain(low)} ${unit} or more away`;
  return r.under !== undefined ? `less than ${plain(r.under)} ${unit} away` : `${unit === 'km' ? '' : 'here '}within ${plain(high!)} ${unit}`;
}
const heatInHindi: Record<string, string> = { 'not spicy at all': 'bina mirch', 'very mild': 'bahut halka', mild: 'halka', 'very spicy': 'bahut spicy', 'extremely spicy': 'sabse spicy' };
/** What one word asks, after "is": "Chinese food", "a paneer dish", "from Dosa Point 12". */
function wordAfterIs(word: string, many: boolean, hi: boolean): string {
  const m = meaningOf(word);
  if (isKitchen(word)) return hi ? kitchenName(word) + ' se' : 'from ' + kitchenName(word);
  switch (m.is) {
    case 'allergen': return hi ? word + ' wali dish' : `with ${word} on the label`;
    case 'mark': return m.mark === 'nonveg' || m.mark === 'meat' ? (hi ? 'non-veg' : 'made with meat' + (m.mark === 'meat' ? '' : ' or fish')) : m.mark === 'jain' ? 'Jain' : m.mark === 'veg' ? 'vegetarian' : m.mark;
    case 'size': { const size = m.size + ' portion'; return hi ? size : many ? size + 's' : 'a ' + size; }
    case 'cuisine': {
      const [food] = m.cuisines as [string];
      if (food === 'Desserts') return 'sweet';
      if (food === 'Biryani') return hi ? 'biryani' : many ? 'biryanis' : 'a biryani';
      return m.cuisines.length > 1 ? 'Indian food' : /food/i.test(food) ? food.toLowerCase() : food === 'Healthy' ? (hi ? 'healthy kitchen se' : 'from a healthy food kitchen') : food + ' food';
    }
    default: return elsewhere(word) ?? (hi ? m.said + ' wali dish' : many ? m.said + ' dishes' : `${/^[aeiou]/.test(m.said) ? 'an' : 'a'} ${m.said} dish`);
  }
}
/** Only about the name of a dish, such as paneer. Whether it is vegetarian is no part of that. */
const isName = ({ with: all = [], with_any: any = [] }: SearchInput) => all.length + any.length > 0 && [...all, ...any].every(word => meaningOf(word).is === 'name' && !isKitchen(word));
/** What one point of a test asks, as the end of "is …": "vegetarian", "under ₹200", "here within 30 minutes". */
function testWords(test: SearchInput, many: boolean, hi: boolean): string {
  const { with: all = [], with_any: any = [], without = [], ranges = {}, cuisine, veg_only, jain_only, max_price_inr, under_inr, max_eta_minutes } = test;
  const [none, either] = [without, any].map(words => join(words.map(word => wordAfterIs(word, many, hi)), hi ? 'ya' : 'or')) as [string, string];
  if (without.length) return hi ? none + ' ke alawa' : 'not ' + none;
  if (any.length) return either;
  if (veg_only || jain_only) return veg_only ? 'vegetarian' : 'Jain';
  if (max_eta_minutes !== undefined) return away({ ...ranges.eta_minutes, at_most: max_eta_minutes }, hi ? 'minute' : 'minutes', hi);
  if (max_price_inr !== undefined || under_inr !== undefined || ranges.total_inr) return bound(present({ ...ranges.total_inr, ...(max_price_inr !== undefined && { at_most: max_price_inr }), ...(under_inr !== undefined && { under: under_inr }) }), rupees, hi);
  const [[field, r] = []] = Object.entries(ranges) as [Field, Range][];
  if (!field || !r) return wordAfterIs(cuisine ?? all[0]!, many, hi);
  const higher = bound(r, plain, hi, 'higher');
  const minutes = hi ? bound(r, n => plain(n) + ' minute', true) + ' mein' : bound(r, plain, false, 'more', false) + ' minutes';
  switch (field) {
    case 'eta_minutes': return away(r, hi ? 'minute' : 'minutes', hi);
    case 'prep_minutes': return hi ? minutes + ' tayyar' : 'cooked in ' + minutes;
    case 'spice_level': { const word = howSpicy(r); return word ? (hi ? heatInHindi[word] ?? word : word) : hi ? `spice level mein ${bound(r, plain, true)}` : 'at spice level ' + bound(r, plain, false); }
    case 'dish_rating': return hi ? 'rating mein ' + higher : 'rated ' + higher;
    case 'rating': return hi ? higher + ' rating wale kitchen se' : 'from a kitchen rated ' + higher;
    case 'distance_km': return away(r, 'km', hi);
    default: return hi ? `price band ${bound(r, plain, true)} wale kitchen se` : 'from a kitchen in price band ' + bound(r, plain, false);
  }
}
/** "Is a paneer dish", "isn't from Dosa Point 12". A test for what a dish must not be is turned round, so that no answer has two noes in it. */
function isOrNot(test: SearchInput, yes: boolean, many: boolean, hi: boolean): string {
  const { without = [] } = test;
  const turned = without.length > 0;
  const words = testWords(turned ? { with_any: without } : test, many, hi);
  const so = yes !== turned;
  return hi ? `${words} ${so ? '' : 'nahi '}${many ? 'hain' : 'hai'}` : `${many ? (so ? 'are' : "aren't") : so ? 'is' : "isn't"} ${words}`;
}

export async function look(api: Gateway, asked: Inquiry, text: string, at: Asking): Promise<Told> {
  const { cart, choices, hi, open, focus, user } = at;
  const q: Inquiry = { ...asked, inside: asksInside.test(tidy(text)) };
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
    // "What have I ordered so far?" is about the dishes they have picked, as long as no order is placed.
    if (!all.length && cart.lines.length) return aboutBill(api, { ...q, at: ['bill'] }, text, at);
    // What is in a dish stands on its label, whether it is still on the menu or in a box already.
    if (all.length && (q.test || q.about.some(topic => ['label', 'diet', 'cuisine', 'size'].includes(topic)))) {
      const live = all.filter(active);
      const meant = about(all, text.toLowerCase()) ?? (spots('R', all.length).length ? spots('R', all.length).map(i => all[i]!) : live.length ? live : all.slice(-1));
      const names = [...new Set(meant.flatMap(order => order.lines.map(line => kindOf(line.name))))];
      const rows: Row[] = [];
      for (const name of names) {
        const { catalog } = await api.call('search_restaurants', { query: name, limit: 1 }, { catalog: true, bound: binding(cart) });
        const same = (catalog?.labels ?? []).filter(label => kindOf(label.dish_name) === name);
        // Another kitchen has another price for it. Theirs stands on the order.
        const paid = meant.flatMap(order => order.lines).filter(line => kindOf(line.name) === name).map(line => line.price);
        if (same.length) rows.push({ ...summary(name, same), price: Math.min(...paid), most: Math.max(...paid) });
      }
      if (rows.length === names.length) {
        const [onOrder, onLabel] = [true, false].map(own => q.about.filter(topic => ['status', 'minutes', 'price', 'total', 'km', 'kitchen_rating'].includes(topic) === own)) as [About[], About[]];
        // "Is my order vegetarian, and here within 30 minutes?" The dishes of this name in other kitchens can't tell. The order has its own time and its own total.
        const missing = missingIn(q, rows, true);
        if (missing.length) onOrder.push(...new Set(missing.map((field): About => (field === 'total_inr' ? 'total' : 'status'))));
        const own = leaveOut(q, missing);
        // "Does my order have nuts, and when does it come?"
        return { says: [...(own.test || own.sort || onLabel.length ? [answer({ ...own, about: onLabel }, rows, at).says] : []), ...(onOrder.length ? [aboutOrders(meant, { ...own, about: onOrder }, [], text, hi)] : [])].join(' ') };
      }
    }
    return { says: aboutOrders(all, q, spots('R', 99), text, hi) };
  }
  const named = labels.filter(label => !/^[SBR]\d+$/i.test(label) && !['table', 'bill', 'cart', 'basket', 'kitchens', 'kitchen', 'restaurants', 'these', 'menu'].includes(label.toLowerCase()));
  const dishesOnly = labels.some(label => /^[SB]\d+$/i.test(label)) && !q.about.some(topic => ['hours', 'km', 'kitchen_rating', 'price_band'].includes(topic)) && !q.open_at;
  // "Is Masala Point 100 open?" names it, whether the model has passed the name on or not. "Is the first one open?" is about the
  // kitchen that makes it.
  const hours = !dishesOnly && (q.about.includes('hours') || !!q.open_at);
  const theirs = hours || (!dishName(text) && !placesIn(tidy(text), 6).length && q.about.some(topic => ['km', 'kitchen_rating', 'price_band'].includes(topic))) ? kitchensIn(text) : [];
  const places = dishesOnly ? [] : [...named, ...theirs];
  const made = hours && !places.length ? pointedAt(text, { choices: choices as Labelled[], lines: cart.lines as Labelled[], open, focus }) : null;
  const makers = made && ['place', 'name', 'it', 'only'].includes(made.by) ? choices.filter(choice => made.dishes.some(dish => dish.dish_id === choice.dish_id)).map(choice => choice.restaurant_name)
    .concat(cart.restaurant_name && made.dishes.some(dish => cart.lines.some(line => line.dish_id === dish.dish_id)) ? cart.restaurant_name : []) : [];
  const place = places.length || makers.length ? (await kitchensOf(api, cart)).kitchens.filter(k => makers.includes(k.restaurant_name) || places.some(name => sameName(k.restaurant_name, name))) : [];
  const [their, ...theirOthers] = place;
  // "Does Masala Kitchen 17 have paneer?" and "is it pure veg?" are about its menu.
  if (their && !theirOthers.length && q.test && !q.sort) {
    const { rating: _rating, distance_km: _km, price_band: _band, ...food } = settled(q.test).ranges ?? {};
    const own = present({ ...settled(q.test), ranges: Object.keys(food).length ? food : undefined }) as SearchInput;
    if (Object.keys(own).length) return { says: aboutMenu(their, own, [...(await rowsOf(api, cart, [their.restaurant_id], [])).values()], hi, text) };
  }
  if (place.length) return aboutKitchens(await kitchensOf(api, cart), q, place, at, text);
  // A name that nobody has. The hours of all the others are no answer.
  const [unknown] = places.filter(isKitchen);
  if (unknown && !q.test) return says(`There's no kitchen called ${kitchenName(unknown)} in ${user.city}. Please check the name.`, `${user.city} mein ${kitchenName(unknown)} naam ka koi kitchen nahi hai. Naam check kar lein.`);
  // "Which kitchens have paneer?" is answered with the dishes and their kitchens.
  const { with: every, with_any: some, without: none, veg_only, jain_only } = q.test ? settled(q.test) : {};
  if (has('kitchens', 'restaurants', 'kitchen') && !dishesOnly && (every ?? some ?? none ?? veg_only ?? jain_only)) return { says: '', search: { ...q.test, ...(q.open_at && { open_at: q.open_at }), ...(q.sort && { sort_by: q.sort.by, sort_order: q.sort.down ? 'desc' : 'asc' }) } };
  if ((has('kitchens', 'restaurants', 'kitchen') && !dishesOnly) || (hours && !dishName(text))) return aboutKitchens(await kitchensOf(api, cart), q, null, at, text);
  if (has('bill', 'cart', 'basket') && !spots('B', cart.lines.length).length) return aboutBill(api, q, text, at);

  // "How much is the butter chicken from Dosa Point 12?" is about that kitchen's menu, whatever is on the table.
  const [from, ...more] = kitchensIn(text);
  const theirDish = from && !more.length && !spots('S', choices.length).length && q.about.some(topic => topic !== 'kitchen') && !placesIn(tidy(text), 6).length ? dishName(text) : '';
  if (from && theirDish) {
    const kitchen = (await kitchensOf(api, cart)).kitchens.find(k => sameName(k.restaurant_name, from));
    if (!kitchen) return says(`There's no kitchen called ${kitchenName(from)} in ${user.city}. Please check the name.`, `${user.city} mein ${kitchenName(from)} naam ka koi kitchen nahi hai. Naam check kar lein.`);
    const rows = [...(await rowsOf(api, cart, [kitchen.restaurant_id], [])).values()].filter(row => { const name = plainWords(row.name).split(' '); return plainWords(theirDish).split(' ').every(word => name.includes(word)); });
    if (!rows.length) return says(`${kitchen.restaurant_name} doesn't have ${theirDish}.`, `${kitchen.restaurant_name} mein ${theirDish} nahi hai.`);
    const others = (words?: string[]) => words?.filter(word => !isKitchen(word));
    const test = present({ ...q.test, with: others(q.test?.with), with_any: others(q.test?.with_any) }) as SearchInput;
    // One kitchen can make the same dish six times over. Prices and minutes are easier to compare on the table, and what is in it is the same for all of them.
    if (rows.length > 1 && q.about.every(topic => ['price', 'total', 'minutes', 'kitchen'].includes(topic))) return { says: '', search: { ...test, with: [theirDish, kitchen.restaurant_name, ...test.with ?? []] } };
    const kinds = q.about.every(topic => ['label', 'diet', 'cuisine', 'kitchen'].includes(topic)) ? [...Map.groupBy(rows, row => kindOf(row.name))].map(([name, all]) => ({ ...all[0]!, name })) : rows;
    return { says: answer({ ...q, about: q.about.filter(topic => topic !== 'kitchen'), test: Object.keys(test).length ? test : null }, kinds, at).says, ...times(q, kinds) };
  }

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
  // And "crispy or fried" is no dish either, although a fried rice is one.
  const tested = [q.test?.with, q.test?.with_any, q.test?.without].flatMap(list => list ?? []).filter(word => has('table', 'these') || unsaid(word)).flatMap(word => plainWords(word).split(' '));
  const words = (named.map(dishName).find(Boolean) || dishName(text)).split(' ').filter(word => word && !tested.includes(plainWords(word))).join(' ');
  // "Is the chole cheaper than the dal?" names two dishes by a part of their names, and a model has found them on the table.
  const picked = spots('S', choices.length).map(i => plainWords(choices[i]!.dish_name).split(' '));
  const theirs2 = picked.length > 0 && words.split(' ').some(word => picked.some(name => name.includes(plainWords(word)) || name.includes(plainWords(word).replace(/s$/, ''))));
  const elsewhere = !!words && !pointed.dishes.length && !theirs2;
  const hinted: Labelled[] = elsewhere ? [] : [...spots('S', choices.length).map(i => choices[i] as Labelled), ...lines, ...(has('table', 'these') || (!labels.length && (q.sort || q.test) && !pointed.dishes.length && !it.test(tidy(text))) ? choices as Labelled[] : [])];
  // "The roll on my order" is that one, and not the other roll on the table.
  const theirOrder = /\b(?:in|on) (?:my|the|our) (?:order|cart|basket|bill)\b|\b(?:order|cart|basket|bill) (?:mein|me|main|par|wal[aei])\b|\b(?:i|we)(?:'ve| have)? ordered\b/.test(tidy(text)) ? (pointed.dishes as Labelled[]).filter(dish => cart.lines.some(line => line.dish_id === dish.dish_id)) : [];
  const own = theirOrder.length ? theirOrder : pointed.dishes as Labelled[];
  const agree = own.every(dish => hinted.some(other => other.dish_id === dish.dish_id));
  // "The rasmalai is there twice. Which kitchen is the near one from?" A model has found out which of the two they mean.
  const closer = !agree && hinted.length > 0 && hinted.length < own.length && hinted.every(dish => own.some(other => other.dish_id === dish.dish_id)) && !labelsOf(q).labels.length && !q.about.includes('label');
  const dishes = own.length && pointed.by !== 'all' && !agree && !closer ? own : hinted.length ? hinted : own;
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
    const { says: told, best = found.length === 1 ? found[0] : undefined } = answer(q, found, at, all);
    const gap = apart(q, found, text, hi);
    return { says: told + gap.says, ...(gap.worked.length && { worked: gap.worked }), ...times(q, found), ...(best && { focus: best.id }) };
  }
  if (words) {
    // A question about many dishes is answered with dishes.
    if (q.sort || q.open_at || (q.test && !labelsOf(q).labels.length)) return { says: '', search: { ...q.test, with: [words, ...(q.test?.with ?? [])], ...(q.open_at && { open_at: q.open_at }), ...(q.sort && { sort_by: q.sort.by, sort_order: q.sort.down ? 'desc' : 'asc' }) } };
    // Nobody has to sell it at this moment, and it may well be something they can't have. The label still says what is in it.
    const { catalog } = await api.call('search_restaurants', { query: words, limit: 1 }, { catalog: true, bound: binding(cart) });
    const kinds = Map.groupBy(catalog?.labels ?? [], label => kindOf(label.dish_name));
    const rows = [...kinds].map(([name, all]) => summary(name, all));
    if (rows.length) return { says: answer(q, rows, at).says, ...times(q, rows) };
    return { ...says(`No kitchen in ${user.city} has ${words}, so I can't read its label.`, `${user.city} mein kisi kitchen mein ${words} nahi hai, isliye label nahi dekh sakta.`), missed: true };
  }
  // With nothing in front of them, "which dishes have dairy?" is about the whole menu.
  if (!choices.length && !cart.lines.length && (q.test || q.sort) && manyDishes.test(tidy(text)) && !it.test(tidy(text))) return { says: '', search: { ...q.test, ...(q.open_at && { open_at: q.open_at }), ...(q.sort && { sort_by: q.sort.by, sort_order: q.sort.down ? 'desc' : 'asc' }) } };
  if (ofKitchen(q) && !choices.length && !cart.lines.length) return { waits: true, says: pick('Which kitchen do you mean? You can say its name.', 'Kaunsa kitchen? Uska naam batayein.') };
  return { waits: true, says: choices.length || cart.lines.length ? pick('Which dish do you mean?', 'Kaunsi dish?') : pick('Which dish do you mean? Tell me its name.', 'Kaunsi dish? Naam batao.') };
}

/** How far two dishes are apart, when that is what they want to know. */
function apart(q: Inquiry, [a, b, more]: Row[], text: string, hi: boolean): { says: string; worked: number[] } {
  if (!a || !b || more || q.count || !/\b(?:diff\w*|fark|farak|antar|gap|sav(?:e|es|ing|ings)|bach\w*|how much (?:more|less|cheaper|costlier|longer|faster|extra))\b/.test(tidy(text))) return { says: '', worked: [] };
  const cost = (q.about.includes('price') || q.about.includes('total')) && a.price === a.most && b.price === b.most ? Math.abs(a.price - b.price) : undefined;
  const time = q.about.includes('minutes') && a.eta_minutes !== undefined && b.eta_minutes !== undefined ? Math.abs(a.eta_minutes - b.eta_minutes) : undefined;
  const gaps = [...(cost !== undefined ? [rupees(cost)] : []), ...(time !== undefined ? [`${time} ${hi ? 'minute' : 'minutes'}`] : [])];
  return { says: gaps.length ? (hi ? ` Farak ${gaps.join(' aur ')} ka hai.` : ` The difference is ${gaps.join(' and ')}.`) : '', worked: [cost, time].filter(n => n !== undefined) };
}
/** "Which dishes", "any food", "kaunsi dish": not one that somebody points at. */
const manyDishes = /\b(?:which|what|any|all|some|kaun ?s[aei]|koi|kis) (?:\w+ )?(?:dish(?:es)?|food|items?|options?|meals?|things?|khana|cheez\w*)\b|\b(?:something|anything|everything|kuch)\b/;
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

/** The allergens that a question names, and whether they hope that the dish is free of them. Among many, a vegan one is vegetarian without dairy and egg. */
function labelsOf(q: Inquiry, alone = false): { labels: string[]; without: boolean; rest: SearchInput | null; vegan: boolean } {
  const { exclude_allergens = [], with: all = [], with_any: any = [], without: none = [], ...rest } = q.test ?? {};
  const named = (word: string) => { const m = meaningOf(word); return m.is === 'allergen' ? m.labels : null; };
  const isVegan = (word: string) => { const m = meaningOf(word); return m.is === 'mark' && m.mark === 'vegan'; };
  const vegan = all.some(isVegan);
  // "Vegetarian or with egg" takes either, so that stays in one piece.
  const mixed = any.some(named) && !any.every(named);
  const words = [...all, ...(mixed ? [] : any)];
  const own = [...exclude_allergens, ...none.flatMap(word => named(word) ?? [])];
  if (own.length || words.some(named)) alone = false;
  const free = [...own, ...(vegan && !alone ? ['dairy', 'egg'] : [])];
  const labels = [...new Set([...words.flatMap(word => named(word) ?? []), ...free])];
  const left = present({ ...rest, with: all.filter(word => !named(word) && !(alone && isVegan(word))).map(word => (isVegan(word) ? 'veg' : word)), with_any: mixed ? any : any.filter(word => !named(word)), without: none.filter(word => !named(word)) });
  return { labels, without: free.length > 0 && !words.some(named), rest: Object.keys(left).length ? left : null, vegan: vegan && alone };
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

const flesh = /^(?:fish|chicken|mutton|prawns?|shrimps?|crabs?|lobsters?|seafood|lamb|keema|beef|pork|machli)$/i;
/** A test in its single points: that it's vegetarian, that it's under ₹200. `topic` is the fact that tells. */
function pointsOf(test: SearchInput | null): { test: SearchInput; topic: About }[] {
  if (!test) return [];
  const { with: all = [], with_any: any = [], without: none = [], ranges = {}, cuisine, veg_only, jain_only, max_price_inr, under_inr, max_eta_minutes } = settled(test);
  const { total_inr, eta_minutes, ...others } = ranges;
  const topicOf = (word: string): About => { const { is } = meaningOf(word); return is === 'cuisine' || is === 'size' ? is : isKitchen(word) ? 'kitchen' : 'diet'; };
  return [
    ...(veg_only ? [{ test: { veg_only }, topic: 'diet' as const }] : []), ...(jain_only ? [{ test: { jain_only }, topic: 'diet' as const }] : []), ...(cuisine ? [{ test: { cuisine }, topic: 'cuisine' as const }] : []),
    ...all.map(word => ({ test: { with: [word] }, topic: topicOf(word) })), ...(any.length ? [{ test: { with_any: any }, topic: topicOf(any[0]!) }] : []), ...none.map(word => ({ test: { without: [word] }, topic: topicOf(word) })),
    ...(total_inr || max_price_inr !== undefined || under_inr !== undefined ? [{ test: present({ max_price_inr, under_inr, ...(total_inr && { ranges: { total_inr } }) }), topic: 'price' as const }] : []),
    ...(eta_minutes || max_eta_minutes !== undefined ? [{ test: present({ max_eta_minutes, ...(eta_minutes && { ranges: { eta_minutes } }) }), topic: 'minutes' as const }] : []),
    ...(Object.entries(others) as [Field, NonNullable<typeof total_inr>][]).map(([field, range]) => ({ test: { ranges: { [field]: range } }, topic: nameOf(field) })),
  ];
}
/** Whether a dish passes a test. A label or a time that is missing passes none. */
function passes(row: Row, test: SearchInput | null, count = 1): boolean {
  if (!test) return true;
  const { veg_only, jain_only, max_price_inr = Infinity, under_inr = Infinity, max_eta_minutes = Infinity, exclude_allergens = [], ...rest } = settled(test);
  const total_inr = row.price * count;
  return wanted(rest)({ ...row, restaurant_name: row.restaurant_name ?? '', total_inr }) && (!veg_only || row.veg_type === 'veg') && (!jain_only || row.jain_friendly) && (!noMeat(rest) || row.veg_type !== 'nonveg') &&
    total_inr <= max_price_inr && total_inr < under_inr && (row.eta_minutes ?? Infinity) <= max_eta_minutes && !row.allergens.some(label => exclude_allergens.includes(label) || (exclude_allergens.length && label === UNLISTED));
}

/**
 * The numbers that a question goes by, and that nobody has for all of these dishes. One that is only known by its name comes from many kitchens,
 * and each of them has another time, another distance and maybe another price.
 */
function missingIn({ test, sort, count = 1 }: Inquiry, dishes: Row[], ordered = false): Field[] {
  const { max_price_inr, under_inr, max_eta_minutes, ranges = {} } = settled(test ?? {});
  const costs = present({ max_price_inr, under_inr, ...(ranges.total_inr && { ranges: { total_inr: ranges.total_inr } }) }) as SearchInput;
  const asked = [...Object.keys(ranges) as Field[], ...(max_eta_minutes === undefined ? [] : ['eta_minutes' as const]), ...(sort ? [sort.by] : [])].filter(field => !['total_inr', 'spice_level'].includes(field));
  // "₹228 to ₹343" is neither under ₹250 nor over it. And what an order cost is its total, and not the price of a dish.
  const either = ordered ? Object.keys(costs).length > 0 : dishes.some(d => passes(d, costs, count) !== passes({ ...d, price: d.most }, costs, count));
  return [...new Set(asked)].filter(field => dishes.some(d => d[field] === undefined)).concat(either ? 'total_inr' : []);
}
/** The same question without these numbers. */
function leaveOut(q: Inquiry, fields: Field[]): Inquiry {
  if (!fields.length) return q;
  const { max_price_inr, under_inr, max_eta_minutes, ranges = {}, ...rest } = q.test ?? {};
  const left = Object.fromEntries(Object.entries(ranges).filter(([field]) => !fields.includes(field as Field)));
  const test = present({ ...rest, ...(!fields.includes('total_inr') && { max_price_inr, under_inr }), ...(!fields.includes('eta_minutes') && { max_eta_minutes }), ranges: Object.keys(left).length ? left : undefined }) as SearchInput;
  return { ...q, test: Object.keys(test).length ? test : null, sort: q.sort && fields.includes(q.sort.by) ? null : q.sort };
}

/** The words of a question that no menu can answer about these dishes. A no would be a guess, and somebody could rely on it. */
function silentIn({ test, inside }: Inquiry, dishes: Row[]): string[] {
  return [...test?.with ?? [], ...test?.with_any ?? [], ...test?.without ?? []].filter(word => {
    const m = meaningOf(word);
    if (m.is === 'unsaid' || (plainWords(word) === 'healthy' && !dishes.some(d => d.cuisine === 'Healthy'))) return true;
    // A name leaves no doubt about what a dish is.
    if (m.is !== 'name' || isKitchen(word) || elsewhere(word) || dishes.some(d => goesFor({ ...d, restaurant_name: '' }, m))) return false;
    if (unsaid(word)) return true;
    return m.names.some(name => [...onTheMenu].some(dish => goesBy(dish, name))) ? !!inside && dishes.length === 1 : isDish(word) ? !!inside : true;
  });
}

/**
 * The answer about one dish or several. It says what is true of each, so that nobody has to read a yes the wrong way round, and it
 * answers everything that was asked. `best` is the one dish that it ends up with.
 */
function answer(q: Inquiry, dishes: Row[], at: Asking, among = dishes): { says: string; best?: Row } {
  const { hi } = at;
  // "Is it healthy?" A kitchen for healthy food says so itself. About any other dish nobody knows, and its cuisine is no answer.
  if (q.test?.cuisine === 'Healthy' && !dishes.some(d => d.cuisine === 'Healthy')) {
    const { cuisine: _, ...others } = q.test;
    return answer({ ...q, test: { ...others, with: [...others.with ?? [], 'healthy'] } }, dishes, at, among);
  }
  const pick = (en: string, hindi: string) => (hi ? hindi : en);
  // Without the number there is no yes, no no and no "the quickest". The rest of the question still has an answer.
  const missing = missingIn(q, dishes);
  if (missing.length) {
    const own = leaveOut(q, missing);
    if (dishes.length === 1) return answer({ ...own, about: [...new Set([...q.about, ...missing.map(nameOf)])] }, dishes, at, among);
    const told = own.test || own.sort || own.about.length ? answer(own, dishes, at, among) : { says: '' };
    return { ...told, says: `${told.says} ${pick('More than one kitchen makes these, so the rest depends on the kitchen.', 'Yeh kai kitchens mein milte hain, isliye baaki kitchen par depend karta hai.')}`.trim() };
  }
  const silent = silentIn(q, dishes);
  if (silent.length) {
    const left = (words?: string[]) => words?.filter(word => !silent.includes(word));
    const test = present({ ...q.test, with: left(q.test?.with), with_any: left(q.test?.with_any), without: left(q.test?.without) }) as SearchInput;
    const more = Object.keys(test).length > 0;
    // Why nobody knows: a label is no recipe.
    const recipe = silent.some(word => meaningOf(word).is === 'name' && (q.inside || unsaid(word)));
    const [name, ...others] = [...new Set(dishes.map(d => kindOf(d.name)))];
    const says = nobodySays(silent, others.length ? 'these' : { dish: name! }, hi, q.inside) + (recipe ? pick(" Labels here don't list every ingredient.", ' Label par har ingredient nahi likha hota.') : '');
    if (!more && !q.sort && q.about.every(topic => topic === 'label' || topic === 'diet')) return { says, ...(dishes.length === 1 && { best: dishes[0] }) };
    const known = answer({ ...q, test: more ? test : null, about: more ? q.about : q.about.filter(topic => topic !== 'label') }, dishes, at, among);
    return { ...known, says: says + ' ' + known.says };
  }
  // No meat and no egg is vegetarian, and that's one word. It isn't when a label says something else.
  if (q.test && noMeat(q.test) && q.test.exclude_allergens?.includes('egg') && !dishes.some(row => row.veg_type === 'veg' && row.allergens.some(label => label === 'egg' || label === UNLISTED))) {
    const { without: all = [], exclude_allergens: none = [], ...others } = q.test;
    const left = none.filter(label => label !== 'egg');
    const test = present({ ...others, veg_only: true, without: all.filter(word => plainWords(word) !== 'meat' && !flesh.test(word)), exclude_allergens: left }) as SearchInput;
    return answer({ ...q, test, about: left.length ? q.about : q.about.filter(topic => topic !== 'label') }, dishes, at, among);
  }
  const { labels, without, rest, vegan } = labelsOf(q, dishes.length === 1);
  const name = (d: Row) => (d.many ? kindOf(d.name) : dishes.filter(other => kindOf(other.name) === kindOf(d.name)).length > 1 ? d.name : kindOf(d.name));
  const count = q.count ?? 1;
  const [d] = dishes as [Row];
  // Without meat, it isn't a fish dish either.
  const all = pointsOf(rest);
  const points = all.some(({ test }) => noMeat(test)) ? all.filter(({ test }) => !test.without?.every(word => flesh.test(word))) : all;
  const asksLabel = labels.length > 0 || q.about.includes('label');
  // What the test tells already doesn't have to be said again.
  const topics = q.about.filter(topic => !(topic === 'label' && asksLabel) && !(topic === 'diet' && vegan) && !points.some(point => point.topic === topic) && !(topic === 'total' && q.about.includes('price')));

  if (dishes.length === 1) {
    if (q.sort && among.length > 1 && !rest && !asksLabel && !vegan) {
      const order = ranked(among, q.sort);
      const as = (row: Row) => inOrder(q.sort!)({ ...row, total_inr: row.price }, { ...order[0]!, total_inr: order[0]!.price }) === 0;
      const is = as(d);
      // Three dishes for ₹228 are all the cheapest. "Yes, it's the cheapest" would hide the other two.
      if (is && order.filter(as).length > 1) return { says: pick('Yes. ', 'Haan. ') + first(order[0]!, order, q.sort, name, hi) };
      if (is) return { says: pick(`Yes, ${name(d)} is ${q.sort.by === 'rating' || q.sort.by === 'price_band' ? 'from ' : ''}the ${superlative(q.sort.by, q.sort.down)} of these, ${valueOf(q.sort.by, { ...d, total_inr: d.price }, hi)}.`, `Haan, ${name(d)} inme ${firstInHindi[q.sort.by][q.sort.down ? 1 : 0]} hai, ${valueOf(q.sort.by, { ...d, total_inr: d.price }, hi)}.`) };
      return { says: pick('No. ', 'Nahi. ') + first(order[0]!, order, q.sort, name, hi) };
    }
    const care = careful(hi);
    const told = asksLabel ? aboutLabels(q, dishes, labels, without, at) : '';
    // How to be careful comes last, after everything else about the dish.
    const parts = told ? [told.endsWith(care) ? told.slice(0, -care.length) : told] : [];
    const start = (yes: boolean) => (points.length + (vegan ? 1 : 0) > 1 || q.which ? '' : pick(yes ? 'Yes, ' : 'No, ', yes ? 'Haan, ' : 'Nahi, '));
    // The menu marks what is vegetarian. That nothing in it comes from an animal can only be read from the label.
    if (vegan) {
      const [who, whose] = parts.length ? [pick('It', 'Yeh'), 'Iske'] : [name(d), name(d) + ' ke'];
      const dairy = spoken(known(d.allergens).filter(label => label === 'dairy' || label === 'egg'));
      parts.push(d.veg_type !== 'veg' ? start(false) + `${who} ${marks[hi ? 'hi' : 'en'][d.veg_type]}.` : dairy.length ? start(false) + pick(`${who} has ${join(dairy)} on its label.`, `${whose} label par ${join(dairy, 'aur')} hai.`)
        : d.allergens.includes(UNLISTED) ? pick(`The label of ${name(d)} doesn't say which allergens it has, so I can't tell.`, `${name(d)} ke label par allergens nahi likhe, isliye pata nahi.`)
        : pick(`${who} is vegetarian, with no dairy or egg on its label.`, `${who} vegetarian hai, aur label par dairy ya egg nahi hai.`));
    }
    for (const { test, topic } of points) {
      const yes = passes(d, test, count);
      const who = parts.length ? pick('It', 'Yeh') : name(d);
      if (points.length > 1 || parts.length) {
        const fact = sentence(topic, { ...d, name: name(d) }, q, hi, parts.length > 0);
        // "It costs ₹186, so it's under ₹200."
        if (topic in numbers) parts.push(topic === 'spice' ? fact : fact.replace(/\.$/, pick(', so it ', ', yaani ') + isOrNot(test, yes, false, hi) + '.'));
        else parts.push(test.veg_only && !yes ? fact : `${who} ${isOrNot(test, yes, false, hi)}.`);
        continue;
      }
      // "It isn't spicy. It is mild" says the same thing twice, and so does "it isn't under ₹150. It costs ₹151".
      if (topic in numbers && d[numbers[topic as NumberName] as 'eta_minutes'] !== undefined) parts.push(start(yes) + sentence(topic, { ...d, name: name(d) }, q, hi));
      else parts.push((start(yes) + `${who} ${isOrNot(test, yes, false, hi)}. ` + (yes || isName(test) ? '' : sentence(topic, d, q, hi, true))).trim());
    }
    const about: About[] = topics.length || parts.length ? topics : ['everything'];
    for (const topic of about) parts.push(sentence(topic, d, q, hi, parts.length > 0));
    return { says: parts.join(' ') + (told.endsWith(care) ? care : '') };
  }

  const facts = (row: Row, some: About[]) => some.map(topic => facet(topic, row, q, hi)).join(', ');
  /** One line for each. Two with the same name and other facts are told apart by their kitchens. */
  const each = (some: About[], rows = dishes) => {
    // "Which kitchens are they from?" The name of a kitchen says it all.
    if (some.length === 1 && some[0] === 'kitchen' && rows.every(row => row.restaurant_name)) return [...new Set(rows.map(row => pick(`${name(row)} is from ${row.restaurant_name}.`, `${name(row)} ${row.restaurant_name} se hai.`)))].join(' ');
    const told = [...new Set(rows.map(row => `${name(row)}|${facts(row, some)}`))].map(line => line.split('|') as [string, string]);
    const twice = (who: string) => told.filter(([other]) => other === who).length > 1;
    return [...new Set(rows.map(row => `${name(row)}${twice(name(row)) && row.restaurant_name ? pick(' from ', ', ') + row.restaurant_name : ''}: ${facts(row, some)}.`))].join(' ');
  };
  if (points.length + (labels.length ? 1 : 0) > 1 || rest || (labels.length && q.sort)) {
    // Every number has to be there. A dish that comes from many kitchens has no single price.
    const yes = dishes.filter(row => passes(row, rest, count) && (!labels.length || (without ? !row.allergens.some(label => label === UNLISTED || labels.includes(label)) : row.allergens.some(label => labels.includes(label)))));
    const what = join(spoken(labels), hi ? 'ya' : 'or');
    const label = labels.length ? pick(` with ${without ? 'no ' : ''}${what} on the label`, `${rest ? ' aur' : ''} ${without ? 'bina ' : ''}${what} wali`) : '';
    const words = (many = false) => join(points.map(({ test }) => testWords(test, many, hi)), hi ? 'aur' : 'and') + label;
    // "No rice and no dairy": nobody wants to read "none of these is not a rice dish with no dairy on the label".
    const noes = !hi && points.length + (labels.length ? 1 : 0) > 1 && points.every(({ test }) => test.without?.length) && (!labels.length || without);
    const either = noes ? [...points.map(({ test }) => 'is ' + testWords({ with_any: test.without }, false, hi)), ...(labels.length ? [`has ${what} on the label`] : [])].join(' or ') : '';
    // "All of these are paneer dishes" is easier to read than "none of these is not a paneer dish".
    const alone = points.length === 1 && !labels.length ? points[0]!.test : null;
    const not = alone?.without?.length ? { with_any: alone.without } : null;
    const field = rest && !labels.length ? fieldOf(rest) : null;
    const listed = (rows: Row[]) => join(counted(rows.map(row => { const more = [...(field ? [valueOf(field, { ...row, total_inr: row.price * count }, hi)] : []), ...(topics.length ? [facts(row, topics)] : [])]; return name(row) + (more.length ? ` (${more.join(', ')})` : ''); })), hi ? 'aur' : 'and');
    const unclear = labels.length ? dishes.filter(row => row.allergens.includes(UNLISTED)) : [];
    const doubt = unclear.length ? pick(` The label of ${join(unclear.map(name))} doesn't say.`, ` ${join(unclear.map(name), 'aur')} ke label par nahi likha.`) : '';
    if (!yes.length) {
      const [near] = field ? ranked(dishes, nearestTo(rest!, field)) : [];
      return { says: (noes ? `Each of these ${either}.` : not ? pick(`All of these are ${testWords(not, true, hi)}.`, `Yeh sab ${testWords(not, true, hi)} hain.`) : rest ? pick(`None of these is ${words()}.`, `Inme se koi ${words()} nahi hai.`) : pick(`All of these have ${what} on their labels.`, `Sabke label par ${what} hai.`)) + doubt +
        (near ? pick(` The closest is ${name(near)}, ${valueOf(field!, { ...near, total_inr: near.price }, hi)}.`, ` Sabse kareeb ${name(near)} hai, ${valueOf(field!, { ...near, total_inr: near.price }, hi)}.`) : '') };
    }
    const [best] = q.sort ? ranked(yes, q.sort) : [];
    if (best) return { says: first(best, yes, q.sort!, name, hi, label) + doubt, best };
    if (yes.length === dishes.length) return { says: (noes ? `None of these ${either}.` : not ? pick(`None of these is ${testWords(not, false, hi)}.`, `Inme se koi ${testWords(not, false, hi)} nahi hai.`)
      : yes.length === 2 && name(yes[0]!) !== name(yes[1]!) ? pick(`Yes, ${join(yes.map(name))} are both ${words(true)}.`, `Haan, ${join(yes.map(name), 'aur')} dono ${words(true)} hain.`)
      : pick(`Yes, ${yes.length === 2 ? 'both' : 'all'} of these are ${words(true)}.`, `Haan, yeh ${yes.length === 2 ? 'dono' : 'sab'} ${words(true)} hain.`)) + (topics.length ? ' ' + each(topics) : '') };
    const many = yes.length > 1;
    const others = dishes.length - yes.length > 1;
    const are = noes ? join([...points.map(({ test }) => isOrNot(test, true, many, hi)), ...(labels.length ? [`${many ? 'have' : 'has'} no ${what} on the label`] : [])]) : alone ? isOrNot(alone, true, many, hi) : pick(`${many ? 'are' : 'is'} ${words(many)}`, `${words(many)} ${many ? 'hain' : 'hai'}`);
    return { says: `${listed(yes)} ${are}. ` + pick(noes ? `The other${others ? "s don't" : " one doesn't"} fit.` : others ? `The others ${not ? 'are' : "aren't"}.` : `The other one ${not ? 'is' : "isn't"}.`, `Baaki ${not ? '' : 'nahi '}${not ? (others ? 'hain' : 'hai') : ''}`.trim() + '.') + doubt, ...(!many && { best: yes[0] }) };
  }
  if (labels.length) return { says: aboutLabels(q, dishes, labels, without, at) + (topics.length ? ' ' + each(topics) : '') };
  if (asksLabel) return { says: topics.length ? each(q.about) : aboutLabels(q, dishes, labels, without, at) };
  if (q.sort) {
    const order = ranked(among, q.sort);
    const [best] = order as [Row];
    const more = topics.filter(topic => numbers[topic as NumberName] !== q.sort!.by && topic !== 'everything');
    // Two are equally quick, so "it costs ₹272" would leave them guessing, and so would "add it".
    const value = (row: Row) => valueOf(q.sort!.by, { ...row, total_inr: row.price }, hi);
    const same = order.filter(row => value(row) === value(best));
    if (same.length > 1) return { says: [first(best, order, q.sort, name, hi), ...(more.length ? [each(more, same)] : [])].join(' ') };
    return { says: [first(best, order, q.sort, name, hi), ...more.map(topic => sentence(topic, best, q, hi, true))].join(' '), best };
  }
  const about: About[] = q.about.length ? q.about : ['price', 'minutes', 'spice', 'rating'];
  if (about.length === 1 && about[0] === 'spice') {
    // Several kitchens make a Butter Chicken, and one name is enough for all of them.
    const levels = new Map<string, number[]>();
    for (const row of dishes) levels.set(name(row), [...levels.get(name(row)) ?? [], ...(row.spice_level === undefined ? [] : [row.spice_level])]);
    const said = ([dish, all]: [string, number[]]) => { const [low, high] = [Math.min(...all), Math.max(...all)]; return `${dish} ${!all.length ? '?' : low === high ? low : pick(`${low} to ${high}`, `${low} se ${high}`)} of 5`; };
    return { says: pick('Spice levels: ', 'Spice level: ') + [...levels].map(said).join(', ') + '.' };
  }
  return { says: each(about) };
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
/** Two dishes with the same name are "2 Rasmalai". */
const counted = (names: string[]) => [...Map.groupBy(names, name => name)].map(([name, all]) => (all.length > 1 ? all.length + ' ' : '') + name);
function first(best: Row, rows: Row[], sort: Sort, name: (d: Row) => string, hi: boolean, of = '') {
  const value = (row: Row) => valueOf(sort.by, { ...row, total_inr: row.price }, hi);
  const same = rows.filter(row => value(row) === value(best));
  const word = superlative(sort.by, sort.down) + (hi ? '' : of);
  const inHindi = (of ? of.trim() + ' mein ' : '') + firstInHindi[sort.by][sort.down ? 1 : 0];
  // A dish is no kitchen. It is from one.
  const ofKitchen = sort.by === 'rating' ? 'rated ' + value(best) : sort.by === 'price_band' ? 'in ' + value(best) : '';
  if (same.length > 1) {
    const all = join([...new Set(same.map(name))], hi ? 'aur' : 'and');
    if (same.length === rows.length) return hi ? `Sab barabar hain, ${value(best)}.` : `They are all the same, ${value(best)}.`;
    if (hi) return `${all} barabar hain: ${inHindi}, ${value(best)}.`;
    return ofKitchen ? `${all} are from the ${word}${new Set(same.map(row => row.restaurant_name)).size > 1 ? 's' : ''}, ${ofKitchen}.` : `${all} are equally the ${word}, ${value(best)} each.`;
  }
  if (ofKitchen && !hi) return `${of ? `Of those${of}, ` : ''}${name(best)} is from the ${superlative(sort.by, sort.down)}, ${best.restaurant_name}, ${ofKitchen}.`;
  const from = best.restaurant_name ? (hi ? `, ${best.restaurant_name} se` : ` from ${best.restaurant_name}`) : '';
  // "By how much?" Of two dishes they hear both.
  const other = rows.length === 2 && rows.find(row => row !== best);
  return (hi ? `${inHindi.replace(/^./, c => c.toUpperCase())} ${name(best)} hai${from}, ${value(best)}.` : `The ${word} is ${name(best)}${from}, ${value(best)}.`) + (other ? ` ${name(other)}: ${value(other)}.` : '');
}

/** The menu only has a number for how expensive a kitchen is. */
const bandOf = (n: number, hi: boolean) => (hi ? `price band ${n} (1 sabse sasta)` : `price band ${n} (1 is the cheapest)`);
/** One fact about one dish, as a sentence. `again` is for a second sentence, which doesn't repeat the name. */
function sentence(topic: About, d: Row, q: Inquiry, hi: boolean, again = false): string {
  const pick = (en: string, hindi: string) => (hi ? hindi : en);
  const name = again ? pick('It', 'Yeh') : d.name;
  const count = q.count ?? 1;
  const kitchen = d.restaurant_name;
  const band = ifKnown(d.price_band, n => bandOf(n, hi));
  const many = pick(`More than one kitchen makes ${d.name}, so that depends on the kitchen.`, `${d.name} kai kitchens mein milta hai, isliye yeh kitchen par depend karta hai.`);
  switch (topic) {
    case 'price': case 'total': {
      const range = d.price === d.most ? rupees(d.price * count) : pick(`${rupees(d.price * count)} to ${rupees(d.most * count)}`, `${rupees(d.price * count)} se ${rupees(d.most * count)} tak`);
      return count > 1 ? pick(`${count} portions of ${d.name} cost ${range}.`, `${count} ${d.name} ka daam ${range} hai.`) : pick(`${name} costs ${range}.`, `${again ? 'Iska' : d.name + ' ka'} daam ${range} hai.`);
    }
    case 'minutes': return d.eta_minutes === undefined ? pick(`${again ? 'The time' : 'That'} depends on the kitchen. Ask me to show you ${d.name} and you'll see the time for each one.`, `${d.name} ka time kitchen par depend karta hai. Kaho toh ${d.name} dikhaun.`)
      : pick(`${name} takes about ${d.eta_minutes} minutes to reach you.`, `${again ? 'Ismein' : d.name + ' mein'} ${d.eta_minutes} minute lagenge.`);
    case 'spice': return d.spice_level === undefined ? many : `${name} ${heat[hi ? 'hi' : 'en'][d.spice_level]}, ${valueOf('spice_level', d, hi)}.`;
    case 'rating': return d.dish_rating === undefined ? pick('The rating is different at each kitchen.', 'Rating har kitchen mein alag hai.') : pick(`${name} is rated ${valueOf('dish_rating', d, hi)}.`, `${again ? 'Iski' : d.name + ' ki'} rating ${valueOf('dish_rating', d, hi)} hai.`);
    case 'kitchen_rating': return !kitchen || d.rating === undefined ? many : again ? pick(`Its kitchen is rated ${valueOf('rating', d, hi)}.`, `Iske kitchen ki rating ${valueOf('rating', d, hi)} hai.`) : pick(`${name} comes from ${kitchen}, which is rated ${valueOf('rating', d, hi)}.`, `${name} ${kitchen} se hai, jiski rating ${valueOf('rating', d, hi)} hai.`);
    case 'km': return !kitchen || d.distance_km === undefined ? many : again ? pick(`Its kitchen is ${valueOf('distance_km', d, hi)} away.`, `Iska kitchen ${valueOf('distance_km', d, hi)} door hai.`) : pick(`${name} comes from ${kitchen}, ${valueOf('distance_km', d, hi)} away.`, `${name} ${kitchen} se hai, ${valueOf('distance_km', d, hi)} door.`);
    case 'price_band': return !kitchen || !band ? many : again ? pick(`Its kitchen is in ${band}.`, `Iska kitchen ${band} mein hai.`) : pick(`${name} comes from ${kitchen}, which is in ${band}.`, `${name} ${kitchen} se hai, ${band}.`);
    case 'cooking': return d.prep_minutes === undefined ? many : pick(`${name} takes ${d.prep_minutes} minutes to cook.`, `${name} ${d.prep_minutes} minute mein banta hai.`);
    case 'diet': return `${hi && again && d.veg_type !== 'veg' ? 'Is' : name + ' '}${marks[hi ? 'hi' : 'en'][d.veg_type]}${d.jain_friendly ? pick(' and marked Jain', ' aur Jain bhi') : ''}.`;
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
      return pick(`${d.name} from ${kitchen} costs ${rupees(d.price)}${takesAbout(d.eta_minutes, hi)}. `, `${d.name} ${kitchen} se hai, ${rupees(d.price)}${ifKnown(d.eta_minutes, n => `, ${n} minute`)}. `) + diet;
    }
  }
}
/** The same in a few words, next to other dishes. */
function facet(topic: About, d: Row, q: Inquiry, hi: boolean): string {
  if (topic === 'price' || topic === 'total') return d.price === d.most ? rupees(d.price * (q.count ?? 1)) : `${rupees(d.price)} ${hi ? 'se' : 'to'} ${rupees(d.most)}`;
  if (topic in numbers) { const field = numbers[topic as NumberName]; return d[field] === undefined ? (hi ? 'kitchen par depend' : 'depends on the kitchen') : brief[field](d[field]); }
  switch (topic) {
    case 'diet': return { veg: 'vegetarian', egg: hi ? 'anda hai' : 'has egg', nonveg: hi ? 'meat ya fish hai' : 'has meat or fish' }[d.veg_type] + (d.jain_friendly ? ', Jain' : '');
    case 'label': return d.allergens.includes(UNLISTED) ? (hi ? 'allergens nahi likhe' : 'allergens not listed') : join(spoken(known(d.allergens)), hi ? 'aur' : 'and') || (hi ? 'koi allergen nahi likha' : 'no allergens listed');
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
  const about = q.about.filter(topic => !['total', 'everything', 'price', 'minutes', 'kitchen', 'status'].includes(topic));
  if (q.sort || q.test || about.length) {
    const rows = await rowsOf(api, cart, [cart.restaurant_id!], []);
    const found = cart.lines.flatMap(line => rows.get(line.dish_id) ?? []);
    if (found.length === cart.lines.length) return { says: answer({ ...q, about }, found, at).says + (q.about.some(topic => ['total', 'price', 'minutes'].includes(topic)) ?
      pick(` The whole order comes to ${rupees(cart.total_inr)}${takesAbout(cart.eta_minutes, hi)}.`, ` Poora order ${rupees(cart.total_inr)} ka hai${takesAbout(cart.eta_minutes, hi)}.`) : '') +
      (q.about.includes('status') ? pick(" You haven't placed it yet.", ' Yeh abhi place nahi hua.') : '') };
  }
  const list = join(cart.lines.map(line => (line.quantity > 1 ? line.quantity + ' ' : '') + short(line.dish_name)), hi ? 'aur' : 'and');
  return { says: pick(`Your order has ${list} from ${cart.restaurant_name}. It comes to ${rupees(cart.total_inr)}${takesAbout(cart.eta_minutes, hi)}.`,
    `Aapke order mein ${cart.restaurant_name} se ${list} hai. Total ${rupees(cart.total_inr)} hai${takesAbout(cart.eta_minutes, hi)}.`) };
}

function aboutOrders(orders: Receipt[], q: Inquiry, spots: number[], text: string, hi: boolean): string {
  // Their own words come first. A model that points at the wrong order doesn't count.
  const chosen = about(orders, text.toLowerCase()) ?? (spots.length ? spots.flatMap(i => orders[i] ?? []) : orders);
  const [when, price] = [['status', 'minutes'], ['price', 'total']].map(topics => q.about.some(topic => topics.includes(topic))) as [boolean, boolean];
  const status = () => track(chosen.length ? chosen : orders, text.toLowerCase(), hi);
  if (!chosen.length || (!q.sort && !price && (when || q.about.every(topic => topic === 'everything')))) return status();
  const list = (order: Receipt) => join(order.lines.map(line => (line.quantity > 1 ? line.quantity + ' ' : '') + short(line.name)), hi ? 'aur' : 'and');
  const costs = (order: Receipt) => (hi ? `${order.restaurant} ka order ${rupees(order.total)} ka tha: ${list(order)}.` : `Your order from ${order.restaurant} was ${rupees(order.total)}: ${list(order)}.`);
  if (q.sort?.by === 'total_inr') return costs([...chosen].sort((a, b) => (q.sort!.down ? b.total - a.total : a.total - b.total))[0]!);
  // "What did it cost, and when does it come?"
  return [...chosen.map(costs), ...(when ? [status()] : [])].join(' ');
}

/** Whether a kitchen has something: "does Masala Kitchen 17 have paneer?", "is it pure veg?" */
function aboutMenu(k: Kitchen, test: SearchInput, rows: Row[], hi: boolean, text = ''): string {
  const pick = (en: string, hindi: string) => (hi ? hindi : en);
  const silent = silentIn({ at: [], about: [], sort: null, test }, rows);
  if (silent.length) return nobodySays(silent, { dish: k.restaurant_name }, hi);
  const fits = rows.filter(row => passes(row, test));
  const names = [...new Set(fits.map(row => kindOf(row.name)))];
  const left = names.length - 4;
  const some = left > 0 ? names.slice(0, 4).join(', ') + pick(` and ${left} more`, ` aur ${left} aur`) : join(names, hi ? 'aur' : 'and');
  const food = pick(k.cuisine === 'Desserts' ? 'sweets' : k.cuisine + (/food/i.test(k.cuisine) ? '' : ' food'), k.cuisine);
  const { veg_only, jain_only, ...more } = test;
  // Among many dishes, "pure veg" is about all of them.
  if ((veg_only || jain_only) && !Object.keys(more).length) {
    const word = jain_only ? 'Jain' : pick('vegetarian', 'vegetarian');
    if (fits.length === rows.length) return pick(`Yes, everything at ${k.restaurant_name} is ${word}.`, `Haan, ${k.restaurant_name} mein sab kuch ${word} hai.`);
    // "Does it have anything veg?"
    if (names.length && /\b(?:anything|any|something|some|kuch|koi)\b/.test(tidy(text))) return pick(`Yes. ${some} ${names.length > 1 ? 'are' : 'is'} ${word}.`, `Haan. ${some} ${word} ${names.length > 1 ? 'hain' : 'hai'}.`);
    return names.length ? pick(`No, not everything at ${k.restaurant_name} is ${word}. ${some} ${names.length > 1 ? 'are' : 'is'}.`, `Nahi, ${k.restaurant_name} mein sab kuch ${word} nahi hai. ${some} ${word} ${names.length > 1 ? 'hain' : 'hai'}.`)
      : pick(`No, ${k.restaurant_name} has nothing ${word}.`, `Nahi, ${k.restaurant_name} mein kuch bhi ${word} nahi hai.`);
  }
  return names.length ? pick(`Yes, ${k.restaurant_name} has ${some}.`, `Haan, ${k.restaurant_name} mein ${some} hai.`) : pick(`No, ${k.restaurant_name} doesn't have that. It makes ${food}.`, `Nahi, ${k.restaurant_name} mein yeh nahi hai. Yahan ${food} milta hai.`);
}

/** When a kitchen opens, how good it is and how far away, for one kitchen or all of them. */
function aboutKitchens({ kitchens, local_time }: NonNullable<SearchOutput['catalog']>, q: Inquiry, named: Kitchen[] | null, { user, hi }: Asking, text: string): Told {
  const tomorrow = /\b(?:tomorrow|kal|next day)\b/i.test(text);
  const pick = (en: string, hindi: string) => (hi ? hindi : en);
  const facts = (k: Kitchen) => ({ rating: k.rating, distance_km: k.distance_km, price_band: k.price_band });
  const openThen = (k: Kitchen) => { const [start, end] = [k.open_hours.slice(0, 5), k.open_hours.slice(6)]; return k.enabled && (start <= end ? q.open_at! >= start && q.open_at! < end : q.open_at! >= start || q.open_at! < end); };
  /** Everything they asked about one kitchen. Only the first sentence names it. */
  const tell = (k: Kitchen) => {
    const says: string[] = [];
    const it = (en: string, hindi: string, itsInHindi = 'Yeh') => { const first = !says.length; says.push(pick(`${first ? k.restaurant_name + ' is' : "It's"} ${en}.`, `${first ? k.restaurant_name + (itsInHindi === 'Iski' ? ' ki' : '') : itsInHindi} ${hindi}.`)); };
    for (const topic of q.about.includes('everything') ? ['cuisine', 'rating', 'km', 'hours'] as About[] : q.about) switch (topic) {
      case 'kitchen_rating': case 'rating': it(`rated ${plain(k.rating)} out of 5`, `rating 5 mein se ${plain(k.rating)} hai`, 'Iski'); break;
      case 'km': it(plain(k.distance_km) + ' km away', plain(k.distance_km) + ' km door hai'); break;
      case 'price_band': case 'price': it('in ' + bandOf(k.price_band, hi), bandOf(k.price_band, hi) + ' mein hai'); break;
      case 'minutes': if (!q.about.includes('km')) it(plain(k.distance_km) + ' km away', plain(k.distance_km) + ' km door hai'); says.push(pick('How long it takes depends on the dish.', 'Kitni der lagegi, yeh dish par depend karta hai.')); break;
      case 'cuisine': { const food = k.cuisine === 'Desserts' ? 'sweets' : k.cuisine + (/food/i.test(k.cuisine) ? '' : ' food'); says.push(pick(`${says.length ? 'It' : k.restaurant_name} makes ${food}.`, `${says.length ? 'Yahan' : k.restaurant_name + ' mein'} ${k.cuisine} milta hai.`)); break; }
      case 'hours': { const when = opening({ kitchens, local_time }, user.city, hi, k, tomorrow); says.push(says.length ? when.replace(k.restaurant_name, pick('It', 'Yeh')) : when); break; }
    }
    return says.join(' ');
  };
  // "How far are Masala Kitchen 17 and Spice Express 89?"
  if (named && named.length > 1 && named.length < 4 && !q.sort && !q.open_at && !q.test) return { says: named.map(k => tell(k) || opening({ kitchens, local_time }, user.city, hi, k, tomorrow)).join(' ') };
  // "Which is better, Masala Kitchen 17 or Spice Express 89?" is about these two, and not about the rest of the city.
  if (named && named.length > 1 && named.length < 4 && q.sort && ['rating', 'distance_km', 'price_band'].includes(q.sort.by)) {
    const { by, down } = q.sort as { by: 'rating' | 'distance_km' | 'price_band'; down: boolean };
    const [best, ...others] = [...named].sort((a, b) => inOrder({ by, down })(facts(a), facts(b))) as [Kitchen, ...Kitchen[]];
    const value = (k: Kitchen) => ({ rating: valueOf('rating', facts(k), hi), distance_km: plain(k.distance_km) + ' km', price_band: k === best ? bandOf(k.price_band, hi) : 'price band ' + k.price_band })[by];
    const tells = (k: Kitchen) => k.restaurant_name + ({ rating: pick(` is rated ${value(k)}.`, ` ki rating ${value(k)} hai.`), distance_km: pick(` is ${value(k)} away.`, ` ${value(k)} door hai.`), price_band: pick(` is in ${value(k)}.`, ` ${value(k)} mein hai.`) })[by];
    if (named.every(k => value(k) === value(best))) return { says: pick('They are the same. ', 'Dono barabar hain. ') + named.map(tells).join(' ') };
    const more = { rating: down ? [' is rated higher', ' ki rating zyada hai'] : [' is rated lower', ' ki rating kam hai'], distance_km: down ? [' is farther away', ' zyada door hai'] : [' is nearer', ' zyada paas hai'], price_band: down ? [' is more expensive', ' zyada mehnga hai'] : [' is cheaper', ' zyada sasta hai'] }[by] as [string, string];
    return { says: [`${best.restaurant_name}${pick(...more)}, ${by === 'price_band' ? pick('in ', '') : ''}${value(best)}.`, ...others.map(tells)].join(' ') };
  }
  if (named?.length === 1 && !q.sort) {
    const [k] = named as [Kitchen];
    // "Is Masala Kitchen 17 rated above 4?"
    const asked = (Object.entries({ rating: 'kitchen_rating', distance_km: 'km', price_band: 'price_band' } as const) as [Field, About][]).filter(([field]) => q.test && settled(q.test).ranges?.[field]);
    if (asked.length && !q.open_at) {
      const fits = asked.every(([field]) => { const range = settled(q.test!).ranges![field]!; return inside(facts(k)[field as 'rating'], range); });
      q = { ...q, about: [...new Set([...asked.map(([, topic]) => topic), ...q.about])] };
      return { says: (fits ? pick('Yes, ', 'Haan, ') : pick('No, ', 'Nahi, ')) + tell(k) };
    }
    if (q.open_at) return { says: openThen(k) ? pick(`Yes, ${k.restaurant_name} is open at ${hour(q.open_at)}.`, `Haan, ${k.restaurant_name} ${hour(q.open_at)} ko khula rehta hai.`) : pick(`No, ${k.restaurant_name} isn't open at ${hour(q.open_at)}.`, `Nahi, ${k.restaurant_name} ${hour(q.open_at)} ko khula nahi rehta.`) + (k.enabled ? pick(` It's open from ${hour(k.open_hours.slice(0, 5))} to ${hour(k.open_hours.slice(6))}.`, ` ${hour(k.open_hours.slice(0, 5))} se ${hour(k.open_hours.slice(6))} tak khulta hai.`) : '') };
    return { says: tell(k) || opening({ kitchens, local_time }, user.city, hi, k, tomorrow) };
  }
  const range = q.test ? settled(q.test).ranges ?? {} : {};
  const all = (named ?? kitchens).filter(k => k.enabled && (q.open_at ? openThen(k) : q.about.includes('hours') || k.is_open) &&
    wanted({ ranges: range })({ dish_name: '', restaurant_name: k.restaurant_name, cuisine: k.cuisine, veg_type: 'veg', jain_friendly: true, allergens: [], ...facts(k) }) &&
    (!q.test?.cuisine || k.cuisine.toLowerCase() === q.test.cuisine.toLowerCase()));
  if (q.sort) {
    const { by, down } = q.sort;
    if (!all.length || !['rating', 'distance_km', 'price_band'].includes(by)) return { says: pick('I can compare kitchens by rating, distance and price.', 'Kitchens ko rating, doori aur daam se compare kar sakta hoon.') };
    const [best] = [...all].sort((a, b) => inOrder({ by, down })(facts(a), facts(b)) || a.restaurant_name.localeCompare(b.restaurant_name, 'en')) as [Kitchen];
    const word = { rating: down ? 'best rated' : 'lowest rated', distance_km: down ? 'farthest' : 'nearest', price_band: down ? 'most expensive' : 'cheapest' }[by as 'rating'];
    return { says: pick(`The ${word} kitchen that's open now is ${best.restaurant_name}, ${by === 'distance_km' ? plain(best.distance_km) + ' km away' : by === 'rating' ? plain(best.rating) + ' out of 5' : 'price band ' + best.price_band}.`,
      `Abhi khule kitchens mein ${{ rating: down ? 'sabse achhi rating' : 'sabse kam rating', distance_km: down ? 'sabse door' : 'sabse paas', price_band: down ? 'sabse mehnga' : 'sabse sasta' }[by as 'rating']} ${best.restaurant_name}${by === 'rating' ? ' ki' : ''} hai, ${by === 'distance_km' ? plain(best.distance_km) + ' km' : by === 'rating' ? '5 mein se ' + plain(best.rating) : 'price band ' + best.price_band}.`) };
  }
  if (q.about.includes('hours') && !q.open_at) return { says: opening({ kitchens, local_time }, user.city, hi, undefined, tomorrow, text.toLowerCase()) };
  const when = q.open_at ? pick('at ' + hour(q.open_at), hour(q.open_at) + ' ko') : pick('now', 'abhi');
  if (!all.length) return { says: pick(`No kitchen in ${user.city} is open ${when}.`, `${user.city} mein ${when} koi kitchen khula nahi.`) };
  const list = join(all.slice(0, 4).map(k => k.restaurant_name), hi ? 'aur' : 'and');
  return { says: all.length > 4 ? pick(`${all.length} kitchens in ${user.city} are open ${when}. What would you like to eat?`, `${user.city} mein ${when} ${all.length} kitchens khule hain. Kya khana hai?`)
    : pick(`${list} ${all.length > 1 ? 'are' : 'is'} open ${when} in ${user.city}.`, `${user.city} mein ${when} ${list} ${all.length > 1 ? 'khule hain' : 'khula hai'}.`) };
}

const clock = (time: string) => { const [h, m] = time.split(':').map(Number) as [number, number]; return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
/** When a kitchen opens, or the first one in the city. */
export function opening({ kitchens, local_time }: Pick<NonNullable<SearchOutput['catalog']>, 'kitchens' | 'local_time'>, city: string, hi: boolean, kitchen?: Kitchen, tomorrow = false, asked = '') {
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
    // "How late can I order?", and "what time do they start?"
    const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
    const last = enabled.map(({ open_hours: hours }) => ({ end: hours.slice(6), at: minutes(hours.slice(6)) + (hours.slice(6) <= hours.slice(0, 5) ? 1440 : 0) })).sort((a, b) => b.at - a.at)[0]!.end;
    if (/\b(?:clos(?:e|es|ing)|how late|till when|until when|kab tak|kitne baje tak|band)\b/.test(asked)) return pick(`The last kitchen in ${city} closes at ${clock(last)}.`, `${city} mein aakhri kitchen ${clock(last)} par band hota hai.`);
    const now = open === 1 ? pick('One is open now', 'abhi ek khula hai') : pick(`${open} are open now`, `abhi ${open} khule hain`);
    if (open && /\b(?:when|what time|earliest|first|start\w*|begin\w*|kab|kitne baje|sabse pehle|shuru)\b/.test(asked)) return pick(`The first kitchen in ${city} opens at ${clock(times[0]!)}. ${now}.`, `${city} mein pehla kitchen ${clock(times[0]!)} par khulta hai, aur ${now}.`);
    if (open) return pick(`${open === 1 ? 'One kitchen' : open + ' kitchens'} in ${city} ${open === 1 ? 'is' : 'are'} open now. What would you like to eat?`, `${city} mein abhi ${open === 1 ? 'ek kitchen khula hai' : open + ' kitchens khule hain'}. Kya khana hai?`);
  }
  return kitchen ? pick(`${kitchen.restaurant_name} is closed right now. It opens ${day} at ${clock(start)}.`, `${kitchen.restaurant_name} abhi band hai. ${day} ${clock(start)} par khulega.`)
    : pick(`Every kitchen in ${city} is closed right now. The first one opens ${day} at ${clock(start)}.`, `${city} mein abhi sab kitchens band hain. Pehla ${day} ${clock(start)} par khulega.`);
}

/** The dish they talked about last, as long as it is still in front of them. */
export const focused = (state: State, choices: Choice[], cart: Cart) =>
  [...choices, ...cart.lines].some(dish => dish.dish_id === state.focus) ? state.focus : undefined;

