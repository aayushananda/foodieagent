import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import express from 'express';
import type { Pool } from 'pg';
import { tone } from '../scripts/voice-stand-in.ts';
import { WebClient } from '../scripts/web-client.ts';
import type { Answer } from '../src/table/ask.ts';
import { inHindi, sameButLetters } from '../src/voice/letters.ts';
import { digits } from '../src/voice/numbers.ts';
import { voiceRoutes } from '../src/voice/routes.ts';
import { spoken } from '../src/voice/sentence.ts';
import { Away } from '../src/voice/services.ts';
import { lengthOf, withLength } from '../src/voice/webm.ts';
import { ear } from '../web/src/table/voice/listen.ts';
import { aloud, cloud, keys, recording } from './voice-helpers.ts';

test('number words become digits, and "do" stays "give" where it means that', () => {
  const said: Record<string, string> = {
    'Kuch meetha dikhao, do sau ke andar.': 'Kuch meetha dikhao, 200 ke andar.', 'Dhai sau ke andar kuch halka sa.': '250 ke andar kuch halka sa.',
    'dedh sau': '150', 'teen sau pachaas': '350', 'Something spicy under three hundred, no peanuts.': 'Something spicy under 300, no peanuts.',
    'Do plate vada pav aur ek dabeli.': '2 plate vada pav aur ek dabeli.', 'Make it two.': 'Make it 2.', 'under three fifty': 'under 350',
    'saadhe teen sau': '350', 'sawa do sau': '225', 'paune do sau': '175', 'sau ke andar': '100 ke andar', 'ek hazaar do sau rupaye': '1200 rupaye',
    'two hundred and fifty rupees': '250 rupees', 'Do vada pav.': '2 vada pav.', 'add kar do do plate dabeli': 'add kar do 2 plate dabeli',
    'dikha do teen sau ke andar': 'dikha do 300 ke andar', 'saadhe saat baje': '7:30 baje', 'saath rupaye': '60 rupaye', 'tees minute mein': '30 minute mein',
  };
  for (const [words, text] of Object.entries(said)) assert.equal(digits(words), text);
  for (const same of ['Sabse sasta wala ek add kar do.', 'Haan theek hai, order kar do.', 'Haan, lekin abhi order mat karo.', 'Paneer hata do, kuch kam spicy do.', 'Mera order kahan hai?',
    'dikha do', 'pav bhaji do', 'do you have dosa?', 'do paneer dishes have nuts?', 'do teen dish dikhao', 'mere saath kya accha lagega', 'the first one', '₹200 tak', '']) assert.equal(digits(same), same);
});

test("Genie's Hindi words get Hindi letters, and English words, names and numbers keep theirs", () => {
  assert.deepEqual(inHindi('Total 342 rupaye hai. Order kar dun?'), { text: 'Total 342 रुपये है। Order कर दूँ?', sure: true });
  assert.deepEqual(inHindi('Rasmalai order mein add ho gaya. Aapka order 126 rupaye ka hai, 49 minute lagenge.'),
    { text: 'Rasmalai order में add हो गया। आपका order 126 रुपये का है, 49 मिनट लगेंगे।', sure: true });
  assert.equal(inHindi('Phir bhi order karna ho toh “any spice is fine” bolein.').text, 'फिर भी order करना हो तो “any spice is fine” बोलें।');
  assert.equal(inHindi('Chahiye toh “add karo” bolein.').text, 'चाहिए तो “add करो” बोलें।');
  // Genie writes a dish in small letters when it isn't there, and that needs no model either.
  assert.deepEqual(inHindi('Aapke order mein dosa nahi hai. Usmein Paneer Butter Masala (Combo) hai.'), { text: 'आपके order में dosa नहीं है। उसमें Paneer Butter Masala (Combo) है।', sure: true });
  assert.equal(inHindi('Yeh bilkul zabardast hai.').sure, false);
  // The table may never touch a name.
  const { restaurants, dishes } = Object.fromEntries(['restaurants', 'dishes'].map(file => [file, JSON.parse(readFileSync(`data/twiggy_genie_v1/${file}.json`, 'utf8'))])) as Record<string, { name: string }[]>;
  for (const { name } of [...restaurants!, ...dishes!]) assert.equal(inHindi(name).text, name);
});

