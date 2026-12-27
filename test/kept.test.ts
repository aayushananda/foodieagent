import { test } from 'node:test';
import assert from 'node:assert/strict';
import { change, find, play, type Said, type Step } from './play.ts';

// On 26 December 2026 the brief's own example lost its limits on the live site: "under ₹300" and "in 30 minutes" were gone as soon as somebody
// picked a dish by its name, swapped it, or looked for something else. What they ask for holds for the whole order now.

type Bounds = { price?: number; minutes?: number; veg?: boolean; without?: string; spicy?: boolean; mild?: boolean };
/** Whether everything that can be ordered on the table keeps to this. A dish that doesn't has its lid closed, and the page says why. */
const within = ({ price = Infinity, minutes = Infinity, veg = false, without = '', spicy = false, mild = false }: Bounds, { most = 0 } = {}) => ({ dishes, limits, cart }: Said) => {
  const spent = (kitchen: string) => (cart.kitchen === kitchen ? cart.total : 0);
  const open = dishes.filter(d => d.price + spent(d.kitchen) <= (limits.price ?? Infinity) && d.minutes <= (limits.minutes ?? Infinity) && !(limits.taste === 'spicy' && d.spice < 3) && !(limits.diet === 'vegetarian' && d.mark !== 'veg'));
  assert.ok(open.length > 0 && dishes.length > 0, 'there is something to see');
  for (const d of open) assert.ok(d.price < price && d.minutes <= minutes && (!veg || d.mark === 'veg') && !d.allergens.includes(without) && (!spicy || d.spice >= 3) && (!mild || d.spice < 3), `${d.name} ₹${d.price} ${d.minutes} min`);
  if (most) assert.ok(dishes.length <= most);
};
const example: Step = ["order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian", find({ with: ['spicy'], limits: ['price<300', 'minutes<=30'], without: ['peanut'], always: ['veg'], new: true }), "Here's what fits. Which one would you like?",
  within({ price: 300, minutes: 30, veg: true, without: 'peanut', spicy: true })];
const holds = { price: 299, minutes: 30, taste: 'spicy', diet: 'vegetarian', avoid: ['peanut'] };

test("the brief's own example works to the end", async t => {
  await play(t, [
    example,
    ['the kadai paneer', null, 'Kadai Paneer (Special) is on your order. Your order is ₹228 and takes about 18 minutes. Say yes to place it.', ({ limits, bill }) => { assert.deepEqual(limits, holds); assert.deepEqual(bill, ['1 Kadai Paneer (Special)']); }],
    // "Less spicy" changes the spice and nothing else. The dish that goes doesn't count for the price.
    ['swap the paneer for something less spicy', change({ do: 'swap', line: 'B1', rest: 'something less spicy' }), /^Here's what fits, least spicy first\./, said => {
      assert.deepEqual({ ...said.limits, taste: 'spicy' }, holds);
      assert.equal(said.limits.taste, null);
      for (const d of said.dishes) assert.ok(d.price < 300 && d.minutes <= 30 && d.mark === 'veg' && d.spice < 3, d.name);
      // It was the only dish on the order, so any restaurant in the city will do.
      assert.ok(new Set(said.dishes.map(d => d.kitchen)).size > 1);
      assert.ok(said.swap, 'the page knows which dish makes way');
    }],
    ['the first one', null, 'Your order now has Jeera Rice instead. Your order is ₹272 and takes about 15 minutes. Say yes to place it.', ({ limits }) => assert.deepEqual([limits.price, limits.minutes, limits.diet], [299, 30, 'vegetarian'])],
    ['make it 10', null, "That would make ₹2,720, which is ₹2,420 over your limit, so I haven't changed your order. Shall I add it anyway?", ({ asks, bill }) => { assert.deepEqual(asks, ['Add anyway', 'Show cheaper ones']); assert.deepEqual(bill, ['1 Jeera Rice']); }],
    // Only this lets go of the price. Everything else still holds.
    ['Add anyway', null, /^That's 10 Jeera Rice now\. Your order is ₹2,720/, ({ limits }) => assert.deepEqual([limits.price, limits.minutes, limits.diet, limits.avoid], [null, 30, 'vegetarian', ['peanut']])],
  ]);
});

