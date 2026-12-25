import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testProvider } from '../scripts/test-provider.ts';
import { WebClient } from '../scripts/web-client.ts';
import { allergen, type Dish } from '../src/catalog.ts';
import { Commerce } from '../src/commerce.ts';
import type { Provider } from '../src/genie/provider.ts';
import { mealFacts, policy } from '../src/policy.ts';
import type { Principal } from '../src/profile.ts';
import type { Laid } from '../src/table/lay.ts';
import { asked, plate, type Plate, type Receipt, type Tray } from '../src/table/shapes.ts';
import { mustGo } from '../web/src/table/lib/limits.ts';
import { dishFrom, limitsFrom } from '../web/src/twiggy/convert.ts';
import { evening, kinds, nothing, open, page, six, type Refused } from './table-helpers.ts';

test('only the signed-in browser itself can use the table, and a visitor can still start', async t => {
  const { web, port } = await open(t);
  const visitor = new WebClient(port);
  const first = await page(visitor).start();
  assert.equal(first.me, null);
  assert.deepEqual(first.allergens, ['dairy','egg','gluten','peanut','shellfish','soy','tree_nut']);
  const token = web.cookie.split('=')[1]!;
  const routes = [['search', {}], ['menu/R001'], ['cart'], ['cart', {}], ['review', {}], ['place', {}], ['orders'], ['cancel', {}],
    ['orders/live'], ['ask', {}], ['stop', {}], ['avoid', {}]] as const;
  for (const [path, data] of routes) {
    const method = data ? 'POST' : 'GET';
    const body = data && JSON.stringify(data);
    const json = { 'Content-Type': 'application/json' };
    assert.equal((await visitor.request('table/' + path, data)).status, 401, path);
    // A token meant for programs, a cookie without the page's own header, and another site.
    for (const [headers, status] of [
      [{ Authorization: 'Bearer ' + token }, 401], [{ Cookie: web.cookie }, 401],
      [{ Cookie: web.cookie, 'X-Twiggy-Web': '1', Origin: 'https://example.test' }, 403],
    ] as const) assert.equal((await fetch(web.origin + '/api/table/' + path, { method, body, headers: { ...json, ...headers } })).status, status, path);
  }
  const issued = await fetch(web.origin + '/api/eval/token', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ diet: 'nonveg', allergens: [], city: 'Bengaluru' }) });
  const program = (await issued.json()).token;
  assert.equal((await fetch(web.origin + '/api/table/cart', { headers: { Authorization: 'Bearer ' + program } })).status, 403);
  for (const wrong of [{ limits: nothing }, { limits: { ...nothing, diet: 'carnivore' }, topic: {} }, { limits: nothing, topic: {}, extra: 1 }]) {
    assert.equal((await web.request('table/search', wrong)).status, 400);
  }
});

test('starting shows who is there, their order, their orders and what Genie said, but no raw identity', async t => {
  const { web, app, owner } = await open(t);
  const { me } = await app.start();
  assert.equal(me.person.address, '12 Sample Street');
  assert.equal(me.person.city, 'Bengaluru');
  assert.match(me.person.key, /^[\w-]{16}$/);
  assert.deepEqual([me.cart.lines, me.cart.total, me.orders, me.talk.words, me.talk.avoid], [[], 0, [], [], []]);
  const all = JSON.stringify(me);
  for (const secret of [owner, web.cookie.split('=')[1]!, '@example.test', 'location', 'lat']) assert.ok(!all.includes(secret), secret);
});

