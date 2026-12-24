import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requests } from '../scripts/requests.ts';
import { planOf } from '../src/genie/plan.ts';
import { askEveryone } from './request-helpers.ts';

test('there are three requests for each box, and every one of them can be written as a plan', () => {
  assert.ok(requests.length >= 300, String(requests.length));
  assert.equal(new Set(requests.map(r => r.say)).size, requests.length, 'no request is there twice');
  for (const { id, plan } of requests) assert.doesNotThrow(() => planOf(structuredClone(plan) as { name: string; args: object }), id);
});

askEveryone(0);
