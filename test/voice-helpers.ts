import type { TestContext } from 'node:test';
import { standIn } from '../scripts/voice-stand-in.ts';
import { services } from '../src/voice/services.ts';
import { follow, open } from './table-helpers.ts';

// Nothing in here ever reaches Sarvam or Groq. The stand-in throws when anybody calls another address.
export const keys = { SARVAM_API_KEY: 'sarvam-key-for-tests', GROQ_API_KEY: 'groq-key-for-tests' };
export const recording = new Blob([new Uint8Array(3000)], { type: 'audio/webm' });
export function cloud(env: NodeJS.ProcessEnv = keys, wait = 60) {
  let time = Date.parse('2026-12-27T08:00:00+05:30');
  const all = standIn(() => time);
  const booked: number[] = [];
  const voice = services(env, { send: all.send, now: () => time, wait, book: (_route, _limits, estimate = 0) => { booked.push(estimate); return () => {}; } });
  return { ...all, all, voice, booked, later: (ms: number) => void (time += ms), now: () => time };
}

// ---- the whole way, with Genie and the database behind it
export async function aloud(t: TestContext, env: NodeJS.ProcessEnv = keys, profile: object = {}) {
  const sky = cloud(env);
  const h = await open(t, { voice: sky.voice, profile: { city: 'Pune', ...profile } });
  const chat = follow(h.app);
  const headers = { 'X-Twiggy-Web': '1', Origin: h.web.origin, Cookie: h.web.cookie };
  const post = (path: string, type: string, body: BodyInit, more: object = {}) =>
    fetch(h.web.origin + '/api/table/voice/' + path, { method: 'POST', headers: { ...headers, 'Content-Type': type, ...more }, body });
  const hear = (dishes: string[] = []) => post('hear?dishes=' + dishes.join(), 'audio/webm;codecs=opus', recording);
  const say = (seen: number, dishes: string[] = []) => post('say', 'application/json', JSON.stringify({ seen, dishes }));
  /** How many orders this person has placed. */
  const orders = async () => (await h.app.call<unknown[]>('orders')).length;
  /** Somebody says something, the page sends the words like typed ones, and Genie's answer comes back as sound. */
  async function speak(words: string) {
    sky.words.push(words);
    const { text } = await (await hear(chat.now().dishes.map(d => d.id))).json() as { text: string };
    const answer = await chat.say(text);
    const res = await say(answer.talk.version, chat.now().dishes.map(d => d.id));
    return { text, answer, res, voice: sky.of('sarvam says').at(-1)?.fields.text as string | undefined };
  }
  return { ...h, sky, chat, post, hear, say, speak, orders };
}
