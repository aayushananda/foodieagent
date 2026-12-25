import { test } from 'node:test';
import assert from 'node:assert/strict';
import { certainly } from '../src/genie/exact.ts';
import { termsIn } from '../src/genie/heard.ts';
import { kitchensIn } from '../src/genie/kitchens.ts';
import { change, find, guided, look, said, type Call } from './guided.ts';

// More calls that miss what the words say: a number, a phrase, an old wish, a kitchen or a budget. Everybody here still gets what
// they have asked for, or one clear question.

type Said = Awaited<ReturnType<Awaited<ReturnType<typeof guided>>['say']>>;
const names = ({ table }: Said) => table!.dishes.slice(0, 6).map(dish => dish.name);
const every = (answer: Said, fits: (dish: NonNullable<Said['table']>['dishes'][number]) => boolean) => {
  assert.ok(answer.table?.dishes.length, answer.says);
  assert.deepEqual(answer.table.dishes.slice(0, 6).filter(dish => !fits(dish)).map(dish => `${dish.name} ₹${dish.price}, ${dish.minutes} min`), [], answer.says);
};

test('a budget is a budget, also when a model calls it a change to the order', async t => {
  const { say } = await guided(t);
  every(await say('Set a spending cap of 350', change('set', { rest: 'spending cap 350' })), dish => dish.price <= 350);
  every(await say('Keep this order within a limit of 300 rupees.', change('review')), dish => dish.price <= 300);
  const quick = await say('keep it under 20 minutes', change('set', { count: 20 }), change('set', { count: 20 }));
  every(quick, dish => dish.minutes < 20 && dish.price <= 300);
  assert.deepEqual(quick.bill, []);
  // A yes with a condition is no budget and no yes.
  await say('add the first one', change('add', { dish: 'S1' }));
  const { orders, says } = await say('order it if it stays under 200 rupees', change('order'));
  assert.deepEqual([orders.length, /Say yes to place it\.$/.test(says)], [0, true], says);
});

test('nobody hears about an hour that they have not named', async t => {
  const { say } = await guided(t);
  assert.match((await say('Subah sabse pehle kitchen kab khulta hai?', look({ at: ['kitchens'], open_at: '08:00' }))).says, /^Pune mein pehla kitchen 10:00 am par khulta hai/);
  // Genie's own "pehla kitchen 10:00 am" is no kitchen's name, and "they" are all of them.
  assert.equal((await say('When do they open tomorrow morning?')).says, 'The first kitchen in Pune opens tomorrow at 10:00 am.');
  assert.match((await say('When will service begin tomorrow at breakfast?', look({ at: ['kitchens'], open_at: 'breakfast' }))).says, /opens tomorrow at 10:00 am\.$/);
  assert.equal((await say('which kitchens are open at 1 am', look({ at: ['kitchens'], open_at: '01:00' }))).says, 'No kitchen in Pune is open at 1 am.');
  assert.match((await say('what can I get at midnight?', find({ open_at: 'midnight' }))).says, /12 am/);
});

test('a number and a unit are no kitchen', () => {
  for (const text of ['pehla kitchen 10:00 am par khulta hai', 'any kitchen 10 pm', 'best kitchen 4 stars', 'which kitchen 3 km away', 'nearest kitchen 4 stars or more', 'the first kitchen 10 am']) assert.deepEqual(kitchensIn(text), [], text);
  assert.deepEqual(kitchensIn('from Masala Kitchen 17 or spice express 89, not Mama House 3 10 pm'), ['Masala Kitchen 17', 'spice express 89', 'Mama House 3']);
});

test('an empty call still finds what they have said', async t => {
  const { say } = await guided(t);
  every(await say('dosa or idli', find()), dish => /dosa|idli/i.test(dish.name));
  every(await say('dosa ya idli dikhao', look({ at: ['menu'] })), dish => /dosa|idli/i.test(dish.name));
  every(await say('something with paneer under 250', look({ at: ['kitchens'] })), dish => /paneer/i.test(dish.name) && dish.price < 250);
  every(await say('something else entirely, over 400 rupees', find()), dish => dish.price > 400);
  every(await say('large or special', said('other')), dish => /\((?:Large|Special)\)/.test(dish.name));
});

