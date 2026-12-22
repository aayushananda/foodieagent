import { loadServerConfig } from './genie/config.ts';
import { once } from 'node:events';
import { createApp } from './app.ts';
import { localPool } from './db.ts';

const db = localPool();
const { status, provider } = loadServerConfig();
console.log('Provider preflight', status, { enabled: provider.label !== 'Model unavailable' });
const { app, close } = createApp(db, undefined, provider);
db.on('error', () => console.error('Lost an idle database connection.'));
try {
  const check = await db.query(`SELECT (SELECT count(*) FROM restaurants) = 120 AND
    (SELECT count(*) FROM dishes) = 3000 AND to_regclass('orders') IS NOT NULL AND
    EXISTS (SELECT FROM migrations WHERE file='007_optional_eval_budget.sql') AS ready`);
  if (!check.rows[0]?.ready) throw new Error('Run npm run setup before starting Twiggy.');
  const server = app.listen(3100, '127.0.0.1');
  await once(server, 'listening');
  console.log('Twiggy organizer v1 at http://127.0.0.1:3100/mcp');
  async function shutdown() {
    server.close(() => void db.end());
    await close();
  }
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
} catch (error) {
  await close();
  await db.end();
  throw error;
}
