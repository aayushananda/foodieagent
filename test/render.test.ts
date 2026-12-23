import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createApp } from '../src/app.ts';
import { localPool, tlsDatabase } from '../src/db.ts';

test('database URLs cannot weaken TLS and developer pools cannot inherit a database target', async () => {
  const db = localPool('twiggy_test');
  try {
    assert.equal(db.options.host, resolve('.local/postgres/socket'));
    assert.equal(db.options.database, 'twiggy_test');
    assert.equal(db.options.connectionString, undefined);
    assert.equal((await db.query('SELECT current_database() AS name')).rows[0].name, 'twiggy_test');
  } finally { await db.end(); }
  const marker = randomUUID();
  for (const mode of ['require&channel_binding=require', 'disable', 'no-verify', 'require&uselibpqcompat=true']) {
    const options = tlsDatabase('postgresql://role:' + marker + '%40%2F@db.example.test:5440/target?sslmode=' + mode);
    assert.equal(options.host, 'db.example.test');
    assert.equal(options.port, 5440);
    assert.equal(options.user, 'role');
    assert.equal(options.database, 'target');
    assert.ok(options.password === marker + '@/');
    assert.equal(options.ssl.rejectUnauthorized, true);
    assert.equal(options.enableChannelBinding, true);
    assert.equal(options.connectionTimeoutMillis, 10000);
  }
  assert.throws(() => tlsDatabase('postgresql://role:' + marker + '@'),
    e => e instanceof Error && !String(e.stack).includes(marker));
});

test('only health ignores Host, web cookies are secure, MCP accepts a missing Origin', async t => {
  const env = { ...process.env };
  const host = 'twiggy-proxy.example.test';
  const origin = 'https://' + host;
  const db = localPool('twiggy_test');
  t.after(async () => {
    for (const key of ['RENDER_EXTERNAL_URL', 'RENDER_GIT_COMMIT']) {
      if (env[key] === undefined) delete process.env[key];
      else process.env[key] = env[key];
    }
    await db.end();
  });
  process.env.RENDER_EXTERNAL_URL = 'http://' + host;
  assert.throws(() => createApp(db), /HTTPS/);
  process.env.RENDER_EXTERNAL_URL = origin + '/';
  process.env.RENDER_GIT_COMMIT = 'probe';
  const api = createApp(db);
  const server = api.app.listen(0, '127.0.0.1');
  t.after(async () => { server.close(); await api.close(); });
  await once(server, 'listening');
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const port = addr.port;
  function call(path: string, hostname: string, headers: Record<string, string> = {}, body?: object) {
    return new Promise<{status: number; text: string; secure: boolean}>((resolve, reject) => {
      const req = request({ hostname: '127.0.0.1', port, path, method: body ? 'POST' : 'GET',
        headers: { Host: hostname, 'Content-Type': 'application/json', ...headers } }, async res => {
        let text = '';
        for await (const data of res) text += data;
        resolve({ status: res.statusCode!, text, secure: !!res.headers['set-cookie']?.some(c => /; Secure(?:;|$)/.test(c)) });
      });
      req.on('error', reject);
      req.end(body && JSON.stringify(body));
    });
  }
  const wrong = 'untrusted.example.test';
  const health = await call('/healthz', wrong);
  assert.equal(health.status, 200);
  assert.equal(JSON.parse(health.text).commit, 'probe');
  assert.equal(db.totalCount, 0);
  assert.equal((await call('/', wrong, { 'X-Forwarded-Host': host })).status, 403);
  assert.equal((await call('/mcp', host)).status, 401);
  assert.equal((await call('/mcp', host, { Origin: 'http://' + host })).status, 403);
  assert.equal((await call('/mcp', host, { Origin: 'https://' + wrong })).status, 403);
  assert.equal((await call('/mcp', '127.0.0.1:' + port, { Origin: origin })).status, 403);
  assert.equal((await call('/mcp', '127.0.0.1:' + port)).status, 401);
  const headers = { 'X-Twiggy-Web': '1', Origin: origin };
  const login = { email: randomUUID() + '@example.test', password: randomUUID() };
  assert.equal((await call('/api/auth/login', host, { 'X-Twiggy-Web': '1' }, login)).status, 403);
  const created = await call('/api/auth/signup', host, headers, {
    ...login, address: 'Test', city: 'Pune', allergens: [], diet: 'veg', budget: 500,
  });
  assert.equal(created.status, 201);
  assert.ok(created.secure);
  const signed = await call('/api/auth/login', host, headers, login);
  assert.equal(signed.status, 200);
  assert.ok(signed.secure);
});

test('environment wins over file, daily attempts reset at UTC midnight and cooldown survives', async t => {
  const cwd = await mkdtemp('.local/daily-limit-');
  t.after(() => rm(cwd, { recursive: true, force: true }));
  execFileSync(process.execPath, [resolve('test/daily-limit-child.ts')], { cwd, env: {} });
});
