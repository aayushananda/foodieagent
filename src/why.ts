/**
 * Why nothing fits, in words a hungry person understands, and the one change that would help. The server uses this for
 * every search, and the browser for a menu and while a limit is being moved.
 */
import { kindOf } from './names.ts';

export type Diet = 'any' | 'eggetarian' | 'vegetarian' | 'jain';
export type Kind = 'avoid' | 'diet' | 'price' | 'minutes';

/** A dish that is what they asked for. Whoever makes the list decides which limits it breaks. */
export interface Case {
  name: string;
  price: number;
  minutes: number;
  /** The allergens on its label that they avoid. */
  has: string[];
  breaks: Kind[];
}
/** The limits, for the words. */
export interface Within {
  price: number | null;
  /** The price has to be under this one, and not the same. */
  under?: boolean;
  minutes: number | null;
  diet: Diet;
  avoid: string[];
  /** The price is for this many. */
  portions?: number;
}
/** What they asked for, as part of a sentence. */
export interface Wish {
  /** "sweet", "biryani", "spicy dish" */
  one: string;
  /** "anything sweet", "biryani" */
  any: string;
  /** "Noodles have", but "biryani has". */
  many?: boolean;
}
/** Where they are looking. */
export interface Where {
  city?: string;
  kitchen?: string;
  /** Every kitchen is closed, so this is about what there will be when the first one opens. */
  later?: boolean;
  /** Only the dishes on the table are known. */
  here?: boolean;
}
export interface Why {
  /** The limits in the way of the nearest dish. With one kind, one change is enough. */
  because: Kind[];
  says: string;
  /** The one change that lets a dish in. An allergy or a diet can only be changed by hand, in My limits. */
  change: { kind: 'price' | 'minutes'; to: number } | { kind: 'avoid' } | null;
  /** Allergens that explain it. */
  labels: string[];
}

const number = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
const money = (n: number) => '₹' + number.format(n);
/** Every price is in whole rupees, so "under 300" is kept as 299. In words it stays what they said. */
export const asSaid = (price: number, under = false) => (under || price % 10 !== 9 ? { under, price } : { under: true, price: price + 1 });
export const join = (words: string[], and = 'and') =>
  words.length < 2 ? words[0] ?? '' : words.slice(0, -1).join(', ') + ' ' + and + ' ' + words.at(-1)!;
/** The catalogue adds "(Regular)" to most names. Nobody says that. */
export const short = (name: string) => name.replace(/\s*\(regular\)\s*$/i, '');

const cuisineWords: Record<string, [string, string]> = {
  desserts: ['sweet', 'anything sweet'], biryani: ['biryani', 'biryani'], 'street food': ['street food dish', 'street food'],
  seafood: ['seafood dish', 'seafood'], healthy: ['healthy dish', 'healthy food'],
};
/** The words for what they asked for. A dish's name says more than its cuisine or its taste. */
export function wishFor(o: { names?: string[]; cuisine?: string | null; taste?: 'spicy' | 'sweet' | 'mild' | null; rated?: number }, hi = false): Wish {
  if (o.rated) {
    const { one, any, many } = wishFor({ ...o, rated: undefined }, hi);
    const well = hi ? ` (rating ${o.rated} ya zyada)` : ` rated ${o.rated} or higher`;
    return { one: one + well, any: any + well, many };
  }
  const { names = [], cuisine, taste } = o;
  const sweet = taste === 'sweet' || cuisine?.toLowerCase() === 'desserts';
  if (sweet && !names.length && taste === 'spicy') return { one: 'spicy sweet', any: hi ? 'kuch meetha aur teekha' : 'anything both sweet and spicy' };
  if (names.length) {
    const name = join(names, hi ? 'ya' : 'or');
    const like = taste && taste !== 'sweet' ? taste + ' ' : '';
    return { one: like + name, any: like + name, many: names.length === 1 && /[^s]s$/.test(name) };
  }
  if (sweet) return { one: 'sweet', any: hi ? 'kuch meetha' : 'anything sweet' };
  const [one, any] = cuisine ? cuisineWords[cuisine.toLowerCase()] ?? [cuisine + ' dish', cuisine + ' food'] : ['dish', ''];
  if (taste) return { one: taste + ' ' + one, any: any ? taste + ' ' + any : hi ? 'kuch ' + taste : 'anything ' + taste };
  return { one, any: any || (hi ? 'kuch' : 'anything') };
}

