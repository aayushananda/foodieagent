import { userInfo } from 'node:os';
import { resolve } from 'node:path';
import { Pool, type PoolClient } from 'pg';

// Project-private socket only. Never inherit another database URL.
export function localPool(database: 'twiggy' | 'twiggy_test' = 'twiggy') {
  const db = new Pool({
    host: resolve('.local/postgres/socket'),
    port: 5432,
    database,
    user: userInfo().username,
    ssl: false,
    password: () => { throw new Error('Twiggy requires local peer authentication'); },
    connectionTimeoutMillis: 3000,
    options: '-c search_path=public',
  });
  db.on('error', () => console.error('Lost an idle database connection.'));
  return db;
}

export async function transaction<T>(pool: Pool, work: (client: PoolClient) => Promise<T>) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const value = await work(client);
    await client.query('COMMIT');
    return value;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function checkReady(db: Pool) {
  const check = await db.query(`SELECT (SELECT count(*) FROM restaurants) = 120 AND
    (SELECT count(*) FROM dishes) = 3000 AND to_regclass('orders') IS NOT NULL AND
    EXISTS (SELECT FROM migrations WHERE file='007_optional_eval_budget.sql') AS ready`);
  if (!check.rows[0]?.ready) throw new Error('Run npm run setup before starting Twiggy.');
}
