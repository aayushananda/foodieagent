import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { stayAwake } from '../src/awake.ts';

const site = 'https://twiggy.example.test';
const minutes = (n: number) => n * 60_000;
/** India is five and a half hours ahead of UTC. */
const inIndia = (time: string) => new Date(`2026-12-26T${time}:00+05:30`);

test('during the day the server opens its own address every ten minutes, and at night it doesn\'t', t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const opened: string[] = [];
  let clock = inIndia('08:00');
  const stop = stayAwake({ site, testing: false, now: () => clock, open: async url => { opened.push(url); } });
  t.mock.timers.tick(minutes(9));
  assert.deepEqual(opened, []);
  t.mock.timers.tick(minutes(1));
  assert.deepEqual(opened, [site + '/healthz']);
  t.mock.timers.tick(minutes(30));
  assert.equal(opened.length, 4);
  for (const [time, awake] of [['23:59', true], ['00:00', false], ['03:30', false], ['07:59', false], ['08:00', true], ['13:15', true]] as const) {
    clock = inIndia(time);
    const before: number = opened.length;
    t.mock.timers.tick(minutes(10));
    assert.equal(opened.length - before, awake ? 1 : 0, time);
  }
  stop();
  const before: number = opened.length;
  t.mock.timers.tick(minutes(60));
  assert.equal(opened.length, before, 'nothing goes on after the server has stopped');
});

test('a visit that fails stops nothing, and the next one follows', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let visits = 0;
  const stop = stayAwake({ site, testing: false, now: () => inIndia('12:00'), open: async () => { visits++; throw new Error('no network'); } });
  t.after(stop);
  t.mock.timers.tick(minutes(10));
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(minutes(10));
  assert.equal(visits, 2);
});

test('without a public address, and in tests, nothing is opened', t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const open = async () => assert.fail('nobody may open anything');
  const now = () => inIndia('12:00');
  const before = process.env.RENDER_EXTERNAL_URL;
  t.after(() => { if (before === undefined) delete process.env.RENDER_EXTERNAL_URL; else process.env.RENDER_EXTERNAL_URL = before; });
  delete process.env.RENDER_EXTERNAL_URL;
  stayAwake({ testing: false, now, open });
  stayAwake({ site: '', testing: false, now, open });
  // This is a test, so the address alone changes nothing.
  process.env.RENDER_EXTERNAL_URL = site;
  stayAwake({ now, open });
  t.mock.timers.tick(minutes(60));
});

test('GitHub wakes the site at 7:45, 8:00 and 8:15 in India, and tries for up to three minutes', async () => {
  const job = await readFile(new URL('../.github/workflows/wake.yml', import.meta.url), 'utf8');
  const [, minute, hour] = /cron: '([\d,]+) (\d+) \* \* \*'/.exec(job)!;
  const times = minute!.split(',').map(at => new Date(Date.UTC(2026, 11, 26, Number(hour), Number(at))).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }));
  assert.deepEqual(times, ['07:45', '08:00', '08:15']);
  assert.match(job, /SECONDS \+ 180/);
  assert.match(job, /https:\/\/twiggy-tn1p\.onrender\.com\/healthz/);
});