test('six different dishes stand on the table, the rest are near misses, and no answer is ever large', async t => {
  const { app } = await open(t);
  const everything = await app.search();
  assert.equal(everything.dishes.length, 30);
  assert.equal(everything.checked, 500);
  assert.deepEqual([everything.more, everything.why], [true, null]);
  for (let at = 0; at < 30; at += 6) {
    const table = everything.dishes.slice(at, at + 6);
    assert.equal(kinds(table).size, 6);
    for (const kitchen of new Set(table.map(d => d.kitchen_id))) assert.ok(table.filter(d => d.kitchen_id === kitchen).length <= 2);
  }
  const later = await app.search({}, { skip: everything.dishes.map(d => d.id) });
  assert.equal(new Set([...everything.dishes, ...later.dishes].map(d => d.id)).size, 60);
  assert.deepEqual(Object.keys(everything.dishes[0]!).sort(),
    ['allergens','cuisine','id','jain','kitchen','kitchen_id','mark','minutes','name','price','rating','spice']);

  const cheap = await app.search({ price: 100, taste: 'spicy', avoid: ['dairy'], diet: 'eggetarian' });
  const fits = (d: Plate) => d.price <= 100;
  assert.equal(cheap.dishes.length, 6);
  assert.ok(cheap.dishes.some(d => !fits(d)));
  assert.ok(cheap.dishes.every(d => d.spice >= 3), 'a dish they did not ask for never takes a place');
  assert.ok(cheap.dishes.every((d, i) => !fits(d) || i === 0 || fits(cheap.dishes[i - 1]!)), 'the ones that fit come first');
  assert.ok(cheap.dishes.every(d => !d.allergens.includes('dairy') && d.mark !== 'nonveg'), 'a near miss never breaks a diet or an allergy');
  // Everything a real search returns for the same limits is allowed here, and nothing else counts as a fit.
  const sweet = await app.search({ taste: 'sweet', price: 200, minutes: 30 });
  assert.ok(six(sweet).every(d => d.cuisine === 'Desserts' && d.price <= 200 && d.minutes <= 30));
});

test('their standing limits hold in every search, whatever the page asks for', async t => {
  const { app } = await open(t, { profile: { diet: 'jain', allergens: ['peanut','dairy'], budget: 200 } });
  const { dishes } = await app.search();
  assert.ok(dishes.length > 0);
  assert.ok(dishes.every(d => d.jain && d.mark === 'veg' && !d.allergens.includes('peanut') && !d.allergens.includes('dairy')));
  assert.ok(dishes[0]!.price <= 200);
});

test('at night the table can still be looked at, and says when the kitchens open', async t => {
  const night = Date.parse('2026-12-22T03:12:45+05:30');
  const { app } = await open(t, { clock: () => new Date(night) });
  const { dishes, closed, opens } = await app.search({ price: 300 });
  assert.equal(six({ dishes } as Laid).length, 6);
  assert.deepEqual([closed, opens], [true, '2026-12-22T04:30:00.000Z']);
  const menu = await app.call<Laid>('menu/' + dishes[0]!.kitchen_id);
  assert.deepEqual([menu.closed, menu.opens], [true, '2026-12-22T04:30:00.000Z']);
  const { refused } = await app.order(dishes[0]!.id, 1);
  assert.deepEqual([refused.code, refused.opens_at], ['RESTAURANT_CLOSED', '2026-12-22T04:30:00.000Z']);
});

test('a kitchen that has been switched off never promises when it opens', async t => {
  for (const hour of ['03:12', '13:00']) {
    const { app } = await open(t, { clock: () => new Date(`2026-12-22T${hour}:45+05:30`) });
    const menu = await app.call<Laid>('menu/R013');
    assert.deepEqual([menu.kitchen?.name, menu.closed, menu.opens], ['Spice Junction 13', true, null]);
    const { refused } = await app.order(menu.dishes[0]!.id, 1);
    assert.deepEqual([refused.code, refused.opens_at], ['RESTAURANT_CLOSED', null]);
  }
});

test('a kitchen shows its whole menu', async t => {
  const { app } = await open(t);
  const { dishes: [dish] } = await app.search();
  const menu = await app.call<Laid>('menu/' + dish!.kitchen_id);
  assert.equal(menu.dishes.length, 25);
  assert.deepEqual([menu.kitchen, menu.fixed, menu.closed], [{ id: dish!.kitchen_id, name: dish!.kitchen }, 0, false]);
  assert.deepEqual(menu.dishes.find(d => d.id === dish!.id), dish);
  assert.equal((await app.call<Refused>('menu/R999')).refused.code, 'RESTAURANT_NOT_FOUND');
});

