import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { WebClient } from '../scripts/web-client.ts';
import type { Answer } from '../src/table/ask.ts';
import type { Laid } from '../src/table/lay.ts';
import type { Limits, Plate, Receipt, Standing, Talk, Tray } from '../src/table/shapes.ts';
import { NONE } from '../web/src/table/lib/limits.ts';
import { limitsFrom, type TableDish } from '../web/src/twiggy/convert.ts';
import { foundFrom } from '../web/src/twiggy/state.ts';
import { harness } from './genie-helpers.ts';

export const evening = Date.parse('2026-12-21T19:30:00+05:30');
export const nothing: Limits = { price: null, minutes: null, taste: null, diet: 'any', avoid: [] };
export type Refused = { refused: { code: string; conflicting_allergens?: string[]; total_inr?: number; opens_at?: string | null } };
export type Me = Standing & { talk: Talk };
export type Review = Tray & { review: string; lasts: number };
export type Placed = { order: string; orders: Receipt[]; again?: { challenge: string; total: number } };

// Plays the page's part: it remembers what was last said and sends it along, as the real one does.
export function page(web: WebClient) {
  let seen = 0;
  const call = async <T>(path: string, data?: object): Promise<T> => {
    const res = await web.request('table/' + path, data);
    assert.equal(res.status, 200, path + ' answered ' + res.status);
    return res.json() as Promise<T>;
  };
  const start = async () => {
    const { me, allergens } = await call<{ me: Me | null; allergens: string[] }>('start');
    if (me) seen = me.talk.version;
    return { me: me!, allergens };
  };
  return {
    call, start,
    search: (limits: Partial<Limits> = {}, more: object = {}) => call<Laid>('search', { limits: { ...nothing, ...limits }, topic: {}, ...more }),
    order: (dish: string, quantity: number, more: object = {}) =>
      call<Tray & Refused>('cart', { dish, quantity, swap: false, diet: 'any', avoid: [], seen, ...more }),
    review: (limits: Partial<Limits> = {}, more: object = {}) => call<Review & Refused>('review', { limits: { ...nothing, ...limits }, seen, ...more }),
    place: (review: string, again?: object) => call<Placed & Refused>('place', { review, seen, ...(again && { again }) }),
    async ask(text: string, more: object = {}, signal?: AbortSignal) {
      const res = await fetch(web.origin + '/api/table/ask', {
        method: 'POST', signal, headers: { 'Content-Type': 'application/json', 'X-Twiggy-Web': '1', Origin: web.origin, Cookie: web.cookie },
        body: JSON.stringify({ text, seen, fresh: false, limits: nothing, topic: {}, kitchen: null, screenDishIds: [], ...more }),
      });
      const events = (await res.text()).split('\n\n').filter(block => block.startsWith('event: ')).map(block => {
        const [name, data] = block.split('\n');
        return { name: name!.slice(7), data: JSON.parse(data!.slice(6)) };
      });
      const last = events.at(-1)!;
      if (last.name === 'answer') seen = last.data.talk.version;
      return { events, answer: last.data as Answer, problem: last.name === 'problem' ? last.data.code as string : null };
    },
  };
}
export async function open(t: TestContext, options: Parameters<typeof harness>[0] & { profile?: object } = {}) {
  const h = await harness({ budget: 21_474_836.47, ...options });
  t.after(h.cleanup);
  const web = new WebClient(h.port);
  await web.signup({ diet: 'nonveg', allergens: [], budget: 21_474_836.47, address: '12 Sample Street', ...options.profile });
  const app = page(web);
  await app.start();
  return { ...h, web, app };
}
/** A conversation on the page, with the limits and the dishes that it shows after every answer. `cap` is a budget set by hand. */
export async function talk(t: TestContext, options: Parameters<typeof open>[1] = {}, cap: number | null = null) {
  const h = await open(t, { ...options, profile: { city: 'Pune', ...options.profile } });
  return { ...h, ...follow(h.app, cap) };
}
/** Every message goes along with the limits and the dishes that the page shows after the answer before it. */
export function follow(app: ReturnType<typeof page>, cap: number | null = null) {
  let now: Pick<Answer, 'limits' | 'topic' | 'kitchen'> & { dishes: TableDish[] } = { limits: { ...nothing, price: cap }, topic: {}, kitchen: null, dishes: [] };
  // The server sends a kitchen's whole menu, and the page shows what they asked for.
  const seen = ({ table, limits, topic }: Answer) => table && foundFrom({ mine: NONE }, table, { limits: limitsFrom(limits), topic, kitchen: table.kitchen }).dishes.slice(0, 6);
  return { now: () => now, async say(text: string) {
    const { answer } = await app.ask(text, { limits: now.limits, topic: now.topic, kitchen: now.kitchen, screenDishIds: now.dishes.map(d => d.id) });
    now = { limits: answer.limits, topic: answer.topic, kitchen: answer.kitchen, dishes: seen(answer) ?? now.dishes };
    return { ...answer, bill: answer.cart.lines.map(line => `${line.quantity} ${line.dish.name}`) };
  } };
}
export const six = (laid: Laid) => laid.dishes.slice(0, 6);
export const kinds = (dishes: Plate[]) => new Set(dishes.map(d => d.name.replace(/\s*\([^)]*\)$/, '')));
