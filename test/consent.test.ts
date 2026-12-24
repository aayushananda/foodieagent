import { test } from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './genie-helpers.ts';

test('questions, conditions and denials retire approval, affirmative edit needs its own confirmation', async t => {
  let approved = false;
  let attempted = 0;
  const h = await harness({ synthetic: true, hooks: { onCall(name) {
    if (name === 'place_order' && !approved) {
      attempted++;
      throw new Error('Unexpected purchase proposal intercepted before dispatch');
    }
  } } });
  t.after(h.cleanup);
  const { web, effects } = h;
  await web.say('Find meals');
  const initial = await web.say('The first dish');
  assert.equal(initial.quote?.total, 240);
  let quotes = 1;
  for (const text of ['Yes?', 'Yes, only if it arrives in ten minutes', 'Yes, do not place it', 'Yes, if you can make it two', "Yes, don't make it two"]) {
    const result = await web.say(text);
    assert.equal(attempted, 0, text);
    assert.deepEqual(result.cart, initial.cart, text);
    assert.equal(result.quote, undefined, text);
    // The approval is gone, so a yes shows the total once more and places nothing.
    assert.equal((await web.say('Yes')).quote?.total, 240);
    assert.equal(attempted, 0);
    quotes++;
    assert.deepEqual(await effects(), { edits: 1, orders: 0, quotes });
  }
  const revised = await web.say('Yes, but make it two');
  assert.equal(revised.quote?.total, 480);
  assert.deepEqual(await effects(), { edits: 2, orders: 0, quotes: quotes + 1 });
  approved = true;
  assert.equal((await web.say('Yes, place the order')).order?.total, 480);
  assert.deepEqual(await effects(), { edits: 2, orders: 1, quotes: quotes + 1 });
});

for (const paise of [200000, 200001]) test('consent for ' + paise + ' paise is bound to the quoted amount', async t => {
  const h = await harness({ synthetic: true, budget: 2500 });
  t.after(h.cleanup);
  await h.db.query("UPDATE dishes SET price_paise=$1 WHERE id='A'", [paise]);
  await h.web.say('Find meals');
  const quote = await h.web.say('The second dish');
  assert.equal(quote.quote?.total, paise / 100);
  let result = await h.web.say('Yes');
  if (paise > 200000) {
    assert.equal(result.pending, 'extra');
    assert.match(result.message!, /₹2,000\.01/);
    assert.deepEqual(result.cart, quote.cart);
    assert.deepEqual(await h.effects(), { orders: 0, edits: 1, quotes: 1 });
    result = await h.web.say('Confirm');
  }
  assert.equal(result.order?.total, paise / 100);
  assert.equal(result.cart.lines.length, 0);
  assert.deepEqual(await h.effects(), { orders: 1, edits: 1, quotes: 1 });
});

test('missing referents ask one useful question while a real concurrent change requires review', async t => {
  const h = await harness({ synthetic: true });
  t.after(h.cleanup);
  for (const text of ['Make it two', 'Add that one']) {
    const answer = await h.web.say(text);
    assert.match(answer.message!, /(?:empty|no dishes in front of us yet)\. What would you like to eat\?$/);
    assert.deepEqual(h.web.tools, ['view_cart']);
  }
  const options = await h.web.say('Find meals');
  await h.db.query('UPDATE principals SET profile_revision=profile_revision+1 WHERE id=$1', [h.owner]);
  const stale = await h.web.say('The second dish');
  assert.match(stale.message!, /changed/);
  await assert.rejects(h.web.say('The second dish', options.version), /STALE_TURN/);
  assert.deepEqual(await h.effects(), { edits: 0, quotes: 0, orders: 0 });
});
