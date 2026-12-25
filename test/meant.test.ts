import { test } from 'node:test';
import assert from 'node:assert/strict';
import { which } from '../src/genie/change.ts';
import { certainly } from '../src/genie/exact.ts';
import { kitchenWishes, termsIn } from '../src/genie/heard.ts';
import { settledAlready, wholeOf } from '../src/genie/meant.ts';
import type { Provider } from '../src/genie/provider.ts';
import { talk } from './table-helpers.ts';

// A model picks the wrong call now and then. These are calls that a real one has made, or some just like them. Where the words of the
// customer leave no doubt, they get the right answer all the same, and nothing is ordered or changed that they haven't asked for.

type Call = { name: string; args: object };
const find = (args: object = {}): Call => ({ name: 'find', args });
const look = (args: object = {}): Call => ({ name: 'look', args });
const change = (what: string, args: object = {}): Call => ({ name: 'change', args: { do: what, ...args } });
const said = (about: string): Call => ({ name: 'talk', args: { about } });

/** A conversation with a model that sends exactly these calls, in this order. */
async function guided(t: Parameters<typeof talk>[0]) {
  let calls: Call[] = [];
  const provider: Provider = { label: 'Offline', async propose() {
    const call = calls.shift();
    if (!call) throw new Error('Nobody answers.');
    return structuredClone(call) as { name: string; args: Record<string, unknown> };
  } };
  const page = await talk(t, { provider });
  return { ...page, say: (text: string, ...sent: Call[]) => { calls = sent; return page.say(text); } };
}

test('a question about Genie gets an answer about Genie, and somebody hungry gets food', async t => {
  const { say } = await guided(t);
  for (const text of ['Could you guide me around?', 'Explain your features', 'what all can you do for me?']) assert.match((await say(text)).says, /^Hi! .*I can find dishes, read their labels/, text);
  assert.match((await say('Namaste, kaise madad karoge?')).says, /^Namaste! .*dishes dhoondta hoon/);
  for (const text of ['I feel peckish', 'bahut bhookh lagi hai', 'Craving something comforting']) assert.ok((await say(text, said('other'))).table!.dishes.length > 20, text);
  for (const text of ["I'm not hungry", 'Who won the match?']) {
    const { says, table } = await say(text, said('other'));
    assert.deepEqual([/^I can only help with food and your orders\./.test(says), table], [true, null], text);
  }
});

test('"when does it open?" gets a time, whatever a model puts in the place of one', async t => {
  const { say } = await guided(t);
  const kitchens = (more: object) => look({ at: ['kitchens'], ...more });
  for (const [text, call, says] of [
    ['Earliest opening please', kitchens({ sort: 'least open_at' }), /^The first kitchen in Pune opens at \d+:\d\d am\./],
    ['What time do places start serving?', kitchens({ about: ['hours'] }), /^The first kitchen in Pune opens at \d+:\d\d am\./],
    ['When will service begin tomorrow at breakfast?', kitchens({ about: ['hours'], rest: 'service begin tomorrow at breakfast' }), /^The first kitchen in Pune opens tomorrow at \d+:\d\d am\.$/],
    ['Kal kitne baje khulega?', kitchens({ open_at: '??' }), /^Pune mein pehla kitchen kal \d+:\d\d am par khulega\.$/],
  ] as [string, Call, RegExp][]) assert.match((await say(text, call)).says, says, text);
});

test('twice as much is twice what they have, and a number of plates is that number', async t => {
  const { say } = await guided(t);
  await say('gulab jamun');
  assert.deepEqual((await say('add the first one')).bill, ['1 Gulab Jamun (Regular)']);
  assert.deepEqual((await say('Double my portion please', change('add', { dish: 'S1', count: 2 }))).bill, ['2 Gulab Jamun (Regular)']);
  assert.deepEqual((await say('Double my portion please', change('set', { line: 'B1', count: 2 }))).bill, ['4 Gulab Jamun (Regular)']);
  assert.deepEqual((await say('Quantity do plates kar do', change('more', { line: 'B1', count: 2 }))).bill, ['2 Gulab Jamun (Regular)']);
  assert.deepEqual((await say('add two more', change('more', { line: 'B1', count: 2 }))).bill, ['4 Gulab Jamun (Regular)']);
});

test('only a clear yes orders. A question or a yes with a condition shows the price and the time again', async t => {
  const { say } = await guided(t);
  await say('gulab jamun');
  await say('add the first one');
  for (const [text, call] of [['Should I go ahead?', change('order')], ['Yes, but only if the total stays the same.', change('order')], ['Proceed only if it arrives early', said('other')], ['go ahead if it is hot', change('order')]] as [string, Call][]) {
    const { says, orders, bill } = await say(text, call);
    assert.match(says, /^Your order is ₹[\d,]+ and takes about \d+ minutes\. Say yes to place it\.$/, text);
    assert.deepEqual([orders.length, bill.length], [0, 1], text);
  }
  const { orders, bill } = await say('yes');
  assert.deepEqual([orders.length, bill.length], [1, 0]);
});

