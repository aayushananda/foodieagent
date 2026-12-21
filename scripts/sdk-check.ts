import { Client, StreamableHTTPClientTransport, type CallToolResult } from '@modelcontextprotocol/client';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { tools, tokenResponse, type ToolName, type snapshot } from '../src/contract.ts';

const schema: ReturnType<typeof snapshot> = JSON.parse(await readFile('docs/schema.json', 'utf8'));
const profile = { diet: 'veg', allergens: ['peanuts'], city: 'Bengaluru', budget: 500 };
const filters = { under_inr: 300, max_eta_minutes: 30, min_spice: 3 };

async function post(origin: string, path: string, body: object, token?: string, status = 200) {
  const response = await fetch(origin + path, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    body: JSON.stringify(body),
  });
  assert.equal(response.status, status, path + ' HTTP ' + response.status);
  if (status !== 204) return response.json();
}

function checkText(result: CallToolResult) {
  const [text] = result.content;
  assert.ok(text?.type === 'text' && result.content.length === 1);
  assert.deepEqual(JSON.parse(text.text), result.structuredContent);
}

async function exercise(origin: string, token: string, other: string, version: '2025-11-25' | '2026-07-28') {
  const modern = version === '2026-07-28';
  const client = new Client({ name: 'twiggy-developer', version: '0.1.0' }, {
    versionNegotiation: { mode: modern ? { pin: version } : 'legacy' },
    supportedProtocolVersions: [version],
  });
  const transport = new StreamableHTTPClientTransport(new URL('/mcp', origin), {
    authProvider: { token: async () => token }, requestInit: { redirect: 'error' },
  });
  async function call<N extends ToolName>(name: N, args: Record<string, unknown> = {}) {
    const result = await client.callTool({ name, arguments: args });
    checkText(result);
    assert.ok(!result.isError, name);
    return tools[name].outputSchema.parse(result.structuredContent) as
      ReturnType<(typeof tools)[N]['outputSchema']['parse']>;
  }
  async function denied(name: ToolName, args: Record<string, unknown>, code: string) {
    const result = await client.callTool({ name, arguments: args });
    checkText(result);
    assert.equal(result.isError, true);
    const body = result.structuredContent;
    assert.ok(body && typeof body === 'object' && 'code' in body);
    assert.equal(body.code, code);
    return body;
  }
  try {
    await client.connect(transport);
    assert.equal(client.getNegotiatedProtocolVersion(), version);
    const listing = await client.listTools();
    assert.equal(listing.tools.length, 8);
    for (const expected of schema.tools) {
      const tool = listing.tools.find(t => t.name === expected.name);
      assert.ok(tool, expected.name);
      assert.deepEqual(tool.inputSchema, expected.inputSchema);
      assert.deepEqual(tool.outputSchema, expected.outputSchema);
    }
    const empty = await call('view_cart');
    assert.equal(empty.lines.length, 0);
    const kitchens: { city: string; id: string; is_open: boolean }[] =
      JSON.parse(await readFile('data/twiggy_genie_v1/restaurants.json', 'utf8'));
    const disabled = kitchens.find(k => k.city === profile.city && !k.is_open);
    assert.ok(disabled);
    const closed = await call('get_menu', { restaurant_id: disabled.id });
    assert.equal(closed.is_open, false);
    assert.ok(closed.dishes.every(dish => !dish.eligible && dish.issues.includes('RESTAURANT_CLOSED')));
    assert.equal((await call('search_restaurants', { restaurant_id: disabled.id })).total_matches, 0);
    const data = await call('search_restaurants', filters);
    assert.deepEqual(data, await post(origin, '/api/search_restaurants', filters, token));
    assert.deepEqual(await call('view_cart'), empty);
    for (const m of data.matches) {
      assert.equal(m.veg_type, 'veg');
      assert.ok(!m.allergens.includes('peanut'));
      assert.ok(m.total_inr < 300 && m.eta_minutes <= 30 && m.spice_level >= 3);
    }
    const match = data.matches[0];
    assert.ok(match, 'No open qualifying Bengaluru kitchen. Run npm test for fixed-time coverage.');
    const menu = await call('get_menu', { restaurant_id: match.restaurant_id });
    assert.ok(menu.dishes.some(dish => dish.dish_id === match.dish_id && dish.eligible));
    await denied('add_to_cart', { dish_id: 'D0010', quantity: 1 }, 'ALLERGEN_CONFLICT');
    assert.deepEqual(await call('view_cart'), empty);
    const cart = await call('add_to_cart', { dish_id: match.dish_id, quantity: 1 });
    assert.deepEqual(await post(origin, '/api/view_cart', {}, token), cart);
    assert.deepEqual((await post(origin, '/api/view_cart', {}, other)).lines, []);
    const quote = await call('preview_order', { under_inr: 300, max_eta_minutes: 30 });
    assert.equal(quote.total_inr, match.total_inr);
    assert.equal(quote.eta_minutes, match.eta_minutes);
    const placement = { confirmation_id: quote.confirmation_id };
    await post(origin, '/api/place_order', placement, other, 404);
    const order = await call('place_order', placement);
    assert.equal(order.status, 'PLACED');
    assert.equal((await call('place_order', placement)).order_id, order.order_id);
    const args = { order_id: order.order_id };
    assert.deepEqual((await call('view_cart')).lines, []);
    await post(origin, '/api/track_order', args, other, 404);
    await post(origin, '/api/cancel_order', args, other, 404);
    assert.equal((await call('track_order', args)).order_id, order.order_id);
    assert.equal((await call('cancel_order', args)).status, 'CANCELLED');
    assert.equal((await call('track_order', args)).status, 'CANCELLED');
    // Check that high-value errors survive real MCP validation and can be recovered.
    await fetch(origin + '/api/profile', {
      method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token },
      body: JSON.stringify({ budget: 3000 }), redirect: 'error',
    }).then(response => assert.equal(response.status, 200));
    await call('add_to_cart', { dish_id: 'D0001', quantity: 6 });
    const high = await call('preview_order');
    const extra = await denied('place_order', { confirmation_id: high.confirmation_id }, 'EXTRA_CONFIRMATION_REQUIRED');
    assert.ok('challenge_id' in extra && typeof extra.challenge_id === 'string');
    assert.equal((await call('view_cart')).total_inr, 2058);
    const confirmed = await call('place_order', {
      confirmation_id: high.confirmation_id, challenge_id: extra.challenge_id, acknowledged_total_inr: 2058,
    });
    assert.equal((await call('cancel_order', { order_id: confirmed.order_id })).status, 'CANCELLED');
    return { version, tools: listing.tools.length, closed: disabled.id, matches: data.total_matches, restaurant: match.restaurant_id,
      dish: match.dish_id, inr: match.total_inr, eta: match.eta_minutes, orders: 'ordinary and high-value cancelled' };
  } finally {
    await client.close();
  }
}

export async function sdkCheck(origin: string) {
  const issue = async () => tokenResponse.parse(await post(origin, '/api/eval/token', profile)).token;
  const [a, b] = await Promise.all([issue(), issue()]);
  assert.ok(a !== b);
  try {
    return [await exercise(origin, a, b, '2025-11-25'), await exercise(origin, b, a, '2026-07-28')];
  } finally {
    await Promise.all([a, b].map(token => post(origin, '/api/auth/logout', {}, token, 204)));
  }
}
