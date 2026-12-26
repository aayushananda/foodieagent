// Takes the pictures of the README from the live site, as a made-up person in Chrome. It asks the real Genie, so each run costs
// a few requests to the model. An order is on its way after three quarters of its time, so the last picture can take half an hour.
//   node qa/pictures.mjs                all of them
//   node qa/pictures.mjs hero gif       only some groups: hero, gif, phone, laptop, order
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, statSync } from 'node:fs';
import { setTimeout as rest } from 'node:timers/promises';
import { chromium } from 'playwright-core';

const site = process.env.QA_SITE ?? 'https://twiggy-tn1p.onrender.com';
const raw = '.local/pictures';
const out = 'docs/images';
for (const folder of [raw, out]) mkdirSync(folder, { recursive: true });
const laptop = { viewport: { width: 1280, height: 680 }, deviceScaleFactor: 2 };
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true };
const words = 'Something spicy under ₹300';

/** Signs up a new made-up person through the public route, and gives back their cookie. */
async function meera() {
  const res = await fetch(site + '/api/auth/signup', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Twiggy-Web': '1', Origin: site },
    body: JSON.stringify({ email: `meera.${randomBytes(6).toString('hex')}@example.com`, password: randomBytes(18).toString('base64url'),
      address: '14 Lotus Lane', city: 'Bengaluru', diet: 'veg', allergens: ['peanut'], budget: 21_474_836.47 }),
  });
  if (res.status !== 201) throw new Error('Sign-up failed with ' + res.status);
  const [name, value] = res.headers.get('set-cookie').split(';')[0].split('=');
  const { hostname, protocol } = new URL(site);
  return { name, value, domain: hostname, path: '/api', httpOnly: true, secure: protocol === 'https:', sameSite: 'Strict' };
}

const browser = await chromium.launch({ channel: 'chrome', headless: true });
/** Opens the page. Without a person it is a first visit. */
async function visit(options, who) {
  const context = await browser.newContext({ ...options, locale: 'en-IN', timezoneId: 'Asia/Kolkata' });
  if (who) await context.addCookies([who]);
  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  const opened = Date.now();
  await page.goto(site);
  await page.waitForLoadState('networkidle');
  const button = name => page.getByRole('button', { name, exact: typeof name === 'string' });
  /** Everything that was moving has come to rest, and every picture is there. */
  const still = async () => {
    await rest(400);
    await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
    await page.waitForFunction(() => [...document.images].every(i => i.complete));
    await page.evaluate(() => document.fonts.ready);
    await rest(300);
  };
  const shot = async (name, width) => {
    await still();
    await page.screenshot({ path: `${raw}/${name}.png` });
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', `${raw}/${name}.png`, '-vf', `scale=${width}:-2:flags=lanczos`, '-q:v', '3', `${out}/${name}.jpg`]);
    console.log(`${name}.jpg, ${Math.round(statSync(`${out}/${name}.jpg`).size / 1024)} KB`);
  };
  const six = () => page.waitForFunction(() => document.querySelectorAll('.tw-nm:not(.off)').length === 6);
  const ask = async (text, field = '#tw-q1') => { await page.locator(field).fill(text); await page.keyboard.press('Enter'); };
  const dishes = page.locator('.tw-objs button[tabindex="0"]');
  return { context, page, opened, button, still, shot, six, ask, dishes };
}

/** Opens the first dish and asks on the slip whether it has nuts. */
async function askAboutTheFirst({ page, button, still, dishes }, onDish) {
  await dishes.first().click();
  await still();
  await onDish?.();
  await button('Ask Genie about it').click();
  await page.locator('#tw-q4').waitFor();
  await still();
  await button('Any nuts in it?').click();
  await page.locator('[data-panel="genie"] .tw-ans .new').waitFor();
}

