import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { models } from './allowance.ts';
import { configuredProvider, disabled } from './provider.ts';

// Select one route at launch. Keep credentials on the server.
export function serverConfig(env: NodeJS.ProcessEnv, file: NodeJS.ProcessEnv) {
  const name = env.LLM_PROVIDER ?? file.LLM_PROVIDER;
  const route = name === 'groq' || name === 'gemini' ? name : undefined;
  const keys = {
    groq: env.GROQ_API_KEY ?? file.GROQ_API_KEY,
    gemini: env.GEMINI_API_KEY ?? file.GEMINI_API_KEY,
  };
  const model = route === 'gemini' ? env.GEMINI_MODEL ?? file.GEMINI_MODEL : env.GROQ_MODEL ?? file.GROQ_MODEL;
  const expected = route && (model === undefined || model === models[route]);
  const status = { groqPresent: !!keys.groq, geminiPresent: !!keys.gemini, allowedModel: !!expected };
  if (!route || !expected || !keys[route]) return { status, provider: disabled };
  const provider = configuredProvider({
    GENIE_MODE: env.GENIE_MODE ?? file.GENIE_MODE,
    GROQ_RPM: env.GROQ_RPM ?? file.GROQ_RPM,
    GROQ_RPD: env.GROQ_RPD ?? file.GROQ_RPD,
    GROQ_TPM: env.GROQ_TPM ?? file.GROQ_TPM,
    GROQ_TPD: env.GROQ_TPD ?? file.GROQ_TPD,
    GENIE_DAILY_LIMIT: env.GENIE_DAILY_LIMIT ?? file.GENIE_DAILY_LIMIT,
    LLM_PROVIDER: route, [route === 'groq' ? 'GROQ_API_KEY' : 'GEMINI_API_KEY']: keys[route],
  });
  return { status, provider };
}
export function loadServerConfig(route = process.env.LLM_PROVIDER) {
  return serverConfig({ ...process.env, LLM_PROVIDER: route }, existsSync('.env') ? parseEnv(readFileSync('.env','utf8')) : {});
}
