/**
 * Twiggy with the real Sarvam and Groq, for trying it with your own voice: `npm run voice`. With `npm run voice -- --backup` it does
 * without Sarvam, as when its credit is used up. It's always evening here, so the kitchens are open.
 *
 * What Sarvam heard is kept in .local/voice/heard.json, so nobody has to ask Sarvam twice for the same sentence. Only the text is
 * kept, never a recording. The file also counts what Sarvam costs. From ₹15 on, it isn't asked any more, and the backup takes over.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createApp } from '../src/app.ts';
import { Commerce } from '../src/commerce.ts';
import type { Cart } from '../src/contract.ts';
import { applicationPool, checkReady } from '../src/db.ts';
import { loadServerConfig } from '../src/genie/config.ts';
import { services, settings } from '../src/voice/services.ts';
import { evening } from './chrome.ts';

const [PORT, MOST, FILE] = [3102, 15, '.local/voice/heard.json'];
/** Sarvam's prices in rupees: a minute that it hears, which is at most this long for one recording, and a character that it says. */
const [HEARS, LONGEST, SAYS] = [0.49 / 60, 15, 2 / 1000];
export const sentences = [
  'Kuch meetha dikhao, do sau ke andar.', 'Something spicy under three hundred, no peanuts.', 'Sabse sasta wala ek add kar do.', 'Do plate vada pav aur ek dabeli.',
  'Haan theek hai, order kar do.', 'Haan, lekin abhi order mat karo.', 'Paneer hata do, kuch kam spicy do.', 'Mujhe Jain khana chahiye, teen sau ke andar.', 'Make it two.',
  'Dhai sau ke andar kuch halka sa.', 'Mera order kahan hai?', 'Three seconds of silence.',
];

/** One message: what was heard, what went to Genie, and what came of it. `words` and `voice` are seconds since they stopped speaking. */
type Heard = {
  at: string; by: 'sarvam' | 'whisper' | 'typed'; sentence: number | null; heard?: string; sent?: string;
  genie?: string; bill?: string; orders?: number; aloud?: string; words?: number; voice?: number;
};
const kept: { rupees: number; heard: Heard[] } = existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) : { rupees: 0, heard: [] };
const keep = () => { mkdirSync('.local/voice', { recursive: true }); writeFileSync(FILE, JSON.stringify(kept, null, 2)); };
const wordsOf = (text: string) => [...new Set(text.toLowerCase().match(/\p{L}+/gu))];
/** The one of the twelve that shares the most words with this. */
function closest(text: string) {
  const own = wordsOf(text);
  const share = (other: string) => { const all = wordsOf(other); return all.filter(word => own.includes(word)).length / new Set([...own, ...all]).size; };
  const best = sentences.reduce((a, b) => (share(b) > share(a) ? b : a));
  return share(best) >= 0.4 ? sentences.indexOf(best) + 1 : null;
}

// The limits in the code are those of Groq's free plan: 8,000 tokens a minute, which is two questions. The paid plan allows 250,000. These are the
// values for the live server in docs/evaluation/2026-12-25-groq.md.
for (const [name, value] of Object.entries({ GROQ_RPM: '60', GROQ_RPD: '750', GROQ_TPM: '200000', GROQ_TPD: '2500000' })) process.env[name] ??= value;
const backup = process.argv.includes('--backup');
const env = settings();
const missing = [...(env.GROQ_API_KEY ? [] : ['GROQ_API_KEY']), ...(env.SARVAM_API_KEY || backup ? [] : ['SARVAM_API_KEY'])];
if (missing.length) {
  console.log(`Please put ${missing.join(' and ')} into this file first, one per line as NAME=value: ${process.cwd()}/.env`);
  process.exit(1);
}
const voice = services(backup ? { ...env, SARVAM_API_KEY: undefined } : env, { async send(url, init) {
  const to = String(url);
  const sarvam = to.startsWith('https://api.sarvam.ai/');
  // The same answer as from Sarvam itself when the credit is used up.
  if (sarvam && kept.rupees >= MOST) return new Response(null, { status: 402 });
  const res = await fetch(url, init);
  if (sarvam && res.ok) kept.rupees += to.endsWith('/speech-to-text') ? HEARS * LONGEST : SAYS * JSON.parse(String(init!.body)).text.length;
  if (res.ok && /\/(?:speech-to-text|transcriptions)$/.test(to)) {
    const said = await res.clone().json();
    const text = String(said.transcript ?? said.text ?? '').trim();
    kept.heard.push({ at: new Date().toISOString(), by: sarvam ? 'sarvam' : 'whisper', sentence: closest(text), heard: text });
  }
  if (to.endsWith('/text-to-speech')) kept.heard.at(-1)!.aloud = JSON.parse(String(init!.body)).text;
  keep();
  return res;
} });

