// Private working directory, no credentials or external requests.
import assert from 'node:assert/strict';
import { limitsFor, reserve } from '../src/genie/allowance.ts';
import { configuredProvider } from '../src/genie/provider.ts';

const env = { GROQ_API_KEY: 'offline', LLM_PROVIDER: 'groq' };
const request = { system: 'x'.repeat(8000), intent: 'hello', functions: [] };
let sent = 0;
let cached = 0;
globalThis.fetch = async () => {
  sent++;
  return Response.json({
    choices: [{ message: { tool_calls: [{ function: { name: 'find', arguments: '{}' } }] } }],
    usage: { total_tokens: 2300, prompt_tokens: 2000, completion_tokens: 300, prompt_tokens_details: { cached_tokens: cached } },
  });
};
const real = Date.now;
let ahead = 0;
Date.now = () => real() + ahead;
const took = async (work: Promise<unknown>) => { const from = real(); const error = await work.then(() => undefined, e => e.code); return { error, ms: real() - from }; };
const full = () => { const limits = limitsFor('groq', env)!; for (let i = 0; i < 10; i++) try { reserve('groq', limits, 1)(200, { used: 1 }); } catch { return; } };

// The minute is full, and it passes while they wait: the message is answered, and nobody writes it twice.
full();
setTimeout(() => { ahead += 60_000; }, 700);
const waited = await took(configuredProvider(env).propose(request, 'test'));
assert.equal(waited.error, undefined);
assert.ok(waited.ms >= 600 && waited.ms < 4000, `${waited.ms} ms`);
assert.equal(sent, 1);

// It stays full: after five seconds, and not at once, Genie says so. Nothing is sent.
full();
const gaveUp = await took(configuredProvider(env).propose(request, 'test'));
assert.equal(gaveUp.error, 'GENIE_BUSY');
assert.ok(gaveUp.ms >= 4900 && gaveUp.ms < 7000, `${gaveUp.ms} ms`);
assert.equal(sent, 1);

// What the provider has kept from the last message counts towards no limit, so it isn't set aside again.
// 2,800 for the first, 1,000 for each one after it: seven fit into a minute of 8,000, and without this only two would.
ahead += 120_000;
cached = 1800;
const model = configuredProvider(env, 0);
for (let i = 0; i < 7; i++) assert.equal((await took(model.propose(request, 'test'))).error, undefined, `message ${i + 1}`);
assert.equal(sent, 8);

// The day is full: no waiting helps, so it says so at once.
ahead += 86_400_000 * 2;
const day = { ...env, GROQ_RPD: '1' };
await configuredProvider(day).propose(request, 'test');
const daily = await took(configuredProvider(day).propose(request, 'test'));
assert.equal(daily.error, 'GENIE_DAILY');
assert.ok(daily.ms < 500, `${daily.ms} ms`);
