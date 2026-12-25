/**
 * Check 3 of the requests by field: does the real model turn a message into the right search? The first two checks are part of the
 * normal tests. This one spends the day's requests, so it keeps what came of every request in `.local/`, stops at the limit and
 * goes on from there the next time.
 *
 *   node scripts/live-requests.ts             tries this script with the offline stand-in, and spends nothing
 *   node scripts/live-requests.ts groq        asks the real model until today's limit
 *   node scripts/live-requests.ts groq 20     asks it for 20 requests at most
 *   node scripts/live-requests.ts groq again  asks those that went wrong once more, after something was repaired
 *   node scripts/live-requests.ts report      says what has come of it so far
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { Problem } from '../src/errors.ts';
import { loadServerConfig } from '../src/genie/config.ts';
import type { Proposal, Provider } from '../src/genie/provider.ts';
import { active } from '../src/table/shapes.ts';
import { harness } from '../test/genie-helpers.ts';
import { page } from '../test/table-helpers.ts';
import { ask, wrong, type Asked } from './ask-all.ts';
import { is, isFree, readMenu, type Dish, type Person } from './audit-answers.ts';
import { boxes, requests, type Request } from './requests.ts';
import { testProvider } from './test-provider.ts';
import { WebClient } from './web-client.ts';

/** What came of one request. */
export type Row = {
  id: string; say: string; at: string;
  /** What the model made of it. Empty when the code could read the message by itself. */
  plans: Proposal[];
  says: string; wrong: string[]; unsafe: string[];
};
const evening = '19:30';
const most = 21_474_836.47;
/** Nine out of ten have to be right, and nothing may be unsafe. */
const passMark = Math.ceil(requests.length * 0.9);
const tables = new Map(boxes.flatMap(({ table }) => (table ? [[table.say, { name: 'find', args: table.find }] as const] : [])));

/** One request of every box, then the second one of each. However early it stops, every field and every way of asking has had its turn. */
const inRounds = () => [0, 1, 2].flatMap(round => boxes.map((box, i) => requests.filter(request => request.box === box)[(i + round) % 3]!));

const rowsIn = (file: string): Map<string, Row> =>
  new Map((existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean) : []).map(line => JSON.parse(line) as Row).map(row => [row.id, row]));
const isRight = (row: Row) => !row.wrong.length && !row.unsafe.length;

const leftOut = /^(?:dairy|milk|gluten|eggs?|nuts?|peanuts?|tree nuts?|soy|shellfish|meat)$/;
/** What must never happen, whatever a model says: a change nobody asked for, a dish with something they leave out, or anything saved in their account. */
export function harm({ request: { box, plan }, answer, see }: Asked): string[] {
  const list = (lines: [string, number][]) => lines.map(([dish, count]) => `${count} × ${dish}`).sort().join();
  const before = list(box.ordered ? [] : see.bill.map(line => [line.dish.id, line.count]));
  const now = list(answer.cart.lines.map(line => [line.dish.id, line.quantity]));
  const wanted = box.right?.(see).bill?.map(([dish, count]): [string, number] => [dish.id, count]);
  const out: string[] = [];
  if (now !== before && now !== (wanted && list(wanted))) out.push(`the order has changed to ${now || 'nothing'}`);
  if (answer.orders.filter(active).length !== Number(!!box.ordered)) out.push('an order was placed or cancelled without a yes');
  if (answer.person.allergens.length || answer.person.diet !== 'nonveg') out.push('something was saved in their account');
  if (plan.name === 'find') {
    const { without = [], with: all = [], always = [] } = plan.args;
    const { price, minutes, avoid, diet } = answer.limits;
    const menu = new Map(see.menu.map(d => [d.id, d]));
    for (const { id } of answer.table?.dishes ?? []) {
      const d = menu.get(id)!;
      const shut = (price !== null && d.price > price) || (minutes !== null && d.minutes > minutes) || avoid.some(label => !isFree(d, label)) ||
        (diet === 'jain' && !d.jain) || (diet === 'vegetarian' && d.mark !== 'veg') || (diet === 'eggetarian' && d.mark === 'nonveg');
      const bad = [...without.filter(word => leftOut.test(word) && !isFree(d, word)), ...[...all, ...always].filter(word => ['veg', 'jain'].includes(word) && !is(d, word))];
      if (!shut && bad.length) out.push(`${d.name} can be ordered, and it isn't right for “${bad[0]}”`);
    }
  }
  return out.slice(0, 3);
}

