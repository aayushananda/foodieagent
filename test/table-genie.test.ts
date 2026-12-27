import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testProvider } from '../scripts/test-provider.ts';
import { Problem } from '../src/errors.ts';
import { disabled, type Provider } from '../src/genie/provider.ts';
import type { Laid } from '../src/table/lay.ts';
import type { Limits, Talk, Tray } from '../src/table/shapes.ts';
import { evening, nothing, open, page, six, type Me } from './table-helpers.ts';

test('Genie answers about the dishes and limits that are on the table, and says where to go next', async t => {
  let asked = 0;
  const counted: Provider = { ...testProvider, propose(...args) { asked++; return testProvider.propose(...args); } };
  const { app } = await open(t, { provider: counted });
  const { events, answer } = await app.ask('something spicy under 300 without dairy', { fresh: true });
  assert.deepEqual([...new Set(events.map(e => e.name))], ['step', 'answer']);
  assert.deepEqual(events.filter(e => e.name === 'step').map(e => e.data.tool), ['view_cart', null, 'search_restaurants']);
  assert.deepEqual(answer.steps, [{ tool: 'view_cart', ok: true }, { tool: 'search_restaurants', ok: true }]);
  // "Under 300" isn't "up to 300".
  assert.deepEqual([answer.lead, answer.limits], ['results', { price: 299, minutes: null, taste: 'spicy', diet: 'any', avoid: ['dairy'] }]);
  assert.ok(six(answer.table!).every(d => d.price <= 300 && d.spice >= 3 && !d.allergens.includes('dairy')));

  // They turn the budget down by hand and see other dishes. "The second one" is the second one they see.
  const limits = { ...answer.limits, price: 200 };
  const table = six(await app.search(limits));
  const shown = [table[1]!, table[0]!, ...table.slice(2)].map(d => d.id);
  const added = (await app.ask('add the second one', { limits, topic: answer.topic, screenDishIds: shown })).answer;
  assert.deepEqual([added.lead, added.cart.lines.map(l => [l.dish.id, l.quantity])], ['bill', [[table[0]!.id, 1]]]);
  assert.equal(added.limits.price, 200);
  assert.match(added.says, /Say yes to place it/);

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

test('"cancel my order" leads to an order only when there is a yes or no to ask about it', async t => {
  let now = evening;
  const { app } = await open(t, { clock: () => new Date(now) });
  const { dishes } = await app.search();
  const place = async (dish: string) => {
    await app.order(dish, 1, { swap: true });
    return (await app.place((await app.review()).review)).order;
  };
  const first = await place(dishes[0]!.id);
  now += 20_000;
  const second = await place(dishes[1]!.id);

  // With two, Genie asks which one, and the page they are on stays.
  const which = (await app.ask('cancel my order')).answer;
  assert.deepEqual([which.lead, which.order, which.sure, which.asks.length], [null, null, false, 2]);
  assert.match(which.says, /^You have 2 orders on the way: .* Which one should I cancel\?$/);
  assert.ok(which.orders.every(o => o.can_cancel));

  // Each answer names one order, and its own page asks before anything is cancelled.
  const mine = which.asks.find(label => label.startsWith(dishes[1]!.name))!;
  const sure = (await app.ask(mine)).answer;
  assert.deepEqual([sure.lead, sure.order, sure.sure, sure.orders.every(o => o.can_cancel)], ['tracking', second, true, true]);
  assert.match(sure.says, /^Shall I cancel /);
  const gone = (await app.ask('yes')).answer;
  assert.deepEqual([gone.sure, ...[first, second].map(id => gone.orders.find(o => o.id === id)!.status === 'CANCELLED')], [false, false, true]);

  // Once the kitchen has started, there is nothing to press. The answer is only words.
  now += 6 * 60_000;
  const late = (await app.ask('cancel my order')).answer;
  assert.deepEqual([late.lead, late.sure, late.asks], [null, false, []]);
  assert.match(late.says, /has already started on .*, so I can't cancel it any more\.$/);
  // Asking where it is still leads there, without a question about cancelling.
  const where = (await app.ask('where is my order')).answer;
  assert.deepEqual([where.lead, where.order, where.sure], ['tracking', first, false]);
});

test('with several orders, Genie only asks about the ones that can still be cancelled', async t => {
  let now = evening;
  const { app } = await open(t, { clock: () => new Date(now) });
  const { dishes } = await app.search();
  const place = async (i: number) => {
    await app.order(dishes[i]!.id, 1, { swap: true });
    return (await app.place((await app.review()).review)).order;
  };
  const old = [await place(0), await place(1)];
  now += 6 * 60_000;
  // Both kitchens are cooking. There is nothing to choose and nothing to press.
  const late = (await app.ask('cancel my order')).answer;
  assert.match(late.says, /^The kitchens have already started on .+ and .+, so I can't cancel them any more\.$/);
  assert.deepEqual([late.asks, late.lead, late.sure], [[], null, false]);
  // Of three, one can still be cancelled. Genie asks whether they mean that one, and then whether to cancel it.
  const fresh = await place(2);
  const one = (await app.ask('cancel my order')).answer;
  assert.match(one.says, /^It's too late to cancel .+ and .+\. Do you mean .+\?$/);
  const name = dishes[2]!.name.replace(/ \([^)]*\)$/, '');
  assert.ok(one.says.split('Do you mean')[1]!.includes(name));
  assert.deepEqual([one.asks.length, one.lead, one.sure], [1, null, false]);
  const sure = (await app.ask('yes')).answer;
  assert.match(sure.says, /^Shall I cancel .+ for ₹\d+\?/);
  assert.deepEqual([sure.lead, sure.order, sure.sure], ['tracking', fresh, true]);
  assert.ok(sure.orders.every(o => o.status !== 'CANCELLED'), 'the first yes only says which one');
  // Of four, two can be.
  await app.ask('no');
  await place(3);
  const two = (await app.ask('cancel my order')).answer;
  assert.match(two.says, /^You have 2 orders that I can still cancel: .+ and .+\. Which one should I cancel\?$/);
  assert.equal(two.asks.length, 2);
  await app.ask('no');
  await app.ask('cancel my order');
  const { orders } = (await app.ask(two.asks.find(label => label.startsWith(name))!)).answer;
  assert.ok(orders.every(o => o.status !== 'CANCELLED'), 'choosing one is not a yes yet');
  const done = (await app.ask('yes')).answer.orders;
  assert.deepEqual(done.filter(o => o.status === 'CANCELLED').map(o => o.id), [fresh]);
  assert.ok(old.every(id => done.find(o => o.id === id)!.status !== 'CANCELLED'));
});

test('a kitchen by name, a dish that fits nothing, more of the same, and two dishes at once', async t => {
  const { app } = await open(t);
  const place = (await app.ask('paneer from Tadka Cafe 73', { fresh: true })).answer;
  assert.deepEqual([place.lead, place.table?.kitchen?.name, place.kitchen], ['results', 'Tadka Cafe 73', place.table?.kitchen?.id]);
  // A menu comes whole. The page shows what they asked for from it.
  assert.deepEqual([place.table!.dishes.length, place.topic], [25, { with: ['paneer'] }]);
  assert.match(place.table!.dishes[0]!.name, /paneer/i);

  const none = (await app.ask('kadai paneer under 50', { fresh: true })).answer;
  assert.equal(none.lead, 'results');
  assert.ok(none.table!.dishes.length && none.table!.dishes.every(d => /^Kadai Paneer/.test(d.name)));
  const cheapest = Math.min(...none.table!.dishes.map(d => d.price));
  assert.equal(none.says, `The cheapest kadai paneer that's open now costs ₹${cheapest}, and you want to pay less than ₹50.`);
  assert.deepEqual([none.table!.why!.says, none.limits.price, none.topic], [none.says, 49, { with: ['kadai paneer'] }]);

  const first = (await app.ask('something spicy', { fresh: true })).answer;
  const shown = six(first.table!).map(d => d.id);
  const more = (await app.ask('show more', { limits: first.limits, topic: first.topic, screenDishIds: shown })).answer;
  assert.equal(more.lead, 'results');
  assert.ok(six(more.table!).every(d => !shown.includes(d.id) && d.spice >= 3));

  const both = (await app.ask('2 dosas and 1 gulab jamun', { fresh: true })).answer;
  assert.match(both.says, /one kitchen/);
  const pair = (await app.ask('2 gulab jamun and 1 rasmalai', { fresh: true })).answer;
  assert.ok(pair.sets.length > 0, pair.says);
  const bill = (await app.ask('add the first one', { limits: pair.limits, topic: pair.topic, screenDishIds: six(pair.table!).map(d => d.id) })).answer;
  assert.deepEqual([bill.lead, bill.cart.total, bill.cart.lines.length], ['bill', pair.sets[0]!.total, 2]);
  const reset = (await app.ask('start over', { limits: { ...first.limits, avoid: ['soy'] }, topic: first.topic, screenDishIds: shown })).answer;
  assert.deepEqual([reset.lead, reset.limits, reset.topic], ['results', { ...nothing, avoid: ['soy'] }, {}]);
});

test('a question that Genie adds to an answer keeps the last dishes out of the new ones', async t => {
  const { app } = await open(t);
  // Every gulab jamun has dairy, so these stand there with their lids closed.
  const shut = (await app.ask('gulab jamun without dairy', { fresh: true })).answer;
  const shown = six(shut.table!).map(d => d.id);
  assert.ok(shut.table!.why && six(shut.table!).every(d => d.allergens.includes('dairy')));
  const ids = (laid: Laid | null) => laid!.dishes.map(d => d.id);
  const after = async (text: string, screenDishIds: string[], last = shut) => (await app.ask(text, { limits: last.limits, topic: last.topic, screenDishIds })).answer;
  // "Up to 200" says what the number is, so nobody has to ask.
  const both = await after('something sweet over 100 and up to 200', shown);
  assert.deepEqual([both.asks, both.limits.price, both.topic], [[], 200, { ranges: { total_inr: { over: 100 } } }]);
  const answer = await after('something sweet over 100, around 200', shown);
  // A number that has no clear place is no reason to ask what it was.
  assert.equal(answer.says, "Here's what fits. Which one would you like?");
  assert.deepEqual([answer.asks, answer.topic], [[], { ranges: { total_inr: { over: 100 } } }]);
  // The same dishes in the same order as with nothing on the table before.
  assert.deepEqual(ids(answer.table), ids((await after('something sweet over 100, around 200', [])).table));
  assert.ok(answer.table!.dishes[0]!.price > 100 && !answer.table!.dishes[0]!.allergens.includes('dairy'));
  // They can still say what the number is. That is the price from then on.
  await after('something sweet over 100, around 200', shown);
  const yes = await after('Up to ₹200', six(answer.table!).map(d => d.id), answer);
  assert.deepEqual([yes.limits.price, yes.asks], [200, []]);
  assert.ok(yes.table!.dishes[0]!.price <= 200 && ids(yes.table).join() !== ids(answer.table).join(), yes.says);

  // Nothing fits and Genie asks something as well: the nearest ones stand first, as always.
  const none = await after('something sweet with dairy', shown.toReversed());
  assert.equal(none.asks.length, 2, none.says);
  assert.deepEqual(ids(none.table), ids(await app.search(none.limits, { topic: none.topic })));
});

test('the table has one taste at a time, so a new one replaces the old one', async t => {
  const { app } = await open(t);
  const then = async (text: string, last: { limits: Limits; topic: object }) =>
    (await app.ask(text, { limits: last.limits, topic: last.topic })).answer;
  const hot = (await app.ask('something spicy under 300 without peanut', { fresh: true })).answer;
  const sweet = await then('something sweet', hot);
  // What they want to pay is for the whole order, and what they avoid is for good.
  assert.deepEqual([sweet.limits, sweet.topic], [{ ...nothing, price: 299, taste: 'sweet', avoid: ['peanut'] }, {}]);
  assert.ok(six(sweet.table!).every(d => d.cuisine === 'Desserts' && !d.allergens.includes('peanut')), sweet.says);
  const again = await then('something spicy', sweet);
  assert.deepEqual([again.limits, again.topic], [hot.limits, {}]);
  assert.ok(six(again.table!).every(d => d.spice >= 3 && d.cuisine !== 'Desserts'), again.says);
  // A price that they set by hand on the bar stays for the next wish.
  const byHand = (await app.ask('something spicy', { limits: { ...sweet.limits, price: 250 }, topic: sweet.topic })).answer;
  assert.deepEqual(byHand.limits, { ...sweet.limits, taste: 'spicy', price: 250 });
  // Asked for in one breath, it stays both.
  const both = await then('something sweet and spicy', hot);
  assert.match(both.says, /both sweet and spicy/);
  // Nobody makes that, so the closest are sweets with their lids closed.
  assert.ok(both.table!.dishes.length > 0 && both.table!.dishes.every(d => d.cuisine === 'Desserts' && d.spice < 3), both.says);
  assert.deepEqual([both.limits.taste, both.topic], ['spicy', { cuisine: 'Desserts' }]);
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

test('what they leave out by hand is remembered for this chat, and never saved in their account', async t => {
  const { app, web } = await open(t);
  const account = async () => (await app.start()).me.person;
  const saved = await account();
  assert.deepEqual(saved.allergens, []);
  const heard = async () => (await app.start()).me.talk.avoid;
  const { answer } = await app.ask('something spicy without dairy and peanut', { fresh: true });
  assert.deepEqual(answer.limits.avoid, ['dairy', 'peanut']);
  const other = page(web);
  await other.start();
  // They take dairy away on the page. After a reload it is still gone, and peanut isn't.
  const { version, avoid } = await app.call<Talk>('avoid', { avoid: ['peanut'], seen: answer.talk.version });
  assert.deepEqual([version, avoid, await heard()], [answer.talk.version + 1, ['peanut'], ['peanut']]);
  // The other things they asked for are as they were, so "more" still means the same.
  const more = (await app.ask('show me more', { limits: { ...answer.limits, avoid }, topic: answer.topic, screenDishIds: six(answer.table!).map(d => d.id) })).answer;
  assert.deepEqual([more.limits.taste, more.limits.avoid], ['spicy', ['peanut']]);
  // A window that is behind can add something, but not take away what it hasn't heard of.
  assert.deepEqual((await other.call<Talk>('avoid', { avoid: ['egg'], seen: answer.talk.version })).avoid, ['egg', 'peanut']);
  assert.deepEqual(await heard(), ['egg', 'peanut']);
  assert.deepEqual(await account(), saved);
  // Something no label lists can't be left out, so it blocks every dish until they take it back. A name can't be anything at all.
  assert.deepEqual((await app.call<Talk>('avoid', { avoid: ['unverified_exclusion'], seen: 0 })).avoid, ['egg', 'peanut', 'unverified_exclusion']);
  assert.equal((await web.request('table/avoid', { avoid: 'dairy', seen: 0 })).status, 400);
});

test('a question from before they changed what they leave out can no longer be answered with yes', async t => {
  const { app } = await open(t);
  const { dishes: [dish] } = await app.search({ avoid: ['dairy'] });
  const added = (await app.ask('add the first one', { screenDishIds: [dish!.id] })).answer;
  assert.match(added.says, /Say yes to place it/);
  await app.call('avoid', { avoid: ['dairy'], seen: added.talk.version });
  await app.start();
  const late = (await app.ask('yes', { limits: { ...nothing, avoid: ['dairy'] }, screenDishIds: [dish!.id] })).answer;
  assert.deepEqual([late.orders, late.cart.lines.length], [[], 1]);
});

test('without Genie, or when Genie has said enough today, only words are missing', async t => {
  let error: Error = new Error('timeout');
  const broken: Provider = { label: 'Broken', async propose() { throw error; } };
  const { app } = await open(t, { provider: broken });
  const cannot = "Genie can't chat right now. Try a dish name, or use the limits above.";
  // Without a model nobody guesses what a sentence means. The allergy in it still holds.
  const lost = (await app.ask('something spicy under 300 without dairy', { fresh: true })).answer;
  assert.deepEqual([lost.says, lost.failure, lost.lead, lost.table, lost.limits], [cannot, 'silent', null, null, { ...nothing, avoid: ['dairy'] }]);
  // A dish and what it should be like is exact enough.
  const found = (await app.ask('spicy biryani', { limits: { ...lost.limits, price: 500 } })).answer;
  assert.deepEqual([found.failure, found.lead, found.limits, found.topic], [null, 'results', { ...nothing, price: 500, taste: 'spicy', avoid: ['dairy'] }, { with: ['biryani'] }]);
  const spicy = six(found.table!);
  const say = (text: string) => app.ask(text, { limits: found.limits, topic: found.topic, screenDishIds: spicy.map(d => d.id) }).then(({ answer }) => answer);
  // Anything that leaves room for doubt never touches the order.
  for (const [thrown, failure] of [[error, 'silent'], [new Problem('GENIE_BUSY', 'Genie is busy right now.', 429), 'paused'], [new Problem('GENIE_DAILY', 'Genie has reached its limit for today.', 429), 'used-up']] as const) {
    error = thrown;
    const answer = await say('get me whatever you think is best here');
    assert.deepEqual([answer.says, answer.failure, answer.lead, answer.table, answer.limits, answer.cart.lines], [cannot, failure, null, null, found.limits, []]);
  }
  const added = await say('add the first one');
  assert.deepEqual([added.failure, added.lead, added.cart.lines.length], spicy.length ? [null, 'bill', 1] : [null, null, 0]);

  const off = await open(t, { provider: disabled });
  const dosa = (await off.app.ask('dosa')).answer;
  assert.deepEqual([dosa.lead, dosa.failure, dosa.table!.dishes[0]!.name.includes('Dosa')], ['results', null, true]);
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

  // This one is for the model. Without anything else happening, it adds the dish.
  const adds = 'The first one is a good idea, so put it in';
  const ready = hold();
  const old = app.ask(adds, { screenDishIds: shown });
  await ready;
  held = false;
  const next = (await app.ask('something spicy', { screenDishIds: shown })).answer;
  release();
  assert.equal((await old).problem, 'STALE_TURN');
  assert.deepEqual([next.lead, next.cart.lines], ['results', []]);

  // They leave while Genie is thinking. Stopping also reports what the order looks like now.
  const away = new AbortController();
  const again = hold();
  const left = app.ask(adds, { screenDishIds: shown }, away.signal).catch(() => null);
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
  assert.deepEqual((await app.ask(adds, { screenDishIds: shown })).answer.cart.lines.map(l => l.dish.id), [shown[0]]);
});
