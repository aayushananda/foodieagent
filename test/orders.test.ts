import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { Commerce } from '../src/commerce.ts';
import { Problem } from '../src/errors.ts';
import { authenticate, issueToken, lockProfile, updateProfile } from '../src/identity.ts';
import { localPool } from '../src/db.ts';
import { highValue } from '../src/policy.ts';
import { place } from '../src/orders.ts';
import { tools, type ToolName } from '../src/contract.ts';

const db = localPool('twiggy_test');
after(() => db.end());
const start = Date.parse('2026-12-21T19:30:00+05:30');

async function shopper(budget = 500) {
  const { token } = await issueToken(db, { city: 'Bengaluru', diet: 'veg', allergens: ['peanuts'], budget });
  const session = await authenticate(db, 'Bearer ' + token);
  assert.ok(session);
  const owner = session.principal.id;
  let now = start;
  const commerce = new Commerce(db, async () => new Date(now));
  async function call<N extends ToolName>(name: N, args: object = {}) {
    return tools[name].outputSchema.parse(await commerce.execute(name, owner, args)) as
      ReturnType<(typeof tools)[N]['outputSchema']['parse']>;
  }
  return {
    owner, call, advance(ms: number) { now += ms; },
    add: (quantity = 1) => call('add_to_cart', { dish_id: 'D0001', quantity }),
    preview: () => call('preview_order'),
    place: (confirmation_id: string, extra: object = {}) => call('place_order', { confirmation_id, ...extra }),
    async count() {
      return (await db.query('SELECT count(*)::int AS n FROM orders WHERE owner=$1', [owner])).rows[0].n;
    },
  };
}

test('preview alone never places, confirmation is mandatory, scoped and invalidated by revision', async () => {
  const a = await shopper(1200);
  const b = await shopper();
  await assert.rejects(a.preview(), { code: 'EMPTY_CART' });
  await assert.rejects(a.call('place_order'), { code: 'INVALID_INPUT' });
  await assert.rejects(a.place(randomUUID()), { code: 'INVALID_CONFIRMATION' });
  const cart = await a.add();
  await assert.rejects(a.call('preview_order', { under_inr: 343 }), { code: 'BUDGET_EXCEEDED' });
  await assert.rejects(a.call('preview_order', { max_eta_minutes: 1 }), { code: 'ETA_EXCEEDED' });
  const quote = await a.preview();
  assert.equal(await a.count(), 0);
  assert.equal(quote.cart_id, cart.cart_id);
  assert.equal(Date.parse(quote.expires_at), start + 300_000);
  await assert.rejects(b.place(quote.confirmation_id), { code: 'INVALID_CONFIRMATION' });
  await a.add();
  await assert.rejects(a.place(quote.confirmation_id), { code: 'STALE_PREVIEW' });
  assert.equal(await a.count(), 0);
  assert.equal((await a.call('view_cart')).total_inr, 686);
});

test('changed profile, held lines, exact expiry and closed-at-placement all fail safely', async () => {
  const a = await shopper();
  await a.add();
  const quote = await a.preview();
  await updateProfile(db, a.owner, { diet: 'jain' });
  await assert.rejects(a.place(quote.confirmation_id), { code: 'STALE_PREVIEW' });
  await assert.rejects(a.preview(), { code: 'DIET_CONFLICT' });
  const held = await a.call('view_cart');
  assert.deepEqual(held.issues, ['DIET_CONFLICT']);
  assert.deepEqual((await a.call('add_to_cart', { operation: 'remove', line_id: held.lines[0]!.line_id })).lines, []);
  const b = await shopper();
  await b.add();
  const expired = await b.preview();
  b.advance(300_000);
  await assert.rejects(b.place(expired.confirmation_id), { code: 'EXPIRED_CONFIRMATION' });
  b.advance(Date.parse('2026-12-21T22:59:50+05:30') - start - 300_000);
  const last = await b.preview();
  b.advance(10_000);
  await assert.rejects(b.place(last.confirmation_id), { code: 'RESTAURANT_CLOSED' });
  assert.equal(await b.count(), 0);
});

