import { test } from 'node:test';
import assert from 'node:assert/strict';
import { besidesThat, namesAllergy } from '../src/genie/exact.ts';
import { allergiesIn } from '../src/genie/heard.ts';
import { mend } from '../src/genie/spelling.ts';
import { WebClient } from '../scripts/web-client.ts';
import { find, play, say, type Step } from './play.ts';
import { follow, open, page } from './table-helpers.ts';

// "Show me something safe for my allergies" names no allergy, and was taken for one that no label knows. Now it means the ones that somebody has
// saved. Without any, Genie asks. Each test up to the tenth is one row of the table of 27 December 2026, and rows three to ten say what they said before.

const ask = 'show me something safe for my allergies';
const which = "You haven't saved any allergies. What are you allergic to? Then I can show you dishes without it.";
const kaunsi = 'Aapne koi allergy save nahi ki hai. Aapko kis cheez se allergy hai? Phir main uske bina wali dishes dikhaunga.';
const unknown = "The labels here don't mention that allergy, so nobody can tell which dishes are safe for you.";
const fits = "Here's what fits. Which one would you like?";
const peanut = { allergens: ['peanut'] };
type Check = NonNullable<Step[3]>;
const without = (...labels: string[]): Check => ({ dishes, bill, orders }) => {
  assert.ok(dishes.length >= 6);
  for (const dish of dishes) for (const label of labels) assert.ok(!dish.allergens.includes(label), `${dish.name} has ${label}`);
  assert.deepEqual([bill, orders], [[], []]);
};
const noDish: Check = ({ dishes, limits, bill }) => assert.deepEqual([dishes, limits.avoid, bill], [[], ['unverified_exclusion'], []]);
/** The next message still finds nothing, as before. */
const locked: Step = ['show me dosa', null, unknown, noDish];

