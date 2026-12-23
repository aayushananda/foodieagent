/**
 * One customer's evening in Chrome, on a laptop and on a phone at the same time: sign up, ask, add, order, reload, cancel, and
 * an order that needs a second yes, all the way to the door. Run `npm run build` first. Each size gets its own local server
 * with the offline test provider and a clock that can jump ahead. The pictures go to .local/browser.
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fillAccount, rest, sizes, start, type Size } from './chrome.ts';

const captures = '.local/browser';
type Change = { from: string; to: string };

/** Runs in the page. On every frame it checks whether food on the table changed while its lid was off. */
function watch() {
  const changes: Change[] = [];
  Object.assign(window, { changes });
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
      if (is && was.src && was.src !== is.src && was.seen && is.seen && !(was.shut && is.shut)) changes.push({ from: was.src, to: is.src });
    }
    before = now;
    requestAnimationFrame(look);
  };
  addEventListener('DOMContentLoaded', look);
}

async function evening(size: Size) {
  const { browser, url, skip, close } = await start();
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
    const results = async () => {
      await page.waitForFunction(() => document.querySelectorAll('.tw-nm:not(.off)').length === 6);
      await rest(1500);
    };
    const shot = async (name: string) => {
      await page.evaluate(() => document.fonts.ready);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name + ' is wider than the screen');
      await page.screenshot({ path: `${captures}/${size}-${name}.png` });
    };
    const limits = async (change: () => Promise<void>) => {
      await button('My limits').click();
      await change();
      await button('Save my limits').click();
      await rest(900);
    };

    await page.goto(url);
    await rest(2500);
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
    await rest(900);

    await page.getByLabel('What do you want to eat?').fill('something spicy with paneer');
    await button('Ask Genie').click();
    await results();
    await limits(async () => {
      await page.locator('#tw-cap').fill('500');
      await page.getByText('Peanut', { exact: true }).click();
    });
    await results();
    await shot('2-results');
    await dishes.first().click();
    await rest(1300);
    await shot('3-dish');
    await button(/^Add ₹/).click();
    await says(/^Place order/);
    const once = await main.innerText();
    // Two of them are over the cap, so it can't be ordered until they take one off again.
    await button(/^One more ./).click();
    await says(/^Raise my cap/);
    await button(/^One less ./).click();
    await says(/^Place order/);
    assert.equal(await main.innerText(), once);
    await rest(1500);
    await shot('4-bill');

    await main.click();
    await heading('Order placed');
    await page.reload();
    await button(/Placed|on the way|In the kitchen/i).first().click();
    await heading('Order placed');
    skip(16);
    await heading('Accepted');
    await rest(900);
    await shot('5-tracking');
    await button('Cancel order').click();
    await button('Yes, cancel it').click();
    await page.getByText(/ is cancelled\. Nothing was charged\.$/).waitFor();

    // Above ₹2,000 a second yes is needed.
    await button('Twiggy, start again').click();
    await button('Show everything').click();
    await results();
    await limits(async () => button('Clear all').click());
    await results();
    await dishes.first().click();
    await rest(1000);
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
    await rest(1200);
    await shot('6-delivered');

    assert.equal(asked, 1, 'a button sent a chat message');
    assert.deepEqual(trouble, []);
    assert.deepEqual(await page.evaluate(() => (window as unknown as { changes: Change[] }).changes), [], 'food changed in plain sight');
    console.log(`${size}: “${once}” survived a reload, moved by itself and was cancelled. “${twice}” needed a second yes and arrived.`);
  } catch (error) {
    await page.screenshot({ path: `${captures}/${size}-failed.png` });
    throw error;
  } finally {
    await close();
  }
}

await mkdir(captures, { recursive: true });
await Promise.all([evening('laptop'), evening('phone')]);