test('an allergy counts from the moment they name it, also at the end of a question', async t => {
  const { say } = await guided(t);
  await say('gulab jamun');
  const { says, limits } = await say('Does the first contain milk? I have an allergy.');
  assert.match(says, /^Gulab Jamun has dairy on its label\. I'll leave out dairy in this chat\./);
  assert.deepEqual(limits.avoid, ['dairy']);
});

test('a word of its own name is enough to point at a dish', () => {
  const row = (dish_id: string, dish_name: string) => ({ dish_id, dish_name, allergens: [], veg_type: 'veg', jain_friendly: false }) as unknown as Parameters<typeof which>[1][number];
  const rows = [row('B', 'Palak Bowl'), row('A', 'Steamed Idli')];
  for (const [text, id] of [['Please include the steamed item in my basket.', 'A'], ['add the steamed one', 'A'], ['put the bowl in my cart', 'B']] as const) assert.equal(which(text, rows).one?.dish_id, id, text);
  assert.equal(which('add the green item', rows).one, undefined);
});

test('nobody is told that something was left out when it was not', () => {
  // The model puts words aside that are the question itself, or that ask for nothing.
  for (const [text, rest] of [['When will service begin tomorrow at breakfast?', 'service begin tomorrow at breakfast'], ['price of 1st vs 2nd one', 'price of 1st vs 2nd one'], ['any kitchen is fine actually', 'any kitchen is fine actualy']] as const) assert.ok(wholeOf(text, rest), rest);
  for (const rest of ['dinner', 'for tonight', 'tasty']) assert.ok(settledAlready(rest, {}), rest);
  assert.ok(settledAlready('nearest kitchen', { sort_by: 'distance_km', sort_order: 'asc' }));
  // A second wish is one, and it is said.
  for (const [text, rest] of [['swap it for the first, then show me sweets', 'show me sweets'], ['paneer under 300 and where is my order', 'where is my order']] as const) assert.ok(!wholeOf(text, rest), rest);
  for (const rest of ['show me sweets', 'without nuts', 'under 200', 'a coke', 'from Dosa Point 12']) assert.ok(!settledAlready(rest, { with: ['paneer'] }), rest);
});

test('a choice of two is said once, and in words that make sense', async t => {
  const { say } = await guided(t);
  const { says } = await say('I want a treat but can’t decide what I fancy.', { name: 'ask', args: { one: { any: ['dessert', 'sweet'] }, two: { any: ['snack', 'dosa'] } } });
  assert.equal(says, 'Did you mean something sweet, or street food or dosa?');
  assert.match((await say('something crispy and fresh', find({ with: ['crispy', 'fresh'] }))).says, /^The menu doesn't say which dishes are crispy or fresh\./);
});

test('"which of these" stays with the dishes on the table', async t => {
  const { say } = await guided(t);
  await say('north indian');
  const { says, table } = await say('Which of these is the cheapest?', find({ any: ['north indian'], sort: 'least price' }));
  assert.equal(table, null);
  assert.match(says, /cheapest/);
  // Something new is no question about them.
  assert.ok((await say('something south indian', find({ with: ['south indian'] }))).table!.dishes.length > 0);
});

test('whoever leaves something behind does not get it, whatever words they use for it', () => {
  const wants = (text: string, said: string) => termsIn(text).find(term => term.said === said)?.wants;
  for (const [text, gone] of [["Forget the dosa, I'd rather have idli", 'dosa'], ['chinese rehne do, street food dikhao', 'chinese'], ['dosa ki jagah idli dikhao', 'dosa'], ['idli instead of dosa', 'dosa'], ['biryani chhodo, noodles dikhao', 'biryani']] as const) assert.equal(wants(text, gone), false, text);
  // Letting go of a limit is no wish to leave the food out.
  assert.notEqual(wants('forget the gluten limit', 'gluten'), false);
  for (const [text, kept] of [["Forget the dosa, I'd rather have idli", 'idli'], ["don't forget the raita", 'raita']] as const) assert.equal(wants(text, kept), true, text);
  // The same for a kitchen.
  const from = (text: string) => kitchenWishes(text).map(kitchen => kitchen.wants).join();
  for (const text of ['Same thing from anywhere but Chaat Point 23', 'any kitchen but Chaat Point 23', 'Chaat Point 23 ko chhod kar kuch bhi', 'Chaat Point 23 ke alawa kahin se bhi', 'not from Chaat Point 23', 'apart from Chaat Point 23']) assert.equal(from(text), 'false', text);
  for (const text of ['something from Chaat Point 23', 'Chaat Point 23 ka khana', 'nothing spicy, from Chaat Point 23']) assert.equal(from(text), 'true', text);
});

test('"costs less" is cheaper, and "costs less than 200" is a limit', () => {
  const sort = (text: string) => termsIn(text).find(term => term.sort)?.sort;
  for (const text of ['Do you have anything that costs less?', 'something less expensive', 'at a lower price']) assert.deepEqual(sort(text), { by: 'total_inr', down: false }, text);
  assert.deepEqual(sort('is there anything that takes less time'), { by: 'eta_minutes', down: false });
  assert.equal(sort('does any of these cost less than 200'), undefined);
});

test('"I don\'t mind" lifts a limit, whatever it is about', () => {
  const lifts = (text: string) => { const certain = certainly(text, {}, { affirmative: false, clear: false }); return certain?.by === 'sure' && certain.sure.does === 'widen' ? certain.sure : null; };
  for (const [text, what] of [["I don't mind how spicy it is", 'taste'], ['mirch se koi farak nahi padta', 'taste'], ["I don't care how much it costs", 'price'], ['whatever it costs', 'price'], ['paise ki chinta nahi', 'price'],
    ["I don't mind waiting", 'minutes'], ['no matter how long it takes', 'minutes']] as const) assert.equal(lifts(text)?.[what], true, text);
  for (const text of ['how much does it cost?', 'how long does it take?', 'I do mind the price']) assert.equal(lifts(text), null, text);
});

test('a question about two dishes is no choice between two searches, and "sort them" is no question', async t => {
  const { say } = await guided(t);
  await say('paneer');
  const compared = await say('Is the first one spicier than the second?', { name: 'ask', args: { one: { with: ['spicy'] }, two: { without: ['spicy'] } } });
  assert.deepEqual([compared.table, compared.asks], [null, []]);
  assert.match(compared.says, /spic/);
  const sorted = await say('sort dem by rating pls', look({ at: ['table'], sort: 'most rating' }));
  const ratings = sorted.table!.dishes.slice(0, 6).map(dish => dish.rating);
  assert.deepEqual(ratings, ratings.toSorted((a, b) => b - a));
  assert.ok(sorted.topic.with?.includes('paneer'));
  // "Which of these is rated best?" stays a question.
  assert.equal((await say('Which of these is rated best?', look({ at: ['table'], sort: 'most rating' }))).table, null);
});

test('a follow-up keeps what they were looking at, and one side of a limit gives way to the other', async t => {
  const { say } = await guided(t);
  await say('spicy paneer', find({ with: ['spicy', 'paneer'] }));
  const milder = await say('itna teekha nahi, thoda halka', find({ with: ['spicy', 'paneer', 'mild'] }));
  assert.ok(milder.table!.dishes.slice(0, 6).every(dish => dish.spice < 3 && /paneer/i.test(dish.name)), milder.says);
  const cheaper = await say('Do you have anything that costs less?', find({ sort: 'least price' }));
  assert.ok(cheaper.table!.dishes.slice(0, 6).every(dish => /paneer/i.test(dish.name)), cheaper.says);
  // Another size is another dish, whatever change a model makes of it. Nothing lands on the order before they have seen it.
  for (const call of [change('set', { dish: 'paneer', count: 1 }), change('add', { dish: 'S2', count: 1 }), change('add', { dish: 'S1' })]) {
    const large = await say('Can I get that in large?', call);
    assert.ok(large.table!.dishes.slice(0, 2).every(dish => /paneer.*\(Large\)/i.test(dish.name)), large.says);
    assert.deepEqual(large.bill, []);
  }
  const sooner = await say('Is there one that comes sooner?', look({ at: ['table'], sort: 'least minutes' }));
  const minutes = sooner.table!.dishes.slice(0, 6).map(dish => dish.minutes);
  assert.deepEqual(minutes, minutes.toSorted((a, b) => a - b));
  // A dish that isn't on the table is looked for.
  const dosa = await say('aur dosa mein kya hai?', look({ at: ['table'], with: ['dosa'] }));
  assert.ok(dosa.table!.dishes.slice(0, 6).every(dish => /dosa/i.test(dish.name)), dosa.says);
});

test('the hottest dish comes first, and "which restaurants are open" names restaurants', async t => {
  const { say } = await guided(t);
  const hot = await say('What is your hottest dish?', find({ with: ['spicy'] }));
  assert.equal(hot.table!.dishes[0]!.spice, 5);
  const open = await say('wich restaurants are open at 1 am', find({ open_at: '01:00' }));
  assert.equal(open.table, null);
  assert.match(open.says, /open/);
  assert.ok((await say('what can I get at 1 am', find({ open_at: '01:00' }))).table);
});
