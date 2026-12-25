// Stands in for the model in tests, in the demo and in the browser runs. It sees exactly what the model sees, and it answers
// with the same five tools. It knows a few hundred everyday sentences, and nothing about the menu, the tests or their answers.
import { countTokens } from 'gpt-tokenizer/encoding/o200k_harmony';
import { above, eats, minutesIn, priceIn, termsIn, type Term } from '../src/genie/heard.ts';
import { groqAttempt, groqUsage } from '../src/genie/metrics.ts';
import type { ChangeArgs, FindArgs } from '../src/genie/plan.ts';
import type { Proposal, Provider } from '../src/genie/provider.ts';
import { countsIn } from '../src/genie/change.ts';
import { placesIn, portionsIn, tidy } from '../src/genie/read.ts';
import { plainWords } from '../src/names.ts';
import { kitchensIn } from '../src/genie/kitchens.ts';
import { isKitchen } from '../src/wants.ts';
import { dishesIn } from './sentences.ts';

type Envelope = {
  last?: FindArgs; kept?: object; table?: Record<string, string>; open?: string; talkedAbout?: string; bill?: Record<string, string>; orders?: Record<string, string>;
  talk?: [string, string][]; asked?: string; message: string; error?: string;
};
const kitchenName = /\b(?:[a-z]+ ){1,2}(?:cafe|co|corner|darbar|express|house|hub|junction|kitchen|point)(?: \d+)?\b/g;

/** A label for every row whose name is in the message. */
function named(text: string, rows: Record<string, string> = {}): string[] {
  const words = new Set(plainWords(text).split(' '));
  return Object.entries(rows).filter(([, row]) => plainWords(row.replace(/^\d+ /, '').split(',')[0]!.replace(/\([^)]*\)/, '')).split(' ').some(word => word.length > 2 && words.has(word))).map(([label]) => label);
}
const only = (rows: string[]) => (rows.length === 1 ? rows[0] : undefined);
const present = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, value]) => value !== undefined && !(Array.isArray(value) && !value.length))) as Partial<T>;

function limitsIn(text: string): string[] {
  const more = above.test(text);
  const price = priceIn(text);
  const minutes = minutesIn(text);
  const least = text.match(/(?:over|above|more than|at ?least|minimum|kam se kam)\s*(?:₹|rs\.?)?\s*(\d+)(?!\s*(?:min|star|km))/)?.[1] ?? text.match(/(\d+)\s*(?:se (?:zyada|upar)|or more)/)?.[1];
  const stars = text.match(/(\d(?:\.\d)?)\s*(?:\+|stars?|star rating|or (?:higher|more|above))/)?.[1] ?? text.match(/rat(?:ed|ing)(?: of| is)? (?:at least |above |over )?(\d(?:\.\d)?)/)?.[1];
  return [
    ...(price && !more ? [`price${price.strict ? '<' : '<='}${price.inr}`] : least && !stars && !/\bmin/.test(text) ? [`price>${least}`] : []),
    ...(minutes !== null ? [`minutes${more ? '>=' : '<='}${minutes}`] : []), ...(stars ? [`rating>=${stars}`] : []),
    ...(/\bspice(?: level)?\s*(?:>=|at least)?\s*[0-5]/.test(text) ? [`spice>=${text.match(/spice(?: level)?\s*(?:>=|at least)?\s*([0-5])/)![1]}`] : []),
  ];
}
const sortName: Record<string, string> = { total_inr: 'price', eta_minutes: 'minutes', spice_level: 'spice', dish_rating: 'rating', rating: 'kitchen_rating', distance_km: 'km', price_band: 'price_band', prep_minutes: 'cooking' };