test('what they asked for holds for a new wish, for more dishes and for what goes with it', async t => {
  await play(t, [
    example,
    ['show me some dosa', find({ with: ['dosa'], new: true }), /^The quickest spicy dosa that's open now takes \d+ minutes, and your limit is 30\.$/, ({ limits, dishes }) => {
      assert.deepEqual(limits, holds);
      assert.ok(dishes.length > 0 && dishes.every(d => d.minutes > 30), 'the closest are there, with their lids closed');
    }],
    ['my sister fancies north indian tonight', find({ with: ['north indian'], new: true }), undefined, said => {
      // The model hears what holds, and nobody relies on it to say that again.
      assert.deepEqual([said.asked[0]!.kept, said.asked[0]!.last], [{ with: ['spicy'], limits: ['price<300', 'minutes<=30'], without: ['peanut'], always: 'veg' }, { with: ['dosa'] }]);
      assert.deepEqual(said.limits, holds); within({ price: 300, minutes: 30, veg: true, without: 'peanut', spicy: true })(said); }],
    ['kadai paneer special', null, /^Kadai Paneer \(Special\) is on your order\./],
    // ₹228 is on the order, so nothing from the same kitchen fits next to it, and Genie says which limit that is.
    ['what goes with it?', null, /^The closest spicy dish is .+, but it brings your order ₹\d+ over your limit\.$/, ({ limits, dishes }) => { assert.deepEqual(limits, holds); assert.ok(dishes.length > 0 && dishes.every(d => d.price + 228 >= 300)); }],
    ['add a dal makhani', null, /^The closest is Dal Makhani.* from Masala Kitchen 17\. Dal Makhani.* isn't spicy, and you asked for something spicy, and that would make ₹\d+, which is ₹\d+ over your limit, so I haven't changed your order\. Shall I add it anyway\?$/, ({ asks, bill }) => {
      assert.deepEqual(asks, ['Add anyway', 'Show what fits']);
      assert.deepEqual(bill, ['1 Kadai Paneer (Special)']);
    }],
    // Nobody makes a hot dessert. The spice rests meanwhile, and the rest of it holds.
    ['something sweet', null, undefined, said => { assert.deepEqual(said.limits, { ...holds, taste: 'sweet' }); within({ price: 300, minutes: 30, veg: true, without: 'peanut' })(said); assert.ok(said.dishes.every(d => d.cuisine === 'Desserts')); }],
    ['something from the street', find({ with: ['street food'], new: true }), undefined, ({ limits }) => assert.deepEqual(limits, holds)],
  ]);
});

