import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import type { Answer } from '../src/table/ask.ts';
import { answers } from '../web/src/table/voice/voice.ts';
import { aloud } from './voice-helpers.ts';
import { receipt, visit } from './web-helpers.ts';

// What Genie has learned after voice was built, one test for each: questions with three buttons, a dish over the price, the usual, the slip
// that empties, and the lines about how an order is going.

/** Somebody who has ordered a Chicken Kathi Roll before. */
async function regular(t: TestContext) {
  const h = await aloud(t);
  await h.app.order('D1301', 1);
  await h.app.place((await h.app.review()).review);
  return h;
}
type Person = Awaited<ReturnType<typeof regular>>;
/** What an answer does to the page. Two that are the same here look the same there. */
const does = ({ says, lead, asks, table, cart, limits }: Answer) => ({ says, lead, asks, dishes: table?.dishes.map(d => d.id), bill: cart.lines.map(l => [l.quantity, l.dish.id]), limits });
/** Saying these words does the same as pressing this button. `start` leads two people to the same question. */
async function same(t: TestContext, start: (h: Person) => Promise<unknown>, button: string, words = button + '.') {
  const [one, two] = [await regular(t), await regular(t)];
  await start(one);
  await start(two);
  // A button sends its own words, without a dot.
  const pressed = await one.chat.say(button);
  const { answer } = await two.speak(words);
  assert.deepEqual(does(answer), does(pressed), `“${words}” and the button ${button}`);
  return answer;
}

test('a question with three buttons is read with all three choices, and saying one is the same as pressing it', async t => {
  const hungry = (h: Person) => h.speak('Order me some dinner.');
  const { answer, voice } = await hungry(await regular(t));
  assert.deepEqual(answer.asks, ['Something spicy', 'Something mild', 'My usual']);
  assert.equal(voice, "It's dinner time. Something spicy, something mild, or your usual Chicken Kathi Roll?");
  assert.equal((await same(t, hungry, 'Something spicy')).lead, 'results');
  assert.equal((await same(t, hungry, 'Something mild')).lead, 'results');
  assert.equal((await same(t, hungry, 'My usual')).lead, 'bill');
  // In Hinglish the question comes in Hinglish, and the choice can too.
  const hindi = await aloud(t);
  assert.equal((await hindi.speak('Bhook lagi hai.')).voice, 'Dinner का time है। कुछ तीखा, कुछ कम तीखा, या कुछ North Indian?');
  const spicy = await hindi.speak('Kuch teekha.');
  assert.equal(spicy.answer.lead, 'results');
  assert.ok(spicy.answer.table!.dishes.every(d => d.spice >= 3));
});

test('a dish over the price is read with its own price, how much that is over, and both choices', async t => {
  const over = async (h: Person) => { await h.speak('Something spicy under one hundred.'); return h.speak('My usual.'); };
  const { answer, voice } = await over(await regular(t));
  assert.deepEqual(answer.asks, ['Add anyway', 'Show cheaper ones']);
  assert.equal(voice, "Your usual is Chicken Kathi Roll from Dosa Cafe 53. It costs 136 rupees, which is 36 rupees over your limit, so I haven't changed your order. Shall I add it anyway, or show cheaper ones?");
  assert.deepEqual((await same(t, over, 'Add anyway')).cart.lines.map(l => l.dish.name), ['Chicken Kathi Roll']);
  assert.equal((await same(t, over, 'Show cheaper ones')).lead, 'results');
  // With more on the bill, the price of the dish and the new total are two numbers.
  const two = await regular(t);
  await two.speak('Paneer butter masala under four hundred.');
  const { price } = two.chat.now().dishes[0]!;
  await two.speak('Add the first one.');
  assert.equal((await two.speak('Make it two.')).voice, `Paneer Butter Masala costs ${price} rupees. That would make ${2 * price} rupees, which is ${2 * price - 400} rupees over your limit, so I haven't changed your order. Shall I add it anyway, or show cheaper ones?`);
  const hindi = await regular(t);
  await hindi.speak('Kuch teekha dikhao, sau ke andar.');
  assert.equal((await hindi.speak('Mera usual mangwa do.')).voice, 'आपका usual Dosa Cafe 53 से Chicken Kathi Roll है। इसका दाम 136 रुपये है, आपकी limit से 36 रुपये ज़्यादा, इसलिए order नहीं बदला। फिर भी add करूँ, या सस्ते वाले दिखाऊँ?');
  assert.deepEqual((await hindi.speak('Phir bhi add karo.')).answer.cart.lines.map(l => l.dish.name), ['Chicken Kathi Roll']);
});

