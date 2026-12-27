import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onlyAdds } from '../src/genie/exact.ts';
import type { Proposal } from '../src/genie/provider.ts';
import { change, find, look, play, say, type Said, type Step } from './play.ts';

// On 26 December 2026 "add one dabeli and one pav bhaji" once got "Something went wrong" on the live site. The model had named one of the
// two, code put the other one back in, and then Genie looked for one dish that is both.

const kindsOf = ({ names }: Said) => [...new Set(names.map(name => name.replace(/ \(.*\)$/, '')))];
const dabelis = (said: Said) => {
  assert.deepEqual(kindsOf(said), ['Dabeli']);
  assert.match(said.says, /After that, I'll go on with “(?:one )?pav bhaji”\.$/);
};
const both: Step[] = [['add one dabeli and one pav bhaji', null, undefined, dabelis], ['the first one', null, /^Dabeli \(Special\) is on your order\./, said => {
  assert.deepEqual(said.bill, ['1 Dabeli (Special)']);
  assert.deepEqual(kindsOf(said), ['Pav Bhaji'], 'the second dish comes next, from the same kitchen');
}], ['the first one', null, /Say yes to place it\.$/, ({ bill }) => assert.deepEqual(bill, ['1 Dabeli (Special)', '1 Pav Bhaji (Large)'])]];

test('two dishes in one message are two requests, and nobody has to ask a model which is which', async t => {
  await play(t, both);
  assert.deepEqual(onlyAdds('add 2 dabeli, 3 vada pav and a gulab jamun'), ['2 dabeli', '3 vada pav', 'gulab jamun']);
  assert.deepEqual(onlyAdds('ek dabeli aur do pav bhaji add karo'), ['ek dabeli', 'do pav bhaji']);
  assert.deepEqual(onlyAdds('daal do ek vada pav'), ['ek vada pav']);
  // Anything else in the message is for a model to read.
  for (const text of ['add one more dabeli', 'add dabeli or pav bhaji', 'add dabeli and something sweet', 'add a large dabeli', 'add one dabeli under 200', 'should I add a dabeli?', "don't add the dabeli", 'dabeli and pav bhaji', 'add two and a dabeli', 'remove one dabeli and add a pav bhaji']) assert.equal(onlyAdds(text), null, text);
});

test('whatever a model makes of two dishes, each of them is looked for by itself', async t => {
  const text = 'I am so hungry, add one dabeli and one pav bhaji';
  const plans: Proposal[] = [
    find({ with: ['dabeli'], new: true, rest: 'add one pav bhaji' }), find({ with: ['dabeli'], new: true, rest: 'one pav bhaji' }), find({ together: [{ dish: 'dabeli', count: 1 }], new: true, rest: 'one pav bhaji' }),
    change({ do: 'add' }), change({ do: 'add', dish: 'S1' }), change({ do: 'add', rest: 'add one pav bhaji' }), change({ do: 'add', dish: 'dabeli', count: 1, rest: 'one pav bhaji' }),
  ];
  for (const plan of plans) await play(t, [[text, plan, undefined, dabelis]]);
  // A model that has left one of them out has still heard two dishes. Then they come as a set from one kitchen.
  for (const plan of [find({ with: ['dabeli'], new: true }), find({ with: ['dabeli', 'pav bhaji'], new: true }), find({ together: [{ dish: 'dabeli', count: 1 }], new: true }), look({ at: ['table'], with: ['dabeli'] })]) {
    await play(t, [[text, [plan, plan], undefined, said => { assert.doesNotMatch(said.says, /went wrong/); assert.deepEqual(kindsOf(said).sort(), ['Dabeli', 'Pav Bhaji']); }]]);
  }
});

test('an answer that nothing can be done with is asked for once more, before anybody hears that something went wrong', async t => {
  const faults: unknown[] = [];
  const breaks = (times: number) => ({ onSearch: () => { if (times-- > 0) throw new TypeError('nobody has thought of this'); }, onFault: (error: unknown) => { faults.push(error); } });
  const spicy = find({ with: ['spicy'], new: true });
  // Every message pays into the allowance for second tries.
  for (const text of ['something with a kick', 'I fancy a kick']) await play(t, [[text, spicy, /^Here's what fits/]]);
  await play(t, [['I would love something with a kick', [spicy, spicy], /^Here's what fits/, ({ asked, names }) => { assert.equal(asked.length, 2); assert.equal(names.length, 6); }]], { hooks: breaks(1) });
  assert.equal(faults.length, 1);
  await play(t, [['I would love something with a kick', [spicy, spicy], "Something went wrong, and I haven't done that. Please try again."]], { hooks: breaks(9) });
  // Code understands this one without a model. When something breaks there, a model gets to read it once.
  await play(t, [['north indian', find({ with: ['north indian'], new: true }), /^Here's what fits/, ({ asked }) => assert.equal(asked.length, 1)]], { hooks: breaks(1) });
  // What a model says about nothing at all still gets an answer.
  await play(t, [['blah blah', [say({ about: 'other' })], /What would you like to eat\?$/]]);
});
