import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import type { Hooks } from '../src/genie/client.ts';
import type { Proposal, Provider } from '../src/genie/provider.ts';
import { WebClient } from '../scripts/web-client.ts';
import type { TableDish } from '../web/src/twiggy/convert.ts';
import { follow, open, page, talk } from './table-helpers.ts';

// Plays a conversation on the page's side. Every step has what they say, what the model makes of it, and what has to come of it.

type Say = Awaited<ReturnType<typeof talk>>['say'];
export type Said = Awaited<ReturnType<Say>> & { names: string[]; dishes: TableDish[]; asked: { wants?: string; asked?: string; message?: string; error?: string; last?: object; kept?: object }[] };
/** Without a plan, code has to know it alone. */
export type Step = [text: string, plan: Proposal | Proposal[] | null, says?: string | RegExp, more?: (answer: Said) => void];
export const find = (args: object): Proposal => ({ name: 'find', args: { ...args } });
export const look = (args: object): Proposal => ({ name: 'look', args: { ...args } });
export const change = (args: object): Proposal => ({ name: 'change', args: { ...args } });
export const say = (args: object): Proposal => ({ name: 'talk', args: { ...args } });
export const answer = (args: object): Proposal => ({ name: 'answer', args: { ...args } });
export const yes = answer({ is: 'yes' });

type App = ReturnType<typeof page>;
type Options = { budget?: number; off?: boolean; diet?: string; allergens?: string[]; city?: string; hooks?: Hooks; at?: string; before?: (app: App) => Promise<unknown> };
/** One server is enough for a whole test. Every conversation has an account of its own there. */
const servers = new WeakMap<TestContext, Promise<{ port: number; answers: (provider: Provider, hooks?: Hooks, at?: string) => void }>>();
function serverOf(t: TestContext) {
  let server = servers.get(t);
  if (!server) {
    let now: Provider | undefined;
    let theirs: Hooks | undefined;
    let clock: string | undefined;
    const provider: Provider = { label: 'Offline', get off() { return now?.off; }, propose: (request, owner) => now!.propose(request, owner) };
    const hooks: Hooks = { onSearch: args => theirs?.onSearch?.(args), onFault: error => theirs?.onFault?.(error) };
    servers.set(t, server = open(t, { provider, hooks, clock: () => new Date(clock ?? '2026-12-21T19:30:00+05:30') }).then(({ port }) => ({ port, answers: (next, hooks, at) => { [now, theirs, clock] = [next, hooks, at]; } })));
  }
  return server;
}
export async function play(t: TestContext, steps: Step[], { budget = 21_474_836.47, off = false, diet = 'nonveg', allergens = [], city = 'Pune', hooks, at, before }: Options = {}) {
  let plans: Proposal[] = [];
  let asked: Said['asked'] = [];
  const { port, answers } = await serverOf(t);
  const provider: Provider = { label: 'Offline', off, async propose({ intent }) {
    const plan = plans.shift();
    asked.push(JSON.parse(intent));
    assert.ok(plan, 'nobody has to ask the model here: ' + intent);
    return plan;
  } };
  // What has happened before the conversation was on the evening before, when the kitchens are open.
  answers(provider, hooks);
  const web = new WebClient(port);
  await web.signup({ diet, allergens, budget, address: '12 Sample Street', city });
  const app = page(web);
  await app.start();
  await before?.(app);
  answers(provider, hooks, at);
  const { say: ask, now } = follow(app);
  for (const [text, plan, says, more] of steps) {
    plans = plan === null ? [] : [plan].flat();
    asked = [];
    const said = await ask(text);
    if (typeof says === 'string') assert.equal(said.says, says, text);
    else if (says) assert.match(said.says, says, `${text} → ${said.says}`);
    more?.({ ...said, names: now().dishes.map(dish => dish.name), dishes: now().dishes, asked });
  }
}
