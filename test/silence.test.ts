import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Commerce } from '../src/commerce.ts';
import type { SearchInput, SearchOutput } from '../src/contract.ts';
import { mend } from '../src/genie/spelling.ts';
import type { Provider } from '../src/genie/provider.ts';
import { disabled } from '../src/genie/provider.ts';
import { authenticate } from '../src/identity.ts';
import { open, six } from './table-helpers.ts';

// The menu knows names, labels, marks and numbers, and nothing else. Whatever else somebody asks for or about, the answer says that,
// and it never says no. "No, Butter Chicken isn't an onion dish" could hurt somebody who can't have onions.

const evening = new Date('2026-12-21T14:00:00Z');
async function shop(t: Parameters<typeof open>[0]) {
  const h = await open(t, { profile: { city: 'Pune' } });
  const { principal } = (await authenticate(h.db, 'Bearer ' + h.web.cookie.split('=')[1]!, true))!;
  const commerce = new Commerce(h.db, async () => evening);
  return { ...h, find: async (input: SearchInput) => await commerce.execute('search_restaurants', principal.id, input) as SearchOutput };
}

test('a phrase finds the same dishes as the words in it, whatever list it is in', async t => {
  const { find } = await shop(t);
  const same: [SearchInput, SearchInput][] = [
    [{ with: ['north indian food'] }, { cuisine: 'North Indian' }], [{ with: ['spicy food'] }, { min_spice: 3 }], [{ with: ['veg food'] }, { veg_only: true }], [{ with: ['vegetarian dishes'] }, { veg_only: true }],
    [{ with: ['paneer dishes'] }, { query: 'paneer' }], [{ with: ['a rice dish'] }, { with: ['rice'] }], [{ with: ['fruits'] }, { query: 'fruit' }], [{ with: ['tasty food'] }, {}], [{ with: ['paneer', 'something nice'] }, { with: ['paneer'] }],
    [{ with: ['gluten free'] }, { exclude_allergens: ['gluten'] }], [{ with: ['gluten-free paneer'] }, { with: ['paneer'], without: ['gluten'] }], [{ with: ['dairy free', 'nut free'] }, { exclude_allergens: ['dairy', 'peanut', 'tree_nut'] }],
    [{ with: ['gluten and dairy free'] }, { exclude_allergens: ['gluten', 'dairy'] }], [{ with: ['no dairy'] }, { exclude_allergens: ['dairy'] }], [{ with: ['free of nuts'] }, { without: ['nuts'] }], [{ with: ['rice without egg'] }, { with: ['rice'], without: ['egg'] }],
    [{ without: ['no dairy'] }, { exclude_allergens: ['dairy'] }], [{ with: ['not spicy'] }, { max_spice: 2 }], [{ with: ['non-veg food'] }, { with: ['nonveg'] }], [{ with: ['not too spicy'] }, { max_spice: 2 }],
    [{ with: ['cheap'] }, { sort_by: 'total_inr' }], [{ with: ['cheap paneer dishes'] }, { with: ['paneer'], sort_by: 'total_inr' }], [{ with: ['best rated noodles'] }, { with: ['noodles'], sort_by: 'dish_rating' }],
    [{ with: ['spicy and vegetarian'] }, { with: ['spicy', 'veg'] }], [{ with: ['chicken or mutton'] }, { with_any: ['chicken', 'mutton'] }], [{ with_any: ['paneer dishes', 'rice dishes'] }, { with_any: ['paneer', 'rice'] }],
    // Numbers have a place of their own.
    [{ with: ['spicy food under 300'] }, { min_spice: 3, under_inr: 300 }], [{ with: ['up to ₹250'] }, { max_price_inr: 250 }], [{ with: ['paneer within 30 minutes'] }, { query: 'paneer', max_eta_minutes: 30 }],
    [{ with: ['less than 30 min'], ranges: { eta_minutes: { at_most: 40 } } }, { max_eta_minutes: 29 }], [{ with: ['rated above 4.5'] }, { ranges: { dish_rating: { over: 4.5 } } }], [{ with: ['at least 4 stars', 'noodles'] }, { query: 'noodles', min_dish_rating: 4 }],
    // No dish is a dosa and an idli at the same time, so they want either. One can have paneer and be a biryani.
    [{ with: ['dosa, idli'] }, { with_any: ['dosa', 'idli'] }], [{ with: ['masala, dosa'] }, { with: ['masala', 'dosa'] }],
    // An allergy never asks for the thing itself.
    [{ with: ['nut allergy'] }, { exclude_allergens: ['peanut', 'tree_nut'] }], [{ without: ['nuts allergy'] }, { exclude_allergens: ['peanut', 'tree_nut'] }], [{ with: ['allergic to dairy'] }, { exclude_allergens: ['dairy'] }],
    // The name of a dish or of a cuisine, given as a phrase. Nothing is called that. "Sweet" is no prawn curry from Sweet Corner either.
    [{ query: 'spicy food' }, { min_spice: 3 }], [{ query: 'gluten free' }, { exclude_allergens: ['gluten'] }], [{ query: 'paneer dishes' }, { query: 'paneer' }], [{ query: 'sweet' }, { cuisine: 'Desserts' }],
    [{ cuisine: 'snacks' }, { cuisine: 'Street Food' }], [{ cuisine: 'dessert' }, { cuisine: 'Desserts' }], [{ cuisine: 'indian food' }, { with: ['indian'] }],
  ];
  for (const [phrase, words] of same) {
    const [a, b] = [await find({ ...phrase, limit: 50 }), await find({ ...words, limit: 50 })];
    assert.ok(b.total_matches > 0, JSON.stringify(words));
    assert.deepEqual([a.total_matches, a.matches.map(m => m.dish_id)], [b.total_matches, b.matches.map(m => m.dish_id)], JSON.stringify(phrase));
  }
  // A phrase that belongs together stays together.
  for (const word of ['sweet corn soup', 'street food', 'sweet and sour chicken', 'fast food']) assert.ok(!/cheap|quick|sweets/.test((await find({ with: [word] })).understood), word);
  // The order that was chosen for the whole search holds, and the answer says which one that is.
  assert.equal((await find({ with: ['cheap'], sort_by: 'dish_rating' })).understood, 'Something of any taste, best rated first');
});

