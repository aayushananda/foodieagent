import { test } from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './genie-helpers.ts';
import { Gateway } from '../src/genie/client.ts';
import { Conversations } from '../src/genie/store.ts';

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
  // An empty answer says why, and which limit is in the way.
  assert.equal(direct.nothing_fits?.code, 'ALLERGEN_CONFLICT');
  assert.deepEqual(direct.nothing_fits?.conflicting_allergens, ['dairy']);
  assert.deepEqual(direct.nothing_fits?.limits, ['exclude_allergens']);
  const page = await h.web.say('Find meals');
  const reply = await h.web.say('Add the second dish without milk');
  // Genie stops here already. That the tool refuses it as well is checked in genie-live.test.ts.
  assert.deepEqual(h.web.tools, ['view_cart']);
  assert.match(reply.message!, /has dairy, and you avoid it/);
  assert.deepEqual(reply.cart, page.cart);
  assert.deepEqual(reply.avoid.sort(), ['dairy','peanut']);
  const empty = await h.web.say('Find dosa');
  assert.match(empty.message!, /has dairy, and you avoid dairy/);
  assert.equal(empty.choices.length, 0);
  const cheap = await h.web.say('Find dosa under ₹100');
  assert.equal(cheap.message, 'The closest dosa has dairy and costs ₹170 more than your limit.');
  const unknown = await h.web.say('Find dosa without sesame');
  assert.match(unknown.message!, /labels here don't mention that allergy, so nobody can tell/);
  assert.equal(unknown.choices.length, 0);
  assert.deepEqual(await h.effects(), { orders: 0, quotes: 0, edits: 0 });
});
