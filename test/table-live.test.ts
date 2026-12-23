import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Plate, Receipt } from '../src/table/shapes.ts';
import { evening, open, type Refused } from './table-helpers.ts';

test('two orders move on one stream, until both are finished or they sign out', { timeout: 30_000 }, async t => {
  let now = evening;
  const { app, web } = await open(t, { clock: () => new Date(now) });
  const { dishes } = await app.search();
  const place = async (dish: Plate) => {
    await app.order(dish.id, 1);
    return (await app.place((await app.review()).review)).order;
  };
  const a = await place(dishes[0]!);
  now += 20_000;
  const b = await place(dishes[1]!);
  const listen = async () => {
    const res = await web.request('table/orders/live');
    assert.match(res.headers.get('content-type')!, /^text\/event-stream/);
    assert.equal(res.headers.get('content-encoding'), null);
    const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
    let data = '';
    return { close: () => reader.cancel(), async next(): Promise<Receipt[] | undefined> {
      while (!data.includes('\n\n')) {
        const chunk = await reader.read();
        if (chunk.done) return;
        data += chunk.value;
      }
      const [block, ...rest] = data.split('\n\n');
      data = rest.join('\n\n');
      return JSON.parse(block!.split('\ndata: ')[1]!);
    } };
  };
  const states = (orders?: Receipt[]) => Object.fromEntries((orders ?? []).map(o => [o.id === a ? 'a' : 'b', o.status]));
  const live = await listen();
  assert.deepEqual(states(await live.next()), { a: 'ACCEPTED', b: 'PLACED' });
  now += 45_000;
  assert.deepEqual(states(await live.next()), { a: 'PREPARING', b: 'ACCEPTED' });
  const cancelled = await app.call<{ orders: Receipt[] }>('cancel', { order: b });
  assert.deepEqual(states(cancelled.orders), { a: 'PREPARING', b: 'CANCELLED' });
  // Only the one that changed is sent again.
  assert.deepEqual(states(await live.next()), { b: 'CANCELLED' });
  assert.equal((await app.call<Refused>('cancel', { order: a })).refused.code, 'TOO_LATE_TO_CANCEL');
  now += 3_600_000;
  assert.deepEqual(states(await live.next()), { a: 'DELIVERED' });
  assert.equal(await live.next(), undefined, 'nothing is left to follow');

  now += 86_400_000;
  const c = await place(dishes[2]!);
  const [only, ...none] = await app.call<Receipt[]>('orders');
  assert.deepEqual([only!.id, none], [c, []], 'yesterday is over');
  const again = await listen();
  assert.equal((await again.next())!.length, 1);
  await web.request('auth/logout', {});
  assert.equal(await again.next(), undefined);
});
