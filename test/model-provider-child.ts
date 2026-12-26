import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { configuredProvider } from '../src/genie/provider.ts';
import { attempts } from '../src/genie/allowance.ts';
import { measureTurn, turnLog, turnRow } from '../src/genie/metrics.ts';
import { tools } from '../src/genie/plan.ts';
import { decide, turnAllowance, type Facts } from '../src/genie/planner.ts';

const secret = randomUUID();
// Four calls within a minute, and none of them comes from the provider's cache.
const provider = configuredProvider({ LLM_PROVIDER: 'groq', GROQ_API_KEY: secret, GROQ_TPM: '40000' });
const context = {
  user: { city:'Pune', allergens:[], diet:'veg', budget_paise:50000, address:'private destination' },
  cart:{ lines:[], total_inr:0 }, search:{}, choices:[], orders:[], text:'Please help me choose. private destination',
} as unknown as Facts;
const bodies: Record<string,unknown>[] = [];
const starts = new Set<string>();
let requests = 0;
globalThis.fetch = async (url, init) => {
  requests++;
  assert.equal(new URL(String(url)).hostname, 'api.groq.com');
  const body = JSON.parse(String(init?.body));
  // Everything before the customer's words is the same each time, so the provider can keep it in its cache.
  assert.deepEqual(body.tools.map((tool: { function: object }) => tool.function), tools);
  starts.add(JSON.stringify([body.messages[0], body.tools]));
  assert.equal(body.tool_choice, 'required');
  assert.equal(body.parallel_tool_calls, false);
  assert.equal(body.reasoning_effort, 'medium');
  assert.equal(body.max_completion_tokens, 2400);
  assert.ok(!JSON.stringify(body).includes(secret));
  assert.ok(!JSON.stringify(body).includes('private destination'));
  bodies.push(JSON.parse(body.messages[1].content));
  if (requests === 1) return Response.json({ error:{message:'tool call required'} },{status:400});
  if (requests === 3) return new Response('', {status:429, headers:{'retry-after':'0'}});
  const fn = {name:'find',arguments:JSON.stringify({with:['paneer'],limits:['price<300']})};
  return Response.json({ choices:[{message:{tool_calls:[{function:fn}]}}],
    usage:{prompt_tokens:1510,completion_tokens:42,total_tokens:1552} });
};
await measureTurn(async () => {
  const claim = turnAllowance(provider);
  await assert.rejects(decide(provider, context, claim), {code:'INVALID_CALL'});
  const result = await decide(provider,context,claim,'INVALID_CALL');
  assert.deepEqual(result, { do: 'find', search: { with: ['paneer'], under_inr: 300 }, free: [] });
});
assert.equal(bodies[1]!.error,'INVALID_CALL');
assert.equal(attempts().filter(a=>a.reserved).length,2);
assert.ok(attempts().some(a => a.status === 400));
const report = turnRow.parse(JSON.parse(readFileSync(turnLog,'utf8')));
assert.equal(report.requests,2);
assert.equal(report.input,1510);
assert.equal(report.output,42);
turnAllowance(provider);
const claim = turnAllowance(provider);
assert.equal((await decide(provider,context,claim)).do,'find');
assert.equal(requests,4);
assert.equal(starts.size,1);
await assert.rejects(decide(provider, { ...context, text: '🍲'.repeat(1000) }, claim), {code:'CONTEXT_LIMIT'});
assert.equal(requests,4);
