import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  allergensFrom, arrange, arrives, basketFrom, changed, dishFrom, isAsked, limitsFrom, limitsTo, NO_CAP, orderFrom, refusal,
  saidBy, savedFrom, savedTo, searchSteps, turnFrom, UNLISTED, type TableDish,
} from '../web/src/twiggy/convert.ts';
import type { Answer, Laid, Receipt, Topic, Tray } from '../web/src/twiggy/api.ts';
import { mustGo, NONE, reasons } from '../web/src/table/lib/limits.ts';
import { nextOf } from '../web/src/twiggy/state.ts';
import { heading, pieces } from '../web/src/table/lib/words.ts';
import type { Limits } from '../web/src/table/types.ts';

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
    id: 'D1', name: 'Kadai Paneer (Regular)', kitchen: 'Tadka Cafe 73', kitchenId: 'R073', cuisine: 'North Indian', spice: 4, price: 272, minutes: 27, rating: 4.4,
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

test('the best fit stands first at each table, and a whole menu is put in order as one', () => {
  const dish = (id: string, minutes: number, price = 100): TableDish => dishFrom(plate(id, { minutes, price }));
  const eight = [40, 20, 30, 10, 50, 60, 5, 15].map((minutes, i) => dish('D' + i, minutes));
  const ids = (list: TableDish[]) => list.map(d => d.id).join(' ');
  assert.equal(ids(arrange(eight, NONE, false)), 'D3 D1 D2 D0 D4 D5 D6 D7');
  assert.equal(ids(arrange(eight, NONE, true)), 'D6 D3 D7 D1 D2 D0 D4 D5');
  assert.equal(ids(arrange(eight, { ...NONE, minutes: 20 }, true)), 'D6 D3 D7 D1 D2 D0 D4 D5');
});

test('a menu only shows what they asked for, and the heading says what that is', () => {
  const dosa = dishFrom(plate('D1', { name: 'Masala Dosa (Regular)', cuisine: 'South Indian', spice: 2 }));
  const jamun = dishFrom(plate('D2', { name: 'Gulab Jamun', cuisine: 'Desserts', spice: 0 }));
  const kept = (topic: Topic, taste: Limits['taste'] = null) => [dosa, jamun].filter(isAsked(topic, taste)).map(d => d.id).join();
  assert.deepEqual([kept({}), kept({ query: 'dosa' }), kept({ with_any: ['idli', 'gulab jamun'] }), kept({ cuisine: 'Desserts' }), kept({}, 'sweet'), kept({}, 'spicy')],
    ['D1,D2', 'D1', 'D2', 'D2', 'D2', '']);
  assert.deepEqual([kept({ ranges: { spice_level: { at_least: 2 } } }), kept({ ranges: { spice_level: { under: 2 } } }), kept({ parts: [{ name: 'dosa', quantity: 2 }, { name: 'idli', quantity: 1 }] })],
    ['D1', 'D2', 'D1']);
  // What one more dish may cost is a limit. A dish that costs more is there, and its lid says why.
  const price = dosa.price;
  const lid = (topic: Topic) => reasons(dosa, { ...NONE, ...nextOf({ topic, found: null }) }).map(r => r.short).join();
  assert.equal(kept({ ranges: { total_inr: { under: price } }, query: 'dosa' }), 'D1');
  assert.deepEqual([lid({ ranges: { total_inr: { under: price } } }), lid({ ranges: { total_inr: { at_most: price } } }), lid({ ranges: { total_inr: { at_most: price } }, quantity: 2 })], ['₹1 over', '', `₹${price} over`]);
  const says = (topic: Topic) => pieces(heading(NONE, topic)).join(' ');
  assert.deepEqual([says({}), says({ query: 'biryani' }), says({ cuisine: 'Street Food', ranges: { spice_level: { at_most: 2 } } })],
    ['Something of any taste', 'Biryani', 'Mild street food']);
  assert.equal(says({ parts: [{ name: 'dosa', quantity: 2 }, { name: 'gulab jamun', quantity: 1 }] }), '2 dosa and gulab jamun');
  // A name that wouldn't fit on one line of a phone is cut short.
  assert.equal(pieces(heading(NONE, { with_any: ['hyderabadi chicken biryani', 'mutton biryani'] }))[0], 'Hyderabadi chicken biryani or m…');
});

test("Genie's words stay as they are, and each set of dishes on the table gets its own sentence", () => {
  const answer = { says: 'Gulab Jamun gets to you first.', sets: [] } as unknown as Answer;
  assert.equal(saidBy(answer), 'Gulab Jamun gets to you first.');
  assert.match(saidBy({ ...answer, sets: [{ name: '2 × Dosa + 1 × Idli', kitchen: 'Dosa Co 25', total: 300, minutes: 20 }] }),
    /The first is 2 × Dosa \+ 1 × Idli from Dosa Co 25, ₹300, in 20 minutes\.$/);
});

test('each tool becomes one line in plain words, and a look that was repeated is one look', () => {
  const six = [dishFrom(plate('D1')), dishFrom(plate('D2', { price: 500 }))];
  const limits = { ...NONE, price: 300, taste: 'spicy' as const, avoid: ['tree nut', 'soy'] };
  assert.deepEqual(searchSteps({ city: 'Bengaluru', limits: { ...limits, avoid: [] }, topic: { query: 'paneer' }, checked: 500, six }).map(s => [s.title, s.detail]), [
    ['Looked for dishes', 'search_restaurants: Bengaluru, Spicy paneer, up to ₹300'],
    ['Checked 500 dishes', '1 of the 2 on your table fits. A dish that breaks a limit keeps its lid on.'],
  ]);
  const before = basketFrom(tray([]));
  const basket = basketFrom(tray([{ quantity: 2, dish: plate('D1') }]));
  const answer = {
    steps: [['view_cart', true], ['search_restaurants', false], ['search_restaurants', true], ['add_to_cart', true], ['preview_order', true], ['place_order', false]]
      .map(([tool, ok]) => ({ tool, ok })),
    orders: [], order: null, asks: [], table: { checked: 500 }, topic: {}, cart: tray([{ quantity: 2, dish: plate('D1') }]),
  } as unknown as Answer;
  const turn = turnFrom(answer, 'dosa', 'Here', { id: 't1', about: '', city: 'Bengaluru', limits, kitchen: null, six, before, basket });
  assert.deepEqual([turn.you, turn.genie], ['dosa', 'Here']);
  assert.deepEqual([turn.asks, turnFrom({ ...answer, asks: ['With dairy', 'Without dairy'] }, 'dairy?', 'Which?', { id: 't2', about: '', city: 'Bengaluru', limits, kitchen: null, six, before, basket }).asks],
    [undefined, ['With dairy', 'Without dairy']], 'the answers to a question are buttons in the conversation too');
  assert.deepEqual(turn.steps.map(s => s.detail), [
    'view_cart: nothing in it yet', 'search_restaurants: Bengaluru, spicy, up to ₹300, no tree nut or soy',
    '0 of the 2 on your table fit. A dish that breaks a limit keeps its lid on.', 'add_to_cart: 2 Kadai Paneer (Regular), ₹544',
    'preview_order: ₹544, arrives ' + basket.arrives, 'place_order: nothing was ordered',
  ]);
  assert.equal(turn.steps.at(-1)!.icon, 'fail');
  // The same step takes a dish off, so it can't say that anything was put in.
  assert.equal(turn.steps[3]!.title, 'Changed your order');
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
