import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { id, inr, labels } from './contract.ts';
import { localPool, transaction } from './db.ts';
import { toPaise } from './units.ts';

const hours = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable();
const catalog = z.strictObject({
  source: z.literal('synthetic'),
  restaurants: z.array(z.strictObject({
    id, name: id, city: id, rating: z.number().min(0).max(5),
    distance_km: z.number().nonnegative().multipleOf(0.001),
    always_open: z.boolean(), opens_at: hours, closes_at: hours,
    dishes: z.array(labels.extend({
      id, name: id, cuisine: id, price_inr: inr,
      prep_minutes: z.int().nonnegative(), available: z.boolean(),
    })).min(1),
  })).min(1),
});

const bytes = await readFile('fixtures/synthetic/catalog.json');
const sha256 = createHash('sha256').update(bytes).digest('hex');
const { restaurants } = catalog.parse(JSON.parse(bytes.toString()));
const kitchens = restaurants.map(({ dishes, distance_km, ...row }) => ({
  ...row, distance_m: Math.round(distance_km * 1000),
}));
const dishes = restaurants.flatMap(kitchen => kitchen.dishes.map(({ price_inr, ...row }) => ({
  ...row, restaurant_id: kitchen.id, price_paise: toPaise(price_inr),
})));

const pool = localPool();
try {
  const inserted = await transaction(pool, async db => {
    await db.query('LOCK TABLE restaurants, dishes IN SHARE ROW EXCLUSIVE MODE');
    let count = 0;
    for (const [table, rows] of [['restaurants', kitchens], ['dishes', dishes]] as const) {
      // Table names are fixed here. PostgreSQL checks references and time intervals.
      const result = await db.query(
        'INSERT INTO ' + table + ' SELECT * FROM jsonb_populate_recordset(NULL::' +
        table + ', $1::jsonb) ON CONFLICT (id) DO NOTHING', [JSON.stringify(rows)]);
      count += result.rowCount ?? 0;
      const actual = await db.query('SELECT * FROM ' + table);
      // Never overwrite unexpected catalog contents or silently accept duplicate source IDs.
      assert.equal(actual.rowCount, rows.length);
      const stored = new Map(actual.rows.map(row => [row.id, row]));
      for (const row of rows) {
        const expected = 'opens_at' in row && row.opens_at && row.closes_at
          ? { ...row, opens_at: row.opens_at + ':00', closes_at: row.closes_at + ':00' } : row;
        assert.deepEqual(stored.get(row.id), expected);
        stored.delete(row.id);
      }
    }
    return count;
  });
  console.log({ source: 'synthetic', sha256, restaurants: kitchens.length, dishes: dishes.length, inserted });
} finally {
  await pool.end();
}
