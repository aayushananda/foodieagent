import { z } from 'zod';
import type { SearchInput } from '../contract.ts';
import { Problem } from '../errors.ts';
import { phrased } from '../phrases.ts';
import { meaningOf, present, settled, sortOf, spicy, tighter, UNLISTED, type Field, type Range, type Ranges, type Sort } from '../wants.ts';
import { partName } from './baskets.ts';
import type { ModelRequest } from './provider.ts';
import { tidy } from './recover.ts';
import { topicNames, type Topic } from './service.ts';
import type { Requirement } from './store.ts';

// What a message means, in the few words that Genie's model has for it. It picks one of five tools and fills in plain words,
// numbers and labels. It never sees an ID, never writes a sentence for the customer, and never changes anything by itself.

/** Every number of a dish and its kitchen, by the short name that the model uses. */
export const numbers = {
  price: 'total_inr', minutes: 'eta_minutes', spice: 'spice_level', rating: 'dish_rating', kitchen_rating: 'rating', km: 'distance_km', price_band: 'price_band', cooking: 'prep_minutes',
} as const satisfies Record<string, Field>;
export type NumberName = keyof typeof numbers;
const nameOf = Object.fromEntries(Object.entries(numbers).map(([name, field]) => [field, name])) as Record<Field, NumberName>;
/** Everything that a look can tell besides those numbers. */
const facts = ['label', 'diet', 'size', 'kitchen', 'cuisine', 'hours', 'status', 'total', 'everything'] as const;
export type About = NumberName | (typeof facts)[number];
/** Other words that a model uses for these. */
const alias: [RegExp, About[]][] = [[/^(?:number|count|quantity|how_many|amount_of.*|name|names|dish|dishes)$/, []], [/^(?:distance\w*|how_far|far)$/, ['km']], [/^(?:time|eta\w*|arrival\w*|delivery\w*|duration|speed)$/, ['minutes']],
  [/^(?:cost|prices|rate)$/, ['price']], [/^(?:allerg\w*|ingredients?|labels|contents?|contains)$/, ['label']], [/^(?:stars?|ratings|dish_rating|reviews?)$/, ['rating']], [/^(?:restaurant|kitchen)_ratings?$/, ['kitchen_rating']],
  [/^(?:spicy|spiciness|spice_level|heat)$/, ['spice']], [/^(?:open\w*|closing\w*|timings?|hour)$/, ['hours']], [/^(?:restaurant|place|location|kitchens)$/, ['kitchen']], [/^(?:veg|vegetarian|jain|vegan)$/, ['diet']],
  [/^(?:bill|sum|amount|total_price)$/, ['total']], [/^(?:portions?|sizes)$/, ['size']], [/^(?:order_status|order|orders|tracking)$/, ['status']], [/^(?:prep\w*|cook\w*)$/, ['cooking']], [/^(?:details?|info\w*|description|all)$/, ['everything']]];

const word = z.string().trim().min(1).max(64);
const words = z.array(word).max(12).optional();
const limits = z.array(z.string().trim().min(3).max(48)).max(10).optional();
const count = z.int().min(1).max(99).optional();
const rest = z.string().trim().max(200).optional();
/** The end of a sentence that Genie says in their language: "The menu doesn't say …", "I can't …". */
const ending = z.string().trim().max(160).optional();
const wishes = { with: words, any: words, without: words, limits, sort: z.string().trim().max(48).optional(), open_at: z.string().trim().max(12).optional() };
const find = z.strictObject({ ...wishes, beside: word.optional(), count, together: z.array(z.strictObject({ dish: word, count })).max(6).optional(), always: words, more: z.boolean().optional(), new: z.boolean().optional(), cant: ending, rest });
const look = z.strictObject({ at: z.array(word).max(8).optional(), about: z.array(z.string().trim().max(24)).max(8).optional(), ...wishes, count, unknown: ending, cant: ending, rest });
const actions = ['add', 'set', 'more', 'less', 'remove', 'swap', 'empty', 'review', 'order', 'cancel', 'allow'] as const;
const change = z.strictObject({ do: z.enum(actions), dish: word.optional(), line: word.optional(), order: word.optional(), count, what: words, any_price: z.boolean().optional(), cant: ending, rest });
const talks = ['hello', 'help', 'thanks', 'no', 'other'] as const;
const talk = z.strictObject({ about: z.enum([...talks, ...topicNames]), unknown: ending, cant: ending, rest });
const ask = z.strictObject({ one: find, two: find });
const replies = ['yes', 'no', 'dish', 'count'] as const;
const reply = z.strictObject({ is: z.enum(replies), dish: word.optional(), count, rest });
export type FindArgs = z.infer<typeof find>;
export type LookArgs = z.infer<typeof look>;
export type ChangeArgs = z.infer<typeof change>;

