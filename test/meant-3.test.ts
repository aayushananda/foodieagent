import { test } from 'node:test';
import assert from 'node:assert/strict';
import { change, find, guided, look, type Call } from './guided.ts';

// Whole conversations that went wrong once, although the model had understood them: what the words of the code said, held against the
// words of the customer. Some have a model that is wrong as well. Nobody here gets the opposite of what they asked for.

type Talk = Awaited<ReturnType<typeof guided>>;
type Said = Awaited<ReturnType<Talk['say']>>;
type Dish = ReturnType<Talk['now']>['dishes'][number];
/** Every dish that they see now has to fit. */
const every = ({ now }: Talk, { table, says }: Said, fits: (dish: Dish) => boolean) => {
  assert.ok(table && now().dishes.length, says);
  assert.deepEqual(now().dishes.filter(dish => !fits(dish)).map(dish => `${dish.name} ₹${dish.price}, ${dish.minutes} min, ${dish.kitchen}`), [], says);
};
/** "Something sweet" lays a table whose first dish is a Gulab Jamun and whose second is a Rasmalai, from the same kitchen. */
const sweets = async (page: Talk, ...counts: number[]) => {
  await page.say('something sweet');
  for (const [i, count] of counts.entries()) await page.say(`add ${count} of the ${['first', 'second'][i]} one`, change('add', { dish: `S${i + 1}`, count }));
};

test('whoever says what they can\'t or won\'t pay gets nothing above it', async t => {
  const page = await guided(t);
  for (const text of ["I can't spend more than 250 rupees", "I don't want to spend more than 250", '250 se zyada kharch nahi karna', '250 is my max', 'mere paas 250 hain', 'nothing over 250 please']) {
    // The second model has it the wrong way round.
    for (const limit of ['price<=250', 'price>250']) every(page, await page.say(text, find({ limits: [limit] }), find({ limits: [limit] })), dish => dish.price <= 250);
  }
  every(page, await page.say("paneer, but I won't pay more than 250", find({ with: ['paneer'], limits: ['price<=250'] })), dish => dish.price <= 250 && /paneer/i.test(dish.name));
  // Somebody new, whose table has no other limits.
  const other = await guided(t);
  for (const text of ["I can't wait more than 30 minutes", '30 minute se zyada nahi ruk sakta']) every(other, await other.say(text, find({ limits: ['minutes<=30'] })), dish => dish.minutes <= 30);
  // And here it is the other way round.
  every(other, await other.say("don't show me anything under 300", find({ limits: ['price>=300', 'any minutes'] })), dish => dish.price >= 300);
});

test('one of three portions goes, and the other two stay', async t => {
  for (const [text, left, ...calls] of [
    ['take one off', ['2 Gulab Jamun (Regular)'], change('remove', { line: 'B1' })], ['remove one of them', ['2 Gulab Jamun (Regular)'], change('remove', { line: 'B1' })], ['ek hata do', ['2 Gulab Jamun (Regular)'], change('remove', { line: 'B1' })],
    ['ek nikaal do', ['2 Gulab Jamun (Regular)'], change('empty')], ['remove two', ['1 Gulab Jamun (Regular)'], change('remove', { line: 'B1' })],
    ['remove it', [], change('remove', { line: 'B1' })], ['remove the first one', [], change('remove', { line: 'B1' })], ['remove all three', [], change('remove', { line: 'B1' })], ['teeno hata do', [], change('remove', { line: 'B1' })],
  ] as [string, string[], ...Call[]][]) {
    const page = await guided(t);
    await sweets(page, 3);
    assert.deepEqual((await page.say(text, ...calls)).bill, left, text);
  }
});

test('"both" are both, and "one" of two dishes is a question', async t => {
  const page = await guided(t);
  await sweets(page, 1, 1);
  const before = ['1 Gulab Jamun (Regular)', '1 Rasmalai'];
  assert.deepEqual((await page.say("don't remove both", change('empty'), change('empty'))).bill, before);
  const asked = await page.say('take one off', change('remove', { line: 'B1' }));
  assert.deepEqual(asked.bill, before);
  assert.match(asked.says, /^Which one do you mean: /);
  assert.deepEqual((await page.say('remove both', change('remove', { line: 'B1' }))).bill, []);
});

