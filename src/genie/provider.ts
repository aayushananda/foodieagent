import { setTimeout as delay } from 'node:timers/promises';
import settings from './settings.json' with { type: 'json' };
import { failedCall } from './recover.ts';
import { groqAttempt, groqUsage } from './metrics.ts';
import { blocked, limitsFor, models, reserve } from './allowance.ts';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import { Problem } from '../errors.ts';
import type { ToolName } from '../contract.ts';
import type { Gateway } from './client.ts';

export type Action = ToolName | 'check_dish' | 'opening_hours' | 'ask_question' | 'reply' | 'change_limit';
export type Proposal = { name: string; args: Record<string, unknown> };
export type ModelRequest = {
  intent: string; functions: { name: Action; parameters: object; description?: string }[];
  toolChoice?: 'auto'|'required'; system?: string; claimRetry?: () => void; inputTokens?: number;
};
export type Provider = {
  label: string;
  mode?: 'rules' | 'model';
  protocol?: 'labels';
  timeoutMs?: number;
  // An adapter may support only a subset of plans. The controller binds explicit
  // selections, edits and quotes to MCP directly when no planner is required.
  plans?: readonly Action[];
  propose: (request: ModelRequest, scenario: string) => Promise<Proposal>;
};
// Rules mode projects only normalized constraints and a public dish ID.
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

export const searchPlans = ['search_restaurants'] as const;
export function groqPayload({ functions, intent, system, toolChoice }: ModelRequest) {
  return {
    model: models.groq, messages: [{ role: 'system', content: system ?? instruction }, { role: 'user', content: intent }],
    tools: functions.map(f => ({ type: 'function', function: f })), tool_choice: toolChoice ?? 'required',
    parallel_tool_calls: false, max_completion_tokens: system ? 800 : settings.groq.maxCompletionTokens, reasoning_effort: 'low',
  };
}
export const estimateTokens = (json: string) => Math.ceil(Buffer.byteLength(json) / 4);

export const disabled: Provider = { plans: searchPlans, label: 'Model unavailable', async propose() { throw unavailable(); } };

