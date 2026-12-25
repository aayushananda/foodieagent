import { appendFileSync, closeSync, existsSync, fstatSync, mkdirSync, openSync, readSync, unlinkSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import settings from './settings.json' with { type: 'json' };
import { Problem } from '../errors.ts';

export const models = { groq: 'openai/gpt-oss-120b', gemini: 'gemini-3.8-flash' } as const;
export type Route = keyof typeof models;
const count = z.int().nonnegative();
const entry = z.strictObject({
  id: z.uuid(), route: z.enum(['groq','gemini']), reserved: count,
  day: z.iso.date().optional(), at: count.optional(), estimate: count.optional(),
  status: count.optional(), failure: z.string().optional(), retryAt: count.optional(), used: count.optional(), input: count.optional(), output: count.optional(),
  cached: count.optional(), reasoning: count.optional(),
});
type Entry = z.infer<typeof entry>;
const ledger = '.local/pilot.jsonl';
export const blocked = (daily = false) => daily ?
  new Problem('GENIE_DAILY', 'Genie has reached its limit for today.', 429) :
  new Problem('GENIE_BUSY', 'Genie is busy right now.', 429);

type Limits = { rpm: number; rpd: number; tpm: number; tpd: number };

export function limitsFor(route: Route, env: NodeJS.ProcessEnv): Limits | undefined {
  function value(setting: string | undefined, fallback: number) {
    if (setting === undefined) return fallback;
    return /^\d+$/.test(setting) && Number.isSafeInteger(Number(setting)) ? Number(setting) : NaN;
  }
  const unlimited = Number.MAX_SAFE_INTEGER;
  const daily = value(env.GENIE_DAILY_LIMIT, unlimited);
  const defaults = settings.groq;
  const limits = route === 'gemini' ?
    { rpm: unlimited, rpd: value(env.GENIE_DAILY_LIMIT, settings.gemini.dailyLimit), tpm: unlimited, tpd: unlimited } :
    {
      rpm: value(env.GROQ_RPM, defaults.GROQ_RPM),
      rpd: Math.min(daily, value(env.GROQ_RPD, defaults.GROQ_RPD)),
      tpm: value(env.GROQ_TPM, defaults.GROQ_TPM),
      tpd: value(env.GROQ_TPD, defaults.GROQ_TPD),
    };
  if (Object.values(limits).every(Number.isSafeInteger)) return limits;
}

const nothing = { size: 0, end: Buffer.alloc(0), rows: [] as Entry[] };
let known = nothing;
/** Every line of the ledger. Each request looks at it twice, so only what is new since the last time is read. */
export function attempts(): Entry[] {
  if (!existsSync(ledger)) return [];
  const fd = openSync(ledger, 'r');
  try {
    const { size } = fstatSync(fd);
    const from = (place: number) => { const bytes = Buffer.alloc(Math.max(0, size - place)); readSync(fd, bytes, 0, bytes.length, place); return bytes; };
    let bytes = from(known.size - known.end.length);
    // The last line has an ID that no other line has. If it is still in its place, everything in front of it is as well.
    if (!known.size || !bytes.subarray(0, known.end.length).equals(known.end)) [known, bytes] = [nothing, from(0)];
    const added = bytes.subarray(known.end.length).toString('utf8').trim();
    const rows = added ? added.split('\n').map(line => entry.parse(JSON.parse(line))) : [];
    known = { size, end: Buffer.from(bytes.subarray(-200)), rows: known.rows.concat(rows) };
    return known.rows;
  } finally { closeSync(fd); }
}
// Fail closed on concurrent writers, incomplete records or an interrupted lock.
// No lock is held across inference. A missing response never refunds a reservation.
function append(build: (entries: Entry[]) => Entry) {
  mkdirSync('.local', { recursive: true });
  const lock = ledger + '.lock';
  const fd = openSync(lock, 'wx', 0o600);
  try {
    const row = entry.parse(build(attempts()));
    appendFileSync(ledger, JSON.stringify(row) + '\n', { mode: 0o600, flush: true });
  } finally {
    closeSync(fd);
    unlinkSync(lock);
  }
}

// A dispatch spends a request even on failure. Reserve the prompt estimate and
// completion ceiling until actual usage arrives. Rejected throttled calls use no tokens.
export function reserve(route: Route, budget: Limits | number, estimate = 0) {
  const id = randomUUID();
  const limits = typeof budget === 'number' ? { ...limitsFor(route, {})!, rpd: budget } : budget;
  append(entries => {
    const now = Date.now();
    const day = new Date(now).toISOString().slice(0, 10);
    const own = entries.filter(e => e.route === route);
    const responses = new Map(own.filter(e => !e.reserved).map(e => [e.id, e]));
    let rpm = 0, rpd = 0, tpm = 0, tpd = 0;
    for (const row of own) {
      if ((row.retryAt ?? 0) > now) throw blocked(row.failure === 'daily_limit');
      if (!row.reserved) continue;
      const result = responses.get(row.id);
      const used = result?.used ?? (result?.input !== undefined && result.output !== undefined ?
        result.input + result.output : result?.status === 429 ? 0 : row.estimate ?? 0);
      if (row.day === day) { rpd++; tpd += used; }
      if (row.at !== undefined && row.at > now - 60_000) { rpm++; tpm += used; }
    }
    if (rpd >= limits.rpd || tpd + estimate > limits.tpd) throw blocked(true);
    if (rpm >= limits.rpm || tpm + estimate > limits.tpm) throw blocked();
    return { id, route, day, at: now, estimate, reserved: 1 };
  });
  return (status: number, usage: Pick<Entry,'failure'|'retryAt'|'used'|'input'|'output'|'cached'|'reasoning'> = {}) =>
    append(() => ({ id, route, reserved: 0, status, ...usage }));
}
