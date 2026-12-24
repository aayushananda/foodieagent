// Private working directory, no credentials or external requests.
import assert from 'node:assert/strict';
import { limitsFor, reserve } from '../src/genie/allowance.ts';
import { configuredProvider } from '../src/genie/provider.ts';
import { serverConfig } from '../src/genie/config.ts';

const plan = limitsFor('groq', {})!;
assert.deepEqual(plan, { rpm: 10, rpd: 100, tpm: 8000, tpd: 200000 });
assert.equal(limitsFor('groq', { GROQ_TPM: '-1' }), undefined);
const env = { GROQ_API_KEY: 'offline', LLM_PROVIDER: 'groq' };
let calls = 0;
const replies: Response[] = [];
globalThis.fetch = async () => {
  calls++;
  return replies.shift()!;
};
const model = configuredProvider(env);
const propose = () => model.propose({ system: '', intent: '', functions: [] }, 'test');
const slow = (seconds: string, reason = 'busy') =>
  Response.json({ error: { message: reason } }, { status: 429, headers: { 'retry-after': seconds } });
const ok = () => Response.json({
  choices: [{ message: { tool_calls: [{ function: { name: 'find', arguments: '{}' } }] } }],
  usage: { total_tokens: 75, prompt_tokens: 50, completion_tokens: 25 },
});
replies.push(slow('8'), ok());
assert.equal((await propose()).name, 'find');
assert.equal(calls, 2);
replies.push(slow('0'), slow('0'));
await assert.rejects(propose(), { code: 'GENIE_BUSY' });
assert.equal(calls, 4);
replies.push(slow('8.01'));
await assert.rejects(propose(), { code: 'GENIE_BUSY' });
await assert.rejects(propose(), { code: 'GENIE_BUSY' });
assert.equal(calls, 5);

let now = Date.now() + 90_000;
Date.now = () => now;
replies.push(slow('900', 'requests per day exceeded'));
await assert.rejects(propose(), { code: 'GENIE_DAILY' });
await assert.rejects(propose(), { code: 'GENIE_DAILY' });
assert.equal(calls, 6);
now = Date.parse(new Date(now + 2 * 86_400_000).toISOString().slice(0, 10) + 'T12:00:00Z');
const busy = { code: 'GENIE_BUSY' }, daily = { code: 'GENIE_DAILY' };
const dispatch = (amount: number) => reserve('groq', plan, amount);
const outstanding = dispatch(7900);
assert.throws(() => dispatch(101), busy);
outstanding(200, { used: 100 });
dispatch(7900)(200, { used: 7900 });
assert.throws(() => dispatch(1), busy);
now += 60_000;
for (let i = 0; i < 10; i++) dispatch(2)(200, { used: 2 });
assert.throws(() => dispatch(1), busy);
now += 60_000;
const raised = limitsFor('groq', { GROQ_RPM: '1000', GROQ_TPM: '250000' })!;
reserve('groq', raised, 191980)(200, { used: 191980 });
assert.throws(() => reserve('groq', raised, 1), daily);
now += 86_400_000;
for (let i = 0; i < 100; i++) reserve('groq', raised, 1)(200, { used: 1 });
assert.throws(() => reserve('groq', raised, 1), daily);
now += 86_400_000;
const overridden = serverConfig({ ...env, GROQ_RPM: '1' }, { GROQ_RPM: '0' }).provider;
replies.push(ok());
await overridden.propose({ system: '', intent: '', functions: [] }, 'test');
await assert.rejects(overridden.propose({ system: '', intent: '', functions: [] }, 'test'), busy);
assert.equal(calls, 7);