test('the order takes final quantities, keeps the newest dish last, and changes kitchens only when told to', async t => {
  const { app } = await open(t);
  const { dishes } = await app.search();
  const { dishes: [a, b, c] } = await app.call<Laid>('menu/' + dishes[0]!.kitchen_id);
  await app.order(b!.id, 1);
  await app.order(c!.id, 2);
  const three = await app.order(a!.id, 1);
  assert.deepEqual(three.lines.map(l => [l.dish.id, l.quantity]), [[b!.id, 1], [c!.id, 2], [a!.id, 1]]);
  assert.equal(three.total, b!.price + 2 * c!.price + a!.price);
  assert.match(three.number, /^[0-9A-F]{4}$/);
  const once = await app.order(b!.id, 5);
  const twice = await app.order(b!.id, 5);
  assert.deepEqual(twice, once);
  assert.equal(twice.lines[0]!.quantity, 5);
  assert.deepEqual((await app.order(c!.id, 0)).lines.map(l => l.dish.id), [b!.id, a!.id]);

  const other = dishes.find(d => d.kitchen_id !== a!.kitchen_id)!;
  assert.equal((await app.order(other.id, 1)).refused.code, 'MULTIPLE_RESTAURANTS');
  assert.equal((await app.call<Tray>('cart')).lines.length, 2);
  const moved = await app.order(other.id, 1, { swap: true });
  assert.deepEqual([moved.kitchen, moved.lines.length], [other.kitchen, 1]);
  assert.equal((await app.order('D9999', 1)).refused.code, 'DISH_NOT_FOUND');
});

test('an allergen they avoid cannot be added or ordered, whoever was told about it', async t => {
  const { app, web } = await open(t);
  const { dishes } = await app.search();
  const { dishes: dish } = await app.call<Laid>('menu/' + dishes.find(d => d.allergens.includes('dairy'))!.kitchen_id);
  const dairy = dish.find(d => d.allergens.includes('dairy'))!;
  // This ask only
  const no = await app.order(dairy.id, 1, { avoid: ['dairy'] });
  assert.deepEqual([no.refused.code, no.refused.conflicting_allergens], ['ALLERGEN_CONFLICT', ['dairy']]);
  // Something is on the bill, and then they say it to Genie
  assert.equal((await app.order(dairy.id, 2)).lines.length, 1);
  const old = page(web);
  await old.start();
  const { review } = await old.review();
  const told = await app.ask("I'm allergic to dairy");
  assert.deepEqual(told.answer.limits.avoid, ['dairy']);
  assert.equal(told.answer.lead, null);
  // A second window hasn't heard about it yet. The server has.
  assert.equal((await old.review()).refused.code, 'ALLERGEN_CONFLICT');
  const late = await old.place(review);
  assert.deepEqual([late.refused.code, late.refused.conflicting_allergens], ['ALLERGEN_CONFLICT', ['dairy']]);
  assert.equal((await old.order(dairy.id, 3)).refused.code, 'ALLERGEN_CONFLICT');
  assert.equal((await app.review({ avoid: ['dairy'] })).refused.code, 'ALLERGEN_CONFLICT');
  // Less of it is always allowed, and so is none of it.
  assert.equal((await app.order(dairy.id, 1, { avoid: ['dairy'] })).lines[0]!.quantity, 1);
  assert.deepEqual((await app.order(dairy.id, 0, { avoid: ['dairy'] })).lines, []);
  // Saved to the account, it holds without the page saying anything.
  await save(web, { allergens: ['dairy'] });
  assert.equal((await app.order(dairy.id, 1)).refused.code, 'ALLERGEN_CONFLICT');
});

test('dishes they avoid can be taken off one at a time, and nothing is ordered before all of them are gone', async t => {
  const { app } = await open(t);
  const { dishes } = await app.search();
  // A kitchen with two dishes that have dairy and one that has none.
  let kitchen: Plate[] = [];
  for (const id of new Set(dishes.map(d => d.kitchen_id))) {
    kitchen = (await app.call<Laid>('menu/' + id)).dishes;
    if (kitchen.filter(d => d.allergens.includes('dairy')).length > 1 && kitchen.some(d => !d.allergens.includes('dairy'))) break;
  }
  const [a, b] = kitchen.filter(d => d.allergens.includes('dairy'));
  const fine = kitchen.find(d => !d.allergens.includes('dairy'))!;
  for (const dish of [a!, b!, fine]) await app.order(dish.id, 1);
  const { review } = await app.review();
  const avoid = ['dairy'];
  const lines = async (dish: Plate) => (await app.order(dish.id, 0, { avoid })).lines.map(l => l.dish.id);
  assert.equal((await app.review({ avoid })).refused.code, 'ALLERGEN_CONFLICT');
  assert.deepEqual(await lines(a!), [b!.id, fine.id]);
  const still = (await app.review({ avoid })).refused;
  assert.deepEqual([still.code, still.conflicting_allergens], ['ALLERGEN_CONFLICT', avoid]);
  // The yes from before counts for nothing now.
  assert.equal((await app.place(review)).refused.code, 'STALE_PREVIEW');
  assert.deepEqual(await lines(b!), [fine.id]);
  assert.equal((await app.place((await app.review({ avoid })).review)).orders[0]!.lines[0]!.dish.id, fine.id);
});

