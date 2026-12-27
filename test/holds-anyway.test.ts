import { test } from 'node:test';
import assert from 'node:assert/strict';
import { change, find, look, play, say, type Said, type Step } from './play.ts';

// "The match begins in half an hour and we want to be eating by then": the model took that for an order for later, so the half hour was never
// kept, and two messages later there were dishes on the table that take 42 minutes. A limit in their words holds now, whatever the model makes of
// the message.

const within = (minutes: number) => ({ dishes, limits, cart }: Said) => {
  assert.ok(dishes.length > 0 && dishes.every(d => d.minutes <= minutes), dishes.map(d => d.minutes).join());
  assert.equal(limits.minutes, minutes);
  assert.ok((cart.minutes ?? 0) <= minutes);
};

test('a deadline is kept through the whole conversation, also when the model takes it for an order for later', async t => {
  await play(t, [
    ['The match begins in half an hour and we want to be eating by then', say({ about: 'later' }), /^Here's what fits/, within(30)],
    ['Four plates of number one, the whole gang is here', change({ count: 4, dish: 'S1', do: 'add' }), /^4 .* are on your order/, within(30)],
    ['Two of them would sooner have idli, so change theirs', change({ count: 2, dish: 'idli', do: 'swap', line: 'B1' }), undefined, within(30)],
    ['Have you got a dish that beats all of these?', find({ new: true, sort: 'most rating' }), undefined, within(30)],
  ], { city: 'Chennai' });
});

/** What a model may make of a message when it misses that somebody wants food. */
const misread = (text: string) => [say({ about: 'other' }), say({ about: 'later' }), say({ about: 'help' }), look({ unknown: text })];
const rows: [text: string, holds: (d: Said['dishes'][number]) => boolean][] = [
  ['we leave for the station in 40 minutes, so the food has to come before that', d => d.minutes <= 40],
  ['mehmaan 45 minute mein aa jayenge, khana pehle chahiye', d => d.minutes <= 45],
  ['I found 250 rupees in my jacket, that has to do for lunch', d => d.price <= 250],
  ['aaj 300 se zyada kharch nahi kar sakta', d => d.price <= 300],
  ['my kids are eating with me, so please keep it mild', d => d.spice <= 2],
  ['mujhe aaj bahut teekha khana chahiye', d => d.spice >= 3],
  ['we are all vegetarian in this house', d => d.mark === 'veg'],
  ['ghar mein sab jain hain, khane mein kya hai', d => d.jain],
];
for (const [text, fits] of rows) {
  test(`"${text}" holds, whatever the model makes of it`, async t => {
    for (const plan of misread(text)) {
      const check = ({ dishes }: Said) => assert.ok(dishes.length > 0 && dishes.every(fits), `${JSON.stringify(plan.args)}: ${dishes.map(d => `${d.name} ₹${d.price} ${d.minutes} min ${d.spice} ${d.mark}`).join()}`);
      await play(t, [[text, plan, /^(?:Here's what fits|Yeh sab aapke liye hai)/, check], ['something else please', find({ new: true }), undefined, check]]);
    }
    // Next to an answer about something else, it holds from the next message on.
    await play(t, [[text, say({ about: 'pay' })], ['something else please', find({ new: true }), undefined, ({ dishes }) => assert.ok(dishes.length > 0 && dishes.every(fits), dishes.map(d => d.name).join())]]);
  });
}

const none = { price: null, minutes: null, taste: null, diet: 'any', avoid: [] };
test('words that set no limit get their answer, and set none', async t => {
  const later = "I can only order for right now, not for later.", food = 'I can only help with food and your orders. What would you like to eat?';
  const steps: Step[] = [
    ['order it in an hour', say({ about: 'later' }), later], ['can you place it in 30 minutes?', say({ about: 'later' }), later], ['remind me in an hour', say({ about: 'later' }), later],
    ['you said 30 minutes', say({ about: 'other' }), food], ['the food took 45 minutes last time', say({ about: 'other' }), food], ['my friend owes me 300 rupees', say({ about: 'other' }), food],
    ['my order is 20 minutes late', [say({ about: 'other' }), say({ about: 'other' })], /^I can't help with that/], ['why is everything here so spicy?', say({ about: 'other' }), /\?$/],
    ['is delivery free above 300?', say({ about: 'fee' }), /^The total is only the price of your dishes/],
  ];
  await play(t, steps.map(([text, plan, says]): Step => [text, plan, says, ({ limits, table }) => { assert.deepEqual(limits, none, text); assert.equal(table, null, text); }]));
  await play(t, [['show me something', find({ new: true })], ['add the first one', null], ["go ahead only if it's here in 30 minutes", say({ about: 'other' }), /Say yes to place it\.$/, ({ limits }) => assert.deepEqual(limits, none)]]);
});

test('an answer about something else stands, and the limit next to it holds from then on', async t => {
  await play(t, [
    ["we're vegetarian, and do you take cards?", say({ about: 'pay' }), /^You don't pay anything here/, ({ limits }) => assert.equal(limits.diet, 'vegetarian')],
    ['anything with rice?', null, undefined, ({ dishes }) => assert.ok(dishes.length > 0 && dishes.every(d => d.mark === 'veg'))]]);
  await play(t, [["we're vegetarian, do you deliver to Noida?", say({ about: 'areas' }), /^Twiggy is in /, ({ limits }) => assert.equal(limits.diet, 'vegetarian')]]);
  await play(t, [
    ['send dinner tomorrow at 8, under 300 please', say({ about: 'later' }), 'I can only order for right now, not for tomorrow.', ({ limits }) => assert.equal(limits.price, 299)],
    ['then show me what you have now', find({ new: true }), undefined, ({ dishes }) => assert.ok(dishes.length > 0 && dishes.every(d => d.price < 300))]]);
  // With a dish on the bill, "say yes to place it" was no answer to that.
  await play(t, [['show me something', find({ new: true })], ['add the first one', null], ['I only have 200 rupees with me', say({ about: 'other' }), /^Here's what fits/, ({ dishes, limits }) => { assert.equal(limits.price, 200); assert.ok(dishes.length > 0 && dishes.every(d => d.price <= 200)); }]]);
});

test('how a whole family eats is no passing wish, so it holds when somebody asks for chicken', async t => {
  for (const [text, plan, diet, why] of [
    ['ghar pe sab jain hain, aaj khane ka kya intezaam ho sakta hai?', find({ with: ['jain'], new: true }), 'jain', /^Abhi koi chicken Jain nahi hai, aur aapki limit Jain hai/],
    ['मैं शुद्ध शाकाहारी हूँ, आज रात क्या खाऊँ?', find({ always: ['veg'], new: true }), 'vegetarian', /^Abhi koi chicken vegetarian nahi hai, aur aapki limit vegetarian hai/],
    ['everyone here is vegetarian, what can we get?', find({ with: ['veg'], new: true }), 'vegetarian', /only eat vegetarian food/],
  ] as const) {
    await play(t, [[text, plan, undefined, ({ limits }) => assert.equal(limits.diet, diet, text)], ['chicken, maybe?', find({ with: ['chicken'], new: true }), why, ({ limits }) => assert.equal(limits.diet, diet, text)],
      ['show me everything you have', find({ new: true }), undefined, ({ dishes }) => assert.ok(dishes.length > 0 && dishes.every(d => (diet === 'jain' ? d.jain : d.mark === 'veg')), text)]]);
  }
  await play(t, [['main shakahari nahi hoon, kuch bhi dikhao', find({ new: true }), undefined, ({ limits }) => assert.equal(limits.diet, 'any')]]);
});

test('what no menu knows is still said next to the limit', async t => {
  const under = (price: number) => ({ dishes, limits }: Said) => { assert.equal(limits.price, price); assert.ok(dishes.every(d => d.price <= price)); };
  await play(t, [['sing me a song, and I need dinner under 300', say({ about: 'other', cant: 'sing' }), /^There's no sing here\. Here's what fits/, under(299)]]);
  await play(t, [['my budget is 250. do you have parking?', say({ about: 'other', unknown: 'parking' }), /^The menu doesn't say anything about parking\. Here's what fits/, under(250)]]);
  await play(t, [['how many calories are in a meal under 300?', look({ unknown: 'calories' }), /^The menu doesn't say how many calories a dish has\. Shall I show you something under ₹300 anyway\?/, ({ limits }) => assert.equal(limits.price, 299)]]);
  await play(t, [['it should be here in 10 minutes, right?', say({ about: 'other' }), 'I can only help with food and your orders. What would you like to eat?', ({ limits }) => assert.deepEqual(limits, none)]]);
});
