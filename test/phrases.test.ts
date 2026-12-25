import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Commerce } from '../src/commerce.ts';
import type { SearchInput, SearchOutput } from '../src/contract.ts';
import type { Provider } from '../src/genie/provider.ts';
import { authenticate } from '../src/identity.ts';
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