const text = { type: 'string' };
const list = { type: 'array', items: text };
const whole = { type: 'integer' };
const object = (properties: object, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false });
const said = (of: object, description: string) => ({ ...of, description });
const same = { with: list, any: list, without: list, limits: list, sort: text, open_at: text };
const later = 'the other things they ask for in this message, copied word for word. Never a reason or a story';
const cannot = 'what they want and Twiggy can\'t do: later, note (a wish for the kitchen), contact, pickup, both, again, or a verb and more, the end of "I can\'t …"';
/** The same for every message, so that the provider can keep it in its cache. */
export const tools: ModelRequest['functions'] = [
  { name: 'find', description: 'Show dishes. Give the whole search, not only what is new.', parameters: object({
    with: said(list, 'each of these must fit: food, ingredient, allergen, cuisine, kitchen, size, veg, egg, meat, jain, spicy, mild, sweet'),
    any: said(list, 'one of these is enough'), without: said(list, 'none of these'),
    limits: said(list, `number limits: ${Object.keys(numbers).join(', ')} with <, <=, >, >= or a range, as in "price<300", "spice<=2", "minutes 20-30". minutes is until it arrives, cooking is until it is cooked, rating is the dish's own, km is how far the kitchen is. "any price" lifts one`),
    sort: said(text, 'least or most, and a number: "least price", "most rating"'), open_at: said(text, 'kitchens open at this time, "01:00"'), count: said(whole, 'portions, only when they say how many'),
    together: said({ type: 'array', items: object({ dish: text, count: whole }, ['dish']) }, 'two or three dishes for one order'), always: said(list, 'how they always eat: veg, jain, egg, vegan'),
    beside: said(text, 'S2, B1 or bill: other dishes to have with this one, from its kitchen. Put only what they name, such as naan or drinks, in with'),
    more: said({ type: 'boolean' }, 'other dishes for the same search'), new: said({ type: 'boolean' }, 'a wish of its own, that doesn\'t go on from last'), cant: said(text, cannot), rest: said(text, later),
  }) },
  { name: 'look', description: 'Answer a question. Changes nothing.', parameters: object({
    at: said(list, 'labels (S1, B1, R1), table, bill, orders, kitchens, or the name of a dish or kitchen'),
    about: said(list, `what to tell: ${facts.join(', ')}, or a number`), ...same, count: whole,
    unknown: said(text, 'what they ask and no menu says, in their language, as the end of "The menu doesn\'t say …": "if …", "how …", "what …". Never price, time, spice, diet or allergens'), cant: text, rest: text,
  }) },
  { name: 'change', description: 'Do something to the order, now.', parameters: object({
    do: { type: 'string', enum: [...actions] }, dish: said(text, 'S label to add or swap in, or several: "S2,S5"'), line: said(text, 'B label to set, remove or swap out, or several: "B1,B3"'), order: said(text, 'R label to cancel'),
    count: whole, what: said(list, 'for allow: what they can have again'), any_price: said({ type: 'boolean' }, 'they say that their price or budget no longer counts'), cant: text, rest: text,
  }, ['do']) },
  { name: 'talk', description: 'Hello, help, thanks, no, a question about Twiggy itself, or nothing to do with food.', parameters: object({
    about: said({ type: 'string', enum: [...talks, ...topicNames] }, 'later: for another day or time. note: a wish for the kitchen. contact: call or talk to somebody. both: two kitchens in one order. again: repeat an old order. until: how long they can cancel. least: smallest order. size: how much is in a portion. areas: which cities'),
    unknown: text, cant: text, rest: text,
  }, ['about']) },
  { name: 'ask', description: 'The message can mean two things. Give both as searches with the fields of find.', parameters: object({ one: { type: 'object' }, two: { type: 'object' } }, ['one', 'two']) },
];
/** Goes along only when Genie has just asked something. The model says whether their message answers that, and code checks it once more. */
export const replyTool: ModelRequest['functions'][number] = { name: 'answer', description: 'Their message answers what Genie has "asked". "wants" says what that can be. yes: any clear yes, such as "looks good, order it", "go for it" or "haan bhai, mangwa do". ' +
  'With an if, a but, a change, a doubt, a question or a "wait" in it, it is no yes, so use change, look or talk. dish: they pick one of the dishes that "wants" has, by name, price, place, or as "the cheapest one" or "the combo". That is never a new search.',
parameters: object({ is: { type: 'string', enum: [...replies] }, dish: said(text, 'its S or B label'), count: said(whole, 'portions, only when they say how many'), rest: said(text, later) }, ['is']) };

