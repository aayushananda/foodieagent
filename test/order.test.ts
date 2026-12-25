import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mustGo } from '../web/src/table/lib/limits.ts';
import { clockTime } from '../web/src/table/lib/words.ts';
import { clashOf, force } from '../web/src/twiggy/state.ts';
import { menu, receipt, visit } from './web-helpers.ts';

const last = <T>(list: T[]) => list.at(-1)!;

test('a whole order: open a dish, add it, place it, and it is on its way', async t => {
  const page = await visit(t);
  const { look, pass, to, calls } = page;
  assert.deepEqual([look().scene, look().me?.name, look().bill.number], ['opening','Asha','N1']);
  page.go('results');
  assert.equal(look().busy, 'Looking through the kitchens');
  await pass(10);
  assert.deepEqual([look().busy, look().six.length, look().scene], [null, 6, 'results']);
  page.openDish('paneer');
  assert.equal(look().dish?.name, 'Kadai Paneer (Regular)');
  page.add(look().dish!, 2);
  // It is on the bill at once, and the button waits for the server.
  assert.deepEqual([look().scene, look().bill.lines[0]!.qty, look().bill.total, look().bill.state], ['bill', 2, 544, 'checking']);
  await pass(10);
  assert.equal(look().bill.state, 'open');
  assert.deepEqual(last(to('cart')).body, { dish: 'paneer', quantity: 2, swap: false, diet: 'any', avoid: [], seen: 0 });
  assert.deepEqual(look().beside, ['naan','lassi','dal']);
  void page.place();
  assert.equal(look().bill.state, 'placing');
  await pass(10);
  // The number on the paper doesn't change when the stamp comes down. The next bill has its own before anyone sees it.
  assert.deepEqual([look().bill.state, look().bill.number, look().order], ['placed','N1', look().orders[0]!.id]);
  assert.equal(look().basket.number, 'N2');
  // What stands beside the paper stays there too.
  assert.deepEqual(look().beside, ['naan','lassi','dal']);
  page.go('tracking');
  assert.deepEqual([look().scene, look().orders[0]!.code, look().bill.lines.length], ['tracking','BLR 0001', 0]);
  assert.ok(!calls.some(call => call.path.includes('/ask')));
});

test('ten quick presses on plus send one change with the final number', async t => {
  const { add, setQty, look, dish, pass, to } = await visit(t);
  add(dish('paneer'), 1);
  await pass(10);
  assert.equal(to('cart', 'POST').length, 1);
  assert.equal(to('review').length, 1);
  for (let qty = 2; qty <= 11; qty++) {
    setQty('paneer', qty);
    assert.equal(look().bill.lines[0]!.qty, qty);
    await pass(30, 30);
  }
  await pass(360);
  assert.equal(to('cart', 'POST').length, 1);
  await pass(50, 10);
  assert.deepEqual(to('cart', 'POST').map(call => call.body.quantity), [1, 11]);
  assert.equal(to('review').length, 2);
  assert.deepEqual([look().bill.state, look().bill.total], ['open', 2992]);
});

test('while a change is on its way, only the newest number of each dish waits behind it', async t => {
  const { add, setQty, look, dish, pass, to, hold, release, reply } = await visit(t);
  add(dish('paneer'), 1);
  await pass(10);
  hold('POST /api/table/cart');
  setQty('paneer', 2);
  await pass(400);
  setQty('paneer', 3);
  await pass(400);
  setQty('paneer', 4);
  await pass(1000);
  const cart = () => to('cart', 'POST').map(call => call.body.quantity);
  assert.deepEqual(cart(), [1, 2]);
  release();
  reply(last(to('cart', 'POST')));
  await pass(10);
  assert.deepEqual(cart(), [1, 2, 4]);
  assert.deepEqual([look().bill.lines[0]!.qty, look().bill.state], [4, 'open']);
  assert.ok(!to('cart', 'POST').some(call => call.cancelled));
});