const db = applicationPool(undefined);
await checkReady(db);
const ahead = evening() - Date.now();
const { app, close } = createApp(db, async () => new Date(Date.now() + ahead), loadServerConfig('groq').provider, undefined, voice);
const commerce = new Commerce(db, async () => new Date(Date.now() + ahead));
/** What Genie said last, and what is on the bill now. */
async function result() {
  const { rows: [row] } = await db.query<{ owner: string; genie: string; orders: number }>(`
    SELECT c.owner, c.state->>'message' AS genie, (SELECT count(*)::int FROM orders o WHERE o.owner=c.owner) AS orders
    FROM conversations c ORDER BY c.updated_at DESC LIMIT 1`);
  const { lines, total_inr } = await commerce.execute('view_cart', row!.owner, {}) as Cart;
  const bill = lines.length ? `${lines.map(line => `${line.quantity} ${line.dish_name}`).join(', ')}: ₹${total_inr}` : 'empty';
  return { genie: row!.genie, bill, orders: row!.orders };
}
let began = 0;
const server = createServer((req, res) => {
  const now = Date.now();
  const path = req.url!.split('?')[0]!;
  // The page asks for the words 0.7 seconds after somebody has stopped speaking.
  if (path.endsWith('/voice/hear')) began = now - 700;
  res.once('finish', async () => {
    if (!/\/(?:voice\/hear|voice\/say|table\/ask)$/.test(path) || res.statusCode !== 200) return;
    const seconds = Number(((Date.now() - began) / 1000).toFixed(1));
    let last = kept.heard.at(-1);
    if (path.endsWith('/hear') && last) {
      last.words = seconds;
      console.log(`\n${last.sentence ? 'Sentence ' + last.sentence : 'Something else'}, heard by ${last.by} after ${seconds} s: ${last.heard || '(nothing)'}`);
    } else if (path.endsWith('/say') && last) {
      last.voice = seconds;
      console.log(`Aloud after ${seconds} s. Sarvam has cost ₹${kept.rupees.toFixed(2)} of ₹${MOST} so far.`);
    } else if (path.endsWith('/ask')) {
      // Only the first message after somebody has spoken is theirs. The others were typed.
      if (!last?.heard || last.sent) kept.heard.push(last = { at: new Date().toISOString(), by: 'typed', sentence: null });
      // Express has read the request by now.
      Object.assign(last, { sent: (req as unknown as { body: { text: string } }).body.text }, await result());
      console.log(`${last.by === 'typed' ? '\nTyped' : 'Sent to Genie'}: ${last.sent}\nGenie: ${last.genie}\nBill: ${last.bill}. Orders so far: ${last.orders}`);
    }
    keep();
  });
  app(req, res);
}).listen(PORT, '127.0.0.1');
console.log(`${backup ? 'Without Sarvam: Whisper listens, and the browser speaks.' : 'With Sarvam.'} Open this page in Chrome:\n\n  http://localhost:${PORT}\n\nPress Ctrl+C here when you have finished.\n`);
sentences.forEach((sentence, i) => console.log(String(i + 1).padStart(2), sentence));
async function stop() { server.close(); server.closeAllConnections(); await close(); await db.end(); }
process.once('SIGINT', stop);
process.once('SIGTERM', stop);