test('the bill asks for exactly those dishes to go that the server would refuse', async t => {
  const { db } = await open(t);
  const { rows } = await db.query<{ d: Dish }>('SELECT row_to_json(d) AS d FROM dishes d');
  assert.equal(rows.length, 3000);
  const lines = rows.map(({ d }) => ({ d, line: { qty: 1, dish: dishFrom(plate({ ...mealFacts(d, 1, 0),
    restaurant_id: d.restaurant_id, restaurant_name: 'Any kitchen', cuisine: 'Any' })) } }));
  for (const diet of ['any','eggetarian','vegetarian','jain'] as const) for (const avoid of [[], ...allergen.options.map(a => [a]), ['dairy','tree_nut']]) {
    const rules = policy({ ...asked({ diet, avoid }), budget_paise: null } as Principal);
    const limits = limitsFrom({ ...nothing, diet, avoid });
    const differ = lines.filter(({ d, line }) => !!mustGo([line], limits) !== rules.dish(d).length > 0);
    assert.deepEqual(differ.map(({ d }) => d.name), [], diet + ' ' + avoid);
  }
});

test('this ask can only be stricter than the account, also for a diet', async t => {
  const { app } = await open(t);
  const { dishes } = await app.search();
  const meat = dishes.find(d => d.mark === 'nonveg')!;
  for (const diet of ['eggetarian','vegetarian','jain']) assert.equal((await app.order(meat.id, 1, { diet })).refused.code, 'DIET_CONFLICT');
  assert.equal((await app.order(meat.id, 1)).lines.length, 1);
  for (const diet of ['eggetarian','vegetarian','jain'] as const) assert.equal((await app.review({ diet })).refused.code, 'DIET_CONFLICT');
  assert.ok((await app.review()).review);
});

/** Saves something to the account, as "Save my limits" does. */
async function save(web: WebClient, changes: object) {
  const saved = await fetch(web.origin + '/api/profile', { method: 'PATCH', body: JSON.stringify(changes),
    headers: { 'Content-Type': 'application/json', 'X-Twiggy-Web': '1', Origin: web.origin, Cookie: web.cookie } });
  assert.equal(saved.status, 200);
}

test('a diet that was saved after the review stops the order', async t => {
  const { app, web } = await open(t);
  const { dishes } = await app.search();
  const meat = dishes.find(d => d.mark === 'nonveg')!;
  await app.order(meat.id, 1);
  const { review } = await app.review();
  await save(web, { diet: 'veg' });
  assert.equal((await app.place(review)).refused.code, 'STALE_PREVIEW');
  assert.equal((await app.review()).refused.code, 'DIET_CONFLICT');
  assert.equal((await app.order(meat.id, 2)).refused.code, 'DIET_CONFLICT');
  assert.deepEqual(await app.call('orders'), []);
});

test('nothing goes over the cap of the account: not the order, not its review, and not an older review', async t => {
  const { app, web } = await open(t, { profile: { budget: 2500 } });
  const { dishes } = await app.search();
  const dish = dishes.reduce((a, b) => a.price > b.price ? a : b);
  const most = Math.floor(2500 / dish.price);
  assert.equal((await app.order(dish.id, most + 1)).refused.code, 'BUDGET_EXCEEDED');
  assert.deepEqual((await app.call<Tray>('cart')).lines, []);
  await app.order(dish.id, most);
  assert.equal((await app.order(dish.id, most + 1)).refused.code, 'BUDGET_EXCEEDED');
  assert.equal((await app.call<Tray>('cart')).lines[0]!.quantity, most);
  const { review, total } = await app.review();
  const { again } = await app.place(review);
  assert.equal(again!.total, total);
  // Two yeses for the exact amount don't help once the cap is lower.
  await save(web, { budget: total - 1 });
  assert.equal((await app.place(review, again)).refused.code, 'STALE_PREVIEW');
  // A higher limit for this ask doesn't lift the one of the account.
  assert.equal((await app.review({ price: 5000 })).refused.code, 'BUDGET_EXCEEDED');
  assert.deepEqual(await app.call('orders'), []);
});

