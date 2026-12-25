import { test } from 'node:test';
import assert from 'node:assert/strict';
import { audit } from '../scripts/audit-answers.ts';

// A few questions of part A of the audit, in all cities and at all times of day. `node scripts/audit-answers.ts` asks all of them.
test('every dish, lid, sentence and button of 240 mixed questions is right by the menu', async () => {
  const { compared, faults } = await audit({ every: false, mixes: 240 });
  assert.deepEqual(faults, {});
  assert.ok(compared > 240);
});
