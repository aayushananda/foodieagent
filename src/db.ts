import { userInfo } from 'node:os';
import { resolve } from 'node:path';
import { Pool, type PoolClient, type PoolConfig } from 'pg';

function createPool(options: PoolConfig) {
  const db = new Pool(options);
  db.on('error', () => console.error('Lost an idle database connection.'));
  return db;
}

// Developer tests always use this private socket, regardless of the shell environment.
export function localPool(database: 'twiggy' | 'twiggy_test' = 'twiggy') {
  return createPool({
    host: resolve('.local/postgres/socket'),
    port: 5432,
    database,
    user: userInfo().username,
    ssl: false,
    password: () => { throw new Error('Twiggy requires local peer authentication'); },
    connectionTimeoutMillis: 3000,
    options: '-c search_path=public',
  });
}

// Extract only connection fields. pg's connectionString parser can replace an
// explicit SSL object when sslmode is present, including on provider URLs.
export function tlsDatabase(raw: string) {
  try {
    const url = new URL(raw);
    const host = url.hostname.replace(/^\[|\]$/g, '');
    const database = decodeURIComponent(url.pathname.slice(1));
    const user = decodeURIComponent(url.username);
    const password = decodeURIComponent(url.password);
    if (!['postgres:', 'postgresql:'].includes(url.protocol) || !/^[a-zA-Z0-9.:-]+$/.test(host) ||
        !user || !database || url.hash || url.port === '0') throw new Error();
    return {
      host, port: Number(url.port || 5432), user, database, password,
      connectionTimeoutMillis: 10_000, ssl: { rejectUnauthorized: true }, enableChannelBinding: true,
    };
  } catch {
    // URL parse errors otherwise include the full input, including credentials.
    throw new Error('Invalid DATABASE_URL. Expected a PostgreSQL URL with a host, user and database.');
  }
}

export function applicationPool(url: string | undefined) {
  return url === undefined ? localPool() : createPool(tlsDatabase(url));
}

// Only the explicit administration commands target both local databases.
export function loadTargets(url: string | undefined) {
  if (url !== undefined) {
    const options = tlsDatabase(url);
    console.log('Database host', options.host);
    return [{ database: options.database, open: () => createPool(options) }];
  }
  console.log('Database host', resolve('.local/postgres/socket'));
  return (['twiggy', 'twiggy_test'] as const).map(database => ({ database, open: () => localPool(database) }));
}

export async function transaction<T>(pool: Pool, work: (client: PoolClient) => Promise<T>) {
  const client = await pool.connect();
  // A checked-out client no longer has the pool's idle error listener.
  const lost = () => console.error('Lost a database connection during a transaction.');
  client.on('error', lost);
  let discard = false;
  try {
    await client.query('BEGIN');
    const value = await work(client);
    await client.query('COMMIT');
    return value;
  } catch (error) {
    try { await client.query('ROLLBACK'); } catch { discard = true; }
    throw error;
  } finally {
    client.off('error', lost);
    client.release(discard);
  }
}

export async function checkReady(db: Pool) {
  const check = await db.query(`SELECT (SELECT count(*) FROM restaurants) = 120 AND
    (SELECT count(*) FROM dishes) = 3000 AND to_regclass('orders') IS NOT NULL AND
    EXISTS (SELECT FROM migrations WHERE file='007_optional_eval_budget.sql') AS ready`);
  if (!check.rows[0]?.ready) throw new Error('Run npm run migrate and npm run seed before starting Twiggy.');
}
