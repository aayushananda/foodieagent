import { test } from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './genie-helpers.ts';
import type { SearchInput } from '../src/contract.ts';

for (const city of ['Bengaluru', 'Pune', 'Delhi']) test(city + ' category, eligible pages and closed hours', async t => {
  const queries: SearchInput[] = [];
  const instant = new Date('2026-12-21T10:00:00+05:30');
  const h = await harness({ copy: true, instant, hooks: { onSearch: q => queries.push(q) } });
  t.after(h.cleanup);
  const { web } = h;
  if (city !== 'Bengaluru') await web.signup({ city });
  const first = await web.say(city === 'Pune' ? 'Find desserts under ₹400' : 'Find a dessert under ₹400');
  const second = await web.say('Show more');
  assert.deepEqual(queries, [{ cuisine: 'Desserts', under_inr: 400, limit: 6 },
    { cuisine: 'Desserts', under_inr: 400, limit: 6, offset: 6 }]);
  assert.equal(first.choices.length, 6);
  assert.equal(second.choices.length, 6);
  const shown = first.choices.concat(second.choices);
  for (const item of shown) {
    assert.equal(item.cuisine, 'Desserts');
    assert.equal(item.diet, 'veg');
    assert.ok(item.total < 400 && !item.allergens.includes('peanut') && !item.allergens.includes('egg'));
    const evidence = await h.db.query(`SELECT 1 FROM restaurants r JOIN dishes d ON d.restaurant_id=r.id
      WHERE r.name=$1 AND r.city=$2 AND r.is_open AND r.open_hours='10:00-23:00' AND d.name=$3 AND d.price_paise=$4`,
      [item.restaurant, city, item.name, Math.round(item.total * 100)]);
    assert.ok(evidence.rowCount);
  }
  assert.notDeepEqual(first.choices, second.choices);
  const pair = await web.say('Find two desserts under ₹500');
  assert.ok(pair.choices.length && pair.choices.every(c => c.quantity === 2 && c.total < 500));
  const specific = await web.say('Find gulab jamun');
  assert.ok(specific.choices.length && specific.choices.every(d => /gulab jamun/i.test(d.name)));
  assert.equal(queries.at(-1)?.offset, undefined);
  const conflict = await web.say('Find peanut chikki');
  assert.equal(conflict.choices.length, 0);
  assert.equal(conflict.message, "Every peanut chikki that's open now has peanut, and you avoid peanut.");
  instant.setHours(instant.getHours() + 13);
  assert.equal((await web.say('Show desserts')).choices.length, 0);
  assert.equal((await web.read()).cart.revision, 0);
  assert.equal((await h.db.query('SELECT count(*)::int AS n FROM cart_edits')).rows[0].n, 0);
});

test('a named kitchen binds the dish, subsequent pages and constraints regardless of words in its name', async t => {
  const h = await harness({ copy: true });
  t.after(h.cleanup);
  const page = await h.web.say('Find rasmalai from Dosa Junction 7');
  assert.ok(page.choices.length);
  assert.ok(page.choices.every(c => c.restaurant === 'Dosa Junction 7' && /rasmalai/i.test(c.name)));
  const more = await h.web.say('Show more');
  assert.ok(more.choices.length && more.choices.every(c => c.restaurant === 'Dosa Junction 7'));
  const last = await h.web.say('Next page');
  assert.match(last.message!, /everything that fits/);
  const falseMatch = await h.web.say('Find dosa from Dosa Junction 7');
  assert.equal(falseMatch.choices.length, 0);
  const other = await h.web.say('Find a dessert at Desi Cafe 55');
  assert.ok(other.choices.length && other.choices.every(c => c.restaurant === 'Desi Cafe 55'));
  assert.ok((await h.web.say('Under ₹400')).choices.every(c => c.restaurant === 'Desi Cafe 55'));
  const mismatch = await h.web.say('Find desserts at Chaat Hub 1');
  assert.equal(mismatch.choices.length, 0);
  assert.match(mismatch.message!, /^Chaat Hub 1 doesn't have anything sweet\. Would you like .+ instead\?$/);
  // A follow-up stays with the kitchen. "From any kitchen" and a new wish both let it go.
  assert.equal((await h.web.say('Under ₹400')).choices.length, 0);
  assert.ok((await h.web.say('From any kitchen')).choices.every(c => c.cuisine === 'Desserts' && c.restaurant !== 'Chaat Hub 1'));
  await h.web.say('Find desserts at Chaat Hub 1');
  assert.ok((await h.web.say('Show desserts')).choices.length);
  await h.web.say('New search');
  assert.ok((await h.web.say('Show dessert')).choices.length);
  assert.deepEqual(await h.effects(), { orders: 0, quotes: 0, edits: 0 });
});

test('a disabled restaurant, ambiguous or unknown name cannot silently become a city-wide order', async t => {
  const h = await harness({ copy: true });
  t.after(h.cleanup);
  await h.web.signup({ city: 'Delhi' });
  for (const [target, says] of [['Sweet Kitchen 39', /^Sweet Kitchen 39 is closed right now\./], ['Unknown Cafe 999', /^There's no kitchen called Unknown Cafe 999 in Delhi\. What would you like to eat\?$/],
    ['Sweet Kitchen 39 and Unknown Cafe 999', /^There's no kitchen called Unknown Cafe 999 in Delhi\./]] as const) {
    const page = await h.web.say('Find a meal from ' + target);
    assert.equal(page.choices.length, 0);
    assert.match(page.message!, says);
    assert.equal((await h.web.say('Add the first dish')).cart.revision, 0);
    await h.web.say('New search');
  }
  // One of these two is closed for good. A dish comes from one kitchen, so two names mean either of them.
  const both = await h.web.say('Find a meal from Sweet Kitchen 39 and Dosa Co 87');
  assert.ok(both.choices.length && both.choices.every(c => c.restaurant === 'Dosa Co 87'));
});

test('questions preserve the page and an edit refreshes choices against the new basket', async t => {
  const searches: SearchInput[] = [];
  const h = await harness({ copy: true, hooks: { onSearch: q => searches.push(q) } });
  t.after(h.cleanup);
  await h.web.say('Find desserts');
  await h.web.say('Does the first one contain dairy?');
  const page = await h.web.say('Show more options');
  assert.equal(searches.at(-1)?.offset, 6);
  assert.ok(page.choices.length);
  await h.web.say('The first one');
  const refresh = await h.web.say('Show more options');
  assert.equal(searches.at(-1)?.offset, undefined);
  assert.equal(refresh.pending, undefined);
  assert.ok(refresh.choices.length && refresh.choices.every(c => c.cuisine === 'Desserts'));
  assert.deepEqual(await h.effects(), { edits: 1, quotes: 1, orders: 0 });
});

test('page complete combinations after ranking all qualifying menus', async t => {
  const h = await harness({ copy: true, budget: 1200 });
  t.after(h.cleanup);
  const first = await h.web.say('Find a dosa and an idli');
  const second = await h.web.say('Next page');
  assert.equal(first.choices.length, 6);
  assert.equal(second.choices.length, 6);
  assert.notDeepEqual(first.choices, second.choices);
  assert.ok(second.choices.every(d => /dosa.*idli/i.test(d.name)));
  assert.deepEqual(await h.effects(), { edits: 0, quotes: 0, orders: 0 });
});