/** What somebody asks for, and what they hear. */
const wishes: [wish: string[], says: string][] = [
  [['romantic'], "The menu doesn't say which dishes are romantic."], [['a romantic dinner'], "The menu doesn't say which dishes are romantic."], [['crispy', 'fresh'], "The menu doesn't say which dishes are crispy or fresh."],
  [['for kids'], "The menu doesn't say which dishes are good for kids."], [['breakfast'], "The menu doesn't say which dishes are good for breakfast."], [['a party'], "The menu doesn't say which dishes are good for a party."],
  [['starters'], "The menu doesn't say which dishes are starters."], [['main course'], "The menu doesn't say which dishes are main courses."], [['creamy'], "The menu doesn't say which dishes are creamy. It only lists dairy."],
  [['high in protein'], "The menu doesn't say which dishes are high protein."], [['protein rich food'], "The menu doesn't say how much protein a dish has."], [['sugar free'], "The menu doesn't say how much sugar a dish has."], [['protein', 'crispy'], "The menu doesn't say how much protein a dish has or which dishes are crispy."],
  [['no onion no garlic'], "The menu doesn't say which dishes have onion or garlic."], [['curry leaves'], "The menu doesn't say which dishes have curry leaves."],
  [['italian food'], 'No kitchen in Pune has Italian food.'], [['thai', 'romantic'], "The menu doesn't say which dishes are romantic. No kitchen in Pune has Thai food."], [['drinks'], 'No kitchen in Pune has drinks.'],
  [['thukpa'], 'No menu in Pune mentions “thukpa”.'], [['grandma approved'], 'No menu in Pune mentions “grandma approved”.'],
];
test('a wish that no menu can answer gets an honest sentence, from the tools and from Genie', async t => {
  let plan: Awaited<ReturnType<Provider['propose']>>;
  const { find } = await shop(t);
  const { app } = await open(t, { provider: { label: 'Offline', async propose() { return structuredClone(plan); } }, profile: { city: 'Pune' } });
  for (const [words, says] of wishes) {
    const { nothing_fits: nothing, matches } = await find({ with: words });
    assert.deepEqual([nothing!.code, nothing!.message, matches.length], ['MENU_DOES_NOT_SAY', says, 0], words.join());
    plan = { name: 'find', args: { with: words } };
    const { answer } = await app.ask('something ' + words.join(' and '), { fresh: true });
    assert.ok(answer.says.startsWith(says + ' '), `${words}: ${answer.says}`);
    // Then comes something that Genie can do.
    assert.match(answer.says, / (?:Shall I show you|Jain dishes are made without onion and garlic\. Shall I)/, answer.says);
    assert.ok(answer.asks, answer.says);
  }
  // Leaving out what nobody has leaves everything. Leaving out what nobody can see needs an answer.
  const all = (await find({})).total_matches;
  assert.equal((await find({ without: ['italian'] })).total_matches, all);
  assert.equal((await find({ without: ['romantic'] })).nothing_fits!.message, "The menu doesn't say which dishes are romantic.");
  // Food that people know is another matter: there is none, and something close to it is an idea.
  assert.match((await find({ with: ['pizza'] })).nothing_fits!.message, /^No open kitchen in Pune has pizza right now\. Would you like .+ instead\?$/);
});