function wrong(): never { throw new Problem('INVALID_ARGUMENTS', 'Use only the fields of this tool.'); }
const names = Object.keys(numbers).join('|');
const amount = '₹?\\s*([\\d,]+(?:\\.\\d+)?)\\s*(?:min\\w*|km|rs\\.?|rupees|stars?)?';
const bound = new RegExp(`^(${names})\\s*(<=|>=|<|>|=|:)?\\s*${amount}$`);
const between = new RegExp(`^(${names})\\s*(?:=|:)?\\s*${amount}\\s*(?:-|–|to|and)\\s*${amount}$`);
const lifted = new RegExp(`^(?:any|no)\\s+(${names}|diet)$`);
export type Free = NumberName | 'diet';
/** "Healthy section" and "street food category" are healthy food and street food. */
const bare = (word: string) => word.replace(/[-_ ]+(?:section|category|categories|menu|type|style)$/i, '');
function rangesOf(limits: string[] = []): { ranges: Ranges; free: Free[] } {
  const ranges: Ranges = {};
  const free: Free[] = [];
  const add = (name: string, range: Range) => { const field = numbers[name as NumberName]; ranges[field] = tighter(ranges[field], range); };
  const value = (digits: string) => Number(digits.replaceAll(',', ''));
  for (const limit of limits) {
    const plain = limit.toLowerCase().replaceAll('≤', '<=').replaceAll('≥', '>=').trim();
    const [, only, sign, n] = plain.match(bound) ?? [];
    const [, both, low, high] = plain.match(between) ?? [];
    const open = plain.match(lifted)?.[1];
    if (open) free.push(open as Free);
    else if (both) add(both, { at_least: Math.min(value(low!), value(high!)), at_most: Math.max(value(low!), value(high!)) });
    else if (only) add(only, sign === '<' ? { under: value(n!) } : sign === '>' ? { over: value(n!) } : sign === '>=' ? { at_least: value(n!) } : sign === '<=' || only === 'price' || only === 'minutes' ? { at_most: value(n!) }
      : { at_least: value(n!), at_most: value(n!) });
    else wrong();
  }
  return { ranges, free };
}
const superlatives = new Map<string, [Field, boolean]>(([
  ['total_inr', false, 'cheapest,cheap,cheaper'], ['total_inr', true, 'priciest,most expensive'], ['eta_minutes', false, 'quickest,fastest,soonest'], ['eta_minutes', true, 'slowest'],
  ['spice_level', false, 'mildest,least spicy'], ['spice_level', true, 'spiciest,most spicy'], ['dish_rating', true, 'best,best rated,top rated,highest rated'], ['dish_rating', false, 'worst rated,lowest rated'],
  ['distance_km', false, 'nearest,closest'], ['distance_km', true, 'farthest,furthest'],
] satisfies [Field, boolean, string][]).flatMap(([field, down, words]) => words.split(',').map(word => [word, [field, down]] as [string, [Field, boolean]])));
function sortIn(sort: string | undefined): Sort | null {
  if (!sort) return null;
  const plain = sort.toLowerCase().replaceAll('_', ' ').trim();
  const [, way, name] = plain.match(/^(least|lowest|most|highest)\s+(.+)$/) ?? [];
  const field = name && numbers[name.replaceAll(' ', '_') as NumberName];
  if (field) return { by: field, down: way === 'most' || way === 'highest' };
  const [by, down] = superlatives.get(plain) ?? wrong();
  return { by, down };
}
/** "1 am" and "1:00" are 01:00. */
export function clockIn(time: string | undefined): string | undefined {
  if (!time) return undefined;
  if (/^(?:midnight|noon)$/i.test(time.trim())) return /noon/i.test(time) ? '12:00' : '00:00';
  const [, hour, minute = '00', half] = time.toLowerCase().trim().match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?$/) ?? wrong();
  const h = Number(hour) % (half ? 12 : 24) + (half === 'pm' ? 12 : 0);
  if (Number(hour) > 24 || Number(minute) > 59) wrong();
  return `${String(h).padStart(2, '0')}:${minute}`;
}

