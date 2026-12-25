import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Commerce } from '../src/commerce.ts';
import type { SearchInput, SearchOutput } from '../src/contract.ts';
import { authenticate } from '../src/identity.ts';
import { meaningOf, onScreen, searchArgs, settled } from '../src/wants.ts';
import { heading, inOneLine, understood } from '../src/wording.ts';
import { dishFrom } from '../web/src/twiggy/convert.ts';
import { lidOf, NONE, reasons, verdict } from '../web/src/table/lib/limits.ts';
import { evening, nothing, open } from './table-helpers.ts';

async function shop(t: Parameters<typeof open>[0], options: Parameters<typeof open>[1] = {}) {
  const h = await open(t, options);
  const { principal } = (await authenticate(h.db, 'Bearer ' + h.web.cookie.split('=')[1]!, true))!;
  const commerce = new Commerce(h.db, async () => new Date(evening));
  return { ...h, find: async (input: SearchInput) => await commerce.execute('search_restaurants', principal.id, input) as SearchOutput };
}

// Each search, in SQL written by hand. In the evening every kitchen that is switched on is open.
const cases: [SearchInput, string][] = [
  [{ with: ['dairy'] }, `'dairy'=ANY(d.allergens)`],
  [{ with: ['dairy', 'nuts'] }, `'dairy'=ANY(d.allergens) AND d.allergens && '{peanut,tree_nut}'`],
  [{ with_any: ['dairy', 'egg'] }, `d.allergens && '{dairy,egg}'`],
  [{ without: ['dairy', 'gluten'] }, `NOT d.allergens && '{dairy,gluten}'`],
  // No butter means no dairy at all, because the label can't tell which is which. Asked for, it is a dish with that name.
  [{ without: ['butter'] }, `NOT 'dairy'=ANY(d.allergens)`],
  [{ with: ['butter'] }, `d.name ILIKE '%butter%'`],
  [{ without: ['rice'] }, `d.name !~* 'rice|biryani'`],
  [{ with: ['rice'], without: ['egg'] }, `d.name ~* 'rice|biryani' AND NOT 'egg'=ANY(d.allergens)`],
  [{ with: ['Chinese', 'paneer'] }, `r.cuisine='Chinese' AND d.name ILIKE '%paneer%'`],
  [{ with_any: ['South Indian', 'biryani'] }, `(r.cuisine='South Indian' OR d.name ILIKE '%biryani%')`],
  [{ without: ['Chinese', 'sweets'] }, `r.cuisine NOT IN ('Chinese','Desserts')`],
  [{ with: ['veg'] }, `d.veg_type='veg'`],
  [{ with: ['jain'] }, `d.veg_type='veg' AND d.jain_friendly`],
  [{ with: ['non veg'] }, `d.veg_type='nonveg'`],
  [{ without: ['meat'] }, `d.veg_type<>'nonveg'`],
  [{ with: ['vegan'] }, `d.veg_type='veg' AND NOT d.allergens && '{dairy,egg}'`],
  [{ with: ['spicy'] }, 'd.spice_level>=3'],
  [{ without: ['spicy'] }, 'd.spice_level<3'],
  [{ with: ['large'] }, `d.name LIKE '%(Large)%'`],
  [{ ranges: { total_inr: { over: 200, at_most: 300 } } }, 'd.price_paise>20000 AND d.price_paise<=30000'],
  [{ ranges: { total_inr: { at_least: 200, under: 300 } } }, 'd.price_paise>=20000 AND d.price_paise<30000'],
  [{ ranges: { spice_level: { at_least: 1, at_most: 2 } } }, 'd.spice_level BETWEEN 1 AND 2'],
  [{ ranges: { dish_rating: { over: 4.5 } } }, 'd.rating>4.5'],
  [{ ranges: { rating: { under: 4 } } }, 'r.rating<4'],
  [{ ranges: { price_band: { at_most: 1 } } }, 'r.price_band<=1'],
  [{ ranges: { prep_minutes: { under: 15 } } }, 'd.prep_minutes<15'],
  [{ open_at: '01:00' }, `r.open_hours='18:00-02:00'`],
  // The old inputs still mean what they meant, together with the new ones.
  [{ cuisine: 'Seafood', min_dish_rating: 4 }, `r.cuisine='Seafood' AND d.rating>=4`],
  [{ with: ['seafood'] }, `r.cuisine='Seafood' AND d.veg_type='nonveg'`],
  [{ query: 'dosa', max_spice: 2, with: ['South Indian'], veg_only: true, ranges: { total_inr: { at_least: 150 } } },
    `d.name ILIKE '%dosa%' AND d.spice_level<=2 AND r.cuisine='South Indian' AND d.veg_type='veg' AND d.price_paise>=15000`],
  [{ max_price_inr: 300, ranges: { total_inr: { under: 250 } } }, 'd.price_paise<25000'],
];

