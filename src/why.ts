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
  /** Nobody filled in its label, so nobody can tell. */
  unlisted?: boolean;
  breaks: Kind[];
  /** What the order would come to with it, when that is more than they want to pay for all of it. */
  whole?: number;
}
/** The limits, for the words. */
export interface Within {
  /** What the whole order may cost. */
  all?: { price: number; under?: boolean };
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
  /** Allergens that they asked for by name. */
  labels?: string[];
}
/** Where they are looking. */
export interface Where {
  city?: string;
  kitchen?: string;
  /** Every kitchen is closed, so this is about what there will be when the first one opens. */
  later?: boolean;
  /** Only the dishes on the table are known. */
  here?: boolean;
  /** A kitchen in the city does have it, and takes no orders. Nobody knows until when. */
  off?: boolean;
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

export const number = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });
export const money = (n: number) => '₹' + number.format(n);
/** The part of a sentence that has a number in it. When nobody knows the number, there is no such part. */
export const ifKnown = (n: number | null | undefined, words: (n: number) => string) => (Number.isFinite(n) ? words(n!) : '');
/** How long an order takes, after what it costs: " and takes about 39 minutes". */
export const takesAbout = (minutes: number | null | undefined, hi: boolean) => ifKnown(minutes, n => (hi ? `, ${n} minute lagenge` : ` and takes about ${n} minutes`));
/** Every price is in whole rupees, so "under 300" is kept as 299. In words it stays what they said. */
export const asSaid = (price: number, under = false) => (under || price % 10 !== 9 ? { under, price } : { under: true, price: price + 1 });
export const join = (words: string[], and = 'and') =>
  words.length < 2 ? words[0] ?? '' : words.slice(0, -1).join(', ') + ' ' + and + ' ' + words.at(-1)!;
/** The catalogue adds "(Regular)" to most names. Nobody says that. */
export const short = (name: string) => name.replace(/\s*\(regular\)\s*$/i, '');

const step = (value: number, limit: number | null) => (limit === null ? 0 : Math.max(0, value - limit) / Math.max(1, limit));
const hard = (all: Kind[]) => Number(all.includes('avoid') || all.includes('diet'));
/**
 * The nearest dish first. One that breaks a single limit comes before one that breaks two. A higher price or a longer wait
 * comes before an allergy or a diet, because those are the last things anyone should give up.
 */
export const nearer = (w: Pick<Within, 'price' | 'minutes' | 'all'>) => {
  const far = (c: Case) => (c.whole ? step(c.whole, w.all!.price) : step(c.price, w.price)) + step(c.minutes, w.minutes);
  return (a: Case, b: Case) => a.breaks.length - b.breaks.length || hard(a.breaks) - hard(b.breaks) || far(a) - far(b);
};

/** The fewest allergens that explain every one of these dishes. One without a label explains nothing. */
function explaining(all: Case[]) {
  const cases = all.filter(c => c.has.length);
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
  const near = nearer(w);
  const [first] = [...cases].sort(near);
  if (!first?.breaks.length) return null;
  const because = first.breaks;
  if (because.length > 1) return { because, says: closest(first, w, wish, hi), change: null, labels: first.has };

  const kind = because[0]!;
  const kept = kind === 'avoid' ? cases.filter(c => c.breaks.every(k => k === 'avoid')) : [];
  const labels = explaining(kept).sort((a, b) => w.avoid.indexOf(a) - w.avoid.indexOf(b));
  const blank = kept.some(c => c.unlisted);
  const value = first.whole ?? first[kind === 'minutes' ? 'minutes' : 'price'];
  /** Whether the sentence is true for all dishes that keep to these other limits. */
  const holds = (others: Kind[]) => cases.filter(c => !c.breaks.some(k => others.includes(k))).every(c =>
    kind === 'avoid' ? c.unlisted || c.has.some(label => labels.includes(label)) : kind === 'diet' ? c.breaks.includes('diet') : c[kind] >= value);
  let rest: Kind[] = (['minutes', 'price', 'diet', 'avoid'] as const).filter(k => k !== kind);
  // Next to the food on the order, a dish for less can cost too much. Then this one is only the closest, and not the cheapest. Of those that
  // are as close, the quickest stands first on the table.
  const cheapest = !first.whole && holds(rest);
  // The other limits are only worth a word when the sentence wouldn't be true without them. So one that nobody has set never gets a word.
  for (const k of rest) if (holds(rest.filter(other => other !== k))) rest = rest.filter(other => other !== k);
  const only = cases.filter(c => !c.breaks.some(k => rest.includes(k))).length === 1;
  const says = cheapest ? (hi ? hinglish : english)({ kind, value, labels, blank, rest, only, w, wish, where }) : closest(first.whole ? first : [...cases].sort((a, b) => near(a, b) || a.minutes - b.minutes)[0]!, w, wish, hi);
  return { because, says, change: kind === 'price' || kind === 'minutes' ? { kind, to: tidy(kind, value) } : { kind: 'avoid' }, labels };
}

