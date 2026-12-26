import { test } from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './genie-helpers.ts';

test('cost questions resolve an explicit count without editing or granting approval', async t => {
  const h = await harness({ synthetic: true, budget: 1000 });
  t.after(h.cleanup);
  await h.web.say('Find meals');
  const before = await h.web.say('The second dish');
  const inquiry = await h.web.say('What would three cost?');
  assert.match(inquiry.message!, /₹810.*haven't changed it/);
  assert.deepEqual(inquiry.cart, before.cart);
  assert.deepEqual(h.web.tools, ['view_cart']);
  assert.equal((await h.web.say('Yes')).order, undefined);
  const edit = await h.web.say('Make it three');
  assert.equal(edit.quote?.total, 810);
  assert.deepEqual(await h.effects(), { edits: 2, orders: 0, quotes: 3 });
});

test('an ordinal kitchen reference cannot select a dish at the only displayed kitchen', async t => {
  const h = await harness({ synthetic: true });
  t.after(h.cleanup);
  const page = await h.web.say('Find meals');
  assert.equal(page.choices.length, 2);
  const reply = await h.web.say('The second restaurant');
  assert.equal(reply.cart.total, 0);
  assert.deepEqual(await h.effects(), { edits: 0, orders: 0, quotes: 0 });
  assert.deepEqual(reply.choices, page.choices);
  assert.equal((await h.web.say('The second dish')).quote?.total, 270);
});

test('a safety question uses recorded evidence and retires the preceding approval', async t => {
  const h = await harness({ synthetic: true });
  t.after(h.cleanup);
  await h.web.say('Find meals');
  const preview = await h.web.say('The second dish');
  const reply = await h.web.say('Yes, wait, does it contain peanuts?');
  assert.match(reply.message!, /peanut/i);
  assert.match(reply.message!, /^Meal A has no peanut on its label\. If your allergy is serious, check with the kitchen too\./);
  assert.deepEqual(reply.cart, preview.cart);
  assert.equal(reply.quote, undefined);
  // The approval is gone, so a yes only shows the total again.
  assert.equal((await h.web.say('Yes')).order, undefined);
  assert.deepEqual(await h.effects(), { edits: 1, orders: 0, quotes: 2 });
});

test('lost add and failed readback show reconciled status with one durable mutation', async t => {
  let first = true;
  const h = await harness({ synthetic: true, hooks: {
    onCall(name, recovery) {
      if (name === 'add_to_cart' && recovery && first) { first = false; throw new Error('readback lost'); }
    },
    afterResponse(name) { if (name === 'add_to_cart' && first) throw new Error('lost add response'); },
  } });
  t.after(h.cleanup);
  await h.web.say('Find meals');
  await h.web.say('The first dish');
  const restored = await h.web.read();
  assert.equal(restored.cart.total, 240);
  assert.equal(restored.uncertain, false);
  assert.equal(restored.history.at(-1)?.text, restored.message);
  // A yes only shows the total. Nothing was approved.
  assert.equal((await h.web.say('Yes')).order, undefined);
  assert.deepEqual(await h.effects(), { edits: 1, quotes: 1, orders: 0 });
});

test('interrogative consent and quantity variants remain read-only', async t => {
  const h = await harness({ synthetic: true, budget: 2000 });
  t.after(h.cleanup);
  await h.web.say('Find meals');
  const quote = await h.web.say('The first dish');
  const question = await h.web.say('Yes?');
  assert.equal(question.order, undefined);
  for (const [text, total] of [['How much for 4?', '₹960'], ['Would seven servings cost more?', '₹1,680']] as const) {
    const answer = await h.web.say(text);
    assert.ok(answer.message!.includes(total));
    assert.deepEqual(answer.cart, quote.cart);
  }
  assert.deepEqual(await h.effects(), { edits: 1, quotes: 1, orders: 0 });
});

test('kitchens are counted once in display order and require a separate dish selection', async t => {
  const h = await harness({ copy: true });
  t.after(h.cleanup);
  const page = await h.web.say('Find a spicy meal under ₹300 in 30 minutes');
  const names = [...new Set(page.choices.map(c => c.restaurant))];
  assert.ok(names.length > 1);
  const kitchen = await h.web.say('The second kitchen');
  // The wish stays the same. Everything from this kitchen that fits it is here, with the dishes they had seen already.
  assert.ok(kitchen.choices.every(c => c.restaurant === names[1] && c.spice >= 3 && c.total < 300 && c.eta <= 30));
  for (const c of page.choices.filter(c => c.restaurant === names[1])) assert.ok(kitchen.choices.some(d => d.dishId === c.dishId));
  assert.equal((await h.effects()).edits, 0);
  const dish = await h.web.say('The first dish');
  assert.equal(dish.cart.restaurant, names[1]);
  assert.equal(dish.quote?.lines[0]?.name, kitchen.choices[0]?.name);
});

test('a fresh affirmative cannot place a quote at the exact expiry boundary', async t => {
  const instant = new Date('2026-12-21T19:30:00+05:30');
  const h = await harness({ synthetic: true, instant });
  t.after(h.cleanup);
  await h.web.say('Find meals');
  const before = await h.web.say('The second one');
  instant.setTime(Date.parse(before.quote!.expires));
  const expired = await h.web.say('Yes, place that order');
  assert.match(expired.message!, /only good for five minutes/);
  assert.equal(expired.quote, undefined);
  assert.deepEqual(expired.cart, before.cart);
  assert.equal((await h.web.say('Yes')).order, undefined);
  assert.deepEqual(await h.effects(), { orders: 0, edits: 1, quotes: 2 });
});

test('the model never sees a line, an operation or any other handle, and only an answer to Genie has a tool more', async t => {
  const { testProvider } = await import('../scripts/test-provider.ts');
  const starts = new Set<string>();
  let asked = 0;
  const h = await harness({ synthetic: true, provider: { ...testProvider, async propose(req, owner) {
    asked++;
    assert.doesNotMatch(JSON.stringify(req), /cart_id|line_id|operation_id|expected_revision|confirmation_id|restaurant_id|dish_id/);
    // The tool for an answer goes along when Genie has asked something. It comes last, so everything before it stays the same.
    const { wants } = JSON.parse(req.intent);
    assert.equal(req.functions.length, wants ? 6 : 5);
    starts.add(JSON.stringify([req.system, req.functions.slice(0, 5)]));
    return testProvider.propose(req, owner);
  } } });
  t.after(h.cleanup);
  await h.web.say('Find meals');
  await h.web.say('The second dish');
  await h.web.say('Make it two');
  await h.web.say('Yes');
  const swap = await h.web.say('Swap it for two of those');
  assert.equal(swap.quote?.total, 480);
  assert.ok(asked > 1);
  assert.equal(starts.size, 1);
  assert.deepEqual(await h.effects(), { edits: 2, quotes: 2, orders: 0 });
});
