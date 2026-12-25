import { test } from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './genie-helpers.ts';
import type { SearchInput } from '../src/contract.ts';
import type { Proposal } from '../src/genie/provider.ts';

// What a model can and can't do. It says what a message means, and the customer's own words decide how far that goes.

const find = (args: object = {}): Proposal => ({ name: 'find', args: { ...args } });
const change = (args: object): Proposal => ({ name: 'change', args: { ...args } });

test('a search keeps what the customer said and loses what only the model said', async t => {
  let answer = find();
  let asked = 0;
  const searches: SearchInput[] = [];
  const h = await harness({ copy: true, budget: 2000, hooks: { onSearch: q => searches.push(q) }, provider: { label: 'Offline', async propose() { asked++; return answer; } } });
  t.after(h.cleanup);
  await h.web.signup({ city: 'Pune', diet: 'nonveg', allergens: [], budget: 2000 });
  const cases: [say: string, model: object, search: Partial<SearchInput>, gone?: (keyof SearchInput)[]][] = [
    // The model forgets something. It comes back from the words.
    ['could I get some paneer that is not too costly, 300 at most', { with: ['paneer'] }, { with: ['paneer'], max_price_inr: 300 }],
    ['could I get paneer, only I want it without any gluten', { with: ['paneer'] }, { with: ['paneer'], exclude_allergens: ['gluten'] }],
    ['I would love a dosa within 25 minutes', { with: ['dosa'] }, { with: ['dosa'], max_eta_minutes: 25 }],
    // The model turns a number or a comparison around.
    ['I would love a dosa under 300', { with: ['dosa'], limits: ['price<=300'] }, { with: ['dosa'], under_inr: 300 }, ['max_price_inr']],
    ['I would love a dosa up to 300', { with: ['dosa'], limits: ['price<300'] }, { with: ['dosa'], max_price_inr: 300 }, ['under_inr']],
    ['I would love a dosa up to 300', { with: ['dosa'], limits: ['price<=500'] }, { with: ['dosa'], max_price_inr: 300 }],
    // The model makes something up: a limit, a kitchen, a time, a diet for good, and an allergen to leave out.
    ['what about a nice dosa for me', { with: ['dosa'], limits: ['price<=120', 'minutes<=5'], count: 4 }, { with: ['dosa'] }, ['max_price_inr', 'max_eta_minutes', 'quantity']],
    ['what about a nice dosa for me', { with: ['dosa', 'Dosa Darbar 101'], open_at: '02:00', always: ['jain'] }, { with: ['dosa'], jain_only: true }, ['restaurant_id', 'open_at']],
    ['what about a nice dosa for me', { with: ['dosa'], without: ['dairy', 'egg'] }, { with: ['dosa'] }, ['exclude_allergens']],
  ];
  for (const [say, model, want, gone = []] of cases) {
    // An allergen that they leave out outlasts a new search, so it has to go by name.
    await h.web.say('Reset chat exclusions');
    await h.web.say('New search');
    answer = find(model);
    const before = searches.length;
    const { message } = await h.web.say(say);
    const search = searches.at(-1)!;
    assert.ok(searches.length > before, `${say}: ${message}`);
    assert.deepEqual(Object.fromEntries(Object.keys(want).map(key => [key, search[key as keyof SearchInput]])), want, `${say} ${JSON.stringify(model)}`);
    for (const key of gone) assert.equal(search[key], undefined, `${say} ${JSON.stringify(model)}: ${key}`);
  }
  // A diet that only the model took for good is gone with the next wish.
  answer = find({ with: ['dosa'] });
  await h.web.say('what about another nice dosa for me');
  assert.equal(searches.at(-1)!.jain_only, undefined);
  assert.equal(asked, cases.length + 1, 'one question for each message');
});

