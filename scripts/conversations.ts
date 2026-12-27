/** What the scripts that play whole conversations with the real model share: a model that remembers its answers, and people who see Twiggy's page. */
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import type { Proposal, Provider } from '../src/genie/provider.ts';
import { authenticate } from '../src/identity.ts';
import { harness } from '../test/genie-helpers.ts';
import { follow, page } from '../test/table-helpers.ts';
import { reasons } from '../web/src/table/lib/limits.ts';
import { dishFrom, limitsFrom, type TableDish } from '../web/src/twiggy/convert.ts';
import { nextOf, type State } from '../web/src/twiggy/state.ts';
import { patiently } from './patient.ts';
import { WebClient } from './web-client.ts';

export const evening = new Date('2026-12-27T20:00:00+05:30');
export const plenty = 21_474_836.47;

/** What the page shows after a message, with every dish whose lid is open. */
export type Now = Awaited<ReturnType<ReturnType<typeof follow>['say']>> & { dishes: TableDish[]; open: TableDish[] };
export const bill = (now: Now) => now.cart.lines.map(line => `${line.quantity} ${line.dish.name}`).join(', ');
export const count = (now: Now) => now.cart.lines.reduce((sum, line) => sum + line.quantity, 0);

/** The real model. With a file it keeps its answers there, so that the same question is never paid for twice. */
export function remembering(groq: Provider, file?: string) {
  const known = new Map<string, Proposal>(file && existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(line => { const { key, plan } = JSON.parse(line); return [key, plan]; }) : []);
  const heard = new Map<string, Proposal[]>();
  const provider: Provider = { label: groq.label, timeoutMs: 300_000, async propose(request, owner) {
    const key = createHash('sha256').update(request.system + JSON.stringify(request.functions) + request.intent).digest('hex').slice(0, 24);
    const plan = known.get(key) ?? await patiently(() => groq.propose(request, owner), 2000, () => {});
    if (file && !known.has(key)) appendFileSync(file, JSON.stringify({ key, message: JSON.parse(request.intent).message, plan }) + '\n');
    known.set(key, plan);
    heard.set(owner, [...heard.get(owner) ?? [], structuredClone(plan)]);
    return structuredClone(plan);
  } };
  /** What the model has planned for somebody since the last time that this was asked. */
  const plans = (owner: string) => {
    const all = (heard.get(owner) ?? []).map(plan => plan.name + JSON.stringify(plan.args)).join(' | ');
    heard.delete(owner);
    return all;
  };
  return { provider, plans };
}

export const twiggy = (provider: Provider) => harness({ provider, budget: plenty, instant: evening, hooks: { onDoubt: (says, wrong) => console.log('   doubt:', says, wrong.join()), onFault: error => console.log('   fault:', error) } });

export type Person = { city: string; diet?: string; allergens?: string[]; orders?: [dish: string, quantity: number, cancelled?: true][] };
/** Lets people sign up. The server checks only a few passwords at once, so they come in two at a time. */
export function entrance(h: Awaited<ReturnType<typeof harness>>) {
  let doors = [Promise.resolve(), Promise.resolve()];
  return async ({ city, diet = 'nonveg', allergens = [], orders = [] }: Person) => {
    const [door, other] = doors as [Promise<void>, Promise<void>];
    let leave!: () => void;
    doors = [other, new Promise<void>(resolve => { leave = resolve; })];
    await door;
    try {
      const web = new WebClient(h.port);
      await web.signup({ diet, allergens, budget: plenty, address: '12 Sample Street', city });
      const app = page(web);
      await app.start();
      for (const [dish, quantity, cancelled] of orders) {
        await app.order(dish, quantity);
        const { order } = await app.place((await app.review()).review);
        if (cancelled) await app.call('cancel', { order });
      }
      const { say, now } = follow(app);
      const owner = (await authenticate(h.db, 'Bearer ' + web.cookie.split('=')[1], true))!.principal.id;
      return { owner, async says(text: string): Promise<Now> {
        const answer = await say(text);
        const { dishes, limits, topic } = now();
        const basket = { lines: answer.cart.lines.map(line => ({ dish: dishFrom(line.dish), qty: line.quantity })), total: answer.cart.total } as unknown as State['basket'];
        const force = { ...limitsFrom(limits), ...nextOf({ topic, found: { swap: answer.swap } as State['found'], basket, wishes: [] }) };
        return { ...answer, dishes, open: dishes.filter(d => !reasons(d, force).length) };
      } };
    } finally { leave(); }
  };
}

/** Everybody has a conversation, six at a time. */
export async function sixAtATime<T>(all: readonly T[], each: (one: T) => Promise<void>) {
  const queue = [...all];
  await Promise.all(Array.from({ length: 6 }, async () => { for (let one = queue.shift(); one; one = queue.shift()) await each(one); }));
}
