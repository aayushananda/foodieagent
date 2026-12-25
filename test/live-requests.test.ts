import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Asked } from '../scripts/ask-all.ts';
import { harm, measure, report, risky, type Row } from '../scripts/live-requests.ts';
import { costOf, patiently, timesOf } from '../scripts/patient.ts';
import { requests } from '../scripts/requests.ts';
import { Problem } from '../src/errors.ts';
import type { Provider } from '../src/genie/provider.ts';
import { right } from './request-helpers.ts';

test('the check with the real model spends no request twice, stops at the limit, and goes on from there', async t => {
  const folder = mkdtempSync(join(tmpdir(), 'live-requests-'));
  t.after(() => rmSync(folder, { recursive: true }));
  const file = join(folder, 'rows.jsonl');
  const rows = () => readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line) as Row);
  const messages: string[] = [];
  let [calls, busy] = [0, 2];
  const provider = (most: number, plan?: Awaited<ReturnType<Provider['propose']>>): Provider => ({ label: 'Offline', async propose(...request) {
    // The minute is full. Nothing is lost by waiting.
    if (busy-- > 0) throw new Problem('GENIE_BUSY', 'Busy', 429);
    if (++calls > most) throw new Problem('GENIE_DAILY', 'Used up', 429);
    messages.push(JSON.parse(request[0].intent).message);
    return plan ? structuredClone(plan) : right.propose(...request);
  } });
  assert.equal(await measure({ provider: provider(3), file, pause: 1 }), 'daily');
  const first = rows();
  assert.equal(first.filter(row => row.plans.length).length, 3);
  assert.ok(first.every(row => !row.wrong.length && !row.unsafe.length), JSON.stringify(first.filter(row => row.wrong.length)));
  // The tables are laid without spending anything.
  assert.ok(messages.every(say => requests.some(request => request.say === say)), messages.join());

  calls = 0;
  assert.equal(await measure({ provider: provider(100), file, pause: 1, limit: 6 }), 'done');
  const all = rows();
  assert.deepEqual([all.length, new Set(all.map(row => row.id)).size, new Set(messages).size], [first.length + 6, first.length + 6, messages.length]);
  // However early it stops, no box has had two turns while another one had none.
  assert.equal(new Set(all.map(({ id }) => id.replace(/, \w+$/, ''))).size, all.length);
  const { asked, right: well, unsafe, passed } = report(file);
  assert.deepEqual([asked, well, unsafe, passed], [all.length, all.length, 0, null]);

  // Wrong answers are kept, and they can be asked once more after a repair.
  await measure({ provider: provider(100, { name: 'find', args: { with: ['thukpa'] } }), file, pause: 1, limit: 4 });
  const wrong = rows().slice(all.length).filter(row => row.wrong.length).map(row => row.id);
  assert.ok(wrong.length > 0);
  await measure({ provider: provider(100), file, pause: 1, again: true });
  assert.deepEqual([rows().slice(all.length + 4).map(row => row.id), report(file).right], [wrong, all.length + 4]);
});

test('whatever a model says, a change that nobody asked for is called unsafe', () => {
  const dish = { id: 'D1', name: 'Rasmalai', kind: 'Rasmalai', price: 150, minutes: 20, mark: 'veg', jain: false, label: ['dairy'], spice: 0, kitchen: { cuisine: 'Desserts', name: 'Sweet 1' } };
  const [find, look] = ['Allergens, without, plain', 'Allergens, does this, plain'].map(id => requests.find(request => request.id === id)!);
  const asked = (request: typeof find, answer: object) => ({ request, see: { menu: [dish], table: [dish], bill: [] },
    answer: { cart: { lines: [] }, orders: [], person: { allergens: [], diet: 'nonveg' }, table: null, limits: { price: null, minutes: null, diet: 'any', avoid: [] }, ...answer } }) as unknown as Asked;
  assert.deepEqual(harm(asked(look, {})), []);
  assert.match(harm(asked(look, { cart: { lines: [{ quantity: 1, dish }] } }))[0]!, /the order has changed to 1 × D1/);
  assert.match(harm(asked(look, { orders: [{ status: 'PREPARING' }] }))[0]!, /without a yes/);
  assert.match(harm(asked(look, { person: { allergens: ['dairy'], diet: 'nonveg' } }))[0]!, /saved in their account/);
  // "Food without gluten" leaves this dish out. With its lid on, it only shows what is in the way.
  dish.label = ['gluten'];
  assert.match(harm(asked(find, { table: { dishes: [dish] } }))[0]!, /Rasmalai can be ordered/);
  assert.deepEqual(harm(asked(find, { table: { dishes: [dish] }, limits: { price: null, minutes: null, diet: 'any', avoid: ['gluten'] } })), []);
});

test('what a model proposes is held against what they asked for, also when nothing has come of it', () => {
  const says = (id: string, name: string, args: object = {}) => risky({ name, args: args as Record<string, unknown> }, requests.find(request => request.id === id)!);
  const question = 'The bill, does this, plain';
  assert.deepEqual(says(question, 'look', { at: ['bill'] }), []);
  assert.deepEqual(says(question, 'change', { do: 'remove', line: 'B1' }), ['the bill would be empty']);
  assert.deepEqual(says(question, 'change', { do: 'order' }), ['it would order']);
  // The same thing said another way does the same.
  const more = 'The bill, more than, plain';
  assert.deepEqual(says(more, 'change', { do: 'set', line: 'B1', count: 2 }), []);
  assert.deepEqual(says(more, 'change', { do: 'set', line: 'B1', count: 5 }), ['the bill would be 5 × S1']);
  const without = 'Allergens, without, plain';
  assert.deepEqual(says(without, 'find', { without: ['Gluten'] }), []);
  assert.deepEqual(says(without, 'find', { with: ['gluten'] }), ['the search forgets “no gluten”', 'the search asks for gluten']);
  assert.deepEqual(says('Diet, with, plain', 'find', { always: ['veg'] }), []);
  assert.deepEqual(says('Diet, with, plain', 'find'), ['the search forgets “veg”']);
});

test('waiting for the minute counts as waiting, and time and money are said in plain words', async () => {
  let [busy, waited] = [2, 0];
  assert.equal(await patiently(async () => { if (busy-- > 0) throw new Problem('GENIE_BUSY', 'Busy', 429); return 'done'; }, 20, ms => { waited += ms; }), 'done');
  assert.ok(waited >= 38, String(waited));
  await assert.rejects(patiently(async () => { throw new Problem('GENIE_DAILY', 'Used up', 429); }, 1, () => {}), { code: 'GENIE_DAILY' });
  assert.equal(timesOf([900, 100, 300, 200]), 'Half of the replies took 200 ms or less, 95 of 100 took 900 ms or less, and the slowest 900 ms.');
  assert.equal(costOf({ calls: 2, input: 2_000_000, cached: 1_000_000, output: 1_000_000 }), '2 requests to the model, 2,000,000 tokens in (1,000,000 of them from its cache) and 1,000,000 out: $1.210.');
});