test('nobody who wants to keep a dish loses it, whatever the model says', async t => {
  const page = await guided(t);
  await sweets(page, 1);
  for (const text of ['I do not want you to remove it', "I don't want you to take it off", "you shouldn't remove it", "I don't want to remove it"]) {
    const { bill, says } = await page.say(text, change('remove', { line: 'B1' }), change('remove', { line: 'B1' }));
    assert.equal(bill.length, 1, `${text}: ${says}`);
  }
  assert.deepEqual((await page.say("I don't want it", change('remove', { line: 'B1' }))).bill, []);
});

test('whoever sorts the table puts nothing on the order', async t => {
  const page = await guided(t);
  await page.say('paneer', find({ with: ['paneer'] }));
  for (const text of ['Put the highest rated ones at the top.', 'put the cheapest first']) assert.deepEqual((await page.say(text, change('add', { dish: 'S1' }), change('add', { dish: 'S1' }))).bill, [], text);
});

test('a yes to a dish from Genie keeps the limits they had', async t => {
  const page = await guided(t);
  assert.match((await page.say('biryani under 200', find({ with: ['biryani'], limits: ['price<200'] }))).says, /Would you like .+ instead\?$/);
  // What doesn't fit is on the page as well, and says so. What fits comes first.
  const { says, limits } = await page.say('yes');
  assert.ok(limits.price && limits.price <= 200 && page.now().dishes[0]!.price < 200, `${says} ${limits.price}`);
});

test('a kitchen they send away is gone, and the others stay', async t => {
  for (const text of ['Chaat Point 23 hata do', 'same but not from Chaat Point 23', 'Chaat Point 23 wali nahi chahiye']) {
    const page = await guided(t);
    await page.say('desserts', find({ with: ['desserts'] }));
    // The right search, and one that has it the wrong way round.
    for (const search of [{ with: ['desserts'], without: ['Chaat Point 23'] }, { with: ['desserts', 'Chaat Point 23'] }]) every(page, await page.say(text, find(search), find(search)), dish => dish.kitchen !== 'Chaat Point 23');
  }
});

test('questions about the table are answered for the dishes they mean, with the right numbers', async t => {
  const page = await guided(t);
  await page.say('desserts', find({ with: ['desserts'] }));
  const [first, second] = page.now().dishes;
  const prices = await page.say('How much do these cost?', look({ at: ['table'], about: ['price'] }));
  assert.match(prices.says, new RegExp(`₹${first!.price}\\b`), prices.says);
  assert.doesNotMatch(prices.says, new RegExp(`₹${2 * first!.price}\\b`), 'the price of one portion, not of two');
  const both = await page.say('pehle aur doosre ke allergens batao', look({ at: ['S2'], about: ['label'] }));
  for (const dish of [first!, second!]) assert.ok(both.says.includes(dish.name.replace(/ \(Regular\)$/, '')), both.says);
  await page.say('paneer', find({ with: ['paneer'] }));
  assert.match((await page.say('Is the first one well rated?', look({ at: ['S1'], about: ['rating'] }))).says, /rated 4\.6 out of 5/);
  assert.match((await page.say('Does the second one cost 200?', look({ at: ['S2'], about: ['price'] }))).says, /₹341/);
});

test('"no rice and no dairy" are two noes, and so is "no meat, fish or egg"', async t => {
  const page = await guided(t);
  await page.say('chinese or north indian', find({ any: ['chinese', 'north indian'] }));
  assert.equal((await page.say('Which of these have no rice and no dairy?', look({ at: ['table'], without: ['rice', 'dairy'] }))).says, "Veg Manchurian isn't a rice dish and has no dairy on the label. The others don't fit.");
  assert.equal((await page.say('Tell me which of these have no meat, fish or egg.')).says, "Chilli Paneer, Jeera Rice, Veg Manchurian and Schezwan Fried Rice are vegetarian. The others aren't.");
  assert.equal((await page.say('Does the first one have no meat and no egg?')).says, 'Yes, Chilli Paneer is vegetarian.');
  assert.match((await page.say('which of these are not chinese and not spicy?')).says, /^Jeera Rice is not Chinese food and mild\./);
});

