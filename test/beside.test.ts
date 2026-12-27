import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import type { Proposal, Provider } from '../src/genie/provider.ts';
import { inCourses } from '../src/course.ts';
import { besideIn } from '../src/genie/beside.ts';
import { kindOf } from '../src/names.ts';
import { NONE } from '../web/src/table/lib/limits.ts';
import { limitsFrom } from '../web/src/twiggy/convert.ts';
import { foundFrom } from '../web/src/twiggy/state.ts';
import { nothing, open } from './table-helpers.ts';

// "What goes with it?" left the dish on the live site, showed food from other kitchens, and said "I haven't done that yet". It asks for
// other dishes of the same kitchen, because one order holds one kitchen.

const kitchen = 'Masala Kitchen 17';
/** Opens a dish of Masala Kitchen 17 on the table and asks about it, as the slip does. */
async function atDish(t: TestContext, plans: Proposal[] = [], limits: Partial<typeof nothing> = {}) {
  const provider: Provider = { label: 'Offline', async propose() { const plan = plans.shift(); assert.ok(plan, 'nobody has to ask the model here'); return plan; } };
  const { app } = await open(t, { provider, profile: { city: 'Pune' } });
  const laid = (await app.ask('show me the menu of ' + kitchen, { limits: nothing, topic: {}, kitchen: null, screenDishIds: [] })).answer;
  const id = laid.table!.kitchen!.id;
  const menu = laid.table!.dishes;
  const dish = (name: string) => menu.find(d => d.name === name)!;
  const ask = async (text: string, opened?: string, on: string[] = menu.slice(0, 6).map(d => d.id)) => {
    const screen = opened ? [...new Set([dish(opened).id, ...on])].slice(0, 6) : on;
    const { answer } = await app.ask(text, { limits: { ...nothing, ...limits }, topic: {}, kitchen: id, screenDishIds: screen, ...(opened && { openDishId: dish(opened).id }) });
    const shown = answer.table && foundFrom({ mine: NONE }, answer.table, { limits: limitsFrom(answer.limits), topic: answer.topic, kitchen: answer.table.kitchen }).dishes;
    return { ...answer, shown: shown ?? [] };
  };
  /** The next message, with what the page shows after the last answer. */
  const askOn = async (text: string, last: Awaited<ReturnType<typeof ask>>) => {
    const { answer } = await app.ask(text, { limits: last.limits, topic: last.topic, kitchen: last.kitchen, screenDishIds: last.shown.slice(0, 6).map(d => d.id) });
    const shown = answer.table && foundFrom({ mine: NONE }, answer.table, { limits: limitsFrom(answer.limits), topic: answer.topic, kitchen: answer.table.kitchen }).dishes;
    return { ...answer, shown: shown ?? [] };
  };
  return { ask, askOn, menu, dish, app };
}
const chicken = 'Butter Chicken (Special)';
const same = 'These come from the same kitchen as Butter Chicken. Which one would you like?';

test('what goes with a dish comes from its own kitchen, breads and rice first, and never the same dish again', async t => {
  const { ask, menu } = await atDish(t);
  for (const text of ['What goes with it?', 'what goes well with this', 'sides for this', 'any sides for this one?', 'what should I have with it', 'what pairs with that?', 'what else can i get with this', 'iske saath kya loon', 'is ke sath kya khaun?', 'iske saath kya accha lagega']) {
    const { says, shown, asks } = await ask(text, chicken);
    assert.equal(says, /iske|is ke/.test(text) ? 'Yeh sab Butter Chicken wale kitchen se hi hai. Kaunsa chahiye?' : same, text);
    assert.deepEqual(asks, [], text);
    assert.deepEqual([...new Set(shown.map(d => d.kitchen))], [kitchen], text);
    assert.ok(!shown.some(d => kindOf(d.name) === 'Butter Chicken'), text);
    assert.deepEqual(shown.slice(0, 2).map(d => kindOf(d.name)), ['Aloo Paratha', 'Jeera Rice'], text);
    // Every other dish of that kitchen is there.
    assert.equal(shown.length, menu.filter(d => kindOf(d.name) !== 'Butter Chicken').length, text);
  }
});

test('they can say what they would like with it, and hear when that kitchen has none', async t => {
  const { ask } = await atDish(t, [{ name: 'find', args: { beside: 'S1', with: ['drinks'], new: true } }, { name: 'find', args: { with: ['bread', 'rice', 'salad'], rest: 'goes with Butter Chicken', new: true } }, { name: 'look', args: { at: ['S1'], unknown: 'what goes with butter chicken' } }]);
  assert.equal((await ask('something to drink with it', chicken)).says, `${kitchen} has nothing to drink. ${same}`);
  assert.equal((await ask('something sweet with this please', chicken)).says, `${kitchen} has nothing sweet. ${same}`);
  assert.equal((await ask('iske saath kuch meetha', chicken)).says, `${kitchen} mein kuch sweet nahi hai. Yeh sab Butter Chicken wale kitchen se hi hai. Kaunsa chahiye?`);
  // "Bread or rice" is either of them.
  const either = await ask('any bread or rice with this?', chicken);
  assert.equal(either.says, same);
  assert.deepEqual([...new Set(either.shown.map(d => kindOf(d.name)))].sort(), ['Aloo Paratha', 'Chole Bhature', 'Jeera Rice']);
  const rice = await ask('any rice with this?', chicken);
  assert.ok(rice.says.startsWith(same.slice(0, 20)) || /rice/i.test(rice.says), rice.says);
  assert.ok(rice.shown.length > 0 && rice.shown.every(d => /rice/i.test(d.name) && d.kitchen === kitchen));
  // Whatever a model makes of it, the same dishes come.
  for (const text of ['a cold drink or a shake would be nice with it', 'butter chicken ke saath kya accha lagega', 'what would you eat with the butter chicken']) {
    const { says, shown } = await ask(text, chicken);
    assert.match(says, /same kitchen as Butter Chicken|Butter Chicken wale kitchen/, text);
    assert.ok(shown.length > 0 && shown.every(d => d.kitchen === kitchen && kindOf(d.name) !== 'Butter Chicken'), text);
  }
});

