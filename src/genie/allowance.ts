import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, unlinkSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { Problem } from '../errors.ts';

export const models = { groq: 'openai/gpt-oss-120b', gemini: 'gemini-3.8-flash' } as const;
export type Route = keyof typeof models;
const count = z.int().nonnegative();
const entry = z.strictObject({
  id: z.uuid(), route: z.enum(['groq','gemini']), reserved: count,
  status: count.optional(), used: count.optional(), input: count.optional(), output: count.optional(),
  cached: count.optional(), reasoning: count.optional(),
});
type Entry = z.infer<typeof entry>;
const ledger = '.local/pilot.jsonl';
const blocked = () => new Problem('PROVIDER_UNAVAILABLE', 'Pilot allowance unavailable.');
export function measured(env: NodeJS.ProcessEnv) {
  const requests = Number(env.LLM_REMAINING_REQUESTS);
  const tokens = Number(env.LLM_REMAINING_TOKENS);
  if (![requests, tokens].every(n => Number.isSafeInteger(n) && n > 0)) return;
  return { requests, tokens };
}
export function attempts(): Entry[] {
  if (!existsSync(ledger)) return [];
  return readFileSync(ledger,'utf8').trim().split('\n').map(line => entry.parse(JSON.parse(line)));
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

export function reserve(route: Route, bytes: number, allowance: ReturnType<typeof measured>) {
  const id = randomUUID();
  const reserved = bytes + 2048;
  append(entries => {
    const own = entries.filter(e => e.route === route);
    const used = own.filter(e => e.reserved > 0);
    const cost = used.reduce((n, e) => n + Math.max(e.reserved, own.find(a => a.id === e.id && !a.reserved)?.used ?? 0), 0);
    if (!allowance || entries.filter(e => e.reserved > 0).length >= 40 || used.length >= 20 ||
        used.length >= Math.floor(allowance.requests / 2) || cost + reserved > Math.floor(allowance.tokens / 2) ||
        own.some(e => [401,402,403].includes(e.status ?? 0)) ||
        own.filter(e => e.status === 429).length >= 2) throw blocked();
    return { id, route, reserved };
  });
  return (status: number, usage: Partial<Pick<Entry, 'used'|'input'|'output'|'reasoning'|'cached'>> = {}) =>
    append(() => ({ id, route, reserved: 0, status, ...usage }));
}
