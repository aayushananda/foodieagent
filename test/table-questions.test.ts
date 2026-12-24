import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { offlinePlanner } from '../scripts/offline-planner.ts';
import { testProvider } from '../scripts/test-provider.ts';
import { Problem } from '../src/errors.ts';
import { turnRow } from '../src/genie/metrics.ts';
import type { Provider } from '../src/genie/provider.ts';
import type { Laid } from '../src/table/lay.ts';
import type { Limits } from '../src/table/shapes.ts';
import { nothing, open, six } from './table-helpers.ts';

type App = Awaited<ReturnType<typeof open>>['app'];
type On = { limits: Limits; topic: object; kitchen: string | null; screenDishIds: string[] };
/** Asks about a table, and reports whether any step would have brought other dishes. */
async function about(app: App, table: On, text: string) {
  const { events, answer } = await app.ask(text, table);
  const steps = events.filter(e => e.name === 'step').map(e => e.data);
  assert.ok(steps.length, text);
  return { ...answer, brings: steps.some(step => /search_restaurants|get_menu/.test(step.tool) && !step.lookup) };
}
/** Everything on the table and around it is as it was, and so is the page they are on. */
async function changesNothing(app: App, table: On, text: string) {
  const { brings, lead, table: laid, failure, limits, topic, kitchen, cart, says } = await about(app, table, text);
  assert.deepEqual({ brings, lead, laid, failure, limits, topic, kitchen, lines: cart.lines },
    { brings: false, lead: null, laid: null, failure: null, limits: table.limits, topic: table.topic, kitchen: table.kitchen, lines: [] }, text);
  assert.ok(says, text);
  return says;
}
/** Notes what the model is asked, and leaves the thinking to the offline planner. */
function overheard(t: TestContext, planner: Partial<Provider> = {}) {
  const heard: { message: string; talk?: string[][]; last?: { with?: string[] } }[] = [];
  const provider: Provider = { ...offlinePlanner, ...planner, propose(request, owner) {
    heard.push(JSON.parse(request.intent));
    return (planner.propose ?? offlinePlanner.propose)(request, owner);
  } };
  return { heard, start: () => open(t, { provider }) };
}

test('a question to the planner leaves the dishes, the limits and the page as they are', async t => {
  const { app } = await open(t, { provider: offlinePlanner });
  const first = (await app.ask('find something spicy under 300', { fresh: true })).answer;
  assert.deepEqual([first.lead, first.limits], ['results', { ...nothing, price: 299, taste: 'spicy' }]);
  const table: On = { limits: first.limits, topic: first.topic, kitchen: null, screenDishIds: six(first.table!).map(d => d.id) };
  assert.match(await changesNothing(app, table, 'when do the kitchens open tomorrow?'), /opens tomorrow at 10:00/);
  const [, second] = six(first.table!);
  assert.equal(await changesNothing(app, table, 'what does the second one cost?'), `${second!.name} costs ₹${second!.price}.`);
  await changesNothing(app, table, 'which allergens are on the label of the second one?');
  await changesNothing(app, table, 'hello');
  // A search is still a search.
  const again = await about(app, table, 'find lunch under 200');
  assert.deepEqual([again.brings, again.lead, again.limits.price, six(again.table!).length], [true, 'results', 199, 6]);

  // "Start over" is a command. It needs no planner, and nothing they asked for before still counts.
  const fresh = await about(app, { ...table, limits: { ...table.limits, avoid: ['soy'] } }, 'start over');
  assert.deepEqual([fresh.lead, fresh.limits, fresh.topic, six(fresh.table!).length], ['results', { ...nothing, avoid: ['soy'] }, {}, 6]);

  // With an order on its way, only words about that order lead to it.
  const bill = (await app.ask('add the second one', table)).answer;
  assert.deepEqual([bill.lead, bill.cart.lines.map(l => l.dish.id)], ['bill', [second!.id]]);
  const placed = (await app.ask('yes', table)).answer;
  assert.deepEqual([placed.lead, placed.orders.length], ['tracking', 1]);
  const after = { ...table, limits: placed.limits };
  await changesNothing(app, after, 'hello');
  await changesNothing(app, after, 'what does the first one cost?');
  const where = (await app.ask('track my order', after)).answer;
  assert.deepEqual([where.lead, where.order, where.table], ['tracking', placed.order, null]);
  const sure = (await app.ask('cancel my order', after)).answer;
  assert.deepEqual([sure.lead, sure.order, sure.orders[0]!.status], ['tracking', placed.order, 'PLACED']);
  assert.equal((await app.ask('yes', after)).answer.orders[0]!.status, 'CANCELLED');
});

test('while a menu is open, a question keeps it open, and a yes still counts', async t => {
  const { heard, start } = overheard(t);
  const { app } = await start();
  const menu = await app.call<Laid>('menu/R001');
  const table: On = { limits: nothing, topic: {}, kitchen: 'R001', screenDishIds: six(menu).map(d => d.id) };
  await changesNothing(app, table, 'what does the first one cost?');
  // A price needs no planner. For anything else, it knows whose menu it is, and what was said before.
  assert.equal(heard.length, 0);
  await changesNothing(app, table, 'hello');
  assert.equal(heard.length, 0);
  await changesNothing(app, table, 'which of them goes with a rainy evening?');
  assert.deepEqual([heard.at(-1)!.last, heard.at(-1)!.talk!.map(([you]) => you)], [{ with: [menu.kitchen!.name] }, ['what does the first one cost?', 'hello']]);
  const bill = await about(app, table, 'put the first one in my basket');
  assert.deepEqual([bill.brings, bill.lead, bill.kitchen, bill.cart.lines.length], [false, 'bill', 'R001', 1]);
  assert.match(bill.says, /Say yes to place it/);
  assert.deepEqual((await app.ask('yes', table)).answer.orders.map(o => o.lines[0]!.dish.id), [table.screenDishIds[0]]);
  // From the opening, what was said before no longer counts.
  await app.ask('what goes with a rainy evening?', { fresh: true });
  assert.deepEqual([heard.at(-1)!.talk, heard.at(-1)!.last], [undefined, undefined]);
});