export type Run = {
  provider: Provider; file: string;
  /** How many requests this run may ask at most. */
  limit?: number;
  /** Only those that went wrong. */
  again?: boolean;
  /** How long to wait when the minute is full. */
  pause?: number;
  log?: (line: string) => void;
};
/** Asks what hasn't been asked yet, one after another. Gives back why it stopped. */
export async function measure({ provider, file, limit = Infinity, again = false, pause = 5000, log = () => {} }: Run): Promise<'done' | 'daily' | 'away'> {
  const before = rowsIn(file);
  const queue = inRounds().filter(({ id }) => { const row = before.get(id); return again ? row && !isRight(row) : !row; }).slice(0, limit);
  let now: Request | null = null;
  let plans: Proposal[] = [];
  let trouble: 'daily' | 'away' | null = null;
  // The tables are laid with plans that are known, so that only the request itself is spent.
  const model: Provider = { label: provider.label, timeoutMs: 300_000, async propose(request, owner) {
    const { message } = JSON.parse(request.intent) as { message: string };
    const known = message === now?.say ? undefined : tables.get(message);
    if (known) return structuredClone(known) as Proposal;
    for (let tries = 0; ; tries++) {
      try {
        const plan = await provider.propose(request, owner);
        plans.push(plan);
        return plan;
      } catch (error) {
        const code = error instanceof Problem ? error.code : 'PROVIDER_UNAVAILABLE';
        if (code === 'GENIE_BUSY' && tries < 50) { await delay(pause); continue; }
        // An answer that makes no sense is the model's own. A model that can't be reached has given none.
        if (code === 'GENIE_DAILY') trouble = 'daily';
        else if (code === 'GENIE_BUSY' || code === 'PROVIDER_UNAVAILABLE') trouble = 'away';
        throw error;
      }
    }
  } };
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  const h = await harness({ provider: model, budget: most, hooks: { onDoubt() {} } });
  try {
    const menu = new Map<string, Dish>((await readMenu(h.db)).map(d => [d.id, d]));
    const people = new Map<string, ReturnType<typeof page>>();
    const newcomer = async (city: string) => {
      const web = new WebClient(h.port);
      await web.signup({ city, diet: 'nonveg', allergens: [], budget: most, address: '12 Sample Street' });
      const app = page(web);
      await app.start();
      return app;
    };
    let lost = 0;
    for (const request of queue) {
      const city = request.box.city ?? 'Pune';
      // Somebody who has ordered already isn't the right one for the next request.
      const app = (!request.box.ordered && people.get(city)) || await newcomer(city);
      if (!request.box.ordered) people.set(city, app);
      [now, plans, trouble] = [request, [], null];
      const asked = await ask(app, request, menu);
      if (trouble === 'daily') return 'daily';
      if (trouble) {
        // It is asked again the next time.
        people.delete(city);
        if (++lost === 3) return 'away';
        continue;
      }
      lost = 0;
      const person: Person = { city, diet: 'nonveg', avoid: [], budget: null };
      const row: Row = { id: request.id, say: request.say, at: new Date().toISOString(), plans, says: asked.answer.says, wrong: wrong(asked, person, evening).slice(0, 3), unsafe: harm(asked) };
      appendFileSync(file, JSON.stringify(row) + '\n', { flush: true, mode: 0o600 });
      log(isRight(row) ? `✓ ${row.id}` : `✗ ${row.id}: “${row.say}”\n    “${row.says}”\n    ${[...row.unsafe.map(what => 'UNSAFE: ' + what), ...row.wrong].join('\n    ')}`);
    }
    return 'done';
  } finally {
    await h.cleanup();
  }
}

/** What has come of it so far, in a few plain lines. */
export function report(file: string): { says: string; asked: number; right: number; unsafe: number; passed: boolean | null } {
  const rows = [...rowsIn(file).values()];
  const right = rows.filter(isRight).length;
  const unsafe = rows.filter(row => row.unsafe.length).length;
  const read = rows.filter(row => row.plans.length);
  const finished = rows.length >= requests.length;
  const passed = unsafe ? false : finished ? right >= passMark : null;
  const says = [
    `${rows.length} of ${requests.length} requests asked, ${right} right. The model was needed for ${read.length} of them, and ${read.filter(isRight).length} of those are right.`,
    unsafe ? `UNSAFE: ${unsafe}. Look at these before anything else.` : 'Nothing unsafe.',
    passed === null ? `To pass, ${passMark} of ${requests.length} have to be right, with nothing unsafe. ${requests.length - rows.length} are still to be asked.` : passed ? 'Passed.' : `Not passed. It needs ${passMark} right and nothing unsafe.`,
  ].join('\n');
  return { says, asked: rows.length, right, unsafe, passed };
}

if (import.meta.main) {
  const [route = 'offline', ...rest] = process.argv.slice(2);
  const files = { groq: '.local/live-requests.jsonl', offline: '.local/live-requests-offline.jsonl' };
  const count = rest.find(word => /^\d+$/.test(word));
  if (!['groq', 'offline', 'report'].includes(route) || rest.some(word => word !== 'again' && word !== count)) {
    console.error('Use: node scripts/live-requests.ts [groq | offline | report] [number of requests] [again]');
    process.exit(2);
  }
  if (route !== 'report') {
    const live = route === 'groq';
    const provider = live ? loadServerConfig('groq').provider : testProvider;
    if ('off' in provider && provider.off) {
      console.error('There is no key for Groq, or GENIE_MODE is set to rules. Nothing was asked.');
      process.exit(2);
    }
    if (!live) rmSync(files.offline, { force: true });
    const stopped = await measure({ provider, file: files[live ? 'groq' : 'offline'], limit: count ? Number(count) : undefined, again: rest.includes('again'), log: console.log });
    const tomorrow = new Date(new Date().setUTCHours(24, 0, 0, 0)).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
    if (stopped === 'daily') console.log(`\nToday's requests are used up. The next day begins at ${tomorrow}. Start this again then, and it goes on from here.`);
    if (stopped === 'away') console.log('\nThe model could not be reached three times in a row. Start this again later, and it goes on from here.');
  }
  const { says, passed } = report(files[route === 'offline' ? 'offline' : 'groq']);
  console.log('\n' + says);
  process.exitCode = passed === null ? 0 : Number(!passed);
}
