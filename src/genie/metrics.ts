import { AsyncLocalStorage } from 'node:async_hooks';
import { appendFileSync, mkdirSync } from 'node:fs';
import { z } from 'zod';
import { tools, type ToolName } from '../contract.ts';

// This allowlist is also the reporting script's input contract. No arbitrary
// strings, model payloads, session identifiers or request arguments go to disk.
const count = z.int().nonnegative();
const milliseconds = z.number().nonnegative();
export const turnRow = z.strictObject({
  kind: z.enum(['search','add','quantity','review','confirm','track','cancel','remove','replace','allergy','other']),
  requests: count, input: count, output: count, cached: count,
  usage: z.enum(['none','reported','estimated','unknown']),
  totalMs: milliseconds, firstMs: milliseconds.nullable(),
  tools: z.array(z.enum(Object.keys(tools) as ToolName[])),
  result: z.enum(['ok','no_matches','review','placed','cancelled','blocked','uncertain','interrupted']),
  fallback: z.enum(['none','busy','daily','unavailable']),
});
export type TurnRow = z.infer<typeof turnRow>;
const turn = new AsyncLocalStorage<{ start: number; row: TurnRow }>();
// Keep developer suite traffic out of local evaluation runs.
const testing = process.execArgv.includes('--test') || !!process.env.NODE_TEST_CONTEXT;
export const turnLog = testing ? '.local/genie-tests.jsonl' : '.local/genie-turns.jsonl';
const elapsed = (start: number) => Math.round((performance.now() - start) * 100) / 100;

/** One line for the log when Genie runs into something that nobody has thought of: what it was and where. Never what the customer said, or who they are. */
export function fault(error: unknown) {
  if (testing) return;
  const { name = 'Error', code, stack = '' } = error as { name?: string; code?: string; stack?: string };
  console.error('Genie could not use an answer:', code ?? name, /src\/[\w./-]+:\d+/.exec(stack)?.[0] ?? '');
}
export function note(fields: Partial<Pick<TurnRow,'kind'|'result'|'fallback'>>) {
  const current = turn.getStore();
  if (current) Object.assign(current.row, fields);
}
export function progressSent() {
  const current = turn.getStore();
  if (current) current.row.firstMs ??= elapsed(current.start);
}
export function toolCalled(name: ToolName) {
  turn.getStore()?.row.tools.push(name);
}
export function groqAttempt() {
  const row = turn.getStore()?.row;
  if (row) row.requests++;
}
export function groqUsage(input?: number, output?: number, cached = 0, estimated = false) {
  const row = turn.getStore()?.row;
  if (!row) return;
  if (input === undefined || output === undefined) {
    row.usage = 'unknown';
    return;
  }
  row.input += input;
  row.output += output;
  row.cached += Math.min(input, cached);
  if (row.usage !== 'unknown') row.usage = estimated ? 'estimated' : 'reported';
}

export async function measureTurn<T>(run: () => Promise<T>): Promise<T> {
  const start = performance.now();
  const row: TurnRow = {
    kind: 'other', requests: 0, input: 0, output: 0, cached: 0, usage: 'none',
    firstMs: null, totalMs: 0, tools: [], result: 'ok', fallback: 'none',
  };
  return turn.run({ start, row }, async () => {
    try {
      return await run();
    } catch (error) {
      row.result = 'interrupted';
      throw error;
    } finally {
      row.totalMs = elapsed(start);
      try {
        const line = JSON.stringify(turnRow.parse(row)) + '\n';
        mkdirSync('.local', { recursive: true });
        appendFileSync(process.env.GENIE_TURN_LOG ?? turnLog, line, { mode: 0o600 });
      } catch {
        // Never fail a committed action or log the underlying error or file path.
        console.warn('Genie turn metrics unavailable.');
      }
    }
  });
}