test('without the planner, a question about a label leaves everything as it is too', async t => {
  const { app } = await open(t, { provider: testProvider });
  const { dishes } = await app.search();
  const table: On = { limits: nothing, topic: {}, kitchen: null, screenDishIds: six({ dishes } as Laid).map(d => d.id) };
  assert.match(await changesNothing(app, table, 'does the second one contain dairy?'), /label .*dairy|dairy .*label/);
  // It isn't one of the dishes on the table, so its own label is looked up.
  assert.equal(await changesNothing(app, table, 'does rasmalai contain dairy?'), 'Rasmalai has dairy on its label.');
  await changesNothing(app, table, 'what can you do');
  const found = await about(app, table, 'find something sweet');
  assert.deepEqual([found.brings, found.lead, found.limits.taste], [true, 'results', 'sweet']);
});

test("when the planner has used up its day, Genie says so and doesn't guess, and everything exact goes on", async t => {
  const { start } = overheard(t, { async propose() { throw new Problem('GENIE_DAILY', 'Genie has reached its limit for today.', 429); } });
  const { app } = await start();
  const cannot = "Genie can't chat right now. Try a dish name, or use the limits above.";
  const lost = (await app.ask('find something spicy under 300', { fresh: true })).answer;
  assert.deepEqual([lost.says, lost.failure, lost.lead, lost.table, lost.limits], [cannot, 'used-up', null, null, nothing]);
  const found = (await app.ask('spicy paneer', { fresh: true })).answer;
  assert.deepEqual([found.failure, found.lead, found.limits, found.topic], [null, 'results', { ...nothing, taste: 'spicy' }, { with: ['paneer'] }]);
  const dishes = six(found.table!);
  assert.ok(dishes.length === 6 && dishes.every(d => d.spice >= 3 && /paneer/i.test(d.name)));
  const table: On = { limits: found.limits, topic: found.topic, kitchen: null, screenDishIds: dishes.map(d => d.id) };
  // A price is on the menu, so that needs no planner.
  await changesNothing(app, table, 'what does the second one cost?');
  for (const text of ['put a nice one of these in my basket', 'any vegetarian advice for me?']) {
    const { says, failure, lead, table: laid, limits, cart } = (await app.ask(text, table)).answer;
    assert.deepEqual([says, failure, lead, laid, limits, cart.lines], [cannot, 'used-up', null, null, table.limits, []], text);
  }
  // An allergy counts all the same, because it needs no model.
  const told = (await app.ask("I'm allergic to dairy", table)).answer;
  assert.deepEqual([told.failure, told.limits], [null, { ...table.limits, avoid: ['dairy'] }]);
  const late = (await app.ask('I have trouble with wheat, my stomach is allergic', table)).answer;
  assert.deepEqual(late.limits.avoid, ['gluten']);
  const bill = (await app.ask('add the first one', table)).answer;
  assert.deepEqual([bill.failure, bill.lead, bill.cart.lines.map(l => l.dish.id)], [null, 'bill', [dishes[0]!.id]]);
});

test('all questions share the spare attempts that Genie allows itself', async t => {
  let calls = 0;
  const { start } = overheard(t, { async propose() { calls++; return { name: 'nonsense', args: {} }; } });
  const { app } = await start();
  // Genie may ask its model three times in two turns. A turn that got no usable answer asks what they mean.
  for (const [text, most] of [['surprise me', 2], ['surprise me again', 3], ['and again', 5]] as const) {
    const { says, failure, lead, table } = (await app.ask(text)).answer;
    assert.deepEqual([calls, says, failure, lead, table], [most, 'Which dish should I look for? You can also name a price or a time.', null, null, null]);
  }
});

test('questions are counted in the same log as before, without a word of what was said', async t => {
  const folder = await mkdtemp('.local/table-log-');
  const prior = process.env.GENIE_TURN_LOG;
  process.env.GENIE_TURN_LOG = folder + '/turns.jsonl';
  t.after(async () => {
    if (prior === undefined) delete process.env.GENIE_TURN_LOG;
    else process.env.GENIE_TURN_LOG = prior;
    await rm(folder, { recursive: true });
  });
  const { app } = await open(t, { provider: offlinePlanner });
  await app.ask('find something spicy under 300', { fresh: true });
  const log = await readFile(process.env.GENIE_TURN_LOG, 'utf8');
  const [row, ...rest] = log.trim().split('\n').map(line => turnRow.parse(JSON.parse(line)));
  // The last one is Genie's own summary at the end of every turn.
  assert.deepEqual([row!.kind, row!.requests, row!.tools, rest], ['search', 1, ['view_cart','search_restaurants','view_cart'], []]);
  assert.ok(row!.firstMs !== null && row!.input > 0 && !log.includes('spicy'));
});