test('a limit goes when they say so, when they press "Add anyway", or with a new order', async t => {
  await play(t, [
    example,
    ['any price is fine', null, undefined, ({ limits }) => assert.deepEqual(limits, { ...holds, price: null })],
    ['no hurry', null, undefined, ({ limits }) => assert.deepEqual(limits, { ...holds, price: null, minutes: null })],
    ['any spice is fine', null, undefined, ({ limits }) => assert.deepEqual(limits, { ...holds, price: null, minutes: null, taste: null })],
    ['under 200 then', find({ limits: ['price<200'] }), undefined, ({ limits }) => assert.deepEqual(limits, { ...holds, price: 199, minutes: null, taste: null })],
    ['up to 400', find({ limits: ['price<=400'] }), undefined, ({ limits }) => assert.equal(limits.price, 400)],
    ['the first one', null, /is on your order/],
    ['yes', null, /^Your order is placed\./, ({ limits }) => assert.deepEqual(limits, { price: null, minutes: null, taste: null, diet: 'vegetarian', avoid: ['peanut'] }, 'how they eat is about them')],
  ]);
  // "Something veg" is no diet for good. Asking for chicken ends it, and until then it holds.
  await play(t, [
    ['something veg under 300', find({ with: ['veg'], limits: ['price<300'], new: true }), undefined, ({ limits }) => assert.deepEqual([limits.diet, limits.price], ['vegetarian', 299])],
    ['biryani', null, undefined, ({ limits, dishes }) => { assert.equal(limits.diet, 'vegetarian'); assert.ok(dishes.every(d => d.mark === 'veg' || d.price > 299)); }],
    ['butter chicken', null, undefined, ({ limits, dishes }) => { assert.deepEqual([limits.diet, limits.price], ['any', 299]); assert.ok(dishes.some(d => d.price < 300)); }],
    ['the first one', null, /is on your order/],
    ['start a new order', null, /^Your order still has Butter Chicken.*\. Shall I take it off and start a new one\?$/, ({ limits }) => assert.deepEqual(limits, { price: null, minutes: null, taste: null, diet: 'any', avoid: [] })],
    ['yes', null, /It's empty now\.$/, ({ bill }) => assert.deepEqual(bill, [])],
    ['new order', null, /^Let's start over/],
  ]);
  // "I'm vegetarian" is, and chicken doesn't change that.
  await play(t, [["I'm vegetarian", null, undefined, ({ limits }) => assert.equal(limits.diet, 'vegetarian')], ['butter chicken', null, /^No butter chicken that's open now is vegetarian/, ({ limits }) => assert.equal(limits.diet, 'vegetarian')]]);
});

test('the rupees over a limit count from the number they typed, and exactly that number is not under it', async t => {
  const rolls = find({ with: ['spicy'], limits: ['price<286'], new: true });
  await play(t, [
    ['spicy food under 286', rolls],
    ['add butter chicken special', change({ do: 'add' }), undefined, ({ bill, dishes }) => { assert.deepEqual(bill, []); assert.ok(dishes.length); }],
  ]);
  await play(t, [
    ['something spicy under 300', find({ with: ['spicy'], limits: ['price<300'], new: true })],
    ['chicken kathi roll', null, /^Chicken Kathi Roll.* is on your order\. Your order is ₹136/],
    ['make it 3', null, "That would make ₹408, which is ₹108 over your limit, so I haven't changed your order. Shall I add it anyway?"],
  ]);
  await play(t, [
    ['something spicy under 272', find({ with: ['spicy'], limits: ['price<272'], new: true })],
    ['chicken kathi roll', null, /^Chicken Kathi Roll.* is on your order\. Your order is ₹136/],
    ['make it 2', null, "That would make exactly ₹272, and you want to pay less, so I haven't changed your order. Shall I add it anyway?"],
    ['yes', null, /^That's 2 Chicken Kathi Roll now\. Your order is ₹272/, ({ limits }) => assert.equal(limits.price, null)],
  ]);
  // "Up to" is another word than "under".
  await play(t, [['something spicy up to 272', find({ with: ['spicy'], limits: ['price<=272'], new: true })], ['chicken kathi roll', null], ['make it 2', null, /^That's 2 Chicken Kathi Roll now\. Your order is ₹272/]]);
});

test('a dish that takes too long is asked about, and "Add anyway" lets go of the time and nothing else', async t => {
  await play(t, [
    ['spicy food under 300 in 20 minutes', find({ with: ['spicy'], limits: ['price<300', 'minutes<=20'], new: true })],
    ['add butter chicken', change({ do: 'add' }), /^The closest is Butter Chicken.* from .+\. That would take \d+ minutes, which is \d+ more than your limit, so I haven't changed your order\. Shall I add it anyway\?$/, ({ asks, bill }) => { assert.deepEqual([asks, bill], [['Add anyway', 'Show what fits'], []]); }],
    ['Add anyway', null, /^Butter Chicken.* is on your order\./, ({ limits }) => assert.deepEqual([limits.price, limits.minutes, limits.taste], [299, null, 'spicy'])],
  ]);
  await play(t, [
    ['spicy food under 300 in 20 minutes', find({ with: ['spicy'], limits: ['price<300', 'minutes<=20'], new: true })],
    ['add butter chicken', change({ do: 'add' }), /Shall I add it anyway\?$/],
    ['Show what fits', null, undefined, said => { assert.deepEqual([said.limits.price, said.limits.minutes], [299, 20]); within({ price: 300, minutes: 20 })(said); }],
  ]);
});

test('a number that they say with food on the order is for the next dish, and it stays as well', async t => {
  await play(t, [
    ['butter chicken', null], ['the first one', null, /Your order is ₹286/],
    ['something sweet under 150', find({ with: ['sweet'], limits: ['price<150'], new: true }), undefined, ({ limits, topic, dishes }) => { assert.deepEqual([limits.price, topic.ranges?.total_inr], [null, { under: 150 }]); assert.ok(dishes.some(d => d.price < 150)); }],
    ['show me some rice', find({ with: ['rice'], new: true }), undefined, ({ topic }) => assert.deepEqual(topic.ranges?.total_inr, { under: 150 })],
    ['any price', null, undefined, ({ topic }) => assert.equal(topic.ranges?.total_inr, undefined)],
  ]);
  // Twenty minutes can't be about a curry that takes 28 and is on the order already.
  await play(t, [
    ['butter chicken', null], ['the first one', null, /takes about 28 minutes/],
    ['something in 20 minutes', find({ limits: ['minutes<=20'], new: true }), undefined, ({ limits, topic, dishes }) => { assert.deepEqual([limits.minutes, topic.ranges?.eta_minutes], [null, { at_most: 20 }]); assert.ok(dishes.some(d => d.minutes <= 20)); }],
  ]);
});

test('after "Which one would you like?" the name of a dish on the table is an answer', async t => {
  await play(t, [
    example,
    // Two of them are pav bhaji, so Genie asks between those, with what tells them apart.
    ['pav bhaji', null, 'Which one do you mean: Pav Bhaji (Special) for ₹114 in 24 minutes or Pav Bhaji for ₹143 in 30 minutes?', ({ asks, table }) => { assert.deepEqual(asks, ['Pav Bhaji (Special), ₹114, 24 min', 'Pav Bhaji, ₹143, 30 min']); assert.equal(table, null); }],
    ['Pav Bhaji, ₹143, 30 min', null, /^Pav Bhaji is on your order\. Your order is ₹143/],
  ]);
  for (const [text, bill] of [['two pani puri', '2 Pani Puri (Special)'], ["I'd like the chole bhature please", '1 Chole Bhature (Special)'], ['the one for 143 from Green Cafe 77', '1 Pani Puri (Special)'], ["I'll take the cheapest one", '1 Pav Bhaji (Special)'], ['sabse sasta wala ek add kar do', '1 Pav Bhaji (Special)'], ['Kadai Paneer!', '1 Kadai Paneer (Special)']] as const) {
    await play(t, [example, [text, null, undefined, said => assert.deepEqual(said.bill, [bill], text)]]);
  }
  // None of these is on the table, so Genie looks for it, within everything they asked for.
  for (const text of ['the masala dosa', 'chilli paneer', 'vada pav']) await play(t, [example, [text, null, undefined, ({ limits, bill, topic }) => { assert.deepEqual([limits, bill], [holds, []]); assert.equal(topic.with?.length, 1); }]]);
  // Another wish is no answer, whatever is on the table.
  await play(t, [example, ['the cheapest one', find({ sort: 'least price' }), undefined, ({ bill, topic }) => assert.deepEqual([bill, topic.sort_by], [[], 'total_inr'])]]);
  for (const [text, search] of [['show me paneer dishes', { with: ['paneer'] }], ['something with paneer', { with: ['paneer'] }]] as const) await play(t, [example, [text, find({ ...search, new: true }), undefined, ({ bill, table }) => { assert.deepEqual(bill, []); assert.ok(table); }]]);
});