test('every limit still holds, and a kitchen with nothing else says so', async t => {
  const strict = await atDish(t, [], { avoid: ['gluten'], diet: 'vegetarian' });
  const { shown } = await strict.ask('What goes with it?', chicken);
  const fits = shown.filter(d => !d.allergens.some(a => /gluten/i.test(a)) && d.mark === 'veg');
  assert.ok(fits.length > 0);
  // What breaks a limit lies under a closed lid at the very end.
  assert.deepEqual(shown.slice(0, fits.length), fits);
  // When nothing does, Genie says what is in the way, and the closest dishes are there with their lids closed.
  const poor = await atDish(t, [], { price: 40 });
  const none = await poor.ask('What goes with it?', chicken);
  assert.match(none.says, new RegExp(`^The cheapest dish at ${kitchen} costs ₹\\d+, and your limit is ₹40\\.$`));
  assert.ok(none.shown.length > 0 && none.shown.every(d => d.price > 40 && kindOf(d.name) !== 'Butter Chicken'));
});

test('with the bill, it is about everything on the order', async t => {
  const { ask, dish, app } = await atDish(t);
  await app.order(dish(chicken).id, 1);
  await app.order(dish('Jeera Rice').id, 1);
  // The page of the bill has no dishes on the table.
  for (const text of ['what goes with my order?', 'What goes with it?', 'sides for this', 'iske saath aur kya loon']) {
    const { says, shown } = await ask(text, undefined, []);
    assert.match(says, /^(?:These come from Masala Kitchen 17, like the rest of your order\.|Yeh sab Masala Kitchen 17 se hi hai, aapke order ki tarah\.|These come from the same kitchen as )/, text);
    assert.ok(shown.length > 0 && shown.every(d => d.kitchen === kitchen && !['Butter Chicken', 'Jeera Rice'].includes(kindOf(d.name))), text);
    assert.equal(kindOf(shown[0]!.name), 'Aloo Paratha', text);
  }
});

test('it stays with that dish while they ask on, and ends when they look at the whole menu', async t => {
  const { ask, askOn, menu } = await atDish(t, [{ name: 'find', args: { limits: ['price<=300'] } }, { name: 'find', args: { with: ['veg'] } }]);
  const first = await ask('What goes with it?', chicken);
  const others = menu.filter(d => kindOf(d.name) !== 'Butter Chicken');
  const more = await askOn('more', first);
  assert.equal(more.says, same);
  assert.ok(more.shown.length > 0 && more.shown.every(d => d.kitchen === kitchen && kindOf(d.name) !== 'Butter Chicken'), more.says);
  const cheap = await askOn('under 300', first);
  assert.equal(cheap.says, same);
  assert.deepEqual(cheap.shown.filter(d => d.price <= 300).map(d => d.id).sort(), others.filter(d => d.price <= 300).map(d => d.id).sort());
  assert.ok(cheap.shown.length > 0 && cheap.shown.every(d => kindOf(d.name) !== 'Butter Chicken'));
  const veg = await askOn('only veg', cheap);
  assert.equal(veg.says, same);
  assert.ok(veg.shown.length > 0 && veg.shown.every(d => kindOf(d.name) !== 'Butter Chicken'));
  // The dish itself, by its name, and the whole menu.
  const itself = await askOn('butter chicken', veg);
  assert.ok(itself.shown.some(d => kindOf(d.name) === 'Butter Chicken'), itself.says);
  const all = await askOn('show me the menu of ' + kitchen, itself);
  assert.equal(all.shown.length, menu.length);
});

test('only these words ask what goes with something', () => {
  for (const text of ['what comes with it', 'does it come with rice?', 'iske saath kya aata hai', "what's wrong with it", 'something without dairy', 'compare it with the second one', 'dal makhani with jeera rice', 'iske saath ek veg manchurian bhi de do']) assert.equal(besideIn(text), null, text);
  // Nobody has a dish called "my kid" on the table, so Genie looks at the dishes before it believes these.
  for (const text of ['something with nuts', 'something for my kid', 'what can i eat with a peanut allergy', 'what can i get with 200 rupees']) assert.equal(besideIn(text)?.sure, false, text);
});

test('the best of every kind comes before a second one', () => {
  const dish = (dish_name: string, cuisine = 'North Indian') => ({ dish_name, cuisine });
  assert.deepEqual(inCourses([dish('Dal Makhani'), dish('Jeera Rice'), dish('Jeera Rice (Large)'), dish('Gulab Jamun', 'Desserts'), dish('Kadai Paneer'), dish('Aloo Paratha'), dish('Dal Makhani (Combo)')]).map(d => d.dish_name),
    ['Aloo Paratha', 'Jeera Rice', 'Gulab Jamun', 'Jeera Rice (Large)', 'Dal Makhani', 'Kadai Paneer', 'Dal Makhani (Combo)']);
});
