import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { newsOf, soFar } from '../web/src/table/parts/news.ts';
import { receipt, visit } from './web-helpers.ts';

// The chat shows how an order is going. On the page of an order, the Ask Genie slip has a line for every step that it has taken. The lines come
// from the live updates that the page gets anyway, so nobody asks Genie, and no model hears of it.

test('every live update adds a line to the slip of that order, and nobody asks Genie for it', async t => {
  const page = await visit(t, { orders: [receipt('1', 'PLACED')] });
  const live = page.to('orders/live')[0]!.open();
  page.openOrder(page.look().orders[0]!.id);
  const order = () => page.look().orders[0]!;
  assert.deepEqual([page.look().scene, soFar(order())], ['tracking', []], 'it is only placed so far');
  const kitchen = order().kitchen;
  const lines = [`${kitchen} has your order.`, `${kitchen} is making your ${order().lines.length === 1 ? order().lines[0]!.dish.name.replace(/ \(.*/, '') : 'order'}.`, 'Your tiffin has left the kitchen.', 'Your tiffin is at the door. Enjoy it.'];
  for (const [i, status] of (['ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'] as const).entries()) {
    live.send('orders', [receipt('1', status)]);
    await page.settle();
    assert.deepEqual(soFar(order()), lines.slice(0, i + 1), status);
    // The newest line is what the page itself says.
    assert.equal(soFar(order()).at(-1), newsOf(order()));
    // The stream ends with the last order.
    if (status === 'DELIVERED') break;
    // The same update once more adds nothing, and an old one takes nothing away.
    live.send('orders', [receipt('1', status), receipt('1', 'PLACED')]);
    await page.settle();
    assert.equal(soFar(order()).length, i + 1);
  }
  assert.equal(page.to('ask').length, 0, 'Genie was never asked');
});

test('whoever was away sees every step that they have missed, and a new bill has none of them', async t => {
  const page = await visit(t, { orders: [receipt('1', 'PLACED')] });
  const live = page.to('orders/live')[0]!.open();
  live.send('orders', [receipt('1', 'OUT_FOR_DELIVERY')]);
  await page.settle();
  assert.equal(soFar(page.look().orders[0]!).length, 3);
  // The lines belong to the page of an order. No other page hands any to the slip.
  const table = await readFile(new URL('../web/src/table/TwiggyTable.tsx', import.meta.url), 'utf8');
  assert.match(table, /news: scene === 'tracking' && order \? soFar\(order\) : \[\],/);
  assert.equal(table.match(/soFar\(/g)!.length, 1);
});
