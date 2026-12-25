import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import type { Pool } from 'pg';
import { createApp } from '../src/app.ts';

// Two new people with the same profile. One has an assistant that only knows the eight tools, the way the judges' assistants do.
// The other one uses the screens. Neither uses the official client or any code of the app.

export type Profile = { diet: 'nonveg' | 'eggetarian' | 'veg' | 'jain'; allergens: string[]; city: string; budget?: number };
export type Match = {
  dish_id: string; dish_name: string; restaurant_id: string; restaurant_name: string; price_inr: number; total_inr: number; eta_minutes: number;
  veg_type: string; jain_friendly: boolean; spice_level: number; allergens: string[]; quantity: number;
};
type Nothing = {
  code: string; message: string; limits: string[]; conflicting_allergens?: string[]; enough?: { max_price_inr?: number; max_eta_minutes?: number };
  opens_at?: string; closest: (Match & { issues: string[] })[]; instead?: Match;
};
export type Found = { matches: Match[]; total_matches: number; next_offset: number | null; nothing_fits?: Nothing; understood: string };
export type Menu = { is_open: boolean; dishes: (Match & { eligible: boolean; issues: string[] })[] };
export type Basket = { cart_id: string; revision: number; restaurant_name: string | null; lines: (Match & { line_id: string })[]; total_inr: number; eta_minutes: number | null; issues: string[]; confirmation_id: string; expires_at: string };
export type Receipt = Basket & { order_id: string; status: string; can_cancel: boolean; placed_at: string };
export type Refused = { code: string; message: string; issues?: string[]; total_inr?: number; cap_inr?: number | null; challenge_id?: string };
export type Dish = { id: string; name: string; kitchen_id: string; kitchen: string; price: number; minutes: number; mark: string; jain: boolean; spice: number; allergens: string[] };
type Offers = { dishes: Dish[]; more: boolean; closed: boolean; opens: string | null; why: { says: string; change: { kind: string; to?: number } | null } | null };
type Tray = { lines: { quantity: number; dish: Dish }[]; total: number; minutes: number | null; kitchen: string | null; review: string };
type Orders = { orders: { id: string; status: string; total: number }[]; order: string; again?: { challenge: string; total: number } };
type No = { refused?: { code: string; total_inr?: number; cap_inr?: number } };

export async function meet(db: Pool, profile: Profile, time: string) {
  let now = new Date(`2026-12-21T${time}:00+05:30`);
  const { app, close } = createApp(db, async () => now);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
  const post = (path: string, body: object, headers: Record<string, string>) =>
    fetch(origin + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

  /** A new identity for an assistant. Every answer has to be the same in its text and in its facts. */
  async function assistant(own = profile) {
    const { token } = await (await post('/api/eval/token', own, {})).json() as { token: string };
    let id = 0;
    const call = async (name: string, args: object = {}): Promise<{ isError?: boolean; structuredContent: object }> => {
      const res = await post('/mcp', { jsonrpc: '2.0', id: ++id, method: 'tools/call', params: { name, arguments: args } },
        { Accept: 'application/json, text/event-stream', Authorization: 'Bearer ' + token, 'MCP-Protocol-Version': '2025-11-25' });
      assert.equal(res.status, 200);
      const text = await res.text();
      const { result } = JSON.parse(text.startsWith('{') ? text : text.split('\n').find(line => line.startsWith('data: '))!.slice(6));
      assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
      return result;
    };
    return {
      async use<T>(name: string, args?: object) {
        const { isError, structuredContent } = await call(name, args);
        assert.ok(!isError, JSON.stringify(structuredContent));
        return structuredContent as T;
      },
      async refused(name: string, args?: object) {
        const { isError, structuredContent } = await call(name, args);
        assert.ok(isError, `${name} should have been refused`);
        const no = structuredContent as Refused;
        // One or two plain sentences, never a code.
        assert.ok(/^[A-Z₹].*\.$/.test(no.message) && !no.message.includes(no.code), no.message);
        return no;
      },
      /** Every match, page by page. */
      async all(args: object) {
        const found: Match[] = [];
        for (let offset: number | null = 0; offset !== null;) {
          const page: Found = await this.use<Found>('search_restaurants', { ...args, offset, limit: 50 });
          found.push(...page.matches);
          offset = page.next_offset;
          if (offset === null) assert.equal(found.length, page.total_matches);
        }
        assert.equal(new Set(found.map(m => m.dish_id)).size, found.length);
        return found;
      },
    };
  }

  /** The same profile at the screens. */
  async function customer() {
    const web = { 'X-Twiggy-Web': '1', Origin: origin };
    const signup = await post('/api/auth/signup', { ...profile, budget: profile.budget ?? 21_474_836.47, email: randomUUID() + '@example.test', password: randomUUID(), address: '12 Sample Street' }, web);
    assert.equal(signup.status, 201);
    const Cookie = signup.headers.get('set-cookie')!.split(';')[0]!;
    const read = async <T>(res: Response) => { assert.equal(res.status, 200); return await res.json() as T; };
    const send = async <T>(path: string, body: object) => read<T>(await post('/api/table/' + path, body, { ...web, Cookie }));
    const get = async <T>(path: string) => read<T>(await fetch(origin + '/api/table/' + path, { headers: { ...web, Cookie } }));
    const none = { price: null, minutes: null, taste: null, diet: 'any', avoid: [] };
    return {
      search: (topic: object, limits: object = {}) => send<Offers>('search', { limits: { ...none, ...limits }, topic }),
      menu: (kitchen: string) => get<Offers>('menu/' + kitchen),
      put: (dish: string, quantity: number, swap = false) => send<Tray & No>('cart', { dish, quantity, swap, diet: 'any', avoid: [], seen: 0 }),
      review: (limits: object = {}) => send<Tray & No>('review', { limits: { ...none, ...limits }, seen: 0 }),
      place: (review: string, again?: object) => send<Orders & No>('place', { review, seen: 0, ...(again && { again }) }),
      cancel: (order: string) => send<Orders & No>('cancel', { order }),
      cart: () => get<Tray>('cart'),
      orders: () => get<Orders['orders']>('orders'),
    };
  }

  return {
    assistant, customer,
    /** Moves every clock on by this many seconds. */
    pass(seconds: number) { now = new Date(now.getTime() + seconds * 1000); },
    async leave() {
      await close();
      await new Promise<void>(done => server.close(() => done()));
    },
  };
}