const step = (value: number, limit: number | null) => (limit === null ? 0 : Math.max(0, value - limit) / Math.max(1, limit));
const hard = (all: Kind[]) => Number(all.includes('avoid') || all.includes('diet'));
/**
 * The nearest dish first. One that breaks a single limit comes before one that breaks two. A higher price or a longer wait
 * comes before an allergy or a diet, because those are the last things anyone should give up.
 */
export const nearer = (w: Pick<Within, 'price' | 'minutes'>) => (a: Case, b: Case) =>
  a.breaks.length - b.breaks.length || hard(a.breaks) - hard(b.breaks) ||
  step(a.price, w.price) + step(a.minutes, w.minutes) - step(b.price, w.price) - step(b.minutes, w.minutes);

/** The fewest allergens that explain every one of these dishes. */
function explaining(cases: Case[]) {
  const labels = [...new Set(cases.flatMap(c => c.has))];
  for (let size = 1; size < labels.length; size++) {
    for (let bits = 1; bits < 1 << labels.length; bits++) {
      const some = labels.filter((_, i) => bits & (1 << i));
      if (some.length === size && cases.every(c => c.has.some(label => some.includes(label)))) return some;
    }
  }
  return labels;
}
/** Tidy steps, the same as the sliders take. */
export const tidy = (kind: 'price' | 'minutes', value: number) => (kind === 'price' ? Math.ceil(value / 10) * 10 : Math.ceil(value / 5) * 5);

/** Null when one of these fits, or when there are none. */
export function why(cases: Case[], w: Within, wish: Wish, where: Where, hi = false): Why | null {
  const [first] = [...cases].sort(nearer(w));
  if (!first?.breaks.length) return null;
  const because = first.breaks;
  if (because.length > 1) return { because, says: closest(first, w, wish, hi), change: null, labels: first.has };

  const kind = because[0]!;
  const labels = kind === 'avoid' ? explaining(cases.filter(c => c.breaks.every(k => k === 'avoid'))).sort((a, b) => w.avoid.indexOf(a) - w.avoid.indexOf(b)) : [];
  const value = first[kind === 'minutes' ? 'minutes' : 'price'];
  /** Whether the sentence is true for all dishes that keep to these other limits. */
  const holds = (others: Kind[]) => cases.filter(c => !c.breaks.some(k => others.includes(k))).every(c =>
    kind === 'avoid' ? c.has.some(label => labels.includes(label)) : kind === 'diet' ? c.breaks.includes('diet') : c[kind] >= value);
  // The other limits are only worth a word when the sentence wouldn't be true without them.
  let rest: Kind[] = (['minutes', 'price', 'diet', 'avoid'] as const).filter(k => k !== kind);
  for (const k of rest) if (holds(rest.filter(other => other !== k))) rest = rest.filter(other => other !== k);
  const only = cases.filter(c => !c.breaks.some(k => rest.includes(k))).length === 1;
  const says = (hi ? hinglish : english)({ kind, value, labels, rest, only, w, wish, where });
  return { because, says, change: kind === 'price' || kind === 'minutes' ? { kind, to: tidy(kind, value) } : { kind: 'avoid' }, labels };
}

