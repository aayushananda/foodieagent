import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { harness } from './genie-helpers.ts';
import { disabled, type Provider } from '../src/genie/provider.ts';
import { offlinePlanner } from '../scripts/offline-planner.ts';
import { blocked } from '../src/genie/allowance.ts';

test('Groq minute and day budgets, in-flight usage, settings and the exact 8 s retry boundary', async t => {
  const dir = await mkdtemp('.local/groq-');
  t.after(() => rm(dir, { force: true, recursive: true }));
  await promisify(execFile)(process.execPath, [resolve('test/groq-sandbox.ts')], { cwd: dir, env: {} });
});

test('a full minute is waited for, up to five seconds, and what the provider has kept is not counted again', async t => {
  const dir = await mkdtemp('.local/wait-');
  t.after(() => rm(dir, { force: true, recursive: true }));
  await promisify(execFile)(process.execPath, [resolve('test/wait-sandbox.ts')], { cwd: dir, env: {} });
});

for (const mode of ['available','disabled','busy','daily']) {
  test('Genie ' + mode + ' — a complete basket, approval and tracking use no extra inference', async t => {
    let calls = 0;
    const provider: Provider = mode === 'disabled' ? disabled : {
      ...offlinePlanner,
      async propose(req, owner) {
        calls++;
        if (mode !== 'available') throw blocked(mode === 'daily');
        return offlinePlanner.propose(req, owner);
      },
    };
    const h = await harness({ synthetic: true, provider });
    t.after(h.cleanup);
    await h.db.query("UPDATE dishes SET name=CASE id WHEN 'A' THEN 'Steamed Idli' ELSE 'Palak Bowl' END");
    const page = await h.web.say('Find a veg meal within 30 minutes');
    if (mode === 'available') assert.deepEqual(page.choices.map(m => m.total), [240,270]);
    else {
      // Without the model there is no guessing. It says so, and it says what still works.
      assert.equal(page.message, "Genie can't chat right now. Try a dish name, or use the limits above.");
      assert.equal(page.choices.length, 0);
      const named = await h.web.say('palak bowl');
      assert.deepEqual(named.choices.map(m => m.total), [240]);
    }
    await h.web.say('First one');
    await h.web.say('Make it two');
    assert.equal((await h.web.say('Review my basket')).quote?.total, 480);
    assert.equal((await h.effects()).orders, 0);
    const order = (await h.web.say('Yes')).order!;
    assert.equal(order.total, 480);
    assert.equal((await h.web.say('Track my order')).order?.id, order.id);
    assert.deepEqual(await h.effects(), { orders: 1, edits: 2, quotes: 3 });
    assert.equal(calls, mode === 'disabled' ? 0 : 1);
  });
}