test('numbers that got lost, or that a model takes for something else, count the way they were said', async t => {
  const { say } = await guided(t);
  for (const [text, call, fits] of [
    ['1 ghante se kam mein kuch', find({ limits: ['minutes>=60'] }), dish => dish.minutes < 60],
    ['something under 200 rated 4 or more', find({ limits: ['price<200'] }), dish => dish.price < 200 && dish.rating >= 4],
    ['price band 1 only', find({ limits: ['price<=1'] }), dish => dish.price > 1],
    ['something between 150 and 250 rupees', find({ limits: ['price>=250'] }), dish => dish.price >= 150 && dish.price <= 250],
    ['zyada se zyada 1 level mirch', find({ limits: ['spice>=1'], sort: 'most spice' }), dish => dish.spice <= 1],
    ['spice level 4 or more', find({ with: ['spice>=4'] }), dish => dish.spice >= 4],
  ] as [string, Call, Parameters<typeof every>[1]][]) every(await say(text, call), fits);
});

test('a new wish takes the place of the old one, and "or" keeps both', async t => {
  const { say } = await guided(t);
  await say('dosa');
  every(await say('what about idli?', find({ any: ['dosa', 'idli'] })), dish => /idli/i.test(dish.name));
  const both = names(await say('idli or dosa', find({ any: ['dosa', 'idli'] })));
  assert.ok(both.some(name => /idli/i.test(name)) && both.some(name => /dosa/i.test(name)), both.join());
  await say('something south indian', find({ with: ['south indian'] }));
  const chinese = await say('make it chinese', find({ with: ['chinese', 'south indian'] }));
  assert.deepEqual([chinese.topic.cuisine, chinese.table!.dishes.length > 0], ['Chinese', true]);
  // "Street" is half of what they said.
  assert.equal((await say('street food dikhao', find({ with: ['street'] }))).topic.cuisine, 'Street Food');
  // What got lost on the way and is said again comes back.
  await say('gulab jamun');
  every(await say('gulab jamun, but no combos', find({ without: ['combo'] })), dish => /gulab jamun/i.test(dish.name) && !/combo/i.test(dish.name));
});

test('a question about the dishes on the table is about the ones they mean', async t => {
  const { say, now } = await guided(t);
  await say('paneer');
  const [first, second] = now().dishes;
  const all = await say('which of these are Chinese?', look({ at: ['S1'], with: ['chinese'] }));
  assert.match(all.says, /^Chilli Paneer.* Chinese food/);
  const nearer = await say('the first or the second, which is nearer?', look({ at: ['table'], sort: 'least km' }));
  assert.ok([first!, second!].some(dish => nearer.says.includes(dish.kitchen)), nearer.says);
  // Both may be spicy. The question is which one is more so.
  assert.match((await say('which one is hotter, the first or the second?', look({ at: ['S1', 'S2'], with: ['spicy'] }))).says, /spiciest|the same/);
  assert.match((await say('Is the second one less than 150?', look({ at: ['S2'] }))).says, new RegExp(`^No, .*₹${second!.price}`));
  assert.match((await say('hw many km away is the first one?', look({ at: ['S1'] }))).says, /km away/);
  // They want to see these, and hear nothing about them.
  every(await say('only the ones under 250', look({ at: ['table'], limits: ['price<250'] })), dish => dish.price < 250 && /paneer/i.test(dish.name));
  const minutes = (await say('isse jaldi kuch?', look({ at: ['table'], sort: 'least minutes' }))).table!.dishes.slice(0, 6).map(dish => dish.minutes);
  assert.deepEqual(minutes, minutes.toSorted((a, b) => a - b));
});