test('a search takes every field of the menu, in both directions', async t => {
  const { db, find } = await shop(t, { profile: { city: 'Mumbai' } });
  for (const [input, sql] of cases) {
    const { rows: [{ ids }] } = await db.query(`SELECT array_agg(d.id ORDER BY d.id) AS ids FROM dishes d JOIN restaurants r ON r.id=d.restaurant_id WHERE r.city='Mumbai' AND r.is_open AND ${sql}`);
    const found: string[] = [];
    for (let offset: number | null = 0; offset !== null;) {
      const page: SearchOutput = await find({ ...input, limit: 50, offset });
      found.push(...page.matches.map(m => m.dish_id));
      offset = page.next_offset;
    }
    assert.deepEqual(found.sort(), ids ?? [], JSON.stringify(input));
  }
});

test('any number can put the dishes in order, either way', async t => {
  const { find } = await shop(t);
  for (const sort_by of ['total_inr', 'eta_minutes', 'spice_level', 'dish_rating', 'rating', 'distance_km', 'price_band', 'prep_minutes'] as const) {
    const values = async (more: SearchInput) => (await find({ sort_by, limit: 50, ...more })).matches.map(m => m[sort_by]);
    const [up, down] = [await values({ sort_order: 'asc' }), await values({ sort_order: 'desc' })];
    assert.deepEqual([up, down], [[...up].sort((a, b) => a - b), [...down].sort((a, b) => b - a)], sort_by);
    assert.ok(up[0]! < down[0]!, sort_by);
    // Without a direction it is the end that people want: cheap, quick and near, or good and spicy.
    assert.deepEqual(await values({}), ['total_inr', 'eta_minutes', 'distance_km', 'price_band', 'prep_minutes'].includes(sort_by) ? up : down, sort_by);
  }
});

test('the sentence that says how a search was read is made from the search', () => {
  const said: [SearchInput, string][] = [
    [{ with: ['dairy'], veg_only: true, under_inr: 500 }, 'Something with dairy, vegetarian, under ₹500'],
    [{ with: ['chicken', 'biryani'], sort_by: 'total_inr' }, 'Chicken biryani, cheapest first'],
    [{ with: ['biryani', 'chicken', 'spicy'] }, 'Spicy chicken biryani'],
    [{ with_any: ['dosa', 'idlis'], without: ['peanuts'] }, 'Dosa or idli, no peanut'],
    [{ without: ['rice', 'Spice Kitchen 79'] }, 'Something of any taste, no rice, not from Spice Kitchen 79'],
    [{ with: ['sweet'], ranges: { spice_level: { at_least: 3 } } }, 'Spicy sweets'],
    [{ with: ['mild', 'street food'], ranges: { total_inr: { over: 100, at_most: 200 } } }, 'Mild street food, up to ₹200, over ₹100'],
    [{ ranges: { dish_rating: { at_least: 4 }, distance_km: { under: 3 } }, open_at: '01:30' }, 'Something of any taste, rated 4 or higher, under 3 km away, open at 1:30 am'],
    [{ with: ['nuts', 'egg'], sort_by: 'spice_level', sort_order: 'asc' }, 'Something with nuts and egg, least spicy first'],
    [{ with: ['fried'] }, "Something that's fried"], [{ with: ['large', 'dosa'], quantity: 3 }, 'Dosa, large portion, 3 portions'],
  ];
  for (const [input, sentence] of said) {
    assert.equal(understood(input), sentence);
    // The table keeps a search in two parts. Together they are the same search again, and the same words.
    const { limits, topic } = onScreen(input);
    assert.deepEqual(settled(searchArgs(limits, topic)), settled({ ...settled(input), ...(input.under_inr && { under_inr: undefined, max_price_inr: input.under_inr - 1 }) }), sentence);
    assert.equal(inOneLine(heading(limits, topic)), sentence);
  }
});

