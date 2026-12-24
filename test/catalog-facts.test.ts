import test from 'node:test';
import assert from 'node:assert/strict';
import { harness } from './genie-helpers.ts';
import { Conversations } from '../src/genie/store.ts';
import { Gateway } from '../src/genie/client.ts';

test('closed kitchens retain schedule and label evidence without any bookable matches', async t => {
  const h = await harness({ synthetic: true, instant: new Date('2026-12-22T01:00:00+05:30') });
  t.after(h.cleanup);
  const repo = new Conversations(h.db);
  const { version } = await repo.read(h.owner);
  const api = new Gateway(h.port, repo, { owner: h.owner, token: h.token }, version, () => {});
  const args = { query: 'Meal C' };
  assert.equal((await api.call('search_restaurants', args)).catalog, undefined);
  const page = await api.call('search_restaurants', args, { catalog: true });
  assert.deepEqual(page.matches, []);
  assert.match(page.catalog!.local_time, /01:00/);
  assert.deepEqual(page.catalog!.kitchens.map(k => [k.is_open,k.open_hours]), [[false,'10:00-23:00']]);
  assert.deepEqual(page.catalog!.labels.map(d => d.allergens), [['peanut']]);
  assert.deepEqual(await h.effects(), { edits: 0, quotes: 0, orders: 0 });
});
