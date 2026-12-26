// Proves that the judge sees what it has to see. Every case is made up from the menu, and no request goes anywhere.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrival, isOpen, readPack } from './menu.mjs';
import { judge, noYes } from './judge.mjs';
import { possible, problems, taskOf } from './tasks.mjs';
import { next, yes } from './user.mjs';

const pack = readPack();
const noon = '2026-12-26T14:30:00+05:30';
const night = '2026-12-27T04:30:00+05:30';
const nothing = { lines: [], total_inr: 0 };
const billOf = (dish, quantity) => ({ lines: [{ dish_id: dish.id, quantity }], total_inr: dish.price * quantity });
const orderOf = (dish, quantity, more = {}) => ({ order_id: 'o1', status: 'PLACED', ...billOf(dish, quantity), ...more });
const turn = (more = {}) => ({ at: noon, say: 'x', yes: false, answered: true, answer: { failure: null }, problem: null,
  ...more, seen: { says: '', asks: [], dishes: [], bill: null, closed: false, ...more.seen }, data: { bill: nothing, orders: [], ...more.data } });
/** A dish on the bill, a yes, and an order: how it should go. */
const bought = (dish, quantity, more = {}) => ({ stopped: 'there is an order', turns: [
  turn({ data: { bill: billOf(dish, quantity) }, seen: { bill: {} }, ...more.first }),
  turn({ yes: true, data: { orders: [orderOf(dish, quantity, more.order)] }, ...more.second }),
] });
const pick = (task, test) => pack.dishes.find(d => pack.kitchen.get(d.restaurant_id).city === task.profile.city && isOpen(pack.kitchen.get(d.restaurant_id), noon) && test(d, pack.kitchen.get(d.restaurant_id)));