/** Questions about what no menu says. The first dish is Butter Chicken, and the second one Jeera Rice. */
const questions: [ask: string, says: string][] = [
  ['does the first one have onion?', "The menu doesn't say whether Butter Chicken has onion. Labels here don't list every ingredient."],
  ['is there any garlic in the second one?', "The menu doesn't say whether Jeera Rice has garlic. Labels here don't list every ingredient."],
  ['does the aloo paratha have coriander or onion?', "The menu doesn't say whether Aloo Paratha has coriander or onion. Labels here don't list every ingredient."],
  ['which of these have no onion or garlic?', "The menu doesn't say which of these have onion or garlic. Labels here don't list every ingredient."],
  ['how much protein does the first one have?', "The menu doesn't say how much protein Butter Chicken has."], ['how many calories are in the second one?', "The menu doesn't say how many calories Jeera Rice has."],
  ['is the butter chicken halal?', "The menu doesn't say whether Butter Chicken is halal."], ['is the first one crispy or fried?', "The menu doesn't say whether Butter Chicken is crispy or fried."],
  ['is it fried?', "The menu doesn't say whether Butter Chicken is fried."],
  // The part that the label knows is answered as well.
  ['does the first one have onion or dairy?', "The menu doesn't say whether Butter Chicken has onion. Labels here don't list every ingredient. Butter Chicken (Special) has dairy on its label."],
  ['is the first one spicy and crispy?', "The menu doesn't say whether Butter Chicken is crispy. Yes, Butter Chicken is spicy, 3 out of 5."],
  ['pehle wale mein pyaaz hai kya?', 'Menu mein yeh nahi likha ki Butter Chicken mein pyaaz hai ya nahi. Label par har ingredient nahi likha hota.'],
  ['kya doosre wale mein haldi hai?', 'Menu mein yeh nahi likha ki Jeera Rice mein haldi hai ya nahi. Label par har ingredient nahi likha hota.'],
  ['pehle wale mein kitna protein hai?', 'Menu mein yeh nahi likha ki Butter Chicken mein kitna protein hai.'], ['kya pehla wala crispy hai?', 'Menu mein yeh nahi likha ki Butter Chicken crispy hai ya nahi.'],
  ['inme se kisme pyaaz nahi hai?', 'Menu mein yeh nahi likha ki inme se kis dish mein pyaaz hai. Label par har ingredient nahi likha hota.'],
];
for (const [mode, provider] of [['with a model', { label: 'Offline', async propose() { throw new Error('Nobody has to ask the model'); } }], ['without a model', disabled]] as [string, Provider][]) test(`a question that no menu can answer never gets a no, ${mode}`, async t => {
  const { app } = await open(t, { provider, profile: { city: 'Pune' } });
  const { answer: { table, limits, topic } } = await app.ask('north indian', { fresh: true });
  assert.deepEqual(six(table!).slice(0, 2).map(d => d.name), ['Butter Chicken (Special)', 'Jeera Rice']);
  for (const [ask, says] of questions) {
    const { answer } = await app.ask(ask, { limits, topic, screenDishIds: six(table!).map(d => d.id), ...(ask.startsWith('is it') && { openDishId: table!.dishes[0]!.id }) });
    assert.equal(answer.says, says, ask);
    assert.deepEqual([answer.cart.lines.length, answer.person.allergens], [0, []]);
  }
});

