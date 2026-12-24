import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { offlinePlanner } from '../scripts/offline-planner.ts';
import { disabled } from '../src/genie/provider.ts';
import type { Answer } from '../src/table/ask.ts';
import { nothing, open } from './table-helpers.ts';

// Pairs that look alike and mean something else. Each is a short talk on the table, with the official menu.
async function talk(t: TestContext, options: Parameters<typeof open>[1] = {}) {
  const h = await open(t, { provider: offlinePlanner, ...options });
  let last: Answer | undefined;
  /** Says it with whatever the page shows at this moment. */
  const say = async (text: string, more: object = {}) => {
    const around = last?.table ? { limits: last.limits, topic: last.topic, kitchen: last.kitchen, screenDishIds: last.table.dishes.slice(0, 6).map(d => d.id) } : {};
    const { answer, problem } = await h.app.ask(text, { ...around, ...more });
    assert.equal(problem, null, text);
    if (answer.table) last = answer;
    return answer;
  };
  return { ...h, say, table: () => last!.table!.dishes };
}
/** The prices of the dishes that they can order. The others are there with their lids on. */
const prices = (answer: Answer) => answer.table!.dishes.map(d => d.price).filter(price => price <= answer.limits.price!);

test('"anything sweet" is a sweet, and "sweet corn soup" is a soup that nobody sells', async t => {
  const { say } = await talk(t);
  const sweet = await say('anything sweet');
  assert.ok(sweet.table!.dishes.length >= 6 && sweet.table!.dishes.every(d => d.cuisine === 'Desserts'));
  const soup = await say('sweet corn soup', { fresh: true });
  assert.deepEqual(soup.table!.dishes, []);
  assert.match(soup.says, /^No open kitchen in Bengaluru has sweet corn soup right now\./);
  assert.doesNotMatch(soup.says, /Rasmalai|Gulab Jamun|Fruit Custard|Brownie|Chikki/);
});

test('"under 300" leaves out a dish at exactly ₹300, and "up to 300" does not', async t => {
  const { say, db } = await talk(t, { copy: true });
  await db.query("UPDATE dishes SET price_paise=30000, rating=5, prep_minutes=10 WHERE id=(SELECT d.id FROM dishes d JOIN restaurants r ON r.id=d.restaurant_id WHERE r.city='Bengaluru' AND r.is_open AND r.open_hours LIKE '10%' AND d.name LIKE 'Kadai Paneer%' ORDER BY r.lat, d.id LIMIT 1)");
  const under = await say('kadai paneer under 300');
  const upTo = await say('kadai paneer up to 300', { fresh: true });
  assert.ok(Math.max(...prices(under)) < 300 && under.table!.dishes.length > 0);
  assert.ok(prices(upTo).includes(300) && Math.max(...prices(upTo)) === 300);
  assert.deepEqual([under.limits.price, upTo.limits.price], [299, 300]);
});

for (const [mode, provider] of [['a model', offlinePlanner], ['no model', disabled]] as const) test(`a question about a double and a double are not the same, with ${mode}`, async t => {
  const { say, app, table } = await talk(t, { provider });
  await say('gulab jamun');
  const dish = table()[0]!;
  await app.order(dish.id, 1);
  const asked = await say('if I doubled it, how much?');
  assert.ok(asked.says.includes('₹' + dish.price * 2) && asked.says.endsWith("I haven't changed it."));
  assert.deepEqual(asked.cart.lines.map(l => l.quantity), [1]);
  assert.deepEqual((await say('double it')).cart.lines.map(l => l.quantity), [2]);
});

for (const [mode, provider] of [['a model', offlinePlanner], ['no model', disabled]] as const) test(`only a plain yes places the order, with ${mode}`, async t => {
  const { say, app, table } = await talk(t, { provider });
  await say('gulab jamun');
  await app.order(table()[0]!.id, 1);
  const placed = async () => (await app.start()).me.orders.length;
  for (const text of ['haan, lekin abhi order mat karo', 'yes but not now', 'yes?', 'haan kya?', 'yes, after I ask my wife', 'yess', 'ok']) {
    await say('checkout');
    await say(text);
    assert.equal(await placed(), 0, text);
  }
  await say('checkout');
  await say('yes');
  assert.equal(await placed(), 1);
});

test('"cancel my order" names the one order, and asks which of two', async t => {
  const { say, app, table } = await talk(t);
  const order = async (name: string) => { await say(name, { fresh: true }); const dish = table()[0]!; await app.order(dish.id, 1); await app.place((await app.review()).review); return dish; };
  const first = await order('gulab jamun');
  assert.match((await say('cancel my order')).says, /^Shall I cancel Gulab Jamun from .* for ₹\d+\?$/);
  assert.match((await say('no')).says, /./);
  await order('masala dosa');
  const which = await say('cancel my order');
  assert.match(which.says, /^You have 2 orders on the way: .* and .*\. Which one should I cancel\?$/);
  // Both are buttons, and a name is enough.
  assert.equal(which.asks.length, 2);
  assert.match((await say(which.asks.find(label => label.startsWith('Masala Dosa'))!)).says, /^Shall I cancel Masala Dosa/);
  await say('no');
  assert.match((await say('cancel both my orders')).says, /^I can cancel one order at a time/);
  assert.match((await say('the gulab jamun')).says, /^Shall I cancel Gulab Jamun/);
  assert.match((await say('yes')).says, /^I've cancelled Gulab Jamun from /);
  const orders = (await app.start()).me.orders;
  assert.deepEqual(orders.filter(o => o.status === 'CANCELLED').map(o => o.lines[0]!.dish.name), [first.name]);
});

test('peanuts stay out when they ask for another one', async t => {
  const { say } = await talk(t, { profile: { city: 'Pune' } });
  await say('street food');
  await say('no peanuts');
  for (const text of ['show me another one', 'something sweet', 'something spicy', 'anything is fine']) {
    const { table, limits } = await say(text);
    assert.deepEqual(limits.avoid, ['peanut'], text);
    assert.ok(table!.dishes.length > 0 && table!.dishes.every(d => !d.allergens.includes('peanut')), text);
  }
});

test('"anything is fine" never gives them something that is not safe', async t => {
  const { say } = await talk(t, { profile: { city: 'Pune', allergens: ['dairy', 'peanut'] } });
  const none = await say('something sweet');
  assert.match(none.says, /^Every sweet that's open now has dairy or peanut, and you avoid both\./);
  const any = await say('anything is fine');
  assert.ok(any.table!.dishes.every(d => !d.allergens.some(label => ['dairy', 'peanut'].includes(label))), any.says);
});

test('a kitchen that does not exist is never replaced by another one', async t => {
  const { say } = await talk(t, { limits: nothing } as object);
  const { says, table } = await say('paneer from Tasty Palace 99');
  assert.equal(says, "There's no kitchen called Tasty Palace 99 in Bengaluru. Shall I look everywhere?");
  assert.equal(table, null);
  const everywhere = await say('yes');
  assert.ok(everywhere.table!.dishes.length > 0 && everywhere.table!.dishes.slice(0, 6).every(d => d.name.includes('Paneer')));
});
