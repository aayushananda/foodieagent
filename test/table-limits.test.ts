import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Answer } from '../web/src/twiggy/api.ts';
import { NONE, onlyNow } from '../web/src/table/lib/limits.ts';
import { UNLISTED } from '../web/src/twiggy/convert.ts';
import { speech } from '../web/src/twiggy/state.ts';
import { menu, plate, visit } from './web-helpers.ts';

const last = <T>(list: T[]) => list.at(-1)!;
type Page = Awaited<ReturnType<typeof visit>>;
const says = (page: Page) => speech(page.look(), page.look().six);
const names = (page: Page) => page.look().six.map(d => d.id);
async function everything(t: Parameters<typeof visit>[0], more?: Parameters<typeof visit>[1]) {
  const page = await visit(t, more);
  page.ask('Show everything');
  await page.pass(10);
  return page;
}

test('sixty steps of a slider change the lids at once and send one search', async t => {
  const page = await everything(t);
  assert.equal(page.to('search').length, 1);
  for (let i = 0; i < 60; i++) {
    page.setLimit({ price: 400 - i * 5 });
    assert.equal(page.look().limits.price, 400 - i * 5);
    await page.pass(16, 16);
  }
  assert.equal(page.to('search').length, 1);
  await page.pass(283, 283);
  assert.equal(page.to('search').length, 1);
  await page.pass(5, 5);
  assert.equal(page.to('search').length, 2);
  assert.equal(last(page.to('search')).body.limits.price, 105);
  assert.equal(page.to('ask').length, 0);
});

test('when the first search answers after the second one, only the second is shown', async t => {
  const page = await everything(t);
  page.hold('search');
  page.setLimit({ price: 250 });
  await page.pass(300);
  page.setLimit({ price: 100 });
  await page.pass(300);
  const [, first, second] = page.to('search');
  assert.deepEqual([first!.cancelled, second!.cancelled], [true, false]);
  second!.answer(page.laid(menu.filter(d => d.price <= 100)));
  await page.pass(10);
  const shown = names(page);
  assert.ok(shown.length && shown.every(id => ['naan','lassi','jamun'].includes(id)));
  // The late one changes nothing, and nobody hears about it.
  first!.answer(page.laid(menu));
  await page.pass(10);
  assert.deepEqual([names(page), page.look().note, page.look().busy], [shown, null, null]);
});

test('a cancelled request shows no error, whatever takes its place', async t => {
  const page = await everything(t);
  page.hold('search', 'menu');
  page.setLimit({ price: 200 });
  await page.pass(300);
  page.openKitchen('Tadka Cafe 73');
  await page.pass(10);
  page.go('opening');
  await page.pass(5000);
  assert.deepEqual([page.look().note, page.look().busy, page.look().scene], [null, null, 'opening']);
});

test('food only changes under a lid, and dishes that are still right stay where they are', async t => {
  const page = await everything(t);
  const seen: [string | null, string][] = [];
  page.subscribe(() => {
    const { busy, six } = page.look();
    seen.push([busy, six.map(d => d.id).join()]);
  });
  page.setLimit({ price: 100 });
  await page.pass(320, 10);
  // Closed first, with the old food. Then the new food and the open lids together.
  const at = seen.findIndex(([busy]) => busy);
  assert.equal(seen[at]![1], seen[0]![1]);
  assert.deepEqual(seen.slice(at + 1).map(([busy]) => busy), [null]);
  assert.notEqual(last(seen)[1], seen[0]![1]);
  seen.length = 0;
  const before = page.look().six;
  page.setLimit({ price: 120 });
  await page.pass(320, 10);
  assert.equal(page.to('search').length, 3);
  assert.ok(seen.every(([busy]) => !busy));
  assert.ok(page.look().six.every((d, i) => d === before[i]));
});

test('"Show everything" and menus come from memory for a while, and still close the lids first', async t => {
  const page = await everything(t);
  page.openKitchen('Dosa Junction 7');
  assert.equal(page.look().busy, "Reading Dosa Junction 7's menu");
  await page.pass(10);
  assert.deepEqual([page.look().found?.kitchen?.id, page.look().six.every(d => d.kitchenId === 'R2')], ['R2', true]);
  page.openKitchen(null);
  assert.equal(page.look().busy, 'Looking through the kitchens');
  await page.pass(10);
  assert.equal(page.look().found?.kitchen, null);
  page.openKitchen('Dosa Junction 7');
  await page.pass(10);
  assert.deepEqual([page.to('menu/R2').length, page.to('search').length], [1, 1]);
  await page.pass(60_000, 5000);
  page.openKitchen(null);
  await page.pass(10);
  assert.equal(page.to('search').length, 2);
});

