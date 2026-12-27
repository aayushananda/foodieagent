import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answer, change, find, look, play, say, type Said, type Step } from './play.ts';

// The third set of whole orders, on 27 December 2026, was 39 of 40 by its script. Somebody who reads it finds more: a price that was read as
// 228 portions, "something cheaper" with the same dish in it, and "other options?" with the same six. Every one of them has its cause here.

const noodles: Step = ['mild chinese food up to 300', find({ with: ['mild', 'chinese'], limits: ['price<=300'], new: true }), /^Here's what fits/];
const paneer: Step = ['paneer under 400', find({ with: ['paneer'], limits: ['price<400'], new: true }), /^Here's what fits/];
const which = /^Which one do you mean: Chilli Paneer for ₹341 in 21 minutes, Chilli Paneer \(Special\) for ₹341 in 23 minutes or Chilli Paneer \(Large\) for ₹286 in 33 minutes\?$/;
const ids = ({ dishes }: Said) => dishes.map(d => d.id);

test('the price next to a name says which one, and never how many', async t => {
  for (const text of ['the hakka noodles for 228 rupees', '228 wala veg hakka noodles', 'I will have the veg hakka noodles at 228', 'veg hakka noodles, the 25 minute one']) {
    await play(t, [noodles, [text, null, /^Veg Hakka Noodles (?:is on your order\. Your order is ₹228|order mein add ho gaya\. Aapka order ₹228)/, ({ bill }) => assert.deepEqual(bill, ['1 Veg Hakka Noodles'], text)]]);
  }
  await play(t, [['chinese food up to 900', find({ with: ['chinese'], limits: ['price<=900'], new: true })], ['two egg fried rice for 228 rupees', null, /^2 Egg Fried Rice are on your order\. Your order is ₹456 /, ({ bill }) => assert.deepEqual(bill, ['2 Egg Fried Rice'])]]);
});

test('something cheaper or quicker in its place shows only what is, and is no limit afterwards', async t => {
  const start: Step[] = [['something spicy under 300 within 45 minutes', find({ with: ['spicy'], limits: ['price<300', 'minutes<=45'], new: true })], ['the butter chicken', null, /^Butter Chicken \(Special\) is on your order/]];
  const cheaper = (said: Said) => { assert.ok(said.dishes.length > 1); for (const d of said.dishes) assert.ok(d.price < 286 && d.minutes <= 45 && d.spice > 2, `${d.name} ₹${d.price}`); assert.equal(said.limits.price, 299); assert.deepEqual(said.bill, ['1 Butter Chicken (Special)']); };
  for (const [text, plan] of [['I want another dish instead, something less expensive', find({ limits: ['price<286'], new: true })], ['iski jagah kuch sasta dikhao', null], ['show me something cheaper to replace it', null]] as const) await play(t, [...start, [text, plan, undefined, cheaper]]);
  await play(t, [...start, ['something quicker in its place', null, undefined, ({ dishes, limits }) => { assert.ok(dishes.length > 0 && dishes.every(d => d.minutes < 28)); assert.equal(limits.minutes, 45); }],
    // They keep what they have, and look for something else. It only has to keep to their own limits.
    ['show me something with chicken', find({ with: ['chicken'], new: true }), undefined, ({ limits }) => assert.deepEqual([limits.price, limits.minutes], [299, 45])]]);
});

test('after a dish is taken, the next wish is about another one, even when a model still has the first in it', async t => {
  await play(t, [['chocolate dessert under 300', find({ with: ['chocolate', 'sweet'], limits: ['price<300'], new: true })], ['the first one', null, /is on your order/],
    ['ok, and now something spicy', find({ with: ['chocolate', 'spicy'] }), "Here's what fits. Which one would you like?", ({ dishes, limits }) => { assert.ok(dishes.length > 1 && dishes.every(d => d.spice > 2)); assert.equal(limits.price, 299); }]]);
  await play(t, [paneer, ['the kadai paneer', null, /on your order|^Which one/], ['the first one', null], ['rice bhi dikhao', find({ with: ['paneer', 'rice'] }), undefined, ({ names }) => assert.ok(names.length > 0 && names.every(name => /Rice|Biryani|Khichdi/.test(name)), names.join())]]);
});

test('"make it vegetarian" keeps the Chinese food, and other options are others', async t => {
  const chinese: Step = ['chinese food under 500', find({ with: ['chinese'], limits: ['price<500'], new: true })];
  const veg = ({ dishes, limits }: Said) => { assert.ok(dishes.length > 1 && dishes.every(d => d.cuisine === 'Chinese' && d.mark === 'veg'), dishes.map(d => d.name).join()); assert.equal(limits.price, 499); };
  for (const [text, args] of [['make it veg', { with: ['veg'], new: true }], ['vegetarian please', { always: ['veg'], new: true }], ['but it should be vegetarian', { with: ['veg'] }]] as const) await play(t, [chinese, [text, find(args), undefined, veg]]);
  await play(t, [chinese, ['thoda spicy', find({ with: ['spicy'], new: true }), undefined, ({ dishes }) => assert.ok(dishes.length > 1 && dishes.every(d => d.cuisine === 'Chinese' && d.spice > 2))]]);
  // Butter chicken can't be vegetarian, so then it is a wish of its own.
  await play(t, [['butter chicken', null], ['something vegetarian', find({ with: ['veg'], new: true }), undefined, ({ dishes }) => assert.ok(dishes.length > 1 && dishes.every(d => d.mark === 'veg'))]]);
  for (const text of ['any other options?', 'I do not like these, show others', 'kuch aur dikhao']) {
    let first: string[] = [];
    await play(t, [[chinese[0], chinese[1], undefined, (said: Said) => { first = ids(said); }], [text, null, undefined, said => { assert.ok(said.dishes.length > 1 && ids(said).every(id => !first.includes(id)), text); assert.ok(said.dishes.every(d => d.cuisine === 'Chinese' && d.price < 500), text); }]]);
  }
});

test('a question about how soon it comes says how long they would wait, and one about a single dish does not', async t => {
  const veg: Step = ['veg food under 300', find({ with: ['veg'], limits: ['price<300'], new: true })];
  const soon = look({ at: ['table'], limits: ['minutes<=40'] });
  for (const text of ['will these get here in 40 minutes?', '40 minute mein aa jayega?']) {
    await play(t, [veg, [text, soon, /within 40 minutes|40 minute ke andar/, ({ limits, table }) => { assert.equal(table, null); assert.deepEqual([limits.price, limits.minutes], [299, 40]); }],
      ['show me more', null, undefined, ({ dishes }) => assert.ok(dishes.length > 1 && dishes.every(d => d.minutes <= 40 && d.price < 300))]]);
  }
  await play(t, [veg, ['does the second one come in 20 minutes?', look({ at: ['S2'], limits: ['minutes<=20'] }), /^No, /, ({ limits }) => assert.equal(limits.minutes, null)]]);
  await play(t, [['gulab jamun', null], ['the first one', null], ["I don't want it any more", change({ do: 'remove', line: 'B1' }), /off your order/, ({ bill }) => assert.deepEqual(bill, [])]]);
});

test('"the one that gets here first" is one of these, and words around a name change nothing', async t => {
  const chinese: Step = ['chinese food', null];
  for (const text of ['the one that gets here quickest', 'whichever comes first', 'the one that is cheapest']) {
    let best = '';
    await play(t, [[chinese[0], null, undefined, (said: Said) => { best = [...said.dishes].sort((a, b) => (text.includes('cheap') ? a.price - b.price : a.minutes - b.minutes))[0]!.id; }], [text, null, /is on your order/, ({ cart }) => assert.deepEqual(cart.lines.map(line => line.dish.id), [best], text)]]);
  }
  for (const text of ['hmm, egg fried rice i think', 'well, maybe the egg fried rice', 'uh egg fried rice then', "let's go with egg fried rice yaar"]) await play(t, [chinese, [text, null, /^Egg Fried Rice (?:is on your order|order mein add)/, ({ bill }) => assert.deepEqual(bill, ['1 Egg Fried Rice'], text)]]);
  for (const text of ['egg fried rice sounds good', 'make that egg fried rice', 'could you add the egg fried rice?', 'can I have egg fried rice', 'just the egg fried rice', 'arre egg fried rice de do']) {
    await play(t, [chinese, [text, null, /^Egg Fried Rice (?:is on your order|order mein add)/, ({ bill }) => assert.deepEqual(bill, ['1 Egg Fried Rice'], text)]]);
  }
  // With an allergy, "can I have it?" may well ask whether it's safe, so nothing lands on the order by itself.
  await play(t, [['chinese food, no peanuts', find({ with: ['chinese'], without: ['peanut'], new: true })], ['can I have the egg fried rice?', look({ at: ['S4'], about: ['label'] }), undefined, ({ bill }) => assert.deepEqual(bill, [])]]);
  // Whoever only speaks of a dish hasn't asked for it, also when a model looks for one.
  for (const text of ['I had egg fried rice yesterday', 'I never liked veg manchurian', 'my wife loves chilli paneer']) await play(t, [chinese, [text, find({ with: ['egg fried rice'] }), undefined, ({ bill }) => assert.deepEqual(bill, [], text)]]);
  // A kind of food is a wish, and none of the dishes on the table yet. "The paneer one" is.
  await play(t, [chinese, ['noodles', null, undefined, ({ bill, table, names }) => { assert.deepEqual(bill, []); assert.ok(table && names.length > 1 && names.every(name => name.includes('Noodles'))); }]]);
  for (const text of ['the paneer', 'the paneer one', 'add the paneer']) await play(t, [chinese, [text, null, /^Chilli Paneer is on your order/, ({ bill }) => assert.deepEqual(bill, ['1 Chilli Paneer (Regular)'], text)]]);
  await play(t, [chinese, ['I would prefer noodles', find({ with: ['noodles'], new: true }), undefined, ({ bill, table, names }) => { assert.deepEqual(bill, []); assert.ok(table && names.every(name => name.includes('Noodles'))); }]]);
  await play(t, [chinese, ['show me egg fried rice', null, undefined, ({ bill, table }) => { assert.deepEqual(bill, []); assert.ok(table); }], ['egg fried rice under 200 sounds good', find({ with: ['egg fried rice'], limits: ['price<200'] }), undefined, ({ bill }) => assert.deepEqual(bill, [])]]);
  // "Nice" says nothing about which, so Genie asks. A number of stars from a model changes nothing about that.
  for (const text of ['so tired, just order me something nice', 'long day at work, bring us some good food']) await play(t, [[text, find({ limits: ['rating>=4'], new: true }), /^It's dinner time\. /, ({ asks }) => assert.equal(asks.length, 3)]]);
});

test('while Genie asks which one, a nod is no answer, and a question is about all of those', async t => {
  await play(t, [paneer, ['the chilli paneer', null, which], ['cool', null, which], ['does it have dairy?', null, 'All of these have dairy on their labels.', ({ asks }) => assert.equal(asks.length, 3)],
    ['how spicy is it?', null, /Chilli Paneer 5 of 5, Chilli Paneer \(Special\) 3 of 5, Chilli Paneer \(Large\) 4 of 5/], ['hmm', say({ about: 'other' }), undefined, ({ asks }) => assert.equal(asks.length, 3)],
    // "The first one" is still the first of those, and not the first on the table.
    ['the first one', null, /^Chilli Paneer is on your order\. Your order is ₹341 /]]);
  await play(t, [paneer, ['the chilli paneer', null, which], ['great', answer({ is: 'yes', rest: 'great' }), which], ['what is in it?', look({ unknown: 'what is in it' }), /dairy/]]);
  // Six times the same dish: "it" is every one of them.
  await play(t, [['gulab jamun', null], ['is it vegetarian?', null, 'Yes, all of these are vegetarian.']]);
  await play(t, [paneer, ['add two of the first one', change({ do: 'add', dish: 'S1', count: 2 }), /₹\d+ over your limit/]]);
});

test('"take that back" takes it off, and nobody has to ask the menu what their own limit is', async t => {
  const start: Step[] = [['chinese food under 500', find({ with: ['chinese'], limits: ['price<500'], new: true })], ['egg fried rice', null, /on your order/]];
  await play(t, [...start, ['take that back', change({ do: 'remove', line: 'B1' }), /off your order/, ({ bill }) => assert.deepEqual(bill, [])]]);
  await play(t, [...start, ["what's my limit?", null, 'You asked for something under ₹500. Your order is ₹228, so you have ₹271 left.'], ['kitne paise bache hain?', null, /₹271 bache hain/], ['yes', null, undefined, ({ orders }) => assert.ok(orders.length < 2)]]);
  await play(t, [['chinese food', null], ['what is my budget?', null, "You haven't set any limits."]]);
  await play(t, [['what is my budget?', null, 'Your saved cap is ₹700.']], { budget: 700 });
});

test('"remove it, I would rather have a dosa" is about both, and a price that they all have is said', async t => {
  const start: Step[] = [['healthy food that costs under 400', find({ with: ['healthy'], limits: ['price<400'], new: true })], ['add the second one', null, /^Quinoa Salad is on your order/]];
  const dosas = ({ names, limits }: Said) => { assert.ok(names.length > 0 && names.every(name => name.includes('Dosa')), names.join()); assert.equal(limits.price, 399); };
  // A model says the second part in its own words. The first part is still only about the salad.
  await play(t, [...start, ['remove it, I would rather have a dosa', [change({ do: 'remove', line: 'B1', rest: 'add a dosa' }), change({ do: 'add', dish: 'dosa', cant: 'not on table' })], /^I've taken Quinoa Salad off your order\. .*Here's what fits/, said => { dosas(said); assert.deepEqual(said.bill, []); }]], { city: 'Chennai' });
  await play(t, [...start, ['remove it, I would rather have a dosa', change({ do: 'swap', line: 'B1', rest: 'a dosa' }), /Here's what fits/, said => { dosas(said); assert.ok(said.swap); assert.deepEqual(said.bill, ['1 Quinoa Salad']); }]], { city: 'Chennai' });
  await play(t, [...start, ['take it off, show me biryani', change({ do: 'remove', line: 'B1', rest: 'find biryani' }), /^I've taken Quinoa Salad off your order\./, ({ names }) => assert.ok(names.every(name => name.includes('Biryani')))]], { city: 'Chennai' });
  await play(t, [['no gluten for me, I want to spend up to 350', find({ without: ['gluten'], limits: ['price<=350'], new: true })], ['seafood please', null],
    ['add the least expensive one', null, 'All of these cost ₹319. Which one would you like?', ({ bill }) => assert.deepEqual(bill, [])], ['the second one', null, /is on your order\. Your order is ₹319 /]], { city: 'Chennai' });
});

test('a question that is a wish keeps its limits, and a remark about money or a number is heard as one', async t => {
  // "What can you do" is about Genie, and with a price in it about food.
  await play(t, [['what can you do for 250 rupees in 40 minutes?', find({ limits: ['price<=250', 'minutes<=40'], new: true }), undefined, ({ limits, dishes }) => { assert.deepEqual([limits.price, limits.minutes], [250, 40]); assert.ok(dishes.every(d => d.price <= 250 && d.minutes <= 40)); }],
    // A model that thinks of another time changes nothing about that.
    ['no rolls please', find({ limits: ['price<=250', 'cooking<=40'], new: true, without: ['roll'] }), undefined, ({ limits, dishes }) => { assert.deepEqual([limits.price, limits.minutes], [250, 40]); assert.ok(dishes.length > 0 && dishes.every(d => d.price <= 250 && d.minutes <= 40 && !d.name.includes('Roll'))); }]]);
  await play(t, [['what can you do?', null, /^Hi! Tell me what you feel like eating\./]]);
  const start: Step[] = [['chinese food under 500', find({ with: ['chinese'], limits: ['price<500'], new: true })], ['egg fried rice', null, /on your order/]];
  for (const text of ['do plate', 'two portions please', 'दो प्लेट']) await play(t, [...start, [text, answer({ is: 'yes' }), /^(?:That's|Ab) 2 Egg Fried Rice/, ({ bill, orders }) => assert.deepEqual([bill, orders.length], [['2 Egg Fried Rice'], 0], text)]]);
  await play(t, [...start, ['how much do I have to pay?', null, /It comes to ₹228 /], ['how can I pay?', null, /^You don't pay anything here\./]]);
  await play(t, [...start, ['I have only 300 rupees', find({ limits: ['price<=300'] }), undefined, ({ limits, bill }) => assert.deepEqual([limits.price, bill], [300, ['1 Egg Fried Rice']])], ['I have only 250', find({ limits: ['price<=250'] }), undefined, ({ bill }) => assert.deepEqual(bill, ['1 Egg Fried Rice'])]]);
  await play(t, [...start, ['order now', null, 'Your order is ₹228 and takes about 42 minutes. Say yes to place it.', ({ orders }) => assert.equal(orders.length, 0)]]);
  // The search takes "fries" for the beginning of "fried rice".
  for (const text of ['fries', 'french fries please']) await play(t, [[text, find({ with: ['fries'], new: true }), /^No open kitchen in Pune has french fries right now\./, ({ table }) => assert.ok(!table?.dishes.length)]]);
  await play(t, [['need lunch but no idea what', find({ new: true }), /\?$/, ({ asks }) => assert.equal(asks.length, 3)]]);
});

test('while Genie waits for an answer, a question is a question, and a swap goes on until there is another dish', async t => {
  await play(t, [paneer, ['the chilli paneer', null, which], ['yes', null, which], ['which one comes first', look({ at: ['table'], sort: 'least minutes' }), undefined, ({ bill }) => assert.deepEqual(bill, [])]]);
  await play(t, [paneer, ['the chilli paneer', null, which], ['cancel', null, 'Okay, nothing has changed.']]);
  const start: Step[] = [paneer, ['the kadai paneer', null], ['the first one', null, /on your order/]];
  const swapping: Step = ['swap it for something milder', null, undefined, ({ dishes }) => assert.ok(dishes.every(d => d.spice < 3))];
  await play(t, [...start, swapping,
    // More of them still come in the place of the paneer, so its price doesn't count.
    ['show me more', null, undefined, ({ says, swap, dishes }) => { assert.doesNotMatch(says, /over your limit/); assert.ok(swap && dishes.length > 0 && dishes.every(d => d.spice < 3), says); }], ['the first one', null, /^Your order now has .* instead\./, ({ bill }) => assert.equal(bill.length, 1)]]);
  // Two of them are two, and that is more than they want to pay.
  await play(t, [...start, swapping, ['two of the first', null, /over your limit/, ({ bill }) => assert.deepEqual(bill, ['1 Kadai Paneer (Special)'])]]);
  await play(t, [...start, ['make it two', null, /₹56 over your limit/], ['make it 500', find({ limits: ['price<=500'] }), undefined, ({ says, limits }) => { assert.doesNotMatch(says, /Pick a number/); assert.equal(limits.price, 500); }]]);
});

test('"not as hot" is milder than what they have, and "it" can be the dish that was too expensive', async t => {
  const start: Step[] = [['chinese food under 500', find({ with: ['chinese'], limits: ['price<500'], new: true })], ['the chilli paneer', null, /on your order/]];
  await play(t, [...start, ['swap it for something not as hot', null, undefined, ({ dishes, bill }) => { assert.ok(dishes.length > 0 && dishes[0]!.spice < 5 && dishes.every(d => d.spice < 5), dishes.map(d => d.spice).join()); assert.deepEqual(bill, ['1 Chilli Paneer (Regular)']); }]]);
  await play(t, [['kadai paneer under 500', find({ with: ['kadai paneer'], limits: ['price<500'], new: true })], ['the first one, two portions', change({ do: 'add', dish: 'S1', count: 2 }), /over your limit/], ['what else could we have with it?', null, undefined, ({ says, table }) => { assert.ok(table, says); assert.doesNotMatch(says, /Which dish do you mean/); }]]);
});
