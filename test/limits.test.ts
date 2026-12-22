import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { serverConfig } from '../src/genie/config.ts';
import { disabled } from '../src/genie/provider.ts';

test('dotenv cannot confirm billing or choose a route, and confirmation is scoped to the selected key', () => {
  const file = { GROQ_API_KEY: 'test', GEMINI_API_KEY: 'test', LLM_FREE_CONFIRMED: 'gemini',
    LLM_REMAINING_REQUESTS: '400', LLM_REMAINING_TOKENS: '400000' };
  const launch = { LLM_PROVIDER: 'gemini', LLM_FREE_CONFIRMED: 'groq' };
  assert.equal(serverConfig(launch, file).provider, disabled);
  const limits = { LLM_REMAINING_REQUESTS: '4', LLM_REMAINING_TOKENS: '10000' };
  assert.equal(serverConfig({ ...limits, ...launch }, file).provider, disabled);
  const ready = { ...limits, ...launch, LLM_FREE_CONFIRMED: 'gemini' };
  assert.equal(serverConfig({ ...ready, GEMINI_MODEL: 'other' }, file).provider, disabled);
  assert.equal(serverConfig(ready, {}).provider, disabled);
  assert.match(serverConfig(ready, file).provider.label, /gemini-3.8-flash/);
});

test('offline reservation ledger counts dropped attempts across restarts and caps each model at 20', async t => {
  const cwd = await mkdtemp('.local/allowance-');
  t.after(() => rm(cwd, { recursive: true, force: true }));
  const run = () => JSON.parse(execFileSync(process.execPath, [resolve('test/limits-child.ts')], {
    cwd, env: {}, encoding: 'utf8',
  }));
  assert.deepEqual(run(), [12,12,24]);
  assert.deepEqual(run(), [8,8,40]);
  assert.deepEqual(run(), [0,0,40]);
});
