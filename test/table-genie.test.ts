import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testProvider } from '../scripts/test-provider.ts';
import { Problem } from '../src/errors.ts';
import { disabled, type Provider } from '../src/genie/provider.ts';
import type { Laid } from '../src/table/lay.ts';
import type { Limits, Tray } from '../src/table/shapes.ts';
import { nothing, open, six, type Me } from './table-helpers.ts';

test('Genie answers about the dishes and limits that are on the table, and says where to go next', async t => {
  let asked = 0;
  const counted: Provider = { ...testProvider, propose(...args) { asked++; return testProvider.propose(...args); } };
  const { app } = await open(t, { provider: counted });
  const { events, answer } = await app.ask('something spicy under 300 without dairy', { fresh: true });
  assert.deepEqual([...new Set(events.map(e => e.name))], ['step', 'answer']);
  assert.deepEqual(events.filter(e => e.name === 'step').map(e => e.data.tool), ['view_cart', null, 'search_restaurants']);
  assert.deepEqual(answer.steps, [{ tool: 'view_cart', ok: true }, { tool: 'search_restaurants', ok: true }]);
  assert.deepEqual([answer.lead, answer.limits], ['results', { price: 300, minutes: null, taste: 'spicy', diet: 'any', avoid: ['dairy'] }]);
  assert.ok(six(answer.table!).every(d => d.price <= 300 && d.spice >= 3 && !d.allergens.includes('dairy')));

  // They turn the budget down by hand and see other dishes. "The second one" is the second one they see.
  const limits = { ...answer.limits, price: 200 };
  const table = six(await app.search(limits));
  const shown = [table[1]!, table[0]!, ...table.slice(2)].map(d => d.id);
  const added = (await app.ask('add the second one', { limits, topic: answer.topic, screenDishIds: shown })).answer;
  assert.deepEqual([added.lead, added.cart.lines.map(l => [l.dish.id, l.quantity])], ['bill', [[table[0]!.id, 1]]]);
  assert.equal(added.limits.price, 200);
  assert.match(added.says, /Reply yes to place this order/);

  // A change made by hand in between withdraws Genie's question. Without one, "yes" is an answer to it.
  await app.order(table[0]!.id, 2);
  const late = (await app.ask('yes', { limits, topic: answer.topic, screenDishIds: shown })).answer;
  assert.deepEqual([late.orders, late.lead], [[], null]);
  const again = (await app.ask('review my basket', { limits, topic: answer.topic, screenDishIds: shown })).answer;
  const over = table[0]!.price * 2 > 200;
  assert.equal(again.lead, over ? null : 'bill');
  const roomy = { ...limits, price: 5000 };
  assert.equal((await app.ask('review my basket', { limits: roomy, topic: answer.topic, screenDishIds: shown })).answer.lead, 'bill');
  const placed = (await app.ask('yes', { limits: roomy, topic: answer.topic, screenDishIds: shown })).answer;
  assert.deepEqual([placed.lead, placed.orders.length, placed.order], ['tracking', 1, placed.orders[0]!.id]);
  assert.ok(asked > 0);

  const where = (await app.ask('where is my order?', { limits: roomy })).answer;
  assert.deepEqual([where.lead, where.order], ['tracking', placed.order]);
  const words = (await app.ask('hello', { limits: roomy })).answer;
  assert.deepEqual([words.lead, words.table, words.failure], [null, null, null]);
  const { me } = await app.start();
  assert.equal(me.talk.words[0], words.says);
  assert.deepEqual(me.talk.avoid, ['dairy'], 'an allergy outlives a reload');
});

test('orders placed with a button can be asked about, and a second yes in words still needs a review', async t => {
  const { app } = await open(t);
  const { dishes } = await app.search();
  await app.order(dishes[0]!.id, 1);
  const { order } = await app.place((await app.review()).review);
  const where = (await app.ask('where is my order')).answer;
  assert.deepEqual([where.lead, where.order], ['tracking', order]);
  assert.match(where.says, new RegExp(dishes[0]!.kitchen));
  const sure = (await app.ask('cancel my order')).answer;
  assert.deepEqual([sure.lead, sure.order, sure.orders[0]!.status], ['tracking', order, 'PLACED']);
  const gone = (await app.ask('yes')).answer;
  assert.deepEqual([gone.lead, gone.orders[0]!.status], [null, 'CANCELLED']);
});

