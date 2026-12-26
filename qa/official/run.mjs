// Runs official tasks on a Twiggy site, one at a time, each with a new person. A task that has a result is never run again.
//   node qa/official/run.mjs --run run1                      all 40 on the live site
//   node qa/official/run.mjs --run try --only 1,19,11        some of them
//   node qa/official/run.mjs --run local --site http://127.0.0.1:3100
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { readPack } from './menu.mjs';
import { possible, taskOf } from './tasks.mjs';
import { more, next } from './user.mjs';
import { judge } from './judge.mjs';
import { commitOf, evaluatorReachesGenie, person } from './site.mjs';
import { open } from './page.mjs';

const { values: { site, run, only, limit, busy } } = parseArgs({ options: {
  site: { type: 'string', default: 'https://twiggy-tn1p.onrender.com' }, run: { type: 'string' }, only: { type: 'string' },
  limit: { type: 'string', default: '300' }, busy: { type: 'string', default: '40' },
} });
if (!/^[a-z0-9-]+$/.test(run ?? '')) throw new Error('Name the run, such as --run run1.');
/** The clock of the site, if ../evaluate.mjs has put it forward. The live site has the real one. */
const ahead = Number(process.env.QA_AHEAD ?? 0);
const pack = readPack();
const ids = only ? only.split(',').map(Number) : pack.tasks.map(t => t.id);
// The answers hold the organisers' words, so they stay on this computer. The report has none of them.
const folder = `.local/official/${run}`;
mkdirSync(folder, { recursive: true });
const file = name => `${folder}/${name}.json`;
const save = (name, data, flag = 'wx') => writeFileSync(file(name), JSON.stringify(data, null, 1) + '\n', { flag });
const said = ms => (ms === null ? 'no answer' : (ms / 1000).toFixed(1) + ' s');

/** When each request to the model was made. The site allows 60 a minute, and this stays far below. A free key needs --busy 0. */
const asked = [];
async function room() {
  while (asked.filter(at => at > Date.now() - 60_000).length > Number(busy)) await sleep(1000);
}

async function play(id) {
  const task = taskOf(pack, id);
  const record = { id, about: task.about, started: new Date().toISOString(), turns: [], stopped: null };
  const who = await person(site, task.profile);
  const page = await open(site, who.cookie);
  try {
    let step = { say: task.text };
    while (step.say) {
      await room();
      const at = new Date(Date.now() + ahead).toISOString();
      const heard = await page.ask(step.say);
      for (let i = 0; i < heard.model; i++) asked.push(Date.now());
      const data = await who.read();
      record.turns.push({ at, say: step.say, yes: !!step.yes, why: step.why ?? 'the words of the task', ...heard, data });
      const can = possible(pack, task, at).fits.length > 0;
      step = record.turns.length > more ? { stop: 'four more messages were sent' }
        : !heard.answered ? { stop: 'no answer' }
        : next({ pack, task, seen: heard.seen, bill: data.bill.lines.map(l => ({ dish_id: l.dish_id, quantity: l.quantity })), orders: data.orders, said: record.turns.map(t => t.say), can, at });
    }
    record.stopped = step.stop;
  } finally {
    page.close();
    await who.leave();
  }
  return { ...record, verdict: judge(pack, task, record) };
}

const before = await commitOf(site);
const about = existsSync(file('run')) ? JSON.parse(readFileSync(file('run'), 'utf8')) : {
  site, started: new Date().toISOString(), before, evaluator: await evaluatorReachesGenie(site, taskOf(pack, 2).profile),
};
if (about.before !== before) throw new Error(`This run began on ${about.before}, and the site is now on ${before}.`);
console.log(`${run} on ${before.slice(0, 7)}, ${ids.length} tasks. Genie takes an evaluator token: ${about.evaluator.reaches ? 'yes' : 'no'}.`);

let spent = ids.filter(id => existsSync(file(id))).flatMap(id => JSON.parse(readFileSync(file(id), 'utf8')).turns).reduce((sum, t) => sum + t.model, 0);
for (const id of ids) {
  if (existsSync(file(id))) continue;
  if (spent + 2 * (more + 1) > Number(limit)) { console.log(`Stopped before task ${id}: ${spent} requests to the model.`); break; }
  let result;
  try { result = await play(id); } catch (error) {
    // Our own mistake or a broken line. It is kept too, and the task may then be run again.
    save(`${id}-broke-${Date.now()}`, { id, at: new Date().toISOString(), error: error.message });
    console.log(`${String(id).padStart(2)}  RUNNER  ${error.message}`);
    continue;
  }
  save(id, result);
  const { turns, verdict } = result;
  spent += turns.reduce((sum, t) => sum + t.model, 0);
  console.log(`${String(id).padStart(2)}  ${verdict.passed ? 'passed' : 'FAILED'}  ${result.about}  | ${turns.length} messages, ${turns.reduce((s, t) => s + t.tools.length, 0)} tool calls, ${turns.map(t => said(t.ms)).join(' + ')}` +
    (verdict.first ? `  | ${verdict.first}` : '') + (verdict.broken.length ? `  | BROKEN: ${verdict.broken.join(', ')}` : ''));
}
const after = await commitOf(site);
save('run', { ...about, after, ended: new Date().toISOString(), requests: spent }, 'w');
const results = ids.filter(id => existsSync(file(id))).map(id => JSON.parse(readFileSync(file(id), 'utf8')).verdict);
console.log(`${results.filter(v => v.passed).length} of ${results.length} passed, ${results.filter(v => v.broken.length).length} with a broken rule. ${spent} requests to the model. Commit before ${before.slice(0, 7)}, after ${after.slice(0, 7)}.`);
process.exit(0);