test('a menu is put in order here, so a drag inside it asks the server nothing', async t => {
  const page = await everything(t);
  page.openKitchen('Tadka Cafe 73');
  await page.pass(10);
  const sent = page.calls.length;
  page.setLimit({ price: 100 });
  await page.pass(310);
  assert.equal(page.calls.length, sent);
  assert.deepEqual(names(page).length, 4);
  page.setLimit({ taste: 'spicy' });
  await page.pass(310);
  assert.equal(page.calls.length, sent);
});

test('the kitchen on the bill opens by its id, even when another one has the same name', async t => {
  const page = await visit(t);
  page.add({ ...page.dish('dosa'), kitchen: 'Tadka Cafe 73' }, 1);
  await page.pass(10);
  page.openKitchen('Dosa Junction 7');
  await page.pass(10);
  assert.equal(page.look().found?.kitchen?.id, 'R2');
});

test('more dishes are turned over six at a time and fetched when they run out, until there are no more', async t => {
  const page = await visit(t);
  page.hold('search');
  page.ask('Show everything');
  await page.pass(10);
  const dish = (i: number) => plate('d' + i, { name: 'Dish ' + i, minutes: 20 + Math.floor(i / 6) });
  const many = Array.from({ length: 40 }, (_, i) => dish(i));
  last(page.to('search')).answer(page.laid(many.slice(0, 30), { more: true }));
  await page.pass(10);
  const turn = async () => {
    void page.more();
    assert.equal(page.look().busy, 'Getting more dishes');
    await page.pass(10);
    return names(page)[0];
  };
  for (const first of ['d6','d12','d18','d24']) assert.equal(await turn(), first);
  assert.equal(page.to('search').length, 1);
  void page.more();
  await page.pass(10);
  // The server hears which dishes they have seen, so none of them can come twice.
  assert.deepEqual(last(page.to('search')).body.skip, many.slice(0, 30).map(d => d.id));
  last(page.to('search')).answer(page.laid(many.slice(30)));
  await page.pass(10);
  assert.deepEqual([names(page)[0], page.look().found!.dishes.length], ['d30', 40]);
  assert.equal(await turn(), 'd36');
  assert.deepEqual([names(page).length, page.look().found!.more, page.to('search').length], [4, false, 2]);
  page.restart();
  await page.pass(10);
  assert.deepEqual([names(page)[0], page.to('search').length], ['d0', 2]);
});

test('saved limits show at once, are sent once, and go back when they can not be saved', async t => {
  const page = await everything(t);
  const old = page.look().mine;
  page.hold('PATCH');
  page.saveMine({ ...old, price: 200, diet: 'vegetarian', avoid: ['peanut'] });
  assert.deepEqual([page.look().mine.price, page.look().mine.diet], [200, 'vegetarian']);
  page.saveMine(page.look().mine);
  await page.pass(10);
  const saves = page.calls.filter(call => call.method === 'PATCH');
  assert.deepEqual(saves.map(call => call.body), [{ budget: 200, diet: 'veg', allergens: ['peanut'] }]);
  saves[0]!.fail();
  await page.pass(10);
  assert.deepEqual([page.look().mine, page.look().note?.text], [old, "Twiggy can't be reached right now. That wasn't saved."]);
  // Trying again shows it again, and doesn't only save it.
  page.release();
  page.act(page.look().note!.button!.act);
  assert.equal(page.look().mine.price, 200);
  await page.pass(10);
  assert.deepEqual([page.look().mine.price, page.db.person.budget, page.db.person.diet], [200, 200, 'veg']);
});

test('an answer that was found for other limits in the account is never used again', async t => {
  const page = await everything(t);
  assert.ok(page.look().six.some(d => d.price > 100));
  // The page doesn't send these limits with a search, because the server knows them. So this is the same request as before.
  page.saveMine({ ...page.look().mine, price: 100 });
  await page.pass(400, 50);
  assert.equal(page.to('search').length, 2);
  assert.ok(page.look().six.length && page.look().six.every(d => d.price <= 100));
});

test('limits that change on another page count for the words and the dishes as soon as they are back', async t => {
  const page = await everything(t);
  page.hold('ask');
  await asked(page, 'something for dinner', {});
  assert.equal(says(page).says, found);
  // With the bill or a dish in front of them, nothing is looked for. But Genie's words were about the old limits.
  page.openDish('naan');
  page.saveMine({ ...page.look().mine, price: 150 });
  await page.pass(400, 50);
  assert.equal(page.to('search').length, 1);
  assert.equal(says(page).says, 'Three dishes fit. Sweet Lassi gets to you first, in 18 minutes.');
  page.go('results');
  await page.pass(10);
  assert.equal(page.to('search').length, 2);
  assert.ok(page.look().six.length && page.look().six.every(d => d.price <= 150));
  assert.match(says(page).says, /^All three fit\./);
  // Nothing is different the next time, so nobody looks again.
  page.openDish('naan');
  page.go('results');
  await page.pass(400, 50);
  assert.equal(page.to('search').length, 2);
  // A cap that is higher than every price changes nothing Genie has said about these dishes.
  await asked(page, 'and for lunch', {});
  page.saveMine({ ...page.look().mine });
  assert.equal(says(page).says, found);
});

