import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Answer } from '../web/src/twiggy/api.ts';
import { receipt, visit } from './web-helpers.ts';

// The Ask Genie slip shows one question and one answer. An answer belongs to what was open when it was asked, so that nobody
// reads the allergens of one dish on the page of another.

type Page = Awaited<ReturnType<typeof visit>>;
const last = <T>(list: T[]) => list.at(-1)!;
const reply = (page: Page, more: Partial<Answer>): Answer => ({
  ...page.me(), says: 'Kadai Paneer has dairy on its label.', asks: [], sets: [], steps: [{ tool: 'get_menu', ok: true }], failure: null, lead: null,
  order: null, sure: false, limits: { price: null, minutes: null, taste: null, diet: 'any', avoid: [] }, topic: {}, kitchen: null, table: null,
  ...more, talk: { version: 1, avoid: [], words: [], ...more.talk },
});
/** Everything on the table, and questions wait for the test to answer them. */
async function everything(t: Parameters<typeof visit>[0], more?: Parameters<typeof visit>[1]) {
  const page = await visit(t, more);
  page.ask('Show everything');
  await page.pass(10);
  page.hold('ask');
  return page;
}
async function answer(page: Page, more: Partial<Answer> = {}) {
  last(page.to('ask')).open().send('answer', reply(page, more));
  await page.pass(10);
}
async function asked(page: Page, words: string, more: Partial<Answer> = {}) {
  page.ask(words);
  await page.pass(10);
  await answer(page, more);
}
/** Newest first, without the first look at everything. */
const belongs = (page: Page) => page.look().turns.map(turn => [turn.you, turn.about]).slice(0, -1);

test('an answer belongs to the dish, the bill or the order that was open, and to nothing else', async t => {
  const page = await everything(t, { orders: [receipt('1', 'PLACED')] });
  await asked(page, 'which one is the quickest?');
  page.openDish('paneer');
  await page.pass(10);
  await asked(page, 'Any nuts in it?');
  assert.equal(last(page.to('ask')).body.openDishId, 'paneer');
  page.openDish('dal');
  await page.pass(10);
  await asked(page, 'Any nuts in it?');
  assert.equal(last(page.to('ask')).body.openDishId, 'dal');
  page.go('bill');
  await page.pass(10);
  await asked(page, 'how long will it take?');
  page.go('tracking');
  await page.pass(10);
  await asked(page, 'where is it?');
  assert.deepEqual(belongs(page), [['where is it?', 'tracking'], ['how long will it take?', 'bill'], ['Any nuts in it?', 'dal'], ['Any nuts in it?', 'paneer'],
    ['which one is the quickest?', '']]);
});

test('an answer that comes late still belongs to the dish it was asked about', async t => {
  const page = await everything(t);
  page.openDish('paneer');
  await page.pass(10);
  page.ask('Any nuts in it?');
  await page.pass(10);
  page.openDish('dal');
  await page.pass(10);
  await answer(page, { says: 'Kadai Paneer has no nuts on its label.' });
  assert.deepEqual(belongs(page), [['Any nuts in it?', 'paneer']]);
});

test('the same question twice gets two answers, and the newest is the one to show', async t => {
  const page = await everything(t);
  page.openDish('paneer');
  await page.pass(10);
  await asked(page, 'Any nuts in it?', { says: 'The first answer.' });
  await asked(page, 'Any nuts in it?', { says: 'The second answer.' });
  const [newest, before] = page.look().turns;
  assert.deepEqual([newest!.genie, before!.genie, newest!.about], ['The second answer.', 'The first answer.', 'paneer']);
  assert.notEqual(newest!.id, before!.id);
});

test("what they said before the page was opened never stands on a dish", async t => {
  const page = await visit(t);
  page.stop();
  page.db.talk = { version: 3, avoid: [], words: [{ you: 'any nuts in it?', genie: 'Butter Chicken has none on its label.' }] } as never;
  const stop = page.start();
  t.after(stop);
  await page.pass(20);
  assert.ok(page.look().turns.length, 'the old words are there');
  assert.deepEqual(page.look().turns.map(turn => turn.about), page.look().turns.map(() => ''));
});
