import type { Provider } from '../src/genie/provider.ts';
import { talk } from './table-helpers.ts';

// A conversation with a model that sends exactly the calls it is told to send.

export type Call = { name: string; args: object };
export const find = (args: object = {}): Call => ({ name: 'find', args });
export const look = (args: object = {}): Call => ({ name: 'look', args });
export const change = (what: string, args: object = {}): Call => ({ name: 'change', args: { do: what, ...args } });
export const said = (about: string): Call => ({ name: 'talk', args: { about } });

/** The calls come in this order. Once they are used up, nobody answers. */
export async function guided(t: Parameters<typeof talk>[0]) {
  let calls: Call[] = [];
  const provider: Provider = { label: 'Offline', async propose() {
    const call = calls.shift();
    if (!call) throw new Error('Nobody answers.');
    return structuredClone(call) as { name: string; args: Record<string, unknown> };
  } };
  const page = await talk(t, { provider });
  return { ...page, say: (text: string, ...sent: Call[]) => { calls = sent; return page.say(text); } };
}