export function configuredProvider(env: NodeJS.ProcessEnv = process.env): Provider {
  const route = env.LLM_PROVIDER ?? 'groq';
  if (route !== 'groq' && route !== 'gemini') return disabled;
  const gemini = route === 'gemini';
  const key = gemini ? env.GEMINI_API_KEY : env.GROQ_API_KEY;
  const model = models[route];
  const requested = gemini ? env.GEMINI_MODEL : env.GROQ_MODEL;
  if (!key || (requested && requested !== model)) return disabled;
  const limits = limitsFor(route, env);
  if (!limits) return disabled;
  const mode = env.GENIE_MODE === 'model' && !gemini ? 'model' : 'rules';
  const attemptMs = mode === 'model' ? 8000 : gemini ? 40_000 : 12_000;
  return {
    mode, protocol: mode==='model'?'labels':undefined, plans: searchPlans,
    timeoutMs: 2 * attemptMs + 8100,
    label: (gemini ? 'Gemini' : 'Groq') + ' · ' + model,
    async propose(request) {
      const { functions, intent } = request;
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
      } : groqPayload(request));
      // Retry only a rejected inference call. This never retries a commerce operation.
      const estimate = gemini ? 0 : (request.inputTokens ?? estimateTokens(body)) +
        (request.system ? 800 : settings.groq.maxCompletionTokens);
      const send = async (retried: boolean): Promise<Proposal> => {
        const record = reserve(route, limits, estimate);
        const signal = AbortSignal.timeout(attemptMs);
        if (!gemini) groqAttempt();
        const res = await fetch(url, { method: 'POST', headers, body, redirect: 'error', signal })
          .catch((error: unknown) => {
            const code = (error as { cause?: { code?: string } }).cause?.code;
            const failure = error instanceof Error && error.name === 'TimeoutError' ? 'timeout' :
              code && /^(ENOTFOUND|ECONNRESET|ECONNREFUSED|EAI_AGAIN|ETIMEDOUT|UND_ERR_CONNECT_TIMEOUT)$/.test(code) ? code : 'transport';
            if (!gemini) groqUsage();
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
          const retry = res.headers.get('retry-after')?.trim();
          const retryMs = retry && /^\d+(\.\d+)?$/.test(retry) ? Math.ceil(Number(retry) * 1000) :
            retry && /^[A-Z][a-z]{2}, /.test(retry) && Number.isFinite(Date.parse(retry)) ?
              Math.max(0, Date.parse(retry) - Date.now()) : undefined;
          const daily = res.status === 429 && (/per day|daily|\b(?:rpd|tpd)\b/i.test(message) ||
            res.headers.get('x-ratelimit-remaining-requests') === '0');
          const wait = retryMs ?? (res.status === 429 ? 60_000 : 1500);
          const transient = [429,502,503,504].includes(res.status);
          record(res.status, { failure: daily ? 'daily_limit' : reason,
            ...(transient && { retryAt: Math.min(Number.MAX_SAFE_INTEGER, Date.now() + wait) }) });
          if (transient && !retried && wait <= 8000) {
            try { request.claimRetry?.(); }
            catch { throw res.status === 429 ? blocked(daily) : unavailable(); }
            await delay(wait + 100);
            return send(true);
          }
          if (res.status === 429) throw blocked(daily);
          if (res.status === 400 && request.system && !gemini) return failedCall(err,key,request);
          throw unavailable();
        }
        const reply = await res.json().catch(() => {
          if (!gemini) groqUsage();
          record(res.status, { failure: 'invalid_response' });
          throw unavailable();
        });
        const u = (gemini ? reply.usageMetadata : reply.usage) ?? {};
        if (!gemini) groqUsage(u.prompt_tokens, u.completion_tokens, u.prompt_tokens_details?.cached_tokens);
        record(res.status, gemini ? {
          used: u.totalTokenCount, input: u.promptTokenCount, output: u.candidatesTokenCount,
          reasoning: u.thoughtsTokenCount, cached: u.cachedContentTokenCount,
        } : {
          used: u.total_tokens, input: u.prompt_tokens, output: u.completion_tokens,
          reasoning: u.completion_tokens_details?.reasoning_tokens, cached: u.prompt_tokens_details?.cached_tokens,
        });
        const calls = gemini ? reply.candidates[0].content.parts.filter((p: { functionCall?: object }) => p.functionCall)
          : reply.choices[0].message.tool_calls;
        if (!gemini && !calls?.length && request.system && reply.choices?.[0]?.message?.content) {
          throw new Problem('LOOKUP_ONLY','Use the original request for a read-only lookup.');
        }
        if (calls?.length !== 1) throw new Problem('INVALID_CALL', 'One valid tool call required.');
        const f = gemini ? calls[0].functionCall : calls[0].function;
        return { name: f.name, args: gemini ? f.args ?? {} : JSON.parse(f.arguments) };
      };
      return send(false);
    },
  };
}

// Send only parameters present in this request, preserving their discovered types.
function requestedParameters(schema: object, args: object) {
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

export async function proposal(api: Pick<Gateway, 'schemas'>, provider: Provider, owner: string, action: Action, args: Record<string, unknown>) {
  if (provider.plans && !provider.plans.includes(action)) return args;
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
    functions: [{ name: action, parameters: requestedParameters(schema, args) }],
  };
  let answer: Proposal;
  let timer: NodeJS.Timeout | undefined;
  try {
    answer = await Promise.race([
      provider.propose(request, owner),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(unavailable()), (provider.timeoutMs ?? 12_000) + 1000); }),
    ]);
  } catch (error) {
    if (error instanceof Problem && ['GENIE_BUSY', 'GENIE_DAILY'].includes(error.code)) throw error;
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
