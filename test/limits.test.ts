import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { serverConfig } from '../src/genie/config.ts';
import { disabled } from '../src/genie/provider.ts';

test('a selected route uses only its matching key and a supported model', () => {
  const file = { GROQ_API_KEY: 'test', GEMINI_API_KEY: 'test' };
  const ready = { LLM_PROVIDER: 'gemini' };
  assert.equal(serverConfig({}, file).provider, disabled);
  assert.equal(serverConfig(ready, { GROQ_API_KEY: 'test' }).provider, disabled);
  assert.equal(serverConfig({ ...ready, GEMINI_MODEL: 'other' }, file).provider, disabled);
  assert.equal(serverConfig(ready, {}).provider, disabled);
  assert.match(serverConfig(ready, file).provider.label, /gemini-3.8-flash/);
  assert.match(serverConfig({ LLM_PROVIDER: 'groq' }, file).provider.label, /gpt-oss-120b/);
});

test('a long ledger is read once, and after that only what is new in it', async t => {
  const cwd = await mkdtemp('.local/ledger-');
  t.after(() => rm(cwd, { recursive: true, force: true }));
  assert.equal(execFileSync(process.execPath, [resolve('test/ledger-child.ts')], { cwd, env: {}, encoding: 'utf8' }), 'fine\n');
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