/** `blank` when nobody filled in the label of some of them. */
type Told = { kind: Kind; value: number; labels: string[]; blank: boolean; rest: Kind[]; only: boolean; w: Within; wish: Wish; where: Where };
function english({ kind, value, labels, blank, rest, only, w, wish, where }: Told) {
  const { many } = wish;
  const { avoid, portions = 1 } = w;
  const cap = asSaid(w.price ?? 0, w.under);
  const what = [
    rest.includes('diet') && w.diet !== 'eggetarian' ? (w.diet === 'jain' ? 'Jain ' : 'vegetarian ') : '', wish.one,
    rest.includes('diet') && w.diet === 'eggetarian' ? ' without meat' : '',
    rest.includes('avoid') ? ' without ' + join(avoid, 'or') : '',
    rest.includes('price') ? (cap.under ? ' under ' : ' up to ') + money(cap.price) : '',
    rest.includes('minutes') ? ifKnown(w.minutes, n => ` within ${n} minutes`) : '',
    where.kitchen ? ' at ' + where.kitchen : where.here ? ' here' : where.later ? ' then' : many ? ' that are open now' : " that's open now",
  ].join('');
  const [has, is] = many ? ['have', 'are'] : ['has', 'is'];
  const every = only ? 'The only ' : many ? 'All ' : 'Every ';
  switch (kind) {
    case 'price':
      return (portions > 1 ? `${portions} portions of the ` : 'The ') + `${only ? 'only' : 'cheapest'} ${what} ${many || portions > 1 ? 'cost' : 'costs'} ${money(value)}, and ` +
        (cap.under ? `you want to pay less than ${money(cap.price)}.` : `your limit is ${money(cap.price)}.`);
    case 'minutes':
      return `The ${only ? 'only' : 'quickest'} ${what} ${many ? 'take' : 'takes'} ${value} minutes${ifKnown(w.minutes, n => `, and your limit is ${n}`)}.`;
    case 'avoid':
      if (!blank && labels.every(label => wish.labels?.includes(label.replaceAll(' ', '_')))) return `You asked for ${join(labels, 'or')}, and you avoid ${labels.length === 1 ? 'it' : 'both'}.`;
      return `${every}${what} ${has} ${join(blank ? [...labels, 'no list of allergens'] : labels, 'or')}, and you avoid ${blank ? join(labels.length ? labels : avoid) : labels.length === 1 ? labels[0] : labels.length === 2 ? 'both' : 'all of them'}.`;
    case 'diet':
      return w.diet === 'eggetarian' ? `${every}${what} ${has} meat or fish, and you don't eat that.`
        : `No ${what} ${is} ${w.diet === 'jain' ? 'marked Jain, and you only eat Jain' : 'vegetarian, and you only eat vegetarian'} food.`;
  }
}
function hinglish({ kind, value, labels, blank, rest, w, wish, where }: Told) {
  const { avoid, portions = 1 } = w;
  const cap = asSaid(w.price ?? 0, w.under);
  // Most of these words have a gender in Hindi, and nobody has written it down for every dish. These sentences don't need it.
  const place = (where.kitchen ? where.kitchen + ' mein ' : where.here ? 'Yahan ' : where.later ? 'Tab ' : 'Abhi ') +
    (rest.includes('price') ? money(cap.price) + (cap.under ? ' se kam mein ' : ' tak ') : '') + (rest.includes('minutes') ? ifKnown(w.minutes, n => n + ' minute ke andar ') : '');
  const what = (rest.includes('diet') ? { any: '', jain: 'Jain ', vegetarian: 'veg ', eggetarian: 'bina meat ke ' }[w.diet] : '') +
    (rest.includes('avoid') ? 'bina ' + join(avoid, 'ya') + ' ke ' : '') + wish.one;
  switch (kind) {
    case 'price':
      return `${place}${portions > 1 ? portions + ' ' : ''}${what} ka sabse kam daam ${money(value)} hai, aur aapki limit ${money(cap.price)}${cap.under ? ' se kam' : ''} hai.`;
    case 'minutes':
      return `${place}${what} mein kam se kam ${value} minute lagenge${ifKnown(w.minutes, n => `, aur aapki limit ${n} minute hai`)}.`;
    case 'avoid':
      if (blank) return `${place}${labels.length ? `har ${what} mein ${join(labels, 'ya')} hai, ya uske` : `kisi ${what} ke`} allergens likhe nahi hain, aur aapko ${join(labels.length ? labels : avoid, 'ya')} nahi chahiye.`;
      if (labels.every(label => wish.labels?.includes(label.replaceAll(' ', '_')))) return `Aapne ${join(labels, 'ya')} maanga, lekin aapko ${labels.length === 1 ? labels[0] : 'dono'} nahi chahiye.`;
      return `${place}har ${what} mein ${join(labels, 'ya')} hai, aur aapko ${labels.length === 1 ? labels[0] : labels.length === 2 ? 'dono' : 'yeh sab'} nahi chahiye.`;
    case 'diet':
      return w.diet === 'eggetarian' ? `${place}har ${what} mein meat ya fish hai, aur aapko woh nahi chahiye.`
        : `${place}koi ${what} ${w.diet === 'jain' ? 'Jain' : 'vegetarian'} nahi hai, aur aapki limit ${w.diet === 'jain' ? 'Jain' : 'vegetarian'} hai.`;
  }
}

