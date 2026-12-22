import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readFileSync, unlinkSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { Problem } from '../errors.ts';

export const models = { groq: 'openai/gpt-oss-120b', gemini: 'gemini-3.8-flash' } as const;
export type Route = keyof typeof models;
const count = z.int().nonnegative();
const entry = z.strictObject({
  id: z.uuid(), route: z.enum(['groq','gemini']), reserved: count,
  status: count.optional(), failure: z.string().optional(), retryAt: count.optional(), used: count.optional(), input: count.optional(), output: count.optional(),
  cached: count.optional(), reasoning: count.optional(),
});
type Entry = z.infer<typeof entry>;
const ledger = '.local/pilot.jsonl';
const blocked = () => new Problem('PROVIDER_UNAVAILABLE', 'Pilot allowance unavailable.');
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

export function reserve(route: Route) {
  const id = randomUUID();
  append(entries => {
    const own = entries.filter(e => e.route === route);
    if (own.filter(e => e.reserved > 0).length >= 20 ||
        own.some(e => (e.retryAt ?? 0) > Date.now())) throw blocked();
    return { id, route, reserved: 1 };
  });
  return (status: number, usage: Omit<Entry,'route'|'id'|'reserved'|'status'> = {}) =>
    append(() => ({ id, route, reserved: 0, status, ...usage }));
}