test('when the server refuses a change, the bill goes back and a note says why', async t => {
  const { add, setQty, look, dish, pass, to, hold } = await visit(t);
  add(dish('paneer'), 1);
  await pass(10);
  hold('POST /api/table/cart');
  setQty('paneer', 3);
  await pass(400);
  assert.equal(look().bill.lines[0]!.qty, 3);
  last(to('cart', 'POST')).answer({ refused: { code: 'RESTAURANT_CLOSED' } });
  await pass(10);
  assert.deepEqual([look().bill.lines[0]!.qty, look().bill.state, look().note?.text],
    [1, 'open', 'Tadka Cafe 73 is closed right now.']);
});

test('an order that the server has said no to can not be placed, only checked again', async t => {
  const { add, look, dish, pass, to, hold, release, recheck } = await visit(t);
  add(dish('paneer'), 1);
  hold('POST /api/table/review');
  await pass(10);
  assert.equal(look().bill.state, 'checking');
  last(to('review')).answer({ refused: { code: 'RESTAURANT_CLOSED', opens_at: '2026-12-22T10:00:00+05:30' } });
  await pass(10);
  assert.deepEqual([look().bill.state, look().note?.text], ['refused', 'Tadka Cafe 73 is closed right now. It opens at 10:00 am.']);
  // A press asks the server once more. When the kitchen has opened, the order can be placed.
  release();
  recheck();
  await pass(10);
  assert.deepEqual([look().bill.state, to('review').length], ['open', 2]);
});

test('once the server says that a kitchen is closed, the page stops saying anything else', async t => {
  const { openDish, add, look, dish, pass, to, hold, go, laid } = await visit(t);
  go('results');
  await pass(10);
  openDish('paneer');
  hold('POST /api/table/review');
  add(dish('paneer'), 1);
  await pass(10);
  const searches = to('search').length;
  last(to('review')).answer({ refused: { code: 'RESTAURANT_CLOSED', opens_at: '2026-12-22T10:00:00+05:30' } });
  await pass(10);
  go('dish');
  await pass(10);
  assert.deepEqual([look().scene, look().shut], ['dish', 'Tadka Cafe 73 is closed right now. It opens at 10:00 am.']);
  // The dishes on the table are from before. Less than a minute has passed, and still nothing comes from memory.
  hold('search');
  go('results');
  await pass(10);
  assert.deepEqual([look().scene, to('search').length], ['results', searches + 1]);
  last(to('search')).answer(laid(menu.slice(0, 6), { closed: true, opens: '2026-12-22T10:00:00+05:30' }));
  await pass(10);
  assert.equal(look().found?.closed?.opens, '2026-12-22T10:00:00+05:30');
});

test('a dish the server refuses never stays on the bill', async t => {
  const { openDish, add, look, pass, to, hold } = await visit(t);
  openDish('D1815');
  hold('POST /api/table/cart');
  add(look().dish!, 1);
  await pass(10);
  assert.equal(look().scene, 'bill');
  last(to('cart', 'POST')).answer({ refused: { code: 'RESTAURANT_CLOSED' } });
  await pass(10);
  assert.deepEqual([look().scene, look().bill.lines.length, look().note?.tone], ['dish', 0, 'problem']);
});

test('a lost answer to a change is settled by looking at the order itself', async t => {
  const { add, setQty, look, dish, pass, to, hold, db } = await visit(t);
  add(dish('paneer'), 1);
  await pass(10);
  hold('POST /api/table/cart');
  setQty('paneer', 2);
  await pass(400);
  // It arrived, but the answer didn't.
  const lost = last(to('cart', 'POST'));
  db.lines = [{ ...db.lines[0]!, quantity: 2 }];
  db.revision++;
  lost.fail();
  await pass(10);
  assert.deepEqual([look().bill.lines[0]!.qty, look().note, to('cart', 'POST').length], [2, null, 2]);
  setQty('paneer', 5);
  await pass(400);
  // This one never arrived.
  last(to('cart', 'POST')).fail();
  await pass(10);
  assert.deepEqual([look().bill.lines[0]!.qty, look().note?.text], [2, "Twiggy can't be reached right now. Nothing was ordered."]);
  assert.equal(to('cart', 'POST').length, 3);
});

