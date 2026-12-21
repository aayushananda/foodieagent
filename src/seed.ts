import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { z } from 'zod';
import { dish, restaurant, centers } from './catalog.ts';
import { localPool, transaction } from './db.ts';
import { toPaise } from './units.ts';

const checksums = {
  restaurants: '4b5456c2fc5d90e8f641a93bf0ed376503597e3eab25f3b7b5b1142235eaed08',
  dishes: 'c83e1dea36bc499cc46e5b01205694a7c3315d16720ab6caea08b3ed15b15c23',
};
async function read(name: keyof typeof checksums): Promise<unknown> {
  const bytes = await readFile('data/twiggy_genie_v1/' + name + '.json');
  assert.equal(createHash('sha256').update(bytes).digest('hex'), checksums[name],
    name + ' differs from organizer v1. Verify the new pack before changing the importer.');
  return JSON.parse(bytes.toString('utf8'));
}

const restaurants = z.array(restaurant.extend({ description: z.string() })).length(120)
  .parse(await read('restaurants')).map(({ description: _untrusted, ...row }) => row);
const dishes = z.array(dish.omit({ price_paise: true }).extend({ price: z.int().positive() })).length(3000)
  .parse(await read('dishes')).map(({ price, ...row }) => ({ ...row, price_paise: toPaise(price) }));
for (const city of Object.keys(centers)) assert.equal(restaurants.filter(r => r.city === city).length, 20);
for (const r of restaurants) assert.equal(dishes.filter(d => d.restaurant_id === r.id).length, 25);

for (const database of ['twiggy', 'twiggy_test'] as const) {
  const pool = localPool(database);
  try {
    const inserted = await transaction(pool, async db => {
      await db.query('LOCK TABLE restaurants, dishes IN SHARE ROW EXCLUSIVE MODE');
      let count = 0;
      for (const [table, rows] of [['restaurants', restaurants], ['dishes', dishes]] as const) {
        const result = await db.query(
          'INSERT INTO ' + table + ' SELECT * FROM jsonb_populate_recordset(NULL::' +
          table + ', $1::jsonb) ON CONFLICT (id) DO NOTHING', [JSON.stringify(rows)]);
        count += result.rowCount ?? 0;
        const actual = await db.query('SELECT * FROM ' + table);
        assert.equal(actual.rowCount, rows.length);
        const stored = new Map(actual.rows.map(row => [row.id, row]));
        for (const row of rows) {
          assert.deepEqual(stored.get(row.id), row);
          stored.delete(row.id);
        }
      }
      return count;
    });
    console.log({ database, restaurants: restaurants.length, dishes: dishes.length, inserted });
  } finally {
    await pool.end();
  }
}