function finding({ message, last, table, talkedAbout }: Envelope): FindArgs {
  const text = tidy(message);
  const full = kitchensIn(text);
  const kitchens = full.length ? full : [...(text.match(kitchenName) ?? [])].map(name => name.replace(/^(?:from|at|the|of|in|show|me|menu) /g, '').replace(/^(?:from|at|the|of) /, '')).filter(isKitchen);
  const plain = kitchens.reduce((left, name) => left.replace(name, ' '), text);
  const { dishes, either, guess } = dishesIn(plain);
  const terms = termsIn(plain);
  const words = (some: Term[]) => [...new Set(some.map(term => term.said))];
  // "Less spicy" food is mild. Anything else that compares is an order.
  const milder = terms.some(term => term.sort?.by === 'spice_level' && !term.sort.down && /^(?:kam|less)\b/.test(term.said));
  const sort = milder ? undefined : terms.find(term => term.sort)?.sort;
  const about = terms.filter(term => !term.sort && term.meaning!.is !== 'name');
  const names = dishes.map(dish => dish.name).filter(name => !terms.some(term => term.wants === false && plainWords(name).includes(term.said)));
  const wants = words(about.filter(term => term.wants !== false && !names.some(name => plainWords(name).split(' ').includes(term.said))));
  const without = [...words(terms.filter(term => !term.sort && term.wants === false)), ...(/\bnot from (?:this|that|the same)\b/.test(text) && table ? [Object.values(table)[0]!.split(', ')[1]!] : [])];
  const parts = dishes.length > 1 && !either && names.length === dishes.length;
  const portions = portionsIn(text) ?? (dishes.length === 1 && dishes[0]!.quantity > 1 ? dishes[0]!.quantity : undefined) ??
    (!dishes.length && about.some(term => term.meaning!.is === 'cuisine') ? countsIn(text).find(n => n > 1 && n < 20) : undefined);
  const always = eats(message);
  const limits = limitsIn(text);
  const news: FindArgs = present({
    with: [...wants, ...(milder ? ['mild'] : []), ...(parts || (either && names.length > 1) ? [] : names.length > 1 ? names : names.length ? [names[0]!] : guess ? [guess] : []), ...kitchens.filter(name => !new RegExp(`not from ${name}`).test(text))],
    any: either && names.length > 1 ? names : undefined, without, limits, sort: sort && `${sort.down ? 'most' : 'least'} ${sortName[sort.by]}`,
    together: parts ? dishes.map(({ name, quantity }) => ({ dish: name, count: quantity })) : undefined, count: parts ? undefined : portions, always: always ? [always === 'eggetarian' ? 'egg' : always] : undefined,
  });
  const general = /\b(?:something|anything|some food|food|dinner|lunch|breakfast|meals?|dishes|khana|kuch|everything|options)\b/.test(plain);
  const place = kitchens.length > 0 || names.length > 0 || !!guess || about.some(term => term.meaning!.is === 'cuisine');
  void talkedAbout;
  if (last && /\bsame\b/.test(text)) return present({ ...last, ...news });
  if (!last || place || general) return news;
  // Only a limit, a taste or an order: the last search with that change.
  const kind = (limit: string) => limit.match(/^[a-z_]+/)?.[0];
  const taste = (word: string) => /^(?:spicy|mild|not spicy|less spicy|very spicy)$/.test(word);
  return present({
    ...last, ...news,
    with: [...(last.with ?? []).filter(word => !without.includes(word) && !(taste(word) && wants.some(taste))), ...news.with ?? []], without: [...last.without ?? [], ...news.without ?? []],
    limits: [...(last.limits ?? []).filter(limit => !limits.some(other => kind(other) === kind(limit))), ...limits],
  });
}

