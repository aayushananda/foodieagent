import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { models } from './allowance.ts';
import { configuredProvider, disabled } from './provider.ts';

// Select one route at launch. Keep credentials on the server.
export function serverConfig(env: NodeJS.ProcessEnv, file: NodeJS.ProcessEnv) {
  const name = env.LLM_PROVIDER;
  const route = name === 'groq' || name === 'gemini' ? name : undefined;
  const keys = { groq: file.GROQ_API_KEY, gemini: file.GEMINI_API_KEY };
  const model = route === 'gemini' ? env.GEMINI_MODEL : env.GROQ_MODEL;
  const expected = route && (model === undefined || model === models[route]);
  const status = { groqPresent: !!keys.groq, geminiPresent: !!keys.gemini, allowedModel: !!expected };
  if (!route || !expected || !keys[route]) return { status, provider: disabled };
  const provider = configuredProvider({
    LLM_PROVIDER: route, [route === 'groq' ? 'GROQ_API_KEY' : 'GEMINI_API_KEY']: keys[route],
  });
  return { status, provider };
}
export function loadServerConfig(route = process.env.LLM_PROVIDER) {
  return serverConfig({ ...process.env, LLM_PROVIDER: route }, existsSync('.env') ? parseEnv(readFileSync('.env','utf8')) : {});
}
