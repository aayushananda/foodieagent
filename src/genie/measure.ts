import { isFood } from '../close.ts';
import { unsaid } from '../silent.ts';
import { listed, type Field, type Range } from '../wants.ts';
import { kitchensIn } from './kitchens.ts';

// Two things about a number that a model gets wrong and the words tell plainly: what it is a number of, and on which side of it
// somebody wants to stay.

const premises = '(?:kitchens?|restaurants?|places?|outlets?)';
const rated = '(?:rated|ratings?|stars?|reviews?)';
const good = '(?:best|top|better|finest|highest|high|higher|well|good|great|nice|decent|worst|lowest|achh?[aei]|achh?i|badhiya|behtar\\w*)';
/** "The best kitchen", "kitchens rated over 4.5", "4.5 rating wale kitchen", "which kitchen is better?" */
const ofKitchen = new RegExp(`\\b(?:${good}|${rated})(?:[ -](?:${rated}|\\+|\\d(?:\\.\\d)?|wal[aei]|and up|or (?:more|higher|above)))* ${premises}\\b|\\b${premises} (?:(?:that|which|whose|with|having|jo|jis\\w*|jin\\w*|ki|ka|ke|is|are|has|have|a|an|the|its|only|more|less|than|over|above|under|below|at|least|atleast|minimum|or|higher|se|zyada|upar|kam|\\d(?:\\.\\d)?\\+?) )*(?:${good} )?${rated}\\b|` +
  `\\b${premises}(?: (?:is|are|was|sabse|zyada|kaun ?s[aei]|one is|ones are))* ${good}(?: ${rated})?(?: wal[aei])?(?=\\s*(?:$|[?.!,]|hai\\b|hain\\b|or\\b|ya\\b))`);
const ofDish = new RegExp(`\\b(?:dish(?:es)?|food|meals?|items?|khana)(?: (?:that|which|is|are|with|a|the|jo|jiski|ki|ka))* (?:${good} )?(?:${good}|${rated})\\b|\\b(?:${good}|${rated})(?: (?:${rated}|wal[aei]))* (?:dish(?:es)?|food|meals?|items?|khana)\\b`);
/** "Aise kitchen ka khana jiski rating 4.5 se upar ho" rates the kitchen, although the food stands in between. */
const itsFood = new RegExp(`\\b(ais[aei]|us|un|kisi|koi|such an?|any|an?|some) (${premises}) (?:(?:ka|ki|ke|se|wal[aei]) )+(?:khana|food|dish(?:es)?|kuch|cheez\\w*|items?) (?=(?:jis|jin|jo)\\w*)`, 'g');
const ratesKitchen = (raw: string) => { const text = raw.replace(itsFood, '$1 $2 '); return ofKitchen.test(text) && !ofDish.test(text); };
const cooks = /\b(?:cook(?:s|ed|ing)?|prep(?:s|ped|are[sd]?|aring|aration)?|made (?:in|within|under)|(?:quick|fast|easy|long|time|minutes?) to make|ban(?:t[aeiy]|n[aei]|aa?n[aei]|kar|k[ae]|e|eg[aei]| ?ja\w*)|pak(?:t[aei]|n[aei]|a?kar|e|eg[aei]| ?ja\w*)|tai?yy?a+r|stove|oven|tawa|tandoor|chulh[ae]|on the (?:fire|flame|gas|grill))\b/;
/** "Freshly cooked, within 30 minutes" speaks of the food, and then of the way to the door. */
const asFood = /\b(?:fresh(?:ly)?|well|slow|home|half|just|nicely|properly|perfectly)[ -](?:cooked|prepared|made)\b|\bhome cooking\b/g;
const arrives = /\b(?:arriv\w*|deliver\w*|reach\w*|(?:get|be|come)s? (?:to me|here)|here in|pahunch\w*|aa(?:ye|yeg[aei]|t[aei]|n[aei]|ja\w*)|mil(?:e|eg[aei]|t[aei]|ja\w*))\b/;

/** Anything that could mean the time in the kitchen. Without one of these, "it takes 45 minutes" is the time until it's here. */
const made = /\b(?:ready|mak(?:e|es|ing)|made|kitchen)\b/;

