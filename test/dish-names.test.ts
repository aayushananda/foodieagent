import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Provider } from '../src/genie/provider.ts';
import { isOpen } from '../src/policy.ts';
import { change, find, guided } from './guided.ts';
import { evening, open, page, talk } from './table-helpers.ts';

// People rarely say the whole name of a dish. "Fried rice" is enough for a Schezwan Fried Rice, and it needs no model.

const nobody: Provider = { label: 'Away', async propose() { throw new Error('Nobody answers.'); } };
const plain = (name: string) => name.replace(/\s*\([^)]*\)$/, '').toLowerCase();
/** By themselves these are a label, a way to cook, a mark or a bread. Genie asks about them, or reads them as that. */
const alone = new Set(['butter', 'crab', 'egg', 'peanut', 'prawn', 'fried', 'veg', 'pao', 'pao chicken']);

for (const city of ['Pune', 'Chennai']) test(`every part of a dish's name finds that dish, in ${city}`, async t => {
  const { db, app } = await open(t, { provider: nobody, profile: { city } });
  // Only what somebody could have right now.
  const { rows } = await db.query<{ name: string; open_hours: string; is_open: boolean }>(`SELECT d.name, r.open_hours, r.is_open FROM dishes d
    JOIN restaurants r ON r.id = d.restaurant_id WHERE r.city = $1`, [city]);
  const parts = new Set(rows.filter(row => isOpen(row, new Date(evening))).flatMap(({ name }) => { const words = plain(name).split(' '); return words.flatMap((_, i) => words.slice(i).map((_, j) => words.slice(i, i + j + 1).join(' '))); }));
  assert.ok(parts.size > 60, String(parts.size));
  const odd: string[] = [];
  for (const part of parts) if (!alone.has(part) && !part.includes('(')) {
    const { answer } = await app.ask(part, { fresh: true });
    if (!answer.table?.dishes.some(dish => plain(dish.name).includes(part))) odd.push(`${part}: ${answer.says}`);
  }
  assert.deepEqual(odd, []);
});

test('fried rice is a dish, and "something fried" is a question that no menu answers', async t => {
  const { say } = await talk(t, { provider: nobody });
  for (const text of ['fried rice', 'I want fried rice', 'fried rice please', 'spicy fried rice']) {
    const { table, says } = await say(text);
    assert.ok(table?.dishes.length && table.dishes.every(dish => /fried rice/i.test(dish.name)), `${text}: ${says}`);
  }
  assert.match((await say('something fried')).says, /^The menu doesn't say which dishes are fried\./);
});

test('"non veg" and "eggless" work without a model, however they are written', async t => {
  const { app } = await open(t, { provider: nobody, profile: { city: 'Pune' } });
  for (const text of ['non veg', 'non-veg', 'nonveg', 'Non vegetarian', 'show me non veg dishes']) {
    const { table, says } = (await app.ask(text, { fresh: true })).answer;
    assert.ok(table?.dishes.length && table.dishes.every(dish => dish.mark === 'nonveg'), `${text}: ${says}`);
  }
  const { table } = (await app.ask('eggless', { fresh: true })).answer;
  assert.ok(table!.dishes.slice(0, 6).every(dish => dish.mark !== 'egg' && !dish.allergens.includes('egg')));
});

test('a model that takes "fried rice" apart still brings fried rice', async t => {
  const { say } = await guided(t);
  const { table, says, bill } = await say('fried rice under 300 please', find({ with: ['fried', 'rice'], limits: ['price<300'] }), change('review'));
  assert.ok(table?.dishes.length && table.dishes.slice(0, 6).every(dish => /fried rice/i.test(dish.name) && dish.price < 300), says);
  assert.deepEqual(bill, []);
});

test('whoever wants meat or fish that nobody sells is offered another dish with meat or fish', async t => {
  const { app } = await open(t, { provider: nobody, profile: { city: 'Pune' } });
  const offered = async (text: string, on: ReturnType<typeof page> = app) => (await on.ask(text, { fresh: true })).answer.table?.why?.instead;
  for (const text of ['fish', 'fish curry', 'prawn curry', 'seafood', 'non veg biryani', 'non veg momos', 'chicken noodles', 'mutton biryani']) {
    const other = await offered(text);
    assert.equal(other?.mark, 'nonveg', `${text}: ${other?.name}`);
  }
  for (const text of ['veg kebab', 'paneer kebab', 'veg momos', 'biryani', 'dal tadka']) {
    const other = await offered(text);
    assert.equal(other?.mark, 'veg', `${text}: ${other?.name}`);
  }
  // Whoever only eats vegetarian food is never offered meat, whatever they type.
  const { app: vegetarian } = await open(t, { provider: nobody, profile: { city: 'Pune', diet: 'veg' } });
  assert.equal((await offered('biryani', vegetarian))?.mark, 'veg');
  assert.notEqual((await offered('fish curry', vegetarian))?.mark, 'nonveg');
});

test('a dish is only offered in the place of another when it is like it', async t => {
  const { app } = await open(t, { provider: nobody, profile: { city: 'Chennai' } });
  const ask = async (text: string) => (await app.ask(text, { fresh: true })).answer;
  const dal = await ask('dal');
  assert.match(dal.says, /^No open kitchen in Chennai has dal right now\. Would you like Idli Sambar instead\?$/);
  assert.equal(dal.table!.why!.instead!.mark, 'veg');
  // The best rated dish of the city is no ice cream. North Indian food there is, from a kitchen that takes no orders.
  for (const [text, none] of [['ice cream', 'No restaurant in Chennai has ice cream.'], ['something sweet', 'No restaurant in Chennai has anything sweet.'], ['north indian food', 'No open kitchen in Chennai has North Indian food right now.'], ['naan', 'No restaurant in Chennai has naan.']]) {
    const { says, table } = await ask(text!);
    assert.equal(says, `${none} Shall I show you the best rated dishes?`);
    assert.equal(table!.why!.instead, null);
  }
});
