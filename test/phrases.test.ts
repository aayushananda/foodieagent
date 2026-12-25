import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Commerce } from '../src/commerce.ts';
import type { SearchInput, SearchOutput } from '../src/contract.ts';
import type { Provider } from '../src/genie/provider.ts';
import { authenticate } from '../src/identity.ts';
import { onTheMenu } from '../src/names.ts';
import { open } from './table-helpers.ts';

/** What an assistant may send to search_restaurants, how it was read, and the kinds of dishes that must be among the first six. */
type Case = [input: SearchInput, understood: string, kinds?: string[]];

async function asked(t: Parameters<typeof open>[0], city = 'Bengaluru') {
  const h = await open(t, { profile: { city } });
  const { principal } = (await authenticate(h.db, 'Bearer ' + h.web.cookie.split('=')[1]!, true))!;
  const shop = new Commerce(h.db, async () => new Date('2026-12-21T14:00:00Z'));
  return async (input: SearchInput) => (await shop.execute('search_restaurants', principal.id, { ...input, limit: 30 })) as SearchOutput;
}
async function right(t: Parameters<typeof open>[0], cases: Case[], city?: string) {
  const ask = await asked(t, city);
  for (const [input, understood, kinds = []] of cases) {
    const r = await ask(input);
    const said = JSON.stringify(input);
    assert.equal(r.understood, understood, said);
    assert.ok(r.total_matches && !r.nothing_fits, said);
    const all = new Set<string>();
    for (let page = r; ; page = await ask({ ...input, offset: page.next_offset })) {
      for (const m of page.matches) all.add(m.dish_name.replace(/ \(.*/, ''));
      if (page.next_offset === null) break;
    }
    assert.deepEqual(kinds.filter(kind => !all.has(kind)), [], said);
  }
}

test('"cheap", "best" and "quick" say in which order, also when an order is set already', t => right(t, [
  [{ query: 'cheap paneer' }, 'Paneer, cheapest first'],
  [{ query: 'cheap paneer', sort_by: 'total_inr' }, 'Paneer, cheapest first'],
  [{ with: ['cheapest', 'paneer'], sort_by: 'total_inr', sort_order: 'asc' }, 'Paneer, cheapest first'],
  [{ query: 'best paneer', sort_by: 'dish_rating' }, 'Paneer, best rated first'],
  [{ query: 'cheap paneer', sort_by: 'dish_rating' }, 'Paneer, best rated first'],
  [{ query: 'quick paneer', sort_by: 'total_inr' }, 'Paneer, within 30 min, cheapest first'],
  [{ query: 'cheap and best paneer' }, 'Paneer, rated 4 or higher, cheapest first'],
  [{ query: 'best and cheapest paneer' }, 'Paneer, rated 4 or higher, cheapest first'],
  [{ with: ['cheap', 'best', 'paneer'] }, 'Paneer, rated 4 or higher, cheapest first'],
  [{ query: 'cheap and quick paneer' }, 'Paneer, within 30 min, cheapest first'],
  [{ query: 'quickest cheapest dosa' }, 'Dosa, within 30 min, cheapest first'],
  [{ query: 'cheap and best' }, 'Something of any taste, rated 4 or higher, cheapest first'],
  [{ query: 'spiciest and cheapest' }, 'Something spicy, cheapest first'],
  [{ query: 'veg, spicy, cheap' }, 'Something spicy, vegetarian, cheapest first'],
]));

test('two dishes in one search are two dishes, and two words for one dish are one', t => right(t, [
  [{ query: 'dal makhani with jeera rice' }, 'Dal makhani or jeera rice', ['Dal Makhani', 'Jeera Rice']],
  [{ query: 'dal makhani jeera rice' }, 'Dal makhani or jeera rice', ['Dal Makhani', 'Jeera Rice']],
  [{ query: 'butter chicken + jeera rice' }, 'Butter chicken or jeera rice', ['Butter Chicken', 'Jeera Rice']],
  [{ with: ['dal makhani', 'jeera rice'] }, 'Dal makhani or jeera rice', ['Dal Makhani', 'Jeera Rice']],
  [{ with: ['dal makhani', 'jeera rice', 'mild'] }, 'Mild dal makhani or jeera rice', ['Dal Makhani', 'Jeera Rice']],
  [{ query: 'paneer and something sweet' }, 'Paneer or sweets', ['Kadai Paneer', 'Gulab Jamun']],
  [{ query: 'chole bhature and a dessert' }, 'Chole bhature or sweets', ['Chole Bhature', 'Gulab Jamun']],
  [{ query: 'chinese and south indian' }, 'Chinese food or South Indian food', ['Veg Manchurian', 'Medu Vada']],
  [{ with: ['dessert', 'snacks'] }, 'Sweets or street food', ['Gulab Jamun', 'Dabeli']],
  [{ query: 'dosa/idli' }, 'Dosa or idli', ['Masala Dosa', 'Idli Sambar']],
  [{ query: 'idli with sambar' }, 'Idli sambar', ['Idli Sambar']],
  [{ query: 'mysore masala dosa' }, 'Mysore masala dosa', ['Mysore Masala Dosa']],
  [{ query: 'veg and rice' }, 'Rice, vegetarian', ['Jeera Rice']],
  [{ query: 'veg/non-veg' }, 'Something of any taste'],
]));

test('words that say nothing never end up in an answer', async t => {
  await right(t, [
    [{ query: 'veg and tasty' }, 'Something of any taste, vegetarian'],
    [{ query: 'spicy and tasty' }, 'Something spicy'],
    [{ query: 'good and cheap' }, 'Something of any taste, cheapest first'],
    [{ cuisine: 'South Indian', query: 'cheap south indian food' }, 'South Indian food, cheapest first'],
    [{ cuisine: 'Desserts', query: 'sweet dish' }, 'Something sweet'],
  ]);
  const ask = await asked(t);
  for (const [query, words] of [
    ['dessert and drinks', 'No kitchen in Bengaluru has drinks.'], ['quick and easy', 'No menu in Bengaluru mentions “easy”.'], ['paneer dosa', 'No open kitchen in Bengaluru has paneer dosa right now.'],
    ['dosa with chutney', 'No open kitchen in Bengaluru has dosa with chutney right now.'], ['sweet and spicy', 'No open kitchen in Bengaluru has anything both sweet and spicy right now.'],
  ] as const) assert.ok((await ask({ query })).nothing_fits?.message.startsWith(words), query);
});

test('how many, for whom, from where and with a slip of the finger', t => right(t, [
  [{ query: 'two biryanis' }, 'Biryani, 2 portions'], [{ query: '3 plates of idli' }, 'Idli, 3 portions'], [{ query: 'two biryanis', quantity: 1 }, 'Biryani'],
  [{ query: 'biryani for 2 people' }, 'Biryani'], [{ query: 'biryani for 200' }, 'Biryani, up to ₹200'], [{ query: 'spicy biryani for two people under 600' }, 'Spicy biryani, under ₹600'],
  [{ with: ['dinner for 2 under 500'] }, 'Something of any taste, under ₹500'], [{ query: 'lunch for 2 for 500' }, 'Something of any taste, up to ₹500'],
  [{ query: 'biryani open now' }, 'Biryani'], [{ query: 'everything' }, 'Something of any taste'], [{ cuisine: 'all' }, 'Something of any taste'],
  [{ query: 'one masala dosa and two idli sambar' }, 'Masala dosa or idli sambar', ['Masala Dosa', 'Idli Sambar']],
  [{ query: 'Masala Dosa from Dosa Express' }, 'Masala dosa, from Dosa Express'],
  [{ query: 'chiken biryani under 400' }, 'Chicken biryani, under ₹400', ['Hyderabadi Chicken Biryani']], [{ query: 'dosaa' }, 'Dosa'],
  // "Veg" is part of a few names, and as a word on its own it means every vegetarian dish.
  [{ cuisine: 'South Indian', query: 'veg' }, 'South Indian food, vegetarian', ['Masala Dosa', 'Medu Vada']], [{ cuisine: 'Biryani', query: 'veg' }, 'Biryani, vegetarian', ['Paneer Biryani', 'Veg Dum Biryani']],
  [{ query: 'dosa', city: 'Bombay' }, 'Dosa'],
], 'Mumbai'));

test('an allergy that a label covers leaves out the whole group, and one that no label covers leaves out everything', async t => {
  const ask = await asked(t, 'Mumbai');
  for (const [said, labels] of [
    [['lactose'], ['dairy']], [['Milk'], ['dairy']], [['cashew'], ['tree_nut']], [['wheat flour'], ['gluten']], [['almonds', 'maida'], ['gluten', 'tree_nut']], [['prawns'], ['shellfish']], [['nuts'], ['peanut', 'tree_nut']],
    [['peanuts and tree nuts'], ['peanut', 'tree_nut']], [['peanut, dairy'], ['dairy', 'peanut']], [['soya bean'], ['soy']],
  ] as const) {
    const [a, b] = [await ask({ exclude_allergens: [...said] }), await ask({ exclude_allergens: [...labels] })];
    assert.ok(a.total_matches > 0, said.join());
    assert.deepEqual([a.total_matches, a.understood, a.matches], [b.total_matches, b.understood, b.matches], said.join());
    assert.ok(a.matches.every(m => labels.every(label => !m.allergens.includes(label))), said.join());
  }
  for (const said of ['fish', 'seafood', 'sesame', 'garlic', 'lactose and sesame', 'nuts, mustard', 'red food', 'milk and strong smells']) {
    const r = await ask({ exclude_allergens: [said] });
    assert.deepEqual([r.total_matches, r.nothing_fits?.code], [0, 'MISSING_ALLERGEN_EVIDENCE'], said);
  }
});

test('Genie keeps both wishes of "cheap and best", whichever of them a model heard', async t => {
  let search = {};
  const provider: Provider = { label: 'Offline', propose: async () => ({ name: 'find', args: search }) as never };
  const { app } = await open(t, { provider, profile: { city: 'Bengaluru' } });
  const cheap = { sort_by: 'total_inr', sort_order: 'asc' };
  for (const [say, heard, topic, minutes = null] of [
    ['cheap and best paneer', { with: ['paneer'], sort: 'cheapest' }, { with: ['paneer'], ...cheap, ranges: { dish_rating: { at_least: 4 } } }],
    ['cheap and best paneer', { with: ['paneer'], sort: 'best_rated' }, { with: ['paneer'], ...cheap, ranges: { dish_rating: { at_least: 4 } } }],
    ['cheap and best paneer', { with: ['cheap and best paneer'] }, { with: ['paneer'], ...cheap, ranges: { dish_rating: { at_least: 4 } } }],
    ['something quick and cheap', { sort: 'quickest' }, cheap, 30], ['kuch sasta aur jaldi wala', { sort: 'cheapest' }, cheap, 30],
    ['the least spicy but best rated dosa', { with: ['dosa'], sort: 'best_rated' }, { with: ['dosa'], sort_by: 'dish_rating', sort_order: 'desc', ranges: { spice_level: { at_most: 2 } } }],
    ['the cheapest spicy dosa', { with: ['dosa', 'spicy'], sort: 'cheapest' }, { with: ['dosa'], ...cheap }],
  ] as const) {
    search = heard;
    const { answer } = await app.ask(say, { fresh: true });
    assert.deepEqual([answer.topic, answer.limits.minutes], [topic, minutes], `${say} ${JSON.stringify(heard)}`);
    assert.ok(answer.table!.dishes.length, say);
  }
});

/** Every way to say it, and the exact search for the same. `d` is a dish on the menu, and `e` is another one. */
type Way = [say: (d: string, e: string) => string, search: (d: string, e: string) => SearchInput];
const ways: Way[] = [
  [d => d, d => ({ query: d })], [d => d.toUpperCase(), d => ({ query: d })], [d => `some ${d}`, d => ({ query: d })], [d => `${d} please`, d => ({ query: d })], [d => `show me ${d}`, d => ({ query: d })], [d => `I want ${d}`, d => ({ query: d })], [d => `order ${d}`, d => ({ query: d })],
  [d => `${d}s`, d => ({ query: d })], [d => `${d} dish`, d => ({ query: d })], [d => `${d} delivery`, d => ({ query: d })], [d => `${d} restaurants`, d => ({ query: d })], [d => `places with ${d}`, d => ({ query: d })],
  [d => `cheap ${d}`, d => ({ query: d, sort_by: 'total_inr' })], [d => `the cheapest ${d}`, d => ({ query: d, sort_by: 'total_inr' })], [d => `best ${d}`, d => ({ query: d, sort_by: 'dish_rating' })], [d => `good ${d}`, d => ({ query: d })], [d => `fast ${d}`, d => ({ query: d, sort_by: 'eta_minutes' })],
  [d => `${d} under 300`, d => ({ query: d, under_inr: 300 })], [d => `${d} under Rs 300`, d => ({ query: d, under_inr: 300 })], [d => `${d} below ₹300`, d => ({ query: d, under_inr: 300 })], [d => `${d} up to 300 rupees`, d => ({ query: d, max_price_inr: 300 })], [d => `${d} within 40 minutes`, d => ({ query: d, max_eta_minutes: 40 })], [d => `${d} in 40 min`, d => ({ query: d, max_eta_minutes: 40 })],
  [d => `${d} between 200 and 300`, d => ({ query: d, ranges: { total_inr: { at_least: 200, at_most: 300 } } })], [d => `${d} rated above 4`, d => ({ query: d, ranges: { dish_rating: { over: 4 } } })], [d => `4 star ${d}`, d => ({ query: d, min_dish_rating: 4 })],
  [d => `two ${d}`, d => ({ query: d, quantity: 2 })], [d => `2 x ${d}`, d => ({ query: d, quantity: 2 })], [d => `${d} for two people`, d => ({ query: d })], [d => `${d} for me`, d => ({ query: d })],
  [d => `vegetarian ${d}`, d => ({ query: d, veg_only: true })], [d => `jain ${d}`, d => ({ query: d, jain_only: true })], [d => `spicy ${d}`, d => ({ query: d, min_spice: 3 })], [d => `mild ${d}`, d => ({ query: d, max_spice: 2 })], [d => `${d} not spicy`, d => ({ query: d, max_spice: 2 })], [d => `${d}, not too spicy`, d => ({ query: d, max_spice: 2 })],
  [d => `${d} without nuts`, d => ({ query: d, exclude_allergens: ['peanut', 'tree_nut'] })], [d => `nut free ${d}`, d => ({ query: d, exclude_allergens: ['peanut', 'tree_nut'] })], [d => `dairy-free ${d}`, d => ({ query: d, exclude_allergens: ['dairy'] })], [d => `${d}, no dairy`, d => ({ query: d, exclude_allergens: ['dairy'] })], [d => `${d} with no dairy or gluten`, d => ({ query: d, exclude_allergens: ['dairy', 'gluten'] })],
  [d => `large ${d}`, d => ({ with: [d, 'large'] })], [d => `${d} near me`, d => ({ query: d, sort_by: 'distance_km' })], [d => `nearest ${d}`, d => ({ query: d, sort_by: 'distance_km' })], [d => `${d} open now`, d => ({ query: d })],
  [(d, e) => `${d} and ${e}`, (d, e) => ({ with_any: [d, e] })], [(d, e) => `${d} or ${e}`, (d, e) => ({ with_any: [d, e] })], [(d, e) => `${d}, ${e}`, (d, e) => ({ with_any: [d, e] })], [(d, e) => `${d} with ${e}`, (d, e) => ({ with_any: [d, e] })], [(d, e) => `either ${d} or ${e}`, (d, e) => ({ with_any: [d, e] })],
  [d => `spicy vegetarian ${d} under 400`, d => ({ query: d, veg_only: true, min_spice: 3, under_inr: 400 })], [d => `cheap ${d} without dairy within 45 minutes`, d => ({ query: d, sort_by: 'total_inr', exclude_allergens: ['dairy'], max_eta_minutes: 45 })], [d => `best rated ${d} under 350 rupees`, d => ({ query: d, sort_by: 'dish_rating', under_inr: 350 })],
  [d => `something like ${d}`, d => ({ query: d })], [d => `a plate of ${d}`, d => ({ query: d, quantity: 1 })], [d => `one portion of ${d}`, d => ({ query: d, quantity: 1 })], [d => `${d} for dinner tonight`, d => ({ query: d })], [d => `${d} for lunch`, d => ({ query: d })], [d => `${d} asap`, d => ({ query: d, sort_by: 'eta_minutes' })], [d => `${d} quickly`, d => ({ query: d, sort_by: 'eta_minutes' })],
  [d => `highly rated ${d}`, d => ({ query: d, sort_by: 'dish_rating' })], [d => `top rated ${d}`, d => ({ query: d, sort_by: 'dish_rating' })], [d => `affordable ${d}`, d => ({ query: d, sort_by: 'total_inr' })], [d => `inexpensive ${d}`, d => ({ query: d, sort_by: 'total_inr' })], [d => `budget ${d}`, d => ({ query: d, sort_by: 'total_inr' })], [d => `low cost ${d}`, d => ({ query: d, sort_by: 'total_inr' })],
  [d => `${d} less than 300`, d => ({ query: d, under_inr: 300 })], [d => `${d} < 300`, d => ({ query: d, under_inr: 300 })], [d => `${d} <= 300`, d => ({ query: d, max_price_inr: 300 })], [d => `${d} max 300`, d => ({ query: d, max_price_inr: 300 })], [d => `${d} ₹300 max`, d => ({ query: d, max_price_inr: 300 })], [d => `${d} 300 rupees or less`, d => ({ query: d, max_price_inr: 300 })], [d => `${d} not more than ₹300`, d => ({ query: d, max_price_inr: 300 })], [d => `${d} under 300/-`, d => ({ query: d, under_inr: 300 })], [d => `${d} costing less than 300 rupees`, d => ({ query: d, under_inr: 300 })],
  [d => `${d} delivered in 40 minutes`, d => ({ query: d, max_eta_minutes: 40 })], [d => `${d} that arrives within 40 minutes`, d => ({ query: d, max_eta_minutes: 40 })], [d => `${d} in under 40 minutes`, d => ({ query: d, ranges: { eta_minutes: { under: 40 } } })], [d => `${d} within half an hour`, d => ({ query: d, max_eta_minutes: 30 })], [d => `${d} within an hour`, d => ({ query: d, max_eta_minutes: 60 })], [d => `${d} with fast delivery`, d => ({ query: d, sort_by: 'eta_minutes' })],
  [d => `${d}, spicy`, d => ({ query: d, min_spice: 3 })], [d => `very spicy ${d}`, d => ({ query: d, min_spice: 4 })], [d => `non spicy ${d}`, d => ({ query: d, max_spice: 2 })], [d => `less spicy ${d}`, d => ({ query: d, sort_by: 'spice_level' , sort_order: 'asc' })],
  [d => `pure veg ${d}`, d => ({ query: d, veg_only: true })], [d => `${d} veg only`, d => ({ query: d, veg_only: true })], [d => `${d} (vegetarian)`, d => ({ query: d, veg_only: true })], [d => `eggless ${d}`, d => ({ query: d, exclude_allergens: ['egg'] })], [d => `${d} no egg`, d => ({ query: d, exclude_allergens: ['egg'] })],
  [d => `${d} that contains no dairy`, d => ({ query: d, exclude_allergens: ['dairy'] })], [d => `${d} free of dairy`, d => ({ query: d, exclude_allergens: ['dairy'] })], [d => `${d} that is dairy free`, d => ({ query: d, exclude_allergens: ['dairy'] })], [d => `${d} without dairy and without gluten`, d => ({ query: d, exclude_allergens: ['dairy', 'gluten'] })], [d => `${d} but no nuts`, d => ({ query: d, exclude_allergens: ['peanut', 'tree_nut'] })], [d => `${d} except nuts`, d => ({ query: d, exclude_allergens: ['peanut', 'tree_nut'] })],
  [d => `${d} rated 4+`, d => ({ query: d, min_dish_rating: 4 })], [d => `${d} with a rating of 4 or higher`, d => ({ query: d, min_dish_rating: 4 })], [d => `${d} with rating above 4`, d => ({ query: d, ranges: { dish_rating: { over: 4 } } })], [d => `${d} with good ratings`, d => ({ query: d, sort_by: 'dish_rating' })],
  [d => `${d} 200-300 rupees`, d => ({ query: d, ranges: { total_inr: { at_least: 200, at_most: 300 } } })], [d => `${d} from ₹200 to ₹300`, d => ({ query: d, ranges: { total_inr: { at_least: 200, at_most: 300 } } })], [d => `${d} around 300`, d => ({ query: d, max_price_inr: 300 })], [d => `${d} in about 30 minutes`, d => ({ query: d, max_eta_minutes: 30 })],
  [d => `${d} restaurant`, d => ({ query: d })], [d => `restaurants serving ${d}`, d => ({ query: d })], [d => `places that serve ${d}`, d => ({ query: d })], [d => `I'm looking for ${d}`, d => ({ query: d })], [d => `can I get ${d}`, d => ({ query: d })], [d => `can you find me some ${d}?`, d => ({ query: d })], [d => `craving ${d}`, d => ({ query: d })],
  [d => `mujhe ${d} chahiye`, d => ({ query: d })], [d => `sasta ${d}`, d => ({ query: d, sort_by: 'total_inr' })], [d => `${d} 300 se kam`, d => ({ query: d, under_inr: 300 })], [d => `bina nuts ka ${d}`, d => ({ query: d, exclude_allergens: ['peanut', 'tree_nut'] })], [d => `teekha ${d}`, d => ({ query: d, min_spice: 3 })], [(d, e) => `${d} aur ${e}`, (d, e) => ({ with_any: [d, e] })], [(d, e) => `${d} ya ${e}`, (d, e) => ({ with_any: [d, e] })],
];
test('a hundred ways to ask for a dish find the same as the exact search', async t => {
  const h = await open(t, { profile: { city: 'Mumbai' } });
  const { principal } = (await authenticate(h.db, 'Bearer ' + h.web.cookie.split('=')[1]!, true))!;
  const shop = new Commerce(h.db, async () => new Date('2026-12-21T14:00:00Z'));
  const find = async (input: SearchInput) => { const r = (await shop.execute('search_restaurants', principal.id, { ...input, limit: 50 })) as SearchOutput; return [r.total_matches, r.matches.map(m => m.dish_id).join()]; };
  const all = [...onTheMenu];
  const wrong: string[] = [];
  // Every way takes another four dishes, as the name of a dish and as one of the words.
  for (const [i, [say, search]] of ways.entries()) for (const n of [0, 1, 2, 3]) {
    const [d, e] = [all[(i * 4 + n) % all.length]!, all[(i * 4 + n + 17) % all.length]!];
    const [found, exact] = [await find(n % 2 ? { with: [say(d, e)] } : { query: say(d, e) }), await find(search(d, e))];
    if (found.join() !== exact.join()) wrong.push(`${say(d, e)}: ${found[0]}, and not ${exact[0]}`);
  }
  assert.ok(ways.length > 100);
  assert.deepEqual(wrong, []);
});

/** The exact search as the plan of a model that has heard everything right. */
function planOf(s: SearchInput) {
  const sorts: Record<string, string> = { total_inr: 'least price', dish_rating: 'most rating', eta_minutes: 'least minutes', distance_km: 'least km', spice_level: 'least spice' };
  const bounds = (name: string, { at_least, at_most, over, under }: { at_least?: number; at_most?: number; over?: number; under?: number } = {}) => (at_least !== undefined && at_most !== undefined ? [`${name} ${at_least}-${at_most}`]
    : ([['>=', at_least], ['<=', at_most], ['>', over], ['<', under]] as const).flatMap(([sign, n]) => (n === undefined ? [] : [name + sign + n])));
  const limits = [
    ...bounds('price', { under: s.under_inr, at_most: s.max_price_inr, ...s.ranges?.total_inr }), ...bounds('minutes', { at_most: s.max_eta_minutes, ...s.ranges?.eta_minutes }),
    ...bounds('spice', { at_least: s.min_spice, at_most: s.max_spice, ...s.ranges?.spice_level }), ...bounds('rating', { at_least: s.min_dish_rating, ...s.ranges?.dish_rating }),
  ];
  return { name: 'find' as const, args: {
    with: [...(s.query ? [s.query] : []), ...s.with ?? [], ...(s.veg_only ? ['veg'] : []), ...(s.jain_only ? ['jain'] : [])], ...(s.with_any && { any: s.with_any }), ...(s.exclude_allergens && { without: s.exclude_allergens }),
    ...(limits.length && { limits }), ...(s.sort_by && { sort: sorts[s.sort_by] }), ...(s.quantity && s.quantity > 1 && { count: s.quantity }),
  } };
}
test('the same ways find the same through Genie, once a model has heard them right', async t => {
  let search: SearchInput = {};
  const provider: Provider = { label: 'Offline', propose: async () => structuredClone(planOf(search)) };
  const { app, ...h } = await open(t, { provider, profile: { city: 'Mumbai' } });
  const { principal } = (await authenticate(h.db, 'Bearer ' + h.web.cookie.split('=')[1]!, true))!;
  const shop = new Commerce(h.db, async () => new Date('2026-12-21T14:00:00Z'));
  const all = [...onTheMenu];
  const wrong: string[] = [];
  for (const [i, [say, exact]] of ways.entries()) {
    const [d, e] = [all[(i * 5) % all.length]!, all[(i * 5 + 17) % all.length]!];
    const text = say(d, e);
    search = exact(d, e);
    const right = new Set<string>();
    for (let offset: number | null = 0; offset !== null;) {
      const page = (await shop.execute('search_restaurants', principal.id, { ...search, limit: 50, offset })) as SearchOutput;
      page.matches.forEach(m => right.add(m.dish_id));
      offset = page.next_offset;
    }
    const { answer } = await app.ask(text, { fresh: true });
    const dishes = answer.table?.dishes ?? [];
    // Two dishes joined by "and" are a set for Genie, one of each. The tools have no sets, and show both kinds.
    if (search.with_any && / (?:and|with|aur) |, /.test(text)) { if (!answer.table) wrong.push(`${text}: ${answer.says}`); continue; }
    const found = dishes.filter(dish => right.has(dish.id)).length;
    if (found !== Math.min(30, right.size)) wrong.push(`${text}: ${found} of ${right.size}. ${answer.says}`);
  }
  assert.deepEqual(wrong, []);
});
