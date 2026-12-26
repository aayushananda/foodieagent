import { test } from 'node:test';
import assert from 'node:assert/strict';
import { offlinePlanner } from '../scripts/offline-planner.ts';
import { disabled } from '../src/genie/provider.ts';
import { Commerce } from '../src/commerce.ts';
import type { SearchOutput } from '../src/contract.ts';
import { authenticate } from '../src/identity.ts';
import type { Laid } from '../src/table/lay.ts';
import type { Limits, Topic } from '../src/table/shapes.ts';
import { rank } from '../web/src/table/lib/answers.ts';
import { lidOf, NONE, reasons, whyNot } from '../web/src/table/lib/limits.ts';
import { dishFrom, limitsFrom } from '../web/src/twiggy/convert.ts';
import { dishesOf, foundFrom, speech } from '../web/src/twiggy/state.ts';
import { understood } from '../src/wording.ts';
import { evening, nothing, open, six } from './table-helpers.ts';
import { menu, visit } from './web-helpers.ts';

/** What the page makes of an answer: the lids, the words and the one button that helps. */
function shows(laid: Laid, limits: Limits, topic: Topic = {}, mine = NONE) {
  const ask = limitsFrom(limits);
  const found = foundFrom({ mine }, laid, { limits: ask, topic, kitchen: laid.kitchen });
  const state = { found, limits: ask, mine, city: 'pnq' as const, topic };
  const dishes = dishesOf({ ...state, scene: 'results', busy: null });
  const { says, offer } = speech(state, dishes);
  return { dishes, lids: dishes.map(d => lidOf(reasons(d, { ...ask, portions: topic.quantity }))[0]), says, offer };
}
const pune = { profile: { city: 'Pune' } };

test('"something sweet" while they avoid dairy and peanut shows closed sweets, never rice', async t => {
  const { app } = await open(t, pune);
  const limits = { ...nothing, taste: 'sweet' as const, avoid: ['dairy', 'peanut'] };
  const laid = await app.search(limits);
  assert.deepEqual([laid.dishes.length, new Set(laid.dishes.map(d => d.cuisine))], [6, new Set(['Desserts'])]);
  const { lids, says, offer } = shows(laid, limits as Limits);
  assert.ok(lids.every(lid => lid === 'Has dairy' || lid === 'Has peanut'), lids.join());
  assert.equal(says, "Every sweet that's open now has dairy or peanut, and you avoid both.");
  // An allergy is only ever changed by hand.
  assert.deepEqual(offer, { label: 'Change what I avoid', act: { do: 'limits' } });
  for (const d of laid.dishes) assert.equal((await app.order(d.id, 1, { avoid: limits.avoid })).refused.code, 'ALLERGEN_CONFLICT');
  // Without the peanuts there is one sweet that fits. It comes first, and no dish with dairy stands next to it.
  const chikki = await app.search({ ...limits, avoid: ['dairy'] });
  assert.ok(chikki.dishes.length && chikki.dishes.every(d => /^Peanut Chikki/.test(d.name)));
  assert.equal(chikki.why, null);
});

test('a price for three portions closes every lid of which three would cost more', async t => {
  const { app } = await open(t, pune);
  const topic = { query: 'butter chicken', quantity: 3 };
  for (const [price, some] of [[700, true], [600, false]] as const) {
    const limits = { ...nothing, price };
    const laid = await app.search({ price }, { topic });
    const { dishes, lids, says, offer } = shows(laid, limits, topic);
    assert.deepEqual(lids, dishes.map(dish => (dish.price * 3 > price ? `₹${dish.price * 3 - price} over` : '')), String(price));
    // Whatever fits stands in front.
    assert.deepEqual(lids.map(Boolean), lids.map(Boolean).sort(), String(price));
    assert.equal(lids.some(lid => !lid), some, String(price));
    if (some) assert.match(says, new RegExp(`^${['', 'Only', 'Two', 'Three', 'Four', 'Five'][lids.filter(lid => !lid).length]} `));
    else {
      assert.equal(says, "3 portions of the cheapest butter chicken that's open now cost ₹684, and your limit is ₹600.");
      assert.deepEqual(offer!.act, { do: 'loosen', kind: 'price', to: 690 });
      // The same words when the page works them out by itself.
      assert.equal(shows({ ...laid, why: null }, limits, topic).says, '3 portions of the cheapest butter chicken here cost ₹684, and your limit is ₹600.');
    }
  }
});

