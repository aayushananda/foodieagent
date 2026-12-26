// Fills the tables of the report from the stored results, with every run side by side. The text around them is written by hand.
//   node qa/official/report.mjs
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const report = 'docs/evaluation/2026-12-26-official-tasks.md';
const read = file => JSON.parse(readFileSync(file, 'utf8'));
const ids = Array.from({ length: 40 }, (_, i) => i + 1);
const sum = (list, of) => list.reduce((total, x) => total + of(x), 0);
const seconds = ms => (ms / 1000).toFixed(1);
const clock = at => new Date(at).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false });
const many = n => Math.round(n).toLocaleString('en-US');
/** The value that this share of all values doesn't exceed. */
const at = (list, share) => [...list].sort((a, b) => a - b)[Math.ceil(share * list.length) - 1];

const runs = ['run1', 'run2'].flatMap(name => {
  const folder = `.local/official/${name}`;
  if (!existsSync(`${folder}/run.json`)) return [];
  const tasks = new Map(ids.flatMap(id => {
    if (!existsSync(`${folder}/${id}.json`)) return [];
    const { about, turns, verdict } = read(`${folder}/${id}.json`);
    const counted = `${folder}-tokens/${id}.json`;
    return [[id, { about, turns, ...verdict, tools: sum(turns, t => t.tools.length), model: sum(turns, t => t.model), tokens: existsSync(counted) ? read(counted) : null }]];
  }));
  return [{ name, title: `Run ${name.at(-1)}`, ...read(`${folder}/run.json`), tasks, list: [...tasks.values()] }];
});
const table = (head, rows) => [head, head.map(() => '---'), ...rows].map(row => `| ${row.join(' | ')} |`).join('\n');
const every = of => runs.map(run => of(run));
const counted = run => run.list.every(t => t.tokens);
const tokens = (run, of) => (counted(run) ? of(run.list.map(t => t.tokens)) : 'not measured yet');

const times = run => run.list.flatMap(t => t.turns.map(turn => turn.ms ?? 90_000));
const parts = {
  numbers: table(['', ...every(r => r.title)], [
    ['Commit, before and after', ...every(r => (r.before === r.after ? `\`${r.before.slice(0, 7)}\`` : `\`${r.before.slice(0, 7)}\`, then \`${r.after.slice(0, 7)}\``))],
    ['Time in India', ...every(r => `${clock(r.started)} to ${clock(r.ended)}`)],
    ['**Passed**', ...every(r => `**${r.list.filter(t => t.passed).length} of ${r.list.length}**`)],
    ['**Tasks with a broken rule**', ...every(r => `**${r.list.filter(t => t.broken.length).length}**`)],
    ['Messages', ...every(r => sum(r.list, t => t.turns.length))],
    ['Tool calls', ...every(r => `${sum(r.list, t => t.tools)}, or ${(sum(r.list, t => t.tools) / r.list.length).toFixed(1)} per task`)],
    ['Requests to the model', ...every(r => sum(r.list, t => t.model))],
    ['Messages that needed no model', ...every(r => sum(r.list, t => t.turns.filter(turn => !turn.model).length))],
    ['Half of the replies within', ...every(r => `${seconds(at(times(r), 0.5))} s`)],
    ['95 of 100 replies within', ...every(r => `${seconds(at(times(r), 0.95))} s`)],
    ['Slowest reply', ...every(r => `${seconds(Math.max(...times(r)))} s`)],
    ['Tokens in, and how many of them were cached', ...every(r => tokens(r, all => `${many(sum(all, t => t.input))}, ${many(sum(all, t => t.cached))}`))],
    ['Tokens out', ...every(r => tokens(r, all => many(sum(all, t => t.output))))],
    ['Cost of all tasks', ...every(r => tokens(r, all => `$${sum(all, t => t.usd).toFixed(4)}`))],
  ]),
  tasks: table(['Task', 'What it is about', ...runs.flatMap(r => [r.title, 'Tool calls', 'Seconds per reply'])], ids.map(id => [
    id, runs.map(r => r.tasks.get(id)?.about).find(Boolean),
    ...runs.flatMap(r => {
      const t = r.tasks.get(id);
      return t ? [t.passed ? 'passed' : '**failed**', t.tools, t.turns.map(turn => (turn.ms === null ? 'none' : seconds(turn.ms))).join(' + ')] : ['not run', '', ''];
    }),
  ])),
  ...Object.fromEntries(runs.map(r => [r.name, table(['Task', 'First thing that went wrong', 'Rules broken', 'Messages', 'Requests to the model', 'Tokens in', 'Tokens out', 'Cost'], [...r.tasks].map(([id, t]) => [
    id, t.first ?? 'nothing', t.broken.join(', ') || 'none', t.turns.length, t.model,
    ...(t.tokens ? [many(t.tokens.input), many(t.tokens.output), t.tokens.usd ? `$${t.tokens.usd.toFixed(5)}` : '$0'] : ['', '', '']),
  ]))])),
};
let text = readFileSync(report, 'utf8');
for (const [name, content] of Object.entries(parts)) {
  const place = new RegExp(`(<!-- ${name} -->\\n)[\\s\\S]*?(<!-- /${name} -->)`);
  if (!place.test(text)) throw new Error(`The report has no place for ${name}.`);
  text = text.replace(place, (_, from, to) => `${from}\n${content}\n\n${to}`);
}
writeFileSync(report, text);
console.log(parts.numbers);
for (const r of runs) console.log(`${r.title}: the page shows ${sum(r.list, t => t.tools)} tool calls. The app's own log on this computer counts ${counted(r) ? sum(r.list, t => sum(t.tokens.turns, x => x.tools)) : '?'}.`);
