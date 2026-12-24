import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  allergensFrom, arrange, arrives, basketFrom, changed, dishFrom, FAILED, limitsFrom, limitsTo, NO_CAP, orderFrom, plain, refusal,
  saidBy, savedFrom, savedTo, searchSteps, turnFrom, UNLISTED, type TableDish,
} from '../web/src/twiggy/convert.ts';
import type { Answer, Laid, Receipt, Tray } from '../web/src/twiggy/api.ts';
import { mustGo, NONE } from '../web/src/table/lib/limits.ts';

type Plate = Laid['dishes'][number];
const plate = (id: string, more: Partial<Plate> = {}): Plate => ({
  id, name: 'Kadai Paneer (Regular)', kitchen_id: 'R073', kitchen: 'Tadka Cafe 73', cuisine: 'North Indian', price: 272, minutes: 27,
  rating: 4.4, mark: 'veg', spice: 4, jain: false, allergens: ['dairy','tree_nut'], ...more,
});
const receipt = (more: Partial<Receipt> = {}): Receipt => ({
  id: '12ab34cd-0000-4000-8000-00000000f16a', city: 'Mumbai', kitchen_id: 'R073', kitchen: 'Tadka Cafe 73',
  lines: [{ quantity: 2, dish: plate('D1') }], total: 544, minutes: 27, placed_at: '2026-12-21T14:00:00.000Z', status: 'PREPARING',
  can_cancel: false, review: 'r1', ...more,
});
const tray = (lines: Tray['lines'], more: Partial<Tray> = {}): Tray => ({
  id: 'c1', number: '8F16', revision: 3, profile_revision: 1, kitchen_id: 'R073', kitchen: 'Tadka Cafe 73', lines,
  total: lines.reduce((sum, l) => sum + l.dish.price * l.quantity, 0), minutes: 27, at: '2026-12-21T14:00:00.000Z', ...more,
});

test('a dish keeps exactly what its label lists, and gets its picture and taste once', () => {
  const dish = dishFrom(plate('D1'));
  assert.deepEqual(dish, {
    id: 'D1', name: 'Kadai Paneer (Regular)', kitchen: 'Tadka Cafe 73', kitchenId: 'R073', price: 272, minutes: 27, rating: 4.4,
    picture: 'paneer', mark: 'veg', taste: ['spicy'], jain: false, allergens: ['dairy','tree nut'],
  });
  assert.deepEqual(dishFrom(plate('D2', { name: 'Gulab Jamun', cuisine: 'Desserts', spice: 0, allergens: [] })).taste, ['sweet']);
  assert.deepEqual(dishFrom(plate('D3', { spice: 2, rating: 0 })).taste, []);
  assert.equal(dishFrom(plate('D3', { rating: 0 })).rating, null);
});

test('limits go to the server and come back the same', () => {
  const l = { price: 300, minutes: 30, taste: 'spicy' as const, diet: 'vegetarian' as const, avoid: ['tree nut', UNLISTED] };
  assert.deepEqual(limitsTo(l).avoid, ['tree_nut','unverified_exclusion']);
  assert.deepEqual(limitsFrom(limitsTo(l)), l);
  assert.deepEqual(allergensFrom(['egg','tree_nut']), ['egg','tree nut']);
  for (const diet of ['any','eggetarian','vegetarian','jain'] as const) for (const price of [null, 450]) {
    const mine = { ...NONE, diet, price, avoid: ['tree nut'] };
    assert.deepEqual(savedFrom(savedTo(mine)), { diet, price, avoid: ['tree nut'] });
  }
  assert.equal(savedTo(NONE).budget, NO_CAP);
  assert.equal(savedFrom({ diet: 'veg', allergens: [], budget: null }).price, null);
});

test('an order is told apart by its city and the end of its id', () => {
  const order = orderFrom(receipt())!;
  assert.deepEqual([order.code, order.number, order.stage, order.total, order.canCancel, order.city, order.review],
    ['BOM F16A', 'F16A', 2, 544, false, 'bom', 'r1']);
  assert.equal(order.arrives, arrives('2026-12-21T14:00:00.000Z', 27));
  assert.equal(orderFrom(receipt({ status: 'CANCELLED' })), null);
  assert.deepEqual(['PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED'].map(status =>
    orderFrom(receipt({ status: status as Receipt['status'] }))!.stage), [0, 1, 2, 3, 4]);
});

