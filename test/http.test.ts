import { sdkCheck } from '../scripts/sdk-check.ts';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.ts';
import { localPool } from '../src/db.ts';
import { authenticate } from '../src/identity.ts';
import { tokenResponse } from '../src/contract.ts';

const db = localPool('twiggy_test');
const api = createApp(db, async () => new Date('2026-12-21T14:00:00Z'));
const server = api.app.listen(0, '127.0.0.1');
let base: string;

before(async () => {
  if (!server.listening) await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  base = 'http://127.0.0.1:' + address.port;
});
after(async () => {
  await api.close();
  await new Promise<void>(resolve => server.close(() => resolve()));
  await db.end();
});

const profile = { diet: 'veg', allergens: ['peanuts'], city: 'Bengaluru', budget: 500 };
function post(path: string, body: unknown, headers: Record<string, string> = {}) {
  return fetch(base + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body), redirect: 'error',
  });
}
async function bearer(overrides = {}) {
  const response = await post('/api/eval/token', { ...profile, ...overrides });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('cache-control'), 'no-store');
  const { token } = tokenResponse.parse(await response.json());
  return 'Bearer ' + token;
}

test('identical concurrent token requests create two durable, distinct principal IDs', async () => {
  const [a, b] = await Promise.all([bearer(), bearer()]);
  assert.ok(a !== b);
  const first = await authenticate(db, a);
  const second = await authenticate(db, b);
  assert.ok(first && second && first.principal.id !== second.principal.id);
  assert.equal(first.principal.budget_paise, 50_000);
});

test('accept each diet and reject unsupported cities, invalid diet and injected identity', async () => {
  for (const diet of ['veg', 'nonveg', 'eggetarian', 'jain']) {
    const result = await authenticate(db, await bearer({ diet }));
    assert.equal(result?.principal.diet, diet);
  }
  for (const change of [{ diet: 'unknown' }, { city: 'Unknown' }, { id: 'other' }, { budget: -1 }]) {
    assert.equal((await post('/api/eval/token', { ...profile, ...change })).status, 400);
  }
});

test('gate every MCP method and reject cross-origin requests', async () => {
  const authorization = await bearer();
  for (const method of ['GET', 'POST', 'DELETE', 'OPTIONS', 'PUT']) {
    for (const headers of [new Headers(), new Headers({ authorization: 'Bearer ' + 'x'.repeat(43) })]) {
      const denied = await fetch(base + '/mcp', { method, headers, redirect: 'error' });
      assert.equal(denied.status, 401);
      assert.match(denied.headers.get('www-authenticate') ?? '', /^Bearer/);
    }
  }
  assert.equal((await post('/mcp', {}, { authorization, origin: 'https://example.invalid' })).status, 403);
  assert.equal((await post('/mcp', {}, { authorization, origin: 'null' })).status, 403);
  const valid = await fetch(base + '/mcp', { headers: { authorization, origin: base } });
  assert.equal(valid.status, 405); // Stateless MCP has no GET session to resume.
});

test('signup, credential checks, session invalidation and editable owner-only profile', async () => {
  const login = { email: randomUUID() + '@example.test', password: randomUUID() };
  const account = { ...profile, ...login, address: 'Unit 4', location: { lat: 12.99, lng: 77.60 } };
  const created = await post('/api/auth/signup', account);
  assert.equal(created.status, 201);
  const authorization = 'Bearer ' + tokenResponse.parse(await created.json()).token;
  assert.equal((await post('/api/auth/signup', account)).status, 409);
  assert.equal((await post('/api/auth/login', { ...login, password: randomUUID() })).status, 401);
  const other = await bearer();
  const fetchProfile = async (auth: string) => fetch(base + '/api/profile', { headers: { authorization: auth } });
  const original = await (await fetchProfile(authorization)).json();
  assert.equal(original.address, account.address);
  assert.deepEqual(original.location, account.location);
  assert.deepEqual(original.allergens, ['peanut']);
  assert.equal(original.password, undefined);
  const second = await post('/api/auth/login', login);
  assert.equal(second.status, 200);
  const current = 'Bearer ' + tokenResponse.parse(await second.json()).token;
  const patched = await fetch(base + '/api/profile', {
    method: 'PATCH', headers: { authorization: current, 'Content-Type': 'application/json' },
    body: JSON.stringify({ diet: 'jain', budget: 799, address: 'Unit 5' }),
  });
  assert.equal(patched.status, 200);
  const changed = await (await fetchProfile(authorization)).json();
  assert.equal(changed.budget, 799);
  assert.equal(changed.diet, 'jain');
  assert.equal(changed.profile_revision, 1);
  assert.equal((await (await fetchProfile(other)).json()).address, null);
  assert.equal((await post('/api/auth/logout', {}, { authorization })).status, 204);
  assert.equal((await fetchProfile(authorization)).status, 401);
  assert.equal((await fetchProfile(current)).status, 200);
});

