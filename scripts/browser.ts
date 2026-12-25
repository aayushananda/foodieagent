/**
 * One customer's evening in Chrome: with buttons, with words, and with an order that needs a second yes, all the way to the
 * door. It runs with a stand-in for Genie's model and without any model, on a laptop and on a phone, all four at the same time.
 * GENIE_MODE=model or GENIE_MODE=rules runs only that one. Run `npm run build` first. Each of the four gets its own local server
 * and a clock that can jump ahead. The pictures go to .local/browser.
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { pictureFor } from '../web/src/table/data/pictures.ts';
import { fillAccount, offline, rest, sizes, start, type Mode, type Size } from './chrome.ts';

const captures = '.local/browser';
type Change = { from: string; to: string };

/** What the page itself has noticed. `shut` is the most lids that were on at the same time. */
type Seen = { changes: Change[]; shut: number };

/** Runs in the page. On every frame it checks whether food on the table changed while its lid was off, and counts the lids. */
function watch() {
  const seen: Seen = { changes: [], shut: 0 };
  Object.assign(window, { seen });
  let before = new Map<Element, { src: string; seen: boolean; shut: boolean }>();
  const look = () => {
    const now: typeof before = new Map();
    for (const dabba of document.querySelectorAll('.tw-d')) {
      const food = dabba.querySelector('.tw-food')!;
      const [a, b] = [food.getBoundingClientRect(), dabba.querySelector('.tw-lid')!.getBoundingClientRect()];
      now.set(dabba, {
        src: food.querySelector('img')?.getAttribute('src') ?? '',
        seen: a.right > 0 && a.bottom > 0 && a.left < innerWidth && a.top < innerHeight,
        shut: Math.hypot(a.x - b.x + (a.width - b.width) / 2, a.y - b.y + (a.height - b.height) / 2) < a.width * 0.14,
      });
    }
    for (const [dabba, was] of before) {
      const is = now.get(dabba);
      if (is && was.src && was.src !== is.src && was.seen && is.seen && !(was.shut && is.shut)) seen.changes.push({ from: was.src, to: is.src });
    }
    before = now;
    seen.shut = Math.max(seen.shut, document.querySelectorAll('.tw-objs li:not([inert]) .tw-lid.on').length);
    requestAnimationFrame(look);
  };
  addEventListener('DOMContentLoaded', look);
}

/** Runs in the page. Names every button that lies under something else, so that a press on it would reach the wrong thing. A note may lie over the header, because it goes away by itself. */
function covered() {
  const name = (e: Element) => e.getAttribute('aria-label') ?? (e.textContent || e.className);
  return [...document.querySelectorAll<HTMLElement>('.tw-nav button, .tw-sheet.now button, .tw-objs button[tabindex="0"]')].flatMap(e => {
    const r = e.getBoundingClientRect();
    const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
    const top = x > 0 && y > 0 && x < innerWidth && y < innerHeight && r.width > 0 && !e.closest('[inert]') && getComputedStyle(e).visibility === 'visible' ? document.elementFromPoint(x, y) : null;
    return top && !e.contains(top) && !top.closest('.tw-note') ? [`${name(e)} lies under ${name(top.closest('button, a, input') ?? top)}`] : [];
  });
}

