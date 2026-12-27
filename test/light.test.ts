import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { light } from '../src/genie/light.ts';
import { change, find, look, play, say, type Said, type Step } from './play.ts';
import { nothing, talk } from './table-helpers.ts';
import { NONE } from '../web/src/table/lib/limits.ts';
import { limitsFrom } from '../web/src/twiggy/convert.ts';
import { foundFrom } from '../web/src/twiggy/state.ts';

// "Something light" on Genie's button showed healthy dishes, and the same words, typed, got "the menu doesn't say which dishes are light". Both go
// through one rule now (src/genie/light.ts). There is one test for each way of saying it that Aayush has listed.

const city = 'Mumbai';
const six = ({ dishes }: Pick<Said, 'dishes'>) => dishes.slice(0, 6).map(d => `${d.id} ${d.name}`);
/** What somebody sees who presses the button. */
async function pressed(t: TestContext): Promise<string[]> {
  let shown: string[] = [];
  await play(t, [['order me some dinner', null, undefined, ({ asks }) => assert.ok(asks.includes('Something light'), asks.join())], ['Something light', null, /^Here's what fits/, said => { shown = six(said); }]], { city });
  assert.equal(shown.length, 6);
  return shown;
}
/** The same, when a limit has been set by hand on the page before. */
async function pressedWith(t: TestContext, limits: object) {
  const { app } = await talk(t, { profile: { city } });
  const { answer } = await app.ask('order me some dinner', { limits: { ...nothing, ...limits } });
  assert.ok(answer.asks.includes('Something light'), answer.asks.join());
  const { table, limits: now, topic } = (await app.ask('Something light', { limits: answer.limits, topic: answer.topic })).answer;
  // The page puts them in the order in which they stand there.
  return foundFrom({ mine: NONE }, table!, { limits: limitsFrom(now), topic, kitchen: table!.kitchen }).dishes.slice(0, 6).map(d => d.id);
}
/** What a model may make of such words. Whatever it is, the table has to be the same. */
const guesses = [{ with: ['light'] }, { with: ['healthy'] }, { with: ['mild'] }, { with: ['halka'] }, {}];
async function same(t: TestContext, text: string) {
  const button = await pressed(t);
  // These words need no model.
  const step: Step = [text, null, /^(?:Here's what fits\. Which one would you like\?|Yeh sab aapke liye hai\. Kaunsa chahiye\?)$/, said => { assert.deepEqual(six(said), button, text); assert.ok(said.dishes.every(d => d.cuisine === light.cuisine)); }];
  await play(t, [step], { city });
}

test('"something light" shows the dishes of the button, in the same order', t => same(t, 'something light'));
test('"kuch halka sa" shows the same', t => same(t, 'kuch halka sa'));
test('"light sa kuch khana hai" shows the same', t => same(t, 'light sa kuch khana hai'));
test('"कुछ हल्का दिखाओ" shows the same', t => same(t, 'कुछ हल्का दिखाओ'));

test('"dhai sau ke andar kuch halka sa" is the same search, with nothing over ₹250', async t => {
  const button = await pressedWith(t, { price: 250 });
  assert.equal(button.length, 6);
  for (const guess of guesses) for (const limits of [['price<=250'], undefined]) {
    await play(t, [['dhai sau ke andar kuch halka sa', find({ ...guess, ...(limits && { limits }), new: true }), /^Yeh sab aapke liye hai/, ({ dishes, limits }) => {
      assert.deepEqual(dishes.slice(0, 6).map(d => d.id), button, JSON.stringify(guess));
      assert.ok(dishes.every(d => d.cuisine === light.cuisine && d.price <= 250));
      assert.equal(limits.price, 250);
    }]], { city });
  }
});

test('"something light, no peanuts" is the same search, without any dish that has peanuts', async t => {
  // No healthy kitchen has a dish with peanuts today, and some have dairy. So the same is said about dairy, where it takes dishes away.
  for (const [text, label] of [['something light, no peanuts', 'peanut'], ['something light, no dairy', 'dairy']] as const) {
    const button = await pressedWith(t, { avoid: [label] });
    assert.equal(button.length, 6);
    for (const guess of guesses) for (const without of [[label], undefined]) {
      await play(t, [[text, find({ ...guess, ...(without && { without }), new: true }), /Which one would you like\?$/, ({ dishes, limits }) => {
        assert.deepEqual(dishes.slice(0, 6).map(d => d.id), button, `${label} ${JSON.stringify(guess)}`);
        assert.ok(dishes.every(d => d.cuisine === light.cuisine && !d.allergens.includes(label)));
        assert.deepEqual(limits.avoid, [label]);
      }]], { city });
    }
    const all = await pressedWith(t, {});
    assert.equal(all.every(id => button.includes(id)), label === 'peanut', 'the button without a limit does show dairy');
  }
});

test('"something lightly spiced" is about the spice, and shows mild dishes', async t => {
  for (const guess of [...guesses, { with: ['less spicy'] }]) {
    await play(t, [['something lightly spiced', find({ ...guess, new: true }), /^Here's what fits/, ({ dishes }) => {
      assert.ok(dishes.length > 0 && dishes.every(d => d.spice <= 2), dishes.map(d => d.spice).join());
      assert.ok(dishes.some(d => d.cuisine !== light.cuisine), 'any kitchen makes mild food');
    }]], { city });
  }
});

test('where no healthy kitchen is open they hear so and get mild dishes, and nobody claims that a dish is light', async t => {
  await play(t, [['something light', null, 'No healthy kitchen is open in Pune right now, so these are mild dishes. Which one would you like?', ({ dishes, limits, topic }) => {
    assert.ok(dishes.length > 0 && dishes.every(d => d.spice <= 2));
    assert.equal(limits.taste, null);
    assert.ok(!topic.cuisine);
  }], ['butter chicken', null, undefined, ({ says }) => assert.doesNotMatch(says, /mild/, 'they never asked for mild')]], { city: 'Pune' });
  // A model that says that nobody knows changes nothing about it, and a question about one dish still gets the truth.
  await play(t, [['aaj kuch halka khane ka mann hai', say({ about: 'other' }), /^Yeh sab aapke liye hai/, ({ dishes }) => assert.ok(dishes.every(d => d.cuisine === light.cuisine))],
    ['is the first one light?', look({ at: ['S1'], with: ['light'] }), /doesn't say whether .* is light/]], { city });
});

test('"kuch halka" in the place of a dish is light food as well', async t => {
  await play(t, [['show me something spicy', find({ with: ['spicy'], new: true })], ['add the first one', null],
    ['iski jagah kuch halka de do', change({ do: 'swap', line: 'B1' }), undefined, ({ dishes, bill }) => { assert.equal(bill.length, 1, 'the dish is still there until they pick another'); assert.ok(dishes.length > 0 && dishes.every(d => d.cuisine === light.cuisine), dishes.map(d => d.cuisine).join()); }]], { city });
});
