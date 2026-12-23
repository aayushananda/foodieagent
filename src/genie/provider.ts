import { setTimeout as delay } from 'node:timers/promises';
import { models, reserve } from './allowance.ts';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { Problem } from '../errors.ts';
import type { Gateway } from './client.ts';

export type Action = 'search_restaurants' | 'add_to_cart' | 'preview_order';
export type Proposal = { name: string; args: Record<string, unknown> };
export type ModelRequest = { intent: string; functions: { name: Action; parameters: object }[] };
export type Provider = {
  label: string;
  timeoutMs?: number;
  propose: (request: ModelRequest, scenario: string) => Promise<Proposal>;
};
// Only normalized user constraints and the selected public dish ID may leave the server.
// Keep function arguments, internal line handles and consent under independent controller checks.
export const meanings = {
  restaurant_id: 'requested restaurant code', offset: 'number of matching meals already shown',
  query: 'meal to look for', cuisine: 'cuisine requested', quantity: 'number of portions',
  limit: 'maximum suggestions to show', min_spice: 'spice level at least', max_spice: 'spice level at most',
  under_inr: 'total strictly below this many rupees', max_price_inr: 'total at most this many rupees',
  max_eta_minutes: 'deliver within this many minutes', veg_only: 'vegetarian only', jain_only: 'Jain only',
  exclude_allergens: 'avoid these allergens', operation: 'requested change', dish_id: 'selected dish code',
  switch_restaurant: 'user requested switching kitchens',
  additional_items: 'other selected items with exact quantities in the same basket',
} as const;
const instruction = 'Translate the user request into a single local function call using the supplied schema. Map each stated requirement to its matching parameter. Omit unstated options and defaults, including operation for a simple addition. The server binds any required basket line. Never assume approval, change quantities or substitute dishes. Return no prose.';
const unavailable = () => new Problem('PROVIDER_UNAVAILABLE', 'Model unavailable.');

export const disabled: Provider = { label: 'Model unavailable', async propose() { throw unavailable(); } };

export function configuredProvider(env: NodeJS.ProcessEnv = process.env): Provider {
  const route = env.LLM_PROVIDER ?? 'groq';
  if (route !== 'groq' && route !== 'gemini') return disabled;
  const gemini = route === 'gemini';
  const key = gemini ? env.GEMINI_API_KEY : env.GROQ_API_KEY;
  const model = models[route];
  const requested = gemini ? env.GEMINI_MODEL : env.GROQ_MODEL;
  if (!key || (requested && requested !== model)) return disabled;
  const limit = env.GENIE_DAILY_LIMIT ?? '20';
  if (!/^\d+$/.test(limit) || !Number.isSafeInteger(Number(limit))) return disabled;
  const timeoutMs = gemini ? 40_000 : 12_000;
  return {
    timeoutMs,
    label: (gemini ? 'Gemini' : 'Groq') + ' · ' + model,
    async propose({ functions, intent }) {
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
      // Retry only a rejected inference call. This never retries a commerce operation.
      const signal = AbortSignal.timeout(timeoutMs);
      const deadline = Date.now() + timeoutMs;
      const send = async (retried: boolean): Promise<Proposal> => {
        signal.throwIfAborted();
        const record = reserve(route, Number(limit));
        const res = await fetch(url, { method: 'POST', headers, body, redirect: 'error', signal })
          .catch((error: unknown) => {
            const code = (error as { cause?: { code?: string } }).cause?.code;
            const failure = error instanceof Error && error.name === 'TimeoutError' ? 'timeout' :
              code && /^(ENOTFOUND|ECONNRESET|ECONNREFUSED|EAI_AGAIN|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT)$/.test(code) ? code : 'transport';
            record(0, { failure });
            throw unavailable();
          });
        if (!res.ok) {
          const err = (await res.json().catch(() => null))?.error;
          const message = String(err?.message ?? '');
          const reason = /high demand|overloaded|capacity|busy/i.test(message) ? 'overloaded' :
            err?.status === 'UNAVAILABLE' || res.status === 503 ? 'service_unavailable' :
            /model.*(?:not found|does not exist|not supported|unavailable|decommissioned)/i.test(message) ? 'model_unavailable' :
            /schema|parameters|properties/i.test(message) ? 'tool_schema' :
            /function.call|tool.call|tool.use/i.test(message) ? 'function_call' :
            /invalid.*key|key.*invalid/i.test(message) ? 'credential_rejected' :
            /tokens per minute/i.test(message) ? 'token_rate' :
            /quota|rate limit/i.test(message) ? 'quota_or_rate' : 'provider_error';
          const retry = res.headers.get('retry-after');
          const wait = retry && /^\d+(\.\d+)?$/.test(retry) ? Math.ceil(Number(retry) * 1000) :
            retry && Number.isFinite(Date.parse(retry)) ? Math.max(0, Date.parse(retry) - Date.now()) :
            res.status === 429 ? 60_000 : 1500;
          const transient = [429,502,503,504].includes(res.status);
          record(res.status, { failure: reason, ...(transient && { retryAt: Date.now() + wait }) });
          if (transient && !retried && wait <= 8000 && Date.now() + wait + 2000 < deadline) {
            await delay(wait + 100, undefined, { signal });
            return send(true);
          }
          throw unavailable();
        }
        const reply = await res.json().catch(() => {
          record(res.status, { failure: 'invalid_response' });
          throw unavailable();
        });
        const u = (gemini ? reply.usageMetadata : reply.usage) ?? {};
        record(res.status, gemini ? {
          used: u.totalTokenCount, input: u.promptTokenCount, output: u.candidatesTokenCount,
          reasoning: u.thoughtsTokenCount, cached: u.cachedContentTokenCount,
        } : {
          used: u.total_tokens, input: u.prompt_tokens, output: u.completion_tokens,
          reasoning: u.completion_tokens_details?.reasoning_tokens, cached: u.prompt_tokens_details?.cached_tokens,
        });
        const calls = gemini ? reply.candidates[0].content.parts.filter((p: { functionCall?: object }) => p.functionCall)
          : reply.choices[0].message.tool_calls;
        if (calls?.length !== 1) throw unavailable();
        const f = gemini ? calls[0].functionCall : calls[0].function;
        return { name: f.name, args: gemini ? f.args ?? {} : JSON.parse(f.arguments) };
      };
      return send(false);
    },
  };
}

// The MCP edit interface also accepts server-owned identifiers. The planner
// proposes only the requested edit fields. Keep their discovered types intact.
function editParameters(schema: object, args: object) {
  const source = (schema as { properties?: Record<string, object> }).properties;
  const required = Object.keys(args);
  const properties = Object.fromEntries(required.map(key => {
    if (!source?.[key] || !Object.hasOwn(meanings, key)) throw unavailable();
    return [key, key === 'operation'
      ? { ...source[key], description: 'Requested edit. The server binds the existing basket line.' }
      : source[key]];
  }));
  return { type: 'object', properties, required, additionalProperties: false };
}

export async function proposal(api: Pick<Gateway, 'schemas'>, provider: Provider, owner: string, action: Action, args: object) {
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
    intent: JSON.stringify({ task, requirements }),
    functions: [{ name: action, parameters: action === 'add_to_cart' ? editParameters(schema, args) : schema }],
  };
  let answer: Proposal;
  let timer: NodeJS.Timeout | undefined;
  try {
    answer = await Promise.race([
      provider.propose(request, owner),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(unavailable()), (provider.timeoutMs ?? 12_000) + 1000); }),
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
