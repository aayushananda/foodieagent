import { test } from 'node:test';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';

test('offline provider envelopes, manual switch, private accounting, bounded retries and rate limit cooldowns', async t => {
  const dir = await mkdtemp('.local/mock-provider-');
  t.after(() => rm(dir, { force: true, recursive: true }));
  await promisify(execFile)(process.execPath, [resolve('test/provider-sandbox.ts')], { cwd: dir, env: {} });
});