function simulate(envelope: Envelope): Proposal {
  const { message, table = {}, bill = {}, orders = {}, open, talkedAbout, asked } = envelope;
  const text = tidy(message);
  const call = (name: Proposal['name'], args: object = {}) => ({ name, args: present(args) as Record<string, unknown> });
  const count = Object.keys(table).length;
  const spots = placesIn(text, count).map(n => 'S' + n);
  const dish = only(spots) ?? only(named(text, table)) ?? (/\b(?:it|this|that|ye|yeh|isko|ise|issi)\b/.test(text) ? open ?? talkedAbout : undefined);
  const line = only(named(text, bill)) ?? only(Object.keys(bill));
  const asks = /[?？]|^(?:is|are|does|do|can|could|would|will|what|which|how|who|when|where|kya|kaun\w*|kitn\w*)\b|\b(?:kya|kaun ?s[aei]|kitn[aei])\b/.test(text);
  const number = Number(text.match(/\b(\d{1,3})\b(?!\s*(?:min|rs|rupees|km))/)?.[1]) || undefined;
  const portions = portionsIn(text) ?? (number === priceIn(text)?.inr ? undefined : number) ?? (/\b(?:two|double|twice)\b/.test(text) ? 2 : /\b(?:three|triple)\b/.test(text) ? 3 : undefined);
  const change = (what: ChangeArgs['do'], args: Partial<ChangeArgs> = {}) => call('change', { do: what, ...args });

  if (/\bcancel|\bradd\b|\brok do\b/.test(text)) return change('cancel', { order: only(Object.keys(orders)) });
  if ((/\b(?:track|tracking|status|updates?|arriv\w*|aayeg[ai]|aa rah[aei]|pahun\w*|dispatch\w*|accepted)\b/.test(text) || /\b(?:orders?|deliver(?:y|ies)|food|khana)\b.*\b(?:kahan|kab|coming|late)\b|\b(?:where|when)\b.*\b(?:orders?|deliver(?:y|ies)|food|it)\b/.test(text)) && !/\d+\s*min/.test(text)) return call('look', { at: ['orders'], about: ['status'] });
  if (/\b(?:open|opens|opening|hours|start serving|breakfast|service begins|khul\w*)\b/.test(text) && !/\b(?:show|find|dikhao)\b/.test(text)) return call('look', { at: text.match(kitchenName) ?? ['kitchens'], about: ['hours'] });
  if (/\b(?:allow|lift|resume|can (?:eat|have)|no longer|again|fine|back)\b/.test(text) && termsIn(message).some(term => term.meaning?.is === 'allergen') && !/\bshow\b/.test(text)) {
    return change('allow', { what: termsIn(message).filter(term => term.meaning?.is === 'allergen').map(term => term.said) });
  }
  if (/\b(?:my|the) (?:bill|total|basket|cart)\b/.test(text) && asks) return call('look', { at: ['bill'], about: ['total'] });
  if (/\b(?:swap|switch|exchange|replace|badal\w*|jagah)\b/.test(text)) return change('swap', { dish, line });
  if (/\b(?:remove|drop|delete|hata\w*|nikaa?l\w*|take (?:it |that )?(?:out|off))\b/.test(text)) return /\b(?:everything|all|sab)\b/.test(text) ? change('empty') : change('remove', { line });
  if (!asks && /\b(?:one more|another one of|add another|increase|badha\w*)\b/.test(text)) return change('more', { line, count: portions ?? 1 });
  if (!asks && /\b(?:double|quantity|make (?:it|that|them)|set|change (?:it|that))\b/.test(text)) return change('set', { line, count: portions });
  if (!asks && /\b(?:add|put|pick|take|include|jod\w*|daal\w*|lelo)\b/.test(text)) return change('add', { dish, count: portions });
  if (/\b(?:check ?out|review|preview|place (?:the|my|this) order|order (?:it|this|that|now))\b/.test(text)) return change('review');
  if (asked && /\b(?:yes|approve|confirm|haan)\b/.test(text) && !/\?|\b(?:if|unless|only|agar)\b/.test(text)) return change('order');
  if (asks && /\b(?:compare|difference|better|which (?:of|one)|these|cheapest|quickest|fastest|spiciest|best)\b/.test(text) && count && !/\b(?:show|find)\b/.test(text)) {
    const { with: all, without, limits, sort } = finding({ message });
    return call('look', { at: spots.length ? spots : named(text, table).length ? named(text, table) : ['table'], with: all, without, limits, sort });
  }
  if (asks && dish) {
    const { with: all, without, limits, sort } = finding({ message: message.replace(new RegExp(table[dish]?.split(',')[0] ?? '$^', 'i'), '') });
    return call('look', { at: [dish], with: all, without, limits, sort, ...(/\b(?:price|cost|how much|kitn[ae]|daam)\b/.test(text) && { about: ['price'] }) });
  }
  if (/\b(?:hello|hey|namaste|help|abilities|guide|assist|features|madad)\b/.test(text)) return call('talk', { about: 'hello' });
  if (/\b(?:thanks?|shukriya)\b/.test(text)) return call('talk', { about: 'thanks' });
  const search = finding(envelope);
  if (Object.keys(search).length || /\b(?:show|find|meals?|dinner|lunch|options|suggest|hungry|bhook\w*|something|anything|kuch|food|khana|dikhao)\b/.test(text)) return call('find', search);
  return call('talk', { about: /\b(?:no|nahi|mat|stop)\b/.test(text) ? 'no' : 'other' });
}

export const offlinePlanner: Provider = {
  label: 'Offline simulation',
  async propose(request) {
    groqAttempt();
    const result = simulate(JSON.parse(request.intent));
    groqUsage(request.inputTokens, countTokens(JSON.stringify(result)), 0, true);
    return result;
  },
};
