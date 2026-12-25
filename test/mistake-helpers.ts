import { test } from 'node:test';
import assert from 'node:assert/strict';
import { others, requests, type Plan, type Request } from '../scripts/requests.ts';
import { replayed } from './request-helpers.ts';

// What a model typically gets wrong, tried on every request it could happen to. The right plan has one mistake in it, and the
// answer still has to be right, because their own words say what they mean. The real model has made most of these.

type Args = { with?: string[]; any?: string[]; without?: string[]; limits?: string[]; sort?: string; at?: string[]; about?: string[]; count?: number; rest?: string };
const lists = ['with', 'any', 'without', 'limits'] as const;
const compared = /[<>]/;
/** The same number of something else: a rating of the kitchen instead of the dish, minutes in the kitchen instead of minutes to the door. */
const measured = (from: string, to: string) => ({ name, args }: { name: string; args: Args }) => {
  const limits = args.limits?.map(limit => limit.replace(new RegExp(`^(any )?${from}\\b`), `$1${to}`));
  const sort = args.sort?.replace(new RegExp(`\\b${from}$`), to);
  return { name, args: { ...args, ...(limits && { limits }), ...(sort && { sort }) } };
};
const signs = (to: Record<string, string>) => ({ name, args }: { name: string; args: Args }) => ({ name, args: { ...args, limits: args.limits?.map(limit => limit.replace(/<=|>=|<|>/, sign => to[sign]!)) } });
/** One word of a phrase, such as "street" of "street food". */
const part = (which: 0 | -1) => ({ name, args }: { name: string; args: Args }) => {
  const cut = (words?: string[]) => words?.map(word => (word.includes(' ') && !/\d/.test(word) ? word.split(' ').at(which)! : word));
  return { name, args: { ...args, with: cut(args.with), any: cut(args.any), without: cut(args.without) } };
};
const tested = ({ with: all, limits, sort }: Args) => ({ ...(all && { with: all }), ...(limits && { limits: limits.filter(limit => compared.test(limit)) }), ...(sort && { sort }) });
const last = (request: Request) => (request.box.table?.find ?? {}) as Args;

const mistakes: Record<string, (plan: { name: string; args: Args }, request: Request) => { name: string; args: Args } | null> = {
  'less for more': signs({ '<=': '>=', '>=': '<=', '<': '>', '>': '<' }),
  '"under 300" with exactly 300 in it': signs({ '<=': '<', '>=': '>', '<': '<=', '>': '>=' }),
  'cooking time for the time until it is here': measured('minutes', 'cooking'),
  'the time until it is here for cooking time': measured('cooking', 'minutes'),
  'the rating of the kitchen for that of the dish': measured('rating', 'kitchen_rating'),
  'the rating of the dish for that of the kitchen': measured('kitchen_rating', 'rating'),
  'a price band for a price': measured('price', 'price_band'),
  'no limit at all': ({ name, args }) => (name === 'find' && args.limits?.some(limit => compared.test(limit)) ? { name, args: { ...args, limits: undefined } } : null),
  'no order': ({ name, args }) => (name === 'find' && args.sort ? { name, args: { ...args, sort: undefined } } : null),
  'a limit among the words': ({ name, args }) => (args.limits?.every(limit => compared.test(limit)) ? { name, args: { ...args, limits: undefined, with: [...args.with ?? [], ...args.limits] } } : null),
  'both for either': ({ name, args }) => (args.any ? { name, args: { ...args, any: undefined, with: [...args.with ?? [], ...args.any] } } : null),
  'either for both': ({ name, args }) => ((args.with?.length ?? 0) > 1 && !args.any ? { name, args: { ...args, with: undefined, any: args.with } } : null),
  'only the first word': part(0),
  'only the last word': part(-1),
  'a follow-up without the search before it': ({ name, args }, request) => {
    if (name !== 'find' || !request.box.table) return null;
    const change = { ...args, ...Object.fromEntries(lists.flatMap(list => (args[list] ? [[list, args[list].filter(word => !last(request)[list]?.includes(word))]] : []))) };
    return lists.some(list => change[list]?.length) || change.sort ? { name, args: change } : null;
  },
  'the search before next to a new one': ({ name, args }, request) => (name === 'find' && request.box.table ? { name, args: { ...args, ...Object.fromEntries(lists.flatMap(list => (last(request)[list] ? [[list, [...new Set([...last(request)[list]!, ...args[list] ?? []])]]] : []))) } } : null),
  'a new search for a question about the table': ({ name, args }) => (name === 'look' && args.at?.[0] === 'table' ? { name: 'find', args: tested(args) } : null),
  'the first dish for all of them': ({ name, args }) => (name === 'look' && args.at?.[0] === 'table' ? { name, args: { ...args, at: ['S1'] } } : null),
  'all dishes for the first two': ({ name, args }) => (name === 'look' && args.at?.length === 2 && args.at[0] === 'S1' ? { name, args: { ...args, at: ['table'] } } : null),
};

/** The same mistakes for a quarter of the requests, so that four files can share them. */
export function askWithMistakes(quarter: 0 | 1 | 2 | 3) {
  test(`typical mistakes of a model still lead to the right answer, part ${quarter + 1} of 4`, async t => {
    const plain = (args: Args) => JSON.parse(JSON.stringify(args)) as Args;
    const jobs = [...requests, ...others].filter((_, i) => i % 4 === quarter).flatMap(request => {
      const plan = { name: request.plan.name, args: plain(request.plan.args as Args) };
      return Object.entries(mistakes).flatMap(([what, spoil]) => {
        const spoiled = spoil(structuredClone(plan), request);
        const args = spoiled && plain(spoiled.args);
        if (!args || JSON.stringify([spoiled.name, args]) === JSON.stringify([plan.name, plan.args])) return [];
        const call = { name: spoiled.name, args } as unknown as Plan;
        return [{ request, calls: [call, call], what }];
      });
    });
    const { wrong } = await replayed(jobs);
    assert.equal(wrong, '');
    t.diagnostic(`${jobs.length} plans with a mistake in them`);
  });
}
