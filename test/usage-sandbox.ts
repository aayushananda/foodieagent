import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { measureTurn, turnLog, turnRow } from '../src/genie/metrics.ts';
import { configuredProvider } from '../src/genie/provider.ts';
import { summarize } from '../scripts/genie-report.ts';

const secret = randomUUID();
const provider = configuredProvider({ LLM_PROVIDER: 'groq', GROQ_API_KEY: secret });
let count = 0;
globalThis.fetch = async () => {
  if (++count === 1) return new Response('', { status: 429, headers: { 'retry-after': '0' } });
  return Response.json({
    choices: [{ message: { tool_calls: [{ function: { name: 'search_restaurants', arguments: '{}' } }] } }],
    usage: { prompt_tokens: 125, completion_tokens: 40, total_tokens: 165,
      prompt_tokens_details: { cached_tokens: 25 }, completion_tokens_details: { reasoning_tokens: 10 } },
  });
};
await measureTurn(() => provider.propose({ intent: secret, functions: [] }, secret));
const raw = readFileSync(turnLog, 'utf8');
assert.ok(!raw.includes(secret));
const row = turnRow.parse(JSON.parse(raw));
assert.equal(row.requests, 2);
assert.equal(row.usage, 'reported');
assert.equal(row.input, 125);
assert.equal(row.output, 40);
assert.equal(row.cached, 25);
assert.equal(summarize([row]).listUSD, 0.00006565);
