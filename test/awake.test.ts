import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { awake, stayAwake } from '../src/awake.ts';

const site = 'https://twiggy.example.test';
const minutes = (n: number) => n * 60_000;
/** India is five and a half hours ahead of UTC. */
const inIndia = (time: string) => new Date(`${time}:00+05:30`);

test('until the end of December the server never sleeps, in January only from 3 to 6, and after that at night', () => {
  for (const [time, isAwake] of [
    ['2026-12-27T00:00', true], ['2026-12-27T03:30', true], ['2026-12-27T07:59', true], ['2026-12-31T04:00', true], ['2026-12-31T23:59', true],
    ['2027-01-01T00:00', true], ['2027-01-01T02:59', true], ['2027-01-01T03:00', false], ['2027-01-15T05:59', false], ['2027-01-15T06:00', true], ['2027-01-31T04:30', false], ['2027-01-31T23:59', true],
    ['2027-02-01T00:00', false], ['2027-02-01T07:59', false], ['2027-02-01T08:00', true], ['2027-02-01T23:59', true],
  ] as const) assert.equal(awake(inIndia(time)), isAwake, time);
});

test('while it should be awake the server opens its own address every ten minutes, and else it doesn\'t', t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const opened: string[] = [];
  let clock = inIndia('2026-12-28T04:00');
  const stop = stayAwake({ site, testing: false, now: () => clock, open: async url => { opened.push(url); } });
  t.mock.timers.tick(minutes(9));
  assert.deepEqual(opened, []);
  t.mock.timers.tick(minutes(1));
  assert.deepEqual(opened, [site + '/healthz']);
  t.mock.timers.tick(minutes(30));
  assert.equal(opened.length, 4);
  for (const time of ['2026-12-31T03:10', '2027-01-04T02:50', '2027-01-04T03:00', '2027-01-04T05:50', '2027-01-04T06:00', '2027-01-04T13:15']) {
    clock = inIndia(time);
    const before: number = opened.length;
    t.mock.timers.tick(minutes(10));
    assert.equal(opened.length - before, awake(clock) ? 1 : 0, time);
  }
  stop();
  const before: number = opened.length;
  t.mock.timers.tick(minutes(60));
  assert.equal(opened.length, before, 'nothing goes on after the server has stopped');
});

test('a visit that fails stops nothing, and the next one follows', async t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let visits = 0;
  const stop = stayAwake({ site, testing: false, now: () => inIndia('2026-12-28T12:00'), open: async () => { visits++; throw new Error('no network'); } });
  t.after(stop);
  t.mock.timers.tick(minutes(10));
  await new Promise(resolve => setImmediate(resolve));
  t.mock.timers.tick(minutes(10));
  assert.equal(visits, 2);
});

test('without a public address, and in tests, nothing is opened', t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const open = async () => assert.fail('nobody may open anything');
  const now = () => inIndia('2026-12-28T12:00');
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

test('GitHub looks at every full hour in India, opens the site in the same hours as the server, and tries for up to three minutes', async t => {
  const job = await readFile(new URL('../.github/workflows/wake.yml', import.meta.url), 'utf8');
  const [, minute] = /cron: '(\d+) \* \* \* \*'/.exec(job)!;
  assert.equal((Number(minute) + 30) % 60, 0, 'a full hour, five and a half hours ahead of UTC');
  assert.match(job, /SECONDS \+ 180/);
  assert.match(job, /https:\/\/twiggy-tn1p\.onrender\.com\/healthz/);
  // The script itself, the way GitHub runs it. Nothing is opened from here: another curl only says what it was asked for.
  const script = /run: \|\n([\s\S]+)$/.exec(job)![1]!.replace(/^ {10}/gm, '');
  const folder = await mkdtemp(join(tmpdir(), 'twiggy-wake-'));
  t.after(() => rm(folder, { recursive: true }));
  await writeFile(join(folder, 'curl'), '#!/bin/sh\necho "opened $*"\n', { mode: 0o755 });
  const run = async (at: Date, byHand = false) => (await promisify(execFile)('bash', ['-e', '-c', script],
    { env: { ...process.env, PATH: `${folder}:${process.env.PATH}`, NOW: String(at.getTime() / 1000), BY_HAND: String(byHand) } })).stdout;
  const hours = ['2026-12-27', '2026-12-31', '2027-01-01', '2027-01-31', '2027-02-01'].flatMap(day => Array.from({ length: 24 }, (_, h) => inIndia(`${day}T${String(h).padStart(2, '0')}:00`)));
  for (let i = 0; i < hours.length; i += 12) await Promise.all(hours.slice(i, i + 12).map(async at => {
    const says = await run(at);
    assert.equal(/opened .*\/healthz/.test(says), awake(at), `${at.toISOString()}: ${says}`);
    if (!awake(at)) assert.match(says, /the site may sleep/);
  }));
  // Somebody who starts it by hand wants the site now.
  assert.match(await run(inIndia('2027-01-10T04:00'), true), /opened/);
});