/** What a word such as "best" or "quickest" measures in this message, where it isn't what a model may take it for: the dish itself or its kitchen, and the time until it's here or the time it cooks. */
export function measures(raw: string): Partial<Record<Field, Field>> {
  const text = raw.toLowerCase().replace(/[’‘`´]/g, "'").replace(/\s+/g, ' ').replace(asFood, ' ');
  const kitchens = new RegExp(`\\b${premises}\\b`).test(text);
  return { ...(ratesKitchen(text) ? { dish_rating: 'rating' as const } : !kitchens && { rating: 'dish_rating' as const }), ...(!kitchens && !/\bbands?\b/.test(text) && { price_band: 'total_inr' as const }), ...(cooks.test(text) ? !arrives.test(text) && { eta_minutes: 'prep_minutes' as const } : !made.test(text) && { prep_minutes: 'eta_minutes' as const }) };
}

export type Side = {
  /** They want this number or more, and not this number or less. */
  least: boolean;
  /** The number itself is out: "under 300", "more than 4". */
  strict: boolean;
};
const what = "(?:\\s*(?:₹|rs\\.?|inr|price|spice(?: level)?|level|rating|rated|stars?|about|around|exactly|a|the|of|is))*\\s*[:=]?\\s*$";
const unit = '\\s*(?:(?:₹|/-|rs\\.?|inr|rupees?|rupaye|rupay|bucks|min(?:ute)?s?|hours?|hrs?|ghant\\w*|km|kms|kilomet\\w+|stars?|level|out of 5|rating|ki|ka|ke|wal[aei])\\s*)*';
const atLeast: Side = { least: true, strict: false }, over: Side = { least: true, strict: true }, atMost: Side = { least: false, strict: false }, under: Side = { least: false, strict: true };
/** "Over 100 and up to 200" says something about the next number, and "100 and up" about this one. */
const alone = '(?!\\s*(?:to|than)?\\s*(?:₹|rs\\.?|inr)?\\s*\\d)';
/** The words before a number, or after it, and what they say. The first that fits counts. */
const before: [RegExp, Side][] = ([
  ['\\b(?:zyada|jyada|zada) se (?:zyada|jyada|zada)', atMost],
  ['\\b(?:over|above|(?:more|greater|higher|bigger|longer|later|further|farther|costlier|pricier|dearer|better|spicier|hotter|more expensive) than|after|beyond|upwards? of|north of|exceed(?:s|ing)?|go(?:es|ing)? past)|>', over],
  ['\\b(?:at ?least|atleast|min(?:imum)?(?: of)?|lowest|kam se kam|starting(?: at| from)?|from)|>=', atLeast],
  ['\\b(?:under|below|(?:less|fewer|lower|cheaper|earlier|sooner|quicker|faster|nearer|closer) than|before)|<', under],
  ["\\b(?:within|in|inside|up ?to|at ?(?:the )?most|max(?:imum)?(?: of)?|highest|by|till|until|(?:budget|limit|cap|ceiling)(?: of| is| hai)?|(?:cap|keep|limit|hold) (?:it|this|that|the (?:price|total|cost|bill)) (?:at|to)|most (?:i|we) (?:can|could|will|would|want to) (?:pay|spend|afford|wait) is)|<=", atMost],
] as [string, Side][]).map(([words, side]) => [new RegExp(`(?:${words})${what}`), side]);
const after: [RegExp, Side][] = ([
  ['\\s*(?:ya|or|and) (?:(?:usse|us se|isse) )?(?:zyada|jyada|upar|more|higher|above|over|up|better|later|longer|further|farther|baad)\\b' + alone + '|\\s*(?:\\+|plus\\b|(?:ke )?baad\\b|upwards\\b|and (?:above|over|up)\\b' + alone + '|minimum\\b|at least\\b)', atLeast],
  ['\\s*(?:ya|or|and) (?:(?:usse|us se|isse) )?(?:kam|neeche|less|lower|below|under|cheaper|sooner|earlier|faster|quicker|nearer|closer)\\b' + alone, atMost],
  ['\\s*(?:se (?:zyada|jyada|zada|upar|oopar|mehng[aei]|door|baad|aage)|ke (?:upar|oopar))\\b', over],
  ['\\s*(?:se (?:kam|neeche|niche|pehle|pahle|sast[aei]|paas|kareeb)|ke (?:neeche|niche))\\b', under],
  ['\\s*(?:tak|ke (?:andar|under|bheetar|daayre)|mein|me|main|max(?:imum)?|tops|at (?:the )?most|(?:hi )?(?:hai |hain )?(?:mere|hamare) paas|hi (?:hai|hain))\\b', atMost],
  // "250 budget", "250 is my limit"
  ["\\s*(?:is )?(?:my |mera |meri |total )?(?:budget|limit|cap|max(?:imum)?)\\b(?! (?:hata|nahi|nahin|khatam|chhod|bhool|off|gone|(?:is|does|do)(?:n'?t| not| gone| off| no longer)))", atMost],
] as [string, Side][]).map(([words, side]) => [new RegExp(`^${unit}(?:${words})`), side]);
/** How much money or time somebody has. "It must have 4 stars" is another thing. */
const theirs = new RegExp(`\\b(?:for|only|just|sirf|bas|keval|(?:have|got|paas|wait|spend|pay|afford)(?: only| just| sirf| bas| for)?)${what}`);

/** A no in the same thought. "Can't you find something under 200?" and "why not something under 200?" ask for it. */
const noes = /\b(?:(?:no|not|nothing|none|nobody|never|cannot|without)\b(?! (?:only|just)\b)|(?:do|does|did|is|are|was|should|would|could|ca|wo|must|need|have|has|sha)n'?t\b(?! (?:you|u|we|i|they|there|it|the|this|that|these|those|your|only|just)\b))/g;
/** After a no, these say that a limit isn't one: "I don't mind paying more than 300", "it doesn't have to be under 300". */
const noLimit = /\b(?:mind|care|matters?|bothers?|bothered|worry|worried|problem|issue|concern)\b|^ (?:have|need|got) to\b/;
/** What may stand between a no and "under". "Not too spicy under 200" and "I can't find anything under 200" still want to stay below it. */
const plain = /^(?: (?:show|give|get|bring|send|want|need|me|us|any|anything|thing|things|dish|dishes|food|meals?|ones?|it|that|which|is|are|be|to|cost\w*|tak(?:es?|ing)|com(?:es?|ing)|arriv\w*|deliver\w*|priced|rated|rating|of|a|the|go|goes|in|at|for|with|from|by|kitchens?|restaurants?|places?|outlets?|whose|ha(?:s|ve|ving)))*$/;
const thoughts = /[,.;:!?]|\b(?:but|par|lekin|magar|so|then|because|though|and|aur)\b/;
const scale = /^(?:spice|spicy|level|mirch|rating|price)$/;
const isWish = (word: string) => !scale.test(word) && (isFood(word) || !!listed(word) || !!unsaid(word));
/** What a no before a comparison does to it: it turns it around, it says that there's no limit, or it belongs to something else. */
function turned(front: string, { least }: Side, n: number): 'around' | 'free' | null {
  const thought = front.split(thoughts).at(-1)!;
  const last = [...thought.matchAll(noes)].at(-1);
  if (!last || /\bwhy $/.test(thought.slice(0, last.index))) return null;
  const between = thought.slice(last.index + last[0].length).trimEnd();
  if (noLimit.test(between)) return 'free';
  // "No spice under 200" has a wish and a price in it, and "no spice level under 3" has one number.
  const others = between.split(' ').filter(word => n > 5 || !scale.test(word)).join(' ');
  return (least || /\bbefore$/.test(between) ? !others.split(' ').some(word => isWish(word) || (n > 5 && /^(?:spice|spicy|mirch)$/.test(word))) : plain.test(others)) ? 'around' : null;
}
const lifted = /\b(?:forget|ignore|drop|remove|lift|scrap|clear|cancel|never ?mind|no more|no|not|without)(?: about)?(?: (?:the|my|that|this|any))* ?(?:₹|rs\.? ?|inr ?)?$/;
/** "250 se zyada nahi", "250 se zyada kharch nahi karna", and "250 se zyada bhi chalega" */
const [nahi, bhi] = [/^([^,.;!?]{0,28}?)\b(?:nahi|nahin|nai|na|mat)\b/, /^(?: (?:is|are|would be|ka|ki|ke|ho|hua|to|toh|even))*(?: (?:also|too|bhi))? (?:is |are )?(?:fine|ok|okay|alright|chalega|chalegi|no problem|theek|thik)\b/];
/** "150-250" and "20 to 30 minutes" are two ends of one thing. */
const toMore = /^\s*(?:₹|\/-|rs\.?|inr|rupees?|rupaye|min(?:ute)?s?|kms?)?\s*(?:to|se|-|–)\s*(?:₹|rs\.?|inr)?\s*(\d+(?:\.\d+)?)/;
/** "Within 20-30 minutes" is up to 30, and nobody minds when it's here in 15. */
const upToIt = /\b(?:within|in|inside|under|below|less than|up ?to|at most|max(?:imum)?(?: of)?|by|not more than)\s*(?:₹|rs\.?|inr)?\s*$/;
const leavesOut = /\b(?:(?:filter|leave|rule|take|cut|weed|throw|sort)(?:ed|ing)? out|exclud\w*|hide|skip|drop|remove|get rid of|avoid|lose|hata\w*|nikaa?l\w*)\b[^.;!?]*$/;
/** On which side of a number they want to stay, or "any" when it is no limit after all. */
function read(raw: string, n: number): Side | 'any' | null {
  const text = raw.toLowerCase().replace(/[’‘`´]/g, "'").replace(/(?<=\d),(?=\d)/g, '').replace(/\s+/g, ' ');
  const at = [...text.matchAll(/(?<![\d.])\d+(?:\.\d+)?(?![\d]|(?:st|nd|rd|th)\b)/g)].find(match => Number(match[0]) === n);
  if (!at) return null;
  const [front, rest] = [text.slice(Math.max(0, at.index - 64), at.index), text.slice(at.index + at[0].length)];
  if (Number(toMore.exec(rest)?.[1] ?? 0) > n) return null;
  const around = ({ least, strict }: Side): Side => ({ least: !least, strict: !strict });
  // "4 se zyada nahi" and "in 45 minutes or later" turn it around at their end.
  const [behind, its] = after.find(([words]) => words.test(rest)) ?? [];
  if (behind && its && (its !== atMost || /(?: (?:kam|less|lower|below|under|cheaper|sooner|earlier|faster|quicker|nearer|closer)|\b(?:budget|limit|cap|max(?:imum)?))$/.test(behind.exec(rest)![0]))) {
    const [words] = behind.exec(rest)!;
    const end = rest.slice(words.length);
    // "Forget the 250 limit"
    if ((its === over && bhi.test(end)) || (/\b(?:budget|limit|cap|max(?:imum)?)$/.test(words) && lifted.test(front))) return 'any';
    // "Mat dikhao 250 se upar wale"
    if (its === over && /\b(?:mat|nahi|nahin)(?: (?:dikhao|dikhana|do|dena|chahiye|lana|batao|karna))? ?$/.test(front)) return atMost;
    const [no, between] = nahi.exec(end) ?? [];
    if (no !== undefined && its.strict) {
      if (/\b(?:farak|dikkat|problem|parwah|chinta|tension|baat)\b/.test(between!)) return 'any';
      if (its.least ? !between!.split(' ').some(isWish) : /^(?: ?(?:ka|ki|ke|kuch|wal[aei]|mein|bhi|toh?|se|rating|stars?|dish|kitchens?|restaurants?|jagah|dukaan|khana|lana|aana|dena|chahiye|aaye|ho|hona|koi))* ?$/.test(between!)) return around(its);
    }
    // "It can't cost 200 or more" stays below 200, and "kam se kam 45" has said it before.
    const turn = its.strict ? null : turned(front, atLeast, n);
    return turn === 'free' ? 'any' : turn ? around(its) : its;
  }
  for (const [words, side] of before) {
    const match = words.exec(front);
    if (!match) continue;
    if (side === over && bhi.test(rest.replace(new RegExp(`^${unit}`), ' '))) return 'any';
    // "Filter out soy and anything over 35 minutes"
    if (side === over && leavesOut.test(front.slice(0, match.index))) return atMost;
    const turn = side.strict || /^(?:within|in|by)\b/.test(match[0]) ? turned(front.slice(0, match.index) + (/^before\b/.test(match[0]) ? 'before' : ''), side, n) : null;
    return turn === 'free' ? 'any' : turn ? around(side) : side;
  }
  return its ?? null;
}
/** On which side of a number they want to stay. Null when the words don't tell, such as in "between 150 and 250" and "budget 150-250". */
export function sideOf(raw: string, n: number): Side | null {
  const side = read(raw, n);
  return side === 'any' ? null : side;
}

