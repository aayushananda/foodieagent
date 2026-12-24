// Private test cwd. No inherited provider settings, ledger or network calls.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { attempts, models, reserve } from '../src/genie/allowance.ts';
import { loadServerConfig } from '../src/genie/config.ts';
import { disabled } from '../src/genie/provider.ts';

const fileKey = randomUUID(), envKey = randomUUID();
writeFileSync('.env', [
  'LLM_PROVIDER=gemini', 'GEMINI_API_KEY=' + fileKey, 'GEMINI_MODEL=' + models.gemini,
  'GROQ_API_KEY=' + fileKey, 'GROQ_MODEL=unsupported', 'GENIE_DAILY_LIMIT=1',
].join('\n'), { mode: 0o600 });
let now = Date.parse('2026-12-23T23:59:59Z');
Date.now = () => now;
let calls = 0;
const desired = { name: 'find', args: { with: ['paneer'] } };
globalThis.fetch = async (_url, init) => {
  const headers = new Headers(init?.headers);
  calls++;
  if (headers.has('x-goog-api-key')) {
    assert.ok(headers.get('x-goog-api-key') === fileKey);
    return Response.json({ candidates: [{ content: { parts: [{ functionCall: desired }] } }] });
  }
  assert.ok(headers.get('Authorization') === 'Bearer ' + envKey);
  return Response.json({ choices: [{ message: { tool_calls: [
    { function: { name: desired.name, arguments: JSON.stringify(desired.args) } },
  ] } }] });
};
const file = loadServerConfig().provider;
const request = { system: '', intent: '', functions: [] };
assert.deepEqual(await file.propose(request, 'test'), desired);
await assert.rejects(file.propose(request, 'test'));
assert.equal(calls, 1);
process.env.LLM_PROVIDER = 'groq';
assert.equal(loadServerConfig().provider, disabled);
Object.assign(process.env, { GROQ_API_KEY: envKey, GROQ_MODEL: models.groq, GENIE_DAILY_LIMIT: '2' });
const provider = loadServerConfig().provider;
const call = () => provider.propose(request, 'test');
assert.deepEqual(await call(), desired);
assert.deepEqual(await call(), desired);
await assert.rejects(call);
assert.equal(calls, 3);
now += 1000;
assert.deepEqual(await call(), desired);
reserve('groq', 2)(429, { retryAt: now + 86_401_000 });
now += 86_400_000;
await assert.rejects(call);
now += 1000;
assert.deepEqual(await call(), desired);
assert.equal(calls, 5);
assert.equal(attempts().filter(e => e.reserved === 1).length, 6);