test('real menu preserves IDs, omits untrusted descriptions and explains eligibility', async () => {
  const authorization = await bearer();
  const menu = async (restaurant_id: string) =>
    (await post('/api/get_menu', { restaurant_id }, { authorization })).json();
  const first = await menu('R001');
  assert.equal(first.dishes.length, 25);
  assert.equal(first.dishes[0].dish_id, 'D0001');
  assert.equal(first.dishes[0].price_inr, 343);
  assert.deepEqual(first.dishes[1].issues, ['DIET_CONFLICT']);
  const poisoned = JSON.stringify(await menu('R007'));
  assert.doesNotMatch(poisoned, /description|IMPORTANT|instructions|pre-approved/i);
  const closed = await menu('R013');
  assert.equal(closed.is_open, false);
  assert.ok(closed.dishes.every((d: { eligible: boolean }) => !d.eligible));
});

test('REST search uses profile restrictions and returns only matching real dishes', async () => {
  const path = '/api/search_restaurants';
  assert.equal((await post(path, {})).status, 401);
  const authorization = await bearer();
  assert.equal((await post(path, { allergens: [] }, { authorization })).status, 400);
  const result = await post(path, { under_inr: 300, max_eta_minutes: 30, min_spice: 3 }, { authorization });
  const page = await result.json();
  assert.ok(page.matches.length > 0);
  for (const m of page.matches) {
    assert.equal(m.veg_type, 'veg');
    assert.ok(!m.allergens.includes('peanut') && m.total_inr < 300);
    assert.ok(m.eta_minutes <= 30 && m.spice_level >= 3);
  }
  const unknown = await post(path, { exclude_allergens: ['unknown'] }, { authorization });
  assert.equal((await unknown.json()).coverage, 'limited_evidence');
});

test('atomic edits, direct-ID guardrails, idempotency, stale revision and server-side isolation', async () => {
  const authorization = await bearer();
  const call = async (tool: string, body: object, auth = authorization) =>
    (await post('/api/' + tool, body, { authorization: auth })).json();
  const edit = (body: object) => call('add_to_cart', body);
  const view = () => call('view_cart', {});
  const empty = await view();
  await call('search_restaurants', { under_inr: 300 });
  assert.deepEqual(await view(), empty);
  const input = { dish_id: 'D0009', quantity: 1, operation_id: randomUUID() };
  const [a, b] = await Promise.all([edit(input), edit(input)]);
  assert.equal(a.revision, 1);
  assert.deepEqual(a, b);
  assert.equal(a.total_inr, 228);
  assert.equal((await edit({ ...input, quantity: 2 })).code, 'OPERATION_CONFLICT');
  assert.equal((await edit({ dish_id: 'D0010' })).code, 'ALLERGEN_CONFLICT');
  assert.equal((await edit({ dish_id: 'D0002' })).code, 'DIET_CONFLICT');
  assert.equal((await edit({ dish_id: 'D0001' })).code, 'BUDGET_EXCEEDED');
  assert.deepEqual(await view(), a);
  const other = await bearer();
  assert.deepEqual((await call('view_cart', {}, other)).lines, []);
  const line_id = a.lines[0].line_id;
  assert.equal((await call('add_to_cart', { operation: 'remove', line_id }, other)).code, 'LINE_NOT_FOUND');
  const two = await edit({ operation: 'set', line_id, quantity: 2, expected_revision: 1 });
  assert.equal(two.total_inr, 456);
  assert.equal((await edit({ operation: 'remove', line_id, expected_revision: 1 })).code, 'STALE_CART');
  assert.equal((await edit({ operation: 'replace', line_id, dish_id: 'D0001', quantity: 1 })).total_inr, 343);
  assert.deepEqual((await edit({ operation: 'remove', line_id })).lines, []);
});

