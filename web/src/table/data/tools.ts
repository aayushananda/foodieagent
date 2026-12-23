import type { Step } from '../types.ts';

/** Plain words for each of Twiggy's eight MCP tools: what to say while one runs, and what to write in the steps afterwards. */
export const TOOLS = {
  search_restaurants: { busy: 'Looking through the kitchens', done: 'Looked for dishes', icon: 'look' },
  get_menu: { busy: 'Reading the menu', done: 'Read the menu', icon: 'look' },
  add_to_cart: { busy: 'Adding it to your order', done: 'Put it in your order', icon: 'bag' },
  view_cart: { busy: 'Checking your order', done: 'Checked your order', icon: 'bag' },
  preview_order: { busy: 'Working out the total', done: 'Worked out the total', icon: 'hold' },
  place_order: { busy: 'Placing your order', done: 'Placed your order, after your yes', icon: 'check' },
  track_order: { busy: 'Checking where it is', done: 'Checked where your order is', icon: 'look' },
  cancel_order: { busy: 'Cancelling it', done: 'Cancelled your order', icon: 'check' },
} as const satisfies Record<string, { busy: string; done: string; icon: Step['icon'] }>;

export type Tool = keyof typeof TOOLS;

/**
 * One line in "You and Genie". `detail` says what was asked for or what came back, in words a customer understands.
 * Never put a prompt, a token, a key or a raw ID in it.
 */
export function stepFor(tool: Tool, detail: string, ok = true, title: string = TOOLS[tool].done): Step {
  return ok
    ? { icon: TOOLS[tool].icon, title, detail: `${tool}: ${detail}` }
    : { icon: 'fail', title: `${title}: didn't work`, detail: `${tool}: ${detail}` };
}
