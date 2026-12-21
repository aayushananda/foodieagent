import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { tools, type ToolName } from '../src/contract.ts';

const base = 'http://127.0.0.1:3100';
const binary = resolve('.local/inspector/node_modules/.bin/mcp-inspector');
const home = await mkdtemp(resolve('.local/inspector/session-'));
const config = home + '/mcp.json';
const profile = { diet: 'veg', allergens: ['peanuts'], city: 'Bengaluru', budget: 500 };

function inspector(args: string[]) {
  const cli = spawnSync(binary, [
    '--cli', '--config', config, '--server', 'twiggy', '--format', 'json', ...args,
  ], {
    encoding: 'utf8', timeout: 20_000, maxBuffer: 4 * 1024 * 1024,
    env: { HOME: home, PATH: process.env.PATH, NO_COLOR: '1' },
  });
  if (cli.status !== 0) {
    throw new Error('Inspector failed (' + cli.status + ') ' +
      cli.stderr.replace(/Bearer\s+\S+/gi, 'Bearer [redacted]').slice(0, 500));
  }
  const body = JSON.parse(cli.stdout);
  return body.result ?? body;
}

function call<N extends ToolName>(name: N, params: Record<string, string | number> = {}) {
  const args = Object.entries(params).map(([key, value]) => key + '=' + value);
  const result = inspector(['--method', 'tools/call', '--tool-name', name,
    ...(args.length ? ['--tool-arg', ...args] : [])]);
  assert.ok(!result.isError, name);
  assert.deepEqual(JSON.parse(result.content[0].text), result.structuredContent);
  console.log(name, 'ok');
  return tools[name].outputSchema.parse(result.structuredContent) as
    ReturnType<(typeof tools)[N]['outputSchema']['parse']>;
}

let token: string | undefined;
try {
  const reply = await fetch(base + '/api/eval/token', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(profile),
    redirect: 'error',
  });
  assert.equal(reply.status, 200);
  token = (await reply.json()).token;
  assert.ok(token);
  await writeFile(config, JSON.stringify({
    mcpServers: { twiggy: { type: 'http', url: base + '/mcp', headers: { Authorization: 'Bearer ' + token } } },
  }), { mode: 0o600 });
  const listing = inspector(['--method', 'tools/list', '--strict']);
  assert.equal(listing.tools.length, 8);
  console.log('Inspector discovered 8 tools');
  const page = call('search_restaurants', { min_spice: 3, under_inr: 300, max_eta_minutes: 30 });
  const match = page.matches[0];
  assert.ok(match, 'No open qualifying kitchen in Bengaluru. Repeat during opening hours.');
  const menu = call('get_menu', { restaurant_id: match.restaurant_id });
  assert.ok(menu.dishes.some(dish => dish.eligible && dish.dish_id === match.dish_id));
  const cart = call('add_to_cart', { dish_id: match.dish_id, quantity: 1 });
  assert.deepEqual(call('view_cart'), cart);
  const quote = call('preview_order', { under_inr: 300, max_eta_minutes: 30 });
  assert.equal(quote.total_inr, match.total_inr);
  assert.equal(quote.lines[0]?.dish_id, match.dish_id);
  const order = call('place_order', { confirmation_id: quote.confirmation_id });
  assert.equal(order.status, 'PLACED');
  const args = { order_id: order.order_id };
  assert.equal(call('track_order', args).order_id, order.order_id);
  assert.equal(call('cancel_order', args).status, 'CANCELLED');
  console.log('Simulated order cancelled', match.restaurant_id, match.dish_id, match.total_inr, 'INR', match.eta_minutes, 'min');
} finally {
  await rm(home, { recursive: true, force: true });
  if (token) await fetch(base + '/api/auth/logout', {
    method: 'POST', headers: { Authorization: 'Bearer ' + token }, redirect: 'error',
  });
}