test('a bill changes its version with every edit and every change of limits', () => {
  const lines = [{ quantity: 1, dish: plate('D1') }];
  const versions = [tray(lines), tray(lines, { revision: 4 }), tray(lines, { profile_revision: 2 }), tray(lines, { id: 'c2' })]
    .map(t => basketFrom(t)).map(b => [b.id, b.revision, b.profile].join());
  assert.equal(new Set(versions).size, 4);
  const empty = basketFrom(tray([], { minutes: null, kitchen: null, kitchen_id: null }));
  assert.deepEqual([empty.arrives, empty.kitchen, empty.total], ['', '', 0]);
  assert.equal(changed(basketFrom(tray(lines)), basketFrom(tray([{ quantity: 3, dish: plate('D1') }, { quantity: 1, dish: plate('D2', { name: 'Dal' }) }]))),
    '3 Kadai Paneer (Regular), ₹816, 1 Dal, ₹272');
  assert.equal(changed(basketFrom(tray(lines)), empty), 'no Kadai Paneer (Regular)');
});

test('the best fit stands first at each table, and a dish asked for by name before all others', () => {
  const dish = (id: string, minutes: number, price = 100): TableDish => dishFrom(plate(id, { minutes, price }));
  const eight = [40, 20, 30, 10, 50, 60, 5, 15].map((minutes, i) => dish('D' + i, minutes));
  const ids = (list: TableDish[]) => list.map(d => d.id).join(' ');
  assert.equal(ids(arrange(eight, 8, NONE)), 'D3 D1 D2 D0 D4 D5 D6 D7');
  assert.equal(ids(arrange(eight, 8, NONE, 'D5')), 'D5 D3 D1 D2 D0 D4 D6 D7');
  // A whole menu is put in order as one, after the dishes that were asked for.
  assert.equal(ids(arrange(eight, 0, NONE)), 'D6 D3 D7 D1 D2 D0 D4 D5');
  assert.equal(ids(arrange(eight, 1, { ...NONE, minutes: 20 })), 'D6 D3 D7 D1 D2 D0 D4 D5');
});

test("Genie's words never show a raw id, a made-up budget or the wrong number of dishes", () => {
  const orders = [receipt()];
  assert.equal(plain('#12ab34cd · Kadai Paneer — preparing. #99999999 · Dal — delivered.', orders),
    'BOM F16A · Kadai Paneer — preparing. an earlier one · Dal — delivered.');
  assert.equal(plain('Review ₹544 · 27 min. ₹2,14,74,292.47 left. Reply yes to place this order.', []),
    'Review ₹544 · 27 min. Reply yes to place this order.');
  assert.equal(plain('Review ₹544 · 27 min. ₹56 left. Reply yes to place this order.', []), 'Review ₹544 · 27 min. ₹56 left. Reply yes to place this order.');
  // Genie still calls that card by its old name.
  assert.equal(plain('Only Preferences can change your saved allergy.', []), 'Only My limits can change your saved allergy.');
  assert.equal(plain('Search preferences reset.', []), 'Search preferences reset.');
  const answer = { says: 'Here are 3 options. Which would you like?', orders, sets: [], failure: null, table: {} } as unknown as Answer;
  const six = [1, 2, 3, 4, 5, 6].map(n => dishFrom(plate('D' + n, { price: n * 100 })));
  assert.equal(saidBy(answer, six, NONE), 'Here are 6 options. Which would you like?');
  assert.equal(saidBy(answer, six, { ...NONE, price: 400 }), 'Here are 4 options. Which would you like?');
  assert.equal(saidBy({ ...answer, failure: 'used-up', table: null,
    says: 'The model did not respond safely. Check your basket before continuing. I’ll exclude dairy in this chat.' }, [], NONE),
    FAILED['used-up'] + ' I’ll exclude dairy in this chat.');
  // Genie's own apology gives way to the words of the screens. With dishes on the table, the note has those.
  const sorry = 'Genie has reached its limit for today. You can still browse and order from the menu. ';
  assert.equal(saidBy({ ...answer, failure: 'used-up', says: sorry + 'Here are 3 options. Which would you like?' }, six, { ...NONE, price: 400 }),
    'Here are 4 options. Which would you like?');
  for (const words of ['Genie has reached its limit for today. You can still use the menu and basket.', 'Genie is busy right now. Menu aur basket abhi bhi available hain.',
    'I could not complete that request. Check your basket.', '']) {
    assert.equal(saidBy({ ...answer, failure: 'used-up', table: null, says: words }, [], NONE), FAILED['used-up']);
  }
  assert.equal(saidBy({ ...answer, failure: 'paused', table: null, says: 'Genie is busy right now. I’ll exclude dairy here, would you like to save that to your profile?' }, [], NONE),
    FAILED.paused + ' I’ll exclude dairy here, would you like to save that to your profile?');
  assert.match(saidBy({ ...answer, sets: [{ name: '2 × Dosa + 1 × Idli', kitchen: 'Dosa Co 25', total: 300, minutes: 20 }] }, six, NONE),
    /The first is 2 × Dosa \+ 1 × Idli from Dosa Co 25, ₹300, in 20 minutes\.$/);
});

