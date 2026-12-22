import { test } from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './genie-helpers.ts';

test('optional evaluator cap preserves order limits, high-value consent, exclusions and zero', async t => {
  const h = await harness({ synthetic: true });
  t.after(h.cleanup);
  const profile = { diet: 'veg', city: 'Bengaluru', allergens: ['peanuts'] };
  async function post(path: string, data: object, status: number, token?: string) {
    const r = await fetch(h.web.origin + '/api/' + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
      body: JSON.stringify(data),
    });
    assert.equal(r.status, status, path);
    return r.json();
  }
  for (const budget of [null, -1, true, '0', 1.001, {}]) {
    assert.equal((await post('eval/token', { ...profile, budget }, 400)).code, 'INVALID_PROFILE');
  }
  await post('auth/signup', { ...profile, ...h.credentials, address: 'Test address' }, 400);
  const zero = (await post('eval/token', { ...profile, budget: 0 }, 200)).token;
  assert.equal((await post('search_restaurants', {}, 200, zero)).total_matches, 0);
  const { token } = await post('eval/token', profile, 200);
  const tool = (name: string, input: object, status = 200) => post(name, input, status, token);
  const strict = await tool('search_restaurants', { under_inr: 270 });
  assert.deepEqual(strict.matches.map((d: { dish_id: string }) => d.dish_id), ['B']);
  assert.equal((await tool('add_to_cart', { dish_id: 'C' }, 409)).code, 'ALLERGEN_CONFLICT');
  const basket = await tool('add_to_cart', { dish_id: 'A', quantity: 8 });
  assert.equal(basket.total_inr, 2160);
  assert.equal((await tool('preview_order', { under_inr: 2160 }, 409)).code, 'BUDGET_EXCEEDED');
  const preview = await tool('preview_order', { under_inr: 2160.01 });
  const challenge = await tool('place_order', { confirmation_id: preview.confirmation_id }, 409);
  assert.equal(challenge.code, 'EXTRA_CONFIRMATION_REQUIRED');
  assert.equal((await h.db.query('SELECT count(*)::int AS n FROM orders')).rows[0].n, 0);
  assert.equal((await tool('view_cart', {})).revision, basket.revision);
});
