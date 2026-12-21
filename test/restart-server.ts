// Child process with private IPC clock. No production routes or environment switches.
import { createApp } from '../src/app.ts';
import { localPool } from '../src/db.ts';
import { once } from 'node:events';
const pool = localPool('twiggy_test');
let now = Number(process.argv[2]);
const { app, close } = createApp(pool, async () => new Date(now));
const http = app.listen(0, '127.0.0.1');
await once(http, 'listening');
const address = http.address();
if (!address || typeof address === 'string') throw new Error('Listener unavailable');
process.on('message', ms => {
  now = Number(ms);
  process.send!(now);
});
process.once('disconnect', async () => {
  http.close();
  await close();
  await pool.end();
});
process.send!(address.port);
