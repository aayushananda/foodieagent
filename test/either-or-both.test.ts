import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Provider } from '../src/genie/provider.ts';
import { find, guided } from './guided.ts';
import { open } from './table-helpers.ts';

// One dish that is both, or one of two dishes: a model mixes them up, and then the answer is empty or has half the menu in it.
// Their own words say which one they mean.

test('a follow-up narrows what they had, even when a model asks for the old wish or the new one', async t => {
  const { say } = await guided(t);
  const cases: [string, object, string, object, (dish: { name: string; mark: string; spice: number; cuisine?: string }) => boolean][] = [
    ['Something south indian', { with: ['south indian'] }, 'Only the vegetarian ones', { any: ['south indian', 'veg'] }, dish => dish.mark === 'veg'],
    ['dosa or chicken', { any: ['dosa', 'chicken'] }, 'only the vegetarian ones', { any: ['dosa', 'chicken', 'veg'] }, dish => dish.mark === 'veg' && /dosa/i.test(dish.name)],
    ['dosa or idli', { any: ['dosa', 'idli'] }, 'sirf teekhe wale', { any: ['dosa', 'idli', 'spicy'] }, dish => dish.spice >= 3 && /dosa|idli/i.test(dish.name)],
    ['Something with paneer', { with: ['paneer'] }, 'less spicy, please', { any: ['paneer', 'mild'] }, dish => dish.spice < 3 && /paneer/i.test(dish.name)],
  ];
  for (const [first, before, second, after, right] of cases) {
    await say(first, find(before));
    const { table, says } = await say(second, find(after));
    assert.ok(table?.dishes.length && table.dishes.slice(0, 6).every(right), `${second}: ${says} ${table?.dishes.slice(0, 6).map(dish => dish.name).join(', ')}`);
  }
});

test('"mirch kam" says the same as "kam mirch", unless a number follows', async t => {
  const { say } = await guided(t);
  const mild = (await say('veg ho aur mirch kam ho', find({ any: ['veg', 'mild'] }))).table!.dishes.slice(0, 6);
  assert.ok(mild.length && mild.every(dish => dish.spice < 3 && dish.mark === 'veg'));
  const hot = (await say('mirch kam se kam 3 ho', find({ limits: ['spice>=3'] }))).table!.dishes.slice(0, 6);
  assert.ok(hot.length && hot.every(dish => dish.spice >= 3));
});

const nobody: Provider = { label: 'Away', async propose() { throw new Error('Nobody answers.'); } };

test('nobody sells drinks, so no dish is offered in their place', async t => {
  const { app } = await open(t, { provider: nobody, profile: { city: 'Pune' } });
  const ask = async (text: string, more: object = {}) => (await app.ask(text, { fresh: true, ...more })).answer;
  for (const [text, drink] of [['coffee', 'coffee'], ['lassi', 'lassi'], ['cold coffee', 'coffee'], ['sweet lassi', 'sweet lassi'], ['coconut water', 'coconut water']]) {
    assert.equal((await ask(text!)).says, `No open kitchen in Pune has ${drink} right now. Shall I show you the best rated dishes?`);
  }
  const { limits, topic } = await ask('coffee');
  assert.ok((await ask('yes', { fresh: false, limits, topic })).table!.dishes.length);
  // Buttermilk is in a dish as well, and which one the menu doesn't say. Nobody may read that there is none.
  assert.equal((await ask('buttermilk')).says, 'Did you mean with buttermilk or without buttermilk?');
  assert.match((await ask('coffee and idli')).says, /^No open kitchen in Pune has coffee right now\. Here's what fits\./);
});

test('what nobody sells is missing for that reason, and no limit is to blame', async t => {
  const { app } = await open(t, { provider: nobody, profile: { city: 'Pune' } });
  const says = async (text: string) => (await app.ask(text, { fresh: true })).answer.says;
  assert.match(await says('tandoori roti'), /^No open kitchen in Pune has roti right now\. Would you like .+ instead\?$/);
  assert.match(await says('steamed momos'), /^No open kitchen in Pune has momos right now\. Would you like .+ instead\?$/);
  assert.match(await says('chai and samosa'), /^No open kitchen in Pune has chai or samosa right now\. Would you like .+ instead\?$/);
  // Rice is there, and nobody knows whether it's steamed.
  assert.equal(await says('steamed rice'), "The menu doesn't say which dishes are steamed. Shall I show you rice anyway?");
  assert.match(await says('chai aur samosa'), /^Pune mein abhi kisi khule kitchen mein chai ya samosa nahi hai\. Uski jagah .+ chalega\?$/);
});

test('words that no menu can answer need no model either', async t => {
  const { app } = await open(t, { provider: nobody, profile: { city: 'Pune' } });
  const says = async (text: string) => (await app.ask(text, { fresh: true })).answer.says;
  assert.equal(await says('italian'), 'No kitchen in Pune has Italian food. Shall I show you the best rated dishes?');
  assert.equal(await says('cold drink'), 'No kitchen in Pune has cold drinks. Shall I show you the best rated dishes?');
  assert.equal(await says('breakfast'), "The menu doesn't say which dishes are good for breakfast. Shall I show you the best rated dishes?");
  // Light food is the food of the healthy kitchens. None of them is open in Pune, so mild dishes come nearest.
  assert.equal(await says('kuch halka'), 'Pune mein abhi koi healthy kitchen khula nahi hai, isliye yeh kam teekhi dishes hain. Kaunsa chahiye?');
});