test('the longest wait stays in this browser, and joins every search', async t => {
  const kept = new Map<string, string>();
  Object.assign(globalThis, { localStorage: { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value) } });
  t.after(() => Reflect.deleteProperty(globalThis, 'localStorage'));
  const page = await everything(t);
  page.saveMine({ ...page.look().mine, minutes: 25 });
  await page.pass(310);
  assert.ok(!page.calls.some(call => call.method === 'PATCH'));
  assert.equal(last(page.to('search')).body.limits.minutes, 25);
  assert.equal(page.look().limits.minutes, null);
  assert.deepEqual(JSON.parse(kept.get('twiggy')!).people, { k1: { minutes: 25 } });
  assert.ok(!kept.get('twiggy')!.includes('Sample Street'));
});

test('a bill over their own cap waits for them, and is sent once the cap is raised', async t => {
  const page = await visit(t, { person: { budget: 300 } });
  page.add(page.dish('paneer'), 1);
  await page.pass(10);
  page.setQty('paneer', 2);
  await page.pass(2000);
  assert.deepEqual([page.to('cart', 'POST').length, page.look().bill.total, page.look().bill.state], [1, 544, 'checking']);
  page.hold('PATCH');
  page.loosen('price', 550);
  assert.equal(page.look().mine.price, 550);
  await page.pass(1000);
  // The server has to know about the new cap before it can accept the change.
  assert.equal(page.to('cart', 'POST').length, 1);
  page.release();
  page.reply(page.calls.find(call => call.method === 'PATCH')!);
  await page.pass(10);
  assert.deepEqual([page.to('cart', 'POST').length, page.look().bill.state, page.look().basket.total], [2, 'open', 544]);
});

test('a bill over the limit of this ask is saved, but not looked at until something gives', async t => {
  const page = await everything(t);
  page.setLimit({ price: 300 });
  await page.pass(310);
  page.add(page.dish('paneer'), 2);
  await page.pass(10);
  assert.deepEqual([page.look().basket.total, page.to('review').length], [544, 0]);
  page.setQty('paneer', 1);
  await page.pass(410);
  assert.deepEqual([page.look().bill.state, last(page.to('review')).body.limits.price], ['open', 300]);
});

const found = 'Sweet Lassi gets to you first.';
/** What Genie says when there is no model to ask. */
const cannot = "Genie can't chat right now. Try a dish name, or use the limits above.";
const reply = (page: Page, more: Partial<Answer>): Answer => ({
  ...page.me(), says: found, asks: [], sets: [], steps: [{ tool: 'search_restaurants', ok: true }], failure: null, lead: 'results',
  order: null, sure: false, swap: null, limits: { price: null, minutes: null, taste: null, diet: 'any', avoid: [] }, topic: {}, kitchen: null,
  table: page.laid(menu.slice(0, 6)), ...more, talk: { version: 1, avoid: [], words: [], ...more.talk },
});
async function asked(page: Page, words: string, more: Partial<Answer>) {
  page.ask(words);
  await page.pass(10);
  const stream = last(page.to('ask')).open();
  await page.pass(10);
  stream.send('answer', reply(page, more));
  stream.end();
  await page.pass(10);
}

test('Genie says what it is doing, and everything lands in one step', async t => {
  const page = await visit(t);
  page.hold('ask');
  page.ask('something spicy under 300');
  assert.deepEqual([page.look().scene, page.look().busy, page.look().six.length], ['results','Thinking', 2]);
  page.ask('something spicy under 300');
  await page.pass(10);
  assert.equal(page.to('ask').length, 1);
  assert.deepEqual(page.to('ask')[0]!.body, { text: 'something spicy under 300', fresh: true, seen: 0, topic: {}, kitchen: null, screenDishIds: ['D1815','D0169'],
    limits: { price: null, minutes: null, taste: null, diet: 'any', avoid: [] } });
  const stream = page.to('ask')[0]!.open();
  const seen: unknown[] = [];
  page.subscribe(() => seen.push([page.look().busy, page.look().limits.price, page.look().six.length]));
  stream.send('step', { tool: 'search_restaurants' });
  await page.pass(10);
  stream.send('answer', reply(page, { limits: { price: 300, minutes: null, taste: 'spicy', diet: 'any', avoid: [] } }));
  await page.pass(10);
  assert.deepEqual(seen, [['Looking through the kitchens', null, 2], [null, 300, 6]]);
  assert.deepEqual([says(page).says, page.look().turns[0]!.you], [found, 'something spicy under 300']);
});

