import { once } from 'node:events';
import { createApp } from '../src/app.ts';
import { localPool } from '../src/db.ts';
import { testProvider } from './test-provider.ts';

const pool = localPool('twiggy_test');
const { app, close } = createApp(pool, undefined, testProvider);
const http = app.listen(3101, '127.0.0.1');
await once(http, 'listening');
console.log('OFFLINE TEST PROVIDER · official catalog · real clock · http://127.0.0.1:3101');
async function stop() { http.close(() => void pool.end()); await close(); }
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