test('"no spice" leaves no room for a mild one, and "not spicy" does', async t => {
  for (const text of ['Show me dishes without any spice.', 'zero spice food', 'not spicy at all', 'bilkul teekha nahi hona chahiye', 'no chilli please', 'bina mirch ka khana']) {
    const page = await guided(t);
    for (const search of [{ with: ['no spice'] }, { with: ['mild'] }, { limits: ['spice<=0'] }]) every(page, await page.say(text, find(search), find(search)), dish => dish.spice === 0);
  }
  for (const text of ['not spicy please', 'not too much spice', 'zyada mirch nahi', 'non-spicy food']) {
    const page = await guided(t);
    every(page, await page.say(text, find({ with: ['mild'] })), dish => dish.spice < 3);
    assert.ok(page.now().dishes.some(dish => dish.spice > 0), text);
  }
  const page = await guided(t);
  every(page, await page.say('something with at least spice level 4', find({ limits: ['spice>=4'] })), dish => dish.spice >= 4);
});

test('whoever wants no spice hears how mild the mildest one is, and gets no hot dish instead', async t => {
  const page = await guided(t);
  assert.equal((await page.say('paneer with no spice', find({ with: ['paneer', 'no spice'] }))).says, "The mildest paneer that's open now has spice level 1 out of 5, and you asked for no spice. Would you like Paneer Butter Masala?");
  assert.match((await page.say('yes')).says, /least spicy first/);
  assert.equal(page.now().dishes[0]!.spice, 1);
  // Under ₹200 the mildest one is a hot one, and Genie doesn't say that of all paneer.
  assert.match((await page.say('paneer with no spice under 200', find({ with: ['paneer', 'no spice'], limits: ['price<200'] }))).says, /^The mildest paneer within your limits that's open now has spice level 4 out of 5/);
});

test('"non dairy" and "eggless" leave it out, whatever the model says', async t => {
  for (const [text, label, wrong] of [['non dairy dessert', 'dairy', { with: ['desserts', 'dairy'] }], ['non-dairy sweets', 'dairy', { with: ['desserts'] }], ['zero gluten food', 'gluten', { with: ['gluten'] }], ['egg less dessert', 'egg', { with: ['desserts', 'egg'] }], ['nut-less desserts', 'tree_nut', { with: ['desserts', 'nuts'] }]] as const) {
    const page = await guided(t);
    const { limits, says } = await page.say(text, find(wrong), find(wrong));
    assert.ok(limits.avoid.includes(label), `${text}: ${says}`);
    // A model that insists on dairy gets a question, and no dish with dairy is offered.
    if (/\?$/.test(says) && !/^Here's what fits/.test(says)) assert.match(says, /without/, text);
    else assert.deepEqual(page.now().dishes.filter(dish => (dish.allergens as string[]).includes(label)).map(dish => dish.name), [], `${text}: ${says}`);
  }
});

/** An order of a spicy dish with dairy and a mild one without, both from the same kitchen. */
const twoDishes = async (page: Talk) => {
  await page.say('Masala Kitchen 17', find({ with: ['Masala Kitchen 17'] }));
  await page.say('add the first one', change('add', { dish: 'S1' }));
  await page.say('jeera rice from Masala Kitchen 17', find({ with: ['jeera rice', 'Masala Kitchen 17'] }));
  const { cart } = await page.say('add the first one', change('add', { dish: 'S1' }));
  assert.deepEqual(cart.lines.map(line => line.dish.name), ['Kadai Paneer (Special)', 'Jeera Rice']);
  return cart.lines.map(line => line.dish);
};

test('"I don\'t want the spicy one" takes the spicy one off, and never the other', async t => {
  for (const [text, gone] of [["I don't want the spicy one", 0], ['spicy wala nahi chahiye', 0], ['remove the spicy one', 0], ["I don't want the one with dairy", 0], ['dairy wala nahi chahiye', 0], ["I don't want the mild one", 1], ['paneer wala hata do', 0], ["I don't want the rice", 1]] as const) {
    const page = await guided(t);
    const dishes = await twoDishes(page);
    // The model points at the other one. Genie asks then, and takes nothing off by a guess.
    const unsure = await page.say(text, change('remove', { line: `B${2 - gone}` }), change('remove', { line: `B${2 - gone}` }));
    if (unsure.bill.length === 2) assert.match(unsure.says, /\?$/, text);
    else assert.deepEqual(unsure.cart.lines.map(line => line.dish.name), [dishes[1 - gone]!.name], text);
    if (unsure.bill.length === 2) assert.deepEqual((await page.say(text, change('remove'))).cart.lines.map(line => line.dish.name), [dishes[1 - gone]!.name], text);
    // It was about that dish, and is no limit from now on. Where it may be one, it is.
    assert.deepEqual(page.now().limits.avoid, text === 'dairy wala nahi chahiye' ? ['dairy'] : [], text);
  }
});

test('a no to every dish with dairy is a limit, and takes nothing off by itself', async t => {
  for (const text of ['mujhe dairy wala khana nahi chahiye', 'dairy wale nahi chahiye', 'dairy wali cheezein nahi chahiye', "I don't want the ones with dairy", 'remove the dairy one from the list', 'dairy wala mujhe nahi khana', "I can't have the dairy one"]) {
    const page = await guided(t);
    await twoDishes(page);
    // The model takes it for a change of their order, twice.
    const { bill, limits, says } = await page.say(text, change('remove', { line: 'B1' }), change('remove', { line: 'B1' }));
    assert.equal(bill.length, 2, `${text}: ${says}`);
    assert.deepEqual(limits.avoid, ['dairy'], text);
  }
});

test('"the one with dairy" is a question when both have it', async t => {
  const page = await guided(t);
  await sweets(page, 1, 1);
  const { bill, says } = await page.say("I don't want the one with dairy", change('remove', { line: 'B2' }));
  assert.equal(bill.length, 2, says);
  assert.match(says, /^Which one do you mean: /);
});

test('what they avoid is named when it is on their order already, and nothing that is not', async t => {
  for (const [text, says] of [
    ['no dairy please', /Your order has a dish with dairy, so take that off before you order\.$/],
    ["I'm allergic to dairy and nuts", /Your order has a dish with dairy, so take that off before you order\.$/],
    ["I can't have the one with dairy", /Your order has a dish with dairy, so take that off before you order\.$/],
  ] as const) {
    const page = await guided(t);
    await twoDishes(page);
    const answer = await page.say(text);
    assert.match(answer.says, says);
    assert.ok(answer.limits.avoid.includes('dairy'), text);
    assert.equal(answer.bill.length, 2);
    // The order can't be placed like this.
    assert.equal((await page.say('checkout')).orders.length + (await page.say('yes')).orders.length, 0);
  }
});

test('nothing on the order fits, so nothing goes', async t => {
  const page = await guided(t);
  await sweets(page, 1);
  for (const text of ['mirch wala nahi chahiye', 'Remove the Masala Kitchen 17 dishes, please.']) {
    const { bill, says } = await page.say(text, change('remove', { line: 'B1' }));
    assert.deepEqual(bill, ['1 Gulab Jamun (Regular)'], text);
    assert.match(says, /^(?:Nothing on your order fits that\. It has Gulab Jamun\.|Aapke order mein aisa kuch nahi hai\. Usmein Gulab Jamun hai\.)$/, text);
  }
  // A limit is no change, whatever a model makes of it.
  for (const [text, call] of [['45 minute se pehle nahi chahiye', change('remove', { line: 'B1' })], ['200 se kam mein kuch', change('less', { line: 'B1' })], ['4 or more stars', change('more', { line: 'B1' })], ["I'd like the same but sooner.", change('add', { dish: 'S1' })], ["I don't want any meat in it.", change('remove', { line: 'B1' })]] as const) {
    assert.deepEqual((await page.say(text, call, call)).bill, ['1 Gulab Jamun (Regular)'], text);
  }
  assert.deepEqual((await page.say('Please remove that from my order.', change('empty'))).bill, []);
});

test('how long an order takes is a question about time', async t => {
  const page = await guided(t);
  await sweets(page, 1);
  await page.say('checkout');
  assert.equal((await page.say('yes')).orders.length, 1);
  assert.match((await page.say('how long for my order', look({ at: ['orders'], about: ['total'] }))).says, /should arrive around \d+:\d\d pm/);
});
