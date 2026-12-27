import { plainWords } from '../names.ts';
import { normalizeAllergens } from '../profile.ts';
import { countsIn } from './change.ts';
import { allergiesIn, termsIn } from './heard.ts';
import { tidy } from './read.ts';
import type { State, Write } from './store.ts';

/** An allergy that no label here knows. Nothing can be ordered until they take it back. Its name is never kept. */
export const unverified = 'unverified_exclusion';

// Derive permission from the customer's original words and the server's last question. A planner can request a review, but it
// cannot supply an approval or clear an exclusion.
/** `raw` is what they typed, and only that can be a yes. `text` is the same with its typing mistakes put right. */
export function actionPolicy(raw: string, previous: State, says = raw) {
  const original = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  const text = original.replace(/[.!]+$/, '');
  const found = allergiesIn(says);
  const { declared } = found;
  const additions = [...found.avoid, ...(found.unknown ? [unverified] : [])];
  const labels = normalizeAllergens([...found.mentioned, ...found.avoid]);
  const clear = text === 'reset chat exclusions';
  const avoid = clear ? [] : normalizeAllergens([...(previous.filters?.exclude_allergens ?? []), ...additions]);

  const pending = previous.pending;
  // Only an unqualified affirmation or one naming the pending action can approve it.
  const yes = /^(?:yes|yes please|(?:(?:haan|han|ji haan|haan ji),? )?kar do|haan|han|ji haan|haan ji)$/.test(text);
  const place = /^(?:yes,? (?:please )?place (?:it|that order|the order)|haan,? (?:order )?(?:place |confirm )?kar do)$/.test(text);
  const reconfirm = text === 'confirm' && pending?.kind === 'extra';
  const cancel = /^(?:yes,? cancel (?:it|the order)|(?:haan|han),? (?:order )?cancel (?:kar do|kardo|karo))$/.test(text);
  const search = /^yes,? search$/.test(text);
  const save = /^(?:yes,? )?(?:save|save it|save (?:it |this )?to (?:my )?profile|profile mein save kar do)$/.test(text);
  let approved: Write | undefined;
  let saveLabels: string[] | undefined;
  if (pending?.kind === 'save' && (save || yes)) {
    saveLabels = pending.labels;
  } else if (pending && 'quote' in pending && (yes || place || reconfirm)) {
    approved = approval(pending);
  } else if (pending?.kind === 'cancel' && (yes || cancel)) {
    approved = { name: 'cancel_order', args: { order_id: pending.order } };
  }
  return { avoid, labels, declared, clear, approved, saveLabels, changed: !!additions.length,
    affirmative: yes || place || reconfirm || cancel || search, cheaper: pending?.kind === 'cheaper' && (yes || search) };
}

/** Whatever makes something that sounds like a yes no yes at all: a condition, a change, a "no", a "later", a doubt, a question, or a wish for the way it comes. */
const butNot = new RegExp('[?？]|\\b(?:' + [
  'if|unless|only|provided|providing|as long as|until|till|when|once|while|after|before|but|except|though|although|however|or|first|agar|agr|tabhi|jab|warna|varna|lekin|lekn|magar|par|pehle|pahle',
  'add|remove|change|swap|replace|switch|make|instead|also|too|more|less|fewer|another|extra|double|triple|half|without|bina|plus|edit|update|rather|different|other|else|something|anything|aur|bhi|hata\\w*|badal\\w*|nikaa?l\\w*|kam|zyada|jyada|sirf',
  "no|not|never|nothing|none|neither|don'?t|didn'?t|doesn'?t|isn'?t|can'?t|cannot|won'?t|nahi|nahin|nai|nhi|mat|cancel|stop|skip|leave|forget|rehne|chh?od\\w*",
  'wait|hold|ruk\\w*|thehr\\w*|later|baad|tomorrow|tonight|kal|parso|soon|(?:a|one|two) (?:bit|sec\\w*|min\\w*|moment)|thod[aei]',
  'maybe|perhaps|probably|might|think|guess|suppose|hmm+|umm*|unsure|doubt\\w*|confus\\w*|should|could|shayad|lagta|soch\\w*|dekh\\w*|pata|hopefully|almost|nearly',
  'what|how|which|who|whose|where|why|kya|kyu\\w*|kyon|kab|kahan|kais[aei]|kitn\\w*|kaun\\w*|kons[aei]',
  'address|office|cash|cod|card|upi|pay\\w*|coupon|offer|discount|note|gate|bell|call|driver|rider|gift|wrap|tell|ask|bolo|bata\\w*',
  '(?<!\\b(?:this|that) )ones?|wal[aei]|waal[aei]',
].join('|') + ")\\b|^(?:(?:yes|haan|ok|okay)[, ]+)?(?:is|are|does|did|can|will|would|has|have) (?:it|this|that|the|they|you|i|we)\\b" +
  // "Yes, and a coke" asks for more. "Go ahead and place it" and "go ahead with it" don't.
  "|\\band\\b(?! (?:order|place|confirm|proceed|go|book|buy|send|get|do|bring|thanks?|please)\\b)|\\bwith\\b(?! (?:it|this|that|the order|my order)\\b)");