/** Asks something while the table is full, and lets the test send what Genie does. */
async function questioned(page: Page, words: string) {
  page.hold('ask');
  page.ask(words);
  await page.pass(10);
  const stream = last(page.to('ask')).open();
  const send = async (name: string, data: object) => { stream.send(name, data); await page.pass(10); };
  return { step: (tool: string | null, lookup?: true) => send('step', { tool, ...(lookup && { lookup }) }), answer: (more: Partial<Answer>) => send('answer', reply(page, more)) };
}
const lids = (page: Page) => [page.look().busy, page.look().looking];
/** Genie's answer to the question that is with the server now. */
async function answered(page: Page, says: string, kitchen: string | null = null) {
  last(page.to('ask')).open().send('answer', reply(page, { says, lead: null, table: null, steps: [], kitchen }));
  await page.pass(10);
}

test('a second message waits for the answer to the first one, and both are answered in order', async t => {
  const page = await everything(t);
  page.hold('ask');
  const sent = () => page.to('ask').map(call => call.body.text);
  page.ask('something spicy under 200');
  await page.pass(3000);
  page.ask('make it veg');
  // Pressing Enter twice asks once.
  page.ask('make it veg');
  page.ask('cheapest first');
  await page.pass(10);
  assert.deepEqual([sent(), page.to('ask')[0]!.cancelled], [['something spicy under 200'], false]);
  await answered(page, 'These are spicy.');
  assert.deepEqual([sent(), says(page).says], [['something spicy under 200', 'make it veg'], 'These are spicy.']);
  await answered(page, 'These are vegetarian.');
  await answered(page, 'The cheapest comes first.');
  assert.deepEqual(sent(), ['something spicy under 200', 'make it veg', 'cheapest first']);
  assert.deepEqual(page.look().turns.map(turn => turn.you).slice(0, 3), ['cheapest first', 'make it veg', 'something spicy under 200']);
  assert.equal(page.look().busy, null);
});

test('whoever does something else in the meantime isn\'t asked about old messages', async t => {
  const page = await everything(t);
  page.hold('ask');
  page.ask('something spicy under 200');
  page.ask('make it veg');
  await page.pass(10);
  page.ask('Show everything');
  await page.pass(300);
  assert.deepEqual([page.to('ask').length, page.look().busy], [1, null]);
});

test('a question shows what Genie does with the lids open, and changes nothing but the words', async t => {
  const page = await everything(t);
  const before = page.look().six;
  page.hold('ask');
  page.ask('when do you open tomorrow');
  // At once, before the server has said anything.
  assert.deepEqual([lids(page), page.look().six], [['Thinking', false], before]);
  await page.pass(10);
  await answered(page, 'At 8:30 am.');
  const seen: unknown[] = [];
  page.subscribe(() => seen.push(lids(page)));
  const genie = await questioned(page, 'does the second one have dairy');
  await genie.step('view_cart');
  await genie.step('search_restaurants', true);
  await genie.step(null);
  await genie.step('get_menu', true);
  await genie.answer({ says: 'Dal Tadka lists none recorded.', lead: null, table: null, steps: [{ tool: 'view_cart', ok: true },
    { tool: 'search_restaurants', ok: true, lookup: true }, { tool: 'get_menu', ok: true, lookup: true }] });
  assert.deepEqual(seen.filter((now, i) => i === 0 || String(now) !== String(seen[i - 1])),
    [['Thinking', false], ['Checking your order', false], ['Thinking', false], [null, false]]);
  assert.ok(page.look().six.every((d, i) => d === before[i]));
  assert.equal(says(page).says, 'Dal Tadka lists none recorded.');
  assert.deepEqual(page.look().turns[0]!.steps.map(step => [step.title, step.detail]), [['Checked your order', 'view_cart: nothing in it yet'],
    ['Checked the kitchens', 'search_restaurants: opening hours and labels in Bengaluru'], ['Read the menu', 'get_menu: the labels of these dishes']]);
  // From the opening nothing has been dealt yet, so there the lids go on with the new page.
  page.go('opening');
  page.ask('something light');
  assert.deepEqual(lids(page), ['Thinking', true]);
});

