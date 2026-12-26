import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { consents } from '../src/genie/actions.ts';
import { withoutPrice } from '../src/genie/exact.ts';
import type { Proposal, Provider } from '../src/genie/provider.ts';
import { WebClient } from '../scripts/web-client.ts';
import { follow, open, page, talk } from './table-helpers.ts';

// The message after a question of Genie's can be the answer to it. On 26 December 2026 the live site asked "Which dish do you mean?" after
// "looks good, order it", asked the same question twice, forgot the second dish, and refused what cost more than they had typed.

type Say = Awaited<ReturnType<typeof talk>>['say'];
type Said = Awaited<ReturnType<Say>> & { names: string[]; asked: { wants?: string; asked?: string }[] };
/** What they say, what the model makes of it, and what has to come of it. Without a plan, code has to know it alone. */
type Step = [text: string, plan: Proposal | Proposal[] | null, says?: string | RegExp, more?: (answer: Said) => void];
const find = (args: object): Proposal => ({ name: 'find', args: { ...args } });
const look = (args: object): Proposal => ({ name: 'look', args: { ...args } });
const change = (args: object): Proposal => ({ name: 'change', args: { ...args } });
const say = (args: object): Proposal => ({ name: 'talk', args: { ...args } });
const answer = (args: object): Proposal => ({ name: 'answer', args: { ...args } });
const yes = answer({ is: 'yes' });

/** One server is enough for a whole test. Every conversation has an account of its own there. */
const servers = new WeakMap<TestContext, Promise<{ port: number; answers: (provider: Provider) => void }>>();
function serverOf(t: TestContext) {
  let server = servers.get(t);
  if (!server) {
    let now: Provider | undefined;
    const provider: Provider = { label: 'Offline', get off() { return now?.off; }, propose: (request, owner) => now!.propose(request, owner) };
    servers.set(t, server = open(t, { provider }).then(({ port }) => ({ port, answers: next => { now = next; } })));
  }
  return server;
}
async function play(t: TestContext, steps: Step[], { budget = 21_474_836.47, off = false } = {}) {
  let plans: Proposal[] = [];
  let asked: Said['asked'] = [];
  const { port, answers } = await serverOf(t);
  answers({ label: 'Offline', off, async propose({ intent }) {
    const plan = plans.shift();
    assert.ok(plan, 'nobody has to ask the model here');
    asked.push(JSON.parse(intent));
    return plan;
  } });
  const web = new WebClient(port);
  await web.signup({ diet: 'nonveg', allergens: [], budget, address: '12 Sample Street', city: 'Pune' });
  const app = page(web);
  await app.start();
  const { say: ask, now } = follow(app);
  for (const [text, plan, says, more] of steps) {
    plans = plan === null ? [] : [plan].flat();
    asked = [];
    const said = await ask(text);
    if (typeof says === 'string') assert.equal(said.says, says, text);
    else if (says) assert.match(said.says, says, text);
    more?.({ ...said, names: now().dishes.map(dish => dish.name), asked });
  }
}
const start: Step[] = [['north indian', null], ['add the first one', null, /Say yes to place it\.$/]];
const two: Step[] = [['chicken kathi roll', null], ['add the first one', null], ['pav bhaji', null], ['add the first one', null, /Say yes to place it\.$/]];
const bill = (...lines: string[]) => ({ bill, orders }: Said) => { assert.deepEqual(bill, lines); assert.equal(orders.length, 0, 'nothing may be ordered'); };
const nothingPlaced = ({ orders }: Said) => assert.equal(orders.length, 0, 'nothing may be ordered');
const placed = ({ orders, bill, lead }: Said) => { assert.deepEqual([orders.length, bill, lead], [1, [], 'tracking']); };
const buttons = (asks: Said['asks']) => asks.map(ask => (typeof ask === 'string' ? ask : (ask as { label: string }).label));

test('a clear yes to the total in Genie\'s last message places the order, in any words', async t => {
  for (const text of ['looks good, order it', 'haan theek hai, kar do', 'haan bhai, mangwa do', 'yes please, go ahead', 'perfect, place it', 'theek hai bhai, manga lo']) {
    await play(t, [...start, [text, yes, /placed|Order ho gaya/, placed]]);
  }
  // The model gets the question, and what an answer can be.
  await play(t, [...start, ['go for it, bhai', yes, undefined, said => {
    assert.match(said.asked[0]!.asked!, /Your order is ₹286 and takes about 28 minutes\. Say yes to place it\.$/);
    assert.match(said.asked[0]!.wants!, /yes/);
    placed(said);
  }]]);
});

