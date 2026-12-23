import { test } from 'node:test';
import assert from 'node:assert/strict';
import { orderOf } from '../web/src/twiggy/state.ts';
import { receipt, visit } from './web-helpers.ts';

type Page = Awaited<ReturnType<typeof visit>>;
const last = <T>(list: T[]) => list.at(-1)!;
const streams = (page: Page) => page.to('orders/live');
const reads = (page: Page) => page.to('orders', 'GET').length;
const stages = (page: Page) => page.look().orders.map(o => [o.code, o.stage]);

test('an order never moves backwards, and a repeated update changes nothing', async t => {
  const page = await visit(t, { orders: [receipt('1','PLACED')] });
  const live = streams(page)[0]!.open();
  live.send('orders', [receipt('1','PREPARING')]);
  await page.settle();
  assert.deepEqual(stages(page), [['BLR 0001', 2]]);
  const { orders } = page.look();
  let told = 0;
  page.subscribe(() => told++);
  live.send('orders', [receipt('1','PREPARING')]);
  live.send('orders', [receipt('1','ACCEPTED')]);
  live.send('orders', [receipt('1','PLACED')]);
  await page.settle();
  assert.equal(page.look().orders, orders);
  assert.equal(told, 0, 'nothing is drawn again');
  live.send('orders', [receipt('1','OUT_FOR_DELIVERY')]);
  await page.settle();
  assert.deepEqual(stages(page), [['BLR 0001', 3]]);
});

test('an order that is over never comes back', async t => {
  const page = await visit(t, { orders: [receipt('2','ACCEPTED'), receipt('1','PLACED')] });
  const live = streams(page)[0]!.open();
  live.send('orders', [receipt('1','CANCELLED')]);
  await page.settle();
  assert.deepEqual([stages(page), page.look().note?.text], [[['BLR 0002', 1]], 'BLR 0001 is cancelled. Nothing was charged.']);
  page.openOrder(page.look().orders[0]!.id);
  live.send('orders', [receipt('2','DELIVERED')]);
  await page.settle();
  // One that has arrived stays while its page is open.
  assert.deepEqual([page.look().scene, stages(page)], ['tracking', [['BLR 0002', 4]]]);
  page.go('opening');
  assert.deepEqual(stages(page), []);
  page.db.orders = [receipt('2','ACCEPTED'), receipt('1','PLACED')];
  // An older answer that was still on its way.
  page.ask('hello');
  await page.settle();
  page.go('opening');
  await page.pass(10);
  assert.equal(page.to('stop').length, 1);
  assert.deepEqual(stages(page), []);
});

test('one stream follows every order, and only while one is on its way', async t => {
  const page = await visit(t);
  await page.pass(60_000, 5000);
  assert.equal(streams(page).length, 0);
  for (const id of ['paneer','naan']) {
    page.add(page.dish(id), 1);
    await page.pass(10);
    void page.place();
    await page.pass(1000);
  }
  assert.deepEqual([page.look().orders.length, streams(page).length], [2, 1]);
  const live = streams(page)[0]!.open();
  live.send('orders', page.db.orders.map(o => ({ ...o, status: 'ACCEPTED' as const })));
  await page.settle();
  assert.deepEqual(page.look().orders.map(o => o.stage), [1, 1]);
  live.send('orders', page.db.orders.map(o => ({ ...o, status: 'DELIVERED' as const })));
  await page.settle();
  assert.equal(streams(page)[0]!.cancelled, true);
  await page.pass(60_000, 5000);
  assert.deepEqual([streams(page).length, reads(page)], [1, 0]);
});

test('when the stream drops it opens again, and the orders are read once', async t => {
  const page = await visit(t, { orders: [receipt('1','PLACED')] });
  const live = streams(page)[0]!.open();
  live.send('orders', [receipt('1','ACCEPTED')]);
  await page.pass(5000);
  assert.deepEqual([streams(page).length, reads(page)], [1, 0], 'the first time there is nothing to catch up on');
  live.drop();
  await page.pass(750);
  assert.equal(streams(page).length, 1);
  await page.pass(250);
  assert.equal(streams(page).length, 2);
  assert.equal(reads(page), 0);
  page.db.orders = [receipt('1','OUT_FOR_DELIVERY')];
  const next = streams(page)[1]!.open();
  await page.pass(1000);
  assert.deepEqual([reads(page), stages(page)], [1, [['BLR 0001', 3]]]);
  next.beat();
  await page.pass(10_000);
  assert.deepEqual([streams(page).length, reads(page)], [2, 1]);
});

