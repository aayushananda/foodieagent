import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Answer } from '../web/src/twiggy/api.ts';
import { menu, receipt, visit } from './web-helpers.ts';

// The Ask Genie slip shows one question and one answer. An answer belongs to what was open when it was asked, so that nobody
// reads the allergens of one dish on the page of another.

type Page = Awaited<ReturnType<typeof visit>>;
const last = <T>(list: T[]) => list.at(-1)!;
const reply = (page: Page, more: Partial<Answer>): Answer => ({
  ...page.me(), says: 'Kadai Paneer has dairy on its label.', asks: [], sets: [], steps: [{ tool: 'get_menu', ok: true }], failure: null, lead: null,
  order: null, sure: false, swap: null, limits: { price: null, minutes: null, taste: null, diet: 'any', avoid: [] }, topic: {}, kitchen: null, table: null,
  ...more, talk: { version: 1, avoid: [], words: [], ...more.talk },
});
/** Everything on the table, and questions wait for the test to answer them. */
async function everything(t: Parameters<typeof visit>[0], more?: Parameters<typeof visit>[1]) {
  const page = await visit(t, more);
  page.ask('Show everything');
  await page.pass(10);
  page.hold('ask');
  return page;
}
async function answer(page: Page, more: Partial<Answer> = {}) {
  last(page.to('ask')).open().send('answer', reply(page, more));
  await page.pass(10);
}
async function asked(page: Page, words: string, more: Partial<Answer> = {}) {
  page.ask(words);
  await page.pass(10);
  await answer(page, more);
}
/** Newest first, without the first look at everything. */
const belongs = (page: Page) => page.look().turns.map(turn => [turn.you, turn.about]).slice(0, -1);

test('an answer belongs to the dish, the bill or the order that was open, and to nothing else', async t => {
  const page = await everything(t, { orders: [receipt('1', 'PLACED')] });
  await asked(page, 'which one is the quickest?');
  page.openDish('paneer');
  await page.pass(10);
  await asked(page, 'Any nuts in it?');
  assert.equal(last(page.to('ask')).body.openDishId, 'paneer');
  page.openDish('dal');
  await page.pass(10);
  await asked(page, 'Any nuts in it?');
  assert.equal(last(page.to('ask')).body.openDishId, 'dal');
  page.go('bill');
  await page.pass(10);
  await asked(page, 'how long will it take?');
  page.go('tracking');
  await page.pass(10);
  await asked(page, 'where is it?');
  assert.deepEqual(belongs(page), [['where is it?', 'tracking'], ['how long will it take?', 'bill'], ['Any nuts in it?', 'dal'], ['Any nuts in it?', 'paneer'],
    ['which one is the quickest?', '']]);
});

test('an answer that comes late still belongs to the dish it was asked about', async t => {
  const page = await everything(t);
  page.openDish('paneer');
  await page.pass(10);
  page.ask('Any nuts in it?');
  await page.pass(10);
  page.openDish('dal');
  await page.pass(10);
  await answer(page, { says: 'Kadai Paneer has no nuts on its label.' });
  assert.deepEqual(belongs(page), [['Any nuts in it?', 'paneer']]);
});

test('the same question twice gets two answers, and the newest is the one to show', async t => {
  const page = await everything(t);
  page.openDish('paneer');
  await page.pass(10);
  await asked(page, 'Any nuts in it?', { says: 'The first answer.' });
  await asked(page, 'Any nuts in it?', { says: 'The second answer.' });
  const [newest, before] = page.look().turns;
  assert.deepEqual([newest!.genie, before!.genie, newest!.about], ['The second answer.', 'The first answer.', 'paneer']);
  assert.notEqual(newest!.id, before!.id);
});

/** What the slip would show on the bill, on an order or on a dish. */
const shows = (page: Page, about: string) => page.look().turns.filter(turn => turn.about === about).map(turn => turn.you);
/** Puts a dish on the bill, which opens it. */
async function add(page: Page, dish = 'paneer', qty = 1) {
  page.add(page.dish(dish), qty);
  await page.pass(2000);
}
const placing = (page: Page, order = receipt('5', 'PLACED')): Partial<Answer> => ({
  says: "Your order is placed. It's ₹272 and takes about 27 minutes.", lead: 'tracking', order: order.id, orders: [order, ...page.db.orders],
  cart: { ...page.tray(), id: 'c9', number: 'N9', revision: 0, lines: [], total: 0, minutes: null, kitchen: null, kitchen_id: null },
  steps: [{ tool: 'preview_order', ok: true }, { tool: 'place_order', ok: true }],
});

