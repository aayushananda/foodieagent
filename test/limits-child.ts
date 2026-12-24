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
    // Exercise the original 20-attempt pilot across restarts without a tighter minute cap.
    LLM_PROVIDER: route, GENIE_DAILY_LIMIT: '20', GROQ_RPM: '20', GROQ_TPM: '40000',
  }, { GROQ_API_KEY: 'test', GEMINI_API_KEY: 'test' });
  for (let i=0; i<12; i++) await provider.propose({ system: '', intent: '', functions: [] }, 'dummy').catch(() => {});
  counts.push(dispatched);
}
console.log(JSON.stringify([...counts, attempts().filter(a => a.reserved).length]));