test('a kitchen by name, a dish that fits nothing, more of the same, and two dishes at once', async t => {
  const { app } = await open(t);
  const place = (await app.ask('paneer from Tadka Cafe 73', { fresh: true })).answer;
  assert.deepEqual([place.lead, place.table?.kitchen?.name, place.kitchen], ['results', 'Tadka Cafe 73', place.table?.kitchen?.id]);
  const { fixed, dishes } = place.table!;
  assert.ok(fixed > 0 && dishes.slice(0, fixed).every(d => /paneer/i.test(d.name)));
  assert.equal(dishes.length, 25);

  const none = (await app.ask('kadai paneer under 50', { fresh: true })).answer;
  assert.equal(none.lead, 'results');
  assert.ok(none.says.includes(none.table!.dishes[0]!.name + ' from ' + none.table!.dishes[0]!.kitchen), none.says);
  assert.equal(none.table!.named, none.table!.dishes[0]!.id);
  assert.deepEqual([none.limits.price, none.topic], [50, { query: 'kadai paneer' }]);
  // One kitchen has the same name at two prices. The one that Genie means stands in front.
  const sweet = (await app.ask('something sweet under 90', { fresh: true })).answer;
  const [closest] = sweet.table!.dishes;
  assert.ok(sweet.says.includes(`${closest!.name} from ${closest!.kitchen} at ₹${closest!.price} in ${closest!.minutes} min`), sweet.says);

  const first = (await app.ask('something spicy', { fresh: true })).answer;
  const shown = six(first.table!).map(d => d.id);
  const more = (await app.ask('show more', { limits: first.limits, topic: first.topic, screenDishIds: shown })).answer;
  assert.equal(more.lead, 'results');
  assert.ok(six(more.table!).every(d => !shown.includes(d.id) && d.spice >= 3));

  const both = (await app.ask('2 dosas and 1 gulab jamun', { fresh: true })).answer;
  assert.match(both.says, /full combination|options|one option/);
  const pair = (await app.ask('2 gulab jamun and 1 rasmalai', { fresh: true })).answer;
  assert.ok(pair.sets.length > 0, pair.says);
  const bill = (await app.ask('add the first one', { limits: pair.limits, topic: pair.topic, screenDishIds: six(pair.table!).map(d => d.id) })).answer;
  assert.deepEqual([bill.lead, bill.cart.total, bill.cart.lines.length], ['bill', pair.sets[0]!.total, 2]);
  const reset = (await app.ask('start over', { limits: { ...first.limits, avoid: ['soy'] }, topic: first.topic, screenDishIds: shown })).answer;
  assert.deepEqual([reset.lead, reset.limits, reset.topic], ['results', { ...nothing, avoid: ['soy'] }, {}]);
});

test('the table has one taste at a time, so a new one replaces the old one', async t => {
  const { app } = await open(t);
  const then = async (text: string, last: { limits: Limits; topic: object }) =>
    (await app.ask(text, { limits: last.limits, topic: last.topic })).answer;
  const hot = (await app.ask('something spicy under 300 without peanut', { fresh: true })).answer;
  const sweet = await then('something sweet', hot);
  assert.deepEqual([sweet.limits, sweet.topic], [{ ...nothing, price: 300, taste: 'sweet', avoid: ['peanut'] }, {}]);
  assert.ok(six(sweet.table!).every(d => d.cuisine === 'Desserts' && d.price <= 300 && !d.allergens.includes('peanut')), sweet.says);
  const again = await then('something spicy', sweet);
  assert.deepEqual([again.limits, again.topic], [hot.limits, {}]);
  assert.ok(six(again.table!).every(d => d.spice >= 3 && d.cuisine !== 'Desserts'), again.says);
  // Asked for in one breath, it stays both, and Genie names the closest.
  const both = await then('something sweet and spicy', hot);
  assert.match(both.says, /closest/);
  assert.equal(both.table!.named, both.table!.dishes[0]!.id);
});

test('an allergy the labels cannot answer blocks every way to order', async t => {
  const { app } = await open(t);
  const { dishes } = await app.search();
  await app.order(dishes[0]!.id, 1);
  const told = (await app.ask("I'm allergic to sesame")).answer;
  assert.deepEqual(told.limits.avoid, ['unverified_exclusion']);
  assert.deepEqual((await app.search(told.limits)).dishes, []);
  assert.equal((await app.order(dishes[0]!.id, 2, { avoid: told.limits.avoid })).refused.code, 'MISSING_ALLERGEN_EVIDENCE');
  assert.equal((await app.review(told.limits)).refused.code, 'MISSING_ALLERGEN_EVIDENCE');
});