test('lids go on when a search starts, and the same dishes in the same order only get other words', async t => {
  const page = await everything(t);
  const before = page.look().six;
  const same = page.laid(menu);
  const first = await questioned(page, 'something for dinner');
  await first.step(null);
  assert.deepEqual(lids(page), ['Thinking', false]);
  await first.step('search_restaurants');
  assert.deepEqual(lids(page), ['Looking through the kitchens', true]);
  // Genie thinks once more. The lids don't go up and down while it does.
  await first.step(null);
  assert.deepEqual(lids(page), ['Thinking', true]);
  await first.answer({ says: 'These are good for dinner.', table: same });
  assert.deepEqual([lids(page), says(page).says], [[null, false], 'These are good for dinner.']);
  assert.ok(page.look().six.every((d, i) => d === before[i]));

  // A price that has changed is still a change, but only for that dish.
  const second = await questioned(page, 'something for lunch');
  await second.step('search_restaurants');
  await second.answer({ table: { ...same, dishes: menu.map(d => d.id === 'naan' ? { ...d, price: 65 } : d) } });
  assert.deepEqual(page.look().six.filter((d, i) => d !== before[i]).map(d => [d.id, d.price]), [['naan', 65]]);
  assert.deepEqual(names(page), before.map(d => d.id));
  // Another order is another answer, because "the first one" is a different dish then.
  const third = await questioned(page, 'what about dal');
  await third.step('search_restaurants');
  await third.answer({ table: { ...same, dishes: menu.map(d => d.id === 'dal' ? { ...d, minutes: 10 } : d) } });
  assert.equal(names(page)[0], 'dal');
});

test('words that bring other dishes without a search still shut the lids first', async t => {
  const page = await everything(t);
  const old = names(page).join();
  const genie = await questioned(page, 'start over');
  await genie.step('view_cart');
  const seen: unknown[] = [];
  page.subscribe(() => seen.push([page.look().looking, names(page).join()]));
  await genie.answer({ table: page.laid(menu.slice(4)), steps: [{ tool: 'view_cart', ok: true }] });
  assert.deepEqual(seen, [[true, old], [false, names(page).join()]]);
  assert.notEqual(names(page).join(), old);
});

test('a question waits for the dishes that are on their way, because it is about those', async t => {
  const page = await everything(t);
  page.hold('ask', 'menu', 'search');
  page.openKitchen('Tadka Cafe 73');
  page.ask('does the first one have dairy');
  await page.pass(300);
  assert.deepEqual([page.to('ask').length, lids(page)], [0, ["Reading Tadka Cafe 73's menu", true]]);
  page.reply(page.to('menu/R1')[0]!);
  await page.pass(10);
  assert.deepEqual([last(page.to('ask')).body.kitchen, last(page.to('ask')).body.screenDishIds, lids(page)], ['R1', names(page), ['Thinking', false]]);
  await answered(page, 'It does.', 'R1');
  await questioned(page, 'and the second one').then(genie => genie.answer({ says: 'It does.', lead: null, table: null, steps: [], kitchen: 'R1' }));

  // A limit they have only just moved is looked up first, without waiting for the drag to go quiet.
  page.openKitchen(null);
  await page.pass(10);
  page.reply(last(page.to('search')));
  await page.pass(10);
  const [asked, searched] = [page.to('ask').length, page.to('search').length];
  page.setLimit({ price: 100 });
  page.ask('which one is the quickest');
  await page.pass(10);
  assert.deepEqual([page.to('ask').length, page.to('search').length], [asked, searched + 1]);
  page.reply(last(page.to('search')));
  await page.pass(10);
  assert.deepEqual([page.to('ask').length, last(page.to('ask')).body.limits.price, last(page.to('ask')).body.screenDishIds], [asked + 1, 100, names(page)]);
  // Going somewhere else in the meantime means the question no longer matters.
  page.openKitchen('Dosa Junction 7');
  page.ask('and this one');
  await page.pass(10);
  page.go('opening');
  page.reply(page.to('menu/R2')[0]!);
  await page.pass(1000);
  assert.deepEqual([page.to('ask').length, page.look().scene, lids(page)], [asked + 1, 'opening', [null, false]]);
});

test('an answer in words only leaves the food where it is, and stands alone when there is none', async t => {
  const page = await visit(t);
  page.hold('ask');
  const words = { says: 'I can find food and place orders.', lead: null, table: null, steps: [] };
  await asked(page, 'what can you do', words);
  assert.deepEqual([page.look().six.length, says(page).says], [0, 'I can find food and place orders.']);
  page.go('opening');
  page.ask('Show everything');
  await page.pass(10);
  const before = page.look().six;
  await asked(page, 'thanks', words);
  assert.deepEqual([page.look().six, says(page).says], [before, 'I can find food and place orders.']);
  // Moving a limit by hand is a new question, and the words answer that one.
  page.setLimit({ price: 280 });
  assert.match(says(page).says, /fit/);
});

