// Temporary cwd with an empty environment. The test intercepts every dispatch.
import { serverConfig } from '../src/genie/config.ts';
import { attempts } from '../src/genie/allowance.ts';
const counts: number[] = [];
for (const route of ['groq','gemini']) {
  let dispatched = 0;
  globalThis.fetch = async () => {
    dispatched++;
    throw new Error('Synthetic disconnect');
  };
  const { provider } = serverConfig({
    LLM_PROVIDER: route, LLM_FREE_CONFIRMED: route, LLM_REMAINING_REQUESTS: '200', LLM_REMAINING_TOKENS: '1000000',
  }, { GROQ_API_KEY: 'test', GEMINI_API_KEY: 'test' });
  for (let i=0; i<12; i++) await provider.propose({ intent: '', functions: [] }, 'dummy').catch(() => {});
  counts.push(dispatched);
}
console.log(JSON.stringify([...counts, attempts().length]));
