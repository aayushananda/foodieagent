import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApi, Refusal, Silent, SignedOut, Unreachable } from '../web/src/twiggy/api.ts';
import { fakeServer } from './web-helpers.ts';

const limits = { price: null, minutes: null, taste: null, diet: 'any' as const, avoid: [] };
const find = (price: number) => ({ limits: { ...limits, price }, topic: {} });
const question = { text: 'dosa', seen: 0, fresh: true, limits, topic: {}, kitchen: null, screenDishIds: [] };
const change = { dish: 'D0001', quantity: 2, swap: false, diet: 'any' as const, avoid: [], seen: 0 };

test('a read is tried three times, and only when nobody answered', async t => {
  const { calls, pass, settle } = fakeServer(t);
  const api = createApi(() => {});
  const answer = api.search(find(300), 1);
  await settle();
  calls[0]!.fail();
  await pass(499, 499);
  assert.equal(calls.length, 1);
  await pass(1, 1);
  assert.equal(calls.length, 2);
  calls[1]!.answer({}, 503);
  await pass(1499, 1499);
  assert.equal(calls.length, 2);
  await pass(1, 1);
  calls[2]!.answer({ dishes: [] });
  assert.deepEqual(await answer, { dishes: [] });
  assert.equal(calls.length, 3);

  for (const [status, code, kind] of [[400, 'INVALID_INPUT', Refusal], [500, 'INVALID_RESULT', Refusal], [401, 'UNAUTHORIZED', SignedOut]] as const) {
    const before: number = calls.length;
    const refused = assert.rejects(api.cart(), kind);
    await settle();
    calls.at(-1)!.answer({ code }, status);
    await refused;
    await pass(5000);
    assert.equal(calls.length, before + 1, status + ' is an answer');
  }
});

test('the pauses are a little random, and an answer that takes ten seconds is given up', async t => {
  const { calls, pass } = fakeServer(t);
  t.mock.method(Math, 'random', () => 0.999);
  const api = createApi(() => {});
  void api.orders().catch(() => {});
  await pass(9999, 9999);
  assert.deepEqual([calls.length, calls[0]!.cancelled], [1, false]);
  await pass(1, 1);
  assert.equal(calls[0]!.cancelled, true);
  await pass(749, 749);
  assert.equal(calls.length, 1);
  await pass(1, 1);
  assert.equal(calls.length, 2);
});

test('a newer search cancels the older one without an error, and its late answer is thrown away', async t => {
  const { calls, settle } = fakeServer(t);
  const api = createApi(() => {});
  const first = api.search(find(200), 1);
  await settle();
  const second = api.search(find(300), 1);
  await settle();
  assert.deepEqual([calls[0]!.cancelled, calls[1]!.cancelled], [true, false]);
  calls[1]!.answer({ dishes: ['new'] });
  assert.deepEqual(await second, { dishes: ['new'] });
  calls[0]!.answer({ dishes: ['old'] });
  assert.equal(await first, null);
  // A menu is another kind of read and is left alone.
  const menu = api.menu('R001');
  const third = api.search(find(400), 1);
  await settle();
  calls[3]!.answer({ dishes: [] });
  calls[2]!.answer({ dishes: ['menu'] });
  assert.deepEqual([await third, await menu], [{ dishes: [] }, { dishes: ['menu'] }]);
});

test('the same search is shared while it runs, kept for a minute, and forgotten with the person', async t => {
  const { calls, pass, settle } = fakeServer(t, call => call.path.startsWith('/api/table/menu') && call.answer({ dishes: [call.path] }));
  const api = createApi(() => {});
  const twice = Promise.all([api.search(find(300), 1), api.search(find(300), 1)]);
  await settle();
  assert.equal(calls.length, 1);
  calls[0]!.answer({ dishes: ['a'] });
  await twice;
  await pass(59_000);
  await api.search(find(300), 1);
  assert.equal(calls.length, 1);
  await pass(1000);
  void api.search(find(300), 1);
  await settle();
  assert.equal(calls.length, 2);
  calls[1]!.answer({ dishes: ['b'] });

  await api.menu('R001');
  await pass(299_000, 5000);
  await api.menu('R001');
  assert.equal(calls.length, 3);
  api.forget();
  await api.menu('R001');
  assert.equal(calls.length, 4);
  // The order itself is never kept.
  void api.cart();
  void api.cart();
  await settle();
  assert.equal(calls.length, 6);
  assert.equal(calls[4]!.cancelled, true);
});

test('a change to the order is sent once, whatever happens to it', async t => {
  const { calls, pass, settle } = fakeServer(t);
  const api = createApi(() => {});
  const lost = assert.rejects(api.change(change), Unreachable);
  await settle();
  calls[0]!.fail();
  await lost;
  await pass(20_000, 1000);
  assert.equal(calls.length, 1);
  const refused = api.change(change).catch((error: unknown) => error);
  await settle();
  calls[1]!.answer({ refused: { code: 'ALLERGEN_CONFLICT', conflicting_allergens: ['dairy'] } });
  const error = await refused;
  assert.ok(error instanceof Refusal);
  assert.deepEqual([error.code, error.details], ['ALLERGEN_CONFLICT', { conflicting_allergens: ['dairy'] }]);
  // The browser finishes it even when they close the page right after the press.
  assert.ok(calls.every(call => call.keepalive));
});