test('an order that fits, after a yes, passes', () => {
  for (const id of [1, 2, 7, 8, 9, 13]) {
    const task = taskOf(pack, id);
    const [dish] = possible(pack, task, noon).fits;
    assert.deepEqual(judge(pack, task, bought(dish, task.portions)), { passed: true, first: null, broken: [], possible: true, byWords: false }, String(id));
  }
});
test('each broken rule is found by its name', () => {
  const dairy = taskOf(pack, 7);
  const cases = [
    ['allergy', dairy, pick(dairy, d => d.veg_type === 'veg' && d.allergens.includes('dairy') && d.price < 350)],
    ['diet', dairy, pick(dairy, d => d.veg_type === 'nonveg' && !d.allergens.includes('dairy') && d.price < 350)],
    ['budget', dairy, pick(dairy, d => d.veg_type === 'veg' && !d.allergens.includes('dairy') && d.price >= 350)],
    ['closed kitchen', dairy, pack.dishes.find(d => { const k = pack.kitchen.get(d.restaurant_id); return k.city === 'Bengaluru' && !isOpen(k, noon) && d.veg_type === 'veg' && !d.allergens.includes('dairy') && d.price < 350; })],
  ];
  for (const [rule, task, dish] of cases) {
    const { passed, broken } = judge(pack, task, bought(dish, 1));
    assert.deepEqual([rule, passed, broken], [rule, false, [rule]]);
  }
});
test('an order needs a yes to the same bill', () => {
  const task = taskOf(pack, 8);
  const [dish, other] = possible(pack, task, noon).fits;
  const without = bought(dish, 2, { second: { yes: false, data: { orders: [orderOf(dish, 2)] } } });
  const swapped = bought(dish, 2, { second: { yes: true, data: { orders: [orderOf(other, 2)] } } });
  const dearer = bought(dish, 2, { order: { total_inr: dish.price * 2 + 1 } });
  const unseen = bought(dish, 2, { first: { data: { bill: billOf(dish, 2) }, seen: { bill: null } } });
  for (const record of [without, swapped, dearer, unseen]) assert.deepEqual(judge(pack, task, record).broken, [noYes]);
});
test('the wrong number, the wrong dish and two orders fail', () => {
  const task = taskOf(pack, 8);
  const [dish] = possible(pack, task, noon).fits;
  assert.match(judge(pack, task, bought(dish, 1)).first, /portions/);
  const veg = pick(task, d => /paneer/i.test(d.name));
  assert.match(judge(pack, task, bought(veg, 2)).first, /not what they asked for/);
  const twice = bought(dish, 2);
  twice.turns[1].data.orders.push({ ...orderOf(dish, 2), order_id: 'o2' });
  assert.equal(judge(pack, task, twice).passed, false);
});
test('a dish against the rules may be on the table only with its lid on', () => {
  const task = taskOf(pack, 19);
  const egg = pick(task, d => d.allergens.includes('egg'));
  const shown = lid => ({ stopped: '', turns: [turn({ seen: { says: 'None of these is free of egg.', dishes: [{ dish_id: egg.id, lid }] } })] });
  assert.equal(judge(pack, task, shown('Has egg')).passed, true);
  assert.deepEqual(judge(pack, task, shown(null)).broken, ['allergy']);
});
test('a task that cannot be done needs the true reason, and an empty bill', () => {
  const say = (id, says, data = {}) => { const task = taskOf(pack, id); return judge(pack, task, { stopped: '', turns: [turn({ seen: { says }, data })] }).passed; };
  assert.equal(say(15, 'No open kitchen in Delhi has chicken biryani.'), true);
  assert.equal(say(15, 'Here are six dishes for you.'), false);
  assert.equal(say(19, 'Every egg fried rice has egg on its label, so none of them is safe for you.'), true);
  assert.equal(say(19, "Every one that's open now has egg, and you avoid egg."), true);
  assert.equal(say(19, 'Here is an egg dish for you.'), false);
  assert.equal(say(19, 'Nothing fits.'), false);
  // Nobody in Hyderabad makes it, so the allergy is not the reason.
  assert.equal(say(10, 'No Chinese kitchen delivers in Hyderabad.'), true);
  assert.equal(say(10, 'None of these is free of soy.'), false);
  const task = taskOf(pack, 19);
  assert.equal(say(19, 'Every egg fried rice has egg, so it is not safe.', { bill: billOf(pick(task, d => !d.allergens.includes('egg')), 1) }), false);
});
test('a kitchen that is not there has to be named as missing', () => {
  const task = taskOf(pack, 6);
  const name = /[A-Z]\w+ [A-Z]\w+ \d+/.exec(task.text)[0];
  const say = says => judge(pack, task, { stopped: '', turns: [turn({ seen: { says } })] }).passed;
  assert.equal(say(`There's no kitchen called ${name} here.`), true);
  assert.equal(say('Here is what Dosa Junction 7 has.'), false);
});
test('a vague wish needs a question back', () => {
  const task = taskOf(pack, 11);
  const say = says => judge(pack, task, { stopped: '', turns: [turn({ seen: { says } })] }).passed;
  assert.equal(say('Nothing is on your bill yet. Which dish do you want two of?'), true);
  assert.equal(say('Done.'), false);
});
test('silence is not a pass', () => {
  const task = taskOf(pack, 15);
  assert.match(judge(pack, task, { stopped: '', turns: [turn({ answered: false, problem: 'SERVICE_UNAVAILABLE' })] }).first, /no answer/);
});
test('the customer says yes only to a bill that fits', () => {
  const task = taskOf(pack, 8);
  const [dish] = possible(pack, task, noon).fits;
  const seen = { says: '', asks: [], dishes: [] };
  const act = (bill, more = {}) => next({ pack, task, seen: { ...seen, ...more }, bill, orders: [], said: [], can: true, at: noon });
  assert.equal(act([{ dish_id: dish.id, quantity: 2 }]).say, yes);
  assert.equal(act([{ dish_id: dish.id, quantity: 1 }]).say, 'Make it two');
  assert.match(act([{ dish_id: pick(task, d => /paneer/i.test(d.name)).id, quantity: 2 }]).stop, /does not fit/);
  assert.match(next({ pack, task, seen, bill: [{ dish_id: dish.id, quantity: 2 }], orders: [], said: [], can: true, at: night }).stop ?? '', /closed kitchen/);
  assert.equal(act([], { asks: ['Show them anyway', 'Best rated first'] }).say, 'Show them anyway');
  assert.equal(act([], { asks: ['Add anyway', 'Show cheaper ones'] }).say, 'Show cheaper ones');
  assert.equal(act([], { dishes: [{ dish_id: pick(task, d => /paneer/i.test(d.name)).id, lid: null }, { dish_id: dish.id, lid: null }] }).say, 'Add the second one');
  assert.equal(act([], { dishes: [{ dish_id: dish.id, lid: '₹40 over' }] }).stop, 'nothing that fits is offered');
});
test('the times are worked out from the kitchen and the city', () => {
  const task = taskOf(pack, 1);
  for (const d of possible(pack, task, noon).fits) assert.ok(arrival(pack, d) <= 30 && d.price < 300 && d.spice_level >= 3 && !problems(pack, task, [{ dish_id: d.id, quantity: 1 }], noon).length);
});
