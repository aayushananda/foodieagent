import { test } from 'node:test';
import assert from 'node:assert/strict';
import { thanIt } from '../src/genie/than.ts';
import { kindOf } from '../src/names.ts';
import { nothing, open } from './table-helpers.ts';

// "A cheaper one", on the page of a dish, is cheaper than that dish. Nobody has to ask the model for that.

const pune = { profile: { city: 'Pune' } };

test('"a cheaper one" is measured by the dish that is open, the same kind first', async t => {
  let calls = 0;
  const { app } = await open(t, { ...pune, provider: { label: 'Offline', async propose() { calls++; return { name: 'find', args: { with: ['pani puri'], limits: ['price<=900'], sort: 'least price' } }; } } });
  const on = (dish: { id: string }, text: string, more: object = {}) => app.ask(text, { limits: nothing, screenDishIds: [dish.id], openDishId: dish.id, ...more }).then(({ answer }) => answer);
  const { dishes } = await app.search({}, { topic: { with: ['pani puri'], sort_by: 'total_inr', sort_order: 'desc' } });
  const dear = dishes[0]!;
  for (const text of ['Show me a cheaper one', 'cheaper pls', 'isse sasta kuch hai kya?', 'is there a cheaper one?']) {
    const { table, limits, says } = await on(dear, text);
    assert.ok(table!.dishes.length && table!.dishes.every(d => d.price < dear.price && kindOf(d.name) === 'Pani Puri'), `${text}: ${says}`);
    // It is no limit for the order, so a second portion or a bread may still go on.
    assert.equal(limits.price, null, text);
  }
  assert.equal(calls, 0);
  // With more words the model reads it, and the open dish is still the measure.
  const mine = await on(dear, 'my flatmate says there must be a cheaper one around here somewhere');
  assert.ok(calls > 0 && mine.table!.dishes.every(d => d.price < dear.price), mine.says);
});

test('when no dish of that kind is cheaper, Genie says so and shows others that are', async t => {
  const { app } = await open(t, pune);
  const { dishes } = await app.search({}, { topic: { with: ['rogan josh'], sort_by: 'total_inr', sort_order: 'asc' } });
  const least = dishes[0]!;
  const { answer } = await app.ask('Show me a cheaper one', { limits: nothing, screenDishIds: [least.id], openDishId: least.id });
  assert.match(answer.says, /^There is no cheaper Rogan Josh for you right now\. /);
  assert.ok(answer.table!.dishes.every(d => d.price < least.price));
  // What they avoid still holds.
  const safe = await app.ask('Show me a cheaper one', { limits: { ...nothing, avoid: ['peanut', 'gluten'] }, screenDishIds: [least.id], openDishId: least.id });
  assert.ok(safe.answer.table!.dishes.length && safe.answer.table!.dishes.every(d => !d.allergens.some(label => ['peanut', 'gluten'].includes(label))));
});

test('quicker, milder and spicier work the same way, and a question about the dish is no search', async t => {
  assert.deepEqual(['something quicker please', 'a milder one', 'thoda kam teekha', 'a spicier one'].map(text => thanIt(text)?.sort), [
    { by: 'eta_minutes', down: false }, { by: 'spice_level', down: false }, { by: 'spice_level', down: false }, { by: 'spice_level', down: true }]);
  for (const text of ['is it cheaper?', 'is it cheaper than the second one?', 'the cheapest one', 'cheaper than 200', 'make it cheaper', 'add a cheaper one', 'why is it cheaper?', 'which one is cheaper']) assert.equal(thanIt(text), null, text);
  const { app } = await open(t, pune);
  const [hot] = (await app.search({}, { topic: { with: ['pav bhaji'], sort_by: 'spice_level', sort_order: 'desc' } })).dishes;
  const { answer } = await app.ask('a milder one', { limits: nothing, screenDishIds: [hot!.id], openDishId: hot!.id });
  assert.ok(answer.table!.dishes.length && answer.table!.dishes.every(d => d.spice < hot!.spice), answer.says);
});
