import { plainWords } from '../names.ts';
import { has, inOrder, type Facts, type Field } from '../wants.ts';
import { termsIn, withoutKitchens } from './heard.ts';
import type { Change } from './plan.ts';
import { count, dishName, it, narrows, numberIn, pointedAt, tidy } from './read.ts';

// Reading is open, and changing is guarded. A model may say what kind of change a message asks for, but the customer's own words
// have to ask for it, say how many, and point at one dish. Whatever they leave open becomes a question, never a change.

const verbs: Record<Exclude<Change['what'], 'review' | 'order' | 'allow'>, RegExp> = {
  add: /\b(?:add|put|take|(?:i'?d|we'?d|i would|we would) like|choose|pick|include|want|select|get|give|have|order|go with|jod\w*|daal\w*|dalo|dal do|lena|lelo|le lo|lunga|lungi|loonga|loongi|de do|dedo|chahiye|mangwa\w*|manga\w*)\b/,
  set: /\b(?:make|change|set|increase|decrease|reduce|double|triple|twice|update|quantity|portions?|plates?|kar do|kardo|karo|kar dena|badal\w*|bana do|need|want|chahiye)\b/,
  more: /\b(?:more|another|extra|additional|add|plus|increase|aur|badha\w*|zyada)\b/,
  less: /\b(?:less|fewer|reduce|decrease|remove|minus|drop|take|kam|ghata\w*|hata\w*)\b/,
  remove: /\b(?:remove|delete|drop|empty|clear|cancel|scrap|get rid of|take (?:\w+ ){0,4}(?:out|off)|(?:don'?t|do not|no longer) (?:want|need)|nahi(?:n)? chahiye|hata\w*|nikaa?l\w*)\b/,
  swap: /\b(?:swap|switch|change|replace|instead|exchange|badal\w*|jagah|(?:hata|nikaa?l) ?(?:kar|ke)(?= \S+ \S+))\b/,
  empty: /\b(?:empty|clear|remove|delete|cancel|start over|khaa?li|hata\w*|nikaa?l\w*)\b/,
  cancel: /\b(?:cancel|stop|radd|rok\w*)\b/,
};
const whole = /\b(?:all|everything|cart|basket|order|bill|whole|sab\w*|poora|pura|khaa?li|empty)\b/;
/** Somebody who asks, hesitates or sets a condition hasn't told Genie to do anything. */
const unsure = /[?？]|\b(?:if|unless|stop|wait|no|not|don'?t|do not|never|nahi|nahin|mat|agar|kya|maybe|shayad|price|cost|how much|allergies|restrictions?|limits?|approve|confirm|cancel)\b/;
/** "I only want the North Indian ones" picks from the table. It takes one of these to put something on the order. */
const surely = /\b(?:add|put|order|jod\w*|daal\w*|dalo|dal do|mangwa\w*|manga\w*)\b/;
const polite = /^(?:(?:hey|hi|hello|ok(?:ay)?|please|genie)[, ]+)*(?:(?:can|could|would|will) you|can i (?:get|have|order))\s+(?:please |also |just |kindly )*(.+?)\s*\??$/;
const picks = /^(?:(?:ok(?:ay)?|yes|haan)[, ]+)?(?:the )?(?:first|second|third|fourth|fifth|sixth|last|\d(?:st|nd|rd|th))(?: one| dish| option)?$/;

/** What they tell Genie to do, without the words around it. "Can you add it?" is a request and no question. */
const plainly = (raw: string) => {
  const text = tidy(raw).replace(/[.!]+$/, '').replace(/^(?:(?:no|nah|nope|nahi|actually|arre|oh|never ?mind|nvm|(?:i(?:'ve)? )?changed my mind|on second thoughts?|ok(?:ay)?|so|then|and|hmm+)[, ]+)+(?=\w)/, '');
  const asked = polite.exec(text);
  const says = asked ? (/^(?:.*)can i /.test(text) ? 'get ' : '') + asked[1]! : text;
  // "Make it two, no peanuts" is a yes to two and a no to peanuts.
  return termsIn(says).filter(term => term.wants === false && !term.sort).reduce((left, { said }) => left.replace(new RegExp(`\\b(?:no|without|minus|bina|avoid(?:ing)?|(?:am|i'm) allergic to|allergic to)\\s+(?:any |all )?${said}\\w*`), ' '), says);
};
/** Whether their own words ask for this change. */
export function asksFor(raw: string, what: keyof typeof verbs): boolean {
  const text = plainly(raw);
  if (what === 'cancel') return verbs.cancel.test(text) && !/[?？]|\b(?:don'?t|do not|not|no|never|nahi|nahin|mat)\b/.test(text);
  if (what === 'remove' || what === 'empty') {
    const left = text.replace(verbs[what], ' ');
    return verbs[what].test(text) && !unsure.test(left) && (what === 'remove' || whole.test(text));
  }
  return (verbs[what].test(text) || (what === 'add' && picks.test(text))) && !unsure.test(text) && (!narrows.test(text) || surely.test(text));
}

const more: Record<string, number> = { couple: 2, pair: 2, both: 2, dono: 2, eleven: 11, twelve: 12, dozen: 12, fifteen: 15, twenty: 20 };
/** How many portions they say. Prices, minutes, hours, houses and places on the table are other numbers. */
export function countsIn(raw: string): number[] {
  // "From Masala Kitchen 17" is where it comes from, and nobody wants 17 of it. "Something under 200" is a price.
  const text = tidy(withoutKitchens(raw)).replace(/(?<=\d),(?=\d{3}\b)/g, '')
    .replace(/\b(?:at |by |around )?\d{1,2}(?::\d\d)?\s*(?:am|pm|baje|bje|o'?clock)\b|\b\d{1,2}:\d\d\b|\b\d+\s*(?:%|percent\b|hours?\b|hrs?\b|ghant\w*)/g, ' ')
    .replace(/\b(?:spicy?|spice|mirch|level|rated|rating|flat|floor|house|door|room|apartment|block|sector|table|street|lane|gate|tower|phone|pin)(?: (?:level|of|no\.?|number|is))*\s*\d+(?:\.\d+)?/g, ' ')
    .replace(/\b(?:the|wo|woh|yeh?) \d{2,} (?:one|wal[aei])\b|\b(?:for|at|costs?|costing)\s+(?:[5-9]\d|\d{3,})\b(?!\s*(?:people|persons?|portions?|plates?|servings?))/g, ' ')
    .replace(/\b\d+\.\d+/g, ' ')
    .replace(/\b(?:under|below|less than|cheaper than|up ?to|at most|within|over|above|max(?:imum)?(?: of)?|budget(?: of| is)?)\s*(?:₹|rs\.?|inr)?\s*[\d,.]+|\b[\d,.]+\s*(?:ke andar|se kam|se neeche|tak)\b/g, ' ').replace(/(?:₹|\brs\.?|\binr)\s*[\d,.]+|\b[\d,.]+\s*(?:rs|rupees?|rupaye|min\w*|km|stars?)\b/g, ' ').replace(/(?:\b(?:option|choice|number|no\.?|item|dish|line)\s*#?\s*|#)\d+/g, ' ')
    // "Kar do", "pehla wala do" and "do you have" are no two, and neither is "give me the second one" a one.
    .replace(/(?<=\S )do(?=(?: (?:please|pls|na|yaar|bhai|ji|abhi))*\s*(?:$|[,.;!?]))/g, ' ')
    .replace(/\bdo (?=you|we|i|they|it|not|the|these|those|this|that|any)\b/g, ' ')
    .replace(/\b(kar|de|daal|dal|hata|bana|laga|dikha|mangwa|manga|badha|ghata|nikaal|nikal|jod|bata|rakh|badal) do\b/g, '$1').replace(/\b(the|this|that|first|second|third|fourth|fifth|sixth|last|which|other|another|\w+(?:est|y)) one\b/g, '$1');
  return [...new Set([...text.matchAll(new RegExp(`\\b${count}\\b`, 'g'))].map(match => numberIn(match[1]!)).concat(text.split(/\W+/).flatMap(word => more[word] ?? [])).filter(n => n > 0))];
}

/** What goes and what comes when they swap: "the dosa" and "something milder". Null when the words don't have two sides. */
export function sides(raw: string): { out: string; wanted: string } | null {
  const text = tidy(raw).split(/[,;.!?]/).find(part => verbs.swap.test(part))?.trim() ?? '';
  const [, out, wanted] = text.match(/\b(?:swap|replace|exchange|switch|change)\s+(?:out )?(?!(?:for|with|to)\b)(.+?)\s+(?:for|with|to)\s+(.+)$/) ?? text.match(/^(.+?)\s+(?:ki|ke) (?:jagah|badle)\s+(.+)$/) ?? text.match(/^(.+?)\s+(?:hata ?kar|hata ?ke|nikaa?l ?kar|nikaa?l ?ke)\s+(.+)$/) ?? [];
  return out && wanted ? { out, wanted } : null;
}

const size = '(?:regular|large|combo|special|bad[aei]|chh?ot[aei]|big|bigger|small|smaller)';
const inSize = new RegExp(`\\b(?:in|as)(?: an?| the)? ${size}\\b|\\b${size}(?: size| portion| plate)? (?:mein|me|main)\\b|\\b(?:make|get|have|want|give me|kar do) (?:it|that|this|them)(?: an?| the)? ${size}\\b`);
/** "Can I get that in large?" asks for another size of something, and names no dish. Whoever says this hasn't picked one yet. */
export const otherSize = (raw: string): string | undefined => {
  const terms = termsIn(raw);
  return inSize.test(tidy(raw)) && !terms.some(term => term.meaning?.is === 'name') ? terms.find(term => term.meaning?.is === 'size')?.said : undefined;
};

type Row = Pick<Facts, 'dish_name' | 'allergens' | 'veg_type' | 'jain_friendly'> & { dish_id: string } & Partial<Record<Field, number>>;
const seen = (row: Row): Facts => ({ restaurant_name: '', cuisine: '', ...row });
export type Which<T> = {
  /** The one dish that their words point at. */
  one?: T;
  /** Two or more that it could be. */
  among: T[];
  /** A dish they name that isn't here. */
  word?: string;
  /** They name a place that has no dish, such as the fifth of three. */
  nowhere?: true;
};
/** Which of these dishes they mean, by its place, its name or what they say about it: "the second", "the paneer one", "the cheapest". */
export function which<T extends Row>(raw: string, rows: T[], near: { open?: string; focus?: string } = {}): Which<T> {
  const text = tidy(raw);
  const found = pointedAt<T>(text, { choices: rows, lines: [], ...near });
  const apart = (some: T[]) => [...new Map(some.map(row => [row.dish_id, row])).values()];
  const result = (some: T[]): Which<T> => { const all = apart(some); return all.length === 1 ? { one: all[0]!, among: [] } : { among: all }; };
  if (found.by === 'place') return result(found.dishes);
  if (found.by === 'nowhere') return { among: [], nowhere: true };
  const terms = termsIn(text);
  // "The steamed one" has a word of the dish's own name in it, and says nothing else about it.
  const inName = (said: string) => found.by === 'name' && found.dishes.every(dish => ` ${plainWords(dish.dish_name)} `.includes(` ${said} `));
  const about = terms.filter(term => !term.sort && term.meaning!.is !== 'name' && !inName(term.said));
  const sort = terms.find(term => term.sort)?.sort;
  const word = found.by === 'unknown' ? dishName(text) : '';
  if (word) return { among: [], word };
  // "The spicy one" describes a dish. "Add it, no onions" doesn't.
  if ((about.length || sort) && !(it.test(text) && found.by === 'it' && !/\b(?:one|wal[aei])\b/.test(text))) {
    const named = found.by === 'name' ? found.dishes : rows;
    let left = named.filter(row => about.every(term => has(seen(row), term.meaning!, term.wants === false) === (term.wants !== false)));
    if (sort && left.length) {
      const order = inOrder(sort);
      const price = (row: T) => ({ ...row, total_inr: row.total_inr ?? 0 });
      const [best] = [...left].sort((a, b) => order(price(a), price(b)));
      left = left.filter(row => order(price(row), price(best!)) === 0);
    }
    if (left.length && left.length < rows.length) return result(left);
    if (!left.length) return { among: [] };
  }
  return result(found.dishes);
}
