import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { createApp } from '../src/app.ts';
import { checkReady, localPool } from '../src/db.ts';

const db = localPool('twiggy_test');
const observer = localPool('twiggy_test');
let sql = 0, connections = 0, lost = 0;
db.on('connect', client => {
  connections++;
  client.query = new Proxy(client.query, { apply(target, self, args) {
    sql++;
    return Reflect.apply(target, self, args);
  } });
});
db.on('error', () => lost++);
const { app, close } = createApp(db);
await checkReady(db);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
try {
  const address = server.address();
  assert(address && typeof address !== 'string');
  console.log({ startup: sql });
  const before = sql;
  const read = async () => {
    const res = await fetch('http://127.0.0.1:' + address.port + '/');
    await res.arrayBuffer();
    return res.status;
  };
  console.log({ staticStatus: await read(), staticSQL: sql - before });
  const start = Date.now(), idle = sql;
  await wait(75000);
  console.log({ idleMs: Date.now() - start, recurring: sql - idle, connections, remaining: db.totalCount });
  assert.equal(sql, idle);
  // Disconnect only the uniquely tagged idle backend just opened by this probe.
  const tag = randomUUID();
  const { rows: [session] } = await db.query("SELECT pg_backend_pid() AS pid, set_config('application_name',$1,false)", [tag]);
  const gone = once(db, 'error');
  const result = await observer.query(`SELECT pg_terminate_backend(pid) AS ended FROM pg_stat_activity
    WHERE pid=$1 AND application_name=$2 AND state='idle' AND datname=current_database() AND usename=current_user`, [session.pid, tag]);
  assert.equal(result.rows[0]?.ended, true);
  await gone;
  await checkReady(db);
  console.log({ lost, recovered: true, connections });
} finally {
  server.close();
  await close();
  await Promise.all([db.end(), observer.end()]);
}
