import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { measured, models } from './allowance.ts';
import { configuredProvider, disabled } from './provider.ts';

// Only the two credential fields may come from disk. Authorization and measured
// quotas must belong to this one launch, never a shared dotenv file or the UI.
export function serverConfig(env: NodeJS.ProcessEnv, file: NodeJS.ProcessEnv) {
  const name = env.LLM_PROVIDER;
  const route = name === 'groq' || name === 'gemini' ? name : undefined;
  const keys = { groq: file.GROQ_API_KEY, gemini: file.GEMINI_API_KEY };
  const model = route === 'gemini' ? env.GEMINI_MODEL : env.GROQ_MODEL;
  const expected = route && (model === undefined || model === models[route]);
  const confirmed = !!route && env.LLM_FREE_CONFIRMED === route;
  const capacity = measured(env);
  const status = { groqPresent: !!keys.groq, geminiPresent: !!keys.gemini,
    confirmed, capacityPresent: !!capacity, allowedModel: !!expected };
  if (!route || !expected || !keys[route] || !confirmed || !capacity) return { status, provider: disabled };
  const provider = configuredProvider({
    LLM_PROVIDER: route, LLM_FREE_CONFIRMED: 'yes', [route === 'groq' ? 'GROQ_API_KEY' : 'GEMINI_API_KEY']: keys[route],
    LLM_REMAINING_REQUESTS: env.LLM_REMAINING_REQUESTS, LLM_REMAINING_TOKENS: env.LLM_REMAINING_TOKENS,
  });
  return { status, provider };
}
export function loadServerConfig() {
  return serverConfig(process.env, existsSync('.env') ? parseEnv(readFileSync('.env','utf8')) : {});
}
