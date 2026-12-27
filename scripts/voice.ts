/**
 * Speaking to Genie in Chrome, on a laptop and on a phone. A recording takes the place of the microphone, and stand-ins take the
 * places of Sarvam, Groq and Genie's model, so nothing leaves this computer and nothing costs anything.
 * Run `npm run build` first. The pictures go to .local/voice.
 */
import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import type { Page } from 'playwright-core';
import { services } from '../src/voice/services.ts';
import { fillAccount, rest, sizes, start, type Size } from './chrome.ts';
import { standIn } from './voice-stand-in.ts';

const pictures = '.local/voice';
await mkdir(pictures, { recursive: true });

/** A recording: a moment of quiet, somebody who speaks for `seconds`, and then quiet for as long as it takes. */
async function recording(name: string, seconds: number) {
  const rate = 16_000;
  // Chrome repeats the last moment of the file for ever, so that has to be silence.
  const samples = new Int16Array(rate * (seconds + 1.4));
  // Noise that swells about four times a second is as loud and as uneven as speech.
  for (let i = rate * 0.4; i < rate * (seconds + 0.4); i++) samples[i] = (Math.random() - 0.5) * 16_000 * (0.35 + 0.65 * Math.abs(Math.sin((i / rate) * 12)));
  const head = Buffer.alloc(44);
  head.write('RIFF'); head.writeUInt32LE(36 + samples.byteLength, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34);
  head.write('data', 36); head.writeUInt32LE(samples.byteLength, 40);
  const path = resolve(pictures, name + '.wav');
  await writeFile(path, Buffer.concat([head, Buffer.from(samples.buffer)]));
  return path;
}
const [speech, silence] = await Promise.all([recording('speech', 1.4), recording('silence', 0)]);

/** The server checks at most three passwords at once, so they sign in one after the other. */
let door: Promise<unknown> = Promise.resolve();
const inTurn = (work: () => Promise<unknown>) => (door = door.then(work));

