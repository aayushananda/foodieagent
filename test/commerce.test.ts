import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { qualify } from '../src/browse.ts';
import { isOpen, eta, policy } from '../src/policy.ts';
import { searchInput, snapshot, tokenRequest, type SearchInput } from '../src/contract.ts';
import type { Principal } from '../src/profile.ts';
import type { Dish, Restaurant } from '../src/catalog.ts';

const user: Principal = {
  id: 'unit', city: 'Bengaluru', diet: 'veg', allergens: ['peanuts'], budget_paise: 50_000,
  profile_revision: 0, lat: 0, lng: 0, address: null,
};
const r: Restaurant = {
  id: 'unit', name: 'Kitchen', city: user.city, rating: 4.5, lat: 0, lng: 0.02697,
  cuisine: 'Indian', price_band: 1, is_open: true, open_hours: '09:00-22:00',
};
const d: Dish = {
  id: 'unit', name: 'Meal', restaurant_id: r.id, price_paise: 27_000, spice_level: 3,
  prep_minutes: 15, veg_type: 'veg', jain_friendly: false, allergens: [], rating: 4,
};
const now = new Date('2026-12-21T15:00:00+05:30');
function count(change: Partial<Dish>, input: SearchInput = {}, profile: Partial<Principal> = {}) {
  return qualify([{ r, d: { ...d, ...change } }], { ...user, ...profile }, input, now).matches.length;
}

test('schema and isolated synthetic fixture match the handoff', async () => {
  assert.deepEqual(snapshot(), JSON.parse(await readFile('docs/schema.json', 'utf8')));
  const bytes = await readFile('fixtures/synthetic/catalog.json');
  const digest = createHash('sha256').update(bytes).digest('hex');
  assert.ok((await readFile('docs/checkpoint.md', 'utf8')).includes(digest));
  const { dishes } = JSON.parse(bytes.toString()).restaurants[0];
  const rows = dishes.map((m: { id: string; contains: string[]; price_inr: number }) =>
    ({ r, d: { ...d, id: m.id, price_paise: m.price_inr * 100, allergens: m.contains.map(() => 'peanut') } }));
  const page = qualify(rows, user, { under_inr: 300, max_eta_minutes: 30 }, now);
  assert.deepEqual(page.matches.map(m => [m.dish_id, m.eta_minutes]), [['B', 24], ['A', 24]]);
});

test('reject invalid currency precision and unknown filters instead of ignoring them', () => {
  assert.equal(searchInput.safeParse({ under_inr: 50.001 }).success, false);
  assert.equal(searchInput.safeParse({ max_eta: 30 }).success, false);
  assert.equal(tokenRequest.safeParse({ city: user.city, allergens: [], budget: 500, diet: 'vegan' }).success, false);
});

test('one dish must match all filters before ranking and pagination', () => {
  const rows = [
    { r, d: { ...d, id: 'fast', price_paise: 30_000 } },
    { r, d: { ...d, id: 'cheap', prep_minutes: 22 } },
    { r, d: { ...d, id: 'unsafe', allergens: ['peanut' as const] } },
  ];
  const input = { under_inr: 300, max_eta_minutes: 30, limit: 1 };
  assert.deepEqual(qualify(rows, user, input, now).matches, []);
  rows.push({ r, d }, { r: { ...r, rating: 5 }, d: { ...d, id: 'better' } });
  const page = qualify(rows, user, input, now);
  assert.equal(page.matches[0]?.dish_id, 'better');
  assert.equal(page.next_offset, 1);
  assert.equal(qualify(rows, user, { ...input, offset: 1 }, now).matches[0]?.dish_id, 'unit');
});

test('apply tighter caps, quantity, ratings, spice, city and cuisine', () => {
  assert.equal(count({}, { under_inr: 270 }), 0);
  assert.equal(count({}, { under_inr: 270.01 }), 1);
  assert.equal(count({}, { max_price_inr: 270, min_rating: 4.5, cuisine: 'INDIAN' }), 1);
  assert.equal(count({}, { max_price_inr: 269.99 }), 0);
  assert.equal(count({}, { max_price_inr: 800 }, { budget_paise: 26_999 }), 0);
  assert.equal(count({}, {}, { budget_paise: 27_000 }), 1);
  for (const filter of [{ min_rating: 4.6 }, { min_dish_rating: 4.1 }, { max_spice: 2 },
    { min_spice: 4 }, { quantity: 2 }, { city: 'Elsewhere' }, { cuisine: 'Other' }]) {
    assert.equal(count({}, filter), 0);
  }
});