/** Everything that is wrong with one dish, such as "has dairy and costs ₹40 more than your limit". */
export function against(c: Case, w: Pick<Within, 'price' | 'under' | 'minutes' | 'diet' | 'all'>, hi = false): string {
  const cost = c.whole ?? c.price;
  const over = cost - (c.whole ? asSaid(w.all!.price, w.all!.under) : asSaid(w.price ?? 0, w.under)).price;
  const all = (['avoid', 'diet', 'price', 'minutes'] as const).filter(kind => c.breaks.includes(kind)).map(kind => {
    switch (kind) {
      case 'avoid':
        if (!c.has.length) return hi ? 'iske allergens kahin likhe nahi hain' : "doesn't say which allergens it has";
        return hi ? 'ismein ' + join(c.has, 'aur') + ' hai' : 'has ' + join(c.has);
      case 'diet':
        if (w.diet === 'eggetarian') return hi ? 'ismein meat ya fish hai' : 'has meat or fish';
        return hi ? `yeh ${w.diet === 'jain' ? 'Jain' : 'vegetarian'} nahi hai` : `isn't ${w.diet === 'jain' ? 'marked Jain' : 'vegetarian'}`;
      case 'price':
        if (!over) return hi ? (c.whole ? 'usse order poore ' : 'yeh poore ') + money(cost) + ' ka hai' : (c.whole ? 'brings your order to exactly ' : 'costs exactly ') + money(cost);
        return hi ? `${c.whole ? 'usse order' : 'yeh'} aapki limit se ${money(over)} zyada hai` : c.whole ? `brings your order ${money(over)} over your limit` : `costs ${money(over)} more than your limit`;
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

/** A kitchen that they have chosen doesn't have it. With `later`, these words go on where `shut` stops. The page needs no more than this. */
export const lacks = ({ any }: Wish, { kitchen, later }: Where) => `${later ? 'It' : kitchen} doesn't have ${any}.`;
/** Nobody has it. `until` is when the first kitchen that does have it opens. "Right now" is only for a dish that a closed kitchen has. With `later`, these words go on where `shut` stops. */
export function nowhere(wish: Wish, where: Where, until: string | null, instead: string | null, hi = false): string {
  const { kitchen, city, later, off } = where;
  const { any } = wish;
  const [no, ask] = hi ? [
    kitchen ? `${later ? 'Us' : kitchen + ' '}mein ${any} nahi hai.` : until ? `${later ? 'Kisi' : `${city} mein ${until} se pehle kisi kitchen`} mein ${any} ${later ? until + ' se pehle ' : ''}nahi milega.`
      : later ? `Kisi mein ${any} nahi hai.` : `${city} mein ${off ? 'abhi kisi khule kitchen' : 'kisi restaurant'} mein ${any} nahi hai.`,
    instead && `Uski jagah ${kindOf(instead)} chalega?`,
  ] : [
    kitchen ? lacks(wish, where) : `${later ? 'None of them' : `No ${until || off ? 'open kitchen' : 'restaurant'} in ${city}`} has ${any}${until ? ' until ' + until : off && !later ? ' right now' : ''}.`,
    instead && `Would you like ${kindOf(instead)} instead?`,
  ];
  return ask ? no + ' ' + ask : no;
}
/** Whether these words of `nowhere` say that a closed kitchen has it. */
export const onlyNow = /\b(?:right now|abhi)\b/;
/** Nothing can be ordered at this moment. `opens` is null when nobody knows when that changes. `more` is what there is to say about later. */
export function shut(where: Where, opens: string | null, hi = false, more = ''): string {
  const { kitchen, city } = where;
  if (more) {
    const closed = hi ? `${kitchen ?? city + ' mein sab kitchens'} ${opens ? opens + ' tak' : 'abhi'} band hai${kitchen ? '' : 'n'}` : `${kitchen ?? 'Every kitchen in ' + city} is closed ${opens ? 'until ' + opens : 'right now'}`;
    // "Every kitchen in Pune is closed until 10:00 am, and none of them has sushi."
    const same = hi ? /^(?:Kisi|Us)mein |^Kisi mein /.test(more) : /^(?:None of them|It doesn't have) /.test(more);
    return closed + (same ? (hi ? ', aur ' : ', and ') + more[0]!.toLowerCase() + more.slice(1) : '. ' + more);
  }
  if (hi) return kitchen ? `${kitchen} abhi band hai.` + (opens ? ` ${opens} par khulega.` : '') : `${city} mein abhi sab kitchens band hain.` + (opens ? ` Pehla ${opens} par khulega.` : '');
  return kitchen ? `${kitchen} is closed right now.` + (opens ? ` It opens at ${opens}.` : '') : `Every kitchen in ${city} is closed right now.` + (opens ? ` The first one opens at ${opens}.` : '');
}
