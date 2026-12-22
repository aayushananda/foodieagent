// Runs in a clean child process and a private working directory. No provider traffic.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { configuredProvider, type ModelRequest } from '../src/genie/provider.ts';

const secret = randomUUID();
const user = randomUUID();
let requests = 0;
let throttle = false;
let busy = 0;
const desired = { name: 'search_restaurants', args: { limit: 3 } };
const request: ModelRequest = {
  intent: 'private-test-requirement', functions: [{ name: 'search_restaurants', parameters: { type: 'object' } }],
};
globalThis.fetch = async (url, config) => {
  requests++;
  const payload = JSON.parse(String(config?.body));
  const headers = new Headers(config?.headers);
  assert.ok(!String(config?.body).includes(secret));
  if (busy-- > 0) return Response.json({ error: { message: 'high demand' } }, { status: 503, headers: { 'retry-after': '0' } });
  if (throttle) return new Response('', { status: 429 });
  if (process.env.LLM_PROVIDER === 'gemini') {
    assert.equal(new URL(String(url)).hostname, 'generativelanguage.googleapis.com');
    assert.ok(headers.get('x-goog-api-key') === secret);
    assert.equal(payload.toolConfig.functionCallingConfig.mode, 'ANY');
    return Response.json({ candidates: [{ content: { parts: [{ functionCall: desired }] } }],
      usageMetadata: { totalTokenCount: 24 } });
  }
  assert.equal(new URL(String(url)).hostname, 'api.groq.com');
  assert.ok(headers.get('authorization') === 'Bearer ' + secret);
  assert.equal(payload.model, 'openai/gpt-oss-120b');
  assert.equal(payload.parallel_tool_calls, false);
  const call = { function: { name: desired.name, arguments: JSON.stringify(desired.args) } };
  return Response.json({ choices: [{ message: { tool_calls: [call] } }], usage: { total_tokens: 20 } });
};
const call = () => configuredProvider().propose(request, user);
await assert.rejects(call);
assert.equal(requests, 0);
Object.assign(process.env, { GROQ_API_KEY: secret, GEMINI_API_KEY: secret });
assert.deepEqual(await call(), desired);
assert.equal(requests, 1);
process.env.LLM_PROVIDER = 'gemini';
busy = 1;
assert.deepEqual(await call(), desired);
assert.equal(requests, 3);
busy = 3;
await assert.rejects(call);
assert.equal(requests, 5);
busy = 0;
throttle = true;
for (let i = 0; i < 3; i++) await assert.rejects(call);
assert.equal(requests, 6);
const ledger = readFileSync('.local/pilot.jsonl', 'utf8');
for (const marker of [secret, user, request.intent]) assert.ok(!ledger.includes(marker));
assert.deepEqual(ledger.trim().split('\n').map(line => JSON.parse(line).used).filter(Boolean), [20,24]);