test('after words that only change a limit, "More dishes" brings dishes that fit it', async t => {
  const page = await everything(t);
  const before = page.look().six;
  const genie = await questioned(page, "I'm allergic to dairy");
  const none = { price: null, minutes: null, taste: null, diet: 'any' as const };
  await genie.answer({ says: "I'll leave out dairy in this chat.", lead: null, table: null, steps: [], limits: { ...none, avoid: ['dairy'] } });
  // The food stays, and the lids say which of it has dairy.
  assert.ok(page.look().six.every((d, i) => d === before[i]));
  assert.deepEqual([page.look().limits.avoid, page.to('search').length], [['dairy'], 1]);
  page.hold('search');
  page.more();
  await page.pass(10);
  assert.deepEqual([last(page.to('search')).body.skip, last(page.to('search')).body.limits.avoid], [before.map(d => d.id), ['dairy']]);
  const fits = menu.filter(d => !d.allergens.includes('dairy') && !before.some(old => old.id === d.id));
  last(page.to('search')).answer(page.laid(fits));
  await page.pass(10);
  assert.deepEqual(names(page).toSorted(), fits.map(d => d.id).toSorted());
  // A question that changes nothing leaves the list alone.
  page.release();
  const list = page.look().found!.dishes;
  await (await questioned(page, 'does the first one have egg')).answer({ says: 'No.', lead: null, table: null, steps: [], limits: { ...none, avoid: ['dairy'] } });
  assert.equal(page.look().found!.dishes, list);
  // Neither does a menu. It is the whole menu, whatever they avoid.
  page.openKitchen('Tadka Cafe 73');
  await page.pass(10);
  const whole = page.look().found!.dishes;
  await (await questioned(page, 'no gluten either')).answer({ says: 'Done.', lead: null, table: null, steps: [], kitchen: 'R1', limits: { ...none, avoid: ['dairy','gluten'] } });
  assert.deepEqual([page.look().found!.dishes === whole, page.look().found!.more], [true, false]);
});

test('a limit that was moved while Genie was thinking still counts, and is looked up afterwards', async t => {
  const page = await everything(t);
  page.hold('ask');
  page.ask('something vegetarian');
  await page.pass(10);
  page.setLimit({ price: 100 });
  await page.pass(1000);
  assert.equal(page.to('search').length, 1);
  const stream = last(page.to('ask')).open();
  stream.send('answer', reply(page, { limits: { price: null, minutes: null, taste: null, diet: 'vegetarian', avoid: [] } }));
  await page.pass(10);
  assert.deepEqual([page.look().limits.price, page.look().limits.diet], [100, 'vegetarian']);
  await page.pass(310);
  assert.deepEqual(last(page.to('search')).body.limits, { price: 100, minutes: null, taste: null, diet: 'vegetarian', avoid: [] });
});

test('a limit that was moved during a question is looked up too, and the answer to the question stays', async t => {
  const page = await everything(t);
  const genie = await questioned(page, 'does the second one have dairy');
  page.setLimit({ price: 200 });
  page.setLimit({ price: 100 });
  await page.pass(1000);
  assert.deepEqual([page.to('search').length, lids(page)], [1, ['Thinking', false]]);
  await genie.answer({ says: 'Dal Tadka lists none recorded.', lead: null, table: null, steps: [] });
  await page.pass(400, 50);
  assert.deepEqual(page.to('search').slice(1).map(call => call.body.limits.price), [100]);
  assert.ok(page.look().six.length && page.look().six.every(d => d.price <= 100));
  assert.equal(says(page).says, 'Dal Tadka lists none recorded.');
  // The conversation keeps the two apart.
  assert.deepEqual(page.look().turns.slice(0, 2).map(turn => [turn.you, /fit/.test(turn.genie)]), [['', true], ['does the second one have dairy', false]]);
  // From here on, moving a limit is a question of its own again.
  page.setLimit({ price: 250 });
  assert.match(says(page).says, /fit/);
  await page.pass(400, 50);
  assert.match(says(page).says, /fit/);
});

test('something new stops Genie, and the order is read again because it may have changed', async t => {
  const page = await everything(t);
  page.hold('ask');
  page.ask('add the first one');
  await page.pass(10);
  page.db.lines = [{ dish: menu[1]!, quantity: 1 }];
  page.db.revision++;
  page.openKitchen('Tadka Cafe 73');
  await page.pass(10);
  assert.equal(last(page.to('ask')).cancelled, true);
  assert.equal(page.to('stop').length, 1);
  assert.deepEqual([page.look().basket.lines.map(l => l.dish.id), page.look().note], [['naan'], null]);
  // Asking again needs no extra call, because the new answer brings the order along.
  page.ask('something light');
  await page.pass(10);
  page.ask('something sweet');
  await page.pass(10);
  assert.deepEqual(page.to('ask').slice(-2).map(call => call.cancelled), [true, false]);
  assert.equal(page.to('stop').length, 1);
});