test('two things in one message: what is on the menu is shown, and the other one is never dropped in silence', async t => {
  let answer = find();
  const h = await harness({ budget: 5000, provider: { label: 'Offline', propose: async () => answer } });
  t.after(h.cleanup);
  await h.web.signup({ city: 'Bengaluru', diet: 'nonveg', allergens: [], budget: 5000 });
  const both = (...dishes: string[]) => find({ together: dishes.map(dish => ({ dish, count: 1 })) });
  // Nobody sells the drink, however the model takes the message apart.
  const cases: [say: string, model: Proposal, words: RegExp][] = [
    ['add a gulab jamun and a coke', both('gulab jamun', 'coke'), /^No open kitchen in Bengaluru has coke right now\. Here's what fits\. Which one would you like\?$/],
    ['ek gulab jamun aur ek coke', both('gulab jamun', 'coke'), /^Bengaluru mein abhi kisi khule kitchen mein coke nahi hai\. /],
    ['add a gulab jamun and a coke', change({ do: 'add', dish: 'gulab jamun', count: 1, rest: 'a coke' }), /Which one would you like\? You also said “a coke”\. I haven't done that yet\.$/],
    ['I would love a gulab jamun and a coke', find({ with: ['gulab jamun'], rest: 'a coke' }), /Which one would you like\? You also said “a coke”\. I haven't done that yet\.$/],
    // Two dishes and not a word more need no model.
    ['gulab jamun and a coke', change({ do: 'order' }), /^No open kitchen in Bengaluru has coke right now\. Here's what fits\. Which one would you like\?$/],
  ];
  for (const [say, model, words] of cases) {
    await h.web.say('New search');
    answer = model;
    const { message, choices } = await h.web.say(say);
    assert.match(message!, words, say);
    assert.ok(choices.length === 6 && choices.every(d => /^Gulab Jamun/.test(d.name)), say);
  }
  // Two of three are there, so they come as one order.
  answer = both('gulab jamun', 'rasmalai', 'pepsi');
  const sets = await h.web.say('a gulab jamun, a rasmalai and a pepsi');
  assert.match(sets.message!, /^No open kitchen in Bengaluru has pepsi right now\. Each set comes from one kitchen\. Which one would you like\?$/);
  assert.ok(sets.choices.length && sets.choices.every(d => /Gulab Jamun.* \+ .*Rasmalai/.test(d.name)));
  // Something that isn't a dish of its own belongs to all of it.
  answer = find({ with: ['dosa'], rest: 'nothing with nuts' });
  const safe = await h.web.say('show me dosas, nothing with nuts');
  assert.deepEqual(safe.avoid, ['peanut', 'tree_nut']);
});

test('a wish read the other way round becomes a question, and both answers are buttons', async t => {
  let answer = find();
  const h = await harness({ copy: true, budget: 2000, provider: { label: 'Offline', propose: async () => answer } });
  t.after(h.cleanup);
  await h.web.signup({ city: 'Pune', diet: 'nonveg', allergens: [], budget: 2000 });
  answer = find({ without: ['dairy'] });
  const asked = await h.web.say('I would love something with dairy inside');
  assert.equal(asked.message, 'Did you mean with dairy or without dairy?');
  assert.deepEqual([asked.pending, asked.choices.length, asked.avoid], ['either', 0, []], 'nothing counts before they have answered');
  const chosen = await h.web.say('With dairy');
  assert.ok(chosen.choices.length === 6 && chosen.choices.every(d => d.allergens.includes('dairy')));
  // Both answers use the customer's own word, whatever the labels say.
  answer = find({ without: ['nuts'] });
  assert.equal((await h.web.say('I would love something with nuts inside')).message, 'Did you mean with nuts or without nuts?');
  const free = await h.web.say('Without nuts');
  assert.ok(free.choices.length === 6 && !free.choices.some(d => d.allergens.includes('peanut') || d.allergens.includes('tree_nut')));
  // The model asks by itself when it can't tell.
  answer = { name: 'ask', args: { one: { with: ['paneer'] }, two: { with: ['spicy'] } } };
  const both = await h.web.say('hmm paneer or rather something hot');
  assert.match(both.message!, /^Did you mean /);
  assert.equal(both.pending, 'either');
});

test('a model that wants to change something without being asked gets nowhere', async t => {
  let answer = find();
  const h = await harness({ synthetic: true, budget: 1000, provider: { label: 'Offline', propose: async () => answer } });
  t.after(h.cleanup);
  await h.web.say('Find a meal');
  for (const call of [change({ do: 'add', dish: 'S1' }), change({ do: 'order' }), change({ do: 'empty' }), change({ do: 'swap', dish: 'S1', line: 'B1' }), { name: 'place_order', args: {} }, { name: 'add_to_cart', args: { dish_id: 'B', quantity: 1 } }]) {
    answer = call;
    const result = await h.web.say('Find a meal that my aunt would like');
    assert.equal(result.cart.revision, 0, JSON.stringify(call));
    assert.deepEqual(await h.effects(), { edits: 0, quotes: 0, orders: 0 }, JSON.stringify(call));
  }
});