test('each tool becomes one line in plain words, and a look that was repeated is one look', () => {
  const six = [dishFrom(plate('D1')), dishFrom(plate('D2', { price: 500 }))];
  const limits = { ...NONE, price: 300, taste: 'spicy' as const, avoid: ['tree nut', 'soy'] };
  assert.deepEqual(searchSteps({ city: 'Bengaluru', limits: { ...limits, avoid: [] }, topic: { query: 'paneer' }, checked: 500, six }).map(s => [s.title, s.detail]), [
    ['Looked for dishes', 'search_restaurants: Bengaluru, paneer, spicy, up to ₹300'],
    ['Checked 500 dishes, 1 of these fit', 'Every limit has to hold. A dish that breaks one keeps its lid on.'],
  ]);
  const before = basketFrom(tray([]));
  const basket = basketFrom(tray([{ quantity: 2, dish: plate('D1') }]));
  const answer = {
    steps: [['view_cart', true], ['search_restaurants', false], ['search_restaurants', true], ['add_to_cart', true], ['preview_order', true], ['place_order', false]]
      .map(([tool, ok]) => ({ tool, ok })),
    orders: [], order: null, table: { checked: 500 }, topic: {}, cart: tray([{ quantity: 2, dish: plate('D1') }]),
  } as unknown as Answer;
  const turn = turnFrom(answer, 'dosa', 'Here', { id: 't1', city: 'Bengaluru', limits, kitchen: null, six, before, basket });
  assert.deepEqual([turn.you, turn.genie], ['dosa', 'Here']);
  assert.deepEqual(turn.steps.map(s => s.detail), [
    'view_cart: nothing in it yet', 'search_restaurants: Bengaluru, spicy, up to ₹300, no tree nut or soy',
    'Every limit has to hold. A dish that breaks one keeps its lid on.', 'add_to_cart: 2 Kadai Paneer (Regular), ₹544',
    'preview_order: ₹544, arrives ' + basket.arrives, 'place_order: nothing was ordered',
  ]);
  assert.equal(turn.steps.at(-1)!.icon, 'fail');
});

test('the bill names the first dish that has to go, and says why', () => {
  const line = (id: string, more: Partial<Plate> = {}) => ({ dish: dishFrom(plate(id, more)), qty: 1 });
  const why = (lines: ReturnType<typeof line>[], limits: object) => mustGo(lines, { ...NONE, ...limits })?.why ?? null;
  const paneer = line('D1');
  const brownie = line('D2', { name: 'Chocolate Brownie (Special)', mark: 'egg', allergens: ['egg','gluten','dairy'] });
  const chicken = line('D3', { name: 'Hyderabadi Chicken Biryani (Regular)', mark: 'nonveg', allergens: [] });
  assert.equal(why([paneer], { avoid: ['dairy'] }), 'Kadai Paneer has dairy on its label.');
  assert.equal(why([paneer], { avoid: ['tree nut','peanut','dairy'] }), 'Kadai Paneer has dairy and tree nut on its label.');
  assert.equal(why([brownie], { avoid: ['dairy','egg','gluten'] }), 'Chocolate Brownie (Special) has egg, gluten and dairy on its label.');
  assert.equal(why([chicken], { diet: 'eggetarian' }), 'Hyderabadi Chicken Biryani has meat or fish.');
  assert.equal(why([brownie], { diet: 'vegetarian' }), "Chocolate Brownie (Special) isn't vegetarian.");
  assert.equal(why([paneer], { diet: 'jain' }), "Kadai Paneer isn't marked Jain.");
  // One at a time, in the order of the bill.
  assert.equal(mustGo([paneer, chicken, brownie], { ...NONE, diet: 'vegetarian' })!.dish.id, 'D3');
  // Too expensive, too slow or not spicy has another way out. An allergy that no label mentions isn't about one dish.
  assert.equal(why([paneer, chicken, brownie], { price: 1, minutes: 1, taste: 'sweet', avoid: ['peanut', UNLISTED] }), null);
  assert.equal(why([], { diet: 'jain', avoid: ['dairy'] }), null);
});

test('every refusal the server knows has its own plain words', async () => {
  const source = (await Promise.all(['cart','policy','orders','browse','commerce','profile','identity'].map(name => readFile('src/' + name + '.ts', 'utf8')))).join('\n');
  const codes = [...new Set([...source.matchAll(/'([A-Z]+(?:_[A-Z]+)+|BUSY)'/g)].map(m => m[1]!))];
  assert.ok(codes.length > 20);
  for (const code of [...codes, 'SOMETHING_NEW']) {
    for (const words of [refusal(code), refusal(code, { labels: ['tree_nut'], kitchen: 'Tadka Cafe 73', total: 544, cap: 300 })]) {
      assert.match(words, /^[A-Z].*\.$/, code);
      assert.doesNotMatch(words, /_|undefined|null|[A-Z]{3}/, code);
    }
  }
});