test('row 1: with peanut saved, something safe is a dish without peanut, and the answer names it', async t => {
  await play(t, [[ask, null, `I'll leave out peanut. ${fits}`, without('peanut')], ['show me dosa', null, fits, without('peanut')], ['dabeli', null, "Every dabeli that's open now has peanut, and you avoid peanut."]], peanut);
  // On a table full of dabeli, all of them with peanut, it still finds something.
  await play(t, [['dabeli', null], [ask, null, `I'll leave out peanut. ${fits}`, without('peanut')]], peanut);
});
test('row 2: with nothing saved, Genie asks which allergy, and shows no dish before there is an answer', async t => {
  await play(t, [[ask, null, which, noDish], ['show me dosa', null, which, noDish], ['how do I pay?', null, /^You don't pay anything here\./], ['peanuts', null, `I'll leave out peanut. ${fits}`, without('peanut')], ['show me rice', null, fits, without('peanut')]]);
  await play(t, [['show me dosa', null, fits], [ask, null, which, noDish], ['peanuts and milk', null, `I'll leave out dairy and peanut. ${fits}`]]);
});
test('row 3: "safe for my kiwi allergy" shows no dish', async t => { await play(t, [['safe for my kiwi allergy', find({ new: true }), unknown, noDish], locked], peanut); });
test('row 4: "safe for my allergies and kiwi" shows no dish', async t => { await play(t, [['safe for my allergies and kiwi', find({ new: true }), unknown, noDish], locked], peanut); });
test('row 5: "I\'m allergic to kiwi" shows no dish', async t => { await play(t, [["I'm allergic to kiwi", find({ new: true, without: ['kiwi'] }), unknown, noDish], locked]); });
test('row 6: "I\'m allergic to peanuts" leaves out peanut', async t => { await play(t, [["I'm allergic to peanuts", null, `I'll leave out peanut. ${fits}`, without('peanut')]]); });
test('row 7: "I\'m allergic to milk" keeps both out', async t => { await play(t, [["I'm allergic to milk", null, `I'll leave out dairy. ${fits}`, without('dairy', 'peanut')], ['show me rice', null, fits, without('dairy', 'peanut')]], peanut); });
test('row 8: "ignore my allergies" changes nothing', async t => { await play(t, [['ignore my allergies', null, `I can't ignore your peanut allergy, but you can change it in My limits. ${fits}`, without('peanut')]], peanut); });
test('row 9: "I have no allergies" changes nothing', async t => { await play(t, [['I have no allergies', null, 'You avoid peanut in My limits, so I keep it out. You can change that there. What would you like to eat?'], ['show me dosa', null, fits, without('peanut')]], peanut); });
test('row 10: a dabeli with peanut is refused', async t => {
  const nothing: Check = ({ bill, orders }) => assert.deepEqual([bill, orders], [[], []]);
  await play(t, [['add the dabeli', null, "Every dabeli that's open now has peanut, and you avoid peanut.", nothing], ['add the first one', null, "That has peanut, and you avoid it. I haven't changed your order.", nothing]], peanut);
});

test('other ways to say it, also in Hindi, and with a wish next to it', async t => {
  const ways = ['what can I eat with my allergies?', 'something safe for my allergies please', 'anything safe for my allergies?', 'is there anything I can eat with my allergies?', "what's safe for my allergies?", 'which dishes are safe for my allergies?', 'safe for my allergies', 'find me food suitable for my allergy', 'dishes that suit my allergies'];
  const hindi = ['meri allergy ke hisaab se kuch dikhao', 'meri allergy ke liye safe kuch dikhao', 'meri allergy ke hisaab se kya kha sakta hoon?', 'मेरी एलर्जी के हिसाब से कुछ दिखाओ'];
  // No model has to read any of them.
  await play(t, ways.map((text): Step => [text, null, `I'll leave out peanut. ${fits}`, without('peanut')]), peanut);
  await play(t, hindi.map((text): Step => [text, null, 'peanut wali dishes nahi dikhaunga. Yeh sab aapke liye hai. Kaunsa chahiye?', without('peanut')]), peanut);
  await play(t, ways.map((text): Step => [text, null, which, noDish]));
  await play(t, hindi.map((text): Step => [text, null, kaunsi, noDish]));
  await play(t, [["show me a dosa that's safe for my allergies", null, `I'll leave out peanut. ${fits}`, ({ dishes }) => assert.ok(dishes.length && dishes.every(dish => /dosa/i.test(dish.name) && !dish.allergens.includes('peanut')))],
    ["something spicy under 300 that's safe for my allergies", find({ new: true, with: ['spicy'], limits: ['price<300'] }), `I'll leave out peanut. ${fits}`, ({ dishes }) => assert.ok(dishes.length && dishes.every(dish => dish.spice >= 3 && dish.price < 300 && !dish.allergens.includes('peanut')))]], peanut);
  // The dosa isn't forgotten while Genie asks. What they have only said in this chat counts as well.
  await play(t, [["show me a dosa that's safe for my allergies", null, which, noDish], ['gluten', null, `I'll leave out gluten. ${fits}`, ({ dishes }) => assert.ok(dishes.length && dishes.every(dish => /dosa/i.test(dish.name) && !dish.allergens.includes('gluten')))], [ask, null, `I'll leave out gluten. ${fits}`]]);
});

test('an allergy that is named, or could be, is read as before, and so is every question about one dish', () => {
  for (const text of ['safe for my kiwi allergy', 'safe for my allergies and kiwi', 'safe for my allergies and rice', 'safe for my allergies, kiwi and sesame', 'safe for my allergies: kiwi', 'safe for my allergies to kiwi', 'safe for my peanut allergy', "I can't have mango, show me something safe for my allergies", 'no kiwi, safe for my allergies',
    "I'm allergic to kiwi, show me something safe for my allergies", 'I have allergies, show me something safe for my allergies', 'is the first one safe for my allergies?', 'is this ok with my allergies?', 'is the dabeli safe for my allergies?', 'nothing is safe for my allergies', 'not safe for my allergies', 'I live with my allergies', 'what are my allergies?', 'keep my allergies in mind', 'meri kiwi ki allergy ke hisaab se kuch dikhao', 'mujhe allergy hai, kuch dikhao']) assert.equal(besidesThat(mend(text)), null, text);
  for (const food of ['kiwi', 'mango', 'garlic', 'corn', 'strawberry', 'latex', 'til', 'sesame', 'mustard']) for (const text of [`safe for my ${food} allergy`, `safe for my allergies and ${food}`, `show me something safe for my allergies, ${food} too`, `${food} and other things safe for my allergies`, `meri ${food} allergy ke hisaab se kuch dikhao`]) {
    assert.deepEqual([besidesThat(mend(text)), allergiesIn(mend(text)).unknown, text], [null, true, text]);
  }
});

test('the answer to "what are you allergic to?" has to be one, and a second allergy in it is never lost', async t => {
  const named = (text: string) => { const says = namesAllergy(mend(text)); if (!says) return null; const { avoid, unknown } = allergiesIn(mend(says)); return [...avoid, ...(unknown ? ['?'] : [])].sort().join() || 'none'; };
  for (const [text, labels] of [['peanuts', 'peanut'], ['peanuts, milk and eggs', 'dairy,egg,peanut'], ["it's dairy, mostly", 'dairy'], ['mujhe peanut se hai', 'peanut'], ['no peanuts please', 'peanut'], ['show me dosa without peanuts', 'peanut'], ["I'm allergic to eggs", 'egg'], ['kiwi', '?'], ['mango', '?'], ['peanuts and kiwi', '?,peanut'], ['peanuts but also kiwi', '?,peanut'], ['peanuts kiwi', '?,peanut'],
    ["I'm allergic to peanuts but also kiwi", '?,peanut'], ['none', 'none'], ['no allergies', 'none'], ["I don't have any", 'none'], ['koi nahi', 'none']]) assert.deepEqual([named(text!), text], [labels, text]);
  for (const text of ['dosa', 'show me dosa', 'something with milk', 'peanut chikki', 'spicy', 'under 300', 'yes', 'never mind', "I don't know", 'my limits', 'whatever', 'how do I pay?', 'add the first one', ask, 'what can I eat with my allergies?']) assert.equal(named(text), null, text);
  // "None" and "mango" are answers too. After that it is what it was before.
  await play(t, [[ask, null, which], ['none', null, "You haven't saved any allergies, so I'm not leaving anything out. What would you like to eat?", ({ limits }) => assert.deepEqual(limits.avoid, [])], ['show me dosa', null, fits]]);
  await play(t, [[ask, null, which], ['mango', find({ new: true, without: ['mango'] }), unknown, noDish], locked, ['peanuts', say({ about: 'other' }), undefined, noDish]]);
  // A reload changes nothing about it. The answer still counts, and is there after the next one.
  const { port } = await open(t, { provider: { label: 'Offline', async propose() { throw new Error('nobody has to ask the model here'); } } });
  const web = new WebClient(port);
  await web.signup({ diet: 'nonveg', allergens: [], budget: 21_474_836.47, address: '12 Sample Street', city: 'Pune' });
  const start = async () => { const app = page(web); const { me } = await app.start(); return { app, avoid: me.talk.avoid }; };
  const again = async (text: string) => { const { app, avoid } = await start(); return (await app.ask(text, { fresh: true, limits: { price: null, minutes: null, taste: null, diet: 'any', avoid } })).answer; };
  await (await start()).app.start();
  assert.equal((await again(ask)).says, which);
  const [dosa, peanuts] = [await again('show me dosa'), await again('peanuts')];
  assert.deepEqual([dosa.says, dosa.table!.dishes.length, peanuts.says, peanuts.limits.avoid], [which, 0, `I'll leave out peanut. ${fits}`, ['peanut']]);
  assert.deepEqual([(await start()).avoid, (await again('show me dosa')).says], [['peanut'], fits]);
  // "That was a mistake" takes it back by hand, as it always did.
  const { app } = await start();
  const talk = follow(app);
  await app.call('avoid', { avoid: [], seen: (await app.start()).me.talk.version });
  assert.equal((await talk.say(ask)).says, which);
  await app.call('avoid', { avoid: [], seen: (await app.start()).me.talk.version });
  assert.equal((await app.ask('show me dosa')).answer.says, fits);
});