test('nothing that was said before an order was placed is left after it, whoever has placed it', async t => {
  const page = await everything(t);
  page.openDish('dal');
  await page.pass(10);
  await asked(page, 'Any nuts in it?');
  await add(page);
  await asked(page, 'how long will it take?');
  assert.deepEqual([shows(page, 'dal'), shows(page, 'bill')], [['Any nuts in it?'], ['how long will it take?']]);
  // Genie places it.
  await asked(page, 'yes, order it', placing(page));
  assert.equal(page.look().placed?.id, receipt('5', 'PLACED').id);
  assert.deepEqual(page.look().turns, []);
});
test('an order that is placed with the button leaves no old answers either', async t => {
  const page = await everything(t);
  await add(page);
  await asked(page, 'how long will it take?');
  void page.place();
  await page.pass(1000);
  assert.ok(page.look().placed);
  assert.deepEqual(page.look().turns, []);
});
test('nothing that was said before an order was cancelled is left after it: with the button, by Genie or in another window', async t => {
  for (const how of ['button', 'genie', 'window'] as const) await t.test(how, async t => {
    const order = receipt('1', 'PLACED');
    const page = await everything(t, { orders: [order] });
    page.openOrder(order.id);
    await page.pass(10);
    await asked(page, 'where is it?');
    assert.deepEqual(shows(page, 'tracking'), ['where is it?']);
    if (how === 'button') void page.cancel(order.id);
    if (how === 'genie') await asked(page, 'yes, cancel it', { says: 'Your order is cancelled.', orders: [receipt('1', 'CANCELLED')], steps: [{ tool: 'cancel_order', ok: true }] });
    if (how === 'window') last(page.calls.filter(call => call.path.includes('orders/live'))).open().send('orders', [receipt('1', 'CANCELLED')]);
    await page.pass(1000);
    assert.deepEqual([page.look().orders.length, page.look().turns], [0, []]);
  });
});
test('a new bill knows nothing of the one before it, and a dish keeps its own answers', async t => {
  const page = await everything(t);
  page.openDish('dal');
  await page.pass(10);
  await asked(page, 'Any nuts in it?');
  await add(page);
  await asked(page, 'how long will it take?');
  // More of the same order is still the same bill.
  await add(page, 'naan', 2);
  assert.deepEqual(shows(page, 'bill'), ['how long will it take?']);
  // A dish from another kitchen starts a new order.
  await add(page, 'dosa');
  assert.deepEqual([page.look().bill.kitchen, shows(page, 'bill'), shows(page, 'dal')], ['Dosa Junction 7', [], ['Any nuts in it?']]);
  // So does the first dish after everything was taken off.
  await asked(page, 'is it spicy?');
  assert.deepEqual(shows(page, 'bill'), ['is it spicy?']);
  page.setQty('dosa', 0);
  await page.pass(2000);
  await add(page, 'dosa');
  assert.deepEqual([shows(page, 'bill'), shows(page, 'dal')], [[], ['Any nuts in it?']]);
});
test('an answer that starts another order stands on it, and the older ones are gone', async t => {
  const page = await everything(t);
  await add(page);
  await asked(page, 'how long will it take?');
  const dosa = menu.find(d => d.id === 'dosa')!;
  await asked(page, 'no, one masala dosa instead', { says: 'Swapped. Your order is 1 × Masala Dosa now.', lead: 'bill', steps: [{ tool: 'add_to_cart', ok: true }],
    cart: { ...page.tray(), revision: 9, lines: [{ dish: dosa, quantity: 1 }], total: dosa.price, kitchen: dosa.kitchen, kitchen_id: dosa.kitchen_id } });
  assert.equal(page.look().bill.kitchen, 'Dosa Junction 7');
  assert.deepEqual(shows(page, 'bill'), ['no, one masala dosa instead']);
});
test('an answer about one order never stands on the page of another', async t => {
  const page = await everything(t, { orders: [receipt('1', 'PREPARING'), receipt('2', 'PLACED')] });
  page.openOrder(receipt('1', 'PREPARING').id);
  await page.pass(10);
  await asked(page, 'where is it?');
  assert.deepEqual(shows(page, 'tracking'), ['where is it?']);
  page.openOrder(receipt('2', 'PLACED').id);
  await page.pass(10);
  assert.deepEqual(shows(page, 'tracking'), []);
});

test("what they said before the page was opened is on no slip", async t => {
  const page = await visit(t);
  page.stop();
  page.db.talk = { version: 3, avoid: [], words: [{ you: 'any nuts in it?', genie: 'Butter Chicken has none on its label.' }] } as never;
  const stop = page.start();
  t.after(stop);
  await page.pass(20);
  assert.deepEqual(page.look().turns, []);
});
