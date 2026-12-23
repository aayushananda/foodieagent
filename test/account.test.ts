import { test } from 'node:test';
import assert from 'node:assert/strict';
import { visit } from './web-helpers.ts';

type Page = Awaited<ReturnType<typeof visit>>;
const last = <T>(list: T[]) => list.at(-1)!;
const asha = { email: 'asha@example.com', password: 'a long password' };
const calls = (page: Page, path: string) => page.calls.filter(call => call.path === '/api/' + path);
/** The session runs out while the page is open. */
const expire = (page: Page) => void (page.db.signedIn = false);
async function signIn(page: Page) {
  await page.submit(asha);
  await page.pass(10);
}

test('signing in takes one press, and says plainly what is wrong', async t => {
  const page = await visit(t, { signedIn: false });
  page.hold('auth');
  const errors: (string | null)[] = [];
  for (const [code, status] of [['INVALID_LOGIN', 401], ['BUSY', 429]] as const) {
    void page.submit(asha);
    void page.submit(asha);
    await page.settle();
    assert.equal(page.look().login.busy, true);
    last(page.calls).answer({ code }, status);
    await page.settle();
    errors.push(page.look().login.error);
  }
  void page.submit(asha);
  await page.settle();
  last(page.calls).fail();
  await page.settle();
  errors.push(page.look().login.error);
  assert.deepEqual(errors, [
    "That email and password don't match. Try again.", 'Too many tries. Wait a minute, then try again.', "Twiggy can't be reached right now. Try again.",
  ]);
  assert.equal(calls(page, 'auth/login').length, 3, 'nothing is sent twice');
  page.switchMode();
  assert.deepEqual([page.look().login.mode, page.look().login.error], ['up', null]);
  page.release();
  page.switchMode();
  await signIn(page);
  assert.deepEqual([page.look().me?.name, page.look().login.busy], ['Asha', false]);
});

test('signing up checks the password here, sends what is known, and survives a lost answer', async t => {
  const page = await visit(t, { signedIn: false });
  page.chooseCity('pnq');
  page.switchMode();
  await page.submit({ ...asha, password: 'short', name: 'Asha', address: '12 Sample Street' });
  assert.equal(page.look().login.error, 'The password needs at least 12 characters.');
  assert.equal(calls(page, 'auth/signup').length, 0);
  page.hold('auth/signup');
  const form = { ...asha, name: 'Asha', address: '12 Sample Street' };
  void page.submit(form);
  await page.settle();
  assert.deepEqual(last(page.calls).body, { diet: 'nonveg', allergens: [], budget: 21_474_836.47, ...asha, address: '12 Sample Street', city: 'Pune' });
  // The account was made, but the answer never arrived.
  last(page.calls).fail();
  await page.settle();
  assert.equal(page.look().login.error, "Twiggy can't be reached right now. Try again.");
  void page.submit(form);
  await page.settle();
  last(page.calls).answer({ code: 'ACCOUNT_EXISTS' }, 409);
  await page.pass(10);
  assert.deepEqual([calls(page, 'auth/login').length, page.look().me?.name], [1, 'Asha']);
});

test('an email that belongs to someone else is not a way in', async t => {
  const page = await visit(t, { signedIn: false });
  page.hold('auth');
  page.switchMode();
  void page.submit({ ...asha, name: 'Asha', address: '12 Sample Street' });
  await page.settle();
  last(page.calls).answer({ code: 'ACCOUNT_EXISTS' }, 409);
  await page.settle();
  last(page.calls).answer({ code: 'INVALID_LOGIN' }, 401);
  await page.settle();
  assert.deepEqual([page.look().me, page.look().login.error], [null, 'That email already has an account.']);
});

test('signed out in the middle: the question is kept, the card opens, and it goes on after signing in', async t => {
  const page = await visit(t);
  expire(page);
  page.ask('something spicy under 300');
  await page.pass(10);
  assert.deepEqual([page.look().me, page.look().login.needed, page.look().busy], [null, 1, null]);
  assert.equal(page.look().note?.text, "You've been signed out. Sign in to carry on.");
  page.hold('table/ask');
  await signIn(page);
  assert.deepEqual([page.look().me?.name, page.look().note, page.look().login.needed], ['Asha', null, 0]);
  assert.deepEqual(page.to('ask').map(call => call.body.text), ['something spicy under 300', 'something spicy under 300']);
  assert.equal(page.look().busy, 'Thinking');
});

test('signed out with a full bill: nothing on it is lost, and signing in never orders it', async t => {
  const page = await visit(t);
  page.add(page.dish('paneer'), 1);
  await page.pass(10);
  expire(page);
  page.setQty('paneer', 3);
  await page.pass(410);
  assert.deepEqual([page.look().login.needed, page.look().scene, page.look().bill.lines[0]!.qty], [1, 'bill', 3]);
  // They close the card and press on. It comes back, because the server can't do anything for them until then.
  page.dismiss();
  page.setQty('paneer', 2);
  assert.equal(page.look().login.needed, 2);
  await signIn(page);
  await page.pass(400);
  assert.deepEqual([page.db.lines[0]!.quantity, page.look().bill.state], [2, 'open']);

  expire(page);
  void page.place();
  await page.pass(10);
  assert.deepEqual([page.look().login.needed, page.look().bill.state], [1, 'open']);
  await signIn(page);
  await page.pass(5000);
  assert.deepEqual([page.to('place').length, page.db.orders.length], [1, 0]);
  void page.place();
  await page.pass(10);
  assert.equal(page.db.orders.length, 1);
});

test('"Not now" means that it does not happen later either', async t => {
  const page = await visit(t);
  expire(page);
  page.ask('something spicy under 300');
  await page.pass(10);
  page.dismiss();
  await signIn(page);
  assert.equal(page.to('ask').length, 1);
});

test('someone else gets a clean table, and signing out leaves nothing behind', async t => {
  const page = await visit(t);
  page.go('results');
  await page.pass(10);
  page.add(page.dish('paneer'), 1);
  await page.pass(10);
  expire(page);
  page.setQty('paneer', 2);
  await page.pass(410);
  Object.assign(page.db, { carts: 7, lines: [], person: { ...page.db.person, key: 'k2', name: 'Ravi', address: null } });
  await signIn(page);
  assert.deepEqual([page.look().me, page.look().scene, page.look().bill.lines, page.look().turns], [{ key: 'k2', name: 'Ravi', address: '' }, 'opening', [], []]);
  assert.equal(page.to('cart', 'POST').length, 2, 'a change of the first person is not made for the second');

  page.go('results');
  await page.pass(10);
  const before = page.to('search').length;
  await page.signOut();
  assert.deepEqual([page.look().me, page.look().scene, page.look().found, page.look().login.needed], [null, 'opening', null, 0]);
  await signIn(page);
  page.go('results');
  await page.pass(10);
  assert.equal(page.to('search').length, before + 1, 'nothing comes from memory');
});

test('a slow server says so after four seconds, and everything goes on when it is awake', async t => {
  const page = await visit(t, { signedIn: false });
  page.hold('auth');
  void page.submit(asha);
  await page.pass(3750);
  assert.equal(page.look().slow, false);
  await page.pass(500);
  assert.equal(page.look().slow, true);
  page.reply(last(page.calls));
  await page.pass(10);
  assert.deepEqual([page.look().slow, page.look().me?.name], [false, 'Asha']);
});