const only = process.argv.slice(2);
async function visit(name: string, size: Size, more: { wav?: string; allowed?: boolean; env?: NodeJS.ProcessEnv; before?: () => void }, work: (v: Awaited<ReturnType<typeof open>>) => Promise<void>) {
  if (only.length && !only.includes(name)) return;
  const v = await open(size, more);
  try {
    await work(v);
    assert.deepEqual(v.trouble, []);
    console.log('ok   ' + name);
  } catch (error) {
    await v.page.screenshot({ path: `${pictures}/failed-${name}.png` }).catch(() => {});
    console.log('FAIL ' + name + '\n' + (error as Error).stack);
    process.exitCode = 1;
  } finally {
    await v.close();
  }
}
async function open(size: Size, { wav = speech, allowed = true, env = { SARVAM_API_KEY: 'not-a-key', GROQ_API_KEY: 'not-a-key' }, before }: Parameters<typeof visit>[2]) {
  const cloud = standIn();
  const { browser, url, close } = await start('model', {
    voice: services(env, { send: cloud.send, book: () => () => {} }),
    args: ['--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${wav}%noloop`, ...(allowed ? ['--use-fake-ui-for-media-stream'] : ['--deny-permission-prompts'])],
  });
  const page: Page = await (await browser.newContext({ viewport: sizes[size], isMobile: size === 'phone', hasTouch: size === 'phone' })).newPage();
  page.setDefaultTimeout(15_000);
  const trouble: string[] = [];
  page.on('console', m => void (['error', 'warning'].includes(m.type()) && trouble.push(m.text())));
  page.on('pageerror', e => trouble.push(e.message));
  if (before) await page.addInitScript(before);
  // What Genie's voice does, for this script to look at.
  await page.addInitScript(() => {
    const heard: string[] = [];
    Object.assign(window, { heard });
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { return play.call(this).then(() => void heard.push(`plays ${this.duration.toFixed(1)} s`)); };
    const pause = HTMLMediaElement.prototype.pause;
    HTMLMediaElement.prototype.pause = function () { if (!this.paused) heard.push('stops'); pause.call(this); };
  });
  await page.goto(url);
  const mic = page.locator('.tw-mic:visible');
  const note = page.locator('.tw-note.on');
  return {
    page, cloud, trouble, mic, note, close,
    heard: () => page.evaluate(() => (window as unknown as { heard: string[] }).heard),
    button: (name: string | RegExp) => page.getByRole('button', { name, exact: typeof name === 'string' }),
    scene: () => page.locator('.tw-sheet.now').getAttribute('aria-label'),
    /** Says something, and waits until it's in the box and sent. */
    async speak(words: string, shown = words) {
      cloud.words.push(words);
      await mic.last().click();
      await page.waitForFunction(text => [...document.querySelectorAll<HTMLInputElement>('#tw-q1, #tw-q2, #tw-q4')].some(box => box.value === text), shown);
    },
    /** The orders that this person has, as the server sees them. */
    orders: () => page.evaluate(async () => (await (await fetch('/api/table/orders', { headers: { 'X-Twiggy-Web': '1' } })).json()).length as number),
    async signIn() {
      await fillAccount(page);
      await inTurn(async () => {
        await page.getByRole('button', { name: 'Open my account' }).click();
        await page.locator('.tw-me[aria-label="Your details"]').waitFor();
      });
    },
  };
}

const KNOWN = () => localStorage.setItem('twiggy.voice', 'known');
type Visit = Awaited<ReturnType<typeof open>>;
/** Signs in from the opening, with the microphone button. */
async function enter({ mic, button, signIn }: Visit) {
  await mic.click();
  await button("I'm new here").click();
  await signIn();
}

await Promise.all([
  ...(['laptop', 'phone'] as const).map(size => visit(size, size, {}, async v => {
    const { page, cloud, mic, note, button, speak, heard, orders } = v;
    const shot = async (name: string) => { await rest(700); await page.screenshot({ path: `${pictures}/${size}-${name}.png` }); };
    const go = page.locator('.tw-ask .tw-go');
    const alone = (await go.boundingBox())!;
    await mic.waitFor();
    await shot('1-opening');
    // As high as the Ask button, which hasn't moved.
    assert.deepEqual(await go.boundingBox(), alone);
    const round = (await mic.boundingBox())!;
    assert.ok([round.height - alone.height, round.y - alone.y, round.width - round.height].every(n => Math.abs(n) < 1), JSON.stringify([round, alone]));

    // Whoever isn't signed in does that first, and nothing is recorded.
    await enter(v);
    assert.equal(cloud.calls.length, 0);

    // The keyboard and a screen reader know the button by its name.
    await button('Speak to Genie').first().focus();
    await page.keyboard.press('Enter');
    cloud.words.push('Kuch meetha dikhao, do sau ke andar.');
    await button('Stop listening').waitFor();
    assert.match(await note.innerText(), /^Sarvam or Groq turns your voice into text\. Twiggy doesn't keep the recording\./);
    await page.waitForFunction(() => Number(getComputedStyle(document.querySelector('.tw-mic.on')!).getPropertyValue('--loud')) > 0.2);
    await page.screenshot({ path: `${pictures}/${size}-2-listening.png` });
    await page.waitForFunction(() => document.querySelector<HTMLInputElement>('#tw-q1')!.value === 'Kuch meetha dikhao, 200 ke andar.');
    await page.screenshot({ path: `${pictures}/${size}-3-words.png` });
    await page.waitForFunction(() => document.querySelectorAll('.tw-nm:not(.off)').length === 6);
    await button('Stop').waitFor();
    await shot('4-dishes');
    assert.match(cloud.of('sarvam says')[0]!.fields.text, /^102 dishes मिली हैं। पहली तीन: .+ रुपये। कौनसा चाहिए\?$/);
    assert.match((await heard()).at(-1)!, /^plays 6/);
    await button('Stop').click();
    assert.equal((await heard()).at(-1), 'stops');
    assert.equal(await note.count(), 0);

    // Two dishes cost the same, so Genie asks which one. Then the bill opens, and the slip with it.
    await speak('Sabse sasta wala add kar do.');
    await page.getByText('Kaunsi: Fruit Custard ya Peanut Chikki?').first().waitFor();
    await button('Stop').waitFor();
    // Starting the microphone stops Genie's voice.
    await speak('Fruit Custard.');
    assert.ok((await heard()).includes('stops'));
    const slip = page.locator('[data-panel="genie"]');
    await slip.locator('.tw-mic').waitFor();
    await shot('5-bill');
    assert.match(cloud.of('sarvam says').at(-1)!.fields.text, /आपका order 100 रुपये का है, \d+ मिनट लगेंगे। Order कर दूँ\?$/);

    // A yes with a condition is no yes.
    await speak('Haan, lekin abhi order mat karo.');
    await slip.getByText('Theek hai, kuch order nahi kiya.').waitFor();
    assert.equal(await orders(), 0);
    await rest(1800);
    await speak('Haan.');
    await slip.getByText('Order karne ke liye haan bolein.').waitFor();
    assert.equal(await orders(), 0);
    await rest(1800);
    await shot('6-slip');
    await speak('Haan, kar do.');
    await page.locator('.tw-sheet.now').getByText('Order placed').waitFor();
    assert.equal(await orders(), 1);
    await button('Stop').waitFor();
    assert.match(cloud.of('sarvam says').at(-1)!.fields.text, /^Order हो गया। Total 100 रुपये है, \d+ मिनट लगेंगे।$/);
    await shot('7-placed');
    assert.ok(cloud.of('sarvam hears').every(call => call.audio!.type === 'audio/webm' && call.audio!.size > 1000 && call.audio!.size < 40_000));
  })),

  visit('changing the words', 'laptop', { before: KNOWN }, async v => {
    const { page, cloud, mic, note, button, speak, heard } = v;
    await enter(v);
    await speak('Paneer dikhao');
    await page.locator('#tw-q1').click();
    await rest(1600);
    assert.equal(await page.locator('.tw-sheet.now').getAttribute('aria-label'), 'Ask Genie', 'it was sent although they were changing it');
    await page.keyboard.press('End');
    await page.keyboard.type(' sasta wala');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelectorAll('.tw-nm:not(.off)').length === 6);
    await button('Stop').waitFor();
    await button('Stop').click();
    // A typed question is only answered in writing.
    const before = (await heard()).length;
    await page.locator('#tw-q2').fill('Is the first one spicy?');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => !document.querySelector('.tw-wait'));
    await rest(1200);
    assert.deepEqual([(await heard()).length, cloud.of('sarvam says').length], [before, 1]);
    // With reduced motion there is no ring.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.route('**/voice/hear*', route => route.fulfill({ status: 429, json: { code: 'VOICE_DAY' } }));
    await mic.click();
    await page.locator('.tw-mic.on').waitFor();
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.tw-mic.on')!, '::after').display), 'none');
    await note.getByText('Voice has reached its limit for today. You can type instead.').waitFor();
    v.trouble.length = 0; // Chrome reports the 429 itself
  }),
  visit('silence', 'laptop', { wav: silence, before: KNOWN }, async v => {
    await enter(v);
    await v.mic.click();
    await v.note.getByText("I didn't hear anything. Try again, or type it.").waitFor();
    assert.equal(v.cloud.calls.length, 0);
  }),
  visit('no permission', 'laptop', { allowed: false, before: KNOWN }, async v => {
    await enter(v);
    await v.mic.click();
    await v.note.getByText('The microphone is off for this site. You can type instead.').waitFor();
    assert.equal(await v.page.locator('.tw-mic.on').count(), 0);
  }),
  visit('no recorder', 'laptop', { before: () => { delete (window as Partial<Window & typeof globalThis>).MediaRecorder; } }, async v => {
    await v.page.waitForLoadState('networkidle');
    await rest(4000);
    assert.equal(await v.page.locator('.tw-mic').count(), 0);
  }),
  visit('backup', 'phone', { env: { GROQ_API_KEY: 'not-a-key' }, before: () => {
    localStorage.setItem('twiggy.voice', 'known');
    const voices = [{ lang: 'en-US', name: 'a' }, { lang: 'hi_IN', name: 'b' }] as SpeechSynthesisVoice[];
    Object.assign(window, { read: [], SpeechSynthesisUtterance: class { text: string; constructor(text: string) { this.text = text; } } });
    Object.defineProperty(window, 'speechSynthesis', { value: { getVoices: () => voices, cancel() {}, speak: (u: { text: string; lang: string }) => u.text && (window as unknown as { read: string[] }).read.push(u.lang + ' ' + u.text) } });
  } }, async v => {
    await enter(v);
    await v.speak('Kuch meetha dikhao, 200 ke andar.');
    await v.button('Stop').waitFor();
    assert.match((await v.page.evaluate(() => (window as unknown as { read: string[] }).read)).join(), /^hi_IN 102 dishes मिली हैं। .+ कौनसा चाहिए\?$/);
    assert.deepEqual([...new Set(v.cloud.calls.map(call => call.to))], ['whisper']);
  }),
]);