async function evening(mode: Mode, size: Size) {
  const { browser, url, skip, close } = await start(mode);
  const context = await browser.newContext({ viewport: sizes[size], isMobile: size === 'phone', hasTouch: size === 'phone' });
  const page = await context.newPage();
  try {
    page.setDefaultTimeout(9000);
    await page.addInitScript(watch);
    const trouble: string[] = [];
    page.on('console', m => void (['error', 'warning'].includes(m.type()) && trouble.push(m.text())));
    page.on('pageerror', e => trouble.push(e.message));
    page.on('requestfailed', r => void (r.failure()?.errorText !== 'net::ERR_ABORTED' && trouble.push('failed: ' + r.url())));
    let asked = 0;
    page.on('request', r => void (r.url().endsWith('/api/table/ask') && asked++));

    const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
    const dishes = page.locator('.tw-objs button[tabindex="0"]');
    const main = page.locator('.tw-bx .tw-go');
    const says = (what: RegExp) => page.locator('.tw-bx .tw-go', { hasText: what }).waitFor();
    const heading = (what: string) => page.getByRole('heading', { name: what, exact: true }).waitFor();
    /** Everything that was moving has come to rest. */
    const still = async () => {
      await rest(150);
      await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
    };
    const results = async () => {
      await page.waitForFunction(() => document.querySelectorAll('.tw-nm:not(.off)').length === 6);
      await still();
    };
    const names = () => page.locator('.tw-nm:not(.off) b').allInnerTexts();
    /** Every link can be pressed, and every dish has its own picture. */
    const sound = async (where: string) => {
      assert.deepEqual(await page.evaluate(covered), [], where);
      const shown = await page.evaluate(() => [...document.querySelectorAll('.tw-objs li:not([inert])')].map(li => ({ name: li.querySelector('.tw-nm b')?.textContent ?? '', src: li.querySelector('.tw-food img')?.getAttribute('src') ?? '' })));
      for (const { name, src } of shown) if (name) assert.equal(src.match(/([\w-]+)-[sl]\.webp/)?.[1], pictureFor(name.replace(/ \([^)]*\)$/, ''), ''), `${where}: ${name}`);
    };
    const seen = () => page.evaluate(() => (window as unknown as { seen: Seen }).seen);
    const type = async (field: string, words: string) => {
      await page.locator(field).fill(words);
      await page.keyboard.press('Enter');
    };
    const shot = async (name: string) => {
      await page.evaluate(() => document.fonts.ready);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name + ' is wider than the screen');
      await page.screenshot({ path: `${captures}/${mode}-${size}-${name}.png` });
    };
    const limits = async (change: () => Promise<void>) => {
      await button('My limits').click();
      await change();
      await button('Save my limits').click();
      await still();
    };

    await page.goto(url);
    await page.waitForLoadState('networkidle');
    await still();
    await shot('1-opening');
    // Looking around asks them to sign in, and goes on by itself afterwards.
    await button('Show everything').click();
    await button("I'm new here").click();
    const who = await fillAccount(page);
    await button('Open my account').click();
    await results();
    await button('Your details').click();
    await button('Sign out').click();
    await button('Sign in').first().click();
    await page.getByLabel('Email').fill(who.email);
    await page.getByLabel('Password').fill(who.password);
    await page.keyboard.press('Enter');
    await button('Your details').waitFor();
    await still();

    // The first order, made with buttons.
    await page.getByLabel('What do you want to eat?').fill('find something spicy with paneer');
    await button('Ask Genie').click();
    await results();
    await limits(async () => {
      await page.locator('#tw-cap').fill('500');
      await page.getByText('Peanut', { exact: true }).click();
    });
    await results();
    await shot('2-results');
    await sound('results');
    // Back closes the card that lies on the table, and the table stays. The next one leads to the opening.
    const before = await names();
    await button('My limits').click();
    await button('Save my limits').waitFor();
    await still();
    await page.goBack();
    await button('Save my limits').waitFor({ state: 'hidden' });
    await still();
    assert.deepEqual([await names(), await page.locator('#tw-q2').isVisible()], [before, true], 'Back took the table away');
    await type('#tw-q2', 'sushi');
    await page.locator('.tw-sayp', { hasText: /sushi/ }).waitFor();
    await still();
    await sound('nobody has sushi');
    await type('#tw-q2', 'find something spicy with paneer');
    await results();
    await dishes.first().click();
    await still();
    await shot('3-dish');
    await sound('dish');
    await button(/^Add ₹/).click();
    await says(/^Place order/);
    const once = await main.innerText();
    // Two of them are over the cap, so it can't be ordered until they take one off again.
    await button(/^One more ./).click();
    await says(/^Raise my cap/);
    await button(/^One less ./).click();
    await says(/^Place order/);
    assert.equal(await main.innerText(), once);
    await still();
    await shot('4-bill');

    await main.click();
    await heading('Order placed');
    await page.reload();
    await button(/Placed|on the way|In the kitchen/i).first().click();
    await heading('Order placed');
    skip(16);
    await heading('Accepted');
    await still();
    await shot('5-tracking');
    await button('Cancel order').click();
    await button('Yes, cancel it').click();
    await page.getByText(/ is cancelled\. Nothing was charged\.$/).waitFor();

    // The second order, made with words alone. Genie thinks about a question with the lids open, and the food stays.
    await button('Twiggy, start again').click();
    await still();
    await type('#tw-q1', 'find something spicy with paneer');
    await results();
    const six = await names();
    await page.evaluate(() => { (window as unknown as { seen: Seen }).seen.shut = 0; });
    await type('#tw-q2', 'does the third one contain dairy?');
    await page.locator('.tw-sayp', { hasText: /dairy/ }).waitFor();
    assert.deepEqual([await names(), (await seen()).shut], [six, 0], 'a question moved the food');
    await shot('6-question');
    await sound('question');
    await type('#tw-q2', 'add the third one');
    await says(/^Place order/);
    // Now they say that they never eat dairy. That dish has to go before anything can be ordered.
    await limits(() => page.getByText('Dairy', { exact: true }).click());
    await says(/^Take it off$/);
    await page.locator('#tw-why', { hasText: / has dairy on its label\.$/ }).waitFor();
    assert.equal(await button(/^Place order/).count(), 0);
    await shot('7-take-it-off');
    await main.click();
    await page.locator('#tw-q2').waitFor();
    await limits(() => button('Clear all').click());
    await results();
    await type('#tw-q2', 'add the first one');
    await says(/^Place order/);
    await button(size === 'phone' ? 'Genie' : 'Ask Genie').click();
    await type('#tw-q3', 'yes');
    await heading('Order placed');

    // The third one is above ₹2,000, so it needs a second yes.
    await button('Twiggy, start again').click();
    await button('Show everything').click();
    await results();
    await dishes.first().click();
    await still();
    for (let i = 1; i < 20; i++) await button('One more').click();
    await button(/^Add 20, ₹/).click();
    await says(/^Place order/);
    await main.click();
    await says(/^Yes, place/);
    const twice = await main.innerText();
    assert.equal(await page.getByRole('heading', { name: 'Order placed', exact: true }).count(), 0);
    await main.click();
    await heading('Order placed');
    for (const [seconds, news] of [[20, 'Accepted'], [60, 'Cooking'], [7200, 'Delivered']] as const) {
      skip(seconds);
      await heading(news);
    }
    await still();
    await shot('8-delivered');

    assert.equal(asked, 8, 'a button sent a chat message');
    assert.deepEqual(trouble, []);
    assert.deepEqual((await seen()).changes, [], 'food changed in plain sight');
    console.log(`${mode}, ${size}: “${once}” survived a reload and was cancelled. Words alone placed the next one. “${twice}” needed a second yes and arrived.`);
  } catch (error) {
    await page.screenshot({ path: `${captures}/${mode}-${size}-failed.png` });
    throw error;
  } finally {
    await close();
  }
}

await mkdir(captures, { recursive: true });
const modes = (Object.keys(offline) as Mode[]).filter(mode => mode === (process.env.GENIE_MODE ?? mode));
// The four servers share one process, which checks at most three passwords at the same time. So the second pair starts a little later.
await Promise.all(modes.flatMap((mode, i) => (Object.keys(sizes) as Size[]).map(size => rest(i * 700).then(() => evening(mode, size)))));
