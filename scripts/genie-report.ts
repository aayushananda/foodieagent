// node scripts/genie-report.ts [path to JSONL or - for stdin]
// Price settings use USD per million tokens. Override with the matching environment names.
import { readFileSync } from 'node:fs';
import { turnLog, turnRow, type TurnRow } from '../src/genie/metrics.ts';
import settings from '../src/genie/settings.json' with { type: 'json' };

function rate(key: keyof typeof settings.usdPerMillion) {
  const value = Number(process.env[key] ?? settings.usdPerMillion[key]);
  if (!Number.isFinite(value) || value < 0) throw new Error('Invalid price setting for ' + key);
  return value;
}

function median(values: number[]) {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  if (!sorted.length) return null;
  const value = sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
  return +value.toFixed(3);
}
function counts(values: string[]) {
  return [...new Set(values)].map(key => key + ' × ' + values.filter(v => v === key).length).join(', ');
}
export function summarize(rows: TurnRow[]) {
  const sum = (key: 'input' | 'output' | 'cached' | 'requests' | 'totalMs') =>
    rows.reduce((n, row) => n + row[key], 0);
  const times = rows.map(r => r.totalMs);
  const first = rows.flatMap(r => r.firstMs === null ? [] : [r.firstMs]);
  const usd = ((sum('input') - sum('cached')) * rate('GROQ_INPUT_USD') +
    sum('cached') * rate('GROQ_CACHED_USD') + sum('output') * rate('GROQ_OUTPUT_USD')) / 1e6;
  return {
    turns: rows.length, requests: sum('requests'), input: sum('input'), output: sum('output'),
    totalMs: +sum('totalMs').toFixed(2), medianMs: median(times), slowestMs: times.reduce((max, ms) => Math.max(max, ms), 0),
    firstMedianMs: median(first), firstSlowestMs: first.length ? first.reduce((max, ms) => Math.max(max, ms)) : null,
    listUSD: +usd.toFixed(8), unknownUsage: rows.filter(r => r.usage === 'unknown').length,
  };
}

export function report(path: string) {
  const lines = readFileSync(path === '-' ? 0 : path, 'utf8').split(/\r?\n/).filter(Boolean);
  const rows = lines.map((line, index) => {
    try { return turnRow.parse(JSON.parse(line)); }
    catch { throw new Error('Invalid Genie metric on line ' + (index + 1)); }
  });
  const groups = Object.entries(Object.groupBy(rows, row => row.kind));
  console.table([...groups.map(([kind, group]) => ({ kind, ...summarize(group) })),
    { kind: 'TOTAL', ...summarize(rows) }]);
  console.table(groups.map(([kind, group]) => ({
    kind, tools: counts(group.flatMap(r => r.tools)), results: counts(group.map(r => r.result)),
    fallback: counts(group.map(r => r.fallback)),
  })));
  console.log('Usage', counts(rows.map(row => row.usage)));
  console.log('listUSD estimates equivalent paid usage. Free and offline calls cost $0. Missing usage is excluded.');
  return rows;
}
if (import.meta.main) report(process.argv[2] ?? process.env.GENIE_TURN_LOG ?? turnLog);
