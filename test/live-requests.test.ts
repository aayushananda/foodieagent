import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Asked } from '../scripts/ask-all.ts';
import { harm, measure, report, type Row } from '../scripts/live-requests.ts';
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