type Told = { kind: Kind; value: number; labels: string[]; rest: Kind[]; only: boolean; w: Within; wish: Wish; where: Where };
function english({ kind, value, labels, rest, only, w, wish, where }: Told) {
  const { many } = wish;
  const { avoid, portions = 1 } = w;
  const cap = asSaid(w.price ?? 0, w.under);
  const what = [
    rest.includes('diet') && w.diet !== 'eggetarian' ? (w.diet === 'jain' ? 'Jain ' : 'vegetarian ') : '', wish.one,
    rest.includes('diet') && w.diet === 'eggetarian' ? ' without meat' : '',
    rest.includes('avoid') ? ' without ' + join(avoid, 'or') : '',
    rest.includes('price') ? (cap.under ? ' under ' : ' up to ') + money(cap.price) : '',
    rest.includes('minutes') ? ' within ' + w.minutes + ' minutes' : '',
    where.kitchen ? ' at ' + where.kitchen : where.here ? ' here' : where.later ? ' then' : many ? ' that are open now' : " that's open now",
  ].join('');
  const [has, is] = many ? ['have', 'are'] : ['has', 'is'];
  const every = only ? 'The only ' : many ? 'All ' : 'Every ';
  switch (kind) {
    case 'price':
      return (portions > 1 ? `${portions} portions of the ` : 'The ') + `${only ? 'only' : 'cheapest'} ${what} ${many || portions > 1 ? 'cost' : 'costs'} ${money(value)}, and ` +
        (cap.under ? `you want to pay less than ${money(cap.price)}.` : `your limit is ${money(cap.price)}.`);
    case 'minutes':
      return `The ${only ? 'only' : 'quickest'} ${what} ${many ? 'take' : 'takes'} ${value} minutes, and your limit is ${w.minutes}.`;
    case 'avoid':
      return `${every}${what} ${has} ${join(labels, 'or')}, and you avoid ${labels.length === 1 ? labels[0] : labels.length === 2 ? 'both' : 'all of them'}.`;
    case 'diet':
      return w.diet === 'eggetarian' ? `${every}${what} ${has} meat or fish, and you don't eat that.`
        : `No ${what} ${is} ${w.diet === 'jain' ? 'marked Jain, and you only eat Jain' : 'vegetarian, and you only eat vegetarian'} food.`;
  }
}
function hinglish({ kind, value, labels, rest, w, wish, where }: Told) {
  const { avoid, portions = 1 } = w;
  const cap = asSaid(w.price ?? 0, w.under);
  // Most of these words have a gender in Hindi, and nobody has written it down for every dish. These sentences don't need it.
  const place = (where.kitchen ? where.kitchen + ' mein ' : where.here ? 'Yahan ' : where.later ? 'Tab ' : 'Abhi ') +
    (rest.includes('price') ? money(cap.price) + (cap.under ? ' se kam mein ' : ' tak ') : '') + (rest.includes('minutes') ? w.minutes + ' minute ke andar ' : '');
  const what = (rest.includes('diet') ? { any: '', jain: 'Jain ', vegetarian: 'veg ', eggetarian: 'bina meat ke ' }[w.diet] : '') +
    (rest.includes('avoid') ? 'bina ' + join(avoid, 'ya') + ' ke ' : '') + wish.one;
  switch (kind) {
    case 'price':
      return `${place}${portions > 1 ? portions + ' ' : ''}${what} ka sabse kam daam ${money(value)} hai, aur aapki limit ${money(cap.price)}${cap.under ? ' se kam' : ''} hai.`;
    case 'minutes':
      return `${place}${what} mein kam se kam ${value} minute lagenge, aur aapki limit ${w.minutes} minute hai.`;
    case 'avoid':
      return `${place}har ${what} mein ${join(labels, 'ya')} hai, aur aapko ${labels.length === 1 ? labels[0] : labels.length === 2 ? 'dono' : 'yeh sab'} nahi chahiye.`;
    case 'diet':
      return w.diet === 'eggetarian' ? `${place}har ${what} mein meat ya fish hai, aur aapko woh nahi chahiye.`
        : `${place}koi ${what} ${w.diet === 'jain' ? 'Jain' : 'vegetarian'} nahi hai, aur aapki limit ${w.diet === 'jain' ? 'Jain' : 'vegetarian'} hai.`;
  }
}

