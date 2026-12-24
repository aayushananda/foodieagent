import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { configuredProvider } from '../src/genie/provider.ts';
import { attempts } from '../src/genie/allowance.ts';
import { measureTurn, turnLog, turnRow } from '../src/genie/metrics.ts';
import { decide, turnAllowance, type Facts } from '../src/genie/planner.ts';

const secret = randomUUID();
const provider = configuredProvider({ LLM_PROVIDER: 'groq', GROQ_API_KEY: secret, GENIE_MODE: 'model' });
const context = {
  user: { city:'Pune', allergens:[], diet:'veg', budget_paise:50000, address:'private destination' },
  cart:{ lines:[], total_inr:0 }, filters:{}, previous:{}, choices:[], orders:[],
  catalog:{ kitchens:[], local_time:'22 Dec 2026, 14:42' }, text:'Please help me choose. private destination',
} as unknown as Facts;
const bodies: {data: Record<string,unknown>; size: number}[] = [];
let requests = 0;
globalThis.fetch = async (url, init) => {
  requests++;
  assert.equal(new URL(String(url)).hostname, 'api.groq.com');
  const body = JSON.parse(String(init?.body));
  assert.equal(body.tools.length, 11);
  assert.equal(body.tool_choice, 'required');
  assert.equal(body.parallel_tool_calls, false);
  assert.equal(body.reasoning_effort, 'low');
  assert.equal(body.max_completion_tokens, 800);
  assert.ok(!JSON.stringify(body).includes(secret));
  assert.ok(!JSON.stringify(body).includes('private destination'));
  bodies.push({data: JSON.parse(body.messages[1].content),size: String(init?.body).length});
  if (requests === 1) return Response.json({ error:{message:'tool call required'} },{status:400});
  if (requests === 3) return new Response('', {status:429, headers:{'retry-after':'0'}});
  const fn = {name:'ask_question',arguments:JSON.stringify({topic:'preferences'})};
  return Response.json({ choices:[{message:{tool_calls:[{function:fn}]}}],
    usage:{prompt_tokens:1510,completion_tokens:42,total_tokens:1552} });
};
await measureTurn(async () => {
  const claim = turnAllowance(provider);
  await assert.rejects(decide(provider, context, claim), {code:'INVALID_CALL'});
  const result = await decide(provider,context,claim,'INVALID_CALL');
  assert.equal(result.name, 'ask_question');
});
assert.equal(bodies[1]!.data.error,'INVALID_CALL');
assert.equal(attempts().filter(a=>a.reserved).length,2);
assert.ok(attempts().some(a => a.status === 400));
const report = turnRow.parse(JSON.parse(readFileSync(turnLog,'utf8')));
assert.equal(report.requests,2);
assert.equal(report.input,1510);
assert.equal(report.output,42);
turnAllowance(provider);
const claim = turnAllowance(provider);
assert.equal((await decide(provider,context,claim)).name,'ask_question');
assert.equal(requests,4);
await assert.rejects(decide(provider, { ...context, text: '🍲'.repeat(1000) }, claim), {code:'CONTEXT_LIMIT'});
assert.equal(requests,4);