test('letters by the model only count when nothing else has changed', () => {
  const [before, right] = ['Rasmalai (Large) 126 rupaye ka hai, mat bhoolna.', 'Rasmalai (Large) 126 रुपये का है, मत भूलना।'];
  assert.ok(sameButLetters(before, right));
  for (const wrong of ['Rasmalai (Large) 162 रुपये का है, मत भूलना।', 'रसमलाई (Large) 126 रुपये का है, मत भूलना।', 'Rasmalai (Large) 126 रुपये का है, भूलना।', before, '',
    'Rasmalai (Large) 126 रुपये का है, मत भूलना। और भी बहुत सारी dishes हैं जो आपको पसंद आएँगी, देखिए।']) assert.equal(sameButLetters(before, wrong), false, wrong);
});

test('Sarvam gets the recording, the names and its own key, and nobody else is asked', async () => {
  const { voice, words, calls } = cloud();
  words.push(' Kuch meetha dikhao. ');
  assert.equal(await voice.hear(recording, ['Gulab Jamun', 'Rasmalai']), 'Kuch meetha dikhao.');
  const [{ to, key, fields, audio }] = calls as [typeof calls[number]];
  assert.deepEqual([to, key, audio!.type, audio!.name, audio!.size], ['sarvam hears', keys.SARVAM_API_KEY, 'audio/webm', 'question.webm', 3000]);
  assert.deepEqual(fields, { model: 'saaras:v4', mode: 'translit', language_code: 'unknown', keyterms: '["Gulab Jamun","Rasmalai"]' });
  assert.deepEqual(await voice.say('Order कर दूँ?', true), tone);
  assert.deepEqual(await voice.say('Order कर दूँ?', true), tone);
  assert.deepEqual(await voice.say('Shall I order it?', false), tone);
  // The same sentence isn't paid for twice.
  assert.deepEqual(calls.slice(1).map(call => [call.to, call.fields.text, call.fields.language_code]), [['sarvam says', 'Order कर दूँ?', 'hi-IN'], ['sarvam says', 'Shall I order it?', 'en-IN']]);
  assert.deepEqual([...new Set(calls.slice(1).map(call => [call.fields.model, call.fields.speaker, call.fields.output_audio_codec].join()))], ['bulbul:v4-flash,shubh_enhi_companion,mp3']);
});

test('Whisper and the browser take over for ten minutes when Sarvam fails', async t => {
  const printed: unknown[] = [];
  for (const how of ['log', 'warn', 'error', 'info'] as const) t.mock.method(console, how, (...words: unknown[]) => printed.push(...words));
  for (const failure of [{ status: 402 }, { status: 429 }, { status: 403 }, { status: 500 }, { wait: 5000 }]) {
    const { all, voice, words, of, later } = cloud();
    all.sarvam = failure;
    words.push('Haan.', 'Kitna hua?');
    assert.equal(await voice.hear(recording, []), 'Haan.', JSON.stringify(failure));
    const [{ key, fields }] = of('whisper') as [ReturnType<typeof of>[number]];
    assert.deepEqual([key, fields.model, fields.response_format], ['Bearer ' + keys.GROQ_API_KEY, 'whisper-large-v3', 'verbose_json']);
    assert.match(fields.prompt, /^Kuch meetha dikhao, 200 ke andar\. Haan, order kar do\. Vada pav, dabeli/);
    // Sarvam isn't asked again, neither for text nor for sound.
    later(599_000);
    assert.equal(await voice.hear(recording, []), 'Kitna hua?');
    assert.equal(await voice.say('Order ho gaya.', false), null);
    assert.equal(all.calls.filter(call => call.to.startsWith('sarvam')).length, 1);
    later(2000);
    all.sarvam = null;
    assert.deepEqual(await voice.say('Order ho gaya.', false), tone);
  }
  // One bad recording is no reason to give up on Sarvam.
  const { all, voice, words, of } = cloud();
  all.sarvam = { status: 400 };
  words.push('Haan.', 'Nahi.');
  await voice.hear(recording, []);
  await voice.hear(recording, []);
  assert.deepEqual([of('sarvam hears').length, of('whisper').length], [2, 2]);
  // What the server prints says that something failed, and never a key or what was said.
  assert.equal(printed.length, 5);
  assert.doesNotMatch(printed.join('\n'), /key-for-tests|Haan|Kitna|Order/);
});

