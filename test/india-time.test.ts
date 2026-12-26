import { test } from 'node:test';
import assert from 'node:assert/strict';

// Every kitchen is in India. Somebody who looks at them from Los Angeles, or with a wrong time zone on their computer, sees the same hours.
process.env.TZ = 'America/Los_Angeles';
const { billDate, clockTime } = await import('../web/src/table/lib/words.ts');

test('a time on the page is the time in India, whatever time zone the browser has', () => {
  assert.equal(new Date('2026-12-26T04:30:00Z').getHours(), 20, 'the clock of this computer is somewhere else');
  assert.equal(clockTime(new Date('2026-12-26T04:30:00Z')), '10:00 am');
  assert.equal(clockTime(Date.parse('2026-12-26T18:30:00Z')), '12:00 am');
  assert.equal(clockTime(Date.parse('2026-07-01T07:45:00Z')), '1:15 pm');
});

test('the date on the bill is the day in India', () => {
  assert.deepEqual(billDate(new Date('2026-12-31T20:00:00Z')), { day: '1 Jan', year: '27' });
  assert.deepEqual(billDate(new Date('2026-12-31T18:29:59Z')), { day: '31 Dec', year: '26' });
  assert.deepEqual(billDate(new Date('2026-06-30T18:30:00Z')), { day: '1 July', year: '26' });
});
