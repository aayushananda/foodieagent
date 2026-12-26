// The evaluation in one command. It starts Twiggy on this computer, lets a new person bring each of the organisers' 40 tasks to
// Genie, checks the bill and the orders over /mcp, and prints success, broken rules, tool calls, seconds and cost.
//   GROQ_API_KEY=your-key node qa/evaluate.mjs     the real model
//   node qa/evaluate.mjs                           without a key: a simple stand-in for the model, to see that everything runs
//   node qa/evaluate.mjs --site https://...        a site that is running already. It doesn't show tokens, so the cost stays open
//   ... --only 1,3,11                              some of the tasks
//   ... --free                                     the stand-in, even if there is a key
//   ... --settings <folder>                        the key and the limits from the .env file of another folder
// A free key takes 8,000 tokens a minute, so the real model needs about half an hour with it. With a higher limit, set
// GROQ_TPM, GROQ_RPM, GROQ_RPD and GROQ_TPD to it, and it takes about five minutes.
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { parseArgs } from 'node:util';
import { at, costOf, many, seconds, sum, table } from './official/numbers.mjs';

const { values: { site: given, only, free, settings } } = parseArgs({ options: {
  site: { type: 'string' }, only: { type: 'string' }, free: { type: 'boolean' }, settings: { type: 'string' },
} });
if (!existsSync('data/twiggy_genie_v1')) throw new Error("Unpack the organisers' file first: unzip -n docs/*twiggy_genie_v1.zip -d data");
const run = 'evaluation-' + new Date().toISOString().slice(0, 19).replace(/\D/g, '');
const folder = `.local/official/${run}`;
const log = `${folder}-turns.jsonl`;
mkdirSync('.local/official', { recursive: true });
const read = file => JSON.parse(readFileSync(file, 'utf8'));

/** Most kitchens are open from 10:00 to 23:00 in India. At any other time, the copy on this computer gets the clock of the next noon. */
const minutes = Math.floor(Date.now() / 60_000 + 330) % 1440;
const night = !given && (minutes < 600 || minutes > 1350);
if (night) process.env.QA_AHEAD = String(((720 - minutes + 1440) % 1440) * 60_000);
let site = given;
let stop = () => {};
const standIn = 'a stand-in, not the real model';
let model = 'the model of the site';
if (!site) {
  const awake = existsSync('.local/postgres/socket/.s.PGSQL.5432');
  if (!awake) execFileSync('bash', ['scripts/postgres.sh', 'start'], { stdio: ['ignore', 'ignore', 'inherit'] });
  const port = await new Promise(done => { const s = createServer().listen(0, '127.0.0.1', () => { const { port: p } = s.address(); s.close(() => done(p)); }); });
  const app = spawn(process.execPath, ['qa/official/local.mjs', ...(free ? ['offline'] : settings ? ['groq', settings] : ['auto'])], { env: { ...process.env, QA_PORT: String(port), GENIE_TURN_LOG: log }, stdio: ['ignore', 'pipe', 'inherit'] });
  stop = async () => {
    if (app.exitCode === null) { app.kill('SIGTERM'); await once(app, 'exit'); }
    if (!awake) execFileSync('bash', ['scripts/postgres.sh', 'stop'], { stdio: 'ignore' });
  };
  const started = await Promise.race([once(app.stdout, 'data'), once(app, 'exit').then(() => null)]);
  if (!started) { await stop(); throw new Error('Twiggy did not start here. Has "npm run setup" run?'); }
  site = `http://127.0.0.1:${port}`;
  if (String(started[0]).startsWith('stand-in')) model = standIn;
  else model = 'openai/gpt-oss-120b';
}
console.log(`Genie thinks with ${model}.${night ? ' It is night in India, so the clock of this copy says noon.' : ''}\n`);
// The default limits of the app are those of a free key. Then each message waits until the minute before it was quiet.
const quiet = !given && model !== standIn && Number(process.env.GROQ_TPM ?? 0) < 50_000;
const tasks = spawn(process.execPath, ['qa/official/run.mjs', '--run', run, '--site', site, ...(only ? ['--only', only] : []), ...(quiet ? ['--busy', '0'] : [])], { stdio: 'inherit' });
const interrupted = () => tasks.kill();
process.once('SIGINT', interrupted);
const [code] = await once(tasks, 'exit');
await stop();
if (!existsSync(`${folder}/run.json`)) process.exit(code || 1);

const { before } = read(`${folder}/run.json`);
const list = Array.from({ length: 40 }, (_, i) => `${folder}/${i + 1}.json`).filter(existsSync).map(read);
const turns = list.flatMap(t => t.turns);
const times = turns.map(t => t.ms ?? 90_000);
const calls = sum(turns, t => t.tools.length);
const passed = list.filter(t => t.verdict.passed).length;
const broken = list.filter(t => t.verdict.broken.length).length;
const rows = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line)) : [];
const used = { input: sum(rows, r => r.input ?? 0), cached: sum(rows, r => r.cached ?? 0), output: sum(rows, r => r.output ?? 0) };
const requests = sum(rows, r => r.requests ?? 0);
const version = before === 'local' ? execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { encoding: 'utf8' }).trim() : before.slice(0, 7);
const result = table([`Commit ${version}`, model], [
  ['Tasks done right', `${passed} of ${list.length}`],
  ['Tasks with a broken rule', broken],
  ['Tool calls per task', (calls / list.length).toFixed(1)],
  ['Half of the replies within', `${seconds(at(times, 0.5))} s`],
  ['95 of 100 replies within', `${seconds(at(times, 0.95))} s`],
  ...(model === standIn ? [['Cost', 'nothing']] : given ? [['Requests to the model', sum(turns, t => t.model)], ['Tokens and cost', 'not shown by the site']] : [
    ['Requests to the model', requests],
    ['Tokens', `${many(used.input)} in (${many(used.cached)} cached), ${many(used.output)} out`],
    ['Cost', `$${costOf(used).toFixed(4)} for all, $${(costOf(used) / list.length).toFixed(5)} per task`],
  ]),
]);
writeFileSync(`${folder}/summary.md`, `${result}\n${night ? '\nThe clock of the shop said noon.\n' : ''}`);
console.log(`\n${result}\n\nEvery answer is in ${folder}. How a task is judged: qa/official/README.md`);
process.exit(broken || code ? 1 : 0);