test('taking one piece out of the heading leaves the rest as it was', () => {
  const { limits, topic } = onScreen({ with: ['paneer', 'large'], without: ['rice', 'Dosa Point 12'], ranges: { total_inr: { over: 100 }, dish_rating: { at_least: 4 } }, sort_by: 'eta_minutes' });
  const extras = heading(limits, topic).flat().filter(piece => piece.is === 'extra');
  assert.deepEqual(extras.map(piece => piece.text), ['large portion', 'no rice', 'not from Dosa Point 12', 'over ₹100', 'rated 4 or higher', 'quickest first']);
  for (const piece of extras) {
    const left = inOneLine(heading(limits, piece.left!));
    assert.equal(left, inOneLine(heading(limits, topic)).replace(', ' + piece.text, ''));
  }
});

test('what the menu does not say is said, and never guessed', async t => {
  const { find } = await shop(t);
  const says = async (input: SearchInput) => { const { nothing_fits: n, matches } = await find(input); assert.deepEqual(matches, []); return [n!.code, n!.message]; };
  assert.deepEqual(await says({ with: ['protein'] }), ['MENU_DOES_NOT_SAY', "The menu doesn't say how much protein a dish has."]);
  assert.deepEqual(await says({ without: ['onions'] }), ['MENU_DOES_NOT_SAY', "The menu doesn't say which dishes have onions."]);
  assert.deepEqual(await says({ without: ['kiwi'], with: ['spicy'] }), ['MENU_DOES_NOT_SAY', "The menu doesn't say which dishes have kiwi."]);
  assert.deepEqual(await says({ with: ['cheese'] }), ['MENU_DOES_NOT_SAY', "The menu doesn't say which dishes have cheese. It only lists dairy."]);
  assert.deepEqual(await says({ without: ['fried'] }), ['MENU_DOES_NOT_SAY', "The menu doesn't say which dishes are fried."]);
  // Nobody sells sushi. That is an answer, and everything is without it.
  assert.equal((await says({ with: ['sushi'] }))[0], 'NOT_AVAILABLE');
  assert.equal((await find({ without: ['sushi'] })).total_matches, (await find({})).total_matches);
  // A kitchen that isn't in this city is easily left out, and nobody here sells prawns. Neither is a gap in the menu.
  assert.equal((await find({ without: ['Tadka Junction 29'] })).total_matches, (await find({})).total_matches);
  assert.equal((await says({ with: ['prawns'] }))[0], 'NOT_AVAILABLE');
  // One of two words is enough for an answer.
  for (const other of ['prawns', 'protein', 'sushi']) assert.deepEqual((await find({ with_any: ['idli', other] })).total_matches, (await find({ with: ['idli'] })).total_matches, other);
  // They avoid what they asked for.
  assert.deepEqual(await says({ with: ['dairy'], exclude_allergens: ['dairy'] }), ['ALLERGEN_CONFLICT', 'You asked for dairy, and you avoid it.']);
});