test('without Genie, or when Genie has said enough today, only words are missing', async t => {
  let error: Error = new Error('timeout');
  const broken: Provider = { label: 'Broken', async propose() { throw error; } };
  const { app } = await open(t, { provider: broken });
  // Genie looks for dishes by itself when its model is away. The limits and the allergy still hold.
  const found = (await app.ask('something spicy under 300 without dairy', { fresh: true })).answer;
  assert.deepEqual([found.lead, found.limits], ['results', { ...nothing, price: 300, taste: 'spicy', avoid: ['dairy'] }]);
  const spicy = six(found.table!);
  assert.ok(spicy.length === 6 && spicy.every(d => d.price <= 300 && d.spice >= 3 && !d.allergens.includes('dairy')));
  // With dishes to look at it isn't silence. It is a short break.
  assert.equal(found.failure, 'paused');
  // Anything that would change the order needs the model, and doesn't happen without it.
  const add = async () => {
    const { answer } = await app.ask('add the first one', { limits: found.limits, topic: found.topic, screenDishIds: spicy.map(d => d.id) });
    assert.deepEqual([answer.lead, answer.table, answer.limits, answer.cart.lines], [null, null, found.limits, []]);
    return answer.failure;
  };
  assert.equal(await add(), 'silent');
  error = new Problem('GENIE_BUSY', 'Genie is busy right now.', 429);
  assert.equal(await add(), 'paused');
  error = new Problem('GENIE_DAILY', 'Genie has reached its limit for today.', 429);
  assert.equal(await add(), 'used-up');
  // The day is still used up when Genie finds something by itself.
  const more = (await app.ask('something sweet under 200', { fresh: true, limits: { ...nothing, avoid: ['dairy'] } })).answer;
  assert.deepEqual([more.failure, more.lead, more.limits.price, more.limits.taste, more.limits.avoid], ['used-up', 'results', 200, 'sweet', ['dairy']]);
  assert.ok(six(more.table!).length === 6 && more.table!.dishes.every(d => !d.allergens.includes('dairy')));

  const off = await open(t, { provider: disabled });
  const dosa = (await off.app.ask('dosa')).answer;
  assert.deepEqual([dosa.lead, dosa.failure, dosa.table!.dishes[0]!.name.includes('Dosa')], ['results', 'off', true]);
  const { dishes } = await off.app.search();
  await off.app.order(dishes[0]!.id, 1);
  const placed = await off.app.place((await off.app.review()).review);
  assert.equal(placed.orders[0]!.status, 'PLACED');
  // Finding an order needs no model.
  assert.equal((await off.app.ask('where is my order')).answer.lead, 'tracking');
});

test('something new stops the answer before it, and leaving stops it too', async t => {
  let release!: () => void;
  let waiting!: () => void;
  let held = false;
  const slow: Provider = { ...testProvider, async propose(...args) {
    if (held) {
      waiting();
      await new Promise<void>(resolve => { release = resolve; });
    }
    return testProvider.propose(...args);
  } };
  const { app, db } = await open(t, { provider: slow });
  const { dishes } = await app.search();
  const shown = six({ dishes } as Laid).map(d => d.id);
  const hold = () => { held = true; return new Promise<void>(resolve => { waiting = resolve; }); };

  const ready = hold();
  const old = app.ask('add the first one', { screenDishIds: shown });
  await ready;
  held = false;
  const next = (await app.ask('something spicy', { screenDishIds: shown })).answer;
  release();
  assert.equal((await old).problem, 'STALE_TURN');
  assert.deepEqual([next.lead, next.cart.lines], ['results', []]);

  // They leave while Genie is thinking. Stopping also reports what the order looks like now.
  const away = new AbortController();
  const again = hold();
  const left = app.ask('add the first one', { screenDishIds: shown }, away.signal).catch(() => null);
  await again;
  held = false;
  away.abort();
  const now = await app.call<Me>('stop', {});
  release();
  await left;
  assert.deepEqual(now.cart.lines, []);
  await new Promise(resolve => setTimeout(resolve, 300));
  assert.deepEqual((await app.call<Tray>('cart')).lines, []);
  const { rows } = await db.query("SELECT state->>'busy' AS busy FROM conversations WHERE owner=(SELECT id FROM principals WHERE cart_id=$1)", [now.cart.id]);
  assert.deepEqual(rows, [{ busy: 'false' }]);
  await app.start();
  assert.equal((await app.ask('something sweet')).answer.lead, 'results');
});
