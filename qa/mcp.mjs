// A person with a fresh evaluator token and a plain MCP client. Used by the tests that don't need Genie.
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';

export const site = process.env.QA_SITE ?? 'https://twiggy-tn1p.onrender.com';
export const commit = async () => (await (await fetch(site + '/healthz')).json()).commit?.slice(0, 7) ?? 'a local copy';

/** Asks for a token with exactly this profile. */
export async function token(profile) {
  const res = await fetch(site + '/api/eval/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(profile) });
  return { status: res.status, body: await res.json().catch(() => null) };
}

/** Somebody with this profile. A call gives back what the server said, with the code of a refusal. */
export async function person(profile) {
  const { status, body } = await token(profile);
  if (!body?.token) throw new Error('No token: ' + status);
  const client = new Client({ name: 'twiggy-qa', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', site), { requestInit: { headers: { Authorization: 'Bearer ' + body.token } } }));
  const api = (path, init = {}) => fetch(site + path, { ...init, headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + body.token } });
  return {
    token: body.token, client,
    async call(name, args = {}) {
      const { isError, structuredContent, content } = await client.callTool({ name, arguments: args });
      return { ...structuredContent, refused: isError ? structuredContent?.code ?? content?.[0]?.text ?? 'refused' : null };
    },
    profile: async () => (await api('/api/profile')).json(),
    /** Saves another diet, allergy or budget in their account. */
    async change(limits) {
      const res = await api('/api/profile', { method: 'PATCH', body: JSON.stringify(limits) });
      if (!res.ok) throw new Error('The profile could not be changed: ' + res.status);
    },
    leave: () => client.close().catch(() => {}),
  };
}
