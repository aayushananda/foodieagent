import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { editBasket, evaluate, readBasket } from '../src/cart.ts';
import { localPool } from '../src/db.ts';
import { issueToken, authenticate } from '../src/identity.ts';

const db = localPool('twiggy_test');
after(() => db.end());

test('isolated synthetic A then C fails only on peanut and preserves original lines and revision', async () => {
  const { token } = await issueToken(db, { city: 'Bengaluru', diet: 'veg', allergens: ['peanuts'], budget: 500 });
  const session = await authenticate(db, 'Bearer ' + token);
  assert.ok(session);
  const user = session.principal;
  const client = await db.connect();
  const clock = async () => new Date('2026-12-21T14:00:00Z');
  try {
    await client.query('BEGIN');
    // Session-private, transaction-scoped tables cannot mix these IDs into the organizer seed.
    await client.query(`
      CREATE TEMP TABLE restaurants (LIKE public.restaurants);
      CREATE TEMP TABLE dishes (LIKE public.dishes);
      CREATE TEMP TABLE cart_lines (LIKE public.cart_lines);
      CREATE TEMP TABLE cart_edits (LIKE public.cart_edits INCLUDING DEFAULTS);
      INSERT INTO restaurants VALUES ('unit','Kitchen','Bengaluru','Indian',12.968013,77.6147,4.5,'00:00-23:59',true,1)`);
    const fixture = JSON.parse(await readFile('fixtures/synthetic/catalog.json', 'utf8'));
    for (const meal of fixture.restaurants[0].dishes) {
      await client.query("INSERT INTO dishes VALUES ($1,'unit',$2,'veg',false,1,$3,$4,15,4)",
        [meal.id, meal.name, meal.contains.length ? ['peanut'] : [], meal.price_inr * 100]);
    }
    const original = await editBasket(client, clock, user, { dish_id: 'A', quantity: 1 });
    assert.equal(original.total_inr, 270);
    await assert.rejects(editBasket(client, clock, user, { dish_id: 'C', quantity: 1 }), {
      code: 'ALLERGEN_CONFLICT', details: {
        issues: ['ALLERGEN_CONFLICT'], total_inr: 470, cap_inr: 500, requires_extra_confirmation: false,
      },
    });
    assert.deepEqual((await evaluate(client, clock, user, await readBasket(client, user.id))).cart, original);
    const line_id = original.lines[0]!.line_id;
    await assert.rejects(editBasket(client, clock, user, { operation: 'set', line_id, quantity: 2 }),
      { code: 'BUDGET_EXCEEDED' });
    const swapped = await editBasket(client, clock, user, { operation: 'replace', line_id, dish_id: 'B', quantity: 2 });
    assert.equal(swapped.revision, 2);
    assert.equal(swapped.total_inr, 480);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
});
