import { test } from 'node:test';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import assert from 'node:assert/strict';

const start = Date.parse('2026-12-21T19:30:00+05:30');
async function boot(now: number) {
  const child = fork('test/restart-server.ts', [String(now)], { execArgv: [] });
  const [port] = await once(child, 'message');
  return {
    stop: async () => { child.disconnect(); await once(child, 'exit'); },
    tick: async (time: number) => { child.send(time); await once(child, 'message'); },
    async post(path: string, data: object, token?: string) {
      const reply = await fetch('http://127.0.0.1:' + port + '/api/' + path, {
        method: 'POST', headers: { 'Content-Type': 'application/json', ...(token && { authorization: 'Bearer ' + token }) },
        body: JSON.stringify(data),
      });
      return reply.json();
    },
  };
}
test('durable lifecycle over a real HTTP process restart, cutoff race and terminal retry', async () => {
  let server = await boot(start);
  try {
    const { token } = await server.post('eval/token', { city: 'Bengaluru', diet: 'veg', budget: 500, allergens: [] });
    const call = (name: string, args: object) => server.post(name, args, token);
    async function order() {
      await call('add_to_cart', { dish_id: 'D0001' });
      const { confirmation_id } = await call('preview_order', {});
      const placed = await call('place_order', { confirmation_id });
      assert.equal(placed.status, 'PLACED');
      return { order_id: placed.order_id };
    }
    const primary = await order();
    const early = await order();
    const boundary = await order();
    const track = () => call('track_order', primary);
    await server.tick(start + 15_000);
    assert.equal((await track()).status, 'ACCEPTED');
    await server.stop();
    server = await boot(start + 59_999);
    assert.equal((await track()).status, 'ACCEPTED');
    const cancel = () => call('cancel_order', early);
    assert.equal((await cancel()).status, 'CANCELLED');
    await server.tick(start + 60_000);
    const race = await Promise.all([call('cancel_order', boundary), call('cancel_order', boundary), track()]);
    assert.deepEqual(race.map(x => x.code ?? x.status), ['TOO_LATE_TO_CANCEL', 'TOO_LATE_TO_CANCEL', 'PREPARING']);
    const duration = (await track()).eta_minutes * 60_000;
    await server.tick(start + duration * .75);
    assert.equal((await track()).status, 'OUT_FOR_DELIVERY');
    assert.equal((await call('cancel_order', primary)).code, 'TOO_LATE_TO_CANCEL');
    await server.tick(start + duration);
    assert.equal((await track()).status, 'DELIVERED');
    assert.equal((await cancel()).status, 'CANCELLED');
  } finally {
    if (server) await server.stop();
  }
});
