import { test } from 'node:test';
import assert from 'node:assert/strict';
import { change, find, guided, said, type Call } from './guided.ts';

// "Which one do you mean?" and "How many would you like?" are about dishes on the order. The change waits for the answer, and the
// answer finishes it by itself: no model hears "the first one" as another dish from the table.

type Talk = Awaited<ReturnType<typeof guided>>;
const paneer = 'Kadai Paneer (Special)', dal = 'Dal Makhani', chicken = 'Butter Chicken (Special)', rice = 'Jeera Rice';
/** Dishes from one kitchen, in this order. The first has dairy and is spicy, and the rice is neither. */
const ordered = async (t: Parameters<typeof guided>[0], ...names: string[]) => {
  const page = await guided(t);
  let now: string[] = [];
  for (const name of names) {
    const kind = name.replace(/ \(.*/, '');
    await page.say(`${kind} from Masala Kitchen 17`, find({ with: [kind, 'Masala Kitchen 17'] }));
    const i = page.now().dishes.findIndex(dish => dish.name === name);
    now = (await page.say(`add the ${['first', 'second', 'third', 'fourth', 'fifth', 'sixth'][i]} one`, change('add', { dish: `S${i + 1}` }))).bill;
  }
  assert.deepEqual(now, names.map(name => '1 ' + name));
  return page;
};
/** What the bill says, with a model that would do something else if anybody asked it. */
const wrong = [change('add', { dish: 'S1' }), change('add', { dish: 'S1' })];
const bill = async (page: Talk, text: string, ...calls: Call[]) => (await page.say(text, ...(calls.length ? calls : wrong))).bill;

test('dishes on the order are counted in the order in which people see them', async t => {
  // An order that comes about by chance would be right one time in three.
  for (const [text, left] of [['take the second one off my order', [paneer, chicken]], ['remove the first one', [dal, chicken]], ['take off the last one', [paneer, dal]], ['doosra wala hata do', [paneer, chicken]], ['remove the third one', [paneer, dal]]] as const) {
    const page = await ordered(t, paneer, dal, chicken);
    assert.deepEqual((await bill(page, text, change('remove', { line: `B${1 + [paneer, dal, chicken].findIndex(name => !(left as readonly string[]).includes(name))}` }))), left.map(name => '1 ' + name), text);
  }
});

test('the answer to "Which one do you mean?" finishes the change', async t => {
  const without = (name: string) => [paneer, rice].filter(other => other !== name).map(other => '1 ' + other);
  for (const [text, left] of [
    ['the first one', without(paneer)], ['first', without(paneer)], ['the second', without(rice)], ['the paneer one', without(paneer)], ['kadai paneer', without(paneer)], ['paneer wala', without(paneer)], ['rice', without(rice)], ['the cheaper one', without(paneer)],
    ['the one without dairy', without(rice)], ['the spicy one', without(paneer)], ['no, the rice', without(rice)], ['I meant the rice', without(rice)], [paneer, without(paneer)], ['keep the rice', without(paneer)], ['both', []], ['the rice and the paneer', []],
    ['neither', without('')], ['no, leave it', without('')], ['no', without('')], ['dono rehne do', without('')],
  ] as [string, string[]][]) {
    const page = await ordered(t, paneer, rice);
    const { says, asks } = await page.say('take one off', change('remove', { count: 1 }));
    assert.equal(says, `Which one do you mean: ${paneer} or ${rice}?`);
    // Both have a button, which says the name.
    assert.deepEqual(asks, [paneer, rice]);
    const answer = await page.say(text, ...wrong);
    assert.deepEqual(answer.bill, left, `${text}: ${answer.says}`);
    // Whoever points at the one without dairy still eats dairy.
    assert.deepEqual(answer.limits.avoid, [], text);
  }
});

test('whoever talks about something else after the question gets that, and nothing goes', async t => {
  const page = await ordered(t, paneer, rice);
  await page.say('take one off', change('remove', { count: 1 }));
  const { bill: left, table, limits } = await page.say('no dairy, please');
  assert.deepEqual([left.length, limits.avoid], [2, ['dairy']], 'an allergy is no answer');
  assert.ok(!table || page.now().dishes.length);
  await page.say('take one off', change('remove', { count: 1 }));
  // "Yes" doesn't say which, and is a yes to nothing else. "I want the rice" may be the one to keep.
  for (const text of ['yes', 'I want the rice', 'rice wala chahiye']) {
    const again = await page.say(text, ...wrong);
    assert.match(again.says, /^(?:Which one do you mean|Kaunsi): /, text);
    assert.deepEqual([again.bill.length, again.orders.length], [2, 0], text);
  }
  // Their own question is about the same two dishes, so the change still waits.
  assert.equal((await page.say('is the paneer spicy?')).bill.length, 2);
  assert.deepEqual(await bill(page, 'take the paneer off then', ...wrong), ['1 ' + rice]);
});

test('the change is still the one they asked for', async t => {
  const page = await ordered(t, paneer, rice);
  assert.match((await page.say('make one of them two', change('set', { count: 2, line: 'B1' }))).says, /^Which one do you mean: /);
  assert.deepEqual(await bill(page, 'the rice'), ['1 ' + paneer, '2 ' + rice]);
  assert.deepEqual(await bill(page, 'make both of them three', change('set', { count: 3 })), ['3 ' + paneer, '3 ' + rice]);
  // One of three goes.
  await page.say('take one off', change('remove', { count: 1 }));
  assert.deepEqual(await bill(page, 'the paneer'), ['2 ' + paneer, '3 ' + rice]);
  assert.deepEqual(await bill(page, 'one more of each', change('more', { count: 1 })), ['3 ' + paneer, '4 ' + rice]);
  await page.say('swap one of them for dal makhani', change('swap'));
  assert.deepEqual(await bill(page, 'the rice'), ['3 ' + paneer, '4 ' + rice], 'the new dish has to be on the table first');
  assert.ok(page.now().dishes.every(dish => /dal makhani/i.test(dish.name)));
});

test('a change of every dish happens as a whole or not at all', async t => {
  const page = await guided(t);
  await page.say('Masala Kitchen 17', find({ with: ['Masala Kitchen 17'] }));
  await page.say('add the first one', change('add', { dish: 'S1' }));
  await page.say('jeera rice from Masala Kitchen 17, no more than 1500 for the whole order', find({ with: ['jeera rice', 'Masala Kitchen 17'], limits: ['price<=1500'] }));
  await page.say('add the first one', change('add', { dish: 'S1' }));
  const { bill: same, says } = await page.say('make both of them three', change('set', { count: 3 }));
  assert.match(says, /^That would make ₹1,713, which is ₹213 over your limit, so I haven't changed your order\./);
  assert.deepEqual(same, ['1 ' + paneer, '1 ' + rice]);
});

test('two dishes of the same name are told apart by their price', async t => {
  const page = await guided(t);
  await page.say('jeera rice from Masala Kitchen 17', find({ with: ['jeera rice', 'Masala Kitchen 17'] }));
  const twins = page.now().dishes.map((dish, i) => ({ ...dish, i })).filter(dish => dish.name === rice);
  assert.equal(twins.length, 2);
  for (const { i } of twins) await page.say(`add the ${['first', 'second', 'third'][i]} one`, change('add', { dish: `S${i + 1}` }));
  const { asks } = await page.say('take the rice off', change('remove'));
  assert.deepEqual(asks, twins.map(dish => `${rice} for ₹${dish.price}`));
  const { cart } = await page.say(asks[1]!, ...wrong);
  assert.deepEqual(cart.lines.map(line => line.dish.price), [twins[0]!.price]);
});

test('the answer to "How many would you like?" is a number, and nothing else', async t => {
  for (const [text, left] of [['3', 3], ['two', 2], ['make it 3', 3], ['teen', 3], ['2 please', 2], ['just one', 1], ['three portions', 3]] as const) {
    const page = await ordered(t, rice);
    assert.match((await page.say('change the quantity of the rice', change('set', { line: 'B1' }))).says, /^How many Jeera Rice would you like\?$/);
    assert.deepEqual(await bill(page, text), [`${left} ${rice}`], text);
  }
  const page = await guided(t);
  await page.say('paneer', find({ with: ['paneer'] }));
  assert.match((await page.say('add 2 or 3 of the first one', change('add', { dish: 'S1', count: 2 }))).says, /^How many Kadai Paneer \(Special\) would you like\?$/);
  assert.deepEqual(await bill(page, '3'), ['3 ' + paneer]);
});

test('"everything except the rice" leaves the rice, whatever the model makes of it', async t => {
  const models = [change('remove', { line: 'B1' }), change('remove', { line: 'B2' }), change('empty'), change('set', { line: 'B2', count: 1 }), change('less', { line: 'B2' }), change('cancel')];
  for (const [text, left] of [
    ['remove everything except the rice', rice], ['take out everything but the paneer', paneer], ['keep only the rice', rice], ['keep the paneer, remove the rest', paneer], ['remove the other one, keep the rice', rice], 
    ['rice ke alawa sab hata do', rice], ['bas rice rakho, baaki hata do', rice], ['baaki sab hata do, bas paneer rakho', paneer], ['remove all but the first one', paneer], ['clear my cart except for the rice', rice],
    ["remove everything that isn't dairy from my order", paneer],
  ] as const) for (const model of models) {
    const page = await ordered(t, paneer, rice);
    const { bill: rest, says, limits } = await page.say(text, model, model);
    assert.deepEqual(rest, ['1 ' + left], `${text} with ${JSON.stringify(model.args)}: ${says}`);
    assert.deepEqual(limits.avoid, [], text);
  }
  // These may be about the table. Nothing goes without a yes, and what goes then is the right dish.
  for (const text of ["take out everything that isn't dairy", 'dairy ke alawa sab hata do', 'keep only the spicy ones']) for (const model of models.slice(0, 3)) {
    const page = await ordered(t, paneer, rice);
    const { bill: rest, says } = await page.say(text, model, model);
    assert.equal(rest.length, 2, text);
    assert.match(says, /^(?:Shall I take Jeera Rice off your order\?|Jeera Rice order se hata dun\?)$/, text);
    assert.deepEqual(await bill(page, model === models[0] ? 'yes' : model === models[1] ? 'ok, take it off' : 'sure'), ['1 ' + paneer], text);
  }
  const page = await ordered(t, paneer, dal, rice);
  assert.match((await page.say('remove all but one', change('empty'), change('empty'))).says, /^Which one should stay: /);
  assert.deepEqual(await bill(page, 'the dal'), ['1 ' + dal]);
  assert.deepEqual((await page.say('remove everything except the naan', change('empty'))).bill, ['1 ' + dal]);
  assert.equal((await page.say('keep only the dal', change('remove', { line: 'B1' }))).says, `Your order already has nothing but ${dal}.`);
  // "Remove the paneer but keep the rice" is about the paneer.
  const other = await ordered(t, paneer, dal, rice);
  assert.deepEqual(await bill(other, 'remove the paneer but keep the rice', change('remove', { line: 'B1' })), ['1 ' + dal, '1 ' + rice]);
});

test('"let\'s do the second one" is one portion', async t => {
  for (const text of ["let's do the second one", "I'll do the second one", 'can we do the second one']) {
    const page = await guided(t);
    await page.say('paneer', find({ with: ['paneer'] }));
    const second = page.now().dishes[1]!.name;
    const { bill: now, says } = await page.say(text, change('add', { dish: 'S2', count: 1 }));
    assert.deepEqual(now, ['1 ' + second], `${text}: ${says}`);
  }
  const page = await guided(t);
  assert.doesNotMatch((await page.say("let's do dosa", find({ with: ['dosa'] }))).says, /number of portions/);
  // In Hindi it is two.
  await page.say('paneer', find({ with: ['paneer'] }));
  assert.match((await bill(page, 'pehla wala do plate', change('add', { dish: 'S1', count: 2 })))[0]!, /^2 /);
});

test('whoever tells Genie to leave dairy out gets none, also after "do not" and "can you"', async t => {
  for (const text of ['do not include any dairy', 'please do not add dairy', "don't put any dairy in it", 'can you leave out dairy?', 'is it possible to avoid dairy?', 'could you keep it dairy free', 'dairy free from now on']) {
    const page = await ordered(t, paneer);
    // Nobody answers for a model here, and one that chats about it changes nothing.
    for (const calls of [[], [said('other'), said('other')]]) {
      const { limits, says } = await page.say(text, ...calls);
      assert.deepEqual(limits.avoid, ['dairy'], `${text}: ${says}`);
    }
  }
});
