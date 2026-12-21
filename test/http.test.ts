import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.ts';
import { localPool } from '../src/db.ts';
import { authenticate } from '../src/identity.ts';
import { tokenResponse } from '../src/contract.ts';

const db = localPool('twiggy_test');
const api = createApp(db);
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
