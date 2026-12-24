// Run with node scripts/genie-profile.ts after npm run setup. No keys or model calls.
// Use the same serialized payload as the Groq adapter, with four UTF-8 bytes per
// token. The output estimate covers the function and arguments, not hidden reasoning.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { harness } from '../test/genie-helpers.ts';
import { groqAttempt, groqUsage } from '../src/genie/metrics.ts';
import { estimateTokens, groqPayload, searchPlans, type Provider } from '../src/genie/provider.ts';
import { testProvider } from './test-provider.ts';
import { report } from './genie-report.ts';

const log = mkdtempSync('.local/offline-') + '/turns.jsonl';
process.env.GENIE_TURN_LOG = log;
const offline: Provider = {
  label: 'Offline estimate',
  plans: searchPlans,
  async propose(request, owner) {
    const answer = await testProvider.propose(request, owner);
    const input = JSON.stringify(groqPayload(request));
    const output = JSON.stringify({ name: answer.name, arguments: JSON.stringify(answer.args) });
    groqAttempt();
    groqUsage(estimateTokens(input), estimateTokens(output), 0, true);
    return answer;
  },
};
const h = await harness({ synthetic: true, provider: offline });
try {
  const web = h.web;
  assert.equal((await web.say('Find a spicy veg meal under ₹500 in 30 minutes, no peanuts')).choices.length, 2);
  assert.equal((await web.say('First one')).quote?.total, 240);
  assert.equal((await web.say('Make it two')).quote?.total, 480);
  assert.equal((await web.say('Review my basket')).pending, 'approve');
  const order = (await web.say('Yes')).order!;
  assert.equal((await web.say('Where is my order?')).order?.id, order.id);
  assert.deepEqual(await h.effects(), { edits: 2, quotes: 3, orders: 1 });
  const rows = report(log);
  assert.deepEqual(rows.map(r => r.kind), ['search','add','quantity','review','confirm','track']);
  assert.deepEqual(rows.map(r => r.requests), [1,0,0,0,0,0]);
  assert.ok(rows.every(r => r.firstMs !== null && r.firstMs <= r.totalMs));
  console.log('Offline log', log);
} finally {
  await h.cleanup();
}
