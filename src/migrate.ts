import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { localPool, transaction } from './db.ts';

for (const database of ['twiggy', 'twiggy_test'] as const) {
  const pool = localPool(database);
  try {
    const files = (await readdir('migrations')).filter(name => /^\d+_\w+\.sql$/.test(name)).sort();
    await transaction(pool, async db => {
      await db.query("SELECT pg_advisory_xact_lock(hashtext('twiggy.migrate'))");
      await db.query('CREATE TABLE IF NOT EXISTS migrations (file text PRIMARY KEY, sha256 text NOT NULL)');
      for (const file of files) {
        const sql = await readFile('migrations/' + file, 'utf8');
        const digest = createHash('sha256').update(sql).digest('hex');
        const { rows } = await db.query('SELECT sha256 FROM migrations WHERE file = $1', [file]);
        if (rows.length) {
          if (rows[0].sha256 !== digest) throw new Error('Changed migration: ' + file);
          console.log('Already applied', file);
          continue;
        }
        await db.query(sql);
        await db.query('INSERT INTO migrations (file, sha256) VALUES ($1, $2)', [file, digest]);
        console.log('Applied', file);
      }
    });
  } finally {
    await pool.end();
  }
}
