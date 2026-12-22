import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { randomUUID } from 'node:crypto';
import { harness } from '../test/genie-helpers.ts';
import { testProvider } from './test-provider.ts';
import { loadServerConfig } from '../src/genie/config.ts';
import { disabled, proposal } from '../src/genie/provider.ts';
import { attempts } from '../src/genie/allowance.ts';
import { tools } from '../src/contract.ts';
import { cases, clock } from './run1-cases.ts';

// A fresh test principal with a saved cart. This is a new recovery probe,
// never a replay of the previous conversation or authorization.
const route = process.argv[2] ?? 'offline';
if (!['offline','groq','gemini'].includes(route)) throw new Error('Unknown route');
const live = route !== 'offline';
const focused = process.argv[3] === '--tool';
const provider = live ? loadServerConfig(route).provider : testProvider;
if (provider === disabled) throw new Error('Provider not configured');
const count = () => live ? attempts().filter(a => a.route === route && a.reserved).length : 0;
const startCount = count();
if (live && startCount + (focused ? 1 : 4) > 20) throw new Error('Insufficient attempts left for this case');
const check = (ok: unknown, step: string) => { if (!ok) throw new Error('Check failed at ' + step); };
let dropped = false;
let proposals = 0;
const calls: string[] = [];
const h = await harness({ synthetic: true, instant: new Date(clock), provider: {
  ...provider, async propose(req, owner) {
    const result = await provider.propose(req, owner);
    proposals++;
    return result;
  },
}, hooks: {
  onCall(name, recovery) { calls.push(recovery ? 'receipt_lookup' : name); },
  afterResponse(name) {
    if (name === 'place_order' && !dropped) {
      dropped = true;
      throw new Error('Dropped committed response');
    }
  },
} });
const start = performance.now();
async function exercise() {
  // Set up one line via the ordinary external MCP interface. No Genie state,
  // quote, approval handle or order is copied from any earlier run.
  const auth = await fetch(h.web.origin + '/api/auth/login', {
    method: 'POST', redirect: 'error', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(h.credentials),
  });
  if (!auth.ok) throw new Error('Fixture authentication failed');
  const { token } = await auth.json();
  const client = new Client({ name: 'twiggy-saved-cart-probe', version: '1' });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(h.web.origin + '/mcp'), {
      authProvider: { token: async () => token }, requestInit: { redirect: 'error' },
    }));
    const added = await client.callTool({ name: 'add_to_cart', arguments: { dish_id: 'A', quantity: 1, operation_id: randomUUID() } });
    const saved = tools.add_to_cart.outputSchema.parse(added.structuredContent);
    check(!added.isError && saved.total_inr === 270, 'saved cart');
    if (focused) {
      // One isolated model decision against actual discovery. The developer
      // client supplies the trusted cart binding and checks the resulting quote.
      const schemas = new Map((await client.listTools()).tools.map(t => [t.name, t.inputSchema]));
      const offered = await client.callTool({ name: 'search_restaurants', arguments: { quantity: 2 } });
      const options = tools.search_restaurants.outputSchema.parse(offered.structuredContent).matches;
      check(options.length === 1 && options[0]?.total_inr === 480, 'replacement offer');
      const args = await proposal({ schemas }, provider, h.owner, 'add_to_cart', {
        operation: 'replace', dish_id: options[0]!.dish_id, quantity: 2,
      });
      proposals++;
      const changed = await client.callTool({ name: 'add_to_cart', arguments: {
        ...args, line_id: saved.lines[0]!.line_id, cart_id: saved.cart_id,
        expected_revision: saved.revision, operation_id: randomUUID(),
      } });
      const cart = tools.add_to_cart.outputSchema.parse(changed.structuredContent);
      check(cart.total_inr === 480 && cart.lines.length === 1 && cart.revision === 2, 'swap');
      const review = await client.callTool({ name: 'preview_order', arguments: {} });
      check(tools.preview_order.outputSchema.parse(review.structuredContent).total_inr === 480, 'quote');
      const e = await h.effects();
      check(e.orders === 0 && e.quotes === 1 && e.edits === 2, 'no unintended placement');
      console.log('PASS · focused replacement and preview · ₹270 → ₹480 · zero orders');
      return;
    }
  } finally {
    await client.close();
  }
  const initial = await h.web.say('What would one cost?');
  check(initial.cart.total === 270 && initial.cart.revision === 1 && !initial.order, 'readback');
  const decline = await h.web.say(cases.swap[2]);
  check(decline.pending === 'cheaper' && decline.cart.revision === 1 && decline.cart.total === 270 &&
    !decline.quote && /₹540.*₹40 over/.test(decline.message ?? ''), 'rejection');
  const page = await h.web.say(cases.swap[3]);
  check(page.choices[0]?.total === 480 && page.choices[0].quantity === 2 &&
    page.cart.revision === 1 && h.web.tools.join() === 'view_cart,search_restaurants', 'search-only yes');
  const changed = await h.web.say(cases.swap[4]);
  const effects = await h.effects();
  check(changed.pending === 'approve' && changed.quote?.total === 480 && changed.cart.revision === 2 &&
    changed.cart.lines[0]?.quantity === 2 && changed.message?.includes('₹20 left') &&
    effects.edits === 2 && effects.orders === 0 && effects.quotes === 1, 'atomic swap and fresh approval');
  const placed = await h.web.say(cases.swap[5]);
  const read = await h.web.read();
  check(dropped && placed.order?.total === 480 && read.order?.id === placed.order.id &&
    (await h.effects()).orders === 1 && calls.filter(c => c === 'place_order').length === 1, 'receipt');
  console.log('PASS · separate saved-cart probe · ₹270 retained, ₹540 refused, ₹480 placed once, same receipt');
}
try {
  await exercise();
} finally {
  console.log(JSON.stringify({ route, attempts: count() - startCount, proposals, focused, calls, ms: Math.round(performance.now()-start) }));
  await h.cleanup();
}