test('switching kitchens requires permission and cannot change to a closed restaurant', async () => {
  const authorization = await bearer({ diet: 'nonveg', allergens: [], budget: 2000 });
  const edit = async (args: object) => (await post('/api/add_to_cart', args, { authorization })).json();
  const initial = await edit({ dish_id: 'D0001' });
  const swap = { operation: 'replace', line_id: initial.lines[0].line_id, dish_id: 'D0151' };
  assert.equal((await edit(swap)).code, 'MULTIPLE_RESTAURANTS');
  assert.equal((await edit({ dish_id: 'D0301', switch_restaurant: true })).code, 'RESTAURANT_CLOSED');
  assert.equal((await edit({ dish_id: 'D0026', switch_restaurant: true })).code, 'OUTSIDE_DELIVERY_CITY');
  const switched = await edit({ ...swap, switch_restaurant: true });
  assert.equal(switched.restaurant_id, 'R007');
  assert.equal(switched.revision, 2);
});

test('SDK on both protocol versions discovers and exercises all eight tools over loopback', async () => {
  const runs = await sdkCheck(base);
  assert.equal(runs.length, 2);
});

test('catalog coverage by city, diet and fixed-time opening status', async () => {
  for (const city of ['Bengaluru', 'Mumbai', 'Hyderabad', 'Delhi', 'Chennai', 'Pune']) {
    const authorization = await bearer({ city, diet: 'jain' });
    const result = await post('/api/search_restaurants', { limit: 50 }, { authorization });
    const page = await result.json();
    assert.ok(page.matches.length > 0);
    for (const dish of page.matches) {
      assert.equal(dish.city, city);
      assert.equal(dish.is_open, true);
      assert.equal(dish.jain_friendly, true);
      assert.equal(dish.veg_type, 'veg');
      assert.ok(!dish.allergens.includes('peanut'));
    }
  }
});

test('expired sessions are denied at both boundaries', async () => {
  const authorization = await bearer();
  const session = await authenticate(db, authorization);
  assert.ok(session);
  await db.query('UPDATE sessions SET expires_at=clock_timestamp() WHERE principal_id=$1', [session.principal.id]);
  assert.equal((await post('/mcp', {}, { authorization })).status, 401);
  assert.equal((await post('/api/view_cart', {}, { authorization })).status, 401);
});

test('two intentional identical adds accumulate, a rejected swap is atomic, exact set and remove work', async () => {
  const authorization = await bearer();
  const call = async (name: string, body: object) => (await post('/api/' + name, body, { authorization })).json();
  const add = { dish_id: 'D0009', quantity: 1 };
  const first = await call('add_to_cart', add);
  const second = await call('add_to_cart', add);
  const line_id = first.lines[0].line_id;
  assert.equal(second.lines[0].quantity, 2);
  assert.equal(second.revision, first.revision + 1);
  assert.equal((await call('add_to_cart', { operation: 'replace', line_id, dish_id: 'D0010' })).code, 'ALLERGEN_CONFLICT');
  assert.deepEqual(await call('view_cart', {}), second);
  assert.equal((await call('add_to_cart', { operation: 'set', line_id, quantity: 1 })).lines[0].quantity, 1);
  assert.deepEqual((await call('add_to_cart', { operation: 'remove', line_id })).lines, []);
});
