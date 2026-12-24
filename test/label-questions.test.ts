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
  const { rows } = await db.query<{ id: string; name: string }>(`SELECT DISTINCT ON (k.kind) d.id, d.name FROM unnest(ARRAY['Gulab Jamun','Peanut Chikki','Fruit Custard','Jeera Rice','Egg Fried Rice','Butter Chicken'])
    WITH ORDINALITY AS k(kind, at) JOIN dishes d ON d.name LIKE k.kind || '%' JOIN restaurants r ON r.id=d.restaurant_id AND r.city='Bengaluru' AND r.is_open AND r.open_hours='10:00-23:00' ORDER BY k.kind, d.id`);
  const order = ['Gulab Jamun', 'Peanut Chikki', 'Fruit Custard', 'Jeera Rice', 'Egg Fried Rice', 'Butter Chicken'];
  const dishes = order.map(kind => rows.find(d => d.name.startsWith(kind))!);
  const on = { limits, topic: {}, screenDishIds: dishes.map(d => d.id) };
  return { app, dishes, on, asked: () => asked };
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
