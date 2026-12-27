import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import type { Proposal, Provider } from '../src/genie/provider.ts';
import { talk } from './table-helpers.ts';

// Sentences that nobody had tried before 26 December 2026. In most of them the model had the right plan, and the code around it asked a
// question that had an answer, gave another fact, or changed nothing. The plans here are the ones that the real model has sent.

type Topic = Awaited<ReturnType<Awaited<ReturnType<typeof talk>>['say']>>['topic'];
type Said = Awaited<ReturnType<Awaited<ReturnType<typeof talk>>['say']>> & { names: string[] };
/** What they say, what the model makes of it, and what has to come of it. Without a plan, the code has to know it alone. */
type Step = [text: string, plan: Proposal | Proposal[] | null, says?: string | RegExp, more?: (answer: Said) => void];
const find = (args: object): Proposal => ({ name: 'find', args: { ...args } });
const look = (args: object): Proposal => ({ name: 'look', args: { ...args } });
const change = (args: object): Proposal => ({ name: 'change', args: { ...args } });
const say = (args: object): Proposal => ({ name: 'talk', args: { ...args } });

async function play(t: TestContext, steps: Step[], options: Parameters<typeof talk>[1] = {}) {
  let plans: Proposal[] = [];
  const provider: Provider = { label: 'Offline', async propose() { const plan = plans.shift(); assert.ok(plan, 'nobody has to ask the model here'); return plan; } };
  const { say: ask, now } = await talk(t, { provider, ...options });
  for (const [text, plan, says, more] of steps) {
    plans = plan === null ? [] : [plan].flat();
    const answer = await ask(text);
    if (typeof says === 'string') assert.equal(answer.says, says, text);
    else if (says) assert.match(answer.says, says, text);
    more?.({ ...answer, names: now().dishes.map(dish => dish.name) });
  }
}
const start: Step[] = [['north indian', null], ['add the first one', null, /^Butter Chicken \(Special\) is on your order\./]];
const bill = (...lines: string[]) => (answer: Said) => assert.deepEqual(answer.bill, lines);
const noButton = (answer: Said) => assert.deepEqual(answer.asks, []);

