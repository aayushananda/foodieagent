import assert from 'node:assert/strict';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { createApp } from '../src/app.ts';
import { localPool } from '../src/db.ts';
import type { Hooks } from '../src/genie/client.ts';
import type { Provider } from '../src/genie/provider.ts';
import type { Services } from '../src/voice/services.ts';
import { testProvider } from '../scripts/test-provider.ts';
import { WebClient } from '../scripts/web-client.ts';
import { authenticate } from '../src/identity.ts';

export async function harness(opts: { provider?: Provider; hooks?: Hooks; synthetic?: boolean; copy?: boolean; budget?: number; instant?: Date; clock?: () => Date; voice?: Services } = {}) {
  const db = localPool('twiggy_test');
  const schema = 'case_' + randomUUID().replaceAll('-', '');
  if (opts.synthetic || opts.copy) {
    // Separate schema and pool for each fixture. No shared catalog rows change.
    db.options.options = '-c search_path=' + schema;
    await db.query('CREATE SCHEMA ' + schema);
    for (const name of (await readdir('migrations')).sort()) {
      await db.query(await readFile('migrations/' + name, 'utf8'));
    }
  }
  if (!opts.synthetic && !opts.copy) {
    // Every other test reads the same official menu.
    const query = db.query.bind(db) as (...args: unknown[]) => unknown;
    db.query = ((sql: unknown, ...more: unknown[]) => {
      if (typeof sql === 'string' && /\b(?:update|insert into|delete from|truncate)\s+(?:dishes|restaurants)\b/i.test(sql)) throw new Error('All tests share the official menu. Use copy: true to change it.');
      return query(sql, ...more);
    }) as typeof db.query;
  }
  if (opts.copy) {
    await db.query('INSERT INTO restaurants SELECT * FROM public.restaurants');
    await db.query('INSERT INTO dishes SELECT * FROM public.dishes');
  } else if (opts.synthetic) {
    const bytes = await readFile('fixtures/synthetic/catalog.json', 'utf8');
    const kitchen = JSON.parse(bytes).restaurants[0];
    const lat = 12.968013 + (kitchen.distance_km - 1e-9) * 180 / (Math.PI * 6371);
    await db.query(`INSERT INTO restaurants VALUES ('unit','Kitchen','Bengaluru','Indian',$1,77.587095,
      4.5,'10:00-23:00',true,1)`, [lat]);
    for (const meal of kitchen.dishes) {
      await db.query(`INSERT INTO dishes VALUES ($1,'unit',$2,'veg',false,3,$3,$4,$5,4)`,
        [meal.id, meal.name, meal.contains.length ? ['peanut'] : [], meal.price_inr * 100, meal.prep_minutes]);
    }
  }
  const instant = opts.instant ?? new Date('2026-12-21T19:30:00+05:30');
  // Whatever Genie says has to come from a tool. A sentence that doesn't is a fault, even when the check has caught it.
  const doubts: string[] = [];
  const hooks: Hooks = { onDoubt: (says, wrong) => doubts.push(`${says} (${wrong.join(', ')})`), ...opts.hooks };
  const { app, close } = createApp(db, async () => opts.clock?.() ?? instant, opts.provider ?? testProvider, hooks, opts.voice);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Listener unavailable');
  const web = new WebClient(address.port);
  const credentials = await web.signup({ budget: opts.budget ?? 500, address: 'private-location-marker' });
  const token = web.cookie.split('=')[1]!;
  const verified = await authenticate(db, 'Bearer ' + token, true);
  const owner = verified!.principal.id;
  const effects = async () => (await db.query(`SELECT
    (SELECT count(*)::int FROM orders WHERE owner=$1) AS orders,
    (SELECT count(*)::int FROM cart_edits WHERE owner=$1) AS edits,
    (SELECT count(*)::int FROM quotes WHERE owner=$1) AS quotes`, [owner])).rows[0];
  async function cleanup() {
    server.close();
    await close();
    if (opts.synthetic || opts.copy) await db.query('DROP SCHEMA ' + schema + ' CASCADE');
    await db.end();
    assert.deepEqual(doubts, [], 'said without a tool to back it');
  }
  return { db, web, credentials, owner, token, effects, cleanup, port: address.port };
}
