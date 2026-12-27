import { loadServerConfig } from './genie/config.ts';
import { once } from 'node:events';
import { createApp } from './app.ts';
import { stayAwake } from './awake.ts';
import { applicationPool, checkReady } from './db.ts';
import { services, settings } from './voice/services.ts';

const { PORT, DATABASE_URL } = process.env;
if (PORT !== undefined && (!/^\d+$/.test(PORT) || Number(PORT) < 1 || Number(PORT) > 65535)) {
  throw new Error('PORT must be an integer from 1 through 65535.');
}
const port = Number(PORT ?? 3100);
const host = PORT === undefined ? '127.0.0.1' : '0.0.0.0';
const db = applicationPool(DATABASE_URL);
const { status, provider } = loadServerConfig();
console.log('Provider preflight', status, { enabled: provider.label !== 'Model unavailable' });
const env = settings();
console.log('Voice', { sarvam: !!env.SARVAM_API_KEY, whisper: !!env.GROQ_API_KEY });
const { app, close } = createApp(db, undefined, provider, undefined, services(env));
try {
  await checkReady(db);
  const server = app.listen(port, host);
  await once(server, 'listening');
  console.log('Twiggy organizer v1 listening on ' + host + ':' + port + '/mcp');
  const sleep = stayAwake();
  async function shutdown() {
    sleep();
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