type Wishes = Pick<FindArgs, 'with' | 'any' | 'without' | 'limits' | 'sort' | 'open_at'>;
/** The model's words as a search. */
function searchOf(args: Wishes & { count?: number }): { search: SearchInput; free: Free[] } {
  // "spice>=4" is a limit, also where a model has put it with the words.
  const isLimit = (word: string) => /[<>=≤≥]/.test(word);
  const { ranges, free } = rangesOf([...args.limits ?? [], ...(args.with ?? []).filter(isLimit)]);
  const sort = sortIn(args.sort);
  return { free, search: settled(phrased(present({
    with: args.with?.filter(word => !isLimit(word)).map(bare), with_any: args.any?.map(bare), without: args.without, ranges: Object.keys(ranges).length ? ranges : undefined, quantity: args.count === 1 ? undefined : args.count,
    open_at: clockIn(args.open_at), sort_by: sort?.by, sort_order: sort ? sort.down ? 'desc' as const : 'asc' as const : undefined,
  }))) };
}

export type Eats = 'veg' | 'jain' | 'eggetarian' | 'vegan';
export type Find = {
  do: 'find'; search: SearchInput; parts?: Requirement[];
  /** Limits that no longer count. */
  free: Free[];
  /** The label of the dish that it should go with, or the bill. */
  beside?: string;
  /** How they eat, which holds for everything that comes after it. */
  always?: Eats;
  more?: boolean;
  /** Nothing of the last search belongs to it. */
  fresh?: boolean;
} & Aside;
/** What a plan can't do itself: something that no menu says, something that Twiggy can't do, and the next thing they ask for. */
type Aside = { unknown?: string; cant?: string; rest?: string };
export type Look = { do: 'look'; at: string[]; about: About[]; test: SearchInput | null; sort: Sort | null; open_at?: string; count?: number } & Aside;
export type Change = { do: 'change'; what: (typeof actions)[number]; dish?: string; line?: string; order?: string; count?: number; words: string[]; /** The price that they typed no longer counts. */ free?: boolean } & Aside;
export type Talk = { do: 'talk'; about: (typeof talks)[number] | Topic } & Aside;
export type Ask = { do: 'ask'; options: [Find, Find] };
export type Plan = Find | Look | Change | Talk | Ask;
/** What they say to Genie's last question. */
export type Reply = { do: 'answer'; is: (typeof replies)[number]; dish?: string; count?: number; rest?: string };

const aside = ({ unknown, cant, rest }: Aside): Aside => ({ ...(unknown && { unknown }), ...(cant && { cant }), ...(rest && { rest }) });
function finding(args: FindArgs): Find {
  const { search, free } = searchOf(args);
  const always = args.always?.map(word => ({ word, m: meaningOf(word) })).map(({ word, m }): Eats | null => (m.is === 'mark' ? ({ veg: 'veg', jain: 'jain', vegan: 'vegan', eggetarian: 'eggetarian', nonveg: null, meat: null } as const)[m.mark]
    : /^eggs?$/i.test(word) ? 'eggetarian' : null)).find(Boolean) ?? undefined;
  const parts = args.together?.map(({ dish, count = 1 }) => ({ name: partName(dish), quantity: count }));
  // One dish by itself is no set. It is a dish they want so many portions of.
  const [only] = parts ?? [];
  if (only && parts!.length === 1) {
    const alone = searchOf({ ...args, with: [...args.with ?? [], only.name], count: args.count ?? only.quantity });
    return { do: 'find', ...alone, ...(always && { always }), ...(args.new && { fresh: true }), ...aside(args) };
  }
  return { do: 'find', search, free, ...(parts?.length && { parts }), ...(always && { always }), ...(args.more && { more: true }), ...(args.new && { fresh: true }), ...(args.beside && { beside: args.beside }), ...aside(args) };
}