test('whoever names a kitchen gets to see its food', async t => {
  const { say } = await guided(t);
  every(await say('What can I get from Masala Kitchen 17?', look({ at: ['Masala Kitchen 17'] })), dish => dish.kitchen === 'Masala Kitchen 17');
  const both = await say('From Masala Kitchen 17 or Spice Express 89', look({ at: ['Masala Kitchen 17', 'Spice Express 89'] }));
  assert.deepEqual([...new Set(both.table!.dishes.map(dish => dish.kitchen))].sort(), ['Masala Kitchen 17', 'Spice Express 89']);
  // This one compares them.
  const { table, says } = await say('Which is better, Masala Kitchen 17 or Spice Express 89?', look({ at: ['Masala Kitchen 17', 'Spice Express 89'], sort: 'most rating' }));
  assert.deepEqual([table, /^Masala Kitchen 17 is rated higher/.test(says)], [null, true], says);
});

test('"meat is fine too" lifts the limit, and asks for no meat', async t => {
  const { say } = await guided(t);
  assert.equal((await say('pure veg please')).limits.diet, 'vegetarian');
  const { limits, table } = await say('non veg bhi chalega', find({ without: ['nonveg'] }));
  assert.deepEqual([limits.diet, table!.dishes.length > 0], ['any', true]);
});

test('their words say which change it is, and "another one" is one more', async t => {
  const { say, now } = await guided(t);
  await say('paneer');
  const [first] = now().dishes;
  assert.deepEqual((await say("I'd like the first one", change('set', { dish: 'S1' }))).bill, [`1 ${first!.name}`]);
  assert.deepEqual((await say('another one of those', change('add', { dish: 'S1', count: 1 }))).bill, [`2 ${first!.name}`]);
  // The second place is no number of portions. The second dish is from another kitchen, so Genie asks before it empties the order.
  const switched = await say('switch to option 2 please', change('add', { dish: 'S2', count: 2 }));
  assert.deepEqual(switched.bill, [`2 ${first!.name}`]);
  assert.match(switched.says, /Shall I empty your order and start a new one with it\?$/);
  // When their words name one dish and the model names another, nobody can be sure.
  const unsure = await say('switch to option 2 please', change('add', { dish: 'S1' }), change('add', { dish: 'S1' }));
  assert.deepEqual([unsure.bill, /^Which one do you mean: .+ or .+\?$/.test(unsure.says)], [[`2 ${first!.name}`], true], unsure.says);
  // The dishes they have picked, as long as no order is placed.
  assert.match((await say('What have I ordered so far?', look({ at: ['orders'], about: ['status'] }))).says, /^Your order has 2 /);
  assert.match((await say("if I had 3, what's the total?")).says, new RegExp(`^With 3 .* would be ₹${(3 * first!.price).toLocaleString('en-IN')}\\.`));
});

test('a change of mind before anything is on the order is a new search', async t => {
  const { say } = await guided(t);
  await say('dosa');
  const { bill, ...answer } = await say('Changed my mind, idli not dosa', change('swap', { dish: 'idli', line: 'dosa' }));
  every({ bill, ...answer }, dish => /idli/i.test(dish.name));
  assert.deepEqual(bill, []);
});

test('two readings make one question, and both of them say all of it', async t => {
  const { say } = await guided(t);
  assert.equal((await say('something with dairy or egg', find({ without: ['dairy', 'egg'] }))).says, 'Did you mean with dairy or egg, or without dairy or egg?');
  assert.equal(termsIn('dairy ya ande wala kuch').map(term => term.wants).join(), 'true,true');
});

test('"rating doesn\'t matter" lifts a limit', async t => {
  for (const text of ["rating doesn't matter", 'any rating is fine', "I don't care about the stars"]) {
    const certain = certainly(text, {}, { affirmative: false, clear: false });
    assert.equal(certain?.by === 'sure' && certain.sure.does === 'widen' && certain.sure.stars, true, text);
  }
  const { say } = await guided(t);
  await say('paneer rated 4.5 or higher', find({ with: ['paneer'], limits: ['rating>=4.5'] }));
  const { topic } = await say("rating doesn't matter");
  assert.deepEqual([topic.with, topic.ranges], [['paneer'], undefined]);
});
