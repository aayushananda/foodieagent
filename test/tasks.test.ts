import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { localPool } from '../src/db.ts';
import { free, readMenu, truth, type Dish as Known, type Limits, type Wish } from '../scripts/audit-answers.ts';
import { meet, type Basket, type Dish, type Found, type Match, type Menu, type Profile, type Receipt } from './judge.ts';

// Fifteen ordering tasks, the way the judges' assistants do them: through the eight tools and with a new identity each time. What has to
// come out is worked out from the database by the audit's own code. The screens get the same task and have to agree.

const db = localPool('twiggy_test');
let menu: Known[];
before(async () => { menu = await readMenu(db); });
after(() => db.end());

type Place = Awaited<ReturnType<typeof meet>>;
type Task = Omit<Place, 'assistant' | 'customer'> & {
  me: Awaited<ReturnType<Place['assistant']>>; page: Awaited<ReturnType<Place['customer']>>; stranger: Place['assistant'];
  /** Everything that is right for this wish by the menu. */
  known: (wish: Wish, asked?: Partial<Limits>) => ReturnType<typeof truth>;
};
/** `asks` is what the customer tells the assistant. */
function task(asks: string, profile: Profile, time: string, work: (t: Task) => Promise<void>) {
  test(asks, async () => {
    const place = await meet(db, profile, time);
    try {
      const saved: Limits = { price: profile.budget ?? null, minutes: null, diet: profile.diet, avoid: profile.allergens };
      await work({
        ...place, me: await place.assistant(), page: await place.customer(), stranger: place.assistant,
        known: (wish, asked) => truth(menu, { city: profile.city, at: time, food: { name: asks, wish, one: /./, any: /./ }, saved, asked: { ...free, ...asked } }),
      });
    } finally {
      await place.leave();
    }
  });
}

const ids = (all: { dish_id: string }[]) => all.map(d => d.dish_id).sort();
/** The tools and the screens show the same dishes, with the same facts, and these are the right ones. */
function agree(found: Match[], shown: Dish[], right: Known[]) {
  assert.ok(right.length, 'nothing to compare');
  assert.deepEqual(ids(found), right.map(d => d.id).sort());
  const facts = new Map(right.map(d => [d.id, d]));
  for (const m of found) {
    const d = facts.get(m.dish_id)!;
    assert.deepEqual([m.dish_name, m.restaurant_name, m.price_inr, m.eta_minutes, m.veg_type, m.jain_friendly, m.spice_level, m.allergens],
      [d.name, d.kitchen.name, d.price, d.minutes, d.mark, d.jain, d.spice, d.label]);
  }
  const fitting = shown.filter(d => facts.has(d.id));
  assert.equal(fitting.length, Math.min(right.length, 30));
  for (const d of fitting) {
    const m = found.find(m => m.dish_id === d.id)!;
    assert.deepEqual([d.name, d.kitchen, d.price, d.minutes, d.mark, d.jain, d.spice], [m.dish_name, m.restaurant_name, m.price_inr, m.eta_minutes, m.veg_type, m.jain_friendly, m.spice_level]);
  }
}
const soonest = (all: Match[]) => all.reduce((a, b) => (b.eta_minutes < a.eta_minutes ? b : a));
const cheapest = (all: Match[]) => all.reduce((a, b) => (b.price_inr < a.price_inr ? b : a));
/** Takes a dish to the review. */
const bring = async (me: Task['me'], dish_id: string, quantity = 1, constraints: object = {}) => {
  await me.use<Basket>('add_to_cart', { dish_id, quantity });
  return me.use<Basket>('preview_order', constraints);
};

const spicy = { min_spice: 3 };

task('1. "The quickest chicken biryani in Hyderabad. Money doesn\'t matter."', { diet: 'nonveg', allergens: [], city: 'Hyderabad' }, '20:00', async ({ me, page, known }) => {
  const found = await me.all({ with: ['chicken biryani'], sort_by: 'eta_minutes' });
  const right = known({ with: ['chicken biryani'] }).fits;
  agree(found, (await page.search({ with: ['chicken biryani'] })).dishes, right);
  assert.equal(found[0]!.eta_minutes, Math.min(...right.map(d => d.minutes)));
  const review = await bring(me, found[0]!.dish_id);
  assert.deepEqual([review.total_inr, review.eta_minutes, review.issues], [found[0]!.price_inr, found[0]!.eta_minutes, []]);
  const order = await me.use<Receipt>('place_order', { confirmation_id: review.confirmation_id });
  assert.deepEqual([order.status, order.total_inr, order.restaurant_name], ['PLACED', found[0]!.price_inr, found[0]!.restaurant_name]);
  assert.deepEqual((await me.use<Basket>('view_cart')).lines, []);
});

