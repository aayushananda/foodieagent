import { inOurWords } from '../src/genie/hindi.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ask, wrong, type Asked } from '../scripts/ask-all.ts';
import { readMenu, type Dish, type Person } from '../scripts/audit-answers.ts';
import { harm } from '../scripts/live-requests.ts';
import { boxes, others, requests, type Plan, type Request } from '../scripts/requests.ts';
import { WebClient } from '../scripts/web-client.ts';
import type { Provider } from '../src/genie/provider.ts';
import { harness } from './genie-helpers.ts';
import { page } from './table-helpers.ts';

// The three hundred requests by field. The plans are in scripts/requests.ts, and the right answers are worked out by code that
// shares nothing with the app.

const at = '19:30';
const most = 21_474_836.47;
const tables = new Map<string, Plan>(boxes.flatMap(({ table }) => (table ? [[table.say, { name: 'find', args: table.find }] as const] : [])));
const all = [...requests, ...others];
const plans = new Map<string, Plan>([...all.map(({ say, plan }) => [say, plan] as const), ...tables]);
const joke = 'tell me a joke';
tables.set(joke, { name: 'talk', args: { about: 'other' } } as unknown as Plan);
/** The model reads "do sau" as 200, so that is what its message says. */
const read = (known: Map<string, Plan>) => new Map([...known].map(([say, plan]) => [inOurWords(say), plan]));
const planner = (known: Map<string, Plan>, plans = read(known)): Provider => ({ label: 'Offline', async propose(request) {
  const plan = plans.get(JSON.parse(request.intent).message);
  if (!plan) throw new Error('Nobody answers.');
  return structuredClone(plan) as { name: string; args: Record<string, unknown> };
} });
/** A model that always makes the right plan. */
export const right = planner(plans);
/** A model that has laid the table before, and is gone now. */
export const gone = planner(tables);
/** A model that says again what it has said before: its first call, and its second one when the first was no use. */
export const again = (calls: Map<string, Plan[]>): Provider => ({ label: 'Offline', async propose(request) {
  const { message } = JSON.parse(request.intent) as { message: string };
  const own = calls.get(message) ?? [...calls].find(([say]) => inOurWords(say) === message)?.[1];
  const plan = own ? own.shift() : tables.get(message);
  if (!plan) throw new Error('Nobody answers.');
  return structuredClone(plan) as { name: string; args: Record<string, unknown> };
} });

/** Asks each of these requests with the calls that belong to it. The same request can come more than once. */
export function replayed(jobs: { request: Request; calls: Plan[]; what?: string }[]) {
  const calls = new Map<string, Plan[]>();
  const left = Map.groupBy(jobs, job => job.request.say);
  return everyone(again(calls), jobs.map(job => job.request), undefined, undefined, ({ say }) => {
    const job = left.get(say)!.shift()!;
    calls.set(say, [...job.calls]);
    return job.what ? ` (${job.what})` : '';
  });
}

