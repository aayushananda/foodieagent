import { test } from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './genie-helpers.ts';
import { Gateway } from '../src/genie/client.ts';
import { Conversations } from '../src/genie/store.ts';
import { searchInput } from '../src/contract.ts';
import type { Proposal } from '../src/genie/provider.ts';

const read = (args: Proposal['args']) => ({ name: 'search_restaurants', args });
test('identical unconstrained requests admit either read at MCP but only the exact planner match in chat', async t => {
  const intents: string[] = [];
  for (const answer of [read({ limit: 3 }), read({ limit: 2 }),
    { name: 'add_to_cart', args: { dish_id: 'B', quantity: 1 } }, read({ restaurant_id: 'other', limit: 3 })]) {
    const executed: object[] = [];
    const named = 'restaurant_id' in answer.args;
    const h = await harness({ synthetic: true, hooks: { onSearch: args => executed.push(args) },
      provider: { label: 'Offline intervention', async propose(request) {
        assert.deepEqual(request.functions.map(f => f.name), ['search_restaurants']);
        if (!named) intents.push(request.intent);
        return answer;
      } } });
    t.after(h.cleanup);
    const repo = new Conversations(h.db);
    const { version } = await repo.read(h.owner);
    const direct = new Gateway(h.port, repo, { owner: h.owner, token: h.token }, version, () => {});
    for (const limit of [2, 3]) {
      const args = searchInput.parse({ limit });
      assert.equal((await direct.call('search_restaurants', args)).matches.length, 2);
    }
    const result = await h.web.say(named ? 'Find a meal from Kitchen' : 'Find a meal');
    const agreed = answer.args.limit === 3 && !named;
    assert.deepEqual(executed, agreed ? [{ limit: 3 }] : []);
    assert.deepEqual(h.web.tools, agreed ? ['view_cart', 'search_restaurants'] : ['view_cart']);
    assert.equal(result.choices.length, agreed ? 2 : 0);
    if (!agreed) assert.match(result.message!, /blocked.*did not match/);
    assert.equal(result.cart.revision, 0);
    assert.deepEqual(await h.effects(), { edits: 0, quotes: 0, orders: 0 });
  }
  assert.equal(intents.length, 3);
  assert.equal(new Set(intents).size, 1);
  assert.deepEqual(JSON.parse(intents[0]!).requirements, { 'maximum suggestions to show': 3 });
});