test('without a key the other one does the work, and without both nobody does', async () => {
  const groq = cloud({ GROQ_API_KEY: keys.GROQ_API_KEY });
  groq.words.push('Haan.');
  assert.equal(await groq.voice.hear(recording, []), 'Haan.');
  assert.equal(await groq.voice.say('Order ho gaya.', false), null);
  assert.deepEqual(groq.calls.map(call => call.to), ['whisper']);
  const none = cloud({});
  await assert.rejects(none.voice.hear(recording, []), Away);
  assert.equal(await none.voice.letters('Yeh zabardast hai.'), null);
  assert.equal(none.calls.length, 0);
});

test('what Whisper invents when it is quiet is thrown away, and Hindi letters become English ones', async () => {
  const { all, voice, words, calls } = cloud({ GROQ_API_KEY: keys.GROQ_API_KEY });
  words.push('Thank you.', 'हाँ, लेकिन अभी ऑर्डर मत करो।', 'कुछ मीठा दिखाओ, दो सौ के अंदर');
  all.silent = 0.9;
  assert.equal(await voice.hear(recording, []), '');
  all.silent = 0.05;
  assert.equal(await voice.hear(recording, []), 'haan, lekin abhi order mat karo.');
  assert.equal(digits(await voice.hear(recording, [])), 'kuch meetha dikhao, 200 ke andar');
  // Code does that, and no model.
  assert.deepEqual([...new Set(calls.map(call => call.to))], ['whisper']);
});
test('Whisper hears how long a recording by Chrome really is', async () => {
  // The first moment of a real one, before anybody speaks. It says that it lasts a thousandth of a second.
  const chrome = Buffer.from('GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQRChYECGFOAZwH/////////7OwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmoCrXsYMPQkBEiYQ/gAAATYCGQ2hyb21lV0GGQ2hyb21lFlSua7+uvdeBAXPFhwsdN3MRbkaDgQKGhkFfT1BVU2Oik09wdXNIZWFkAQEAAIC7AAAAAADhjbWERzuAAJ+BAWJkgSAfQ7Z1Af/////////ngQCjjIEAAID7A//+//7//qOMgQA8gPsD//7//v/+o4yBAHiA+wP//v/+//6jjIEAtID7A//+//7//qOMgQDwgPsD//7//v/+o4yBASyA+wP//v/+//6jjIEBZ4D7A//+//7//qNAqIEBpID7gwJP//5/+7X8/0SNpqbzyrF3wxv8z24JdfZHVJ5YnJprtQTVdoynvSvoD0K+7s1rqwVrdSeIRAbdzU1lYyIKgpe5qSpiJNjL115G9UtCEnK769oGdDDPMtZtKs66GrrO/RLB+LteRXSXiLi/WX+zNl7aphkYTiN7iAeKsAaW0TXK46pm/BiKNrA8sgth15Szc10WBT/g6KWtYcLZ41BW/D5bRqNA84EB4ID7A/UiA9A=', 'base64');
  const says = (file: Buffer) => file.readFloatBE(file.indexOf(Buffer.from([0x44, 0x89, 0x84])) + 3);
  const length = lengthOf(chrome);
  assert.ok(says(chrome) === 1 && length >= 200 && length <= 420, String(length));
  assert.deepEqual([says(withLength(chrome)), withLength(chrome).length], [length, chrome.length]);
  // Whatever else arrives stays as it is.
  for (const other of [Buffer.alloc(0), Buffer.from('hello'), Buffer.alloc(3000), chrome.subarray(0, 200)]) assert.equal(withLength(other), other);
  const { voice, words, of } = cloud({ GROQ_API_KEY: keys.GROQ_API_KEY });
  words.push('Haan.');
  assert.equal(await voice.hear(new Blob([chrome], { type: 'audio/webm' }), []), 'Haan.');
  assert.equal(of('whisper').length, 1);
});
test("a sentence that the table doesn't know goes to Genie's model, and is only believed when nothing else has changed", async () => {
  const { all, voice, booked } = cloud();
  all.letters = () => 'यह ज़बरदस्त है, 2 लीजिए।';
  assert.equal(await voice.letters('Yeh zabardast hai, 2 lijiye.'), 'यह ज़बरदस्त है, 2 लीजिए।');
  all.letters = () => 'यह ज़बरदस्त है, 3 लीजिए।';
  assert.equal(await voice.letters('Yeh zabardast hai, 2 lijiye.'), null);
  // Each of these counts towards the limits of Genie's model.
  assert.equal(booked.length, 2);
});

