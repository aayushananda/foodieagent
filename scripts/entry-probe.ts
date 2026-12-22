// Reads only the public organizer profile objects. No text, labels or QA files.
import { setTimeout as wait } from 'node:timers/promises';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { harness } from '../test/genie-helpers.ts';
import { disabled } from '../src/genie/provider.ts';
import { WebClient } from './web-client.ts';

type Profile = { city: string; diet: string; allergens: string[]; budget?: number };
const profiles: Profile[] = JSON.parse(await readFile('data/twiggy_genie_v1/intents.json', 'utf8'))
  .map(({ profile }: { profile: Profile }) => profile);
const adapted = profiles.map(p => Object.hasOwn(p, 'budget') ? p : { ...p, budget: 500 });
const example = { diet: 'veg', allergens: ['peanuts'], city: 'Bengaluru' };
const h = await harness({ copy: true, provider: disabled });
const post = (route: string, body: object, proxy = false) => fetch(h.web.origin + '/api/' + route, {
  method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json',
    ...(proxy && { 'X-Forwarded-For': '192.0.2.4', 'X-Forwarded-Proto': 'https' }) },
  body: JSON.stringify(body),
});
try {
  for (const [kind, value] of Object.entries({ omitted: undefined, null: null, zero: 0, negative: -1,
    string: '500', decimal: 20.123, valid: 500 })) {
    const res = await post('eval/token', { ...example, budget: value });
    console.log(kind, res.status, (await res.json()).code ?? 'issued');
  }
  const allCarts = new Set<string>();
  for (const [name, rows] of [['raw', profiles], ['adapted', adapted]] as const) {
    const carts = new Set<string>();
    const failures: string[] = [];
    for (const [i, profile] of rows.entries()) {
      const res = await post('eval/token', profile);
      const reply = await res.json();
      if (!res.ok) { failures.push((i+1) + ' ' + res.status + ' ' + reply.code); continue; }
      const cart = await fetch(h.web.origin + '/api/view_cart', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + reply.token }, body: '{}',
      });
      const body = await cart.json();
      if (!cart.ok || !body.cart_id || body.lines.length) throw new Error('Expected empty owned cart');
      if (allCarts.has(body.cart_id)) throw new Error('Cart reused across profile replays');
      allCarts.add(body.cart_id);
      carts.add(body.cart_id);
      if (carts.size === 1) {
        const chat = await fetch(h.web.origin + '/api/genie/turn', { method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + reply.token }, body: '{}' });
        console.log(name, 'evaluator bearer on chat', chat.status);
        await chat.body?.cancel();
        if (chat.status !== 403) throw new Error('Expected browser-only chat');
      }
    }
    console.log(name, { attempted: rows.length, isolatedCarts: carts.size, rejected: failures.length, first: failures[0] });
    if (carts.size + failures.length !== rows.length) throw new Error('Cart identities overlapped');
  }
  const account = () => ({ ...example, budget: 500, address: 'Test', email: randomUUID()+'@example.test', password: randomUUID() });
  const burst = Array.from({length: 4}, account);
  const results = await Promise.all(burst.map((profile, i) => post('auth/signup', profile, i === 3)));
  for (const [index, res] of results.entries()) {
    const body = await res.json();
    console.log('signup burst',index+1,res.status,body.code ?? 'issued','retry-after',res.headers.get('retry-after'));
    if (res.status === 429) {
      await wait(Number(res.headers.get('retry-after') ?? 0) * 1000);
      const retry = await post('auth/signup', burst[index]!);
      console.log('retry after other requests settled',retry.status);
      await retry.body?.cancel();
    }
  }
  const start = performance.now();
  let signed = 0, admitted = 0;
  for (const profile of adapted) {
    const browser = new WebClient(h.port);
    await browser.signup(profile);
    signed++;
    const view = await browser.say('What would two cost?');
    if (view.version === 1 && !view.cart.lines.length && !view.order && browser.tools.join() === 'view_cart') admitted++;
  }
  const { rows: [counts] } = await h.db.query(`SELECT count(DISTINCT p.cart_id)::int AS carts
    FROM principals p JOIN conversations c ON c.owner=p.id WHERE p.email IS NOT NULL AND c.version=1`);
  console.log('sequential signup + chat without model', { signed, admitted, carts: counts.carts, ms: Math.round(performance.now()-start) });
} finally { await h.cleanup(); }
