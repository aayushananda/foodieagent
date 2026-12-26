import { setTimeout as delay } from 'node:timers/promises';
import { failedCall } from './recover.ts';
import { groqAttempt, groqUsage } from './metrics.ts';
import { blocked, limitsFor, models, reserve } from './allowance.ts';
import { Problem } from '../errors.ts';

export type Action = 'find' | 'look' | 'change' | 'talk' | 'ask' | 'answer';
export type Proposal = { name: string; args: Record<string, unknown> };
export type ModelRequest = {
  /** The same for every message. */
  system: string; functions: { name: Action; parameters: object; description?: string }[];
  /** What changes from one message to the next. */
  intent: string;
  claimRetry?: () => void; inputTokens?: number;
};
export type Provider = {
  label: string;
  /** There is no model. Genie then only does what it can read without one. */
  off?: boolean;
  timeoutMs?: number;
  propose: (request: ModelRequest, owner: string) => Promise<Proposal>;
};
const unavailable = () => new Problem('PROVIDER_UNAVAILABLE', 'Model unavailable.');
/** So long a message waits for its turn when the minute is full. Whoever writes would rather wait a moment than write it again. */
const patience = 5000;
/** Tries again until there is room. Only a limit per minute passes by itself, and the one per day doesn't. */
async function patiently<T>(work: () => T, most: number, pause = 250): Promise<T> {
  for (let waited = pause; ; waited += pause) {
    try { return work(); }
    catch (error) {
      if (!(error instanceof Problem && error.code === 'GENIE_BUSY') || waited > most) throw error;
      await delay(pause);
    }
  }
}

/** Room to think and to answer. Most messages take about 300, and hardly any takes more than what is set aside for it. */
const [answerTokens, usually] = [2400, 800];
export function groqPayload({ functions, intent, system }: Pick<ModelRequest, 'functions' | 'intent' | 'system'>) {
  return {
    model: models.groq, messages: [{ role: 'system', content: system }, { role: 'user', content: intent }],
    tools: functions.map(f => ({ type: 'function', function: f })), tool_choice: 'required',
    // The same message gets the same answer every time.
    parallel_tool_calls: false, max_completion_tokens: answerTokens, reasoning_effort: 'medium', temperature: 0,
  };
}
export const estimateTokens = (json: string) => Math.ceil(Buffer.byteLength(json) / 4);

export const disabled: Provider = { off: true, label: 'Model unavailable', async propose() { throw unavailable(); } };

export function configuredProvider(env: NodeJS.ProcessEnv = process.env, wait = patience): Provider {
  const route = env.LLM_PROVIDER ?? 'groq';
  if (route !== 'groq' && route !== 'gemini') return disabled;
  const gemini = route === 'gemini';
  const key = gemini ? env.GEMINI_API_KEY : env.GROQ_API_KEY;
  const model = models[route];
  const requested = gemini ? env.GEMINI_MODEL : env.GROQ_MODEL;
  if (!key || (requested && requested !== model)) return disabled;
  const limits = limitsFor(route, env);
  if (!limits) return disabled;
  // The model is the normal way. This switches it off without taking the key away.
  if (env.GENIE_MODE === 'rules') return disabled;
  const attemptMs = gemini ? 40_000 : 8000;
  // The part of the last request that the provider still had in its cache. It keeps that for a few minutes, and it counts towards no limit.
  let warm = { tokens: 0, until: 0 };
  return {
    timeoutMs: 2 * attemptMs + 8100,
    label: (gemini ? 'Gemini' : 'Groq') + ' · ' + model,
    async propose(request) {
      const { functions, intent, system } = request;
      const url = gemini ? 'https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent'
        : 'https://api.groq.com/openai/v1/chat/completions';
      const headers = new Headers({ 'Content-Type': 'application/json' });
      if (gemini) headers.set('x-goog-api-key', key);
      else headers.set('Authorization', 'Bearer ' + key);
      const body = JSON.stringify(gemini ? {
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: intent }] }],
        generationConfig: { maxOutputTokens: answerTokens },
        tools: [{ functionDeclarations: functions.map(f => ({ name: f.name, description: f.description, parametersJsonSchema: f.parameters })) }],
        toolConfig: { functionCallingConfig: { mode: 'ANY' } },
      } : groqPayload(request));
      // Retry only a rejected inference call. This never retries a commerce operation.
      const known = Date.now() < warm.until ? warm.tokens : 0;
      const estimate = gemini ? 0 : Math.max(0, (request.inputTokens ?? estimateTokens(body)) - known) + usually;
      const send = async (retried: boolean): Promise<Proposal> => {
        const record = await patiently(() => reserve(route, limits, estimate), wait);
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
          if (res.status === 400 && !gemini) return failedCall(err, key, request);
          throw unavailable();
        }
        const reply = await res.json().catch(() => {
          if (!gemini) groqUsage();
          record(res.status, { failure: 'invalid_response' });
          throw unavailable();
        });
        const u = (gemini ? reply.usageMetadata : reply.usage) ?? {};
        if (!gemini) groqUsage(u.prompt_tokens, u.completion_tokens, u.prompt_tokens_details?.cached_tokens);
        warm = { tokens: u.prompt_tokens_details?.cached_tokens ?? 0, until: Date.now() + 240_000 };
        record(res.status, gemini ? {
          used: u.totalTokenCount, input: u.promptTokenCount, output: u.candidatesTokenCount,
          reasoning: u.thoughtsTokenCount, cached: u.cachedContentTokenCount,
        } : {
          // What the provider still has in its cache doesn't count towards any limit.
          used: u.total_tokens === undefined ? undefined : u.total_tokens - (u.prompt_tokens_details?.cached_tokens ?? 0), input: u.prompt_tokens, output: u.completion_tokens,
          reasoning: u.completion_tokens_details?.reasoning_tokens, cached: u.prompt_tokens_details?.cached_tokens,
        });
        const calls = gemini ? reply.candidates[0].content.parts.filter((p: { functionCall?: object }) => p.functionCall)
          : reply.choices[0].message.tool_calls;
        if (calls?.length !== 1) throw new Problem('INVALID_CALL', 'One valid tool call required.');
        const f = gemini ? calls[0].functionCall : calls[0].function;
        return { name: f.name, args: gemini ? f.args ?? {} : JSON.parse(f.arguments) };
      };
      return send(false);
    },
  };
}