test('a dish they now avoid has to go before the bill can be ordered', async t => {
  const page = await visit(t);
  const { add, place, saveMine, setQty, look, dish, pass, to } = page;
  add(dish('paneer'), 2);
  await pass(400);
  add(dish('naan'), 1);
  await pass(400);
  assert.equal(look().bill.state, 'open');
  const reviews = to('review').length;
  // Both are on the bill already when they say what they avoid.
  saveMine({ ...look().mine, avoid: ['dairy','gluten'] });
  const why = () => mustGo(look().bill.lines, force(look()))?.why ?? null;
  assert.deepEqual([why(), look().bill.state], ['Kadai Paneer has dairy on its label.', 'checking']);
  await pass(1000);
  // The server would only refuse it, so it isn't asked, and nothing can be placed.
  void place();
  await pass(1000);
  assert.deepEqual([to('review').length, to('place').length, look().bill.state, look().note], [reviews, 0, 'checking', null]);
  setQty('paneer', 0);
  assert.equal(why(), 'Butter Naan has gluten on its label.');
  await pass(1000);
  assert.deepEqual([to('review').length, look().basket.lines.map(l => l.dish.id)], [reviews, ['naan']]);
  add(dish('dal'), 1);
  setQty('naan', 0);
  await pass(1000);
  assert.deepEqual([why(), look().bill.state, look().bill.lines.map(l => l.dish.id)], [null, 'open', ['dal']]);
  void place();
  await pass(10);
  assert.deepEqual([look().bill.state, page.db.orders.length], ['placed', 1]);
});

test('an allergy told in another window is on the bill as soon as the server says so', async t => {
  const page = await visit(t);
  const { add, look, dish, pass, to, hold, release, act } = page;
  add(dish('paneer'), 1);
  hold('review');
  await pass(10);
  page.db.talk = { version: 2, avoid: ['dairy'], words: [] };
  last(to('review')).answer({ refused: { code: 'ALLERGEN_CONFLICT', conflicting_allergens: ['dairy'] } });
  release();
  await pass(10);
  assert.deepEqual([look().limits.avoid, mustGo(look().bill.lines, force(look()))?.why], [['dairy'], 'Kadai Paneer has dairy on its label.']);
  assert.equal(look().note?.button?.label, 'Take it off');
  act(look().note!.button!.act);
  await pass(1000);
  assert.deepEqual([page.db.lines, look().note], [[], null]);
  // The same button is on the paper. Pressing that one takes the note away too.
  page.db.talk = { version: 2, avoid: [], words: [] };
  page.setLimit({ avoid: [] });
  hold('review');
  add(dish('paneer'), 1);
  add(dish('dal'), 1);
  await pass(400);
  add(dish('dal'), 1);
  await pass(10);
  last(to('review')).answer({ refused: { code: 'ALLERGEN_CONFLICT', conflicting_allergens: ['dairy'] } });
  await pass(10);
  assert.equal(look().note?.button?.label, 'Take it off');
  page.setQty('paneer', 1);
  assert.equal(look().note?.button?.label, 'Take it off');
  page.setQty('paneer', 0);
  assert.equal(look().note, null);
});

test('a review of an older bill is thrown away', async t => {
  const { add, setQty, look, dish, pass, to, hold, release, reply } = await visit(t);
  hold('review');
  add(dish('paneer'), 1);
  await pass(10);
  const [old] = to('review');
  setQty('paneer', 2);
  assert.equal(old!.cancelled, true);
  await pass(400);
  assert.equal(to('review').length, 2);
  release();
  reply(to('review')[1]!);
  await pass(10);
  assert.deepEqual([look().bill.state, look().bill.total, look().review?.id], ['open', 544, 'review-1']);
  // Once the bill changes again, that review can't be used either.
  setQty('paneer', 3);
  assert.equal(look().bill.state, 'checking');
});

test('two quick presses on "Place order" make one order, and so does a lost answer', async t => {
  const { add, place, look, dish, pass, to, hold, release, reply, db } = await visit(t);
  add(dish('paneer'), 1);
  await pass(10);
  hold('place');
  void place();
  void place();
  await pass(10);
  assert.equal(to('place').length, 1);
  // The server placed it, but nobody heard.
  release();
  hold('place');
  to('place')[0]!.fail();
  await pass(500);
  release();
  reply(to('place')[1]!);
  await pass(10);
  assert.equal(db.orders.length, 1);
  assert.equal(new Set(to('place').map(call => call.body.review)).size, 1);
  assert.deepEqual([look().bill.state, look().orders.length], ['placed', 1]);
  void place();
  await pass(10);
  assert.equal(to('place').length, 2);
});

