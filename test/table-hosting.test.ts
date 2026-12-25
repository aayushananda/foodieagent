import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { request, type IncomingHttpHeaders } from 'node:http';
import { offlinePlanner } from '../scripts/offline-planner.ts';
import { testProvider } from '../scripts/test-provider.ts';
import { disabled, type Provider } from '../src/genie/provider.ts';
import { harness } from './genie-helpers.ts';
import { nothing } from './table-helpers.ts';

const name = 'twiggy-tn1p.onrender.com';
const site = 'https://' + name;
const wrong = 'untrusted.example.test';

/**
 * This computer in the place of the live server. Render ends HTTPS at its own edge and passes the request on with the public
 * name, so that is what arrives here too. Nothing is sent to the real one.
 */
async function hosted(t: TestContext, provider: Provider) {
  const before = process.env.RENDER_EXTERNAL_URL;
  t.after(() => {
    if (before === undefined) delete process.env.RENDER_EXTERNAL_URL;
    else process.env.RENDER_EXTERNAL_URL = before;
  });
  process.env.RENDER_EXTERNAL_URL = site;
  const { port, cleanup } = await harness({ provider });
  t.after(cleanup);
  let cookie = '';
  /** Sends what a browser would send. `changes` replaces some of the headers, or leaves them out. */
  function send(path: string, data?: object, changes: Record<string, string | undefined> = {}) {
    const headers = Object.fromEntries(Object.entries({
      Host: name, 'X-Twiggy-Web': '1', 'X-Forwarded-Proto': 'https', 'Accept-Encoding': 'gzip, br', Cookie: cookie,
      ...(data && { Origin: site, 'Content-Type': 'application/json' }), ...changes,
    }).filter(([, value]) => value));
    return new Promise<{ status: number; headers: IncomingHttpHeaders; text: string }>((resolve, reject) => {
      const req = request({ hostname: '127.0.0.1', port, path, method: data ? 'POST' : 'GET', headers }, async res => {
        const set = res.headers['set-cookie']?.[0];
        if (set) cookie = set.split(';')[0]!;
        let text = '';
        for await (const part of res) text += part;
        resolve({ status: res.statusCode!, headers: res.headers, text });
      });
      req.on('error', reject);
      req.end(data && JSON.stringify(data));
    });
  }
  return { send };
}

for (const [mode, provider] of [['rules', disabled], ['model', offlinePlanner]] as const) {
  test(`with GENIE_MODE=${mode}, a whole order works under the live name over HTTPS`, async t => {
    const { send } = await hosted(t, provider);
    const created = await send('/api/auth/signup', { email: randomUUID() + '@example.test', password: randomUUID(),
      address: '12 Sample Street', city: 'Bengaluru', diet: 'nonveg', allergens: [], budget: 5000 });
    assert.equal(created.status, 201);
    assert.match(created.headers['set-cookie']![0]!, /^twiggy_session=[\w-]{43}; .*Path=\/api;.*HttpOnly; Secure; SameSite=Strict$/);

    const seen = { limits: nothing, seen: 0 };
    const change = { swap: false, diet: 'any', avoid: [], seen: 0 };
    /** The answer to a button, as long as the server allowed it. */
    async function read(path: string, data?: object) {
      const { status, text } = await send('/api/table/' + path, data, { 'Accept-Encoding': undefined });
      assert.equal(status, 200, path + ' answered ' + status);
      const body = JSON.parse(text);
      assert.equal(body.refused, undefined, path);
      return body;
    }
    /** What a stream has sent by the time it ends. It has to arrive as it is, never compressed or kept for later. */
    async function follow(path: string, data?: object) {
      const { status, headers, text } = await send('/api/table/' + path, data);
      assert.deepEqual([status, headers['content-type'], headers['content-encoding'], headers['x-accel-buffering'], headers['cache-control']],
        [200, 'text/event-stream; charset=utf-8', undefined, 'no', 'no-store'], path);
      return text.split('\n\n').filter(part => part.startsWith('event: ')).map(part => {
        const [event, line] = part.split('\n');
        return { name: event!.slice(7), data: JSON.parse(line!.slice(6)) };
      });
    }

    assert.equal((await read('start')).me.person.address, '12 Sample Street');
    const { dishes: [dish] } = await read('search', { limits: nothing, topic: {} });
    assert.equal((await read('menu/' + dish.kitchen_id)).dishes.length, 25);
    assert.equal((await read('cart', { dish: dish.id, quantity: 1, ...change })).lines.length, 1);
    assert.equal((await read('cart')).total, dish.price);
    const { order } = await read('place', { review: (await read('review', seen)).review, seen: 0 });
    assert.equal((await read('orders'))[0].id, order);
    assert.equal((await read('cancel', { order })).orders[0].status, 'CANCELLED');
    const [news] = await follow('orders/live');
    assert.deepEqual([news!.name, news!.data[0].id, news!.data[0].status], ['orders', order, 'CANCELLED']);
    // Genie reaches its own tools from inside, whatever name the page was opened under.
    const alone = provider === disabled;
    const answer = (await follow('ask', { text: 'find something spicy' + (alone ? '' : ' under 300'), fresh: true, ...seen, topic: {}, kitchen: null, screenDishIds: [] })).at(-1)!;
    assert.deepEqual([answer.name, answer.data.failure, answer.data.lead, answer.data.limits.taste, answer.data.limits.price], ['answer', null, 'results', 'spicy', alone ? null : 299]);
    assert.ok(answer.data.table.dishes.length >= 6);
    assert.equal((await read('stop', {})).talk.version, answer.data.talk.version);
  });
}

test('under the live name, none of the twelve routes answers another host, another site or plain HTTP', async t => {
  const { send } = await hosted(t, testProvider);
  const buttons = ['search', 'cart', 'review', 'place', 'cancel', 'ask', 'stop'];
  const routes: [string, object?][] = [['start'], ['menu/R001'], ['cart'], ['orders'], ['orders/live'], ...buttons.map((path): [string, object] => [path, {}])];
  assert.equal(routes.length, 12);
  for (const [path, data] of routes) {
    const status = async (changes?: Record<string, string | undefined>) => (await send('/api/table/' + path, data, changes)).status;
    assert.equal(await status(), path === 'start' ? 200 : 401, path);
    for (const changes of [
      { Host: wrong }, { Host: wrong, 'X-Forwarded-Host': name }, { Host: name + ':8443' },
      { Origin: 'https://' + wrong }, { Origin: 'http://' + name }, { Origin: 'null' },
      ...(data ? [{ Origin: undefined }] : []),
    ]) assert.equal(await status(changes), 403, path + ' ' + JSON.stringify(changes));
  }
});
