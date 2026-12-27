import express, { type Express, type RequestHandler, type Response } from 'express';
import type { Pool } from 'pg';
import { z } from 'zod';
import { Problem } from '../errors.ts';
import { id } from '../profile.ts';
import type { Answer } from '../table/ask.ts';
import { kindOf } from '../names.ts';
import { inHindi } from './letters.ts';
import { digits } from './numbers.ts';
import { spoken } from './sentence.ts';
import { Away, type Services } from './services.ts';

/** Recordings for one person in a minute and in a day, and for everyone in a day. */
const [perMinute, perDay, forAll] = [10, 40, 150];
const [minute, day] = [60_000, 86_400_000];
const kinds = /^audio\/(?:webm|mp4|ogg)$/;
const screen = z.array(id).max(6);
const saying = z.strictObject({ seen: z.int().nonnegative(), dishes: screen });

/** Two routes: `hear` turns a recording into text, and `say` reads Genie's answer to it. Nothing is ordered here. The page sends the text like any typed one. */
export function voiceRoutes(app: Express, auth: RequestHandler, json: RequestHandler, db: Pool, services: Services, now = Date.now) {
  let recordings: { owner: string; at: number }[] = [];
  /** Whoever has asked aloud, and then the answer to it. Each one is read once. */
  const waiting = new Map<string, Answer | null>();
  const owner = (res: Response): string => res.locals.principal.id;

  const limited: RequestHandler = (req, res, next) => {
    if (!kinds.test(req.get('content-type')?.split(';')[0]?.trim().toLowerCase() ?? '')) throw new Problem('NOT_A_RECORDING', 'Send a recording as webm, mp4 or ogg.', 415);
    recordings = recordings.filter(({ at }) => at > now() - day);
    const own = recordings.filter(one => one.owner === owner(res));
    if (own.length >= perDay || recordings.length >= forAll) throw new Problem('VOICE_DAY', 'Voice has reached its limit for today.', 429);
    if (own.filter(({ at }) => at > now() - minute).length >= perMinute) throw new Problem('VOICE_MINUTE', 'Too many recordings in a minute.', 429);
    recordings.push({ owner: owner(res), at: now() });
    next();
  };
  /** The names to listen for: the dishes on the screen, and then the most common ones in the city. */
  async function names(dishes: string[], city: string) {
    const { rows } = await db.query<{ name: string }>(`
      SELECT d.name FROM dishes d JOIN restaurants r ON r.id=d.restaurant_id WHERE r.city=$2
      GROUP BY d.name ORDER BY bool_or(d.id=ANY($1)) DESC, count(*) DESC, d.name`, [dishes, city]);
    return [...new Set(rows.map(({ name }) => kindOf(name)))].slice(0, 50);
  }

  app.post('/api/table/voice/hear', auth, limited, express.raw({ type: () => true, limit: '1mb' }), async (req, res) => {
    const dishes = screen.parse(String(req.query.dishes ?? '').split(',').filter(Boolean));
    // The recording only ever is in memory, and it's gone once this request is over.
    const audio = new Blob([req.body], { type: req.get('content-type')!.split(';')[0]!.trim().toLowerCase() });
    try {
      const text = audio.size ? digits(await services.hear(audio, await names(dishes, res.locals.principal.city))).slice(0, 300) : '';
      if (text) waiting.set(owner(res), null);
      res.json({ text });
    } catch (error) {
      if (error instanceof Away) throw new Problem('VOICE_AWAY', 'Nobody can listen right now.', 503);
      throw error;
    }
  });

  app.post('/api/table/voice/say', auth, json, async (req, res) => {
    const { seen, dishes } = saying.parse(req.body);
    const answer = waiting.get(owner(res));
    waiting.delete(owner(res));
    if (!answer || answer.talk.version !== seen) return void res.sendStatus(204);
    const { text, hindi } = spoken(answer, dishes);
    const known = hindi ? inHindi(text) : null;
    const letters = known && (known.sure ? known.text : await services.letters(text, 'hindi'));
    const sound = await services.say(letters ?? text, !!letters);
    if (sound) res.type('audio/mpeg').send(sound);
    else res.json({ text, hindi: known?.text ?? null });
  });

  /** Hears every answer. Only one to a spoken question is kept, until the page asks for its sound. */
  return function answered(owner: string, answer: Answer) {
    if (waiting.has(owner)) waiting.set(owner, answer);
  };
}