test('"show me biryani" where nobody has it says so, and suggests one dish as a question', async t => {
  const { app } = await open(t, pune);
  const laid = await app.search({}, { topic: { query: 'biryani' } });
  assert.deepEqual(laid.dishes, []);
  assert.match(laid.why!.says, /^No open kitchen in Pune has biryani right now\. Would you like [A-Z][\w ]+ instead\?$/);
  assert.ok(laid.why!.says.includes(laid.why!.instead!.name.replace(/ \(.*/, '')));
  const { offer, says } = shows(laid, nothing, { query: 'biryani' });
  assert.deepEqual([says, offer!.act], [laid.why!.says, { do: 'open', dish: laid.why!.instead!.id }]);
  // The same for something that nobody sells anywhere.
  assert.match((await app.search({}, { topic: { query: 'sushi' } })).why!.says, /^No open kitchen in Pune has sushi right now\./);
});

test('the smallest change that helps is named, and it opens a lid', async t => {
  const { app } = await open(t, pune);
  for (const [limits, topic, kind] of [[{ price: 100 }, { query: 'paneer' }, 'price'], [{ minutes: 10 }, {}, 'minutes'], [{ taste: 'sweet', minutes: 20 }, {}, 'minutes']] as const) {
    const laid = await app.search(limits, { topic });
    const { lids, offer, dishes } = shows(laid, { ...nothing, ...limits }, topic);
    assert.ok(dishes.length && lids.every(Boolean), 'every lid is closed');
    const { change } = laid.why!;
    assert.ok(change?.kind === kind);
    assert.deepEqual(offer!.act, { do: 'loosen', kind, to: change.to });
    const wider = { ...limits, [kind]: change.to };
    assert.ok(shows(await app.search(wider, { topic }), { ...nothing, ...wider }, topic).lids.some(lid => !lid), 'one press opens a lid');
    // A little less would not have been enough.
    const less = { ...limits, [kind]: change.to - (kind === 'price' ? 10 : 5) };
    assert.ok((await app.search(less, { topic })).why, JSON.stringify(less));
  }
  // Two limits are in the way, so no single change is offered.
  const both = await app.search({ price: 50, minutes: 10 }, { topic: { query: 'paneer' } });
  assert.deepEqual([both.why!.change, shows(both, { ...nothing, price: 50, minutes: 10 }, { query: 'paneer' }).offer], [null, null]);
  assert.match(both.why!.says, /^The closest paneer is .+, but it costs ₹\d+ more than your limit and takes \d+ minutes longer than your limit\.$/);
});

test('a dish they did not ask for always comes last, whatever it costs', () => {
  const [paneer, , dal, lassi, jamun] = menu.map(dishFrom) as ReturnType<typeof dishFrom>[];
  const limits = { ...NONE, taste: 'sweet' as const, avoid: ['dairy'] };
  // The dal fits every limit, but it isn't sweet. The gulab jamun is, and has dairy.
  assert.equal(whyNot(dal!, { ...limits, taste: null }), null);
  assert.deepEqual(rank([dal!, paneer!, lassi!, jamun!], limits)[0], jamun);
  assert.deepEqual(lidOf(reasons(jamun!, { ...limits, price: 60 })), ['Has dairy', 'and ₹40 over']);
});

test('"More dishes" shows everything that fits once, and then there are no more', async t => {
  const { app } = await open(t, pune);
  const limits = { ...nothing, taste: 'sweet' as const };
  const seen: string[] = [];
  for (let more = true, turns = 0; more; turns++) {
    assert.ok(turns < 12);
    const laid = await app.search(limits, { skip: seen });
    seen.push(...laid.dishes.map(d => d.id));
    ({ more } = laid);
  }
  assert.equal(new Set(seen).size, seen.length, 'none of them twice');
  const again = await app.search(limits);
  assert.deepEqual(again.dishes.map(d => d.id), seen.slice(0, 30));
  const { rows: [row] } = await (await open(t)).db.query(`SELECT count(*)::int AS n FROM dishes d JOIN restaurants r ON r.id=d.restaurant_id
    WHERE r.city='Pune' AND r.is_open AND r.open_hours='10:00-23:00' AND r.cuisine='Desserts'`);
  assert.equal(seen.length, row.n);
});

test("a kitchen's menu only shows what they asked for, and says so when it has none", async t => {
  const here = await visit(t);
  const laid = { ...here.laid(menu.filter(d => d.kitchen_id === 'R1')), fixed: 0, kitchen: { id: 'R1', name: 'Tadka Cafe 73' } } as Laid;
  const names = (topic: Topic, limits = nothing) => shows(laid, limits, topic).dishes.map(d => d.name);
  assert.deepEqual([names({}).length, names({ query: 'naan' }), names({ query: 'biryani' })], [4, ['Butter Naan'], []]);
  assert.equal(shows(laid, nothing, { query: 'biryani' }).says, "Tadka Cafe 73 doesn't have biryani.");
  const { says, offer } = shows(laid, { ...nothing, price: 100 }, { query: 'dal' });
  assert.equal(says, 'The only dal at Tadka Cafe 73 costs ₹180, and your limit is ₹100.');
  assert.equal(offer!.label, 'Raise it to ₹180');
});

test('at night the first sentence says that everything is closed, and the next one why nothing would fit', async t => {
  const night = Date.parse('2026-12-22T03:00:00+05:30');
  const { app } = await open(t, { ...pune, clock: () => new Date(night) });
  const limits = { ...nothing, taste: 'sweet' as const, avoid: ['dairy', 'peanut'] };
  const { says, offer } = shows(await app.search(limits), limits);
  assert.equal(says, 'Every kitchen in Pune is closed until 10:00 am. Every sweet then has dairy or peanut, and you avoid both.');
  assert.equal(offer!.label, 'Change what I avoid');
});

for (const [mode, provider] of [['rules', disabled], ['model', offlinePlanner]] as const) test(`Genie says the same as the table when nothing fits, with ${mode}`, async t => {
  const { app } = await open(t, { ...pune, provider });
  const sweet = (await app.ask('something sweet', { limits: { ...nothing, avoid: ['dairy', 'peanut'] }, fresh: true })).answer;
  assert.equal(sweet.says, "Every sweet that's open now has dairy or peanut, and you avoid both.");
  assert.deepEqual([sweet.says, sweet.table!.dishes.length, sweet.table!.dishes.every(d => d.cuisine === 'Desserts')], [sweet.table!.why!.says, 6, true]);
  const biryani = (await app.ask('show me biryani', { fresh: true })).answer;
  assert.deepEqual([biryani.table!.dishes, biryani.says], [[], biryani.table!.why!.says]);
  assert.match(biryani.says, /^No open kitchen in Pune has biryani right now\. Would you like .+ instead\?$/);
  // A yes means that dish, and it only looks. Nothing is on the bill.
  const instead = (await app.ask('yes', { limits: biryani.limits, topic: biryani.topic })).answer;
  assert.deepEqual([instead.lead, instead.cart.lines], ['results', []]);
  assert.ok(six(instead.table!).every(d => d.name.startsWith(biryani.table!.why!.instead!.name.replace(/ \(.*/, ''))));
});

test('search_restaurants tells every program which limit is in the way', async t => {
  const { db, web } = await open(t, pune);
  const { principal } = (await authenticate(db, 'Bearer ' + web.cookie.split('=')[1]!, true))!;
  const shop = new Commerce(db, async () => new Date(evening));
  const find = async (input: object) => (await shop.execute('search_restaurants', principal.id, input) as SearchOutput).nothing_fits!;
  const price = await find({ query: 'paneer', max_price_inr: 100 });
  assert.deepEqual([price.code, price.limits, Object.keys(price.enough!)], ['BUDGET_EXCEEDED', ['max_price_inr'], ['max_price_inr']]);
  assert.ok(price.message.includes(`costs ₹${price.enough!.max_price_inr}`));
  const jain = await find({ query: 'gulab jamun', jain_only: true });
  assert.deepEqual([jain.code, jain.limits], ['DIET_CONFLICT', ['jain_only']]);
  const none = await find({ query: 'sushi' });
  assert.deepEqual([none.code, none.closest, none.limits], ['NOT_AVAILABLE', [], []]);
  assert.match(none.message, /^No open kitchen in Pune has sushi right now\./);
  // The same when the allergens are saved in the account.
  await db.query("UPDATE principals SET allergens=ARRAY['dairy','peanut'] WHERE id=$1", [principal.id]);
  const dairy = await find({ cuisine: 'Desserts' });
  assert.deepEqual([dairy.code, dairy.limits, dairy.conflicting_allergens, dairy.enough], ['ALLERGEN_CONFLICT', ['profile allergens'], ['dairy', 'peanut'], undefined]);
  assert.ok(dairy.closest.length && dairy.closest.every(d => d.cuisine === 'Desserts' && d.issues.includes('ALLERGEN_CONFLICT')));
});

test('a dish keeps the whole name it has on the menu, and a word such as "veg" in front of others stays a limit', async t => {
  const { app } = await open(t, { profile: { city: 'Bengaluru' } });
  const words = async (name: string) => (await app.search({}, { topic: { with: [name] } })).why?.says;
  assert.match((await words('veg dum biryani'))!, /^No open kitchen in Bengaluru has veg dum biryani right now\./);
  assert.match((await words('veg thali'))!, /^No open kitchen in Bengaluru has veg thali right now\./);
  const manchurian = await app.search({ price: 100 }, { topic: { with: ['veg manchurian'] } });
  assert.match(manchurian.why!.says, /^The cheapest veg Manchurian that's open now costs ₹\d+, and your limit is ₹100\.$/);
  // "Pao" is bread everywhere else.
  assert.equal(understood({ with: ['kung pao chicken'] }), 'Kung Pao chicken');
  assert.equal(understood({ with: ['vada pao'] }), 'Vada pav');
  assert.ok((await app.search({}, { topic: { with: ['kung pav chicken'] } })).dishes.every(d => /^Kung Pao Chicken/.test(d.name)));
  // A "veg biryani" isn't on the menu under that name. It is any biryani for a vegetarian.
  assert.equal(understood({ with: ['veg biryani'] }), 'Biryani, vegetarian');
});

test('when nothing fits, up to six dishes show why, also when only a few of them are too expensive', async t => {
  const { app } = await open(t, { profile: { city: 'Bengaluru' }, instant: new Date('2026-12-21T20:00:00+05:30') });
  const limits = { ...nothing, taste: 'spicy' as const, price: 150, minutes: 45, diet: 'jain' as const, avoid: ['peanut'] };
  const laid = await app.search(limits);
  assert.match(laid.why!.says, /^The cheapest Jain spicy dish/);
  const { lids } = shows(laid, limits);
  assert.equal(lids.length, 6);
  assert.ok(lids.every(Boolean));
});

test('the button under a reason helps with that reason, or there is none', async t => {
  const { app } = await open(t, pune);
  const limits = { ...nothing, price: 100, minutes: 20, avoid: ['gluten'] };
  const { says, offer } = shows(await app.search(limits, { topic: { with: ['schezwan fried rice'] } }), limits, { with: ['schezwan fried rice'] });
  assert.match(says, /^The closest Schezwan fried rice costs ₹\d+ more than your limit and takes \d+ minutes longer than your limit\.$/);
  assert.equal(offer, null);
  // As long as something fits, it's a good moment to save what they have only said.
  const fine = { ...nothing, avoid: ['gluten'] };
  assert.equal(shows(await app.search(fine), fine).offer?.label, 'Always avoid gluten');
});

test('at night Genie also says when waiting would not help', async t => {
  const night = () => new Date('2026-12-22T03:00:00+05:30');
  const { app } = await open(t, { ...pune, clock: night });
  assert.equal((await app.ask('gulab jamun', { fresh: true })).answer.says, "Here's what fits. Kitchens open at 10:00 am.");
  const closed = 'Every kitchen in Pune is closed until 10:00 am';
  assert.match((await app.ask('sushi', { fresh: true })).answer.says, new RegExp(`^${closed}, and none of them has sushi\\. Would you like .+ instead\\?$`));
  assert.match((await app.ask('gulab jamun under 50', { fresh: true })).answer.says, new RegExp(`^${closed}\\. The cheapest gulab jamun then costs ₹\\d+, and you want to pay less than ₹50\\.$`));
  // One dish is one dish at night as well.
  assert.match((await app.ask('pav bhaji under 110', { fresh: true })).answer.says, /^Only one dish fits: Pav Bhaji \(Large\) from Dosa Darbar 101, ₹92\. Kitchens open at 10:00 am\.$/);
});
