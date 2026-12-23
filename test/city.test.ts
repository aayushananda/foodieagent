import { test } from 'node:test';
import assert from 'node:assert/strict';
import { menu, visit } from './web-helpers.ts';

type Page = Awaited<ReturnType<typeof visit>>;
/** Every change sent to the server, in order. */
const changes = (page: Page) => page.calls.filter(call => call.method !== 'GET' && !/search|review/.test(call.path))
  .map(call => [call.method + ' ' + call.path.replace(/^\/api\/(table\/)?/, ''), call.body]);

test('moving to another city asks first when a bill is open, and then goes without it', async t => {
  const page = await visit(t);
  page.add(page.dish('paneer'), 1);
  await page.pass(400);
  page.add(page.dish('naan'), 2);
  await page.pass(10);
  const before = page.calls.length;
  page.chooseCity('bom');
  assert.deepEqual([page.look().city, page.look().scene, page.look().bill.lines.length], ['blr', 'bill', 2]);
  assert.equal(page.look().note?.text, "Your order is from Bengaluru, so it can't come along to Mumbai.");
  // A question doesn't fade, and nothing is sent before it is answered.
  await page.pass(10_000);
  assert.equal(page.calls.length, before);
  page.act(page.look().note!.button!.act);
  assert.deepEqual([page.look().city, page.look().scene, page.look().bill.lines.length, page.look().note], ['bom', 'opening', 0, null]);
  await page.pass(10);
  const [first, second, third, ...rest] = changes(page).slice(2);
  assert.deepEqual([first![1].dish, first![1].quantity, second![1].dish, second![1].quantity], ['paneer', 0, 'naan', 0]);
  assert.deepEqual([third, rest], [['PATCH profile', { city: 'Mumbai' }], []]);
  assert.deepEqual([page.look().city, page.look().basket.lines, page.db.person.city, page.db.lines], ['bom', [], 'Mumbai', []]);
});

test('an address belongs to its city, and is there again when they come back', async t => {
  const page = await visit(t);
  page.chooseCity('bom');
  assert.deepEqual([page.look().city, page.look().me?.address], ['bom', '']);
  await page.pass(10);
  page.chooseCity('blr');
  assert.equal(page.look().me?.address, '12 Sample Street');
  await page.pass(10);
  assert.deepEqual(changes(page), [['PATCH profile', { city: 'Mumbai' }], ['PATCH profile', { city: 'Bengaluru', address: '12 Sample Street' }]]);
  assert.deepEqual([page.look().me?.address, page.db.person.address], ['12 Sample Street', '12 Sample Street']);
});

test('a move that can not be saved goes back, and trying again moves again', async t => {
  const page = await visit(t);
  page.hold('PATCH');
  page.chooseCity('del');
  await page.pass(10);
  page.calls.at(-1)!.fail();
  await page.pass(10);
  assert.deepEqual([page.look().city, page.look().me?.address], ['blr', '12 Sample Street']);
  page.release();
  page.act(page.look().note!.button!.act);
  await page.pass(10);
  assert.deepEqual([page.look().city, page.db.person.city], ['del', 'Delhi']);
});

test('a city chosen before signing in counts more than the one in their account', async t => {
  const page = await visit(t, { signedIn: false });
  page.chooseCity('hyd');
  await page.pass(10);
  assert.deepEqual([page.look().city, changes(page)], ['hyd', []]);
  await page.submit({ email: 'asha@example.com', password: 'a long password' });
  await page.pass(10);
  assert.deepEqual([page.look().city, page.db.person.city], ['hyd', 'Hyderabad']);
});

test('a bill that was still open in the old city is never thrown away without asking', async t => {
  const page = await visit(t, { signedIn: false });
  page.db.lines = [{ dish: menu[0]!, quantity: 1 }];
  page.chooseCity('hyd');
  await page.submit({ email: 'asha@example.com', password: 'a long password' });
  await page.pass(10);
  assert.deepEqual([page.look().city, page.look().bill.lines.length, page.db.person.city], ['blr', 1, 'Bengaluru']);
  assert.equal(page.look().note?.text, "Your order is from Bengaluru, so it can't come along to Hyderabad.");
});