test('when no answer to "Place order" comes back at all, the orders are read before it can be pressed again', async t => {
  const { add, place, look, dish, pass, to, hold, release, reply, db } = await visit(t);
  add(dish('paneer'), 1);
  await pass(10);
  hold('place', 'orders');
  void place();
  await pass(10);
  to('place')[0]!.fail();
  await pass(500);
  to('place')[1]!.fail();
  await pass(1500);
  to('place')[2]!.fail();
  await pass(10);
  assert.deepEqual([look().bill.state, to('orders').length], ['placing', 1]);
  // It hadn't arrived. The same review can be placed again.
  last(to('orders')).answer([]);
  await pass(10);
  assert.deepEqual([look().bill.state, look().note?.text], ['open', "Twiggy can't be reached right now. Nothing was ordered."]);
  void place();
  await pass(10);
  const review = last(to('place')).body.review;
  assert.equal(review, to('place')[0]!.body.review);
  release();
  reply(last(to('place')));
  await pass(10);
  assert.deepEqual([look().bill.state, db.orders.length], ['placed', 1]);
});

test('while nobody can tell whether an order was placed, the button checks that and nothing else', async t => {
  const { add, place, look, dish, pass, to, hold, release, reply, db, me, calls, ask, act } = await visit(t);
  add(dish('paneer'), 1);
  await pass(10);
  hold('place', 'orders', 'healthz');
  void place();
  // It arrives, but no answer comes back, and for minutes nothing else does either.
  await pass(10);
  release();
  hold('place', 'orders', 'healthz');
  reply({ ...to('place')[0]!, answer: () => undefined });
  for (let tries = 0; tries < 300 && !look().note; tries++) {
    for (const call of calls) if (!call.done && !call.cancelled && !call.path.includes('live')) call.fail();
    await pass(500, 500);
  }
  assert.deepEqual([look().note?.text, look().note?.button?.label, look().bill.state],
    ["We can't tell yet whether your order was placed.", 'Check again', 'placing']);
  // They ask Genie something in the meantime.
  release();
  hold('ask');
  ask('hello');
  await pass(10);
  const stream = last(to('ask')).open();
  stream.send('answer', { ...me(), says: 'Hello.', asks: [], sets: [], steps: [], failure: null, lead: null, order: null, sure: false, topic: {}, kitchen: null, table: null,
    limits: { price: null, minutes: null, taste: null, diet: 'any', avoid: [] } });
  await pass(10);
  assert.equal(look().note?.button?.label, 'Check again');
  const asked = to('ask').length;
  act(look().note!.button!.act);
  await pass(10);
  assert.deepEqual([to('ask').length, look().note, look().placing, look().orders.length, db.orders.length], [asked, null, false, 1, 1]);
});

test('an order from another kitchen starts again, and only then', async t => {
  const { add, look, dish, pass, to, openDish, go } = await visit(t);
  add(dish('paneer'), 1);
  // The second half of a double press lands on whatever has moved there. It adds nothing.
  add(dish('naan'), 1);
  await pass(400);
  go('results');
  await pass(10);
  openDish('dosa');
  assert.equal(clashOf(look()), 'Tadka Cafe 73');
  add(look().dish!, 1);
  await pass(10);
  assert.deepEqual(to('cart', 'POST').map(call => call.body.swap), [false, true]);
  assert.deepEqual(look().bill.lines.map(l => l.dish.id), ['dosa']);
});

test('leaving the page sends a waiting change at once', async t => {
  const window = new EventTarget();
  Object.assign(globalThis, { window });
  t.after(() => Reflect.deleteProperty(globalThis, 'window'));
  const { add, setQty, dish, pass, settle, to } = await visit(t);
  add(dish('paneer'), 1);
  await pass(10);
  setQty('paneer', 2);
  window.dispatchEvent(new Event('pagehide'));
  await settle();
  assert.deepEqual([last(to('cart', 'POST')).body.quantity, last(to('cart', 'POST')).keepalive], [2, true]);
});

