/**
 * The Ask Genie slip in Chrome, on a laptop and on a phone: on a dish, on the dishes page, on the bill and on an order. It checks
 * that an answer never stands on another dish or under another question, and that the slip makes way for food and for a changed order.
 * An order that is placed through it and cancelled again leaves nothing behind for the next bill. Vada pav and dabeli have their own pictures.
 * Run `npm run build` first. Nothing leaves this computer. The pictures go to .local/slip.
 */
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { fillAccount, rest, sizes, start, type Size } from './chrome.ts';

const captures = '.local/slip';

/** The server checks at most three passwords at once, so they sign in one after the other. */
let door: Promise<unknown> = Promise.resolve();
const inTurn = (work: () => Promise<unknown>) => (door = door.then(work));

async function visit(size: Size) {
  const { browser, url, close, skip } = await start('model');
  const page = await (await browser.newContext({ viewport: sizes[size], isMobile: size === 'phone', hasTouch: size === 'phone' })).newPage();
  try {
    page.setDefaultTimeout(9000);
    const trouble: string[] = [];
    page.on('console', m => void (['error', 'warning'].includes(m.type()) && trouble.push(m.text())));
    page.on('pageerror', e => trouble.push(e.message));
    const sent: { text: string; openDishId?: string }[] = [];
    page.on('request', r => void (r.url().endsWith('/api/table/ask') && sent.push(r.postDataJSON())));

    const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
    const dishes = page.locator('.tw-objs button[tabindex="0"]');
    const slip = page.locator('[data-panel="genie"]');
    const line = slip.locator('#tw-q4');
    const answer = slip.locator('.tw-ans');
    const still = async () => {
      await rest(200);
      await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
    };
    const shot = async (name: string) => {
      await still();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name + ' is wider than the screen');
      assert.doesNotMatch(await slip.innerText(), /\b[DR]\d{4}\b|[0-9a-f]{8}-[0-9a-f]{4}|[{}[\]]/, name + ' shows raw data');
      await page.screenshot({ path: `${captures}/${size}-${name}.png` });
    };
    const said = async () => { await slip.locator('.tw-ans .new').waitFor(); return answer.innerText(); };
    const gone = () => page.waitForFunction(() => document.querySelector('[data-panel="genie"]')?.closest('.tw-fmw')?.classList.contains('off'));
    const openSlip = async (name = 'Ask Genie') => { await button(name).click(); await line.waitFor(); await still(); };
    const ask = async (words: string) => { await line.fill(words); await page.keyboard.press('Enter'); };
    const fresh = async () => { assert.equal(await slip.locator('.tw-ans .new').count(), 0, 'an answer to something else'); };

    await page.goto(url);
    await page.waitForLoadState('networkidle');
    await page.getByLabel('What do you want to eat?').fill('paneer');
    await page.keyboard.press('Enter');
    await button("I'm new here").click();
    await fillAccount(page);
    await inTurn(async () => {
      await button('Open my account').click();
      await page.waitForFunction(() => document.querySelectorAll('.tw-nm:not(.off)').length === 6);
    });
    await still();
    // The menu on top is the same on every page, and Genie isn't in it.
    assert.equal(await page.locator('.tw-nav').getByText(/Genie/).count(), 0);

    // On a dish: tick a box.
    await dishes.first().click();
    await still();
    const first = await page.locator('.tw-sheet.now h1, .tw-sheet.now h2').first().innerText();
    await shot('0-dish-page');
    await openSlip('Ask Genie about it');
    await fresh();
    await shot('1-dish');
    const before = sent.length;
    await button('Any nuts in it?').click();
    // A second press while it's working does nothing.
    await button('Any nuts in it?').click({ force: true, timeout: 400 }).catch(() => {});
    assert.match(await said(), /label|nuts/i);
    assert.equal(sent.length, before + 1);
    assert.ok(sent.at(-1)!.openDishId);
    await shot('2-answered');
    // As soon as they write something else, the old answer is gone.
    await line.fill('Is it s');
    await fresh();
    await shot('3-writing');
    // Asking the same thing twice is asked twice, and the answer comes back.
    await ask('Any nuts in it?');
    await said();
    await ask('Any nuts in it?');
    await said();
    assert.equal(sent.length, before + 3);
    // Escape closes. The next dish knows nothing about this one, and coming back finds the answer again.
    await page.keyboard.press('Escape');
    await gone();
    const other = async (place: number) => {
      await page.goBack();
      await dishes.nth(place).waitFor();
      await still();
      await dishes.nth(place).click();
      await still();
      await openSlip('Ask Genie about it');
    };
    const away = async () => { await page.keyboard.press('Escape'); await gone(); };
    await other(1);
    await fresh();
    assert.equal(await line.inputValue(), '');
    await away();
    await other(0);
    assert.equal(await line.inputValue(), 'Any nuts in it?');
    await said();
    await away();
    await other(1);
    await button('What goes with it?').click();
    // Food opens the dishes page, and the slip slides away.
    await gone();
    await page.locator('#tw-q2').waitFor();
    await still();
    await page.screenshot({ path: `${captures}/${size}-4-goes-with.png` });

    // On the dishes page the newest answer stands there, and both answers to a question of Genie's are buttons.
    await button('How Genie checked').click();
    await line.waitFor();
    await said();
    await shot('5-dishes');
    await ask('dairy');
    await said();
    const both = slip.locator('.tw-pick button');
    assert.equal(await both.count(), 2, await slip.innerText());
    await shot('6-asks-back');
    const picked = await both.first().innerText();
    const words = sent.length;
    await both.first().click();
    await gone();
    assert.equal(sent.length, words + 1);
    assert.equal(sent.at(-1)!.text, picked);
    await still();

    // On the bill: a changed order closes the slip as well.
    await page.locator('#tw-q2').fill('paneer');
    await page.keyboard.press('Enter');
    await rest(800);
    await still();
    await dishes.nth(3).click();
    await still();
    await openSlip('Ask Genie about it');
    await fresh();
    await ask('add this one');
    await gone();
    await page.locator('.tw-bx .tw-go', { hasText: /^Place order/ }).waitFor();
    await still();
    await openSlip();
    await fresh();
    await shot('7-bill');
    await ask('how long will it take?');
    await said();
    await shot('8-bill-answered');
    await ask('make it 2');
    await gone();
    await still();
    await page.screenshot({ path: `${captures}/${size}-9-bill-changed.png` });
    await page.locator('.tw-bx .tw-go', { hasText: /^(?:Place order|Raise)/ }).click();
    await page.getByRole('heading', { name: 'Order placed', exact: true }).waitFor();
    await still();
    await openSlip();
    await fresh();
    await shot('10-tracking');
    await ask('when will it arrive?');
    await said();
    await shot('11-tracking-answered');
    // The order moves on while the slip is open, and every step adds a line by itself. Nobody asks Genie for it.
    const questions = sent.length;
    const lines = slip.locator('.tw-ans .tw-chk li');
    for (const [i, [seconds, says]] of ([[20, /has your order\.$/], [50, /is making your /], [27 * 60, /has left the kitchen\.$/], [20 * 60, /at the door\. Enjoy it\.$/]] as const).entries()) {
      skip(seconds);
      await lines.nth(i).waitFor();
      assert.match(await lines.nth(i).innerText(), says);
      assert.equal(await lines.count(), i + 1);
    }
    assert.equal(sent.length, questions, 'no question went to Genie');
    await shot('13-delivered');
    assert.deepEqual(trouble, []);
    // The next bill has a slip without any of it.
    await page.keyboard.press('Escape');
    await gone();
    await button('Order again').click();
    await page.getByLabel('What do you want to eat?').fill('paneer');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelectorAll('.tw-nm:not(.off)').length === 6);
    await still();
    await dishes.first().click();
    await still();
    await button(/^Add ₹/).click();
    await page.locator('.tw-bx .tw-go', { hasText: /^Place order/ }).waitFor();
    await still();
    await openSlip();
    await fresh();
    assert.equal(await slip.locator('.tw-chk').count(), 0, await slip.innerText());
    await shot('14-next-bill');
    console.log(`${size}: ${sent.length} questions, and every answer stood where it belongs. The first dish was ${first.replace(/\s+/g, ' ')}.`);
  } catch (error) {
    await page.screenshot({ path: `${captures}/${size}-failed.png` });
    throw error;
  } finally {
    await close();
  }
}