test('after thirty quiet seconds Genie is stopped, and one press tries again', async t => {
  const page = await everything(t);
  page.hold('ask');
  page.ask('something light');
  await page.pass(30_100, 1000);
  assert.deepEqual([page.look().busy, page.look().note?.text, page.look().note?.button?.label], [null, "Genie didn't answer.", 'Try again']);
  assert.equal(page.look().six.length, 6);
  page.act(page.look().note!.button!.act);
  await page.pass(10);
  assert.deepEqual([page.to('ask').length, page.look().note], [2, null]);
});

test('Genie offers the one thing that helps', async t => {
  const page = await visit(t, { person: { budget: 200 } });
  page.hold('ask');
  const near = page.laid([menu[0]!], { why: { says: 'Nothing fits.', change: { kind: 'price', to: 280 }, instead: null } });
  const none = { price: 500, minutes: null, taste: 'spicy' as const, diet: 'any' as const, avoid: [] };
  await asked(page, 'spicy under 500', { limits: none, table: near, says: 'Nothing fits.' });
  // The smallest change that lets a dish in, although they asked for more. Genie's words already say what the limit is.
  assert.deepEqual([says(page).says, says(page).offer?.label], ['Nothing fits.', 'Raise my cap to ₹280']);
  page.act(says(page).offer!.act);
  assert.deepEqual([page.look().mine.price, says(page).says, page.look().six.length], [280, 'Only Kadai Paneer fits. It takes 27 minutes.', 1]);
  await asked(page, 'no peanuts please', { limits: { ...none, price: null, taste: null, avoid: ['peanut'] }, talk: { version: 2, avoid: ['peanut'], words: [] } });
  assert.equal(says(page).offer?.label, 'Always avoid peanut');
  page.act(says(page).offer!.act);
  await page.pass(10);
  assert.deepEqual([page.db.person.allergens, says(page).offer], [['peanut'], null]);
  await asked(page, 'no kiwi', { limits: { ...none, price: null, taste: null, avoid: ['peanut','unverified_exclusion'] } });
  assert.equal(says(page).offer?.label, 'That was a mistake');
  page.act(says(page).offer!.act);
  assert.deepEqual(page.look().limits.avoid, ['peanut']);
  assert.ok(!page.look().limits.avoid.includes(UNLISTED));
});

test('"Always avoid" says what it has saved, and can take it back', async t => {
  const page = await everything(t);
  page.hold('ask');
  await asked(page, 'no peanuts or dairy please', { limits: { ...NONE, avoid: ['dairy', 'peanut'] }, talk: { version: 2, avoid: ['dairy', 'peanut'], words: [] } });
  assert.deepEqual([page.look().mine.avoid, page.db.person.allergens, onlyNow(page.look().limits, page.look().mine).map(now => now.label)],
    [[], [], ['No dairy', 'No peanut']], 'what is only said is only for now');
  const { offer } = says(page);
  assert.equal(offer?.label, 'Always avoid dairy and peanut');
  const [table, words, searches] = [names(page), says(page).says, page.to('search').length];
  page.act(offer!.act);
  await page.pass(1000);
  assert.deepEqual([names(page), says(page).says, page.to('search').length], [table, words, searches], 'nothing about the table has changed');
  assert.deepEqual([page.db.person.allergens, page.look().note?.text, page.look().note?.button?.label], [['dairy', 'peanut'], 'Saved in My limits: no dairy or peanut.', 'Undo']);
  assert.deepEqual(onlyNow(page.look().limits, page.look().mine), []);
  page.act(page.look().note!.button!.act);
  await page.pass(10);
  // It still counts for this chat, as they said.
  assert.deepEqual([page.db.person.allergens, page.look().note, page.look().limits.avoid], [[], null, ['dairy', 'peanut']]);
  assert.deepEqual(onlyNow(page.look().limits, page.look().mine).map(now => now.label), ['No dairy', 'No peanut']);
});

