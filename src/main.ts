import { createApp } from './app.ts';
import { localPool } from './db.ts';

const db = localPool();
const { app, close } = createApp(db);
const server = app.listen(3100, '127.0.0.1', () => {
  console.log('Twiggy synthetic catalog at http://127.0.0.1:3100/mcp');
});

async function shutdown() {
  server.close(() => void db.end());
  await close();
}
process.once('SIGINT', shutdown);
process.once('SIGTERM', shutdown);