const groups = {
  async hero() {
    const { context, shot } = await visit(laptop);
    // On a first visit the page types two examples by itself. The picture is taken when they are over and nothing changes any more.
    await rest(18_000);
    await shot('hero', 1600);
    await context.close();
  },
  async gif() {
    const { context, page, opened, still, six } = await visit({ viewport: laptop.viewport, recordVideo: { dir: raw, size: laptop.viewport } }, await meera());
    await rest(1500);
    await page.locator('#tw-q1').click();
    await still();
    const from = Date.now();
    const at = {};
    const mark = name => { at[name] = ((Date.now() - from) / 1000).toFixed(1); };
    await page.keyboard.type(words, { delay: 15 });
    mark('typed');
    await rest(150);
    await page.keyboard.press('Enter');
    await six();
    mark('answered');
    await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
    mark('open');
    await rest(600);
    const seconds = (Date.now() - from) / 1000;
    const video = await page.video();
    await context.close();
    await video.saveAs(`${raw}/whole.webm`);
    console.log(`The recording is ${seconds.toFixed(1)} seconds long: ${JSON.stringify(at)}.`);
    if (seconds > 6) throw new Error('Longer than six seconds. Take it again, and never cut the wait.');
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', String((from - opened) / 1000), '-i', `${raw}/whole.webm`, '-t', String(seconds), '-c:v', 'libvpx', '-b:v', '12M', `${raw}/ask.webm`]);
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', `${raw}/ask.webm`, '-vf',
      'fps=15,scale=900:-2:flags=lanczos,split[a][b];[a]palettegen=max_colors=160[p];[b][p]paletteuse=dither=bayer:bayer_scale=4', '-loop', '0', `${out}/ask.gif`]);
    console.log(`ask.gif, ${(statSync(`${out}/ask.gif`).size / 1024 / 1024).toFixed(1)} MB`);
  },
  async phone() {
    const see = await visit(phone, await meera());
    await see.ask(words);
    await see.six();
    await see.shot('phone-1', 780);
    await askAboutTheFirst(see);
    await see.shot('phone-2', 780);
    await see.context.close();
  },
  async laptop() {
    const see = await visit(laptop, await meera());
    const { still, shot } = see;
    await see.ask(words);
    await see.six();
    await still();
    await askAboutTheFirst(see, () => shot('dish', 1600));
    await shot('ask-genie', 1600);
    await see.context.close();
  },
  /** A bill with three dishes on a laptop and on a phone, and then the order on its way. */
  async order() {
    const who = await meera();
    const see = await visit(laptop, who);
    const { page, button, still, shot } = see;
    // A price in the words would count for the whole order, so there is none.
    await see.ask('Kadai paneer');
    await see.six();
    await still();
    await see.dishes.first().click();
    await still();
    await button(/^Add ₹/).click();
    const order = page.locator('.tw-bx .tw-go', { hasText: /^Place order/ });
    await order.waitFor();
    for (const lines of [2, 3]) {
      await still();
      await page.locator('.tw-plus').first().click();
      await page.waitForFunction(n => document.querySelectorAll('[aria-label^="One more "]').length === n, lines);
      await order.waitFor();
    }
    await shot('bill', 1600);
    // The same person on a phone sees the same bill.
    const small = await visit(phone, who);
    await small.button(/^See your order/).click();
    await small.page.locator('.tw-bx .tw-go', { hasText: /^Place order/ }).waitFor();
    await small.shot('phone-3', 780);
    await small.context.close();

    await order.click();
    await page.getByRole('heading', { name: 'Order placed', exact: true }).waitFor();
    console.log('The order is placed. Waiting until it is on its way.');
    await page.getByRole('heading', { name: 'On the way', exact: true }).waitFor({ timeout: 60 * 60_000 });
    await shot('tracking', 1600);
    await see.context.close();
  },
};
const wanted = process.argv.slice(2);
try {
  for (const name of wanted.length ? wanted : Object.keys(groups)) await groups[name]();
} finally {
  await browser.close();
}
