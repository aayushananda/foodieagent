import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layout, nameUnder, type LayoutInput } from '../web/src/table/lib/layout.ts';

const page: LayoutInput = {
  w: 1280, h: 599, scene: 'results', words: ['Something', 'of any taste'], addLink: true, chips: [], shut: Array(6).fill(false), long: Array(6).fill(false),
  title: 1, longest: 6, clash: false, extra: 0, reply: 60, stage: 0, news: '', billLines: 1, billTwo: false, billOut: false, longWith: false,
  card: { height: 500, out: false },
};

test("on a laptop, no dish's name reaches Genie's words", () => {
  const long = ['Hyderabadi chicken biryani,', 'vegetarian,', 'under', '₹1,500,', 'within', '45 min,', 'no', 'dairy, egg, gluten or peanut'];
  for (const [w, h] of [[1280, 599], [1366, 641], [1440, 800], [1920, 950]] as const) for (const words of [page.words, long]) for (const chips of [[], ['Budget', 'Time', 'What I eat']]) {
    for (const reply of [60, 150]) for (const two of [false, true]) {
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
