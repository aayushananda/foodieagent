import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { resolve } from 'node:path';
import { harness } from './genie-helpers.ts';
import { disabled } from '../src/genie/provider.ts';
import { summarize } from '../scripts/genie-report.ts';
import { turnRow } from '../src/genie/metrics.ts';

test('interleaved messages, blocked edits and stale turns produce separate private metrics', async t => {
  const dir = await mkdtemp('.local/turns-');
  const prior = process.env.GENIE_TURN_LOG;
  const file = dir + '/log';
  process.env.GENIE_TURN_LOG = file;
  t.after(async () => {
    if (prior === undefined) delete process.env.GENIE_TURN_LOG;
    else process.env.GENIE_TURN_LOG = prior;
    await rm(dir, { recursive: true, force: true });
  });
  const h = await harness({ synthetic: true, provider: disabled });
  const b = await harness({ synthetic: true, provider: disabled });
  t.after(h.cleanup);
  t.after(b.cleanup);
  const marker = randomUUID();
  await h.db.query("UPDATE dishes SET name='Idli' WHERE id='B'");
  const [page] = await Promise.all([h.web.say('Find veg meals ' + marker), b.web.say('Track my order')]);
  await h.web.say('Idli');
  await h.web.say('First one');
  await h.web.say('Make it three');
  await assert.rejects(h.web.say('Yes', page.version), /STALE_TURN/);
  const text = await readFile(file, 'utf8');
  for (const value of [marker, h.owner, h.token, h.credentials.email, h.credentials.password,
    'private-location-marker', 'Find veg meals', 'Idli', 'Kitchen', 'First one']) assert.ok(!text.includes(value));
  const rows = text.trim().split('\n').map(line => turnRow.parse(JSON.parse(line)));
  assert.equal(rows.length, 6);
  assert.ok(rows.every(r => r.requests === 0));
  const search = rows.find(r => r.kind === 'search')!;
  assert.deepEqual(search.tools, ['view_cart','search_restaurants','view_cart']);
  assert.equal(search.fallback, 'none');
  assert.deepEqual(rows.filter(r => r.fallback === 'unavailable').map(r => [r.kind, r.tools]), [['other', ['view_cart','view_cart']]]);
  assert.deepEqual(rows.find(r => r.kind === 'track')!.tools, ['view_cart','view_cart']);
  assert.ok(rows.slice(0,5).every(r => r.firstMs !== null && r.totalMs >= r.firstMs));
  assert.equal(rows[3]!.result, 'review');
  assert.equal(rows[4]!.result, 'blocked');
  assert.equal(rows[5]!.result, 'interrupted');
  assert.equal(rows[5]!.firstMs, null);
  const totals = summarize(rows.map((r,i) => ({ ...r, totalMs: [12,2,1,5,9,7][i]! })));
  assert.equal(totals.totalMs, 36);
  assert.equal(totals.medianMs, 6);
  assert.equal(totals.slowestMs, 12);
  assert.equal(totals.listUSD, 0);
});

test('a rejected inference and its single retry count as two calls on one turn', async t => {
  const dir = await mkdtemp('.local/usage-');
  t.after(() => rm(dir, { recursive: true, force: true }));
  await promisify(execFile)(process.execPath, [resolve('test/usage-sandbox.ts')], { cwd: dir, env: {} });
});
