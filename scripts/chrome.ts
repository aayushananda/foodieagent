/** A local server with an offline provider, always in the evening, and a Chrome to look at it. Nothing leaves this computer. */
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { chromium, type Page } from 'playwright-core';
import { createApp } from '../src/app.ts';
import { localPool } from '../src/db.ts';
import { disabled } from '../src/genie/provider.ts';
import type { Services } from '../src/voice/services.ts';
import { offlinePlanner } from './offline-planner.ts';

export const sizes = { laptop: { width: 1280, height: 680 }, phone: { width: 390, height: 735 } };
export type Size = keyof typeof sizes;
export const rest = (ms: number) => new Promise(done => setTimeout(done, ms));

/** Genie with a stand-in for its model, and without any model, as when its requests for the day are used up. The names are those of GENIE_MODE. */
export const offline = { model: offlinePlanner, rules: disabled };
export type Mode = keyof typeof offline;

const DAY = 86_400_000;
/** The kitchens close at night. The nearest half past seven in India keeps them open, whatever the time is now. */
export function evening(now = Date.now()) {
  const at = Math.floor(now / DAY) * DAY + 14 * 3_600_000;
  return at - now > DAY / 2 ? at - DAY : now - at > DAY / 2 ? at + DAY : at;
}

/** `voice` takes the place of Sarvam and Groq, and `args` are for Chrome itself, such as a recording instead of the microphone. */
export async function start(mode: Mode = 'model', { voice, args = [] }: { voice?: Services; args?: string[] } = {}) {
  const pool = localPool('twiggy_test');
  let ahead = evening() - Date.now();
  const { app, close } = createApp(pool, async () => new Date(Date.now() + ahead), offline[mode], undefined, voice);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args });
  return {
    browser,
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    /** Moves the server's clock, so that an order arrives sooner. */
    skip(seconds: number) {
      ahead += seconds * 1000;
    },
    async close() {
      await browser.close();
      server.close();
      server.closeAllConnections();
      await close();
      await pool.end();
    },
  };
}

/** Fills in the sign-in card for someone new. The caller presses the button. */
export async function fillAccount(page: Page) {
  const who = { email: `${randomUUID()}@example.test`, password: randomUUID() };
  await page.getByLabel('Your name').fill('Asha');
  await page.getByLabel('Email').fill(who.email);
  await page.getByLabel('Password').fill(who.password);
  await page.getByLabel('Bring it to').fill('12 Sample Street');
  return who;
}