test('what no menu says is said in one sentence, and no other fact takes its place', async t => {
  await play(t, [
    ['north indian', null],
    ['is the second one good for a diabetic?', look({ at: ['S2'], about: ['diet'], unknown: 'if a dish suits diabetics' }), "The menu doesn't say if a dish suits diabetics.", noButton],
    ['kya yeh sugar patient ke liye theek hai?', look({ at: ['S2'], about: ['everything'], unknown: 'ki yeh sugar patient ke liye theek hai' }), 'Menu mein yeh nahi likha ki yeh sugar patient ke liye theek hai.', noButton],
    ['is the first one healthy?', look({ at: ['S1'], unknown: 'if a dish is healthy' }), "The menu doesn't say if a dish is healthy."],
    ['is the first one healthy and how much is it?', look({ at: ['S1'], about: ['price', 'diet'], unknown: 'if a dish is healthy' }), "The menu doesn't say whether Butter Chicken is healthy. Butter Chicken (Special) costs ₹286."],
    ["how many people will one combo feed? we're four on call tonight", look({ at: ['S1'], about: ['size'] }), /^The menu doesn't say how much food is in a portion/],
    ['what chutney comes with it, coconut or tomato?', look({ at: ['S1'], unknown: 'which chutney comes with the dish' }), "The menu doesn't say which chutney comes with the dish."],
    ['do they cook it on the same tawa as the fish?', look({ at: ['S1'], unknown: 'do they cook it on the same tawa as the fish' }), "The menu doesn't say if they cook it on the same tawa as the fish."],
    // An allergen is still read from the label, next to what the menu doesn't say.
    ['is it made from pasteurised milk? my doctor is strict about that', look({ at: ['S1'], unknown: 'if it is made from pasteurised milk' }), /^The menu doesn't say if it is made from pasteurised milk\. Butter Chicken .*has dairy on its label\.$/],
  ]);
});

test('what Twiggy can\'t do is said in one sentence, without a promise and without a button', async t => {
  await play(t, [
    ['kal dopahar ke liye order karna hai', say({ about: 'later' }), 'Main sirf abhi ke liye order kar sakta hoon, kal ke liye nahi.', noButton],
    ['dinner for tomorrow afternoon please', say({ about: 'later' }), 'I can only order for right now, not for tomorrow.', noButton],
    ['tell the driver to ring the bell twice', say({ about: 'contact', cant: 'send the driver a message' }), "I can't send the driver a message.", noButton],
    ['paneer for my party on Sunday', find({ with: ['paneer'], new: true, cant: 'later' }), "I can only order for right now, not for later. Here's what fits. Which one would you like?", ({ names }) => assert.ok(names.every(name => /paneer/i.test(name)))],
    ['show me veg food and tell the cook to use a clean pan', find({ with: ['veg'], new: true, cant: 'use a clean pan' }), "I can't pass a wish on to the kitchen. Here's what fits. Which one would you like?"],
    ['the ones under 300, and wrap them as a present with a note', [find({ with: ['veg'], limits: ['price<300'], rest: 'wrap them as a present with a note' }), say({ about: 'other', cant: 'wrap a present' })], "Here's what fits. Which one would you like? I can't wrap a present.", ({ limits, topic }) => { assert.equal(limits.price, 299); assert.equal(topic.with, undefined); }],
  ]);
});

test('a number can be an age, people, a time or a price for each of them', async t => {
  await play(t, [
    ['something my 5 year old can eat, not spicy and no nuts', find({ without: ['nuts'], limits: ['spice<=1'], new: true }), "Here's what fits. Which one would you like?", ({ limits, topic, asks }) => { assert.deepEqual([limits.avoid, asks], [['peanut', 'tree_nut'], []]); assert.equal(topic.quantity, undefined); }],
    ['compare the first two', look({ at: ['S1', 'S2'], about: ['price', 'minutes'] }), /^[^?]+: ₹\d+, \d+ min\. [^?]+: ₹\d+, \d+ min\.$/, noButton],
    ['we are 5 and starving, something under 200 each', find({ limits: ['price<=200'], count: 5, new: true }), "Here's what fits. Which one would you like?", ({ limits, topic }) => { assert.deepEqual([limits.price, topic.quantity], [999, 5]); }],
    ['five dosas for the panel, 300 each at the most, here within the hour', find({ with: ['dosa'], limits: ['price<=300', 'minutes<=60'], count: 5, new: true, rest: 'for the panel' }), "Here's what fits. Which one would you like?", ({ limits, topic }) => { assert.deepEqual([limits.price, limits.minutes, topic.quantity], [1500, 60, 5]); }],
    ['hot, like 4 or 5 out of 5', find({ limits: ['spice 4-5'], new: true }), undefined, ({ topic }) => assert.deepEqual(topic.ranges?.spice_level, { at_least: 4, at_most: 5 })],
  ]);
});

test('a new wish starts a new search, and "not those" goes on with the last one', async t => {
  await play(t, [
    ['show me something other than paneer', find({ without: ['paneer'] })],
    ['whats the quickest veg thing u have', find({ with: ['veg'], without: ['paneer'], sort: 'least minutes' }), /quickest first/, ({ topic }) => assert.equal(topic.without, undefined)],
    ['cheapest first', find({ with: ['veg'], sort: 'least price' }), /cheapest first/],
    ['something sweet for after', find({ with: ['sweet'], sort: 'least price', new: true }), undefined, ({ topic }) => assert.equal(topic.sort_by, undefined)],
    ['chicken', null],
    ['not the biryanis, too heavy', find({ without: ['biryani'], new: true }), "Here's what fits. Which one would you like?", ({ topic }) => assert.deepEqual([topic.with, topic.without], [['chicken'], ['biryani']])],
    ['which desserts have no egg in them?', find({ with: ['sweet'], without: ['egg'], new: true }), "Here's what fits. Which one would you like?", ({ limits }) => assert.deepEqual([limits.taste, limits.avoid], ['sweet', ['egg']])],
  ]);
});

test('a change that the model has understood is made, in whatever words they ask for it', async t => {
  const [paneer, plain, combo, chicken] = ['Kadai Paneer (Special)', 'Dal Makhani', 'Dal Makhani (Combo)', 'Butter Chicken (Special)'];
  await play(t, [
    ['show me the menu of Masala Kitchen 17', null, undefined, ({ names }) => assert.deepEqual(names.slice(0, 4), [paneer, plain, combo, chicken])],
    ['kadai paneer for me, but not the milder one', change({ do: 'add', dish: 'S1' }), /^Kadai Paneer \(Special\) is on your order\./, bill(`1 ${paneer}`)],
    ['butter chicken bhi daal dena, do plate', change({ do: 'add', dish: 'S4', count: 2 }), undefined, bill(`1 ${paneer}`, `2 ${chicken}`)],
    ['butter chicken ek hi rakhna, do zyada ho jayenge', change({ do: 'less', line: 'B2', count: 1 }), undefined, bill(`1 ${paneer}`, `1 ${chicken}`)],
    ['make it 3 kadai paneer', change({ do: 'set', line: 'B1', count: 3 }), undefined, bill(`3 ${paneer}`, `1 ${chicken}`)],
    ['make one of those three a combo dal makhani instead', change({ do: 'less', line: 'B1', count: 1, rest: 'add S3' }), undefined, bill(`2 ${paneer}`, `1 ${chicken}`, `1 ${combo}`)],
    ['add the second one', null, undefined, bill(`2 ${paneer}`, `1 ${chicken}`, `1 ${combo}`, `1 ${plain}`)],
    ['two dals is one too many. drop the dearer one', change({ do: 'remove', line: 'B3' }), /off your order/, bill(`2 ${paneer}`, `1 ${chicken}`, `1 ${plain}`)],
    ['Clear the whole order, please. Just thinking of dal makes me sick today.', change({ do: 'empty' }), /^I've taken everything off your order/, bill()],
    ['Numbers 1 and 4, one of each.', [change({ do: 'add', dish: 'S1', count: 1, rest: 'and 4, one of each.' }), change({ do: 'add', dish: 'S4', count: 1 })], undefined, bill(`1 ${paneer}`, `1 ${chicken}`)],
  ]);
});

test('nothing is changed twice, and a reason or a word for the kitchen changes nothing', async t => {
  const [paneer, plain, combo, chicken] = ['Kadai Paneer (Special)', 'Dal Makhani', 'Dal Makhani (Combo)', 'Butter Chicken (Special)'];
  await play(t, [
    ['show me the menu of Masala Kitchen 17', null, undefined, ({ names }) => assert.ok(names.includes(paneer) && names.includes(chicken))],
    ['three of the first one', null, undefined, bill(`3 ${paneer}`)],
    // The model has made the same change of the second half again.
    ['One less paneer, Ravi bailed on us.', [change({ do: 'less', line: 'B1', count: 1, rest: 'Ravi bailed on us.' }), change({ do: 'less', line: 'B1', count: 1 })], undefined, bill(`2 ${paneer}`)],
    ['add the butter chicken special', change({ do: 'add', dish: 'S4' }), undefined, bill(`2 ${paneer}`, `1 ${chicken}`)],
    ['Remove the chicken, and tell them to pack the paneer in steel tiffins, no plastic.', [change({ do: 'remove', line: 'B2', rest: 'tell them to pack the paneer in steel tiffins, no plastic.' }), change({ cant: 'note', do: 'add', dish: 'S1' })],
      /^I've taken Butter Chicken \(Special\) off your order\..*I can't pass a wish on to the kitchen\.$/, bill(`2 ${paneer}`)],
    ['add the butter chicken special', change({ do: 'add', dish: 'S4' }), undefined, bill(`2 ${paneer}`, `1 ${chicken}`)],
    ['Butter chicken hata do, sirf paneer rehne do.', [change({ do: 'remove', line: 'B2' }), change({ do: 'remove', line: 'B2' })], undefined, bill(`2 ${paneer}`)],
    // "Veg only" is the reason, and no dish on the order has to be chicken and vegetarian at once.
    ['add the butter chicken special', change({ do: 'add', dish: 'S4' }), undefined, bill(`2 ${paneer}`, `1 ${chicken}`)],
    ['remov teh chiken, veg only for us 2day', change({ do: 'remove', line: 'B2' }), undefined, bill(`2 ${paneer}`)],
    ['Dono ko cancel karke dal makhani combo lagao, utni hi.', change({ do: 'remove', line: 'B1', rest: 'add dal makhani combo count 2' }), undefined, bill(`2 ${combo}`)],
    ['Wo combo wala dal makhani nahi, uski jagah dal makhani regular daal do.', change({ do: 'swap', line: 'B1', dish: 'S2' }), undefined, bill(`2 ${plain}`)],
  ]);
});

test('a model may use another word for the same thing, and their own limits keep their side', async t => {
  await play(t, [
    ['north indian', null],
    ['How far away is the kitchen making that first one, and is it any good?', look({ about: ['distance', 'rating'], at: ['S1'] }), /km away\. It is rated [\d.]+ out of 5\.$/],
    ['show me more, but nothing with a kitchen rated under 4', find({ limits: ['kitchen_rating>=4'], with: ['north indian'] }), undefined, ({ topic }) => assert.deepEqual(topic.ranges?.rating, { at_least: 4 })],
    ['show me healthy-section food rated 4.5 or higher', find({ limits: ['rating>=4.5'], new: true, with: ['healthy-section'] }), /^No open kitchen in Pune has healthy food rated 4\.5 or higher right now\./],
    ['do plate butter chicken chahiye, har plate 300 se upar nahi honi chahiye', find({ with: ['butter chicken'], count: 2, limits: ['price<=300'], new: true }), undefined, ({ limits }) => assert.equal(limits.price, 600)],
    // A limit in it, and no word that orders anything.
    ['twins ke liye 2 butter chicken, dono milake 600 tak', change({ do: 'add', dish: 'S1', count: 2 }), undefined, ({ bill, limits }) => assert.deepEqual([bill, limits.price], [[], 600])],
    ['something sweet', null],
    ['twins ko badam-kaju wagairah se allergy hai, tree nut wale hata do', change({ do: 'remove', dish: 'S1,S5' }), undefined, ({ limits, names }) => { assert.deepEqual(limits.avoid, ['tree_nut']); assert.ok(names.length > 0); }],
    ['ive got a cupon BIRYANI50, aply it', say({ about: 'other', cant: 'apply coupon', unknown: 'apply a coupon' }), "I can't apply coupon.", noButton],
  ]);
});

test('a question or a comparison changes nothing, whatever the model makes of it', async t => {
  await play(t, [
    ...start,
    ['compare the first two', change({ do: 'add', dish: 'S1,S2' }), /^Butter Chicken \(Special\): ₹286, 28 min.* Butter Chicken: ₹228, 28 min/, bill('1 Butter Chicken (Special)')],
    ['whats the price gap between the first two', look({ at: ['S1', 'S2'], unknown: 'the price difference' }), /The difference is ₹58\.$/],
    // Which dish they mean is nothing that a menu could leave out.
    ['pehla zyada teekha hai ya doosra?', look({ at: ['S1', 'S2'], unknown: 'pehla zyada teekha hai ya doosra' }), 'Sab barabar hain, 5 mein se 3.'],
    ['r8 so whats hotter in terms of spice, the 1st or the last of the first two', look({ at: ['S1', 'S2'], unknown: 'if the first is spicier than the second' }), 'They are all the same, 3 out of 5.'],
    ['is the second healthier than the first?', look({ at: ['S1', 'S2'], unknown: 'if the second is healthier than the first' }), "The menu doesn't say if the second is healthier than the first."],
    ['how much would I save with the second one instead of the first?', look({ at: ['S2', 'S1'], about: ['price'] }), /The difference is ₹58\.$/, bill('1 Butter Chicken (Special)')],
    ['how long till it is here if i order right now', null, /^Your order has Butter Chicken \(Special\) .* about 28 minutes\.$/],
    // Nobody has picked a dish yet, least of all the one that the bread should go with.
    ['bread or rice w the 2nd one', [change({ do: 'add', dish: 'S2' }), change({ do: 'add', dish: 'S2' })], undefined, bill('1 Butter Chicken (Special)')],
    ['Please reduce it by one.', [change({ do: 'swap', line: 'B1', dish: 'S2' }), change({ do: 'swap', line: 'B1', dish: 'S2' })], /^I've taken Butter Chicken \(Special\) off your order/, bill()],
  ]);
});

test('a price can be a limit, and it can say which dish they mean', async t => {
  await play(t, [
    ['north indian', null],
    ['the butter chicken for 286, two of them', change({ do: 'add', dish: 'S1', count: 2 }), undefined, bill('2 Butter Chicken (Special)')],
    // Right after the butter chicken, "the one" is still the dish with that price.
    ["I'll have the ₹341 one as well.", change({ do: 'add', dish: 'S4' }), /^Jeera Rice is from Spice Express 89, and one order comes from one kitchen\./, bill('2 Butter Chicken (Special)')],
  ]);
});

test('an allergy counts in whatever words it comes, and taking one back needs a yes', async t => {
  await play(t, [
    ['peanuts can kill me, what can i eat', find({ without: ['peanut'] }), /^I'll leave out peanut\./, ({ limits }) => assert.deepEqual(limits.avoid, ['peanut'])],
    ['no nuts of any kind please', find({ without: ['nuts'] }), undefined, ({ limits }) => assert.deepEqual(limits.avoid, ['peanut', 'tree_nut'])],
    ['i have coeliac disease, so nothing with gluten, ever. what south indian food can be here in 45 minutes?', find({ with: ['south indian'], without: ['gluten'], limits: ['minutes<=45'], new: true }), undefined, ({ limits }) => { assert.ok(limits.avoid.includes('gluten')); assert.equal(limits.minutes, 45); }],
    ['the gluten allergy was a joke, i can eat it. show me pav bhaji', find({ any: ['pav bhaji'], new: true }), undefined, ({ limits }) => assert.ok(limits.avoid.includes('gluten'))],
  ]);
});

test('while the kitchens are closed, the answer comes first and then when they open', async t => {
  await play(t, [
    ['north indian', null, "Here's what fits. Kitchens open at 10:00 am."],
    ['which one is the quickest', look({ at: ['table'], sort: 'least minutes' }), /^(?:The quickest is|.* are equally the quickest).* minutes(?: each)?\. Kitchens open at 10:00 am\.$/],
    ['ok so wen do they open', null, 'Kitchens open at 10:00 am.'],
    ['can i order now n they start cookin wen they open', change({ do: 'order' }), 'I can only order for right now, not for later. Kitchens open at 10:00 am.'],
  ], { instant: new Date('2026-12-21T03:00:00+05:30') });
});

// These were right on 25 December. When the model began to think longer, it sent another call for them, and that has to lead to the same answer.
test('the same words lead to the same answer, whichever of two calls the model sends', async t => {
  const spicy = (from: Topic) => assert.deepEqual(from.ranges?.spice_level, { under: 3 });
  await play(t, [
    ['spicy paneer', find({ with: ['spicy', 'paneer'], new: true })],
    ['bit less spicy pls', find({ limits: ['spice<5'], with: ['paneer'] }), undefined, ({ topic }) => spicy(topic)],
    ['spicy', find({ with: ['spicy'], new: true })],
    ['jst the veg ones', find({ with: ['veg'], new: true }), undefined, ({ limits }) => assert.deepEqual([limits.diet, limits.taste], ['vegetarian', 'spicy'])],
    ['veg biryani', find({ with: ['veg', 'biryani'], new: true })],
    ['Meat is fine too', find({ with: ['meat'], new: true }), undefined, ({ topic, limits }) => assert.deepEqual([topic.with, limits.diet], [['biryani'], 'any'])],
    ['paneer', find({ with: ['paneer'], new: true })],
    ['bada wala dikhao', look({ at: ['S2'] }), undefined, ({ names }) => assert.ok(names.slice(0, 3).every(name => /Paneer.*\(Large\)/.test(name)))],
    ['large or special, dosnt matter', find({ new: true }), undefined, ({ names }) => assert.ok(names.slice(0, 6).every(name => /\((?:Large|Special)\)/.test(name)))],
    // What they said about the spice stays until they take it back.
    ['any spice is fine', null],
    ['north indian', null],
    ['is the 1st one chinees', look({ at: ['S1'], about: ['cuisine'] }), "No, Butter Chicken isn't Chinese food. It is North Indian food."],
    ['1st or 2nd, whch is closer', look({ at: ['S1', 'S2'], unknown: 'which is closer' }), /2\.6 km/],
    ['pehla ya doosra, kaunsa zyada paas hai?', look({ at: ['S1', 'S2'], unknown: 'kaunsa zyada paas hai' }), /2\.6 km/],
    ['What does #1 contain?', look({ at: ['S1'], unknown: 'what does #1 contain' }), /^Butter Chicken \(Special\) has dairy on its label/],
    ['When will service begin tomorrow at breakfast?', say({ about: 'other', unknown: 'when will service begin tomorrow at breakfast' }), /10:00 am/],
    // Every order is a meal that is delivered, so nothing of this is left to do.
    ['Show me pav bhaji for dinner for less than ₹110, with delivery.', find({ with: ['pav bhaji'], limits: ['price<110'], new: true, rest: 'dinner, delivery' }), /^Only one dish fits: [^.]+\. Say “add it” if you'd like it\.$/],
    // How much is in a combo is on no menu.
    ['How many people will one Combo biryani feed?', look({ about: ['size'], at: ['S1'] }), /menu doesn't say/],
  ]);
});