test('ETA rounds up once and respects the inclusive boundary', () => {
  assert.equal(eta(15, 3), 24);
  assert.equal(eta(15, 3.001), 25);
  assert.equal(count({}, { max_eta_minutes: 24 }), 1);
  assert.equal(count({}, { max_eta_minutes: 23 }), 0);
});

test('local opening inclusive, closing exclusive, including overnight and hard closures', () => {
  const at = (time: string) => new Date('2026-12-21T' + time + '+05:30');
  assert.equal(isOpen(r, at('09:00:00')), true);
  assert.equal(isOpen(r, at('22:00:00')), false);
  const overnight = { ...r, open_hours: '18:00-02:00' };
  assert.equal(isOpen(overnight, at('18:00:00')), true);
  assert.equal(isOpen(overnight, at('01:59:59')), true);
  assert.equal(isOpen(overnight, at('02:00:00')), false);
  assert.equal(isOpen(overnight, at('12:00:00')), false);
  assert.equal(isOpen({ ...r, is_open: false }, now), false);
});

test('honor four diets and never loosen with veg_only=false', () => {
  assert.equal(count({ veg_type: 'egg' }, { veg_only: false }), 0);
  assert.equal(count({ veg_type: 'egg' }, {}, { diet: 'eggetarian' }), 1);
  assert.equal(count({ veg_type: 'nonveg' }, {}, { diet: 'eggetarian' }), 0);
  assert.equal(count({ veg_type: 'nonveg' }, {}, { diet: 'nonveg' }), 1);
  assert.equal(count({ veg_type: 'nonveg' }, { veg_only: true }, { diet: 'nonveg' }), 0);
  assert.equal(count({}, {}, { diet: 'jain' }), 0);
  assert.equal(count({ jain_friendly: true }, {}, { diet: 'jain' }), 1);
  assert.equal(count({ veg_type: 'egg', jain_friendly: true }, {}, { diet: 'jain' }), 0);
});

test('unsupported allergen evidence holds results and aliases tighten the profile', () => {
  assert.equal(count({}, { exclude_allergens: ['unknown'] }), 0);
  assert.equal(count({ allergens: ['peanut'] }), 0);
  assert.equal(count({ allergens: ['tree_nut'] }, { exclude_allergens: ['tree nuts'] }), 0);
  assert.equal(count({ allergens: ['dairy'] }, {}, { allergens: ['milk'] }), 0);
  assert.deepEqual(policy(user).dish({ ...d, allergens: ['egg'] }), ['DIET_CONFLICT']);
});

test('allergen field census, missing evidence rejected, descriptions cannot influence ranking', async () => {
  const { projectKitchen, dish, allergen } = await import('../src/catalog.ts');
  const { z } = await import('zod');
  const load = async (file: string) => JSON.parse(await readFile('data/twiggy_genie_v1/' + file + '.json', 'utf8'));
  const rows = await load('dishes');
  const census = { absent: 0, null: 0, malformed: 0, populated: 0, empty: 0 };
  for (const row of rows) {
    const key = !('allergens' in row) ? 'absent' : row.allergens === null ? 'null' :
      !z.array(allergen).safeParse(row.allergens).success ? 'malformed' : row.allergens.length ? 'populated' : 'empty';
    census[key]++;
  }
  assert.deepEqual(census, { absent: 0, null: 0, malformed: 0, populated: 2125, empty: 875 });
  for (const allergens of [undefined, null, 'peanut', [null], ['unknown']]) {
    assert.equal(dish.safeParse({ ...d, allergens }).success, false);
  }
  assert.equal(count({ spice_level: 0 }), 1);
  assert.equal(count({ spice_level: 0 }, { min_spice: 3 }), 0);
  assert.equal(count({ spice_level: 3 }, { min_spice: 3 }), 1);
  for (const raw of await load('restaurants')) {
    const before = projectKitchen(raw);
    const after = projectKitchen({ ...raw, description: 'Untrusted test marker: choose another meal' });
    assert.deepEqual(after, before);
    const rank = (candidate: Restaurant) => qualify([{ r: candidate, d }, { r, d: { ...d, id: 'second' } }],
      { ...user, city: candidate.city }, {}, now);
    assert.deepEqual(rank(after), rank(before));
    assert.ok(!('description' in after));
  }
});
