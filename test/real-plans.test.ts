import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { others, requests, type Plan } from '../scripts/requests.ts';
import { replayed } from './request-helpers.ts';

// What the real model has really sent, kept from the runs since 25 December 2026. Here are the calls that weren't quite the right
// ones: a new search for "which of these", the rating of a dish for the best kitchen, less for more. The answer has to be right all
// the same, because their own words leave no doubt.

const kept = JSON.parse(readFileSync(new URL('./real-plans.json', import.meta.url), 'utf8')) as Record<string, [string, object][][]>;
const all = new Map([...requests, ...others].map(request => [request.id, request]));

test('what the real model has sent leads to the right answer, also where it was a little wrong', async () => {
  assert.deepEqual(Object.keys(kept).filter(id => !all.has(id)), []);
  // A request that went differently in two runs is asked twice.
  const { wrong } = await replayed(Object.entries(kept).flatMap(([id, runs]) => runs.map(calls => ({ request: all.get(id)!, calls: calls.map(([name, args]) => ({ name, args }) as Plan) }))));
  assert.equal(wrong, '');
});
