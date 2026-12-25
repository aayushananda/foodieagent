import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cityDishes } from '../src/browse.ts';
import { centers } from '../src/catalog.ts';
import { localPool, transaction } from '../src/db.ts';
import type { Principal } from '../src/profile.ts';
import { facts } from '../src/table/lay.ts';
import { plate } from '../src/table/shapes.ts';
import { CITIES } from '../web/src/table/data/cities.ts';
import { pictureFor } from '../web/src/table/data/pictures.ts';
import { welcome, WELCOME } from '../web/src/twiggy/welcome.ts';

test('the two dishes that are there before the server answers are real, in every city', async t => {
  const db = localPool('twiggy_test');
  t.after(() => db.end());
  for (const { id, name } of CITIES) {
    const rows = await transaction(db, client => cityDishes(client, name));
    const user = { ...centers[name as keyof typeof centers], city: name } as Principal;
    const listed = WELCOME[id].map(({ id }) => plate(facts(rows.find(({ d }) => d.id === id)!, user, new Date())));
    assert.deepEqual(WELCOME[id], listed, name);
    // Together they fit the example that types itself: the first one is spicy, and the other one isn't.
    assert.deepEqual(welcome(id).map(dish => dish.taste.includes('spicy')), [true, false]);
    // The page loads the paneer picture before anything else, so it is the first dish wherever a city has it.
    const daily = (r: (typeof rows)[number]['r']) => r.is_open && r.open_hours === '10:00-23:00';
    const paneer = rows.some(row => pictureFor(row.d.name, row.r.cuisine) === 'paneer' && row.d.spice_level >= 3 && daily(row.r));
    assert.equal(welcome(id)[0]!.picture, paneer ? 'paneer' : 'biryani', name);
    // They are the first dishes anyone sees, so they can be ordered at any time of the day.
    for (const { kitchenId } of welcome(id)) assert.ok(daily(rows.find(({ r }) => r.id === kitchenId)!.r), `${name}: ${kitchenId}`);
  }
});
