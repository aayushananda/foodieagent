import { WebClient } from './web-client.ts';
import { performance } from 'node:perf_hooks';
const online = process.argv.includes('--configured');
const client = new WebClient(online ? 3100 : 3101);
await client.signup();
try {
  const initial = await client.read();
  console.log(initial.provider, '· local HTTP MCP · live clock · organizer catalog');
  const turns = process.argv.slice(2).filter(text => text !== '--configured');
  for (const text of turns.length ? turns : ['Find a spicy veg meal under ₹300 within 30 minutes, no peanuts']) {
    const start = performance.now();
    const state = await client.say(text);
    console.log({ ms: Math.round(performance.now() - start), tools: client.tools, reply: state.message,
      choices: state.choices.map(m => [m.name, m.total, m.eta]), total: state.cart.total, order: state.order?.status });
    if (online && (initial.provider === 'Model unavailable' || state.message?.includes('model did not respond'))) {
      console.error('BLOCKED · Check the selected provider, its service status and remaining experiment attempts.');
      process.exitCode = 2;
      break;
    }
  }
} finally {
  await client.request('auth/logout', {});
}