test('"my usual" is read with the dish, the restaurant, the total and the time, and orders only after a yes', async t => {
  const h = await regular(t);
  const { answer, voice } = await h.speak('My usual.');
  assert.equal(voice, "Your usual is Chicken Kathi Roll from Dosa Cafe 53. It's on your order. Your order is 136 rupees and takes about 37 minutes. Shall I order it?");
  assert.deepEqual([answer.cart.total, answer.cart.minutes, await h.orders()], [136, 37, 1]);
  await h.speak('Yes, but not now.');
  assert.equal(await h.orders(), 1);
  assert.match((await h.speak('Mera usual.')).voice!, /^आपका usual Dosa Cafe 53 से Chicken Kathi Roll है। .*आपका order \d+ रुपये का है, \d+ मिनट लगेंगे। Order कर दूँ\?$/);
  await h.speak('Haan.');
  assert.equal(await h.orders(), 2);
});

/** The page, and how often it asks for the sound of an answer. */
async function listening(t: TestContext, more?: Parameters<typeof visit>[1]) {
  const page = await visit(t, more);
  let asks = 0;
  const sent = answers({ read: page.look, subscribe: page.subscribe }, () => { asks++; });
  page.ask('Show everything');
  await page.pass(10);
  page.hold('ask');
  let version = page.look().seen;
  /** A question, spoken or typed, and the answer to it. */
  async function ask(words: string, spoken: boolean, more: Partial<Answer> = {}) {
    sent(spoken);
    page.ask(words);
    await page.pass(10);
    page.to('ask').at(-1)!.open().send('answer', {
      ...page.me(), says: 'Kadai Paneer has dairy on its label.', asks: [], sets: [], steps: [], failure: null, lead: null, order: null, sure: false, swap: null,
      limits: { price: null, minutes: null, taste: null, diet: 'any', avoid: [] }, topic: {}, kitchen: null, table: null, ...more, talk: { version: ++version, avoid: [], words: [] },
    } satisfies Answer);
    await page.pass(10);
  }
  return { page, ask, asks: () => asks };
}

test('after an order and on a new bill the slip is empty, and no old answer is ever read again', async t => {
  const { page, ask, asks } = await listening(t);
  page.add(page.dish('paneer'), 1);
  await page.pass(2000);
  await ask('Kitna time lagega?', true);
  assert.equal(asks(), 1);
  // The order empties the slip, and its own answer is read all the same.
  const order = receipt('5', 'PLACED');
  await ask('Haan, kar do.', true, { says: 'Order ho gaya. Total ₹272 hai, 27 minute lagenge.', lead: 'tracking', order: order.id, orders: [order], cart: { ...page.tray(), id: 'c9', lines: [], total: 0 }, steps: [{ tool: 'place_order', ok: true }] });
  assert.deepEqual([page.look().turns, asks()], [[], 2]);
  // Going back, waiting and starting a new bill read nothing.
  page.go('results');
  page.add(page.dish('dosa'), 1);
  await page.pass(5000);
  assert.deepEqual([page.look().turns.filter(turn => turn.about === 'bill'), asks()], [[], 2]);
  // Speaking still works there, and a typed question stays silent.
  await ask('Isme nuts hain?', true);
  assert.equal(asks(), 3);
  await ask('Is it spicy?', false);
  assert.equal(asks(), 3);
});
test('after an order the server has no old answer to give either', async t => {
  const h = await regular(t);
  await h.speak('My usual.');
  const placed = await h.speak('Haan.');
  assert.match(placed.voice!, /^(?:Order हो गया|Your order is placed)/);
  for (const seen of [placed.answer.talk.version, placed.answer.talk.version - 1]) assert.equal((await h.say(seen)).status, 204);
  assert.match((await h.speak('Mera order kahan hai?')).voice!, /Chicken Kathi Roll/);
});

test('the lines about how an order is going are never read aloud', async t => {
  const { page, ask, asks } = await listening(t, { orders: [receipt('1', 'PLACED')] });
  const live = page.to('orders/live')[0]!.open();
  page.openOrder(page.look().orders[0]!.id);
  await ask('Mera order kahan hai?', true, { lead: 'tracking', order: receipt('1', 'PLACED').id });
  assert.equal(asks(), 1);
  for (const status of ['ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY'] as const) {
    live.send('orders', [receipt('1', status)]);
    await page.settle();
  }
  assert.deepEqual([page.look().orders[0]!.stage, asks()], [3, 1]);
});
