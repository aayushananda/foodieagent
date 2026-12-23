import { test } from 'node:test';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import assert from 'node:assert/strict';
import { WebClient } from '../scripts/web-client.ts';
import { harness } from './genie-helpers.ts';

async function tracking(web: WebClient) {
  const res = await web.request('genie/progress');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-accel-buffering'), 'no');
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let data = '';
  async function next() {
    while (!data.includes('\n\n')) {
      const chunk = await reader.read();
      if (chunk.done) return;
      data += chunk.value;
    }
    const [frame, ...rest] = data.split('\n\n');
    data = rest.join('\n\n');
    assert.ok(frame && frame.startsWith('event: order\ndata: '));
    return JSON.parse(frame.slice('event: order\ndata: '.length));
  }
  return { next, close: () => reader.cancel() };
}

async function placed(h: Awaited<ReturnType<typeof harness>>) {
  await h.web.say('Find meals');
  await h.web.say('The first meal');
  const receipt = await h.web.say('Yes');
  assert.equal(receipt.order?.status, 'PLACED');
  return receipt.order.id;
}

test('a disconnected order stream does not poll after the next interval', async t => {
  let calls = 0;
  const h = await harness({ synthetic: true, hooks: { onCall(name) { if (name === 'track_order') calls++; } } });
  t.after(h.cleanup);
  const id = await placed(h);
  const before = calls;
  const stream = await tracking(h.web);
  assert.equal((await stream.next()).id, id);
  await stream.close();
  await wait(5300);
  assert.equal(calls, before + 1);
  assert.equal((await h.db.query('SELECT count(*)::int AS n FROM genie_grants')).rows[0].n, 0);
});

test('restart with active SSE, resume the same receipt, observe cancellation by another session', { timeout: 30000 }, async t => {
  const h = await harness({ synthetic: true });
  const schema = (await h.db.query('SHOW search_path')).rows[0].search_path;
  const children = new Set<ReturnType<typeof fork>>();
  async function stop(child: ReturnType<typeof fork>) {
    const exit = once(child, 'exit');
    child.disconnect();
    const [code] = await exit;
    children.delete(child);
    assert.equal(code, 0);
  }
  t.after(async () => {
    for (const child of children) if (child.connected) await stop(child);
    await h.cleanup();
  });
  async function boot(ms: number) {
    const now = Date.parse('2026-12-21T19:30:00+05:30') + ms;
    const child = fork('test/restart-server.ts', [String(now), schema], { execArgv: [] });
    children.add(child);
    const [port] = await once(child, 'message');
    const browser = new WebClient(port);
    browser.cookie = h.web.cookie;
    return { child, browser, port };
  }
  const id = await placed(h);
  const first = await boot(0);
  const open = await tracking(first.browser);
  assert.equal((await open.next()).id, id);
  const before = performance.now();
  await stop(first.child);
  const elapsed = Math.round(performance.now() - before);
  assert.equal(await open.next(), undefined);
  t.diagnostic('Exit with active stream in ' + elapsed + ' ms');
  const second = await boot(16000);
  const other = new WebClient(second.port);
  await other.signup();
  assert.equal((await other.read()).order, undefined);
  const reader = await tracking(second.browser);
  const resumed = await reader.next();
  assert.equal(resumed.id, id);
  assert.equal(resumed.status, 'ACCEPTED');
  const actor = new WebClient(second.port);
  const login = await actor.request('auth/login', h.credentials);
  assert.equal(login.status, 200);
  actor.cookie = login.headers.get('set-cookie')!.split(';')[0]!;
  assert.equal((await actor.read()).order?.id, id);
  assert.equal((await actor.say('Cancel my order')).pending, 'cancel');
  assert.equal((await actor.say('Yes')).order?.status, 'CANCELLED');
  const final = await reader.next();
  assert.equal(final.id, id);
  assert.equal(final.status, 'CANCELLED');
  assert.equal(await reader.next(), undefined);
  assert.equal((await h.effects()).orders, 1);
  assert.ok(elapsed < 3000, 'Shutdown waited for a scheduled poll');
});

test('two receipt frames survive reconnect and the live order continues after the other is cancelled', async t => {
  const instant = new Date('2026-12-21T19:30:00+05:30');
  const h = await harness({ synthetic: true, instant });
  t.after(h.cleanup);
  const first = await placed(h);
  const second = await placed(h);
  const stream = await tracking(h.web);
  assert.equal((await stream.next()).id, first);
  assert.equal((await stream.next()).id, second);
  await stream.close();
  assert.equal((await h.web.say('Cancel order ' + first)).pending, 'cancel');
  await h.web.say('Yes');
  const resumed = await tracking(h.web);
  try {
    const cancelled = await resumed.next();
    assert.equal(cancelled.id, first);
    assert.equal(cancelled.status, 'CANCELLED');
    assert.equal((await resumed.next()).id, second);
    instant.setTime(+instant + 65_000);
    await resumed.next();
    const update = await resumed.next();
    assert.equal(update.id, second);
    assert.equal(update.status, 'PREPARING');
  } finally {
    await resumed.close();
  }
});
