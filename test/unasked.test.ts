import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asksFor } from '../src/genie/change.ts';
import { askForChanges } from './request-helpers.ts';

askForChanges('adds a dish', [{ do: 'add', dish: 'S1' }]);

test('"only the North Indian ones" picks from the table, and "add only the paneer one" adds it', () => {
  for (const say of ['only want the north indian ones from these', 'I just want the veg ones', 'give me only the spicy ones', 'bas veg wale chahiye', 'get me the cheap ones']) {
    for (const what of ['add', 'swap', 'set', 'more'] as const) assert.ok(!asksFor(say, what), `${say} (${what})`);
  }
  for (const say of ['add only the paneer one', 'bas paneer wala add karo', 'I want the second one', 'pehla wala chahiye', 'just the first one, add it']) assert.ok(asksFor(say, 'add'), say);
});

test('a question about a dish is no wish for one more of it', () => {
  for (const say of ['Which of these are paneer dishes?', 'whch of these has paneer', 'inme se paneer kaunsa hai']) for (const what of ['add', 'more'] as const) assert.ok(!asksFor(say, what), `${say} (${what})`);
  assert.ok(asksFor('one more jeera rice', 'more'));
});
