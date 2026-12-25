import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import type { Answer } from '../src/table/ask.ts';
import { countsIn } from '../src/genie/change.ts';
import { disabled, type Provider } from '../src/genie/provider.ts';
import type { Plate } from '../src/table/shapes.ts';
import { nothing, open, six } from './table-helpers.ts';

// People doubt an answer, look around for something cheaper, and then keep what they had. None of that may lead to a strange answer
// or stand in the way of their order.

/** A conversation on the page, with the limits and the dishes that it shows after every answer. */
async function talk(t: TestContext, options: Parameters<typeof open>[1] = {}) {
  const h = await open(t, { ...options, profile: { city: 'Pune' } });
  let now: Pick<Answer, 'limits' | 'topic' | 'kitchen'> & { dishes: Plate[] } = { limits: nothing, topic: {}, kitchen: null, dishes: [] };
  return { ...h, now: () => now, async say(text: string) {
    const { answer } = await h.app.ask(text, { limits: now.limits, topic: now.topic, kitchen: now.kitchen, screenDishIds: now.dishes.map(d => d.id) });
    now = { limits: answer.limits, topic: answer.topic, kitchen: answer.kitchen, dishes: answer.table ? six(answer.table) : now.dishes };
    return { ...answer, bill: answer.cart.lines.map(line => `${line.quantity} ${line.dish.name}`) };
  } };
}
const butter = 'Butter Chicken (Special)';

test('"really?" gets the same answer again, about the same dish', async t => {
  for (const options of [{}, { provider: disabled }]) {
    const { say } = await talk(t, options);
    await say('north indian');
    const questions = [
      ['does the first one have dairy?', 'really?', 'Butter Chicken (Special) has dairy on its label.'], ['does it have onion?', 'are you sure?', "The menu doesn't say whether Butter Chicken has onion. Labels here don't list every ingredient."],
      ['where is my order?', 'really?', "You haven't placed an order yet."],
      ...(options.provider ? [] : [['is the second one the cheapest?', 'is that right?', 'No. Aloo Paratha, Butter Chicken and Jeera Rice are equally the cheapest, ₹228 each.']]),
    ] as [string, string, string][];
    for (const [question, doubt, says] of questions) {
      assert.equal((await say(question)).says, says, question);
      const again = await say(doubt);
      assert.deepEqual([again.says, again.table], ['I have just checked again. ' + says, null], question);
    }
    assert.match((await say('pehle wale mein dairy hai?')).says, /dairy/);
    assert.match((await say('pakka?')).says, /^Abhi dobara check kiya\. Butter Chicken \(Special\)/);
    // Without a question before it, the search is what they doubt.
    await say('something sweet');
    assert.equal((await say('really?')).says, "Yes, I have just checked again. Here's what fits. Which one would you like?");
  }
});

test('whoever looks for something cheaper or quicker can still order what they have', async t => {
  const { say, now, app } = await talk(t);
  await say('butter chicken');
  assert.match((await say('add the first one')).says, /^Butter Chicken \(Special\) is on your order\. Your order is ₹286 /);
  for (const [wish, by] of [['swap it for something cheaper', 'price'], ['swap it for something quicker', 'minutes']] as const) {
    const { table, says, limits } = await say(wish);
    const [first] = six(table!);
    assert.match(says, /first\. Which one would you like\?$|^The (?:cheapest|quickest) is /, wish);
    assert.ok(by === 'price' ? first!.price < 286 : first!.minutes < 28, wish);
    // It has put the dishes in order, and set no limit that they never asked for.
    assert.deepEqual([limits.price, limits.minutes], [null, null], wish);
    assert.equal((await app.review(now().limits)).refused, undefined, wish);
    assert.equal((await say('place my order')).says, 'Your order is ₹286 and takes about 28 minutes. Say yes to place it.', wish);
  }
  // A budget is for the whole order, and still counts.
  await say('my budget is 200, show me something cheaper');
  assert.match((await say('place my order')).says, /^That would make ₹286, which is ₹86 over your limit/);
});

