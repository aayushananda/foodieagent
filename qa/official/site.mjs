// The public routes of a Twiggy site: a new person, their profile, their orders, and /mcp with their own token.
import { randomBytes } from 'node:crypto';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

/** The most an account can hold. The web page sends it for "no budget", and the server then keeps no budget at all. */
const noBudget = 21_474_836.47;

async function send(site, path, { json, headers } = {}) {
  const res = await fetch(new URL(path, site), {
    method: json ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(60_000),
    headers: { ...(json && { 'Content-Type': 'application/json' }), ...headers }, body: json && JSON.stringify(json),
  });
  const text = await res.text();
  let body;
  try { body = JSON.parse(text); } catch { body = null; }
  return { status: res.status, body, cookie: res.headers.get('set-cookie')?.split(';')[0] };
}
export const commitOf = async site => (await send(site, '/healthz')).body?.commit ?? 'no answer';

/** Whether Genie takes the token of the evaluator route. Needs no request to the model. */
export async function evaluatorReachesGenie(site, profile) {
  const { body } = await send(site, '/api/eval/token', { json: profile });
  const { status } = await send(site, '/api/table/ask', { json: {}, headers: { Authorization: 'Bearer ' + body.token } });
  return { status, reaches: status !== 401 && status !== 403 };
}

/** A new person with exactly this profile. The name, the address and the email are made up. */
export async function person(site, { diet, allergens, city, budget }) {
  const web = { 'X-Twiggy-Web': '1', Origin: site };
  const own = { email: `demo.${randomBytes(8).toString('hex')}@example.com`, password: randomBytes(18).toString('base64url') };
  const up = await send(site, '/api/auth/signup', { headers: web, json: { diet, allergens, city, budget: budget ?? noBudget, address: '1 Example Street', ...own } });
  if (up.status !== 201) throw new Error('Sign-up failed with ' + up.status);
  const cookie = up.cookie;
  const { body: kept } = await send(site, '/api/profile', { headers: { ...web, Cookie: cookie } });
  const same = JSON.stringify([kept.diet, [...kept.allergens].sort(), kept.city, kept.budget]) === JSON.stringify([diet, [...allergens].sort(), city, budget ?? null]);
  if (!same) throw new Error('The site keeps another profile than the one in the task.');
  const { body: { token } } = await send(site, '/api/auth/login', { json: own });

  const client = new Client({ name: 'twiggy-qa', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', site), { requestInit: { headers: { Authorization: 'Bearer ' + token } } }));
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args });
    if (result.isError) throw new Error(`${name} said ${result.structuredContent?.code ?? 'no'}`);
    return result.structuredContent;
  };
  return {
    cookie,
    /** What the server has for them: the bill and every order, both read over /mcp. The list of orders only gives their numbers. */
    async read() {
      const bill = await call('view_cart');
      const { body: listed } = await send(site, '/api/table/orders', { headers: { ...web, Cookie: cookie } });
      const orders = [];
      for (const { id } of listed) orders.push(await call('track_order', { order_id: id }));
      return { bill, orders };
    },
    call, leave: () => client.close().catch(() => {}),
  };
}
