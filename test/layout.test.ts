import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layout, nameUnder, rowsOf, type LayoutInput } from '../web/src/table/lib/layout.ts';

const page: LayoutInput = {
  w: 1280, h: 599, scene: 'results', words: ['Something', 'of any taste'], addLink: true, chips: [], shut: Array(6).fill(false), long: Array(6).fill(false),
  title: 1, longest: 6, clash: false, extra: 0, reply: 'All six fit. Rava Upma (Combo) gets to you first, in 17 min.', stage: 0, news: '', billLines: 1, billTwo: false, billOut: false, longWith: false,
  card: { height: 500, out: false },
};

test("on a laptop, no dish's name reaches Genie's words", () => {
  const long = ['Hyderabadi chicken biryani,', 'vegetarian,', 'under', '₹1,500,', 'within', '45 min,', 'no', 'dairy, egg, gluten or peanut'];
  for (const [w, h] of [[1280, 599], [1366, 641], [1440, 800], [1920, 950]] as const) for (const words of [page.words, long]) for (const chips of [[], ['Budget', 'Time', 'What I eat']]) {
    for (const reply of [page.reply, `${page.reply} `.repeat(3)]) for (const two of [false, true]) {
      const at = layout({ ...page, w, h, words, chips, reply, long: page.long.map((_, i) => two && i === 3) });
      const { label, d } = at.spot({ at: 'grid', n: 3 }, 3);
      // With the real typeface, a name of one line and its price are 45 high. Each other line is 22.
      const end = label!.y + (two ? 67 : 45);
      const where = JSON.stringify({ w, h, words: words.length, chips: chips.length, reply, two, end, genie: at.results.genie });
      assert.ok(end <= at.results.genie, where);
      assert.ok(d >= 92, 'the food can still be seen: ' + where);
    }
  }
});

test("on a phone, three lines of Genie's words push up the dishes, and not the links under the button", () => {
  const long = ['Something', 'mild,', 'under', '₹400,', 'within', '45 min,', 'no', 'dairy, gluten or peanut,', 'best rated first'];
  const most = 'The best rated is Millet Khichdi from Spice House 94, 4.9 out of 5. Which one would you like?';
  for (const [w, h] of [[390, 735], [360, 640], [412, 800], [430, 860]] as const) for (const words of [page.words, long]) for (const reply of [page.reply, most]) {
    const rows = rowsOf(reply.split(' '), 17, w - 40);
    const at = layout({ ...page, w, h, words, reply, long: page.long.map(() => true) });
    const { label, d } = at.spot({ at: 'grid', n: 4 }, 4);
    const where = JSON.stringify({ w, h, words: words.length, rows, genie: at.results.genie, bar: at.results.bar, label, d });
    // Measured with the real typeface: a line is 22 high, and the row of links 40.
    assert.ok(at.results.genie + rows * 22 + 40 <= at.results.bar, where);
    assert.ok(label!.y + 54 <= at.results.genie, where);
    assert.ok(d >= 40, 'the food can still be seen: ' + where);
  }
  assert.deepEqual([360, 390, 430].map(w => rowsOf(most.split(' '), 17, w - 40)), [3, 3, 2], 'this is how many lines the browser needs');
  // Two lines are what the page was made for, so nothing has moved there.
  assert.equal(layout({ ...page, w: 390, h: 735 }).results.genie, 577);
});

test('on a phone, neither the tiffin nor the dish beside it stands on the links under the times', () => {
  for (const [w, h] of [[390, 735], [360, 640], [375, 667], [320, 568], [412, 800], [430, 700]] as const) for (const [news, rows] of [['Waiting for Dosa Co 25.', 1], ['Spice Express 89 is making your Hyderabadi Chicken Biryani.', 2]] as const) for (const stage of [0, 4]) {
    const at = layout({ ...page, w, h, scene: 'tracking', stage, news });
    // Measured with the real typeface: the news, the three times and "Order again", which is the highest of the buttons.
    const end = at.tracking.more + 23 * rows + 6 + 75 + 6 + 52;
    const where = JSON.stringify({ w, h, rows, stage, end, tiffin: at.tiffin });
    assert.ok(at.tiffin.y - at.tiffin.d / 2 >= end, where);
    const beside = at.spot({ at: 'packed', n: 0 }, 0);
    if (stage === 4) assert.ok(beside.y - beside.d / 2 >= end, where);
    // The last word on the dial still has its place on the page.
    assert.ok(at.tiffin.y + at.tiffin.R + 20 <= h, where);
  }
  // Where there was room, nothing has moved.
  assert.equal(Math.round(layout({ ...page, w: 390, h: 735, scene: 'tracking', news: 'Waiting for Dosa Co 25.' }).tiffin.y), 360);
});

test('a name that needs three lines under a tin loses its portion, and never its end', () => {
  // These were measured with the real typeface, on phones of 390 and 360 wide.
  const both = ['Chettinad Chicken (Special)', 'Veg Hakka Noodles (Combo)', 'Kung Pao Chicken (Special)', 'Hyderabadi Chicken Biryani (Large)', 'Chocolate Brownie (Special)', 'Veg Thali (Coastal) (Large)'];
  const small = ['Veg Manchurian (Large)', 'Veg Dum Biryani (Special)', 'Paneer Butter Masala (Special)'];
  for (const name of both) assert.equal(nameUnder(name, 114), name.replace(/ \([^)]*\)$/, ''));
  for (const name of [...both, ...small]) assert.equal(nameUnder(name, 104), name.replace(/ \([^)]*\)$/, ''));
  // Where there is room, everything stays. "(Regular)" is never shown.
  assert.equal(nameUnder('Kadai Paneer (Large)', 104), 'Kadai Paneer (Large)');
  assert.equal(nameUnder('Kadai Paneer (Regular)', 114), 'Kadai Paneer');
  for (const name of [...both, ...small]) assert.equal(nameUnder(name, 190), name);
});
