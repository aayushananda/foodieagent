import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boxes, others, requests } from '../scripts/requests.ts';
import { planOf } from '../src/genie/plan.ts';
import { askEveryone } from './request-helpers.ts';

test('there are three requests for each box and one more, and every one of them can be written as a plan', () => {
  assert.ok(requests.length >= 300, String(requests.length));
  assert.equal(others.length, 2 * boxes.length);
  const all = [...requests, ...others];
  assert.equal(new Set(all.map(r => r.say.toLowerCase())).size, all.length, 'no request is there twice');
  for (const { id, plan } of all) assert.doesNotThrow(() => planOf(structuredClone(plan) as { name: string; args: object }), id);
});

askEveryone(0);