test('a kitchen that closes in between takes no dish, no review and no order', async t => {
  let now = Date.parse('2026-12-21T22:58:00+05:30');
  const { app } = await open(t, { clock: () => new Date(now) });
  const { dishes: [dish] } = await app.search();
  await app.order(dish!.id, 1);
  const { review } = await app.review();
  now += 120_000;
  assert.equal((await app.place(review)).refused.code, 'RESTAURANT_CLOSED');
  assert.equal((await app.review()).refused.code, 'RESTAURANT_CLOSED');
  assert.equal((await app.order(dish!.id, 2)).refused.code, 'RESTAURANT_CLOSED');
  assert.deepEqual(await app.call('orders'), []);
});

test("nobody can reach someone else's bill", async t => {
  const { app, web, db } = await open(t);
  const { dishes: [dish] } = await app.search();
  await app.order(dish!.id, 2);
  const mine = await app.call<Tray>('cart');
  const { review } = await app.review();
  const other = new WebClient(Number(new URL(web.origin).port));
  await other.signup({ diet: 'nonveg', allergens: [], budget: 21_474_836.47 });
  const them = page(other);
  await them.start();
  assert.deepEqual((await them.call<Tray>('cart')).lines, []);
  // The same dish from them goes on their own bill, and comes off that one only.
  assert.notEqual((await them.order(dish!.id, 5)).number, mine.number);
  assert.deepEqual((await them.order(dish!.id, 0)).lines, []);
  assert.equal((await them.place(review)).refused.code, 'INVALID_CONFIRMATION');
  // No button has a word for whose bill it is, so naming one is refused.
  const { rows: [{ cart_id }] } = await db.query('SELECT terms->>$1 AS cart_id FROM quotes WHERE confirmation_id=$2', ['cart_id', review]);
  const change = { dish: dish!.id, quantity: 0, swap: false, diet: 'any', avoid: [], seen: 0 };
  assert.equal((await other.request('table/cart', change)).status, 200);
  for (const whose of [{ cart_id }, { owner: web.cookie.split('=')[1] }]) {
    assert.equal((await other.request('table/cart', { ...change, ...whose })).status, 400);
    assert.equal((await other.request('table/review', { limits: nothing, seen: 0, ...whose })).status, 400);
  }
  const { at: _then, ...before } = mine;
  const { at: _now, ...after } = await app.call<Tray>('cart');
  assert.deepEqual(after, before);
  assert.equal((await app.place(review)).orders.length, 1);
});

test('every button that changes something goes through the same service as the MCP tools', async t => {
  const { app } = await open(t);
  const service = t.mock.method(Commerce.prototype, 'execute');
  /** The functions of the service that this used, in order. */
  async function used(work: Promise<unknown>) {
    await work;
    const names = service.mock.calls.map(call => call.arguments[0]);
    service.mock.resetCalls();
    return names;
  }
  const { dishes: [dish] } = await app.search();
  // These only look.
  for (const path of ['start', 'cart', 'orders', 'menu/' + dish!.kitchen_id]) assert.deepEqual(await used(app.call(path)), [], path);
  assert.deepEqual(await used(app.search({ price: 300 })), []);
  assert.deepEqual(await used(app.call('stop', {})), []);
  assert.deepEqual(await used(app.call('avoid', { avoid: [], seen: 0 })), []);
  for (const quantity of [1, 3, 0, 1]) assert.deepEqual(await used(app.order(dish!.id, quantity)), ['view_cart', 'add_to_cart']);
  const { review } = await app.review();
  assert.deepEqual(await used(Promise.resolve()), ['preview_order']);
  const { order } = await app.place(review);
  assert.deepEqual(await used(Promise.resolve()), ['place_order']);
  assert.deepEqual(await used(app.call('cancel', { order })), ['cancel_order']);
  // In words, Genie's own tool calls end up there too. It also looks a few things up, such as today's price on the menu.
  const said = async (text: string) => (await used(app.ask(text, { screenDishIds: [dish!.id] }))).filter(name => !/^(?:view|track|get)_/.test(name));
  assert.deepEqual(await said('add the first one'), ['add_to_cart', 'preview_order']);
  assert.deepEqual(await said('yes'), ['place_order']);
});

