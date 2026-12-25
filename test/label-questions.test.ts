import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { offlinePlanner } from '../scripts/offline-planner.ts';
import { disabled, type Provider } from '../src/genie/provider.ts';
import type { Limits } from '../src/table/shapes.ts';
import { nothing, open } from './table-helpers.ts';

/** Genie with its model and without one, and a count of what the model is asked. */
const modes = { 'a model': offlinePlanner, 'no model': disabled };
async function table(t: TestContext, mode: keyof typeof modes, more: { limits?: Partial<Limits>; profile?: object } = {}) {
  let asked = 0;
  const provider: Provider = { ...modes[mode], propose(...request) { asked++; return modes[mode].propose(...request); } };
  const { app, db } = await open(t, { provider, ...(more.profile && { profile: more.profile }) });
  const limits = { ...nothing, ...more.limits };
  // Six different dishes that everybody can look up.
  const { rows } = await db.query<{ id: string; name: string; price: number }>(`SELECT DISTINCT ON (k.kind) d.id, d.name, d.price_paise / 100 AS price FROM unnest(ARRAY['Gulab Jamun','Peanut Chikki','Fruit Custard','Jeera Rice','Egg Fried Rice','Butter Chicken'])
    WITH ORDINALITY AS k(kind, at) JOIN dishes d ON d.name LIKE k.kind || '%' JOIN restaurants r ON r.id=d.restaurant_id AND r.city='Bengaluru' AND r.is_open AND r.open_hours='10:00-23:00' ORDER BY k.kind, d.id`);
  const order = ['Gulab Jamun', 'Peanut Chikki', 'Fruit Custard', 'Jeera Rice', 'Egg Fried Rice', 'Butter Chicken'];
  const dishes = order.map(kind => rows.find(d => d.name.startsWith(kind))!);
  const on = { limits, topic: {}, screenDishIds: dishes.map(d => d.id) };
  return { app, db, dishes, on, asked: () => asked };
}

for (const mode of ['a model', 'no model'] as const) test(`a question about a label is answered from the label, with ${mode}, and never by a model`, async t => {
  const { app, dishes, on, asked } = await table(t, mode);
  // Six dishes could be meant, so Genie asks. The answer to that is enough.
  const which = (await app.ask('does it have nuts?', on)).answer;
  assert.match(which.says, /^Which (?:dish|one)/);
  assert.match((await app.ask('the second one', on)).answer.says, /Peanut Chikki.*peanut/);
  const questions: [string, RegExp, number?][] = [
    ['Read the label for the first', /Gulab Jamun.*dairy and gluten/],
    ["What's in the second one?", /Peanut Chikki.*peanut/],
    ['Does the gulab jamun have milk?', /^Gulab Jamun.* has dairy on its label\.$/],
    ['is there any dairy in the fourth one', /^Jeera Rice.* has no dairy on its label\.$/],
    ['ingredients of the third dish', /Fruit Custard.*dairy/],
    ['show me the allergens for number 5', /Egg Fried Rice.*egg and soy/],
    ['Is it gluten free?', /^Gulab Jamun.* has gluten on its label\.$/, 0],
    ['which of these have egg?', /Egg Fried Rice/],
    ['does this contain peanuts', /^Peanut Chikki.* has peanut on its label\.$/, 1],
    ['Kya pehle wale mein dairy hai?', /^Gulab Jamun.* ke label par dairy hai\.$/],
    ['isme kya hai', /Gulab Jamun.*dairy.*gluten/, 0],
    ['doosre wale mein moongphali hai kya', /^Peanut Chikki.* ke label par peanut hai\.$/],
    ['chauthe ka label batao', /Jeera Rice/],
  ];
  for (const [text, want, opened] of questions) {
    const { answer } = await app.ask(text, { ...on, ...(opened !== undefined && { openDishId: dishes[opened]!.id }) });
    assert.match(answer.says, want, text);
    assert.deepEqual([answer.lead, answer.table, answer.failure, answer.cart.lines, answer.limits], [null, null, null, [], nothing], text);
  }
  // Whoever names an allergy gets the answer, and is told that it counts from now on.
  const { says, limits } = (await app.ask('is the second one safe for a peanut allergy?', on)).answer;
  assert.match(says, /^Peanut Chikki.* has peanut on its label\. It isn't for you\. I'll leave out peanut in this chat\./);
  assert.deepEqual(limits.avoid, ['peanut']);
  assert.equal(asked(), 0);
});

