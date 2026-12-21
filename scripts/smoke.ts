import { Client, StreamableHTTPClientTransport, type CallToolResult } from '@modelcontextprotocol/client';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { searchOutput, tokenResponse, type snapshot } from '../src/contract.ts';

const origin = 'http://127.0.0.1:3100';
const schema: ReturnType<typeof snapshot> = JSON.parse(await readFile('docs/schema.json', 'utf8'));
const profile = { diet: 'veg', allergens: ['peanuts'], city: 'Bengaluru', budget: 500 };
const filters = { under_inr: 300, max_eta_minutes: 30 };
async function post(path: string, body: object, token?: string) {
  const response = await fetch(origin + path, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(5000),
    headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    body: JSON.stringify(body),
  });
  assert.equal(response.status, 200, path + ' HTTP ' + response.status);
  return response.json();
}

function checkText(result: CallToolResult) {
  const [text] = result.content;
  assert.ok(text?.type === 'text' && result.content.length === 1);
  assert.deepEqual(JSON.parse(text.text), result.structuredContent);
}

async function exercise(token: string, version: '2025-11-25' | '2026-07-28') {
  const modern = version === '2026-07-28';
  const client = new Client({ name: 'twiggy-developer', version: '0.1.0' }, {
    versionNegotiation: { mode: modern ? { pin: version } : 'legacy' },
    supportedProtocolVersions: [version],
  });
  const transport = new StreamableHTTPClientTransport(new URL('/mcp', origin), {
    authProvider: { token: async () => token }, requestInit: { redirect: 'error' },
  });
  try {
    await client.connect(transport);
    assert.equal(client.getNegotiatedProtocolVersion(), version);
    const { tools } = await client.listTools();
    assert.equal(tools.length, 8);
    for (const expected of schema.tools) {
      const tool = tools.find(t => t.name === expected.name);
      assert.ok(tool, expected.name);
      assert.deepEqual(tool.inputSchema, expected.inputSchema);
      assert.deepEqual(tool.outputSchema, expected.outputSchema);
    }
    console.log(version, 'discovered', tools.map(tool => tool.name).join(', '));
    const result = await client.callTool({ name: 'search_restaurants', arguments: filters });
    assert.ok(!result.isError);
    checkText(result);
    const data = searchOutput.parse(result.structuredContent);
    assert.deepEqual(data, await post('/api/search_restaurants', filters, token));
    for (const m of data.matches) {
      assert.equal(m.veg_type, 'veg');
      assert.ok(!m.allergens.includes('peanut'));
      assert.ok(m.total_inr < 300 && m.eta_minutes <= 30);
    }
    console.log(version, 'REST = MCP text = MCP structured', data.total_matches, 'qualifying dishes', data.matches[0] ?? 'none at this time');
  } finally {
    await client.close();
  }
}

const issue = async () => tokenResponse.parse(await post('/api/eval/token', profile)).token;
const [a, b] = await Promise.all([issue(), issue()]);
assert.ok(a !== b);
console.log('Two fresh distinct tokens [redacted]');
await exercise(a, '2025-11-25');
await exercise(b, '2026-07-28');