test('a price for one more dish is no limit for the whole order', async t => {
  let plan: Awaited<ReturnType<Provider['propose']>>;
  const { say, now, app } = await talk(t, { provider: { label: 'Offline', async propose() { return structuredClone(plan); } } });
  await say('butter chicken');
  await say('add the first one');
  const find = { with: ['Masala Kitchen 17'], limits: ['price<250'] };
  for (const [wish, model] of [
    ['add something under 250 from Masala Kitchen 17', { name: 'change', args: { do: 'add' } }], ['show me something from Masala Kitchen 17 under 250', { name: 'find', args: find }], ['Masala Kitchen 17 se 250 ke andar kuch add karo', { name: 'find', args: find }],
  ] as [string, typeof plan][]) {
    plan = model;
    await say(wish);
    const { dishes } = now();
    assert.ok(dishes.length > 1 && dishes.every(dish => dish.price < 250 && dish.kitchen === 'Masala Kitchen 17'), wish);
    const before = (await app.start()).me.cart.total;
    const added = await say('add the second one');
    assert.match(added.says, / is on your order\. Your order is ₹\d+ and takes about \d+ minutes\. Say yes to place it\.$/, wish);
    assert.deepEqual([added.cart.total, added.limits.price], [before + dishes[1]!.price, null], wish);
    assert.equal((await app.review(now().limits)).refused, undefined, wish);
  }
  // While they look, the bill on the page has no limit that they never set for it. The words above the table still say the price.
  plan = { name: 'find', args: { with: ['sweet'], limits: ['price<160'] } };
  const looking = await say('something sweet under 160');
  assert.deepEqual([looking.limits.price, looking.topic.ranges?.total_inr, looking.table!.dishes.every(dish => dish.price < 160)], [null, { under: 160 }, true]);
  // On an empty order the price is for all of it, the way it was.
  const { say: other } = await talk(t);
  await other('butter chicken under 300');
  assert.match((await other('add two of the first one')).says, /^That would make ₹\d+, which is ₹\d+(?:\.\d+)? over your limit, so I haven't changed your order\./);
});

test('a number is only a count when they mean portions', async t => {
  for (const [text, counts] of [
    ['add the butter chicken from Masala Kitchen 17', []], ['add 2 butter chicken from Masala Kitchen 17', [2]], ['add 4 idlis from Dosa Point 2', [4]], ['add 2 for 8 pm', [2]], ['order it for 7:30', []], ['7 baje ke liye do dosa', [2]],
    ['add two under 300', [2]], ['do dosa 200 ke andar', [2]], ['add dal makhani, spice level 2', []], ['add the one rated 4', []], ['add the 286 one', []], ['deliver it to flat 12', []], ['doosra wala do', []], ['isko do', []], ['do plate do', [2]], ['make it 3', [3]], ['do kar do', [2]],
  ] as [string, number[]][]) assert.deepEqual(countsIn(text).filter(n => n > 1), counts, text);
  // The kitchen's number once put 17 portions on the order.
  const { say } = await talk(t);
  await say('butter chicken');
  await say('add the first one');
  const wish = await say('swap it for something mild from Masala Kitchen 17');
  assert.ok(wish.table!.dishes.every(dish => dish.kitchen === 'Masala Kitchen 17'));
  assert.deepEqual((await say('the second one')).bill, ['1 Dal Makhani (Combo)']);
});

test('a swap takes away the dish that they name, and only that one', async t => {
  const { say } = await talk(t);
  await say('butter chicken');
  await say('add the first one');
  await say('jeera rice from Masala Kitchen 17');
  assert.deepEqual((await say('add the first one')).bill, ['1 ' + butter, '1 Jeera Rice']);
  await say('swap the butter chicken for something mild from Masala Kitchen 17');
  // One dish can't stand on the bill twice.
  const same = await say('the first one');
  assert.deepEqual([same.says, same.bill], ['Jeera Rice is on your order already. Which other dish would you like?', ['1 ' + butter, '1 Jeera Rice']]);
  assert.deepEqual((await say('the second one')).bill, ['1 Dal Makhani (Combo)', '1 Jeera Rice']);
  // "Hata kar" takes one away and puts another in its place.
  assert.match((await say('jeera rice hata kar kuch sasta do')).says, /Kaunsa chahiye\?$/);
  assert.deepEqual((await say('mera order dikhao')).bill, ['1 Dal Makhani (Combo)', '1 Jeera Rice']);
});

test('after "which one do you mean?", the first one is the first that Genie named', async t => {
  const { say } = await talk(t);
  await say('butter chicken');
  await say('add the first one');
  assert.equal((await say('swap it for a cheaper butter chicken')).says, 'Which one do you mean: Butter Chicken, Butter Chicken (Large) or Butter Chicken (Combo)?');
  assert.match((await say('the large one')).says, /^Butter Chicken \(Large\) is from Coastal Kitchen 113, and one order comes from one kitchen\./);
  await say('swap it for a cheaper butter chicken');
  assert.deepEqual((await say('the first one')).bill, ['1 Butter Chicken (Regular)']);
});

test('a swap keeps the number of portions, and says so when nothing is cheaper', async t => {
  const { say } = await talk(t);
  await say('butter chicken');
  await say('add two of the first one');
  await say('swap it for a cheaper butter chicken');
  const swapped = await say('the first one');
  assert.match(swapped.says, /^Your order now has 2 Butter Chicken instead\. Your order is ₹456 /);
  assert.deepEqual(swapped.cart.lines.map(line => line.quantity), [2]);
  const none = await say('swap it for a cheaper butter chicken');
  assert.equal(none.says, "Nothing like that is cheaper than your Butter Chicken, so I haven't changed your order.");
  assert.deepEqual([none.cart.lines.map(line => line.quantity), none.cart.total], [[2], 456]);
  assert.equal((await say('ise sasti butter chicken se badal do')).says, 'Butter Chicken se sasta aisa kuch nahi mila, isliye order waisa hi hai.');
});
