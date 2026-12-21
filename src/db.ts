import { userInfo } from 'node:os';
import { resolve } from 'node:path';
import { Pool, type PoolClient } from 'pg';

// Project-private socket only. Never inherit another database URL.
export function localPool(database: 'twiggy' | 'twiggy_test' = 'twiggy') {
  return new Pool({
    host: resolve('.local/postgres/socket'),
    port: 5432,
    database,
    user: userInfo().username,
    ssl: false,
    password: () => { throw new Error("Twiggy requires local peer authentication"); },
    connectionTimeoutMillis: 3000,
    options: '-c search_path=public',
  });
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
