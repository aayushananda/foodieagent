// Small sums that the scripts of this folder share.
/** Groq's price for openai/gpt-oss-120b on 26 December 2026, in dollars for a million tokens. */
export const price = { input: 0.33, cached: 0.17, output: 0.71 };
export const costOf = t => ((t.input - t.cached) * price.input + t.cached * price.cached + t.output * price.output) / 1e6;
export const sum = (list, of) => list.reduce((total, x) => total + of(x), 0);
export const seconds = ms => (ms / 1000).toFixed(1);
export const many = n => Math.round(n).toLocaleString('en-US');
/** The value that this share of all values doesn't exceed. */
export const at = (list, share) => [...list].sort((a, b) => a - b)[Math.ceil(share * list.length) - 1];
export const table = (head, rows) => [head, head.map(() => '---'), ...rows].map(row => `| ${row.join(' | ')} |`).join('\n');