/** Someone who is signed out signs in first. Then the slip opens, and a question that was waiting is answered on it. */
async function signedOut(size: Size) {
  const { browser, url, close } = await start('model');
  const page = await (await browser.newContext({ viewport: sizes[size], isMobile: size === 'phone', hasTouch: size === 'phone' })).newPage();
  try {
    page.setDefaultTimeout(9000);
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const line = page.locator('#tw-q4');
    const card = page.locator('[data-panel="account"]');
    const still = async () => {
      await rest(200);
      await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
    };
    await page.goto(url);
    await page.waitForLoadState('networkidle');
    await page.getByLabel('What do you want to eat?').fill('paneer');
    await page.keyboard.press('Enter');
    await button("I'm new here").click();
    const who = await fillAccount(page);
    await inTurn(async () => {
      await button('Open my account').click();
      await page.waitForFunction(() => document.querySelectorAll('.tw-nm:not(.off)').length === 6);
    });
    await still();
    await page.locator('.tw-objs button[tabindex="0"]').first().click();
    await still();
    const signIn = async () => {
      await card.getByLabel('Email').fill(who.email);
      await card.getByLabel('Password').fill(who.password);
      await inTurn(async () => {
        await card.getByRole('button', { name: 'Sign in', exact: true }).click();
        await card.waitFor({ state: 'hidden' });
      });
      await still();
    };
    const answered = async (question: string, answer: RegExp) => {
      await page.locator('[data-panel="genie"] .tw-ans .new').waitFor();
      assert.equal(await line.inputValue(), question);
      assert.match(await page.locator('[data-panel="genie"] .tw-ans').innerText(), answer);
    };

    // The server forgets them while the slip is open, and they sign in at once.
    await button('Ask Genie about it').click();
    await line.waitFor();
    await still();
    await page.context().clearCookies();
    await button('Is it spicy?').click();
    await card.waitFor();
    await still();
    await signIn();
    await answered('Is it spicy?', /spicy|mild|hot/i);
    await page.screenshot({ path: `${captures}/${size}-12-signed-in-again.png` });

    // They say "Not now" to signing in, and press the link later. Their question is still on the line, and isn't asked by itself.
    await page.context().clearCookies();
    await button('Any nuts in it?').click();
    await card.waitFor();
    await still();
    await card.getByRole('button', { name: 'Not now', exact: true }).click();
    await still();
    await button('Ask Genie about it').click();
    await card.waitFor();
    await still();
    assert.equal(await line.isVisible(), false);
    await signIn();
    await line.waitFor();
    assert.equal(await line.inputValue(), 'Any nuts in it?');
    assert.equal(await page.locator('[data-panel="genie"] .tw-ans .new').count(), 0);
    await page.locator('[data-panel="genie"] .tw-go').click();
    await answered('Any nuts in it?', /label/i);
    console.log(`${size}: signing in comes first, and then the slip opens.`);
  } catch (error) {
    await page.screenshot({ path: `${captures}/${size}-signed-out-failed.png` });
    throw error;
  } finally {
    await close();
  }
}

