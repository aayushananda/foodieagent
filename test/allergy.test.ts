import { test } from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './genie-helpers.ts';
import { Gateway } from '../src/genie/client.ts';
import { Conversations } from '../src/genie/store.ts';
import { Problem } from '../src/errors.ts';

test('allergy evidence reaches the grant-bound MCP reply while ordinary searches still return empty results', async t => {
  const h = await harness({ synthetic: true });
  t.after(h.cleanup);
  await h.db.query("UPDATE dishes SET name='Dosa', allergens=ARRAY['dairy'] WHERE id='A'");
  const repo = new Conversations(h.db);
  const { version } = await repo.read(h.owner);
  const api = new Gateway(h.port, repo, { owner: h.owner, token: h.token }, version, () => {});
  const args = { query: 'dosa', exclude_allergens: ['dairy'] };
  const direct = await api.call('search_restaurants', args);
  assert.equal(direct.total_matches, 0);
  assert.equal(direct.coverage, 'complete');
  await assert.rejects(api.call('search_restaurants', args, { explainAllergens: true }), error =>
    error instanceof Problem && error.code === 'ALLERGEN_CONFLICT' &&
    JSON.stringify(error.details.conflicting_allergens) === '["dairy"]');
  const page = await h.web.say('Find meals');
  const reply = await h.web.say('Add the second dish without milk');
  assert.deepEqual(h.web.tools, ['view_cart','add_to_cart']);
  assert.match(reply.message!, /excluded allergen.*dairy/);
  assert.deepEqual(reply.cart, page.cart);
  assert.deepEqual(reply.avoid.sort(), ['dairy','peanut']);
  const empty = await h.web.say('Find dosa');
  assert.match(empty.message!, /excluded allergen.*dairy/);
  assert.equal(empty.choices.length, 0);
  const cheap = await h.web.say('Find dosa under ₹100');
  assert.doesNotMatch(cheap.message!, /lists an excluded allergen/);
  const unknown = await h.web.say('Find dosa without sesame');
  assert.match(unknown.message!, /cannot verify/);
  assert.doesNotMatch(unknown.message!, /safe|excluded allergen/);
  assert.deepEqual(h.web.tools, ['view_cart']);
  assert.deepEqual(await h.effects(), { orders: 0, quotes: 0, edits: 0 });
});