test('the pauses grow, and after three failures the orders are asked for every ten seconds', async t => {
  const page = await visit(t, { orders: [receipt('1','PLACED')] });
  const start = Date.now();
  const tries: number[] = [];
  const asked: number[] = [];
  for (let ms = 0; ms < 62_000; ms += 250) {
    for (const call of page.calls.filter(call => !call.done && call.path.endsWith('/live'))) {
      tries.push(Math.round((Date.now() - start) / 1000));
      call.fail();
    }
    while (asked.length < reads(page)) asked.push(Math.round((Date.now() - start) / 1000));
    await page.pass(250);
  }
  assert.deepEqual(tries, [0, 1, 3, 7, 15, 30, 45, 60]);
  assert.deepEqual(asked, [3, 13, 23, 33, 43, 53]);
  page.db.orders = [receipt('1','PREPARING')];
  await page.pass(2000);
  assert.deepEqual(stages(page), [['BLR 0001', 2]]);
  // It works again, so nobody has to ask any more.
  await page.pass(14_000);
  const live = last(streams(page)).open();
  await page.pass(10);
  const before = reads(page);
  for (let i = 0; i < 3; i++) {
    live.beat();
    await page.pass(15_000, 5000);
  }
  assert.equal(reads(page), before);
  // After a stream that lasted, the first pause is short again.
  live.drop();
  const count = streams(page).length;
  await page.pass(1000);
  assert.equal(streams(page).length, count + 1);
});

test('the stream opens at once when the page is seen again or the network is back', async t => {
  const window = new EventTarget();
  const document = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  Object.assign(globalThis, { window, document });
  t.after(() => ['window','document'].forEach(name => Reflect.deleteProperty(globalThis, name)));
  const page = await visit(t, { orders: [receipt('1','PLACED')] });
  const drop = async () => {
    last(streams(page)).fail();
    await page.settle();
  };
  await drop();
  window.dispatchEvent(new Event('online'));
  await page.settle();
  assert.equal(streams(page).length, 2);
  await drop();
  document.visibilityState = 'hidden';
  document.dispatchEvent(new Event('visibilitychange'));
  await page.settle();
  assert.equal(streams(page).length, 2);
  document.visibilityState = 'visible';
  document.dispatchEvent(new Event('visibilitychange'));
  await page.settle();
  assert.equal(streams(page).length, 3);
  // A stream that still works is left alone. One that went quiet while the phone was asleep isn't.
  const live = last(streams(page)).open();
  live.beat();
  await page.settle();
  document.dispatchEvent(new Event('visibilitychange'));
  await page.settle();
  assert.equal(streams(page).length, 3);
  await page.pass(25_000, 5000);
  document.dispatchEvent(new Event('visibilitychange'));
  await page.settle();
  assert.deepEqual([streams(page).length, streams(page)[2]!.cancelled], [4, true]);
});

test('a page that starts twice has one stream, and one that is gone has none', async t => {
  const page = await visit(t, { orders: [receipt('1','PLACED')] });
  page.stop();
  assert.equal(streams(page)[0]!.cancelled, true);
  const before = page.calls.length;
  await page.pass(120_000, 5000);
  assert.equal(page.calls.length, before);
  // React does this in development.
  const stop = page.start();
  stop();
  t.after(page.start());
  await page.pass(10);
  assert.deepEqual([page.to('start').length, streams(page).length], [2, 2]);
});

test('being signed out ends the stream, and signing in again opens it', async t => {
  const page = await visit(t, { orders: [receipt('1','PLACED')] });
  page.db.signedIn = false;
  streams(page)[0]!.fail();
  await page.pass(1000);
  last(streams(page)).answer({ code: 'INVALID_TOKEN' }, 401);
  await page.settle();
  assert.deepEqual([page.look().me, page.look().login.needed], [null, true]);
  assert.equal(page.look().note?.text, "You've been signed out. Sign in to carry on.");
  await page.pass(120_000, 5000);
  assert.equal(streams(page).length, 2);
  await page.submit({ email: 'asha@example.com', password: 'a long password' });
  await page.pass(10);
  assert.deepEqual([page.look().note, streams(page).length, stages(page)], [null, 3, [['BLR 0001', 0]]]);
});

test('an order from long ago is put away when the server no longer lists it', async t => {
  const page = await visit(t, { orders: [receipt('1','PREPARING', { placed_at: '2026-12-20T14:00:00.000Z' })] });
  page.openOrder(page.look().orders[0]!.id);
  page.db.orders = [];
  const live = streams(page)[0]!.open();
  live.end();
  await page.pass(1000);
  assert.equal(page.look().scene, 'tracking');
  last(streams(page)).open().end();
  await page.pass(10);
  assert.deepEqual([page.look().scene, stages(page)], ['opening', []]);
});

test('after a reload everything is still there', async t => {
  const page = await visit(t, { orders: [receipt('2','ACCEPTED'), receipt('1','PREPARING')] });
  assert.deepEqual([page.look().scene, stages(page)], ['opening', [['BLR 0002', 1], ['BLR 0001', 2]]]);
  // The Back button can still lead to the order.
  assert.equal(orderOf(page.look())?.code, 'BLR 0002');
  page.go('tracking');
  assert.equal(orderOf(page.look())?.code, 'BLR 0002');
  page.openOrder(page.look().orders[1]!.id);
  assert.equal(orderOf(page.look())?.code, 'BLR 0001');
});
