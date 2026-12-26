// Starts this same commit on this computer, with this folder's own database. Two uses:
//   node qa/official/local.mjs offline      a stand-in for the model, to try the runner for free
//   node qa/official/local.mjs groq <dir>   the real model, to measure tokens. The app reads its own settings in <dir>. Nothing here
//                                           opens or prints them, and only the model's settings are used, never a database.
//   node qa/official/local.mjs auto         the real model if there is a key here, and the stand-in if not. ../evaluate.mjs does this
import { once } from 'node:events';
import { createApp } from '../../src/app.ts';
import { localPool } from '../../src/db.ts';
import { databaseClock } from '../../src/policy.ts';
import { loadServerConfig } from '../../src/genie/config.ts';
import { offlinePlanner } from '../../scripts/offline-planner.ts';

const [mode, settings] = process.argv.slice(2);
const port = Number(process.env.QA_PORT ?? 3151);
let provider = offlinePlanner;
if (mode !== 'offline') {
  const here = process.cwd();
  process.chdir(settings ?? '.');
  let real;
  try { real = loadServerConfig('groq').provider; } finally { process.chdir(here); }
  if (!real.off) provider = real;
  else if (mode === 'groq') throw new Error('The model is not set up there.');
}
const db = localPool('twiggy_test');
/** How far the clock of the shop is ahead, so that a test at night can happen at noon. Signing in keeps the real time. */
const ahead = Number(process.env.QA_AHEAD ?? 0);
const { app, close } = createApp(db, ahead ? async client => new Date((await databaseClock(client)).getTime() + ahead) : undefined, provider);
const server = app.listen(port, '127.0.0.1');
await once(server, 'listening');
console.log(`${provider === offlinePlanner ? 'stand-in' : provider.label} on http://127.0.0.1:${port}`);
const stop = async () => { server.close(() => void db.end()); await close(); };
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