test('the whole story: ask, add, and a yes that orders exactly what Genie has shown', async t => {
  const { speak, orders, sky, say, chat } = await aloud(t);
  const before = await orders();
  const sweets = await speak('Kuch meetha dikhao, do sau ke andar.');
  assert.equal(sweets.text, 'Kuch meetha dikhao, 200 ke andar.');
  assert.equal(sweets.res.headers.get('content-type'), 'audio/mpeg');
  assert.deepEqual(Buffer.from(await sweets.res.arrayBuffer()), tone);
  // The first three are those on the screen, in its order.
  const screen = chat.now().dishes;
  const [a, b, c] = screen.map(d => `${d.name.replace(' (Regular)', '').replace(/[()]/g, '')} ${d.price} रुपये`);
  assert.equal(sweets.voice, `${sweets.answer.table!.fit} dishes मिली हैं। पहली तीन: ${a}, ${b} और ${c}। कौनसा चाहिए?`);
  // An answer is read once, and never after another one has come.
  assert.equal((await say(sweets.answer.talk.version)).status, 204);

  const bill = await speak('Sabse sasta wala add kar do.');
  assert.equal(await orders(), before);
  assert.equal(bill.voice, `Rasmalai order में add हो गया। आपका order ${bill.answer.cart.total} रुपये का है, ${bill.answer.cart.minutes} मिनट लगेंगे। Order कर दूँ?`);
  const placed = await speak('Haan, kar do.');
  assert.equal(await orders(), before + 1);
  assert.deepEqual([placed.answer.lead, placed.answer.orders[0]!.total], ['tracking', bill.answer.cart.total]);
  assert.match(placed.voice!, /^Order हो गया। Total \d+ रुपये है, \d+ मिनट लगेंगे।$/);
  // The names on the screen come first, and every dish of the city is among the rest.
  const names = JSON.parse(sky.of('sarvam hears')[1]!.fields.keyterms) as string[];
  const own = [...new Set(screen.map(d => d.name.replace(/ \(.+/, '')))];
  assert.deepEqual(names.slice(0, own.length).sort(), own.sort());
  assert.ok(names.length <= 50 && names.length === new Set(names).size && names.includes('Vada Pav'), String(names));
});

test('a yes with a condition never orders, and a yes counts only for a total that was shown', async t => {
  const { speak, orders } = await aloud(t);
  const before = await orders();
  assert.equal((await speak('Haan, kar do.')).answer.cart.lines.length, 0);
  await speak('Kuch meetha dikhao, do sau ke andar.');
  await speak('Sabse sasta wala ek add kar do.');
  for (const no of ['Haan, lekin abhi order mat karo.', 'Haan, but abhi nahi.', 'Order mat karo.']) {
    await speak(no);
    assert.equal(await orders(), before, no);
  }
  // Now a yes only shows the total again. The next one orders.
  assert.match((await speak('Haan.')).voice!, /Order कर दूँ\?$/);
  assert.equal(await orders(), before);
  await speak('Haan theek hai, order kar do.');
  assert.equal(await orders(), before + 1);
});

test('what the real Sarvam heard in a test by voice on 27 December 2026', async t => {
  // The sums that somebody said, as Sarvam wrote them.
  for (const [heard, sent] of [['Kuch meetha dikhao sau ke andar.', 'Kuch meetha dikhao 100 ke andar.'], ['Do sau ke andar kuch dikhao.', '200 ke andar kuch dikhao.'], ['Dhai sau ke andar kuch achha sa dikhao.', '250 ke andar kuch achha sa dikhao.'],
    ['Mujhe Jain khana chahiye teen sau ke andar.', 'Mujhe Jain khana chahiye 300 ke andar.'], ['Meri limit badhakar teen sau kar do aur dikhao chawal wali cheezein.', 'Meri limit badhakar 300 kar do aur dikhao chawal wali cheezein.']] as const) assert.equal(digits(heard), sent);
  for (const same of ['Fruit custard ko do kar do.', 'Sabse sasta wala add kar do.', 'Nahi, abhi order mat karna.', 'Suno, kuch aisa dikhao jismein chawal ho.', 'Aisa karo meetha rehne do, mujhe Jain khana dikhao.']) assert.equal(digits(same), same);
  // An order that is put off twice, and then placed.
  const { speak, orders } = await aloud(t, keys, { city: 'Bengaluru' });
  await speak('Kuch meetha dikhao.');
  assert.match((await speak('Pehla wala add karo.')).voice!, /Order कर दूँ\?$/);
  for (const words of ['Nahi, abhi order mat karna.', 'Order kar do.', 'Ruk jao, order mat karna, cancel karo.', 'Order kar do.']) {
    const { answer } = await speak(words);
    assert.deepEqual([await orders(), answer.cart.lines.length], [0, 1], words);
  }
  await speak('Haan.');
  assert.equal(await orders(), 1);
  // Nothing is cancelled without a yes either.
  const { answer, voice } = await speak('Order cancel kar do.');
  assert.match(voice!, /cancel करूँ\?$/);
  assert.equal(answer.orders[0]!.status, 'PLACED');
});

test('what the real Whisper heard on the same day is enough to order', async t => {
  const { speak, orders, sky } = await aloud(t, { GROQ_API_KEY: keys.GROQ_API_KEY });
  const sweets = await speak('कुछ meetha dikhao, 200 ke andar.');
  assert.deepEqual([sweets.text, sweets.answer.limits.price, sweets.answer.limits.taste], ['kuch meetha dikhao, 200 ke andar.', 200, 'sweet']);
  const bill = await speak('सबसे सस्ता वाला एक आड कर दो.');
  assert.deepEqual([bill.text, bill.answer.lead, bill.answer.cart.lines.length, await orders()], ['sabse sasta wala ek add kar do.', 'bill', 1, 0]);
  const placed = await speak('हाँ, ठीक है, order कर दो.');
  assert.deepEqual([placed.text, await orders()], ['haan, theek hai, order kar do.', 1]);
  assert.deepEqual([...new Set(sky.calls.map(call => call.to))], ['whisper']);
});

test('only spoken questions are answered aloud, and in the language of the answer', async t => {
  const { speak, chat, say, sky } = await aloud(t);
  const typed = await chat.say('Kuch meetha dikhao, 200 ke andar');
  assert.equal((await say(typed.talk.version)).status, 204);
  assert.equal(sky.calls.length, 0);
  const spicy = await speak('Something spicy under three hundred, no peanuts.');
  assert.equal(spicy.text, 'Something spicy under 300, no peanuts.');
  assert.match(spicy.voice!, /^\d+ dishes fit\. The first three are .+ for \d+ rupees, .+ for \d+ rupees and .+ for \d+ rupees\. Which one would you like\?/);
  assert.equal(sky.of('sarvam says')[0]!.fields.language_code, 'en-IN');
});

test('without Sarvam the page gets the words for the voice of the browser', async t => {
  const { speak } = await aloud(t, { GROQ_API_KEY: keys.GROQ_API_KEY });
  const { res } = await speak('Kuch meetha dikhao, do sau ke andar.');
  const { text, hindi } = await res.json() as { text: string; hindi: string };
  assert.match(text, /^\d+ dishes mili hain\. Pehli teen: .+ rupaye\. Kaunsa chahiye\?$/);
  assert.match(hindi, /^\d+ dishes मिली हैं। पहली तीन: .+ रुपये। कौनसा चाहिए\?$/);
});

test('only somebody who is signed in on this site can send a recording, and only a short one', async t => {
  const { hear, post, web, sky } = await aloud(t);
  const other = new WebClient(Number(new URL(web.origin).port));
  const send = (headers: Record<string, string>, type = 'audio/webm') => fetch(web.origin + '/api/table/voice/hear', { method: 'POST', headers: { 'Content-Type': type, ...headers }, body: recording });
  assert.equal((await send({ 'X-Twiggy-Web': '1', Origin: other.origin })).status, 401);
  assert.equal((await send({ 'X-Twiggy-Web': '1', Origin: 'https://example.test', Cookie: web.cookie })).status, 403);
  assert.equal((await send({ Cookie: web.cookie })).status, 401);
  assert.equal((await post('hear', 'text/plain', 'hello')).status, 415);
  assert.equal((await post('hear', 'audio/webm', new Uint8Array(1_048_577))).status, 413);
  assert.equal(sky.calls.length, 0);
  assert.deepEqual(await (await hear()).json(), { text: '' });
  assert.equal((await post('say', 'application/json', JSON.stringify({ seen: 0, dishes: [], more: 1 }))).status, 400);
});

test('ten recordings a minute and eighty a day for one person, and 150 a day for everyone', async t => {
  const { voice, later, now } = cloud();
  const app = express();
  const pool = { query: async () => ({ rows: [] }) } as unknown as Pool;
  voiceRoutes(app, (req, res, next) => { res.locals.principal = { id: req.get('who'), city: 'Pune' }; next(); }, express.json(), pool, voice, now);
  app.use(((error, _req, res, _next) => { res.status(error.status ?? 500).json({ code: error.code }); }) as express.ErrorRequestHandler);
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const hear = async (who: string) => {
    const res = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/table/voice/hear`, { method: 'POST', headers: { who, 'Content-Type': 'audio/mp4' }, body: recording });
    return res.status === 200 ? 'heard' : (await res.json() as { code: string }).code;
  };
  const many = async (who: string, times: number) => { const all: string[] = []; for (let i = 0; i < times; i++) all.push(await hear(who)); return all; };
  assert.deepEqual(await many('a', 11), [...Array(10).fill('heard'), 'VOICE_MINUTE']);
  assert.equal(await hear('b'), 'heard');
  for (let i = 0; i < 7; i++) { later(61_000); await many('a', 10); }
  later(61_000);
  assert.equal(await hear('a'), 'VOICE_DAY');
  for (const who of ['c', 'd', 'e', 'f', 'g', 'h']) await many(who, 10);
  later(61_000);
  assert.deepEqual(await many('m', 10), [...Array(9).fill('heard'), 'VOICE_DAY']);
  later(86_400_000);
  assert.equal(await hear('a'), 'heard');
});

test('the spoken answer is short, says every number of the app, and never leaves out a question', () => {
  const dish = (id: string, name: string, price: number, more: object = {}) => ({ id, name, price, minutes: 30, kitchen: 'Tadka Cafe 73', ...more });
  const answer = (says: string, more: object = {}) => ({ says, asks: [], sets: [], lead: null, table: null, cart: { total: 0, minutes: null, lines: [] }, limits: { price: null, minutes: null }, person: { budget: 1e6 }, ...more }) as unknown as Answer;
  const table = { dishes: [dish('1', 'Dal Tadka (Regular)', 180), dish('2', 'Jeera Rice (Large)', 1150.5), dish('3', 'Dal Tadka', 90, { kitchen: 'Dosa Co 25' }), dish('4', 'Kadai Paneer', 260)], fit: 4, topic: {}, why: null, closed: false, kitchen: null };
  const say = (says: string, more: object = {}, screen: string[] = []) => spoken(answer(says, more), screen).text;
  const fits = "Here's what fits. Which one would you like?";
  assert.equal(say(fits, { lead: 'results', table }), '4 dishes fit. The first three are Dal Tadka from Tadka Cafe 73 for 180 rupees, Jeera Rice Large for 1,150.5 rupees and Dal Tadka from Dosa Co 25 for 90 rupees. Which one would you like?');
  // "The first three" are the first three on the screen, and what costs too much isn't one of them.
  assert.equal(say(fits, { lead: 'results', table, limits: { price: 200, minutes: null } }, ['4', '3', '1']), '4 dishes fit. They are Dal Tadka from Dosa Co 25 for 90 rupees and Dal Tadka from Tadka Cafe 73 for 180 rupees. Which one would you like?');
  // Whoever answers "yes" must have heard what it is a yes to.
  assert.match(say(fits + " I'll leave out peanuts in this chat. Shall I save that in My limits too?", { lead: 'results', table }), /rupees\. I'll leave out peanuts in this chat\. Shall I save that in My limits too\?$/);
  assert.equal(say('Har set ek hi kitchen se hai. Kaunsa chahiye?', { lead: 'results', sets: [{ name: '2 × Vada Pav + 1 × Dabeli (Large)', kitchen: 'K', total: 442 }, { name: '2 × Vada Pav + 1 × Dabeli', kitchen: 'K', total: 476 }] }),
    '2 sets mile hain. Pehla: 2 Vada Pav aur Dabeli Large, 442 rupaye. Doosra: 2 Vada Pav aur Dabeli, 476 rupaye. Kaunsa chahiye?');
  assert.equal(say('Kaunsi: Fruit Custard (₹100, 43 minute) ya Dabeli (Large) (₹1,120, 56 minute)?'), 'Kaunsi: Fruit Custard, 100 rupaye, 43 minute, ya Dabeli Large, 1,120 rupaye, 56 minute?');
  // A changed bill always comes with its total.
  assert.equal(say('Ab 2 Dabeli hain.', { lead: 'bill', cart: { total: 300, minutes: 20, lines: [{}] } }), 'Ab 2 Dabeli hain. Total 300 rupaye hai, 20 minute lagenge.');
  const long = say(Array(12).fill('It has dairy and gluten on its label.').join(' '));
  assert.ok(long.length <= 280 && long.endsWith('label. The rest is on the screen.'), long);
});

test('the ear hears when somebody has finished, also in a noisy room', () => {
  /** Each part is so many seconds of this loudness. Speech has syllables, and gaps between its words. */
  const hear = (...parts: [seconds: number, level: number, speech?: true][]) => {
    const listen = ear();
    const said: string[] = [];
    let at = 0;
    for (const [seconds, level, speech] of parts) for (let i = 0; i < seconds * 20; i++, at += 50) {
      const now = listen(speech ? (i % 20 > 16 ? level / 10 : level * (0.45 + 0.55 * Math.abs(Math.sin(i * 0.63)))) : level, at);
      if (now && now !== said.at(-1)?.split(' ')[0]) said.push(`${now} ${(at / 1000).toFixed(1)}`);
      if (now === 'end' || now === 'nobody') return said;
    }
    return said;
  };
  assert.deepEqual(hear([0.4, 0.002], [2, 0.12, true], [5, 0.002]), ['speaks 0.5', 'pause 2.9', 'end 4.2']);
  assert.deepEqual(hear([0.4, 0], [0.4, 0.03], [2, 0.2, true], [5, 0.03]), ['speaks 0.9', 'pause 3.3', 'end 4.6']);
  // They go on after a pause, so it isn't over yet.
  assert.deepEqual(hear([0.4, 0.002], [1, 0.12, true], [1.2, 0.002], [1, 0.12, true], [5, 0.002]).map(s => s.split(' ')[0]), ['speaks', 'pause', 'speaks', 'pause', 'end']);
  assert.deepEqual(hear([0.4, 0.002], [30, 0.12, true]).at(-1), 'end 15.0');
  // Nobody speaks, and a knock isn't a word.
  for (const quiet of [hear([30, 0]), hear([30, 0.002]), hear([0.5, 0.002], [0.1, 0.5], [30, 0.002])]) assert.deepEqual(quiet, ['nobody 6.0']);
});

test('our own headers allow the microphone and the sound', async t => {
  const { web } = await aloud(t);
  const res = await fetch(web.origin + '/');
  assert.match(res.headers.get('content-security-policy')!, /(?:^|; )media-src 'self' blob:/);
  assert.equal(res.headers.get('permissions-policy'), null);
});