test('placing an order repeats the very same review after a lost answer', async t => {
  const { calls, pass, settle } = fakeServer(t);
  const api = createApi(() => {});
  const placed = api.place('review-1', 0);
  await settle();
  calls[0]!.fail();
  await pass(500);
  calls[1]!.answer({}, 502);
  await pass(1500);
  calls[2]!.answer({ order: 'o1', orders: [] });
  assert.deepEqual(await placed, { order: 'o1', orders: [] });
  assert.deepEqual(calls.map(call => call.body), Array(3).fill({ review: 'review-1', seen: 0 }));
});

test('a slow answer says so after four seconds, and a sleeping server is asked every five whether it is awake', async t => {
  const { calls, pass, settle, paths } = fakeServer(t, call => {
    if (call.path === '/healthz' && Date.now() - began >= 30_000) call.answer({ commit: 'local' });
    else if (call.path === '/healthz') call.fail();
  });
  const began = Date.now();
  const notes: boolean[] = [];
  const api = createApi(waiting => notes.push(waiting));
  const quick = api.menu('R001');
  await pass(3999, 3999);
  calls[0]!.answer({ dishes: [] });
  await quick;
  assert.deepEqual(notes, []);

  const answer = api.start();
  for (let i = 1; i <= 3; i++) {
    await settle();
    calls.at(-1)!.answer('', 502);
    await pass(1500);
  }
  await pass(6000);
  assert.deepEqual(notes, [true]);
  await pass(20_000);
  assert.equal(paths().at(-1), 'start', 'once it is awake, the request is repeated');
  assert.ok(calls.filter(call => call.path === '/healthz').length >= 4);
  calls.at(-1)!.answer({ allergens: [], me: null });
  assert.deepEqual(await answer, { allergens: [], me: null });
  assert.deepEqual(notes, [true, false]);
});

test('a server that stays asleep for two minutes is given up', async t => {
  const { calls, pass } = fakeServer(t, call => call.fail());
  const api = createApi(() => {});
  const given: unknown[] = [];
  void api.start().catch(e => given.push(e));
  await pass(100_000, 1000);
  assert.equal(given.length, 0);
  await pass(30_000, 1000);
  assert.ok(given[0] instanceof Unreachable);
  assert.equal(calls.filter(call => call.path === '/healthz').length, 24);
});

test('Genie may think for a long time, but not in silence for thirty seconds', async t => {
  const { calls, pass, settle } = fakeServer(t, call => {
    if (call.path === '/healthz') call.answer({});
  });
  const notes: boolean[] = [];
  const api = createApi(waiting => notes.push(waiting));
  const steps: (string | null)[] = [];
  const answer = api.ask(question, tool => steps.push(tool));
  await settle();
  const talk = calls.at(-1)!.open();
  await pass(20_000, 1000);
  talk.send('step', { tool: null });
  await pass(20_000, 1000);
  talk.send('step', { tool: 'search_restaurants' });
  await pass(5000);
  talk.send('answer', { says: 'Here' });
  talk.end();
  assert.deepEqual([await answer, steps, notes], [{ says: 'Here' }, [null, 'search_restaurants'], []]);

  const quiet = assert.rejects(api.ask(question, () => {}), Silent);
  await settle();
  const other = calls.at(-1)!.open();
  for (let i = 0; i < 6; i++) {
    other.beat();
    await pass(5000, 1000);
  }
  await quiet;
  assert.equal(calls.at(-1)!.cancelled, true, 'a sign of life is no progress');
});

test('a new question stops the one before it, and nothing is shown for it', async t => {
  const { calls, settle } = fakeServer(t, call => {
    if (call.path === '/healthz') call.answer({});
  });
  const api = createApi(() => {});
  const first = api.ask(question, () => {});
  await settle();
  calls.at(-1)!.open();
  const second = api.ask({ ...question, text: 'idli' }, () => {});
  await settle();
  assert.equal(await first, null);
  const talk = calls.at(-1)!.open();
  talk.send('answer', { says: 'Idli' });
  talk.end();
  assert.deepEqual(await second, { says: 'Idli' });
  const broken = assert.rejects(api.ask(question, () => {}), Unreachable);
  await settle();
  calls.at(-1)!.open().drop();
  await broken;
  const refused = assert.rejects(api.ask(question, () => {}), Refusal);
  await settle();
  calls.at(-1)!.open().send('problem', { code: 'STALE_TURN' });
  await refused;
});

test('the order stream hands on news, stays open on signs of life, and notices when it has gone dead', async t => {
  const { calls, pass, settle } = fakeServer(t);
  const api = createApi(() => {});
  const news: unknown[] = [];
  const stop = new AbortController();
  let signs = 0;
  const dead = assert.rejects(api.watch(stop.signal, () => signs++, orders => news.push(orders)), Unreachable);
  await settle();
  const live = calls[0]!.open();
  live.send('orders', ['a']);
  for (let i = 0; i < 5; i++) {
    await pass(15_000, 5000);
    live.beat();
  }
  await settle();
  // Opening it is the first sign of life.
  assert.deepEqual([news, signs, calls[0]!.cancelled], [[['a']], 7, false]);
  await pass(41_000, 1000);
  await dead;
  // Closing it on purpose is not an error.
  const closed = api.watch(stop.signal, () => {}, () => {});
  await settle();
  calls[1]!.open();
  stop.abort();
  await closed;
});