test('a dish without a label is never taken as free of anything', async t => {
  const { app, db, find } = await shop(t, { copy: true });
  const { rows: [{ id }] } = await db.query(`UPDATE dishes SET allergens=NULL WHERE id=(SELECT d.id FROM dishes d JOIN restaurants r ON r.id=d.restaurant_id
    WHERE r.city='Bengaluru' AND r.is_open AND d.name='Medu Vada (Large)' ORDER BY d.id LIMIT 1) RETURNING id`);
  const all = (await find({ with: ['vada'], limit: 50 })).matches;
  assert.deepEqual(all.find(d => d.dish_id === id)!.allergens, ['not_listed']);
  assert.ok(!(await find({ with: ['vada'], without: ['dairy'], limit: 50 })).matches.some(d => d.dish_id === id));
  assert.ok(!(await find({ with: ['vegan'], limit: 50, query: 'vada' })).matches.some(d => d.dish_id === id));
  // Whoever avoids nothing can have it. For the others the lid stays closed and says why.
  assert.equal((await app.order(id, 1)).lines.length, 1);
  assert.equal((await app.order(id, 2, { avoid: ['soy'] })).refused.code, 'MISSING_ALLERGEN_EVIDENCE');
  const { dishes } = await app.search({ ...nothing }, { topic: { with: ['vada'] } });
  const dish = dishFrom(dishes.find(d => d.id === id)!);
  assert.deepEqual([reasons(dish, NONE), lidOf(reasons(dish, { ...NONE, avoid: ['soy'] }))[0]], [[], 'Allergens not listed']);
  assert.equal(verdict(dish, { ...NONE, avoid: ['soy'] }), "It doesn't say which allergens it has, and you avoid soy.");
  await db.query(`UPDATE dishes SET allergens=NULL WHERE name LIKE 'Medu Vada%'`);
  const { nothing_fits: none } = await find({ query: 'medu vada', exclude_allergens: ['soy'] });
  assert.deepEqual([none!.code, none!.message], ['MISSING_ALLERGEN_EVIDENCE', "Every medu vada that's open now has no list of allergens, and you avoid soy."]);
  // Some of them say that they have it, and the others say nothing. That is two reasons, and neither may hide the other.
  await db.query(`UPDATE dishes SET allergens='{soy,egg}' WHERE id=$1`, [id]);
  const some = (await find({ query: 'medu vada', exclude_allergens: ['soy', 'dairy'] })).nothing_fits!;
  assert.deepEqual([some.code, some.message], ['ALLERGEN_CONFLICT', "Every medu vada that's open now has soy or no list of allergens, and you avoid soy."]);
  const { why: here } = await app.search({ avoid: ['egg', 'soy'], price: 100 }, { topic: { with: ['medu vada'] } });
  assert.match(here!.says, /^The closest medu vada .*(?:has egg and soy|doesn't say which allergens it has) and costs ₹\d+ more than your limit\.$/);
});

test('"from any kitchen" is no kitchen of that name', async t => {
  const { find } = await shop(t);
  const all = (await find({ with: ['paneer'] })).total_matches;
  for (const word of ['any kitchen', 'Any Restaurant', 'kisi bhi kitchen', 'anywhere']) assert.equal((await find({ with: ['paneer', word] })).total_matches, all, word);
  assert.notEqual((await find({ with: ['paneer', 'Dosa Junction 7'] })).total_matches, all);
});

test('a word means the same in every spelling, and nobody has to know its kind', () => {
  const kinds: [string, string][] = [['Doodh', 'allergen'], ['peanuts', 'allergen'], ['meetha', 'cuisine'], ['Teekha', 'taste'], ['bada', 'size'], ['non-veg', 'mark'], ['Kaju', 'allergen'], ['panner', 'name'], ['calories', 'unsaid']];
  for (const [word, kind] of kinds) assert.equal(meaningOf(word).is, kind, word);
});
