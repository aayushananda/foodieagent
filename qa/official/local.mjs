// Starts this same commit on this computer, with this folder's own database. Two uses:
//   node qa/official/local.mjs offline      a stand-in for the model, to try the runner for free
//   node qa/official/local.mjs groq <dir>   the real model, to measure tokens. The app reads its own settings in <dir>. Nothing here
//                                           opens or prints them, and only the model's settings are used, never a database.
import { once } from 'node:events';
import { createApp } from '../../src/app.ts';
import { localPool } from '../../src/db.ts';
import { loadServerConfig } from '../../src/genie/config.ts';
import { offlinePlanner } from '../../scripts/offline-planner.ts';

const [mode, settings] = process.argv.slice(2);
const port = Number(process.env.QA_PORT ?? 3151);
let provider = offlinePlanner;
if (mode === 'groq') {
  const here = process.cwd();
  process.chdir(settings);
  try { ({ provider } = loadServerConfig('groq')); } finally { process.chdir(here); }
  if (provider.off) throw new Error('The model is not set up there.');
}
const db = localPool('twiggy_test');
const { app, close } = createApp(db, undefined, provider);
const server = app.listen(port, '127.0.0.1');
await once(server, 'listening');
console.log(`${provider.label} on http://127.0.0.1:${port}`);
const stop = async () => { server.close(() => void db.end()); await close(); };
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
