import { once } from 'node:events';
import { createApp } from '../src/app.ts';
import { localPool } from '../src/db.ts';
import { disabled } from '../src/genie/provider.ts';
import { offlinePlanner } from './offline-planner.ts';

// GENIE_MODE=rules shows Genie without a model, as when its requests for the day are used up.
const alone = process.env.GENIE_MODE === 'rules';
const pool = localPool('twiggy_test');
const { app, close } = createApp(pool, undefined, alone ? disabled : offlinePlanner);
const http = app.listen(3101, '127.0.0.1');
await once(http, 'listening');
console.log((alone ? 'WITHOUT A MODEL' : 'OFFLINE STAND-IN FOR THE MODEL') + ' · official catalog · real clock · http://127.0.0.1:3101');
async function stop() { http.close(() => void pool.end()); await close(); }
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
