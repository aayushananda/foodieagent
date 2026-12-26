/** What the checks with a real model share: they wait for their turn instead of giving up, and they count what they spend. */
import { setTimeout as delay } from 'node:timers/promises';
import { Problem } from '../src/errors.ts';
import { attempts } from '../src/genie/allowance.ts';
import settings from '../src/genie/settings.json' with { type: 'json' };

/** Asks again as long as the minute is full. Somebody who waits for a check doesn't wait for a reply, so it says how long it was. */
export async function patiently<T>(ask: () => Promise<T>, pause: number, waited: (ms: number) => void): Promise<T> {
  for (let tries = 0; ; tries++) {
    try { return await ask(); } catch (error) {
      // Two checks at the same time write into the same ledger, and one of them has to wait for a moment.
      const locked = (error as { code?: string }).code === 'EEXIST';
      if (!(locked || (error instanceof Problem && error.code === 'GENIE_BUSY')) || tries >= 50) throw error;
      const from = performance.now();
      await delay(locked ? 20 + Math.random() * 60 : pause);
      waited(performance.now() - from);
    }
  }
}

export type Spent = { calls: number; input: number; cached: number; output: number };
/** Where the ledger ends now, and what has been spent since a place in it. It has every request, also those that failed. */
export const ledgerEnd = () => attempts().length;
export function spentSince(place: number): Spent {
  const rows = attempts().slice(place);
  const sum = (key: 'input' | 'cached' | 'output') => rows.reduce((total, row) => total + (row[key] ?? 0), 0);
  return { calls: rows.filter(row => row.reserved).length, input: sum('input'), cached: sum('cached'), output: sum('output') };
}
export const together = (rows: Spent[]): Spent => rows.reduce((a, b) => ({ calls: a.calls + b.calls, input: a.input + b.input, cached: a.cached + b.cached, output: a.output + b.output }), { calls: 0, input: 0, cached: 0, output: 0 });

const n = (value: number) => Math.round(value).toLocaleString('en-US');
/** "240 requests to the model, 500,000 tokens in (300,000 of them from its cache) and 14,000 out: $0.13." */
export function costOf(spent: Spent): string {
  const { GROQ_INPUT_USD, GROQ_CACHED_USD, GROQ_OUTPUT_USD } = settings.usdPerMillion;
  const usd = ((spent.input - spent.cached) * GROQ_INPUT_USD + spent.cached * GROQ_CACHED_USD + spent.output * GROQ_OUTPUT_USD) / 1e6;
  return `${n(spent.calls)} requests to the model, ${n(spent.input)} tokens in (${n(spent.cached)} of them from its cache) and ${n(spent.output)} out: $${usd.toFixed(3)}.`;
}
/** "Half of the replies took 640 ms or less, 95 of 100 took 1,210 ms or less, and the slowest 2,400 ms." */
export function timesOf(times: number[]): string {
  if (!times.length) return 'No reply was timed.';
  const sorted = [...times].sort((a, b) => a - b);
  const at = (share: number) => sorted[Math.min(sorted.length, Math.max(1, Math.ceil(sorted.length * share))) - 1]!;
  return `Half of the replies took ${n(at(0.5))} ms or less, 95 of 100 took ${n(at(0.95))} ms or less, and the slowest ${n(sorted.at(-1)!)} ms.`;
}