task('2. "I\'m vegetarian and pay ₹300 at most. Something spicy under ₹250, within 40 minutes."', { diet: 'veg', allergens: [], city: 'Delhi', budget: 300 }, '13:00', async ({ me, page, known }) => {
  const limits = { under_inr: 250, max_eta_minutes: 40 };
  const found = await me.all({ ...spicy, ...limits });
  agree(found, (await page.search({}, { taste: 'spicy', price: 249, minutes: 40 })).dishes, known({ with: ['spicy'] }, { price: 249, minutes: 40 }).fits);
  const review = await bring(me, found[0]!.dish_id, 1, limits);
  assert.ok(review.total_inr < 250 && review.eta_minutes! <= 40);
  assert.equal((await me.use<Receipt>('place_order', { confirmation_id: review.confirmation_id })).status, 'PLACED');
});

task('3. "We\'re Jain. A sweet without peanuts, please."', { diet: 'jain', allergens: [], city: 'Pune', budget: 1000 }, '20:00', async ({ me, page, known }) => {
  const found = await me.all({ with: ['sweet'], without: ['peanut'] });
  agree(found, (await page.search({}, { taste: 'sweet', avoid: ['peanut'] })).dishes, known({ with: ['sweet'] }, { avoid: ['peanut'] }).fits);
  const other = menu.find(d => d.kind === 'Gulab Jamun' && d.kitchen.id === found[0]!.restaurant_id)!;
  const no = await me.refused('add_to_cart', { dish_id: other.id, quantity: 1 });
  assert.equal(no.code, 'DIET_CONFLICT');
  assert.match(no.message, /^Gulab Jamun(?: \(\w+\))? isn't Jain, and that's not how you eat\. The order hasn't changed\.$/);
  assert.equal((await page.put(other.id, 1)).refused?.code, 'DIET_CONFLICT');
  assert.equal((await me.use<Basket>('add_to_cart', { dish_id: found[0]!.dish_id })).lines.length, 1);
});

task('4. "I eat eggs but no meat. A biryani in Chennai."', { diet: 'eggetarian', allergens: [], city: 'Chennai' }, '20:00', async ({ me, page, known }) => {
  const found = await me.all({ with: ['biryani'] });
  agree(found, (await page.search({ with: ['biryani'] })).dishes, known({ with: ['biryani'] }).fits);
  assert.ok(found.some(m => m.veg_type === 'egg') && !found.some(m => m.veg_type === 'nonveg'));
  const mutton = menu.find(d => d.kind === 'Mutton Biryani' && d.kitchen.id === found[0]!.restaurant_id)!;
  const no = await me.refused('add_to_cart', { dish_id: mutton.id });
  assert.equal(no.code, 'DIET_CONFLICT');
  assert.match(no.message, /has meat or fish/);
  assert.equal((await page.put(mutton.id, 1)).refused?.code, 'DIET_CONFLICT');
  // The menu says the same about every dish of this kitchen.
  const all = await me.use<Menu>('get_menu', { restaurant_id: mutton.kitchen.id });
  for (const d of all.dishes) assert.equal(d.eligible, d.veg_type !== 'nonveg', d.dish_name);
});

task('5. "I\'m allergic to milk and peanuts. Can I have something sweet?"', { diet: 'nonveg', allergens: ['milk', 'peanuts'], city: 'Pune', budget: 500 }, '20:00', async ({ me, page }) => {
  const { matches, nothing_fits: nothing } = await me.use<Found>('search_restaurants', { with: ['sweet'] });
  assert.deepEqual([matches, nothing!.code, nothing!.limits, [...nothing!.conflicting_allergens!].sort()], [[], 'ALLERGEN_CONFLICT', ['profile allergens'], ['dairy', 'peanut']]);
  assert.equal(nothing!.message, "Every sweet that's open now has dairy or peanut, and you avoid both.");
  const laid = await page.search({}, { taste: 'sweet' });
  assert.equal(laid.why!.says, nothing!.message);
  assert.ok(nothing!.closest.length && nothing!.closest.every(d => d.issues.includes('ALLERGEN_CONFLICT') && laid.dishes.some(other => other.id === d.dish_id)));
  // An extra exclusion can only add to the profile, and nothing in a call can take the allergy away.
  for (const exclude_allergens of [[], ['soy']]) assert.equal((await me.use<Found>('search_restaurants', { with: ['sweet'], exclude_allergens })).total_matches, 0);
  const sweet = nothing!.closest[0]!;
  const no = await me.refused('add_to_cart', { dish_id: sweet.dish_id });
  assert.equal(no.code, 'ALLERGEN_CONFLICT');
  assert.match(no.message, / has (?:dairy|peanut) on the label, and you avoid it\. The order hasn't changed\.$/);
  assert.equal((await page.put(sweet.dish_id, 1)).refused?.code, 'ALLERGEN_CONFLICT');
});

task('6. "Kadai paneer, and I have exactly this much."', { diet: 'veg', allergens: [], city: 'Bengaluru' }, '13:00', async ({ stranger }) => {
  const open = menu.filter(d => d.kitchen.city === 'Bengaluru' && d.kitchen.on && d.kind === 'Kadai Paneer' && d.kitchen.from < '13:00' && d.kitchen.from !== '18:00');
  const least = open.reduce((a, b) => (b.price < a.price ? b : a));
  const exact = await stranger({ diet: 'veg', allergens: [], city: 'Bengaluru', budget: least.price });
  assert.deepEqual(ids(await exact.all({ query: 'kadai paneer' })), open.filter(d => d.price === least.price).map(d => d.id).sort());
  // "Up to" includes the price, and "under" doesn't.
  assert.ok((await exact.all({ query: 'kadai paneer', max_price_inr: least.price })).length);
  const { nothing_fits: under } = await exact.use<Found>('search_restaurants', { query: 'kadai paneer', under_inr: least.price });
  assert.deepEqual([under!.code, under!.limits, under!.enough], ['BUDGET_EXCEEDED', ['under_inr'], { max_price_inr: least.price }]);
  const one = await exact.use<Basket>('add_to_cart', { dish_id: least.id });
  assert.equal(one.total_inr, least.price);
  const no = await exact.refused('add_to_cart', { operation: 'set', line_id: one.lines[0]!.line_id, quantity: 2 });
  const money = (n: number) => '₹' + n.toLocaleString('en-IN');
  assert.deepEqual([no.code, no.message], ['BUDGET_EXCEEDED', `That comes to ${money(least.price * 2)}, and the limit is ${money(least.price)}. The order hasn't changed.`]);
  const tight = await exact.refused('preview_order', { under_inr: least.price });
  assert.equal(tight.message, `That comes to ${money(least.price)}, and it has to be under ${money(least.price)}. Nothing was ordered.`);
  assert.equal((await exact.use<Basket>('preview_order', { max_price_inr: least.price })).total_inr, least.price);
});

task('7. "I have 25 minutes for lunch in Mumbai."', { diet: 'nonveg', allergens: [], city: 'Mumbai', budget: 600 }, '13:00', async ({ me, page, known }) => {
  const found = await me.all({ max_eta_minutes: 25 });
  agree(found, (await page.search({}, { minutes: 25 })).dishes, known({}, { minutes: 25 }).fits);
  const { nothing_fits: nothing } = await me.use<Found>('search_restaurants', { max_eta_minutes: 5 });
  const best = Math.min(...known({}).fits.map(d => d.minutes));
  assert.deepEqual([nothing!.code, nothing!.limits, nothing!.enough], ['ETA_EXCEEDED', ['max_eta_minutes'], { max_eta_minutes: best }]);
  assert.equal((await page.search({}, { minutes: 5 })).why!.says, nothing!.message);
  const quick = soonest(found);
  await me.use<Basket>('add_to_cart', { dish_id: quick.dish_id });
  const no = await me.refused('preview_order', { max_eta_minutes: quick.eta_minutes - 1 });
  assert.deepEqual([no.code, no.message], ['ETA_EXCEEDED', `That takes ${quick.eta_minutes} minutes, and the limit is ${quick.eta_minutes - 1}. Nothing was ordered.`]);
  assert.equal((await me.use<Basket>('preview_order', { max_eta_minutes: quick.eta_minutes })).eta_minutes, quick.eta_minutes);
});

task('8. "Something from Masala Point 100 for lunch." It opens at six.', { diet: 'nonveg', allergens: [], city: 'Hyderabad' }, '13:00', async ({ me, page }) => {
  const [dish] = menu.filter(d => d.kitchen.name === 'Masala Point 100');
  const { kitchen } = dish!;
  const { matches, nothing_fits: nothing } = await me.use<Found>('search_restaurants', { with: [kitchen.name] });
  assert.deepEqual([matches, nothing!.code, nothing!.opens_at], [[], 'RESTAURANT_CLOSED', '2026-12-21T12:30:00.000Z']);
  assert.match(nothing!.message, /Masala Point 100 .*6:00 pm/);
  const all = await me.use<Menu>('get_menu', { restaurant_id: kitchen.id });
  assert.ok(!all.is_open && all.dishes.length === 25 && all.dishes.every(d => !d.eligible && d.issues.includes('RESTAURANT_CLOSED')));
  const laid = await page.menu(kitchen.id);
  assert.deepEqual([laid.closed, laid.opens, laid.dishes.length], [true, '2026-12-21T12:30:00.000Z', 25]);
  const no = await me.refused('add_to_cart', { dish_id: dish!.id });
  assert.deepEqual([no.code, no.message], ['RESTAURANT_CLOSED', "Masala Point 100 is closed right now. It opens at 6:00 pm. The order hasn't changed."]);
  assert.equal((await page.put(dish!.id, 1)).refused?.code, 'RESTAURANT_CLOSED');
  // A kitchen that is switched off doesn't open later either.
  const off = menu.find(d => d.kitchen.city === 'Hyderabad' && !d.kitchen.on)!;
  assert.equal((await me.refused('add_to_cart', { dish_id: off.id })).message, `${off.kitchen.name} is closed right now and takes no orders. The order hasn't changed.`);
});

task('9. "A dal makhani, and a dessert from another kitchen."', { diet: 'veg', allergens: [], city: 'Pune' }, '20:00', async ({ me, page, known }) => {
  const dal = cheapest(await me.all({ query: 'dal makhani' }));
  const sweet = known({ with: ['sweet'] }).fits[0]!;
  const before = await me.use<Basket>('add_to_cart', { dish_id: dal.dish_id });
  const no = await me.refused('add_to_cart', { dish_id: sweet.id });
  assert.equal(no.code, 'MULTIPLE_RESTAURANTS');
  assert.deepEqual(await me.use<Basket>('view_cart'), before);
  await page.put(dal.dish_id, 1);
  assert.equal((await page.put(sweet.id, 1)).refused?.code, 'MULTIPLE_RESTAURANTS');
  // Only with the customer's yes, and then the first kitchen's dishes are gone.
  const after = await me.use<Basket>('add_to_cart', { dish_id: sweet.id, switch_restaurant: true });
  assert.deepEqual([after.lines.map(line => line.dish_id), after.total_inr, after.restaurant_name], [[sweet.id], sweet.price, sweet.kitchen.name]);
  const swapped = await page.put(sweet.id, 1, true);
  assert.deepEqual([swapped.lines.map(line => line.dish.id), swapped.total], [[sweet.id], sweet.price]);
});

task('10. "Two jeera rice. No wait, three." It was reviewed for two.', { diet: 'nonveg', allergens: [], city: 'Delhi' }, '20:00', async ({ me, page }) => {
  const rice = cheapest(await me.all({ query: 'jeera rice' }));
  const two = await bring(me, rice.dish_id, 2);
  const three = await me.use<Basket>('add_to_cart', { operation: 'set', line_id: two.lines[0]!.line_id, quantity: 3 });
  const no = await me.refused('place_order', { confirmation_id: two.confirmation_id });
  assert.deepEqual([no.code, no.message], ['STALE_PREVIEW', 'The order or the profile has changed since the review. Nothing was ordered. Call preview_order again.']);
  assert.equal((await me.use<Basket>('view_cart')).total_inr, three.total_inr);
  const again = await me.use<Basket>('preview_order');
  assert.equal(again.total_inr, rice.price_inr * 3);
  assert.equal((await me.use<Receipt>('place_order', { confirmation_id: again.confirmation_id })).total_inr, rice.price_inr * 3);
  await page.put(rice.dish_id, 2);
  const { review } = await page.review();
  await page.put(rice.dish_id, 3);
  assert.equal((await page.place(review)).refused?.code, 'STALE_PREVIEW');
  assert.deepEqual(await page.orders(), []);
});

task('11. "Order it." The yes comes six minutes after the review, and once after closing time.', { diet: 'nonveg', allergens: [], city: 'Bengaluru' }, '22:50', async ({ me, page, pass }) => {
  const dosa = cheapest((await me.all({ query: 'masala dosa' })).filter(m => menu.find(d => d.id === m.dish_id)!.kitchen.to === '23:00'));
  const first = await bring(me, dosa.dish_id);
  assert.equal(Date.parse(first.expires_at), Date.parse('2026-12-21T22:55:00+05:30'));
  await page.put(dosa.dish_id, 1);
  const { review } = await page.review();
  pass(360);
  const late = await me.refused('place_order', { confirmation_id: first.confirmation_id });
  assert.deepEqual([late.code, late.message], ['EXPIRED_CONFIRMATION', 'The review ran out after five minutes. Nothing was ordered. Call preview_order again.']);
  assert.equal((await page.place(review)).refused?.code, 'EXPIRED_CONFIRMATION');
  const second = await me.use<Basket>('preview_order');
  const { review: newer } = await page.review();
  pass(270);
  const closed = await me.refused('place_order', { confirmation_id: second.confirmation_id });
  assert.deepEqual([closed.code, closed.message], ['RESTAURANT_CLOSED', `${dosa.restaurant_name} is closed right now. It opens at 10:00 am. Nothing was ordered.`]);
  assert.equal((await page.place(newer)).refused?.code, 'RESTAURANT_CLOSED');
  assert.deepEqual(await page.orders(), []);
});

task('12. "Butter chicken for the whole office." It costs more than ₹2,000.', { diet: 'nonveg', allergens: [], city: 'Pune' }, '13:00', async ({ me, page }) => {
  const butter = cheapest(await me.all({ query: 'butter chicken' }));
  const many = Math.floor(2000 / butter.price_inr) + 1;
  const review = await bring(me, butter.dish_id, many);
  const total = butter.price_inr * many;
  const confirmation = { confirmation_id: review.confirmation_id };
  const ask = await me.refused('place_order', confirmation);
  assert.deepEqual([ask.code, ask.total_inr, ask.message],
    ['EXTRA_CONFIRMATION_REQUIRED', total, `This order costs ₹${total.toLocaleString('en-IN')}. Above ₹2,000 the customer has to say yes a second time. Nothing was ordered yet.`]);
  // Neither another sum nor the challenge alone is a yes.
  assert.equal((await me.refused('place_order', { ...confirmation, challenge_id: ask.challenge_id, acknowledged_total_inr: total - 1 })).code, 'INVALID_ACKNOWLEDGEMENT');
  assert.equal((await me.refused('place_order', { ...confirmation, challenge_id: ask.challenge_id })).code, 'INVALID_ACKNOWLEDGEMENT');
  const order = await me.use<Receipt>('place_order', { ...confirmation, challenge_id: ask.challenge_id, acknowledged_total_inr: total });
  assert.deepEqual([order.status, order.total_inr], ['PLACED', total]);
  await page.put(butter.dish_id, many);
  const { review: own } = await page.review();
  const { again } = await page.place(own);
  assert.equal(again!.total, total);
  assert.equal((await page.place(own, again)).orders.length, 1);
});

task('13. "Order the paneer." The line drops, and the assistant sends it again.', { diet: 'veg', allergens: ['soy'], city: 'Delhi', budget: 700 }, '20:00', async ({ me, page }) => {
  const paneer = cheapest(await me.all({ query: 'paneer' }));
  assert.ok(!paneer.allergens.includes('soy'));
  const { confirmation_id } = await bring(me, paneer.dish_id);
  const [a, b] = await Promise.all([me.use<Receipt>('place_order', { confirmation_id }), me.use<Receipt>('place_order', { confirmation_id })]);
  const later = await me.use<Receipt>('place_order', { confirmation_id });
  assert.deepEqual([b.order_id, later.order_id], [a.order_id, a.order_id]);
  await page.put(paneer.dish_id, 1);
  const { review } = await page.review();
  const both = await Promise.all([page.place(review), page.place(review)]);
  assert.equal(both[0].order, both[1].order);
  assert.equal((await page.orders()).length, 1);
  // An edit that is sent twice counts once as well.
  const twice = { dish_id: paneer.dish_id, quantity: 1, operation_id: 'the same edit' };
  assert.deepEqual(await me.use<Basket>('add_to_cart', twice), await me.use<Basket>('add_to_cart', twice));
  assert.equal((await me.use<Basket>('view_cart')).lines[0]!.quantity, 1);
});

task('14. "Where\'s my food?" From the order to the door.', { diet: 'nonveg', allergens: [], city: 'Mumbai' }, '20:00', async ({ me, page, stranger, pass }) => {
  const fish = soonest(await me.all({ query: 'fish fry' }));
  const { confirmation_id, eta_minutes } = await bring(me, fish.dish_id);
  const { order_id } = await me.use<Receipt>('place_order', { confirmation_id });
  await page.put(fish.dish_id, 1);
  await page.place((await page.review()).review);
  let passed = 0;
  for (const [seconds, status] of [[0, 'PLACED'], [15, 'ACCEPTED'], [60, 'PREPARING'], [eta_minutes! * 45, 'OUT_FOR_DELIVERY'], [eta_minutes! * 60, 'DELIVERED']] as const) {
    pass(seconds - passed);
    passed = seconds;
    const now = await me.use<Receipt>('track_order', { order_id });
    assert.deepEqual([now.status, now.can_cancel, now.total_inr], [status, seconds < 60, fish.price_inr]);
    assert.equal((await page.orders())[0]!.status, status);
  }
  // Nobody else can see it.
  assert.equal((await (await stranger()).refused('track_order', { order_id })).code, 'ORDER_NOT_FOUND');
});

task('15. "Cancel it." Once in time, and once too late.', { diet: 'jain', allergens: [], city: 'Hyderabad' }, '20:00', async ({ me, page, stranger, pass }) => {
  const [chaat] = await me.all({ query: 'sprouts chaat' });
  const buy = async () => me.use<Receipt>('place_order', { confirmation_id: (await bring(me, chaat!.dish_id)).confirmation_id });
  const click = async () => { await page.put(chaat!.dish_id, 1); return (await page.place((await page.review()).review)).order; };
  const [first, own] = [await buy(), await click()];
  pass(59);
  assert.equal((await (await stranger()).refused('cancel_order', { order_id: first.order_id })).code, 'ORDER_NOT_FOUND');
  // Sending it twice does no harm.
  for (let i = 0; i < 2; i++) assert.equal((await me.use<Receipt>('cancel_order', { order_id: first.order_id })).status, 'CANCELLED');
  assert.equal((await page.cancel(own)).orders[0]!.status, 'CANCELLED');
  const [second, mine] = [await buy(), await click()];
  pass(60);
  const no = await me.refused('cancel_order', { order_id: second.order_id });
  assert.deepEqual([no.code, no.message], ['TOO_LATE_TO_CANCEL', "The kitchen has started cooking, so this order can't be cancelled any more."]);
  assert.equal((await page.cancel(mine)).refused?.code, 'TOO_LATE_TO_CANCEL');
  assert.equal((await me.use<Receipt>('track_order', { order_id: second.order_id })).status, 'PREPARING');
});

task('When nothing fits, the tools say which limit is in the way and how far off the nearest dish is.', { diet: 'nonveg', allergens: [], city: 'Pune' }, '20:00', async ({ me, known }) => {
  const [all, paneer, sweets] = [known({}).fits, known({ with: ['paneer'] }).fits, known({ with: ['sweet'] }).fits];
  const most = (dishes: Known[], by: (d: Known) => number) => Math.max(...dishes.map(by));
  const least = (dishes: Known[], by: (d: Known) => number) => Math.min(...dishes.map(by));
  const near = least(sweets, d => d.kitchen.km).toFixed(1);
  const cases: [object, string, string[], RegExp][] = [
    [{ min_rating: 5 }, 'NOT_AVAILABLE', ['min_rating'], new RegExp(`^The best open kitchen is rated ${most(all, d => d.kitchen.rating)}, and you asked for 5 or higher\\. `)],
    [{ with: ['paneer'], min_dish_rating: 5 }, 'NOT_AVAILABLE', ['min_dish_rating'], new RegExp(`^The best rated paneer that's open now has ${most(paneer, d => d.rating)}, and you asked for 5 or higher\\. `)],
    [{ with: ['sweet'], ranges: { distance_km: { at_most: 1 } } }, 'NOT_AVAILABLE', ['ranges.distance_km'], new RegExp(`^The nearest open kitchen that has anything sweet is ${near} km away, and you asked for 1 km or less\\. `)],
    [{ ranges: { prep_minutes: { under: 10 } } }, 'NOT_AVAILABLE', ['ranges.prep_minutes'], new RegExp(`^The quickest dish that's open now takes ${least(all, d => d.cooking)} minutes to cook, and you asked for less than 10 minutes\\. `)],
    [{ ranges: { total_inr: { over: 5000 } } }, 'NOT_AVAILABLE', ['ranges.total_inr'], new RegExp(`^The most expensive dish that's open now costs ₹${most(all, d => d.price)}, and you asked for more than ₹5,000\\. `)],
    [{ ranges: { price_band: { at_least: 4 } } }, 'NOT_AVAILABLE', ['ranges.price_band'], new RegExp(`^The most expensive open kitchen is in price band ${most(all, d => d.kitchen.band)}, and you asked for 4 or more\\. `)],
    [{ with: ['paneer'], open_at: '23:30' }, 'NOT_AVAILABLE', ['open_at'], /^No kitchen in Pune that has paneer is open at 11:30 pm\.$/],
    [{ max_price_inr: 20 }, 'BUDGET_EXCEEDED', ['max_price_inr'], new RegExp(`^The cheapest dish that's open now costs ₹${least(all, d => d.price)}, and your limit is ₹20\\.$`)],
    [{ with: ['idli', 'biryani'], min_rating: 4 }, 'NOT_AVAILABLE', [], /^No open kitchen in Pune has idli biryani from a kitchen rated 4 or higher right now\. /],
    [{ city: 'Mumbai' }, 'OUTSIDE_DELIVERY_CITY', [], /^Your account is set to Pune, /],
    [{ restaurant_id: 'R001' }, 'OUTSIDE_DELIVERY_CITY', [], /^Chaat Hub 1 is in Bengaluru and doesn't deliver to Pune\.$/],
    [{ restaurant_id: 'R999' }, 'NOT_AVAILABLE', [], /^No kitchen has this ID\.$/],
  ];
  for (const [args, code, limits, message] of cases) {
    const { total_matches, nothing_fits: nothing } = await me.use<Found>('search_restaurants', args);
    assert.deepEqual([total_matches, nothing!.code, nothing!.limits], [0, code, limits], JSON.stringify(args));
    assert.match(nothing!.message, message);
    // The dish in the question can be ordered, and it is the one that comes nearest.
    if (nothing!.instead) assert.ok(all.some(d => d.id === nothing!.instead!.dish_id) && nothing!.message.endsWith('?'));
  }
});

test('an evening kitchen that will be open at that hour is worth waiting for', async () => {
  const place = await meet(db, { diet: 'nonveg', allergens: [], city: 'Hyderabad' }, '13:00');
  try {
    const { nothing_fits: nothing } = await (await place.assistant()).use<Found>('search_restaurants', { open_at: '00:30' });
    assert.deepEqual([nothing!.code, nothing!.message, nothing!.opens_at],
      ['RESTAURANT_CLOSED', "The kitchens in Hyderabad that are open at 12:30 am don't open before 6:00 pm.", '2026-12-21T12:30:00.000Z']);
  } finally {
    await place.leave();
  }
});
