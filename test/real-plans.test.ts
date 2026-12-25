import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { others, requests, type Plan } from '../scripts/requests.ts';
import { again, everyone } from './request-helpers.ts';

// What the real model has really sent, kept from the runs since 25 December 2026. Here are the calls that weren't quite the right
// ones: a new search for "which of these", the rating of a dish for the best kitchen, less for more. The answer has to be right all
// the same, because their own words leave no doubt.

const kept = JSON.parse(readFileSync(new URL('./real-plans.json', import.meta.url), 'utf8')) as Record<string, [string, object][][]>;
const all = new Map([...requests, ...others].map(request => [request.id, request]));

test('what the real model has sent leads to the right answer, also where it was a little wrong', async () => {
  assert.deepEqual(Object.keys(kept).filter(id => !all.has(id)), []);
  const most = Math.max(...Object.values(kept).map(runs => runs.length));
  // A request that went differently in two runs is asked twice.
  const rounds = Array.from({ length: most }, (_, i) => Object.entries(kept).flatMap(([id, runs]) => (runs[i] ? [{ request: all.get(id)!, calls: runs[i] }] : [])));
  for (const round of rounds) {
    const calls = new Map(round.map(({ request, calls }) => [request.say, calls.map(([name, args]) => ({ name, args }) as Plan)]));
    const { wrong } = await everyone(again(calls), round.map(({ request }) => request));
    assert.equal(wrong, '');
  }
});