test('when Genie asks whether to cancel an order, its page has the same question, until they leave it', async t => {
  const page = await visit(t, { orders: [receipt('1', 'PLACED'), receipt('2', 'PLACED')] });
  const { look, pass, to, hold, me } = page;
  const [, order] = look().orders;
  hold('ask');
  const say = async (words: string, more: object) => {
    page.ask(words);
    await pass(10);
    const stream = last(to('ask')).open();
    await pass(10);
    stream.send('answer', { ...me(), says: words, asks: [], sets: [], steps: [], failure: null, lead: null, order: null, sure: false, topic: {}, kitchen: null, table: null,
      limits: { price: null, minutes: null, taste: null, diet: 'any', avoid: [] }, ...more, talk: { version: 1, avoid: [], words: [] } });
    stream.end();
    await pass(10);
  };
  // "Which one?" has two buttons, and nothing else on the page moves.
  await say('cancel my order', { asks: ['Kadai Paneer from Tadka Cafe 73, ordered at 7:30 pm', 'Kadai Paneer from Tadka Cafe 73, ordered at 7:31 pm'] });
  assert.deepEqual([look().scene, look().sure, look().turns[0]!.asks?.length], ['results', null, 2]);
  await say('the second', { lead: 'tracking', order: order!.id, sure: true });
  assert.deepEqual([look().scene, look().order, look().sure], ['tracking', order!.id, { order: order!.id }]);
  // Going elsewhere is a no. Coming back shows the order, without the question.
  page.go('opening');
  assert.equal(look().sure, null);
  page.openOrder(order!.id);
  assert.deepEqual([look().scene, look().sure], ['tracking', null]);
  assert.equal(to('cancel').length, 0);
  // A look at an order isn't a question about it.
  await say('where is it', { lead: 'tracking', order: order!.id });
  assert.deepEqual([look().scene, look().sure], ['tracking', null]);
});

test("a dish from a closed kitchen can be looked at, and its page says when the kitchen opens", async t => {
  const page = await visit(t);
  const { look, pass, go, db, dish, openDish, add, to } = page;
  const { kitchen, kitchenId } = dish('paneer');
  const soon = Date.now() + 2 * 60_000;
  db.shut.set(kitchenId, new Date(soon).toISOString());
  go('results');
  await pass(10);
  openDish('paneer');
  await pass(10);
  assert.equal(look().shut, `${kitchen} is closed right now. It opens at ${clockTime(soon)}.`);
  // Another kitchen is open, and nothing of that stays.
  openDish(menu.find(d => d.kitchen_id !== kitchenId)!.id);
  assert.equal(look().shut, null);
  await pass(10);
  assert.equal(look().shut, null);

  // The page still remembers the menu it read before the kitchen opened. By now that is old news.
  db.shut.delete(kitchenId);
  await pass(3 * 60_000, 30_000);
  const menus = () => to('menu/' + kitchenId).length;
  const before = menus();
  openDish('paneer');
  await pass(10);
  assert.deepEqual([menus(), look().shut], [before, null]);

  // It closes while they are looking at the dish, and only the server knows. One that was switched off doesn't say when it opens.
  db.shut.set(kitchenId, null);
  add(dish('paneer'), 1);
  await pass(10);
  assert.deepEqual([look().scene, look().shut, look().note?.text], ['dish', `${kitchen} is closed right now.`, `${kitchen} is closed right now.`]);
  assert.equal(look().bill.lines.length, 0);
});

test('when every kitchen is closed, a dish says so before its own menu is there', async t => {
  const page = await visit(t);
  const { look, pass, hold, go, to, openDish, db, dish, laid } = page;
  const { kitchen, kitchenId } = dish('paneer');
  const [first, own] = [Date.now() + 60 * 60_000, Date.now() + 9 * 60 * 60_000];
  db.shut.set(kitchenId, new Date(own).toISOString());
  hold('search', 'menu');
  go('results');
  await pass(10);
  last(to('search')).answer(laid(menu.slice(0, 6), { closed: true, opens: new Date(first).toISOString() }));
  await pass(10);
  openDish('paneer');
  // The first kitchen to open is another one, so its time isn't this one's.
  assert.equal(look().shut, `${kitchen} is closed right now.`);
  page.reply(last(to('menu/' + kitchenId)));
  await pass(10);
  assert.equal(look().shut, `${kitchen} is closed right now. It opens at ${clockTime(own)}.`);
});