test('a review belongs to one version of the order, runs out, and places at most one order', async t => {
  let now = evening;
  const { app, web, db } = await open(t, { clock: () => new Date(now) });
  const { dishes: [dish] } = await app.search();
  assert.equal((await app.review()).refused.code, 'EMPTY_CART');
  await app.order(dish!.id, 1);
  const first = await app.review({ price: 5000, minutes: 120 });
  assert.deepEqual([first.total, first.minutes, first.lasts], [dish!.price, dish!.minutes, 300_000]);
  assert.equal((await app.review({ price: dish!.price - 1 })).refused.code, 'BUDGET_EXCEEDED');
  assert.equal((await app.review({ minutes: dish!.minutes - 1 })).refused.code, 'ETA_EXCEEDED');
  await app.order(dish!.id, 2);
  assert.equal((await app.place(first.review)).refused.code, 'STALE_PREVIEW');
  const second = await app.review();
  now += 300_000;
  assert.equal((await app.place(second.review)).refused.code, 'EXPIRED_CONFIRMATION');
  const third = await app.review();
  const presses = await Promise.all([1, 2, 3].map(() => app.place(third.review)));
  assert.equal(new Set(presses.map(p => p.order)).size, 1);
  assert.equal(presses[0]!.orders[0]!.review, third.review);
  assert.deepEqual(presses[0]!.orders[0]!.lines.map(l => [l.dish.id, l.quantity]), [[dish!.id, 2]]);
  assert.deepEqual((await app.call<Tray>('cart')).lines, []);
  assert.equal((await app.place('00000000-0000-4000-8000-000000000000')).refused.code, 'INVALID_CONFIRMATION');
  // Nobody else can place or see it.
  const other = new WebClient(Number(new URL(web.origin).port));
  await other.signup();
  assert.equal((await page(other).place(third.review)).refused.code, 'INVALID_CONFIRMATION');
  assert.deepEqual(await page(other).call('orders'), []);
  assert.equal((await page(other).call<Refused>('cancel', { order: presses[0]!.order })).refused.code, 'ORDER_NOT_FOUND');
  assert.equal((await db.query('SELECT count(*)::int AS n FROM orders WHERE confirmation_id=$1', [third.review])).rows[0].n, 1);
});

test('more than two thousand rupees needs a second yes for that exact amount', async t => {
  const { app } = await open(t);
  const { dishes } = await app.search();
  const dish = dishes.reduce((a, b) => a.price > b.price ? a : b);
  await app.order(dish.id, Math.floor(2000 / dish.price) + 1);
  const { review, total } = await app.review();
  assert.ok(total > 2000);
  const first = await app.place(review);
  assert.deepEqual([first.order, first.again?.total], [undefined, total]);
  assert.deepEqual(await app.call('orders'), []);
  assert.equal((await app.place(review, { ...first.again!, total: total - 1 })).refused.code, 'INVALID_ACKNOWLEDGEMENT');
  // Pressing the second yes twice is still one order.
  const yes = await Promise.all([1, 2].map(() => app.place(review, first.again)));
  assert.deepEqual(yes.map(y => [y.order, y.orders.length]), [[yes[0]!.order, 1], [yes[0]!.order, 1]]);
});

test('a whole order made with buttons never asks the model', async t => {
  let asked = 0;
  const counted: Provider = { ...testProvider, propose(...args) { asked++; return testProvider.propose(...args); } };
  const { app } = await open(t, { provider: counted });
  const { dishes } = await app.search();
  const { dishes: [dish, other] } = await app.call<Laid>('menu/' + dishes[0]!.kitchen_id);
  await app.order(dish!.id, 1);
  await app.order(other!.id, 1);
  await app.order(dish!.id, 3);
  const { order } = await app.place((await app.review({ price: 5000 })).review);
  assert.equal((await app.call<Receipt[]>('orders'))[0]!.id, order);
  await app.call('cancel', { order });
  await app.call('stop', {});
  assert.equal(asked, 0);
});
