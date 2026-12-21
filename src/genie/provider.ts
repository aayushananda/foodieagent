import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { Problem } from '../errors.ts';
import type { Gateway } from './client.ts';

export type Action = 'search_restaurants' | 'add_to_cart' | 'preview_order';
export type Proposal = { name: string; args: Record<string, unknown> };
export type ModelRequest = { intent: string; functions: { name: Action; parameters: object }[] };
export type Provider = {
  label: string;
  propose: (request: ModelRequest, scenario: string) => Promise<Proposal>;
};
// Only normalized user constraints and the selected public dish ID may leave the server.
// Keep function arguments, internal line handles and consent under independent controller checks.
export const meanings = {
  query: 'meal to look for', cuisine: 'cuisine requested', quantity: 'number of portions',
  limit: 'maximum suggestions to show', min_spice: 'spice level at least', max_spice: 'spice level at most',
  under_inr: 'total strictly below this many rupees', max_price_inr: 'total at most this many rupees',
  max_eta_minutes: 'deliver within this many minutes', veg_only: 'vegetarian only', jain_only: 'Jain only',
  exclude_allergens: 'avoid these allergens', operation: 'requested change', dish_id: 'selected dish code',
  switch_restaurant: 'user requested switching kitchens',
} as const;
const instruction = 'Translate the user request into a single local function call using the supplied schema. Map each stated requirement to its matching parameter. Omit unstated options and defaults, including operation for a simple addition. The server binds any required basket line. Never assume approval, change quantities or substitute dishes. Return no prose.';
const unavailable = () => new Problem('PROVIDER_UNAVAILABLE', 'Model unavailable.');

// Local pilot accounting, one process. Reserve pessimistically before sending,
// including uncertain requests. Nothing from the user's conversation is logged.
const file = '.local/pilot.jsonl';
type Entry = { scenario: string; reserved: number; used?: number; throttle?: boolean };
function reserve(scenario: string, bytes: number) {
  const entries: Entry[] = existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').map(row => JSON.parse(row)) : [];
  const id = createHash('sha256').update(scenario).digest('hex');
  const remaining = [Number(process.env.LLM_REMAINING_REQUESTS), Number(process.env.LLM_REMAINING_TOKENS)];
  if (!remaining.every(n => Number.isSafeInteger(n) && n > 0)) throw unavailable();
  const allowance = Math.min(25, Math.floor(remaining[0]! / 2));
  const tokens = Math.floor(remaining[1]! / 2);
  const count = entries.filter(row => row.reserved > 0).length;
  const reserved = bytes + 2048;
  if (!(count < allowance && entries.reduce((n, row) => n + row.reserved, reserved) <= tokens) ||
      new Set([...entries.map(row => row.scenario), id]).size > 5 ||
      entries.filter(row => row.throttle).length >= 2) throw unavailable();
  mkdirSync('.local', { recursive: true });
  const record = (row: Entry) => appendFileSync(file, JSON.stringify(row) + '\n', { mode: 0o600 });
  record({ scenario: id, reserved });
  return (used?: number, throttle = false) => record({ scenario: id, reserved: 0, used, throttle });
}

export function configuredProvider(): Provider {
  const gemini = process.env.LLM_PROVIDER === 'gemini';
  const model = gemini ? process.env.GEMINI_MODEL ?? 'gemini-3.5-flash-lite' :
    process.env.GROQ_MODEL ?? 'openai/gpt-oss-120b';
  const key = gemini ? process.env.GEMINI_API_KEY : process.env.GROQ_API_KEY;
  if (!key || process.env.LLM_FREE_CONFIRMED !== 'yes' ||
      !['groq','gemini'].includes(process.env.LLM_PROVIDER ?? 'groq') ||
      !/^[\w./-]+$/.test(model) || (gemini && !['gemini-3.8-flash','gemini-3.5-flash-lite'].includes(model))) {
    return { label: 'Model unavailable', async propose() { throw unavailable(); } };
  }
  return {
    label: (gemini ? 'Gemini' : 'Groq') + ' · ' + model,
    async propose({ functions, intent }, scenario) {
      const url = gemini ? 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent'
        : 'https://api.groq.com/openai/v1/chat/completions';
      const headers = new Headers({ 'Content-Type': 'application/json' });
      if (gemini) headers.set('x-goog-api-key', key);
      else headers.set('Authorization', 'Bearer ' + key);
      const body = JSON.stringify(gemini ? {
        systemInstruction: { parts: [{ text: instruction }] },
        contents: [{ role: 'user', parts: [{ text: intent }] }],
        generationConfig: { maxOutputTokens: 1024 },
        tools: [{ functionDeclarations: functions.map(f => ({ name: f.name, parametersJsonSchema: f.parameters })) }],
        toolConfig: { functionCallingConfig: { mode: 'ANY' } },
      } : {
        model, messages: [{ role: 'system', content: instruction }, { role: 'user', content: intent }],
        tools: functions.map(f => ({ type: 'function', function: f })), tool_choice: 'required',
        parallel_tool_calls: false, max_completion_tokens: 1024, reasoning_effort: 'low',
      });
      const record = reserve(scenario, Buffer.byteLength(body));
      const res = await fetch(url, { method: 'POST', headers, body, redirect: 'error', signal: AbortSignal.timeout(12_000) });
      if (!res.ok) {
        record(undefined, res.status === 429);
        throw unavailable();
      }
      const reply = await res.json();
      record(gemini ? reply.usageMetadata?.totalTokenCount : reply.usage?.total_tokens);
      const calls = gemini ? reply.candidates[0].content.parts.filter((p: { functionCall?: object }) => p.functionCall)
        : reply.choices[0].message.tool_calls;
      if (calls?.length !== 1) throw unavailable();
      const f = gemini ? calls[0].functionCall : calls[0].function;
      return { name: f.name, args: gemini ? f.args ?? {} : JSON.parse(f.arguments) };
    },
  };
}

export async function proposal(api: Gateway, provider: Provider, owner: string, action: Action, args: object) {
  const schema = api.schemas.get(action);
  if (!schema) throw unavailable();
  const task = action === 'search_restaurants' ? 'Find matching meals' :
    action === 'add_to_cart' ? ('operation' in args ? 'Edit the selected basket line' : 'Add this selection') :
    'Review the basket';
  const requirements = Object.fromEntries(Object.entries(args).map(([key, value]) => {
    const meaning = meanings[key as keyof typeof meanings];
    if (!meaning) throw unavailable();
    return [meaning, value];
  }));
  const request: ModelRequest = {
    intent: JSON.stringify({ task, requirements }), functions: [{ name: action, parameters: schema }],
  };
  let answer: Proposal;
  let timer: NodeJS.Timeout | undefined;
  try {
    answer = await Promise.race([
      provider.propose(request, owner),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(unavailable()), 13_000); }),
    ]);
  } catch {
    throw unavailable();
  } finally {
    clearTimeout(timer);
  }
  if (answer.name !== action || !z.record(z.string(), z.unknown()).safeParse(answer.args).success ||
      !isDeepStrictEqual(answer.args, JSON.parse(JSON.stringify(args)))) {
    throw new Problem('UNWANTED_ACTION', 'The proposed action did not match the request.');
  }
  return answer.args;
}