/** These have a "no" or a "more" in them and stand in no yes's way: "nothing else, order it", "aur kuch nahi, mangwa do", "why not". */
const harmless = /\b(?:no (?:problem|issues?|worries|prob|tension)|why not|not bad|nothing (?:else|more)|no more|(?:aur )?(?:kuch|koi) (?:aur )?(?:nahi|nahin|nhi|nai)(?: (?:chahiye|lena))?|aur (?:kuch|koi) (?:nahi|nahin|nhi|nai)(?: (?:chahiye|lena))?|koi (?:baat|dikkat|problem|tension) (?:nahi|nahin|nhi)(?: hai)?|i(?:'d| would) (?:like|love) to|can'?t wait|don'?t worry)\b/g;
/** Somebody who only likes what they see, or says "ok", hasn't ordered it yet. */
const goAhead = /\b(?:y+e+s+|y(?:eah|ea|ep|up)+h*|haa*n+|haa*n?ji|ji|sure|surely|certainly|absolutely|definitely|of course|bilkul|zaroor|pakka|confirm\w*|approved?|go (?:ahead|for it)|proceed|do (?:it|that)|let'?s (?:do|go|order|get)|order|place|book|buy|(?:get|send|bring|take|lock|ship) (?:it|that)|(?:kar|mang[wv]?a|bhej|bhijwa|laga|karwa) ?(?:do|dijiye|dijiyega|dena|lo|lijiye)|karo|kardo|mang[wv]?ao|bhejo)\b/;
/**
 * Whether their own words are a clear yes. A model that reads one in them is only the first key. `total` is the price that they agree to, and
 * `dishes` is what is on the order. `about` has the words that belong to the question itself, such as "cancel".
 */
export function consents(raw: string, { total, dishes = [], about }: { total?: number; dishes?: { dish_name: string }[]; about?: RegExp } = {}): boolean {
  let text = tidy(raw).replace(harmless, ' ');
  if (about) text = text.replace(new RegExp(about, 'g'), ' ');
  // "Yes, ₹513 is fine" has the very same price in it. Any other number is a change or a condition.
  text = text.replace(/(?:₹|\brs\.? ?)? ?\b\d[\d,]*(?:\.\d+)?\b/g, amount => (Number(amount.replace(/[^\d.]/g, '').replace(/^\./, '')) === total ? ' ' : amount));
  if (/\d/.test(text) || butNot.test(text) || countsIn(text).length || !(goAhead.test(text) || (about && goAhead.test(tidy(raw))))) return false;
  // "Yes, order the dabeli" names the only dish there is. Any other food is something they want as well.
  const [dish, ...others] = dishes;
  const own = dish && !others.length ? ` ${plainWords(dish.dish_name)} ` : '';
  return termsIn(text).every(term => term.sort?.by === 'eta_minutes' || own.includes(` ${term.said} `));
}
export function approval(pending: Extract<NonNullable<State['pending']>, { quote: unknown }>): Write {
  const { quote, challenge } = pending;
  return { name: 'place_order', args: { confirmation_id: quote.confirmation_id,
    ...(challenge && { challenge_id: challenge, acknowledged_total_inr: quote.total_inr }) } };
}
