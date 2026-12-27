import { test } from 'node:test';
import assert from 'node:assert/strict';
import { force, nextOf } from '../web/src/twiggy/state.ts';
import { lidOf, reasons, roomAfter } from '../web/src/table/lib/limits.ts';
import { visit } from './web-helpers.ts';

// The page's side of the same rule: what they asked for holds until the order is placed, and the lids count what is on the bill.

type Page = Awaited<ReturnType<typeof visit>>;
const now = (page: Page) => ({ ...force(page.look()), ...nextOf(page.look()) });
const lid = (page: Page, id: string) => lidOf(reasons(page.dish(id), now(page)))[0];
const until = async (page: Page, ready: () => unknown) => { for (let i = 0; i < 40 && !ready(); i++) await page.pass(50, 50); assert.ok(ready()); };

test('a dish from the kitchen on the bill has to fit next to what is there', async t => {
  const page = await visit(t);
  page.ask('Show everything');
  await page.pass(10);
  page.setLimit({ price: 299 });
  assert.deepEqual(['paneer', 'naan', 'dal', 'jamun'].map(id => lid(page, id)), ['', '', '', '']);
  page.add(page.dish('paneer'), 1);
  // ₹272 is on the bill. Nothing from this kitchen goes next to it for less than ₹300, and another kitchen would mean a new order.
  assert.deepEqual(['paneer', 'naan', 'dal', 'jamun', 'biryani'].map(id => lid(page, id)), ['', '₹32 over', '₹152 over', '', '']);
  assert.equal(reasons(page.dish('naan'), now(page))[0]!.text, 'With it, your order is ₹32 over your limit of ₹300');
  assert.deepEqual(reasons(page.dish('naan'), now(page)).map(r => r.needs), [340], 'raising it that far is enough');
  page.setLimit({ price: 400 });
  assert.deepEqual(['naan', 'dal'].map(id => [lid(page, id), roomAfter(page.dish(id), now(page))]), [['', 68], ['₹52 over', -52]]);
  await until(page, () => page.look().menu);
  // What goes with it is only what they can have. Without a limit, that is everything else from there.
  assert.deepEqual(page.look().beside, ['naan', 'lassi']);
  page.setLimit({ price: null });
  assert.equal(page.look().beside.length, 3);
  page.setLimit({ minutes: 19 });
  assert.deepEqual(page.look().beside, ['lassi']);
});

test('limits stay while there is food on the bill, and go with the order', async t => {
  const page = await visit(t);
  page.ask('Show everything');
  await page.pass(10);
  page.setLimit({ price: 299, minutes: 30, taste: 'spicy', diet: 'vegetarian', avoid: ['peanut'] });
  // Without an order, the opening is a new beginning. Only the allergies are for good.
  page.go('opening');
  assert.deepEqual(page.look().limits, { price: null, minutes: null, taste: null, diet: 'any', avoid: ['peanut'] });
  page.ask('Show everything');
  await page.pass(10);
  page.setLimit({ price: 299, minutes: 30, diet: 'vegetarian' });
  page.add(page.dish('dal'), 1);
  await until(page, () => page.look().bill.state === 'open');
  page.go('opening');
  const holds = { price: 299, minutes: 30, taste: null, diet: 'vegetarian', avoid: ['peanut'] };
  assert.deepEqual(page.look().limits, holds, 'the order has just begun');
  page.hold('ask');
  page.ask('something sweet');
  await page.pass(10);
  assert.deepEqual([page.look().limits, page.to('ask').at(-1)!.body.limits.price], [holds, 299], 'and Genie hears it');
  page.go('bill');
  await until(page, () => page.look().bill.state === 'open');
  page.place();
  await until(page, () => page.look().placed);
  assert.deepEqual(page.look().limits, { ...holds, price: null, minutes: null }, 'how they eat is about them, and the rest was about this order');
});
