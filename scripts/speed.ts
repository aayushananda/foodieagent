/**
 * Measures the production build on a slow phone: Chrome at 390 by 735, with the processor slowed four times, 9 Mbit/s and a
 * delay of 170 ms. Run `npm run build` first. It ends with an error when a number is over its limit.
 */
import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { Locator } from 'playwright-core';
import { fillAccount, rest, sizes, start } from './chrome.ts';

const LOADS = 5;
const STEPS = 60;
const middle = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]!;
type Press = { name: string; ms: number };
/** What the page writes down about itself while it runs. */
type Notes = { food: number; shifts: { at: number; by: number }[]; presses: number[] };

/** Runs in the page before anything else does. */
function watch() {
  const notes: Notes = { food: 0, shifts: [], presses: [] };
  Object.assign(window, { notes });
  new PerformanceObserver(list => {
    for (const e of list.getEntries() as (PerformanceEntry & { value: number; hadRecentInput: boolean })[])
      if (!e.hadRecentInput) notes.shifts.push({ at: e.startTime, by: e.value });
  }).observe({ type: 'layout-shift', buffered: true });
  new PerformanceObserver(list => {
    for (const e of list.getEntries() as PerformanceEventTiming[]) if (e.interactionId) notes.presses.push(e.duration);
  }).observe({ type: 'event', durationThreshold: 16 } as PerformanceObserverInit);
  // The main dish slides in with its lid on. It can be seen once its large picture is there and the lid is beside it.
  const look = () => {
    const food = document.querySelector<HTMLImageElement>('.tw-food img:nth-child(2)');
    const lid = food?.closest('.tw-d')?.querySelector('.tw-lid img');
    if (food?.complete && lid) {
      const [a, b] = [food.getBoundingClientRect(), lid.getBoundingClientRect()];
      if (Math.hypot(a.x - b.x + (a.width - b.width) / 2, a.y - b.y + (a.height - b.height) / 2) > a.width * 0.75) {
        notes.food = performance.now();
        return;
      }
    }
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
}
const notes = () => (window as unknown as { notes: Notes }).notes;

const { browser, url, close } = await start();
async function slowPhone() {
  const context = await browser.newContext({ viewport: sizes.phone, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const chrome = await context.newCDPSession(page);
  await chrome.send('Network.enable');
  const throughput = 9e6 / 8;
  await chrome.send('Network.emulateNetworkConditions', { offline: false, latency: 170, downloadThroughput: throughput, uploadThroughput: throughput });
  await chrome.send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await chrome.send('Performance.enable');
  await page.addInitScript(watch);
  const spent = async (name: string) => (await chrome.send('Performance.getMetrics')).metrics.find(m => m.name === name)!.value * 1000;
  return { context, page, chrome, spent };
}
/** The worst moment of a visit: everything that moved within five seconds, without a quiet second in between. */
function worst(shifts: Notes['shifts']) {
  let most = 0, sum = 0, from = -Infinity, last = -Infinity;
  for (const { at, by } of shifts) {
    if (at - last > 1000 || at - from > 5000) [sum, from] = [0, at];
    last = at;
    most = Math.max(most, (sum += by));
  }
  return most;
}

const paint: number[] = [], food: number[] = [];
let script = 0;
for (let i = 0; i < LOADS; i++) {
  const { context, page } = await slowPhone();
  const files: Promise<number>[] = [];
  page.on('requestfinished', r => void (r.resourceType() === 'script' && files.push(r.sizes().then(s => s.responseBodySize))));
  await page.goto(url);
  await page.waitForFunction(() => (window as unknown as { notes: Notes }).notes.food > 0);
  paint.push(await page.evaluate(() => performance.getEntriesByName('first-contentful-paint')[0]!.startTime));
  food.push((await page.evaluate(notes)).food);
  script = (await Promise.all(files)).reduce((sum, size) => sum + size, 0);
  await context.close();
}

// ---- one whole order, press by press
const { page, chrome, spent } = await slowPhone();
await page.goto(url);
await rest(2500);
const presses: Press[] = [];
async function press(name: string, what: Locator, wait = 1300) {
  await page.evaluate(() => void ((window as unknown as { notes: Notes }).notes.presses.length = 0));
  await what.tap();
  await rest(wait);
  presses.push({ name, ms: Math.max(0, ...(await page.evaluate(notes)).presses) });
}
const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
const dishes = page.locator('.tw-objs button:visible');
await press('Show everything', button('Show everything'));
await press("I'm new here", button("I'm new here"), 500);
await fillAccount(page);
await press('Open my account', button('Open my account'), 500);
await dishes.first().waitFor();
await rest(2500);

const box = (await page.locator('#tw-rng').boundingBox())!;
const at = (part: number) => [{ x: box.x + box.width - 8 - part * (box.width - 40) * 0.6, y: box.y + box.height / 2 }];
await chrome.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
await rest(200);
const before = await spent('ScriptDuration');
for (let i = 1; i <= STEPS; i++) {
  await chrome.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i / STEPS) });
  await rest(16);
}
const step = ((await spent('ScriptDuration')) - before) / STEPS;
await chrome.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await rest(2000);

await press('A word to change', button(/^of any taste$/), 600);
await press('Another taste', button('Spicy'), 2200);
await press('My limits', button('My limits'));
await press('Not now', button('Not now'));
await page.getByPlaceholder('Change anything', { exact: true }).fill('something spicy');
await press('Ask', button('Ask'), 3000);
await press('A dish', dishes.first(), 1600);
await press('Add', button(/^Add ₹/), 2500);
await press('One more', button(/^One more .+/), 2500);
if (await button(/^Raise/).count()) await press('Raise my budget', button(/^Raise/), 2000);
await press('Place order', button(/^Place order/), 3500);
await press('Cancel', button(/^Cancel/).first(), 1500);
const shift = worst((await page.evaluate(notes)).shifts);
await close();

const assets = new URL('../dist/assets/', import.meta.url).pathname;
const gzip = readdirSync(assets).filter(f => f.endsWith('.js.gz')).reduce((sum, f) => sum + statSync(join(assets, f)).size, 0);
const slowest = presses.reduce((a, b) => (b.ms > a.ms ? b : a));
const rows: [string, number, number, (n: number) => string, string?][] = [
  ['First paint', 1800, middle(paint), n => `${(n / 1000).toFixed(2)} s`],
  ['Main dish visible', 2500, middle(food), n => `${(n / 1000).toFixed(2)} s`],
  ['A press shows something', 200, slowest.ms, n => `${n.toFixed(0)} ms`, `the slowest is “${slowest.name}”`],
  ['Script for one step of a drag', 10, step, n => `${n.toFixed(1)} ms`],
  ['Layout shift', 0.02, shift, n => n.toFixed(3), 'the worst moment of a whole order'],
  ['Script, compressed', 105_000, script, n => `${(n / 1000).toFixed(1)} kB`, `${(gzip / 1000).toFixed(1)} kB for a browser that only knows gzip`],
];
for (const [name, limit, value, say, more] of rows)
  console.log(value > limit ? 'OVER' : 'ok  ', name.padEnd(30), say(value).padStart(9), ` limit ${say(limit)}`.padEnd(18), more ?? '');
console.log(presses.map(({ name, ms }) => `${name} ${ms}`).join(', '));
if (rows.some(([, limit, value]) => value > limit)) process.exitCode = 1;