/** An order goes through the slip, is cancelled, and a new bill begins. What was said about the first one is never on the second. */
async function placedAndCancelled(size: Size) {
  const { browser, url, close } = await start('model');
  const page = await (await browser.newContext({ viewport: sizes[size], isMobile: size === 'phone', hasTouch: size === 'phone' })).newPage();
  try {
    page.setDefaultTimeout(9000);
    const button = (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' });
    const dishes = page.locator('.tw-objs button[tabindex="0"]');
    const slip = page.locator('[data-panel="genie"]');
    const line = slip.locator('#tw-q4');
    const still = async () => {
      await rest(200);
      await page.waitForFunction(() => document.getAnimations().every(a => a.playState !== 'running' || a.effect?.getTiming().iterations === Infinity));
    };
    const shot = async (name: string) => { await still(); await page.screenshot({ path: `${captures}/${size}-${name}.png` }); };
    const gone = () => page.waitForFunction(() => document.querySelector('[data-panel="genie"]')?.closest('.tw-fmw')?.classList.contains('off'));
    const ask = async (words: string) => { await line.fill(words); await page.keyboard.press('Enter'); };
    const openSlip = async () => { await button('Ask Genie').click(); await line.waitFor(); await still(); };
    /** Nothing that was said before is on the slip, and nothing stands on its line. */
    const empty = async (where: string) => {
      assert.equal(await slip.locator('.tw-ans .new').count(), 0, `${where}: ${await slip.innerText()}`);
      assert.equal(await line.inputValue(), '', where);
      assert.doesNotMatch(await slip.innerText(), /placed|cancelled|₹|Rs\./, where);
    };
    /** The picture on a dish, by the name of its file. */
    const pictured = async (name: string) => { for (const src of await page.locator('.tw-objs img').evaluateAll(all => all.filter(img => img.getBoundingClientRect().width > 0).map(img => (img as HTMLImageElement).currentSrc))) if (src.includes(`/${name}-`)) return true; return false; };

    await page.goto(url);
    await page.waitForLoadState('networkidle');
    await page.getByLabel('What do you want to eat?').fill('vada pav');
    await page.keyboard.press('Enter');
    await button("I'm new here").click();
    await fillAccount(page);
    await inTurn(async () => {
      await button('Open my account').click();
      await page.waitForFunction(() => document.querySelectorAll('.tw-nm:not(.off)').length === 6);
    });
    await shot('20-vada-pav');
    assert.ok(await pictured('vadapav') && !await pictured('burger'), 'vada pav has its own picture');
    await dishes.first().click();
    await shot('21-vada-pav-page');
    await button('Ask Genie about it').click();
    await line.waitFor();
    await still();
    await ask('add this one');
    await gone();
    await page.locator('.tw-bx .tw-go', { hasText: /^Place order/ }).waitFor();
    await shot('22-vada-pav-bill');
    await openSlip();
    await empty('a new bill');
    await ask('yes');
    await page.getByRole('heading', { name: 'Order placed', exact: true }).waitFor();
    await still();
    await openSlip();
    await empty('an order that has just been placed');
    await page.keyboard.press('Escape');
    await gone();
    await button('Cancel order').click();
    await button('Yes, cancel it').click();
    await page.getByLabel('What do you want to eat?').waitFor();
    await still();

    // A new order, with a new bill. "Under 120" holds for all of it, and what is over counts from 120.
    await page.getByLabel('What do you want to eat?').fill('dabeli under 120');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelectorAll('.tw-nm:not(.off)').length === 6);
    await shot('23-dabeli');
    assert.ok(await pictured('dabeli') && !await pictured('burger'), 'dabeli has its own picture');
    await dishes.first().click();
    await shot('24-dabeli-page');
    await button('One more').click();
    await button(/^Add 2/).click();
    const over = page.getByText(/That's Rs\.\s[\d,]+ over/).first();
    await over.waitFor();
    await still();
    const [total, by] = [await page.locator('[data-pen="total"]').innerText(), /[\d,]+(?= over)/.exec(await over.innerText())![0]].map(words => Number(words.replace(/\D/g, '')));
    assert.equal(by, total! - 120, 'the rupees over count from the number they typed');
    await shot('25-dabeli-bill');
    await openSlip();
    await empty('the bill after an order that was cancelled');
    await shot('26-empty-slip');
    console.log(`${size}: an order was placed and cancelled, and the next bill has an empty slip.`);
  } catch (error) {
    await page.screenshot({ path: `${captures}/${size}-placed-failed.png` });
    throw error;
  } finally {
    await close();
  }
}

await mkdir(captures, { recursive: true });
const only = process.argv[2] as Size | undefined;
await Promise.all((Object.keys(sizes) as Size[]).filter(size => !only || size === only).flatMap(size => [visit(size), signedOut(size), placedAndCancelled(size)]));