test('what only the model can read gets the same honest answers, and so do questions about a kitchen', async t => {
  let plan: Awaited<ReturnType<Provider['propose']>>;
  const { app } = await open(t, { provider: { label: 'Offline', async propose() { return structuredClone(plan); } }, profile: { city: 'Pune' } });
  const { answer: { table, limits, topic } } = await app.ask('north indian', { fresh: true });
  const here = 'Masala Kitchen 17';
  const asked: [string, Record<string, unknown>, string | RegExp][] = [
    ['does the first one come with rice?', { at: ['S1'], with: ['rice'] }, "The menu doesn't say whether Butter Chicken has rice. Labels here don't list every ingredient."],
    ['is the first one a rice dish?', { at: ['S1'], with: ['rice'] }, "No, Butter Chicken isn't a rice dish."], ['does the aloo paratha have potato?', { at: ['S4'], with: ['potato'] }, 'Yes, Aloo Paratha is a potato dish.'],
    ['is the first one good for kids?', { at: ['S1'], with: ['for kids'] }, "The menu doesn't say whether Butter Chicken is good for kids."], ['is the first one Italian?', { at: ['S1'], with: ['italian'] }, /^No, Butter Chicken isn't Italian food\./],
    ['which of these is good for a date?', { at: ['table'], with: ['date'] }, "The menu doesn't say which of these are good for a date."], ['is the first one enough for two?', { at: ['S1'], with: ['enough for two'] }, "The menu doesn't say how much food is in a portion, or what Large and Combo mean. You can add another portion if you need one."],
    [`does ${here} have paneer?`, { at: [here], with: ['paneer'] }, `Yes, ${here} has Kadai Paneer and Paneer Butter Masala.`], [`does ${here} have biryani?`, { at: [here], with: ['biryani'] }, `No, ${here} doesn't have that. It makes North Indian food.`],
    [`is ${here} pure veg?`, { at: [here], with: ['veg'] }, /^No, not everything at Masala Kitchen 17 is vegetarian\. Aloo Paratha, .+ and \d more are\.$/], [`is ${here} halal?`, { at: [here], with: ['halal'] }, `The menu doesn't say whether ${here} is halal.`],
    [`is ${here} rated above 4?`, { at: [here], limits: ['kitchen_rating>4'] }, `Yes, ${here} is rated 4.7 out of 5.`], [`kya ${here} mein paneer hai?`, { at: [here], with: ['paneer'] }, `Haan, ${here} mein Kadai Paneer aur Paneer Butter Masala hai.`],
    ['which kitchens have Italian food?', { at: ['kitchens'], with: ['italian'] }, /^No kitchen in Pune has Italian food\. /],
  ];
  for (const [ask, args, says] of asked) {
    plan = { name: 'look', args };
    const { answer } = await app.ask(ask, { limits, topic, screenDishIds: six(table!).map(d => d.id) });
    if (typeof says === 'string') assert.equal(answer.says, says, ask);
    else assert.match(answer.says, says, ask);
  }
  // "Which kitchens have paneer?" is answered with the dishes, and each of them names its kitchen.
  plan = { name: 'look', args: { at: ['kitchens'], with: ['paneer'] } };
  const { answer } = await app.ask('which kitchens have paneer?', { limits, topic, screenDishIds: six(table!).map(d => d.id) });
  assert.deepEqual(answer.table!.dishes.filter(d => !/paneer/i.test(d.name)), []);
  assert.ok(new Set(answer.table!.dishes.map(d => d.kitchen_id)).size > 3);
});

test('what Genie offers instead is there, and it offers nothing when there is nothing', async t => {
  let plan: Awaited<ReturnType<Provider['propose']>>;
  const { app } = await open(t, { provider: { label: 'Offline', async propose() { return structuredClone(plan); } }, profile: { city: 'Pune', diet: 'jain', allergens: ['peanut'] } });
  const cases: [say: string, args: Record<string, unknown>, says: RegExp][] = [
    ['something with haggis', { with: ['haggis'] }, /^No menu in Pune mentions “haggis”\. Shall I show you the best rated dishes\?$/],
    ['haggis under 200', { with: ['haggis'], limits: ['price<200'] }, /^No menu in Pune mentions “haggis”\. Shall I show you something under ₹200 anyway\?$/],
    ['something cheesy within 25 minutes', { with: ['cheesy'], limits: ['minutes<=25'] }, /^The menu doesn't say which dishes are cheesy\. It only lists dairy\. Shall I show you dishes with dairy\?$/],
    // Nobody here cooks a Jain dish for ₹40, with cheese or without it. A button that opens no lid would be a lie.
    ['haggis under 40', { with: ['haggis'], limits: ['price<40'] }, /^No menu in Pune mentions “haggis”\. Nothing else fits your limits either\. You can change them above\.$/],
    ['something cheesy under 40', { with: ['cheesy'], limits: ['price<40'] }, /^The menu doesn't say which dishes are cheesy\. It only lists dairy\. Nothing else fits your limits either\. You can change them above\.$/],
    ['kuch romantic 40 ke andar', { with: ['romantic'], limits: ['price<=40'] }, /^Menu mein yeh nahi likha ki kaunsi dish romantic hai\. Aapki limits mein aur kuch bhi nahi hai\. Limits upar badal sakte hain\.$/],
  ];
  for (const [say, args, says] of cases) {
    plan = { name: 'find', args };
    const { answer } = await app.ask(say, { fresh: true });
    assert.match(answer.says, says, say);
    assert.equal(answer.asks.length, /\?$/.test(answer.says) ? 1 : 0, answer.says);
    if (!answer.asks.length) continue;
    const { answer: pressed } = await app.ask(answer.asks[0]!, { limits: answer.limits, topic: answer.topic });
    assert.ok(pressed.table!.dishes.length > 0, `${say}: ${pressed.says}`);
    assert.match(pressed.says, /Which one would you like\?$/, say);
  }
});

test('a name or a spice is never taken for a slip of the finger', () => {
  for (const word of 'thai haldi hindi india korea hyderabad rita raja rama salman sasha joshi khanna kathy leon logan chloe'.split(' ')) assert.equal(mend(`something ${word} please`), `something ${word} please`);
  assert.equal(mend('somthing tahli please'), 'something thali please');
});
