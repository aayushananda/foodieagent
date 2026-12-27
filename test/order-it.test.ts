import { test } from 'node:test';
import assert from 'node:assert/strict';
import { find, play, type Step } from './play.ts';
import { nothing, talk } from './table-helpers.ts';

// With one dish on the bill, somebody asked "does it have dairy?" and then said "order it". Genie wanted to know which dish. Once there is a
// bill, "order it" means that bill, whatever they have asked or looked at since.

const total = 'Your order is ₹228 and takes about 18 minutes. Say yes to place it.';
const bill: Step[] = [['kadai paneer under 400', find({ with: ['kadai paneer'], limits: ['price<400'], new: true })], ['the first one', null, 'Kadai Paneer (Special) is on your order. ' + total]];

test('with a bill, "order it" shows its total and asks for a yes, also when the page has other dishes or none', async t => {
  // On the bill the page has no table, so nothing that Genie knows of is "it".
  const { app } = await talk(t, { provider: undefined });
  await app.order('D0412', 1);
  for (const question of ['does it have dairy?', 'show my bill', 'how long does it take?', 'thanks']) for (const words of ['order it', 'order this', 'ok, order it please', 'can you order this?', 'isko order kar do']) {
    await app.ask(question);
    const { answer } = await app.ask(words);
    assert.match(answer.says, /₹228.*(?:Say yes to place it|haan bolein)\.$/, `${question} – ${words}: ${answer.says}`);
    assert.deepEqual([answer.orders.length, answer.cart.lines.map(line => [line.dish.id, line.quantity])], [0, [['D0412', 1]]], 'nothing is placed or changed without a yes');
  }
  await app.ask('does it have dairy?');
  await app.ask('order it');
  const { answer } = await app.ask('yes');
  assert.match(answer.says, /^Your order is placed\. It's ₹228 /);
  assert.equal(answer.orders.length, 1);
});

test('other dishes on the table change nothing about that, and without a bill it is still about a dish', async t => {
  await play(t, [...bill, ['does it have dairy?', null, 'Kadai Paneer (Special) has dairy on its label.'], ['order it', null, total], ['yes', null, /^Your order is placed\./, ({ orders }) => assert.equal(orders.length, 1)]]);
  await play(t, [...bill, ['show me gulab jamun', null, /^Here's what fits/], ['order this', null, total, ({ bill }) => assert.deepEqual(bill, ['1 Kadai Paneer (Special)'])]]);
  await play(t, [['kadai paneer', null], ['order it', null, /^Which dish do you mean\?/, ({ bill }) => assert.deepEqual(bill, [])]]);
});

test('on the page of a dish that is not on the bill, "order this" is about that dish', async t => {
  const { app, db } = await talk(t, { provider: undefined });
  await app.order('D0412', 1);
  // Another dish of the same kitchen.
  const { rows: [other] } = await db.query<{ id: string; name: string }>("SELECT o.id, o.name FROM dishes d JOIN dishes o USING (restaurant_id) WHERE d.id='D0412' AND o.name LIKE 'Jeera Rice%' ORDER BY o.id LIMIT 1");
  const page = (id: string) => ({ screenDishIds: [id], openDishId: id, limits: nothing });
  const { answer } = await app.ask('order this', page(other!.id));
  assert.deepEqual(answer.cart.lines.map(line => line.dish.id).sort(), ['D0412', other!.id].sort());
  assert.match(answer.says, /^Jeera Rice.* is on your order\. .* Say yes to place it\.$/);
  // The page of a dish that is on the bill already.
  await app.order(other!.id, 0);
  assert.equal((await app.ask('order this', page('D0412'))).answer.says, total);
});