test('a yes with a condition, a change, a doubt or a question places nothing, whatever the model makes of it', async t => {
  const total = /Your order is ₹|Aapka order ₹|haven't ordered|kuch order nahi/;
  for (const text of ['yes if it\'s under 500', 'yes but make it 2', 'haan, lekin abhi order mat karo', 'yes, but not now', 'ok, is it spicy?', 'haan agar jaldi aaye toh', 'yes, maybe', 'sure, after my call', 'yes, and hurry up with a naan', 'ok']) {
    await play(t, [...start, [text, [yes, yes], text.includes('naan') || text.includes('make') || text.includes('spicy') ? undefined : total, nothingPlaced]]);
  }
  await play(t, [...start, ['wait', null, undefined, bill('1 Butter Chicken (Special)')], ['haan haan, ruko zara', null, undefined, bill('1 Butter Chicken (Special)')]]);
});

test('code reads a yes by itself, next to the model', () => {
  const quote = { total: 513, dishes: [{ dish_name: 'Butter Chicken (Special)', quantity: 1 }] } as unknown as Parameters<typeof consents>[1];
  for (const text of ['looks good, order it', 'haan theek hai, kar do', 'haan bhai, mangwa do', 'yes, ₹513 is fine, place it', 'great, confirm the order', 'cool, lock it in', 'yes yes, do it', 'bilkul sahi hai, bhej do']) assert.equal(consents(text, quote), true, text);
  for (const text of ['yes but make it 2', 'haan, lekin abhi order mat karo', "yes if it's under 500", 'wait', 'yes?', 'order it later', 'yes, ₹400 is fine', 'should I order it?', 'order something else', "don't order it", 'yes, add a naan', 'haan, pehle batao kitna time', 'I think so', 'looks good', 'ok']) assert.equal(consents(text, quote), false, text);
});

test('a yes counts only for the order and the total that Genie has just shown', async t => {
  // Another question came in between, so the total is no longer what they answer.
  await play(t, [...start, ['is it spicy?', null], ['great, order it', [yes, change({ do: 'order' })], /Say yes to place it\.$/, bill('1 Butter Chicken (Special)')], ['great, order it', yes, /placed/, placed]]);
  // The order has changed on the page since then.
  let plans: Proposal[] = [];
  const { say: ask, now, app } = await talk(t, { provider: { label: 'Offline', async propose() { return plans.shift()!; } } });
  await ask('north indian');
  await ask('add the first one');
  await app.order(now().dishes[0]!.id, 2);
  plans = [yes, yes];
  const said = await ask('looks good, order it');
  assert.equal(said.orders.length, 0);
  assert.match(said.says, /₹572/);
});