test('two confirmations race for one revision, exactly one wins and a lost reply is recoverable', async () => {
  const a = await shopper();
  const cart = await a.add();
  const first = await a.preview();
  const second = await a.preview();
  const ids = [first.confirmation_id, second.confirmation_id];
  const outcomes = await Promise.allSettled(ids.map(id => a.place(id)));
  assert.equal(outcomes.filter(outcome => outcome.status === 'fulfilled').length, 1);
  const winner = outcomes.findIndex(outcome => outcome.status === 'fulfilled');
  const lost = outcomes[1 - winner]!;
  assert.ok(lost.status === 'rejected' && lost.reason.code === 'STALE_PREVIEW');
  const placed = outcomes[winner]!;
  assert.ok(placed.status === 'fulfilled');
  assert.equal(await a.count(), 1);
  const empty = await a.call('view_cart');
  assert.deepEqual(empty.lines, []);
  assert.equal(empty.revision, cart.revision + 1);
  assert.notEqual(empty.cart_id, cart.cart_id);
  a.advance(500_000);
  await a.add();
  const recovered = await a.place(ids[winner]!);
  assert.equal(recovered.order_id, placed.value.order_id);
  assert.equal((await a.call('view_cart')).total_inr, cart.total_inr);
  assert.equal(await a.count(), 1);
});

test('same-confirmation concurrent placement returns one receipt and cross-owner operations are denied', async () => {
  const a = await shopper();
  const b = await shopper();
  await a.add();
  const { confirmation_id } = await a.preview();
  const [first, retry] = await Promise.all([a.place(confirmation_id), a.place(confirmation_id)]);
  assert.equal(first.order_id, retry.order_id);
  assert.equal(await a.count(), 1);
  const args = { order_id: first.order_id };
  for (const name of ['track_order', 'cancel_order'] as const) {
    await assert.rejects(b.call(name, args), { code: 'ORDER_NOT_FOUND' });
  }
  a.advance(59_999);
  const cancelled = await a.call('cancel_order', args);
  assert.equal(cancelled.status, 'CANCELLED');
  a.advance(3600_000);
  assert.deepEqual(await a.call('cancel_order', args), cancelled);
  assert.deepEqual(await a.call('track_order', args), cancelled);
});

test('order progresses from durable time and cancellation closes exactly at preparation', async () => {
  const a = await shopper();
  await a.add();
  const order = await a.place((await a.preview()).confirmation_id);
  assert.equal(order.status, 'PLACED');
  const args = { order_id: order.order_id };
  const track = () => a.call('track_order', args);
  a.advance(15_000);
  assert.equal((await track()).status, 'ACCEPTED');
  a.advance(45_000);
  assert.equal((await track()).status, 'PREPARING');
  await assert.rejects(a.call('cancel_order', args), { code: 'TOO_LATE_TO_CANCEL' });
  a.advance(order.eta_minutes! * 45_000 - 60_000);
  assert.equal((await track()).status, 'OUT_FOR_DELIVERY');
  a.advance(order.eta_minutes! * 15_000);
  assert.equal((await track()).status, 'DELIVERED');
});

test('high total challenge is scoped to exact preview and amount and never bypasses budget', async () => {
  assert.equal(highValue(200_000), false);
  assert.equal(highValue(200_001), true);
  const low = await shopper();
  await assert.rejects(low.add(6), { code: 'BUDGET_EXCEEDED' });
  const a = await shopper(3000);
  await a.add(6);
  const first = await a.preview();
  const second = await a.preview();
  assert.equal(first.total_inr, 2058);
  assert.ok(first.requires_extra_confirmation);
  async function challenge(id: string) {
    try {
      await a.place(id);
    } catch (error) {
      assert.ok(error instanceof Problem && error.code === 'EXTRA_CONFIRMATION_REQUIRED');
      const details = error.details;
      assert.ok(typeof details.challenge_id === 'string');
      return details.challenge_id;
    }
    assert.fail('Unexpected purchase');
  }
  const challenge_id = await challenge(first.confirmation_id);
  assert.ok(challenge_id);
  assert.equal(await challenge(first.confirmation_id), challenge_id);
  assert.notEqual(await challenge(second.confirmation_id), challenge_id);
  const ack = { challenge_id, acknowledged_total_inr: 2058 };
  await assert.rejects(a.place(second.confirmation_id, ack), { code: 'INVALID_ACKNOWLEDGEMENT' });
  await assert.rejects(a.place(first.confirmation_id, { ...ack, acknowledged_total_inr: 2057 }),
    { code: 'INVALID_ACKNOWLEDGEMENT' });
  assert.equal(await a.count(), 0);
  const order = await a.place(first.confirmation_id, ack);
  assert.equal((await a.place(first.confirmation_id, ack)).order_id, order.order_id);
  assert.equal(await a.count(), 1);
});