/** Checks what the model has sent. Whatever doesn't belong to one of the tools is refused as a whole. Without a question of Genie's there is nothing to `answer`. */
export function planOf(raw: { name: string; args: unknown }): Plan;
export function planOf(raw: { name: string; args: unknown }, asked: boolean): Plan | Reply;
export function planOf(raw: { name: string; args: unknown }, asked = false): Plan | Reply {
  const { name, args: given } = tidy(raw as { name: string; args: Record<string, unknown> });
  const check = <T>(schema: z.ZodType<T>): T => {
    const checked = schema.safeParse(given);
    return checked.success ? checked.data : wrong();
  };
  switch (name) {
    case 'find': return finding(check(find));
    case 'look': {
      const args = check(look);
      // "What time do they open?" has no time in it, and nothing to sort by.
      const clock = !args.open_at || /^\s*(?:\d|midnight|noon)/i.test(args.open_at);
      if (!clock || /open|hour|clos|earl|\?|time|tomorrow|morning/i.test(args.sort ?? '')) Object.assign(args, { about: [...new Set([...args.about ?? [], 'hours'])], sort: /open|hour|clos/i.test(args.sort ?? '') ? undefined : args.sort, open_at: clock ? args.open_at : undefined });
      const about = (args.about ?? []).flatMap(topic => {
        const plain = topic.toLowerCase().replaceAll(/[ -]/g, '_') as About;
        if (plain in numbers || (facts as readonly string[]).includes(plain)) return [plain];
        // Another word for the same thing isn't worth a second try, and neither is "how many": the answer counts them.
        const other = alias.find(([words]) => words.test(plain));
        return other ? other[1] : wrong();
      });
      const { search: { quantity: _count, sort_by, sort_order, open_at, ...test } } = searchOf({ ...args, count: undefined });
      return { do: 'look', at: args.at ?? [], about, test: Object.keys(test).length ? test : null, sort: sortOf({ sort_by, sort_order }), ...(open_at && { open_at }), ...(args.count && { count: args.count }), ...aside(args) };
    }
    case 'change': {
      const { do: what, what: words = [], any_price: free, ...more } = check(change);
      return { do: 'change', what, words, ...more, ...(free && { free }) };
    }
    case 'talk': return { do: 'talk', ...check(talk) };
    case 'ask': {
      const { one, two } = check(ask);
      return { do: 'ask', options: [finding(one), finding(two)] };
    }
    case 'answer': if (asked) return { do: 'answer', ...check(reply) };
    default: throw new Problem('UNKNOWN_ACTION', 'Unknown action.');
  }
}

/** A search in the model's own words. This is how it reads what is on the table now, and it can send it back with a change. */
export function inShort(search: SearchInput, parts?: Requirement[]): FindArgs {
  const { query, cuisine, veg_only, jain_only, exclude_allergens = [], max_price_inr, under_inr, max_eta_minutes, ranges = {}, quantity, open_at, with: all = [], with_any, without = [], restaurant_id: _kitchen } = settled(search);
  const sort = sortOf(search);
  const limits: string[] = [];
  if (under_inr !== undefined) limits.push('price<' + under_inr);
  if (max_price_inr !== undefined) limits.push('price<=' + max_price_inr);
  if (max_eta_minutes !== undefined) limits.push('minutes<=' + max_eta_minutes);
  const spice = ranges.spice_level;
  const taste = spice && Object.keys(spice).length === 1 ? (spice.at_least === spicy ? 'spicy' : spice.under === spicy ? 'mild' : null) : null;
  for (const [field, r] of Object.entries(ranges) as [Field, Range][]) {
    if (field === 'spice_level' && taste) continue;
    const name = nameOf[field];
    if (r.at_least !== undefined && r.at_most !== undefined) limits.push(r.at_least === r.at_most ? `${name}=${r.at_least}` : `${name} ${r.at_least}-${r.at_most}`);
    else {
      if (r.at_least !== undefined) limits.push(`${name}>=${r.at_least}`);
      if (r.at_most !== undefined) limits.push(`${name}<=${r.at_most}`);
    }
    if (r.over !== undefined) limits.push(`${name}>${r.over}`);
    if (r.under !== undefined) limits.push(`${name}<${r.under}`);
  }
  return present({
    with: [...(taste ? [taste] : []), ...(jain_only ? ['jain'] : veg_only ? ['veg'] : []), ...(cuisine ? [cuisine.toLowerCase()] : []), ...(query ? [query] : []), ...all],
    any: parts ? undefined : with_any, without: [...exclude_allergens.filter(label => label !== UNLISTED).map(label => label.replaceAll('_', ' ')), ...without], limits,
    sort: sort ? `${sort.down ? 'most' : 'least'} ${nameOf[sort.by]}` : undefined, open_at, count: quantity === 1 ? undefined : quantity,
    together: parts?.map(({ name, quantity }) => ({ dish: name, count: quantity })),
  });
}