test('with the total on the page, "order it" never adds a second portion, not even without the model', async t => {
  await play(t, [...start, ['looks good, order it', null, /^Your order is ₹286 .* Say yes to place it\.$/, bill('1 Butter Chicken (Special)')], ['please submit my order', null, /Say yes to place it\.$/], ['yes', null, /placed/, placed]], { off: true });
  // The model may call it an order, and then their words count as well.
  await play(t, [...start, ['yep, book it please', change({ do: 'order' }), /placed/, placed]]);
  await play(t, [...start, ['yes, do not place it', change({ do: 'order' }), /haven't ordered/, bill('1 Butter Chicken (Special)')]]);
  // Whatever a model makes of it.
  await play(t, [...start, ['looks good, order it', change({ do: 'add', dish: 'S1' }), /Say yes to place it\.$/, bill('1 Butter Chicken (Special)')]]);
});

test('whoever hesitates hears that nothing is ordered yet', async t => {
  await play(t, [...start, ['I think so, let me ask my wife', say({ about: 'later' }), /^I haven't ordered anything yet\./, bill('1 Butter Chicken (Special)')]]);
  await play(t, [...start, ['ok order it tomorrow at lunch', say({ about: 'later' }), 'I can only order for right now, not for tomorrow.', nothingPlaced]]);
  await play(t, [...start, ['sounds good, only I want two of them', change({ do: 'set', dish: 'S1', count: 2 }), /₹572/, bill('2 Butter Chicken (Special)')]]);
  await play(t, [...start, ['yes, but can it get here in 15 minutes?', change({ do: 'review', rest: 'can it get here in 15 minutes?' }), 'Your order is ₹286 and takes about 28 minutes. Say yes to place it.', nothingPlaced]]);
  await play(t, [...start, ['yes, but can it get here in 15 minutes?', look({ at: ['S1'], unknown: 'can it get here in 15 minutes' }), undefined, said => { nothingPlaced(said); assert.doesNotMatch(said.says, /There's no|doesn't say/); assert.match(said.says, /28 minutes/); }]]);
});

test('the cheapest, a price, a size, a kitchen or a place picks one of the dishes that Genie has asked about', async t => {
  const dabeli: Step = ['add a dabeli', change({ do: 'add' }), /\?$/, bill()];
  for (const [text, dish] of [['the ₹143 one', '1 Dabeli (Special)'], ['the first', '1 Dabeli (Special)'], ['the first one please', '1 Dabeli (Special)'], ['the quickest one', '1 Dabeli (Special)']] as const) {
    await play(t, [dabeli, [text, null, /^Dabeli \(Special\) is on your order\./, bill(dish)]]);
  }
  // Two have the same name, so their kitchens or their prices tell them apart.
  await play(t, [['add a gulab jamun', change({ do: 'add' }), /\?$/], ['the combo', null, 'Which one do you mean: Gulab Jamun (Combo) from Chaat Point 23 or Gulab Jamun (Combo) from Coastal Point 47?', bill()],
    ['the cheaper one', null, /^Gulab Jamun \(Combo\) is on your order\. Your order is ₹100 /]]);
  await play(t, [['add a masala dosa', change({ do: 'add' }), /\?$/], ['the large one', null, /^Masala Dosa \(Large\) is on your order\./, bill('1 Masala Dosa (Large)')]]);
  await play(t, [['ek gulab jamun add karo', change({ do: 'add' })], ['sabse sasta wala', null, /^Gulab Jamun \(Combo\) order mein/, bill('1 Gulab Jamun (Combo)')]]);
  await play(t, [['add a chicken kathi roll', change({ do: 'add' })], ['the one from Green Cafe', null, undefined, said => assert.equal(said.cart.lines[0]!.dish.kitchen, 'Green Cafe 77')]]);
  // Two cost the same, so Genie asks between those two, and not between all of them.
  await play(t, [dabeli, ['the cheapest one', null, 'Which one do you mean: Dabeli (Large) or Dabeli?', bill()], ['the first one', null, undefined, bill('1 Dabeli (Large)')]]);
  // The model may put it in other words. It is an answer, and neither a question nor another search.
  await play(t, [dabeli, ['the one that gets here first', look({ at: ['table'], sort: 'least minutes' }), undefined, bill('1 Dabeli (Special)')]]);
  await play(t, [dabeli, ['jo sabse pehle aaye wahi', answer({ is: 'dish', dish: 'S1' }), undefined, bill('1 Dabeli (Special)')]]);
  // Two of them cost the least, and Genie asks which.
  await play(t, [['ek idli sambar add karo', change({ do: 'add' })], ['jo sabse kam daam ka hai', null, /^Kaunsi: .*\?$/, bill()]]);
  // Other dishes are still another wish.
  await play(t, [dabeli, ['show me something cheaper', find({ with: ['dabeli'], sort: 'least price' }), undefined, said => { bill()(said); assert.equal(said.lead, 'results'); }]]);
});

test('every part of a request is done, also when Genie had to ask something in between', async t => {
  await play(t, [
    ['add one dabeli and one pav bhaji', change({ do: 'add', count: 1, rest: 'one pav bhaji' }), /After that, I'll go on with “one pav bhaji”\.$/, bill()],
    ['the ₹143 one', null, /^Dabeli \(Special\) is on your order\./, said => {
      bill('1 Dabeli (Special)')(said);
      // The next question is about the pav bhaji, so "yes" would no longer be about the order.
      assert.doesNotMatch(said.says, /Say yes to place it/);
      assert.match(said.says, /\?$/);
      assert.ok(said.names.every(name => /^Pav Bhaji/.test(name)));
    }],
    ['the large one', null, 'Which one do you mean: Pav Bhaji (Large) for ₹143 or Pav Bhaji (Large) for ₹114?', bill('1 Dabeli (Special)')],
    ['the ₹114 one', null, /Your order is ₹257 /, bill('1 Dabeli (Special)', '1 Pav Bhaji (Large)')],
  ]);
  // A question about the first part doesn't make Genie forget the second one either.
  await play(t, [
    ['add one dabeli and one pav bhaji', change({ do: 'add', count: 1, rest: 'one pav bhaji' })],
    ['the cheapest one', null, /^Which one do you mean: Dabeli \(Large\) or Dabeli\?.*one pav bhaji/],
    ['the first one', null, /^Dabeli \(Large\) is on your order\./, said => assert.ok(said.names.every(name => /^Pav Bhaji/.test(name)))],
  ]);
});

const spicy: Step = ['something spicy under ₹300', find({ with: ['spicy'], limits: ['price<300'], new: true })];
const rolls: Step = ['get me 3 of the chicken kathi rolls', change({ do: 'add', dish: 'S3', count: 3 }), "That would make ₹408, which is ₹109 over your limit, so I haven't changed your order. Shall I add it anyway?", said => {
  bill()(said);
  assert.deepEqual(buttons(said.asks), ['Add anyway', 'Show cheaper ones']);
  // Nothing has changed, so the slip stays open with the same dishes.
  assert.deepEqual([said.table, said.lead, said.limits.price], [null, null, 299]);
}];

test('whatever costs more than they typed is refused with two buttons, and either of them does what it says', async t => {
  for (const text of ['Add anyway', 'yes', "it's fine", 'chalega', 'haan chalega, daal do', 'fine, add them']) {
    await play(t, [spicy, rolls, [text, null, undefined, said => {
      bill('3 Chicken Kathi Roll')(said);
      assert.deepEqual([said.lead, said.limits.price], ['bill', null]);
    }]]);
  }
  await play(t, [spicy, rolls, ['Show cheaper ones', null, undefined, said => { bill()(said); assert.equal(said.lead, 'results'); assert.equal(said.limits.price, 299); }]]);
  await play(t, [spicy, rolls, ['no', null, undefined, said => { bill()(said); assert.equal(said.limits.price, 299); }]]);
  // In Hinglish.
  await play(t, [['kuch teekha 300 ke andar', find({ with: ['spicy'], limits: ['price<=300'], new: true })], ['teen chicken kathi roll daal do', change({ do: 'add', dish: 'S3', count: 3 }),
    'Total ₹408 hoga, aapki limit se ₹108 zyada, isliye order nahi badla. Phir bhi add karun?'], ['haan', null, /^3 Chicken Kathi Roll order mein/, bill('3 Chicken Kathi Roll')]]);
});

test('several dishes are added together or not at all', async t => {
  await play(t, [['dishes from Green Cafe 77 under 200', find({ with: ['Green Cafe 77'], limits: ['price<200'], new: true })],
    ['the first two please', change({ do: 'add', dish: 'S1,S2' }), /^That would make ₹286, which is ₹87 over your limit/, said => { bill()(said); assert.deepEqual(buttons(said.asks), ['Add anyway', 'Show cheaper ones']); }],
    ['add anyway', null, undefined, said => { assert.equal(said.cart.lines.length, 2); assert.equal(said.limits.price, null); }]]);
  // The model has heard both, so nothing of it is left for later.
  await play(t, [['dishes from Green Cafe 77 under 200', find({ with: ['Green Cafe 77'], limits: ['price<200'], new: true })],
    ['I want the first and the third', change({ do: 'add', dish: 'S1,S3' }), "That would make ₹286, which is ₹87 over your limit, so I haven't changed your order. Shall I add it anyway?", bill()],
    ['yes do that', null, /Your order is ₹286 /, said => { assert.equal(said.cart.lines.length, 2); assert.deepEqual([said.lead, said.limits.price], ['bill', null]); }]]);
});

test('the same request again is a yes to a price that Genie has just told them', async t => {
  await play(t, [spicy, rolls, ["that's okay with me", change({ do: 'add', dish: 'S3', count: 3 }), undefined, said => { bill('3 Chicken Kathi Roll')(said); assert.equal(said.limits.price, null); }]]);
  await play(t, [spicy, rolls, ['would 3 of the rolls be too much?', change({ do: 'add', dish: 'S3', count: 3 }), undefined, said => { bill()(said); assert.equal(said.limits.price, 299); }]]);
  await play(t, [spicy, rolls, ['then 2 of the first one', change({ do: 'add', dish: 'S1', count: 2 }), /^That would make ₹572, which is ₹273 over your limit/, bill()]]);
});

test('a message that lifts the price does that first, and then the rest', async t => {
  const free = /^Okay, no price limit any more\./;
  await play(t, [spicy, ['no budget now. add 3 of the chicken kathi rolls', change({ do: 'add', dish: 'S3', count: 3 }), free, said => { bill('3 Chicken Kathi Roll')(said); assert.equal(said.limits.price, null); }]]);
  await play(t, [spicy, ['the budget is off. give me two butter chickens', change({ do: 'add', dish: 'S1', count: 2 }), free, bill('2 Butter Chicken (Special)')]]);
  await play(t, [spicy, ["let's splurge, take the limit off and add two butter chickens", change({ do: 'add', dish: 'S1', count: 2 }), /^Okay, no price limit any more\. 2 Butter Chicken \(Special\) are on your order\./, bill('2 Butter Chicken (Special)')]]);
  await play(t, [['kuch teekha 300 ke andar', find({ with: ['spicy'], limits: ['price<=300'], new: true })], ['budget chhodo, do butter chicken mangwana hai', change({ do: 'add', dish: 'S1', count: 2 }), /^Theek hai, ab koi price limit nahi\./, bill('2 Butter Chicken (Special)')]]);
  // There are more ways to say it than code knows. The model may say so, when they do speak of the price.
  await play(t, [spicy, ['spend whatever you like on it, 3 of the chicken kathi rolls', change({ do: 'add', dish: 'S3', count: 3, any_price: true }), free, bill('3 Chicken Kathi Roll')]]);
  await play(t, [spicy, ['3 of the chicken kathi rolls please', change({ do: 'add', dish: 'S3', count: 3, any_price: true }), /over your limit/, bill()]]);
  await play(t, [spicy, ['no budget now. add one dabeli and one pav bhaji', change({ do: 'add', count: 1, rest: 'one pav bhaji' }), /^Okay, no price limit any more\..*After that, I'll go on with “one pav bhaji”\.$/, said => { bill()(said); assert.equal(said.limits.price, null); assert.ok(said.names.every(name => /^Dabeli/.test(name))); }]]);
});

test('an allergy next to a price that no longer counts is never lost', async t => {
  for (const text of ['price is no issue, I have a nut allergy', "budget doesn't matter, I'm lactose intolerant", 'daam ki chinta nahi, mujhe doodh se allergy hai', "any price is fine but I can't have gluten"]) {
    assert.ok(withoutPrice(text), text);
    await play(t, [spicy, [text, [find({ with: ['spicy'] }), find({ with: ['spicy'] })], undefined, said => assert.ok(said.limits.avoid.length > 0, text)]]);
  }
  assert.equal(withoutPrice("I got my salary today, so any price is fine."), '');
  assert.equal(withoutPrice('is any price fine?'), undefined);
  assert.equal(withoutPrice('no budget, but under 500'), undefined);
});

test('no sentence lifts a cap that is saved in My limits, and Genie says where it comes from', async t => {
  const saved = { budget: 400 };
  const over = "That would make ₹513, which is ₹113 over your ₹400 cap in My limits, so I haven't changed your order. Shall I look for something cheaper?";
  const strict = "I can't go over your cap of ₹400 in My limits. You can change it there. Shall I look for something cheaper?";
  await play(t, [['chicken kathi roll', null], ['give me three of the first one', null, over, said => { bill()(said); assert.deepEqual(buttons(said.asks), ['Show cheaper ones']); assert.equal(said.lead, null); }],
    ['add them anyway', null, strict, bill()], ['no budget now, add three of the first one', change({ do: 'add', dish: 'S1', count: 3 }), /₹400/, bill()]], saved);
  await play(t, [['chicken kathi roll', null], ['give me three of the first one', null, over], ["it's fine, add anyway", null, /₹400 in My limits/, bill()]], saved);
});

test('more than one of a dish is still that dish', async t => {
  await play(t, [spicy, ['can I get two butter chickens', change({ do: 'add', dish: 'S1', count: 2 }), /^That would make ₹572, which is ₹273 over your limit/, bill()], ['yes', null, undefined, bill('2 Butter Chicken (Special)')]]);
  // "Pehle ek naan" is no "first one".
  await play(t, [...start, ['haan, par pehle ek naan bhi daal do', change({ do: 'add', dish: 'naan' }), /naan nahi hai/, bill('1 Butter Chicken (Special)')]]);
});