test('waiting for a catalog lock cannot extend a quote lifetime', async () => {
  const a = await shopper();
  await a.add();
  const { confirmation_id } = await a.preview();
  const locker = await db.connect();
  try {
    await locker.query('BEGIN');
    const { rows: [row] } = await locker.query("SELECT pg_backend_pid() AS pid FROM dishes WHERE id='D0001' FOR UPDATE");
    // Listen from the start: the refusal can be there before the rollback has answered.
    const refused = assert.rejects(a.place(confirmation_id), { code: 'EXPIRED_CONFIRMATION' });
    // Observe a real waiter before advancing the private test clock.
    let blocked = false;
    for (let i = 0; i < 100 && !blocked; i++) {
      const waiting = await db.query(`SELECT 1 FROM pg_stat_activity
        WHERE datname=current_database() AND $1=ANY(pg_blocking_pids(pid))`, [row.pid]);
      blocked = !!waiting.rowCount;
      if (!blocked) await new Promise(resolve => setTimeout(resolve, 10));
    }
    a.advance(300_001);
    await locker.query('ROLLBACK');
    await refused;
    assert.ok(blocked);
    assert.equal(await a.count(), 0);
  } finally {
    await locker.query('ROLLBACK');
    locker.release();
  }
});

test('exactly INR 2000 bypasses step-up only when within the profile cap', async () => {
  const a = await shopper(2000);
  const cart = await a.call('add_to_cart', { dish_id: 'D1354', quantity: 20 });
  assert.equal(cart.total_inr, 2000);
  assert.equal(cart.requires_extra_confirmation, false);
  const quote = await a.preview();
  assert.equal((await a.place(quote.confirmation_id)).status, 'PLACED');
});

test('one trip uses max prep and order retains its private destination across profile edits', async () => {
  const a = await shopper(2000);
  const address = 'Private test marker ' + randomUUID();
  const location = { lat: 13.04221, lng: 77.61355 };
  await updateProfile(db, a.owner, { address, location });
  await a.add(2);
  const basket = await a.call('add_to_cart', { dish_id: 'D0009', quantity: 1 });
  assert.equal(basket.lines.length, 2);
  assert.equal(basket.total_inr, 914);
  assert.equal(basket.distance_km, 0);
  assert.equal(basket.eta_minutes, Math.max(...basket.lines.map(line => line.prep_minutes)));
  await assert.rejects(a.call('preview_order', { exclude_allergens: ['tree_nuts'] }),
    { code: 'ALLERGEN_CONFLICT' });
  const quote = await a.preview();
  const order = await a.place(quote.confirmation_id);
  await updateProfile(db, a.owner, { city: 'Pune', address: 'Different address' });
  const tracked = await a.call('track_order', { order_id: order.order_id });
  assert.deepEqual(tracked, order);
  assert.ok(!JSON.stringify([basket, quote, order, tracked]).includes(address));
  const { rows: [stored] } = await db.query(`
    SELECT q.profile_snapshot FROM quotes q JOIN orders o USING(confirmation_id)
    WHERE o.order_id=$1`, [order.order_id]);
  assert.equal(stored.profile_snapshot.address, address);
  assert.deepEqual(stored.profile_snapshot.location, location);
});

test('price and label drift are rechecked at placement, without touching the official catalog', async () => {
  const a = await shopper();
  const cart = await a.add();
  const { confirmation_id } = await a.preview();
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const profile = await lockProfile(client, a.owner);
    const tryPlace = () => place(client, async () => new Date(start), profile, { confirmation_id });
    await client.query("CREATE TEMP TABLE dishes AS SELECT * FROM public.dishes WHERE id='D0001'");
    await client.query('UPDATE pg_temp.dishes SET price_paise=price_paise+1');
    await assert.rejects(tryPlace(), { code: 'TERMS_CHANGED' });
    await client.query("UPDATE pg_temp.dishes SET allergens=ARRAY['peanut']");
    await assert.rejects(tryPlace(), { code: 'ALLERGEN_CONFLICT' });
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
  assert.equal(await a.count(), 0);
  assert.deepEqual(await a.call('view_cart'), cart);
});