for (const mode of ['a model', 'no model'] as const) test(`a question that asks several things gets all the answers, with ${mode}`, async t => {
  const { app, dishes, on, asked } = await table(t, mode);
  const price = (i: number) => '₹' + dishes[i]!.price;
  const questions: [string, RegExp, number?][] = [
    ['is the first one spicy and does it have dairy?', /^Gulab Jamun.* has dairy on its label\. It isn't spicy at all, \d out of 5\.$/],
    ['how much is the second one and does it have nuts?', new RegExp(`^Peanut Chikki.* has peanut on its label\\. It costs ${price(1)}\\.$`)],
    ['is the first one veg and under 50?', new RegExp(`^Gulab Jamun is vegetarian\\. It costs ${price(0)}, so it isn't under ₹50\\.$`)],
    ['which of these are veg and have no dairy?', /^Peanut Chikki and Jeera Rice are vegetarian with no dairy on the label\. The others aren't\.$/],
    ['which of these are vegetarian or have egg?', /^Gulab Jamun, .+ and Egg Fried Rice are vegetarian or with egg on the label\. The other one isn't\.$/],
    ['which of these are spicy?', /^(?:None of these is spicy\. The closest is|.+ spicy\.)/],
    ['which of these is the cheapest without dairy?', /^The cheapest with no dairy on the label is (?:Peanut Chikki|Jeera Rice|Egg Fried Rice)/],
    // The label tells what is in a dish that is marked vegetarian.
    ['is it vegan?', /^No, Fruit Custard.* has dairy on its label\.$/, 2], ['is it vegan?', /^Jeera Rice is vegetarian, with no dairy or egg on its label\.$/, 3], ['kya yeh vegan hai?', /^Nahi, Fruit Custard ke label par dairy hai\.$/, 2],
    ['which of these are vegan?', /^Peanut Chikki and Jeera Rice are vegetarian with no dairy or egg on the label\. The others aren't\.$/],
    // These have both answers in them. Nothing is left out from now on.
    ['egg or no egg?', /^Egg Fried Rice.* has egg on its label\.$/, 4], ['egg hai ya nahi?', /^Jeera Rice ke label par egg nahi hai\.$/, 3], ['veg or non veg?', /^Butter Chicken isn't vegetarian\. It has meat or fish\.$/, 5], ['spicy or mild?', /^Gulab Jamun isn't spicy at all, \d out of 5\.$/, 0],
  ];
  for (const [text, want, opened] of questions) {
    const { answer } = await app.ask(text, { ...on, ...(opened !== undefined && { openDishId: dishes[opened]!.id }) });
    assert.match(answer.says, want, text);
    assert.deepEqual([answer.lead, answer.failure, answer.cart.lines, answer.limits], [null, null, [], nothing], text);
  }
  // "Add it" is the dish that the answer named, and not the cheapest of all.
  const { says } = (await app.ask('which of these has egg and is the cheapest?', on)).answer;
  assert.match(says, /^The cheapest with egg on the label is Egg Fried Rice/);
  assert.deepEqual((await app.ask('add it', on)).answer.cart.lines.map(l => l.dish.id), [dishes[4]!.id]);
  // And the same about what they are ordering.
  const [cart, late] = [(await app.ask('does my order have egg, and how much is it?', on)).answer.says, (await app.ask('is my order vegan?', on)).answer.says];
  assert.match(cart, /^Egg Fried Rice.* has egg on its label\. The whole order comes to ₹\d+ and takes about \d+ minutes\.$/);
  assert.match(late, /^No, Egg Fried Rice has egg but no meat\.$/);
  const { review } = await app.review();
  await app.place(review);
  assert.match((await app.ask('does my order have egg, and when does it come?', on)).answer.says, /^Egg Fried Rice.* has egg on its label\. Egg Fried Rice.* with the kitchen\. It should arrive around/);
  assert.equal(asked(), 0);
});

// Kitchens have names of their own. A question about one of them is never about the dish they looked at last.
for (const mode of ['a model', 'no model'] as const) test(`a question about a kitchen is answered about that kitchen, with ${mode}`, async t => {
  const { app, dishes, on, asked } = await table(t, mode);
  const questions: [string, RegExp][] = [
    ['how long is dosa junction 7 open?', /^Dosa Junction 7 is open now, until 11:00 pm\.$/],
    ['is Dosa Junction 7 open and how far is it?', /^Dosa Junction 7 is open now, until 11:00 pm\. It's 4\.4 km away\.$/],
    ['what rating does Dosa Junction 7 have?', /^Dosa Junction 7 is rated 3\.6 out of 5\.$/],
    ['dosa junction 7 kitna door hai?', /^Dosa Junction 7 4\.4 km door hai\.$/],
    ['how long does Dosa Junction 7 take?', /^Dosa Junction 7 is 4\.4 km away\. How long it takes depends on the dish\.$/],
    ['is Dosa Junction 7 open at 11:30 pm?', /^No, Dosa Junction 7 isn't open at 11:30 pm\./],
    ['is dosa junction 99 open?', /^There's no kitchen called Dosa Junction 99 in Bengaluru\. Please check the name\.$/],
    // The table has a butter chicken, and it comes from somewhere else.
    ['how much is the butter chicken from Dosa Junction 7?', /^Dosa Junction 7 doesn't have butter chicken\.$/],
    ['does the rasmalai from dosa junction 7 have nuts?', /^Rasmalai has tree nut on its label\.$/],
    // The name is written the way it is on the menu.
    ['is the first one from dosa co 25?', /^(?:Yes|No), Gulab Jamun.* (?:is|isn't) from Dosa Co 25\./],
  ];
  for (const [text, want] of questions) {
    const { answer } = await app.ask(text, { ...on, openDishId: dishes[5]!.id });
    assert.match(answer.says, want, text);
    assert.deepEqual([answer.lead, answer.failure, answer.cart.lines], [null, null, []], text);
  }
  assert.equal(asked(), 0);
});

for (const mode of ['a model', 'no model'] as const) test(`"which of these is the cheapest, and how long does it take?" is two questions about the table, with ${mode}`, async t => {
  const { app, db, dishes, on } = await table(t, mode);
  const cheapest = dishes.toSorted((a, b) => a.price - b.price)[0]!;
  const { says } = (await app.ask('which of these is the cheapest, and how long does it take?', on)).answer;
  const name = cheapest.name.replace(/ \(.+/, '');
  assert.match(says, new RegExp(`^The cheapest is ${name}.* ₹${cheapest.price}\\. It takes about \\d+ minutes to reach you\\.$`));
  assert.match((await app.ask('inme se sabse sasti kaunsi hai aur kitni der lagegi?', on)).answer.says, new RegExp(`^Sabse sasti ${name}.* ₹${cheapest.price}\\. Ismein \\d+ minute lagenge\\.$`));
  // Two cost the same: then "it" is neither of them, and "add it" has to ask.
  const { rows } = await db.query<{ id: string }>(`SELECT DISTINCT ON (kind) id FROM (SELECT d.id, split_part(d.name, ' (', 1) AS kind FROM dishes d JOIN restaurants r ON r.id=d.restaurant_id
    WHERE r.name='Dosa Junction 7' AND d.price_paise=14800) AS same ORDER BY kind LIMIT 2`);
  const two = { ...on, screenDishIds: rows.map(row => row.id) };
  assert.match((await app.ask('which of these is the cheapest, and how long does it take?', two)).answer.says, /^They are all the same, ₹148\. .+: \d+ min\. .+: \d+ min\.$/);
  const unsure = (await app.ask('add it', two)).answer;
  assert.deepEqual(unsure.cart.lines, []);
});

// "My order" is the bill, and once the bill is empty it is the order on its way.
for (const mode of ['a model', 'no model'] as const) test(`what is in an order is answered from its labels, with ${mode}`, async t => {
  const { app, dishes, on, asked } = await table(t, mode);
  await app.order(dishes[0]!.id, 1);
  const questions: [string, RegExp][] = [
    ['Does my order have dairy?', /^Gulab Jamun.* has dairy on its label\.$/], ['is ther any penut in my order', /^Gulab Jamun.* has no peanut on its label\.$/], ['mere order mein nuts toh nahi?', /^Gulab Jamun.* ke label par peanut ya tree nut nahi hai\.$/],
    ['what are the allergens in my cart?', /^Gulab Jamun.* has dairy and gluten on its label\.$/], ['Compare the allergens of the first two', /^Gulab Jamun: dairy and gluten\. Peanut Chikki: peanut\.$/],
  ];
  const all = async () => { for (const [text, want] of questions) { const { answer } = await app.ask(text, on); assert.match(answer.says, want, text); assert.deepEqual(answer.limits.avoid, [], text); } };
  await all();
  const { review } = await app.review();
  await app.place(review);
  await all();
  assert.equal(asked(), 0);
});

// Nine things that went wrong on the old table. Each of them is a whole message with its answer.
for (const mode of ['a model', 'no model'] as const) test(`short answers and changes of mind mean the same on the table, with ${mode}`, async t => {
  const { app, dishes, on } = await table(t, mode);
  const clear = async () => { for (const { dish } of (await app.call<{ lines: { dish: { id: string } }[] }>('cart')).lines) await app.order(dish.id, 0); };
  // "Add it" after a question about one dish.
  await app.ask('what does the second one cost?', on);
  assert.deepEqual((await app.ask('add it', on)).answer.cart.lines.map(l => l.dish.id), [dishes[1]!.id]);
  await clear();
  // Any of the six can be chosen, not only the first three.
  for (const [text, at] of [['the fourth one', 3], ['add the fifth one', 4], ['sixth', 5]] as const) {
    const { lead, cart } = (await app.ask(text, on)).answer;
    assert.deepEqual([lead, cart.lines.map(l => l.dish.id)], ['bill', [dishes[at]!.id]], text);
    await clear();
  }
  // Looking never adds anything, and neither does liking.
  for (const text of ['is the second one vegetarian?', 'is there a veg dish here?', 'I like the first one']) {
    const { lead, cart, limits } = (await app.ask(text, on)).answer;
    assert.deepEqual([lead, cart.lines, limits], [null, [], nothing], text);
  }
  assert.deepEqual((await app.ask('yes', on)).answer.cart.lines.map(l => l.dish.id), [dishes[0]!.id], 'the yes is about the one they like');
  await clear();
  // Changes of mind about the limits.
  const tight = { ...on, limits: { ...nothing, price: 300, diet: 'vegetarian' as const, avoid: ['dairy' as const] } };
  const free = (await app.ask('any price is fine', tight)).answer;
  assert.deepEqual([free.lead, free.limits], ['results', { ...tight.limits, price: null }]);
  const eggs = (await app.ask('eggs are fine', tight)).answer;
  assert.deepEqual([eggs.lead, eggs.limits], ['results', { ...tight.limits, diet: 'eggetarian' }]);
  const everywhere = (await app.ask('from any kitchen', { ...tight, kitchen: 'R001' })).answer;
  assert.deepEqual([everywhere.lead, everywhere.kitchen, everywhere.limits], ['results', null, tight.limits]);
  const fresh = (await app.ask('start over', tight)).answer;
  assert.deepEqual([fresh.lead, fresh.limits], ['results', { ...nothing, avoid: ['dairy'] }], 'only the allergy stays');
});
