import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mealAt, ofBefore, speaksOfBefore, unclear, wantsBefore, wantsFood } from '../src/genie/usual.ts';
import { find, look, play, say, type Said } from './play.ts';

// "Get me my usual" got "I can't repeat an order by myself", and "order me some dinner" got "Which dish do you mean?" with nothing on the table.

type App = Parameters<NonNullable<NonNullable<Parameters<typeof play>[2]>['before']>>[0];
/** Orders from before, the oldest first: dishes and how many of each. */
const ordered = (...orders: [dish: string, quantity: number][][]) => async (app: App) => {
  const ids: string[] = [];
  for (const lines of orders) {
    for (const [dish, quantity] of lines) await app.order(dish, quantity);
    const { review } = await app.review();
    ids.push((await app.place(review)).order);
  }
  return ids;
};
const [roll, dabeli, bhaji] = ['D1301', 'D1910', 'D1902'];
const buttons = ({ asks }: Said) => asks;

test('"my usual" is the dish that they order most, and "same as last time" is all of their last order', async t => {
  const before = ordered([[roll, 1]], [[roll, 1]], [['D0412', 1]]);
  for (const text of ['get me my usual', 'my usual please', 'the usual', 'mera usual mangwa do', 'मेरा यूज़ुअल मंगवा दो', 'what I always order']) {
    await play(t, [[text, null, /(?:Your usual is|Aapka usual) .*Chicken Kathi Roll.*₹136/, ({ bill, lead, orders }) => { assert.deepEqual([bill, lead], [['1 Chicken Kathi Roll'], 'bill'], text); assert.equal(orders.length, 3, 'nothing is ordered without a yes'); }],
      ['yes', null, /^(?:Your order is placed|Order ho gaya)\./, ({ orders }) => assert.equal(orders.length, 4)]], { before });
  }
  for (const text of ['same as last time', 'repeat my last order', 'the same thing I had last time', 'pichhla order phir se', 'reorder']) {
    await play(t, [[text, null, /(?:Last time you had|Pichhli baar) .*Kadai Paneer \(Special\)/, ({ bill }) => assert.deepEqual(bill, ['1 Kadai Paneer (Special)'], text)]], { before });
  }
  await play(t, [['my usual, but two', { name: 'talk', args: { about: 'again' } }, /^Your usual is 2 Chicken Kathi Roll/, ({ bill }) => assert.deepEqual(bill, ['2 Chicken Kathi Roll'])]], { before });
  // "What I ordered last time" is no question, although a model only looks it up.
  await play(t, [['what I ordered last time, but two of it', look({ at: ['orders'], rest: 'but two of it' }), /^Last time you had 2 Kadai Paneer \(Special\)/, ({ bill }) => assert.deepEqual(bill, ['2 Kadai Paneer (Special)'])]], { before });
  await play(t, [['what did I order last time?', look({ at: ['orders'] }), undefined, ({ bill }) => assert.deepEqual(bill, [])]], { before });
  // A model hears it in other words, and code finds the order.
  await play(t, [['you know what I like, bring me that thing I always have', say({ about: 'again' }), /^Your usual is Chicken Kathi Roll from Dosa Cafe 53\. It's on your order\. Your order is ₹136 and takes about 37 minutes\. Say yes to place it\.$/]], { before });
});

test('an order that was cancelled is no usual, and nobody else has one', async t => {
  await play(t, [['my usual', null, /^Your usual is Kadai Paneer \(Special\)/]], { before: async app => {
    const ids = await ordered([[roll, 2]], [[roll, 1]], [['D0412', 1]])(app);
    for (const id of ids.slice(0, 2)) await app.call('cancel', { order: id });
  } });
  for (const [text, says] of [['get me my usual', /^You haven't ordered anything yet, so I don't know your usual\. What do you feel like: something spicy, /], ['same as last time', /^You haven't ordered anything yet\. What do you feel like: /]] as const) {
    await play(t, [[text, null, says, said => { assert.equal(buttons(said).length, 3); assert.deepEqual(said.bill, []); }], ['Something spicy', null, /^Here's what fits/, ({ dishes }) => assert.ok(dishes.every(d => d.spice >= 3))]]);
  }
});

test('the usual is checked against what they ask for now, and against today', async t => {
  const before = ordered([[roll, 1]]);
  await play(t, [
    ['something spicy under 100', find({ with: ['spicy'], limits: ['price<100'], new: true })],
    ['my usual', null, "Your usual is Chicken Kathi Roll from Dosa Cafe 53. That would make ₹136, which is ₹36 over your limit, so I haven't changed your order. Shall I add it anyway?", ({ bill }) => assert.deepEqual(bill, [])],
  ], { before });
  // It has egg in it. The closest is the same dish from anybody, and nobody makes it without.
  await play(t, [["I'm allergic to eggs", null], ['my usual', null, /^Your usual is Chicken Kathi Roll from Dosa Cafe 53\. Chicken Kathi Roll has egg, and you avoid it\. /, ({ bill }) => assert.deepEqual(bill, [])]], { before });
  // At night the kitchen is closed.
  await play(t, [['my usual', null, /^Your usual is Chicken Kathi Roll from Dosa Cafe 53\. Dosa Cafe 53 is closed right now\. It opens at 10:00 am\./, ({ bill }) => assert.deepEqual(bill, [])]], { before, at: '2026-12-22T03:00:00+05:30' });
});

test('"order me some dinner" gets one question with three answers, and then dishes', async t => {
  for (const text of ['order me some dinner', "I'm hungry", 'get me some food please', 'I need something to eat']) {
    await play(t, [[text, null, "It's dinner time. Something spicy, something mild, or your usual Chicken Kathi Roll?", said => { assert.deepEqual(buttons(said), ['Something spicy', 'Something mild', 'My usual'], text); assert.equal(said.table, null); }],
      ['Something mild', null, /^Here's what fits/, ({ dishes }) => assert.ok(dishes.length === 6 && dishes.every(d => d.spice < 3))]], { before: ordered([[roll, 1]]) });
  }
  // Without orders from before, the third answer is another taste. Whoever has none of them isn't asked again.
  for (const [text, says] of [['भूख लगी है', /^Dinner ka time hai\. Kuch teekha, kuch kam teekha, ya kuch North Indian\?$/], ['bhai kuch khana mangwa do', /^Dinner ka time hai\./]] as const) {
    await play(t, [[text, null, says, said => assert.equal(buttons(said).length, 3)], ['kuch bhi', null, /^Yeh sab aapke liye hai/, ({ dishes }) => assert.equal(dishes.length, 6)]]);
  }
  await play(t, [['order me some dinner', null, /\?$/], ['I am really hungry', null, /^Here's what fits, best rated first\./], ["I'm hungry", null, /^Here's what fits/]]);
  // The usual can be the answer.
  await play(t, [['dinner please', null, /or your usual Chicken Kathi Roll\?$/], ['my usual', null, /^Your usual is .* Say yes to place it\.$/]], { before: ordered([[roll, 1]]) });
  // A model that finds nothing in it to look for brings the same question, and no six dishes at random.
  await play(t, [['I could eat a horse', find({ new: true }), /^It's dinner time\. /, said => assert.equal(buttons(said).length, 3)]]);
  // The hour in India says what people feel like.
  for (const [at, says] of [['08:30', /^It's breakfast time\. |^Every|open/], ['13:00', /^It's lunch time\. Something spicy, /], ['17:00', /^It's snack time\. Some street food, something sweet, or something spicy\?$/]] as const) await play(t, [['I am hungry', null, says]], { at: `2026-12-21T${at}:00+05:30` });
  // With a price or a dish in it, nothing has to be asked.
  await play(t, [['dinner under 200', find({ limits: ['price<200'], new: true }), /^Here's what fits/, ({ limits }) => assert.equal(limits.price, 199)]]);
});

test('only words about nothing else are taken for these', () => {
  for (const text of ['order me some dinner', 'I am so hungry', 'khana chahiye', 'lunch please', 'can you get me something to eat?']) assert.ok(unclear(text), text);
  for (const text of ['order me a dosa for dinner', 'dinner under 300', 'show me what you have for dinner', 'something spicy to eat', 'I am not hungry', 'what can I eat?', 'cancel my dinner', 'dinner in 20 minutes', 'order']) assert.ok(!unclear(text), text);
  for (const text of ["I'm hungry but I have no idea what to eat", "I don't know what to eat", 'khana chahiye yaar']) assert.ok(wantsFood(text), text);
  for (const text of ["I'm not hungry", "I don't want any dinner", 'no lunch for me today', 'bhook nahi hai', 'we already ate']) assert.ok(!wantsFood(text), text);
  assert.deepEqual(['jo hamesha karta hoon', 'that thing I always have', 'the same as last time'].map(speaksOfBefore), ['usual', 'usual', 'last']);
  assert.deepEqual(['bring what I had the other day', 'what I had last time was great, that again please', 'my last order was bad, so show me other kitchens', 'something different from what I usually get'].map(wantsBefore), ['last', 'last', null, null]);
  // The last one on the table is no order from before.
  assert.deepEqual(['the last one', 'get me the last one, I deserve it', 'my last one please', 'the last one again'].map(speaksOfBefore), [null, null, 'last', 'last']);
  assert.deepEqual(['my usual', 'same as last time', 'where is my last order', 'my usual and a coke', 'cancel my last order', 'show me the usual price', 'what was my last order?', 'same again'].map(ofBefore), ['usual', 'last', null, null, null, null, null, null]);
  assert.deepEqual(['04:10', '07:00', '12:00', '16:30', '20:00', '23:30'].map(time => mealAt(time).en), ["It's late.", "It's breakfast time.", "It's lunch time.", "It's snack time.", "It's dinner time.", "It's late."]);
});