test('what they take off by hand is told to Genie, one thing after the other, and before the next question', async t => {
  const page = await everything(t);
  page.hold('ask', 'avoid');
  await asked(page, 'no peanuts or dairy please', { limits: { ...NONE, avoid: ['dairy', 'peanut'] }, talk: { version: 2, avoid: ['dairy', 'peanut'], words: [] } });
  page.setLimit(onlyNow(page.look().limits, page.look().mine)[0]!.without);
  page.setLimit(onlyNow(page.look().limits, page.look().mine)[0]!.without);
  page.ask('something light');
  await page.pass(10);
  // Only the first is on its way, with everything that has changed by now.
  assert.deepEqual([page.to('avoid').map(call => call.body), page.to('ask').length], [[{ avoid: [], seen: 2 }], 1]);
  page.to('avoid')[0]!.answer({ version: 3, avoid: [], words: [] });
  await page.pass(10);
  assert.deepEqual(page.to('avoid').map(call => call.body), [{ avoid: [], seen: 2 }]);
  assert.deepEqual([page.to('ask').length, page.to('ask')[1]!.body.seen, page.to('ask')[1]!.body.limits.avoid], [2, 3, []]);
  assert.deepEqual(page.db.person.allergens, [], 'and nothing of this is in their account');
});

test('with Genie away, the buttons still do everything', async t => {
  const page = await visit(t);
  page.hold('ask');
  await asked(page, 'something spicy', { says: cannot, failure: 'off', lead: null, table: null, steps: [] });
  assert.deepEqual([page.look().six.length, says(page).says, page.look().note], [0, cannot, null]);
  page.ask('Show everything');
  await page.pass(10);
  const words = says(page).says;
  // The food that is there keeps its own words.
  await asked(page, 'something spicy', { says: cannot, failure: 'used-up', lead: null, table: null, steps: [] });
  assert.deepEqual([says(page).says, page.look().six.length, page.look().note?.text], [words, 6, cannot]);
});

test("when Genie can't chat, a note says so until they do something else, and a dish name and the limits go on as before", async t => {
  const page = await everything(t);
  const words = says(page).says;
  page.hold('ask');
  await asked(page, 'something spicy', { says: cannot, failure: 'used-up', lead: null, table: null, steps: [] });
  assert.deepEqual([page.look().six.length, says(page).says, page.look().note?.text, page.look().note?.button], [6, words, cannot, undefined]);
  assert.equal(page.look().turns[0]!.genie, cannot);
  await asked(page, 'sweet lassi', { says: found });
  assert.deepEqual([page.look().six.length, page.look().note], [6, null]);
  page.setLimit({ price: 100 });
  await page.pass(400, 50);
  assert.ok(page.look().six.every(d => d.price <= 100));
  assert.equal(page.look().note, null);
});

test('a note about a question goes away with the next one, and never comes twice', async t => {
  const page = await everything(t);
  page.hold('ask');
  const silent = { says: cannot, failure: 'silent' as const, lead: null, table: null, steps: [] };
  await asked(page, 'does the second one have dairy', { ...silent });
  assert.deepEqual([page.look().note?.text, page.look().note?.button?.label], [cannot, 'Try again']);
  // A new question. What was said about the old one no longer matters.
  const genie = await questioned(page, 'and the first one');
  assert.equal(page.look().note, null);
  await genie.answer({ says: 'Kadai Paneer lists dairy.', lead: null, table: null, steps: [] });
  assert.equal(page.look().note, null);
  // The same goes for looking around by hand, and for the start.
  await asked(page, 'what about the third', { ...silent, failure: 'used-up' });
  assert.equal(page.look().note?.tone, 'problem');
  page.openKitchen('Tadka Cafe 73');
  assert.equal(page.look().note, null);
  await page.pass(10);
  await asked(page, 'and now', { ...silent, failure: 'used-up' });
  page.go('opening');
  assert.equal(page.look().note, null);
  await asked(page, 'hello', { ...silent, failure: 'used-up' });
  assert.deepEqual([page.look().note, says(page).says], [null, cannot]);
  // Something about their account isn't about a question, so it stays.
  page.hold('PATCH');
  page.saveMine({ ...page.look().mine, price: 200 });
  await page.pass(10);
  page.calls.find(call => call.method === 'PATCH')!.fail();
  await page.pass(400, 50);
  assert.equal(page.look().note?.text, "Twiggy can't be reached right now. That wasn't saved.");
  await asked(page, 'hello again', { says: 'Hello.', lead: null, table: null, steps: [] });
  assert.equal(page.look().note?.text, "Twiggy can't be reached right now. That wasn't saved.");
  page.release();
  page.act(page.look().note!.button!.act);
  await page.pass(400, 50);
  assert.deepEqual([page.look().mine.price, page.db.person.budget, page.look().note], [200, 200, null]);
});

test('at night it says when the kitchens open', async t => {
  const page = await visit(t);
  page.hold('search');
  page.ask('Show everything');
  await page.pass(10);
  last(page.to('search')).answer(page.laid(menu.slice(0, 6), { closed: true, opens: '2026-12-22T04:30:00.000Z' }));
  await page.pass(10);
  assert.equal(says(page).says, 'Every kitchen in Bengaluru is closed right now. You can look around, and order from 10:00 am.');
});