const dearKitchens = new RegExp(`\\b(?:expensive|pricey|costly|fancy|posh|upscale|premium|high[- ]end|mehng[aei]) (?:wal[aei] )?${premises}\\b`);
const cheapKitchens = new RegExp(`\\b(?:cheap|budget|low[- ]cost|inexpensive|sast[aei]) (?:wal[aei] )?${premises}\\b`);
/** The words that may stand between a number and what it is a number of: "4 or more stars", "spice level of at least 4". */
const link = "(?:\\s*(?:\\+|plus|(?:and|aur)(?= (?:above|over|up|more|higher|better|below|under|less|zyada|upar|kam)\\b)|or|ya|usse|isse|se|at|least|atleast|most|no|not|(?:should|must|ca|wo|does|do|is)n'?t|cannot|go|goes|exceed|max(?:imum)?|min(?:imum)?|up|upto|to|under|below|over|above|more|less|than|higher|lower|better|greater|kam|zyada|jyada|zada|upar|neeche|tak|exactly|about|around|of|is|are|be|should|shud|must|a|an|the|ki|ka|ke|ho|only|just|sirf|range|between|beech|wal[aei]))*\\s*[:=-]?\\s*";
const units: [name: 'band' | 'spice' | 'stars' | 'hours' | 'minutes' | 'km' | 'price', front: string | null, rest: string][] = [
  ['band', 'price bands?', 'price band'],
  ['spice', '(?:spice|spicy|spiciness|spicier|hotter|mirch|teekhapan)(?: (?:level|lvl))?', '(?:(?:spice|mirch|spicy|teekh\\w*)(?: (?:level|lvl))?|(?:level|lvl)(?: (?:ki|ka|ke|of|wal[aei]))* (?:spice|mirch|spicy|teekh\\w*))'],
  ['stars', '(?:rated|ratings?|stars?)', '(?:rated|ratings?|stars?|out of 5)'],
  ['hours', null, '(?:hours?|hrs?|ghant\\w*)'], ['minutes', null, 'min(?:ute)?s?'], ['km', null, '(?:kms?|kilomet\\w+)'],
  ['price', "(?:₹|rs\\.?|inr|price[ds]?|cost(?:s|ing)?|budget|cap|ceiling|pay|spend(?:ing)?|daam|keemat|paise)", '(?:₹|/-|rs\\.?|inr|rupees?|rupaye|rupay|bucks)'],
];
const nextTo = units.map(([name, front, rest]) => ({ name, before: front ? new RegExp(`(?:^|[^\\p{L}])${front}(?![\\p{L}])${link}$`, 'u') : null, after: new RegExp(`^${link}${rest}(?![\\p{L}])`, 'u') }));
/** Stars, spice and price bands end at five. */
const upTo5 = ['stars', 'spice', 'band'];
/** "Under 500 calories" is a number of something that no menu here knows. */
const unknown = /^\s*-?\s*(?:%|percent|hundred|thousand|sau\b|hazaa?r|lakhs?|m\b|met(?:er|re)s?|ratings|reviews?|votes?|g\b|gms?\b|grams?|kg|ml|k?cal\b|calories|protein|people|persons?|friends|log\b|plates?|portions?|servings?|dishes|items?|baje|bje|am\b|pm\b|o'?clock|:)/;
/** `range` is empty for a number that sets no limit, such as the 20 in "within 20-30 minutes". */
export type Amount = { n: number; field: Field; range: Range };
/** Every number in a message whose unit and side are clear: "under ₹300", "45 minutes or later", "between 3 and 5 km", "spice level 4". */
export function amountsIn(raw: string): Amount[] {
  // The number in "Dosa Point 12" is part of its name.
  const named = kitchensIn(raw);
  const text = named.reduce((left, name) => left.replace(name, ' , '), raw).toLowerCase().normalize('NFKC').replace(/[’‘`´]/g, "'").replace(/(?<=\d),(?=\d{2,3}\b)/g, '').replace(/\s+/g, ' ');
  const found = [...text.matchAll(/(?<![\d.\p{L}])\d+(?:\.\d+)?(?!\d|(?:st|nd|rd|th)\b)/gu)].map(match => {
    const [n, front, rest] = [Number(match[0]), text.slice(Math.max(0, match.index - 60), match.index), text.slice(match.index + match[0].length)];
    // What comes right after a number counts more than what came before it.
    const fit = nextTo.filter(({ name }) => n <= 5 || !upTo5.includes(name));
    // "Properly hot, 4 or 5 out of 5" is about how hot it is.
    const outOf = /^(?: (?:or|to|ya) \d)? out of 5\b/.test(rest) && !/\b(?:rat\w*|stars?|reviews?)\b/.test(text) && /\b(?:hot|spic\w*|teekh\w*|mirch\w*|heat|mild)\b/.test(front);
    const unit = outOf ? 'spice' as const : unknown.test(rest) || /^k\b/.test(rest) ? undefined : (fit.find(({ after }) => after.test(rest)) ?? fit.find(({ before }) => before?.test(front)))?.name;
    return { n, at: match.index, end: match.index + match[0].length, front, rest, unit };
  });
  const spans = found.flatMap((low, i) => {
    const high = found[i + 1];
    if (!high || low.n >= high.n) return [];
    const middle = text.slice(low.end, high.at);
    const plain = /^\s*(?:₹|\/-|rs\.?|inr|rupees?|rupaye|min(?:ute)?s?|km)?\s*(to|se|-|–|and|aur|&|or|ya)\s*(?:₹|rs\.?|inr)?\s*$/.exec(middle)?.[1];
    return plain && (/\bbetween\b[^\d]*$/.test(low.front) || /^[^\d]*\bbeech\b/.test(high.rest) || ['to', 'se', '-', '–'].includes(plain) || (['or', 'ya'].includes(plain) && [low.unit, high.unit].includes('spice'))) ? [[low, high] as const] : [];
  });
  const kitchens = named.length > 0 || new RegExp(`\\b${premises}\\b`).test(text);
  const [cooked, delivered] = [cooks.test(text), arrives.test(text)];
  const fieldOf = (unit: (typeof units)[number][0] | undefined, n: number, rest: string, sided: boolean): Field | null => {
    switch (unit) {
      case 'band': return 'price_band';
      case 'spice': return 'spice_level';
      case 'stars': return ratesKitchen(text) ? 'rating' : kitchens ? null : 'dish_rating';
      // "Cooked in 15 minutes, and here in 30" has both.
      case 'hours': case 'minutes': return cooked ? delivered ? null : 'prep_minutes' : made.test(text) ? null : 'eta_minutes';
      case 'km': return 'distance_km';
      case 'price': return 'total_inr';
      // Nobody waits 200 minutes or eats 200 portions, and nobody pays ₹5.
      default: return sided && n >= 50 && !unknown.test(rest) && !/^\s*k\b/.test(rest) ? 'total_inr' : null;
    }
  };
  // "Only the expensive kitchens" is the highest of three price bands, and "cheap kitchens" the lowest.
  const [dear, cheap] = [dearKitchens, cheapKitchens].map(pattern => pattern.test(text) && !/\bbands?\b/.test(text)) as [boolean, boolean];
  const bands: Amount[] = dear !== cheap ? [{ n: dear ? 3 : 1, field: 'price_band', range: dear ? { at_least: 3 } : { at_most: 1 } }] : [];
  return [...bands, ...found.flatMap((one): Amount[] => {
    const span = spans.find(pair => pair.includes(one));
    const unit = one.unit ?? span?.find(other => other.unit)?.unit;
    const said = span ? null : read(text, one.n);
    const has = !span && !said && theirs.test(one.front);
    const field = fieldOf(unit, one.n, span ? span[1].rest : one.rest, !!said || !!span || has);
    if (!field) return [];
    if (said === 'any') return [{ n: one.n, field, range: {} }];
    const side = has && ['total_inr', 'eta_minutes', 'prep_minutes'].includes(field) ? atMost : said;
    const n = unit === 'hours' ? one.n * 60 : one.n;
    // "Price band 1" is that one, and "4 stars" are four at least.
    const range: Range | null = span ? (one !== span[0] ? { at_most: n } : upToIt.test(one.front) ? {} : { at_least: n }) : side ? { [side.least ? side.strict ? 'over' : 'at_least' : side.strict ? 'under' : 'at_most']: n }
      : field === 'price_band' || field === 'spice_level' ? { at_least: n, at_most: n } : unit === 'stars' ? { at_least: n } : null;
    return range ? [{ n, field, range }] : [];
  })];
}
