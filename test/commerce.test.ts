import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { isOpen, qualify, type Candidate } from '../src/commerce.ts';
import { searchInput, snapshot, tokenRequest, type SearchInput } from '../src/contract.ts';
import type { Principal } from '../src/identity.ts';

const user: Principal = {
  id: 'developer', address: null, lat: 12.99, lng: 77.6, profile_revision: 0, city: 'Bengaluru', diet: 'veg', allergens: ['peanuts'], budget_paise: 50_000,
};
const meal: Candidate = {
  restaurant_id: 'unit', restaurant_name: 'Kitchen', city: user.city, rating: 4.5,
  always_open: true, opens_at: null, closes_at: null, local_time: '12:30:00',
  dish_id: 'dish', dish_name: 'Meal', cuisine: 'Indian', price_paise: 27_000,
  distance_m: 3000, prep_minutes: 15, available: true, diet: 'veg', jain: null,
  contains: [], free_from: ['peanuts'],
};
function count(row: Partial<Candidate>, input: SearchInput = {}, profile: Partial<Principal> = {}) {
  return qualify([{ ...meal, ...row }], { ...user, ...profile }, input).matches.length;
}

test('schema and synthetic fixture match the handoff', async () => {
  assert.deepEqual(snapshot(), JSON.parse(await readFile('docs/schema.json', 'utf8')));
  const digest = createHash('sha256').update(await readFile('fixtures/synthetic/catalog.json')).digest('hex');
  assert.ok((await readFile('docs/checkpoint.md', 'utf8')).includes(digest));
});

test('reject invalid currency precision and unknown filters instead of ignoring them', () => {
  assert.equal(searchInput.safeParse({ under_inr: 50.001 }).success, false);
  assert.equal(searchInput.safeParse({ max_eta: 30 }).success, false);
  assert.equal(tokenRequest.safeParse({ city: user.city, allergens: [], budget: 500, diet: 'vegan' }).success, false);
});

test('price and ETA filters cannot be satisfied by different dishes in the same kitchen', () => {
  const rows = [
    { ...meal, dish_id: 'fast', price_paise: 30_000 },
    { ...meal, dish_id: 'cheap', prep_minutes: 22 },
    { ...meal, dish_id: 'unsafe', contains: ['peanuts'], free_from: [] },
  ];
  const input = { under_inr: 300, max_eta_minutes: 30 };
  assert.deepEqual(qualify(rows, user, input).matches, []);
  const result = qualify([...rows, meal, { ...meal, dish_id: 'better', rating: 5 }], user, input);
  assert.deepEqual(result.matches.map(item => item.dish_id), ['better', 'dish']);
});

test('apply stricter cap with exact paise, inclusive ratings, city and cuisine', () => {
  assert.equal(count({}, { under_inr: 270 }), 0);
  assert.equal(count({}, { under_inr: 270.01 }), 1);
  assert.equal(count({}, { max_price_inr: 270, min_rating: 4.5, cuisine: 'INDIAN' }), 1);
  assert.equal(count({}, { max_price_inr: 269.99 }), 0);
  assert.equal(count({}, { max_price_inr: 800 }, { budget_paise: 26_999 }), 0);
  assert.equal(count({}, {}, { budget_paise: 27_000 }), 1);
  assert.equal(count({}, { min_rating: 4.6 }), 0);
  assert.equal(count({}, { city: 'Elsewhere' }), 0);
  assert.equal(count({}, { cuisine: 'Other' }), 0);
  assert.equal(count({ available: false }), 0);
});

test('ETA rounds up once and respects the inclusive boundary', () => {
  assert.equal(count({}, { max_eta_minutes: 24 }), 1);
  assert.equal(count({ distance_m: 3001 }, { max_eta_minutes: 24 }), 0);
  assert.equal(count({}, { max_eta_minutes: 23 }), 0);
});

test('opening inclusive, closing exclusive for daytime and overnight kitchens', () => {
  const day = { always_open: false, opens_at: '09:00:00', closes_at: '18:00:00' };
  assert.equal(isOpen(day, day.opens_at), true);
  assert.equal(count({ ...day, local_time: day.closes_at }), 0);
  const overnight = { ...day, opens_at: '21:00:00', closes_at: '02:00:00' };
  assert.equal(isOpen(overnight, '21:00:00'), true);
  assert.equal(isOpen(overnight, '01:59:59.999'), true);
  assert.equal(isOpen(overnight, '02:00:00'), false);
  assert.equal(isOpen(overnight, '12:00:00'), false);
});

test('honor four diets and never loosen with veg_only=false', () => {
  assert.equal(count({ diet: 'egg' }, { veg_only: false }), 0);
  assert.equal(count({ diet: 'egg' }, {}, { diet: 'eggetarian' }), 1);
  assert.equal(count({ diet: 'nonveg' }, {}, { diet: 'eggetarian' }), 0);
  assert.equal(count({ diet: 'nonveg' }, {}, { diet: 'nonveg' }), 1);
  assert.equal(count({ diet: 'nonveg' }, { veg_only: true }, { diet: 'nonveg' }), 0);
  assert.equal(count({}, {}, { diet: 'jain' }), 0);
  assert.equal(count({ jain: true }, {}, { diet: 'jain' }), 1);
  assert.equal(count({ diet: 'egg', jain: true }, {}, { diet: 'jain' }), 0);
});

test('missing or conflicting evidence is distinct from a known exclusion', () => {
  for (const change of [{ diet: null }, { free_from: [] }, { contains: ['Peanuts'] }]) {
    const result = qualify([{ ...meal, ...change }], user, {});
    assert.equal(result.coverage, 'limited_evidence');
    assert.deepEqual(result.matches, []);
  }
  const result = qualify([{ ...meal, contains: ['peanuts'], free_from: [] }], user, {});
  assert.equal(result.coverage, 'complete');
  assert.deepEqual(result.matches, []);
  assert.equal(count({}, {}, { allergens: ['peanuts', 'milk'] }), 0);
});