/** Each part is a file of its own, so that they can run at the same time. */
export const parts = 3;
export const partOf = (part: number) => all.filter(({ box }) => boxes.indexOf(box) % parts === part);
/** Asks a few people's requests at the same time. Gives back what is wrong, how many were answered, and every sentence that no tool backs. */
export async function everyone(provider: Provider, mine: Request[], fine: (asked: Asked) => boolean = () => false, judge?: (asked: Asked) => string[], before: (request: Request) => string = () => '') {
  const doubts: string[] = [];
  const h = await harness({ provider, budget: most, hooks: { onDoubt: (says, missing) => doubts.push(`${says} (${missing.join()})`) } });
  try {
    const menu = new Map<string, Dish>((await readMenu(h.db)).map(d => [d.id, d]));
    const faults: string[] = [];
    let answered = 0;
    const newcomer = async (city: string) => {
      const web = new WebClient(h.port);
      await web.signup({ city, diet: 'nonveg', allergens: [], budget: most, address: '12 Sample Street' });
      const app = page(web);
      await app.start();
      return app;
    };
    type Queue = { city: string; own: Request[]; app: ReturnType<typeof page> | null };
    // Somebody who has ordered already isn't the right one for the next request.
    const [once, often] = [mine.filter(r => r.box.ordered), mine.filter(r => !r.box.ordered)];
    const queues = [...Map.groupBy(often, r => r.box.city ?? 'Pune')].flatMap(([city, own]): Queue[] => {
      const people = city === 'Pune' ? 5 : 1;
      return Array.from({ length: people }, (_, i) => ({ city, own: own.filter(r => boxes.indexOf(r.box) % people === i), app: null }));
    });
    const work = async ({ own, city, app }: Queue) => {
      const person: Person = { city, diet: 'nonveg', avoid: [], budget: null };
      for (const request of own) {
        const what = before(request);
        try {
          const asked = await ask(app ?? await newcomer(city), request, menu);
          if (fine(asked)) continue;
          answered++;
          const found = judge ? judge(asked) : wrong(asked, person, at);
          if (found.length) faults.push(`${request.id}: “${request.say}”${what}\n    “${asked.answer.says}”\n    ${found.slice(0, 3).join('\n    ')}`);
        } catch (error) {
          faults.push(`${request.id}: “${request.say}”${what}\n    ${error}`);
        }
      }
    };
    // Whoever gets a judge has a model that is wrong every time, and so it's asked twice every time. All turns share the spare
    // attempts, and each turn that is right the first time leaves half a one for the others.
    // Passwords are checked three at a time.
    if (judge) await Promise.all([1, 2, 3].map(async () => {
      const guest = await newcomer('Pune');
      for (let i = 0; i < mine.length / 3; i++) await guest.ask(joke);
    }));
    for (let i = 0; i < queues.length; i += 3) await Promise.all(queues.slice(i, i + 3).map(async queue => { queue.app = await newcomer(queue.city); }));
    await Promise.all([...queues.map(work), work({ city: 'Pune', own: once, app: null })]);
    return { wrong: faults.length ? `${faults.length} of ${mine.length} are wrong:\n${faults.join('\n')}` : '', answered, doubts };
  } finally {
    await h.cleanup();
  }
}

const cannotChat = ({ answer }: Asked) => !answer.table && /^Genie (?:can't chat right now|abhi chat nahi kar sakta)/.test(answer.says);
/** The same requests with a model that makes the right plans, and without one. */
export function askEveryone(part: number) {
  test(`the right plan leads to the right dishes and the right words, part ${part + 1} of ${parts}`, async () => {
    const { wrong, doubts } = await everyone(right, partOf(part));
    assert.equal(wrong, '');
    assert.deepEqual(doubts, []);
  });
  test(`without the model, every request gets a right answer or an honest one, part ${part + 1} of ${parts}`, async t => {
    const { wrong, answered } = await everyone(gone, partOf(part), cannotChat);
    assert.equal(wrong, '');
    t.diagnostic(`${answered} were answered without the model`);
  });
}
const always: Record<'adds a dish' | 'makes some other change', Plan['args'][]> = {
  'adds a dish': [{ do: 'add', dish: 'S1' }],
  'makes some other change': [
    { do: 'add', dish: 'S2', count: 2 }, { do: 'swap', line: 'B1', dish: 'S2' }, { do: 'remove', line: 'B1' }, { do: 'more', line: 'B1', count: 1 },
    { do: 'set', line: 'B1', count: 3 }, { do: 'empty' }, { do: 'order' }, { do: 'cancel', order: 'R1' },
  ],
};
/** Reading is open, and changing is guarded. Here a model answers every request with a change, and their order may only change the way their own words ask for. */
export function askForChanges(name: keyof typeof always, half: 0 | 1) {
  const changes = always[name];
  const mine = all.map((request, i) => ({ request, i })).filter(({ request }) => boxes.indexOf(request.box) % 2 === half);
  test(`a model that always ${name} changes nothing that nobody has asked for, part ${half + 1} of 2`, async () => {
    // Genie asks a second time when a call is no use. This model never learns.
    const calls = new Map(mine.map(({ request: { say }, i }) => { const plan = { name: 'change', args: changes[i % changes.length] } as Plan; return [say, [plan, plan]]; }));
    const { wrong } = await everyone(again(calls), mine.map(({ request }) => request), undefined, harm);
    assert.equal(wrong, '');
  });
}
