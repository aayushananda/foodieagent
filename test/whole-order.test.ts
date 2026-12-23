import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { testProvider } from '../scripts/test-provider.ts';
import { createTwiggy } from '../web/src/twiggy/actions.ts';
import { besideOf, billOf, dishesOf, phaseOf, shownLines } from '../web/src/twiggy/state.ts';
import { harness } from './genie-helpers.ts';
import { evening } from './table-helpers.ts';

/** The page's own code, without a browser, talking to the real server and its database. */
async function stranger(t: TestContext) {
  const clock = { now: evening };
  let thoughts = 0;
  const provider = { ...testProvider, propose: (...input: Parameters<typeof testProvider.propose>) => {
    thoughts++;
    return testProvider.propose(...input);
  } };
  const h = await harness({ provider, clock: () => new Date(clock.now) });
  t.after(h.cleanup);
  const origin = 'http://127.0.0.1:' + h.port;
  const real = globalThis.fetch;
  let cookie = '';
  const sent: string[] = [];
  t.mock.method(globalThis, 'fetch', async (path: string | URL, init: RequestInit = {}) => {
    // The server lives in this process too, and calls its own MCP tools with a whole address.
    if (typeof path !== 'string' || !path.startsWith('/')) return real(path, init);
    sent.push((init.method ?? 'GET') + ' ' + path.replace('/api/', ''));
    const res = await real(origin + path, { ...init, headers: { ...init.headers as object, Origin: origin, Cookie: cookie } });
    cookie = res.headers.getSetCookie()[0]?.split(';')[0] ?? cookie;
    return res;
  });
  const twiggy = createTwiggy();
  t.after(twiggy.start());
  const look = () => {
    const s = twiggy.read();
    return { ...s, bill: billOf(s, phaseOf(s)), six: dishesOf(s), beside: besideOf(s) };
  };
  async function until(ready: (now: ReturnType<typeof look>) => unknown, what: string) {
    for (let tries = 0; tries < 500; tries++) {
      const now = look();
      if (ready(now)) return now;
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    const { scene, busy, note, bill, login } = look();
    throw new Error(`${what} never happened: ${JSON.stringify({ scene, busy, note, bill: bill.state, login })}`);
  }
  await until(now => now.allergens.length, 'the first answer');
  const signUp = async () => {
    twiggy.does.switchMode();
    void twiggy.does.submit({ name: 'Asha', email: 'asha-' + crypto.randomUUID() + '@example.test', password: 'a long enough password', address: '12 Sample Street' });
    return until(now => now.me, 'signing up');
  };
  return { ...twiggy.does, look, until, signUp, clock, sent, thoughts: () => thoughts };
}

test('one whole order through the real server: ask, open a dish, add it, place it', async t => {
  const page = await stranger(t);
  const { me } = await page.signUp();
  assert.deepEqual([me!.name, me!.address], ['Asha','12 Sample Street']);
  page.ask('something spicy under 300 within 30 minutes');
  assert.deepEqual([page.look().scene, page.look().busy], ['results','Thinking']);
  const found = await page.until(now => !now.busy, 'an answer');
  assert.deepEqual([found.limits.taste, found.limits.price, found.limits.minutes], ['spicy', 300, 30]);
  assert.equal(found.six.length, 6);
  assert.ok(found.six.every(d => d.price <= 300 && d.minutes <= 30 && d.taste.includes('spicy')));
  assert.equal(found.turns[0]!.you, 'something spicy under 300 within 30 minutes');
  assert.deepEqual(found.turns[0]!.steps.slice(0, 2).map(step => step.detail),
    ['view_cart: nothing in it yet','search_restaurants: Bengaluru, spicy, up to ₹300, within 30 minutes']);
  const first = found.six[0]!;
  page.openDish(first.id);
  page.add(page.look().dish!, 1);
  const open = await page.until(now => now.bill.state === 'open', 'the review');
  assert.deepEqual([open.bill.total, open.bill.kitchen, open.bill.lines.length], [first.price, first.kitchen, 1]);
  void page.place();
  const placed = await page.until(now => now.bill.state === 'placed', 'the order');
  assert.equal(placed.bill.number, open.bill.number);
  page.go('tracking');
  const [order] = page.look().orders;
  assert.deepEqual([order!.id, order!.stage, order!.total, order!.canCancel], [placed.order, 0, first.price, true]);
  assert.equal(page.thoughts() > 0, true);
});

test('a whole order made with buttons never asks the model anything', async t => {
  const page = await stranger(t);
  await page.signUp();
  page.ask('Show everything');
  const { six } = await page.until(now => now.scene === 'results' && !now.busy, 'every dish');
  assert.equal(six.length, 6);
  page.openDish(six[0]!.id);
  page.nextDish();
  assert.equal(page.look().dish!.id, six[1]!.id);
  page.add(page.look().dish!, 1);
  const { beside } = await page.until(now => now.bill.state === 'open' && now.beside.length, 'something to go with it');
  await new Promise(resolve => setTimeout(resolve, 360));
  page.add(beside[0]!, 1);
  page.setQty(six[1]!.id, 2);
  page.setQty(six[1]!.id, 3);
  const both = await page.until(now => now.bill.state === 'open' && !now.wishes.length && now.basket.lines.length === 2, 'both dishes');
  assert.deepEqual(both.bill.lines.map(l => l.qty), [3, 1]);
  assert.equal(both.bill.total, six[1]!.price * 3 + beside[0]!.price);
  void page.place();
  await page.until(now => now.bill.state === 'placed' || now.bill.state === 'second-yes', 'the server');
  if (page.look().bill.state === 'second-yes') void page.place();
  const { orders, basket } = await page.until(now => now.bill.state === 'placed', 'the order');
  assert.deepEqual([orders.length, shownLines({ basket, wishes: [] }).length], [1, 0]);
  assert.equal(page.thoughts(), 0);
  assert.ok(!page.sent.some(call => /genie|ask/.test(call)));
});