/** Everything that is wrong with one dish, such as "has dairy and costs ₹40 more than your limit". */
export function against(c: Case, w: Pick<Within, 'price' | 'under' | 'minutes' | 'diet'>, hi = false): string {
  const over = c.price - asSaid(w.price ?? 0, w.under).price;
  const all = (['avoid', 'diet', 'price', 'minutes'] as const).filter(kind => c.breaks.includes(kind)).map(kind => {
    switch (kind) {
      case 'avoid': return hi ? 'ismein ' + join(c.has, 'aur') + ' hai' : 'has ' + join(c.has);
      case 'diet':
        if (w.diet === 'eggetarian') return hi ? 'ismein meat ya fish hai' : 'has meat or fish';
        return hi ? `yeh ${w.diet === 'jain' ? 'Jain' : 'vegetarian'} nahi hai` : `isn't ${w.diet === 'jain' ? 'marked Jain' : 'vegetarian'}`;
      case 'price':
        if (!over) return hi ? 'yeh poore ' + money(c.price) + ' ka hai' : 'costs exactly ' + money(c.price);
        return hi ? `yeh aapki limit se ${money(over)} zyada hai` : `costs ${money(over)} more than your limit`;
      case 'minutes': {
        const late = c.minutes - w.minutes!;
        return hi ? `ise ${late} minute zyada lagenge` : `takes ${late} minute${late === 1 ? '' : 's'} longer than your limit`;
      }
    }
  });
  return join(all, hi ? 'aur' : 'and');
}
function closest(c: Case, w: Within, wish: Wish, hi: boolean) {
  // "The closest rasmalai is Rasmalai" says nothing.
  const same = !hi && kindOf(c.name).toLowerCase() === wish.one.toLowerCase();
  if (same) return `The closest ${wish.one} ${against(c, w)}.`;
  if (hi) return `Sabse kareeb ${short(c.name)} hai, lekin ${against(c, w, true)}.`;
  return `The closest ${wish.many || wish.one === 'dish' ? 'match' : wish.one} is ${short(c.name)}, but it ${against(c, w)}.`;
}

/** Nobody has it. `until` is when the first kitchen that does have it opens. */
export function nowhere(wish: Wish, where: Where, until: string | null, instead: string | null, hi = false): string {
  const { kitchen, city, later } = where;
  const { any } = wish;
  const [no, ask] = hi ? [
    kitchen ? `${kitchen} mein ${any} nahi hai.` : until ? `${city} mein ${until} se pehle kisi kitchen mein ${any} nahi milega.`
      : `${city} mein ${later ? 'kisi' : 'abhi kisi khule'} kitchen mein ${any} nahi hai.`,
    instead && `Uski jagah ${kindOf(instead)} chalega?`,
  ] : [
    kitchen ? `${kitchen} doesn't have ${any}.` : `No ${later ? '' : 'open '}kitchen in ${city} has ${any}${until ? ` until ${until}` : later ? '' : ' right now'}.`,
    instead && `Would you like ${kindOf(instead)} instead?`,
  ];
  return ask ? no + ' ' + ask : no;
}
/** Nothing can be ordered at this moment. `opens` is null when nobody knows when that changes. */
export function shut(where: Where, opens: string | null, hi = false): string {
  const { kitchen, city } = where;
  if (hi) return kitchen ? `${kitchen} abhi band hai.` + (opens ? ` ${opens} par khulega.` : '') : `${city} mein abhi sab kitchens band hain.` + (opens ? ` Pehla ${opens} par khulega.` : '');
  return kitchen ? `${kitchen} is closed right now.` + (opens ? ` It opens at ${opens}.` : '') : `Every kitchen in ${city} is closed right now.` + (opens ? ` The first one opens at ${opens}.` : '');
}
