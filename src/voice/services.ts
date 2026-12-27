import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { limitsFor, models, reserve } from '../genie/allowance.ts';
import { inOurLetters } from '../genie/hindi.ts';
import { estimateTokens } from '../genie/provider.ts';
import { sameButLetters } from './letters.ts';
import { withLength } from './webm.ts';

// The two companies that turn speech into text and text into speech. Everything about who is asked, and when, is in this file.

/** Nobody could answer. The page then says so, or reads the answer with the browser's own voice. */
export class Away extends Error {}

/** So long one of them may take, and so long Sarvam isn't asked again after it has failed. */
const [patience, pause] = [4000, 600_000];
/** Always the same voice. It reads Hindi and English in one sentence, and it's a man's, because Genie says "kar sakta hoon". */
const speaker = 'shubh_enhi_companion';
/** Whisper goes on in the letters and the spelling of this text. */
const example = 'Kuch meetha dikhao, 200 ke andar. Haan, order kar do. Vada pav, dabeli, pav bhaji, gulab jamun.';
const rewrite = 'Write every Hindi word of this text in Hindi letters. English words, names, numbers and marks stay exactly as they are. Answer with the text only.';

export type Services = ReturnType<typeof services>;
type Outside = { send?: typeof fetch; now?: () => number; wait?: number; book?: typeof reserve };

export function services(env: NodeJS.ProcessEnv, { send = fetch, now = Date.now, wait = patience, book = reserve }: Outside = {}) {
  let until = 0;
  const sounds = new Map<string, Buffer>();

  async function post(url: string, headers: Record<string, string>, body: object | FormData): Promise<{ status: number; data: any }> {
    const form = body instanceof FormData;
    try {
      const res = await send(url, {
        method: 'POST', redirect: 'error', signal: AbortSignal.timeout(wait),
        headers: { ...headers, ...(!form && { 'Content-Type': 'application/json' }) }, body: form ? body : JSON.stringify(body),
      });
      return { status: res.status, data: res.ok ? await res.json() : null };
    } catch {
      return { status: 0, data: null };
    }
  }
  async function sarvam(path: string, body: object | FormData) {
    if (!env.SARVAM_API_KEY || now() < until) throw new Away();
    const { status, data } = await post('https://api.sarvam.ai/' + path, { 'api-subscription-key': env.SARVAM_API_KEY }, body);
    if (data) return data;
    // 400 and 422 are about this one recording or sentence. After anything else it gets a rest: no credit left, too many requests, or no answer.
    if (status !== 400 && status !== 422) {
      until = now() + pause;
      console.warn(`Sarvam ${status ? 'answered ' + status : "didn't answer"}. Voice uses its backup for ten minutes.`);
    }
    throw new Away();
  }
  async function groq(path: string, body: object | FormData) {
    if (!env.GROQ_API_KEY) throw new Away();
    return post('https://api.groq.com/openai/v1/' + path, { Authorization: 'Bearer ' + env.GROQ_API_KEY }, body);
  }
  const form = (audio: Blob, fields: Record<string, string>) => {
    const all = new FormData();
    all.set('file', audio, 'question.' + audio.type.slice('audio/'.length));
    for (const [name, value] of Object.entries(fields)) all.set(name, value);
    return all;
  };

  /** Hindi words in Hindi letters, by Genie's model. Null when it can't, or when a number, a name or a "not" has changed. */
  async function letters(text: string): Promise<string | null> {
    const limits = env.GENIE_MODE === 'rules' ? undefined : limitsFor('groq', env);
    if (!limits || !env.GROQ_API_KEY) return null;
    const body = {
      model: models.groq, temperature: 0, reasoning_effort: 'low', max_completion_tokens: 1000,
      messages: [{ role: 'system', content: rewrite }, { role: 'user', content: text }],
    };
    try {
      // It counts towards the same limits as Genie's own questions.
      const record = book('groq', limits, estimateTokens(JSON.stringify(body)) + 400);
      const { status, data } = await groq('chat/completions', body);
      record(status, { input: data?.usage?.prompt_tokens, output: data?.usage?.completion_tokens });
      const written = String(data?.choices?.[0]?.message?.content ?? '').trim();
      return sameButLetters(text, written) ? written : null;
    } catch {
      return null;
    }
  }

  return {
    letters,
    /** What somebody said, in English letters. Empty when nobody spoke. */
    async hear(audio: Blob, names: string[]): Promise<string> {
      try {
        const { transcript } = await sarvam('speech-to-text',
          form(audio, { model: 'saaras:v4', mode: 'translit', language_code: 'unknown', keyterms: JSON.stringify(names) }));
        return String(transcript ?? '').trim();
      } catch (error) {
        if (!(error instanceof Away)) throw error;
      }
      const lasting = new Blob([withLength(Buffer.from(await audio.arrayBuffer()))], { type: audio.type });
      const { data } = await groq('audio/transcriptions', form(lasting, { model: 'whisper-large-v3', prompt: example, response_format: 'verbose_json', temperature: '0' }));
      if (!data) throw new Away();
      // When it's quiet, Whisper invents words such as "Thank you". It also says how sure it is that nobody spoke.
      const parts = (data.segments ?? []) as { text: string; no_speech_prob: number }[];
      const text = parts.filter(part => part.no_speech_prob < 0.5).map(part => part.text).join('');
      // It mixes both kinds of letters, and writes "add" the way it sounds.
      return inOurLetters(text.replace(/आड(?![\p{L}\p{M}])/gu, 'add')).trim();
    },
    /** The sound of a sentence as mp3, or null when the browser has to read it. */
    async say(text: string, hindi: boolean): Promise<Buffer | null> {
      const known = sounds.get(text);
      if (known) return known;
      try {
        const { audios } = await sarvam('text-to-speech', {
          text, language_code: hindi ? 'hi-IN' : 'en-IN', model: 'bulbul:v4-flash', speaker, output_audio_codec: 'mp3', enable_preprocessing: true,
        });
        const sound = Buffer.from(String(audios?.[0] ?? ''), 'base64');
        if (!sound.length) return null;
        // A sentence takes about 100 kB, so the oldest one makes room.
        if (sounds.size >= 60) sounds.delete(sounds.keys().next().value!);
        sounds.set(text, sound);
        return sound;
      } catch (error) {
        if (error instanceof Away) return null;
        throw error;
      }
    },
  };
}

/** The environment comes first, and then the file `.env`, as for Genie's own settings. */
export const settings = (): NodeJS.ProcessEnv => ({ ...(existsSync('.env') ? parseEnv(readFileSync('.env', 'utf8')) : {}), ...process.env });
