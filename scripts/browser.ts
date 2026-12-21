import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const captures = '.local/browser';
await mkdir(captures, { recursive: true });
try {
  for (const mobile of [false, true]) {
    const name = mobile ? 'mobile' : 'desktop';
    const page = await browser.newPage({ viewport: mobile ? { width: 390, height: 844 } : { width: 1440, height: 960 },
      isMobile: mobile, hasTouch: mobile });
    page.setDefaultTimeout(9000);

    const errors: string[] = [];
    page.on('pageerror', e => errors.push(e.name));
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const shot = async (label: string) => {
      await page.evaluate(() => document.fonts.ready);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      assert.ok(await page.locator('.turn.user').evaluateAll(rows => rows.every(row =>
        row.clientWidth > 200 && row.scrollHeight <= row.clientHeight + 1)));
      assert.equal(await page.locator('.notice').count(), 0);
      await page.screenshot({ path: captures + '/' + name + '-' + label + '.png' });
    };
    const email = randomUUID() + '@example.test';
    const password = randomUUID();
    await page.goto('http://127.0.0.1:3101', { waitUntil: 'domcontentloaded' });
    await button('Sign in').waitFor();
    await shot('signin');
    await button('Create an account').click();
    const credentials = async () => {
      await page.locator('[name=email]').fill(email);
      await page.locator('[name=password]').fill(password);
    };
    await credentials();
    await page.locator('[name=address]').fill('Demo address');
    await page.locator('[name=allergens]').fill('Peanuts');
    await button('Create account').click();
    await page.locator('.welcome').waitFor();
    await button('Account').click();
    await button('Sign out').click();
    await credentials();
    await button('Sign in').click();
    await page.locator('.welcome').waitFor();
    await shot('welcome');
    await button('Account').click();
    await page.locator('dialog [name=budget]').fill('500');
    await button('Save preferences').click();
    await page.locator('dialog').waitFor({ state: 'hidden' });
    const say = async (text: string) => {
      const input = page.getByLabel('Message Genie');
      await input.fill(text);
      await input.press('Enter');
    };
    await say('Find a spicy meal in 30 minutes');
    const first = page.locator('.choice').first();
    await first.waitFor();
    await first.locator('summary').click();
    await shot('results');
    await first.getByRole('button').click();
    await page.locator('.decision').waitFor();
    const initial = await page.locator('.decision .grand strong').innerText();
    await shot('quote');
    await say('Yes, but make it two');
    await button('Find cheaper portions').waitFor();
    assert.equal(await page.locator('.decision').count(), 0);
    if (mobile) await button('Open basket').click();
    assert.ok((await page.locator(mobile ? 'dialog .grand' : '.rail .grand').innerText()).includes(initial.split(' ')[0]!));
    if (mobile) await button('Close basket').click();
    await shot('refused');
    await button('Find cheaper portions').click();
    await first.waitFor();
    await first.getByRole('button').click();
    await page.locator('.decision').waitFor();
    const revised = await page.locator('.decision .grand strong').innerText();
    assert.notEqual(initial, revised);
    await page.locator('.decision .primary').click();
    await page.locator('.receipt').waitFor();
    await page.locator('.receipt summary').click();
    const receipt = await page.locator('.receipt code').textContent();
    assert.ok(receipt);
    await page.reload();
    await page.locator('.receipt').waitFor();
    assert.equal(await page.locator('.receipt code').textContent(), receipt);
    await shot('receipt');
    if (!mobile) {
      await page.getByText('Kitchen accepted', { exact: true }).waitFor({ timeout: 27000 });
      console.log('desktop live SSE reached ACCEPTED without a reload');
    }
    await button('Cancel order').click();
    await button('Confirm cancellation').click();
    await page.locator('.receipt.closed').waitFor();
    assert.deepEqual(errors, []);
    console.log(name, 'signed in, rejected edit preserved', initial, 'revised', revised, 'receipt survived refresh, cancelled');
    await page.close();
  }
} finally {
  await browser.close();
}
