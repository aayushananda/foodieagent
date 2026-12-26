// Measures tokens and cost. The live site doesn't show them, so this sends the messages of a run again, word for word and in the
// same order, to the same commit on this computer with the same model, and reads what the app itself writes down for each message.
//   node qa/official/tokens.mjs --run run1 --log <the app's turn log> [--site http://127.0.0.1:3151]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { readPack } from './menu.mjs';
import { taskOf } from './tasks.mjs';
import { person } from './site.mjs';
import { open } from './page.mjs';

const { values: { run, log, site, only } } = parseArgs({ options: {
  run: { type: 'string' }, log: { type: 'string' }, site: { type: 'string', default: 'http://127.0.0.1:3151' }, only: { type: 'string' },
} });
/** Groq's price for openai/gpt-oss-120b on 26 December 2026, in dollars for a million tokens. */
export const price = { input: 0.33, cached: 0.17, output: 0.71 };
export const costOf = t => ((t.input - t.cached) * price.input + t.cached * price.cached + t.output * price.output) / 1e6;

const pack = readPack();
const folder = `.local/official/${run}-tokens`;
mkdirSync(folder, { recursive: true });
const rows = () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line)) : []);
const asked = [];
for (const id of only ? only.split(',').map(Number) : pack.tasks.map(t => t.id)) {
  const from = `.local/official/${run}/${id}.json`;
  const to = `${folder}/${id}.json`;
  if (!existsSync(from) || existsSync(to)) continue;
  const task = taskOf(pack, id);
  const who = await person(site, task.profile);
  const page = await open(site, who.cookie);
  const turns = [];
  for (const { say } of JSON.parse(readFileSync(from, 'utf8')).turns) {
    while (asked.filter(at => at > Date.now() - 60_000).length > 30) await sleep(1000);
    const before = rows().length;
    const heard = await page.ask(say);
    for (let tries = 0; rows().length === before && tries < 50; tries++) await sleep(20);
    const [row] = rows().slice(before);
    if (!row) throw new Error(`The app wrote nothing down for task ${id}.`);
    for (let i = 0; i < row.requests; i++) asked.push(Date.now());
    turns.push({ requests: row.requests, input: row.input, cached: row.cached, output: row.output, usage: row.usage, tools: row.tools.length, shown: heard.tools.length, model: heard.model });
  }
  page.close();
  await who.leave();
  const sum = key => turns.reduce((total, t) => total + t[key], 0);
  const total = { requests: sum('requests'), input: sum('input'), cached: sum('cached'), output: sum('output') };
  writeFileSync(to, JSON.stringify({ id, turns, ...total, usd: costOf(total) }, null, 1) + '\n', { flag: 'wx' });
  console.log(`${String(id).padStart(2)}  ${total.requests} requests, ${total.input} tokens in (${total.cached} cached), ${total.output} out, $${costOf(total).toFixed(5)}`);
}
process.exit(0);
