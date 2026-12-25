import type { Field, Range } from '../wants.ts';
import { kitchensIn } from './kitchens.ts';

// Two things about a number that a model gets wrong and the words tell plainly: what it is a number of, and on which side of it
// somebody wants to stay.

const premises = '(?:kitchens?|restaurants?|places?|outlets?)';
const rated = '(?:rated|ratings?|stars?|reviews?)';
const good = '(?:best|top|better|finest|highest|high|higher|well|good|great|nice|decent|worst|lowest|achh?[aei]|achh?i|badhiya|behtar\\w*)';
/** "The best kitchen", "kitchens rated over 4.5", "4.5 rating wale kitchen", "which kitchen is better?" */
const ofKitchen = new RegExp(`\\b(?:${good}|${rated})(?:[ -](?:${rated}|\\+|\\d(?:\\.\\d)?|wal[aei]|and up|or (?:more|higher|above)))* ${premises}\\b|\\b${premises} (?:(?:that|which|with|having|jo|jis\\w*|jin\\w*|ki|ka|ke|is|are|has|have|a|an|the|its|only|more|less|than|over|above|under|below|at|least|atleast|minimum|or|higher|se|zyada|upar|kam|\\d(?:\\.\\d)?\\+?) )*(?:${good} )?${rated}\\b|` +
  `\\b${premises}(?: (?:is|are|was|sabse|zyada|kaun ?s[aei]|one is|ones are))* ${good}(?: ${rated})?(?: wal[aei])?(?=\\s*(?:$|[?.!,]|hai\\b|hain\\b|or\\b|ya\\b))`);
const ofDish = new RegExp(`\\b(?:dish(?:es)?|food|meals?|items?|khana)(?: (?:that|which|is|are|with|a|the|jo|jiski|ki|ka))* (?:${good} )?(?:${good}|${rated})\\b|\\b(?:${good}|${rated})(?: (?:${rated}|wal[aei]))* (?:dish(?:es)?|food|meals?|items?|khana)\\b`);
const cooks = /\b(?:cook(?:s|ed|ing)?|prep(?:s|ped|are[sd]?|aring|aration)?|made (?:in|within|under)|(?:quick|fast|easy|long|time|minutes?) to make|ban(?:t[aeiy]|n[aei]|aa?n[aei]|kar|k[ae]|e|eg[aei]| ?ja\w*)|pak(?:t[aei]|n[aei]|a?kar|e|eg[aei]| ?ja\w*)|tai?yy?a+r)\b/;
/** "Freshly cooked, within 30 minutes" speaks of the food, and then of the way to the door. */
const asFood = /\b(?:fresh(?:ly)?|well|slow|home|half|just|nicely|properly|perfectly)[ -](?:cooked|prepared|made)\b|\bhome cooking\b/g;
const arrives = /\b(?:arriv\w*|deliver\w*|reach\w*|(?:get|be|come)s? (?:to me|here)|here in|pahunch\w*|aa(?:ye|yeg[aei]|t[aei]|n[aei]|ja\w*)|mil(?:e|eg[aei]|t[aei]|ja\w*))\b/;

/** Anything that could mean the time in the kitchen. Without one of these, "it takes 45 minutes" is the time until it's here. */
const made = /\b(?:ready|mak(?:e|es|ing)|made|kitchen)\b/;

/** What a word such as "best" or "quickest" measures in this message, where it isn't what a model may take it for: the dish itself or its kitchen, and the time until it's here or the time it cooks. */
export function measures(raw: string): Partial<Record<Field, Field>> {
  const text = raw.toLowerCase().replace(/[’‘`´]/g, "'").replace(/\s+/g, ' ').replace(asFood, ' ');
  const kitchens = new RegExp(`\\b${premises}\\b`).test(text);
  return { ...(ofKitchen.test(text) && !ofDish.test(text) ? { dish_rating: 'rating' as const } : !kitchens && { rating: 'dish_rating' as const }), ...(!kitchens && !/\bbands?\b/.test(text) && { price_band: 'total_inr' as const }), ...(cooks.test(text) ? !arrives.test(text) && { eta_minutes: 'prep_minutes' as const } : !made.test(text) && { prep_minutes: 'eta_minutes' as const }) };
}

export type Side = {
  /** They want this number or more, and not this number or less. */
  least: boolean;
  /** The number itself is out: "under 300", "more than 4". */
  strict: boolean;
};
/** A no, and the words that may stand between it and "under". "Not spicy, and under 200" says no to the spice only. */
const none = "\\b(?:no|not|nothing|none|never|cannot|(?:do|does|did|is|are|should|would|could|ca|wo|must|need)n'?t)\\b(?: (?:show|give|get|want|need|me|us|any|anything|thing|things|dish|dishes|food|meals?|ones?|it|that|which|is|are|be|to|cost\\w*|tak\\w*|com\\w*|arriv\\w*|deliver\\w*|priced|rated|of|a|the|much|go|goes))*";
const what = "(?:\\s*(?:₹|rs\\.?|inr|price|spice(?: level)?|level|rating|rated|stars?|about|around|exactly|a|the|of|is))*\\s*[:=]?\\s*$";
const unit = '\\s*(?:(?:₹|/-|rs\\.?|inr|rupees?|rupaye|rupay|bucks|min(?:ute)?s?|hours?|hrs?|ghant\\w*|km|kms|kilomet\\w+|stars?|level|out of 5|rating|ki|ka|ke|wal[aei])\\s*)*';
const nahi = '(?:[^,.;!?]{0,12})\\b(?:nahi|nahin|nai|na|mat)\\b';
/** "Over 100 and up to 200" says something about the next number, and "100 and up" about this one. */
const alone = '(?!\\s*(?:to|than)?\\s*(?:₹|rs\\.?|inr)?\\s*\\d)';
/** The words before a number, or after it, and what they say. The first that fits counts. */
const before: [RegExp, Side][] = [
  [new RegExp(`${none} (?:under|below|less than|fewer than|lower than|cheaper than|before|within|in|earlier than|sooner than|quicker than|faster than|nearer than|closer than)${what}`), { least: true, strict: false }],
  [new RegExp(`${none} (?:over|above|more than|greater than|higher than|later than|longer than|after|beyond|further than|farther than|costlier than)${what}`), { least: false, strict: false }],
  [new RegExp(`\\b(?:zyada|jyada|zada) se (?:zyada|jyada|zada)${what}`), { least: false, strict: false }],
  [new RegExp(`(?:\\b(?:over|above|more than|greater than|higher than|bigger than|longer than|later than|after|beyond|further than|farther than|exceeding)|>)${what}`), { least: true, strict: true }],
  [new RegExp(`(?:\\b(?:at ?least|atleast|min(?:imum)?(?: of)?|kam se kam|starting(?: at| from)?|from)|>=)${what}`), { least: true, strict: false }],
  [new RegExp(`(?:\\b(?:under|below|less than|fewer than|lower than|cheaper than|before|quicker than|faster than|nearer than|closer than)|<)${what}`), { least: false, strict: true }],
  [new RegExp(`(?:\\b(?:within|in|inside|up ?to|at ?(?:the )?most|max(?:imum)?(?: of)?|by|till|until|(?:budget|limit|cap|ceiling)(?: of| is)?)|<=)${what}`), { least: false, strict: false }],
];
const after: [RegExp, Side][] = [
  [new RegExp(`^${unit}\\s*se (?:kam|neeche|niche|pehle|pahle|sast[aei]|paas)\\b${nahi}`), { least: true, strict: false }],
  [new RegExp(`^${unit}\\s*se (?:zyada|jyada|zada|upar|oopar|mehng[aei]|door|baad|aage)\\b${nahi}`), { least: false, strict: false }],
  [new RegExp(`^${unit}\\s*(?:ya|or|and) (?:(?:usse|us se|isse) )?(?:zyada|jyada|upar|more|higher|above|over|up|better|later|longer|further|farther)\\b${alone}|^${unit}\\s*(?:\\+|plus\\b|ke baad\\b|and (?:above|over|up)\\b${alone}|minimum\\b|at least\\b)`), { least: true, strict: false }],
  [new RegExp(`^${unit}\\s*(?:ya|or) (?:(?:usse|us se|isse) )?(?:kam|neeche|less|lower|below|under|cheaper|sooner|earlier|nearer|closer)\\b${alone}`), { least: false, strict: false }],
  [new RegExp(`^${unit}\\s*se (?:zyada|jyada|zada|upar|oopar|mehng[aei]|door|baad|aage)\\b`), { least: true, strict: true }],
  [new RegExp(`^${unit}\\s*se (?:kam|neeche|niche|pehle|pahle|sast[aei])\\b`), { least: false, strict: true }],
  [new RegExp(`^${unit}\\s*(?:tak|ke (?:andar|under|bheetar)|mein|me|main|max(?:imum)?|tops|at (?:the )?most)\\b`), { least: false, strict: false }],
];
/** On which side of a number they want to stay. Null when the words don't tell, such as in "between 150 and 250". */
export function sideOf(raw: string, n: number): Side | null {
  const text = raw.toLowerCase().replace(/[’‘`´]/g, "'").replace(/(?<=\d),(?=\d)/g, '').replace(/\s+/g, ' ');
  const at = [...text.matchAll(/(?<![\d.])\d+(?:\.\d+)?(?![\d]|(?:st|nd|rd|th)\b)/g)].find(match => Number(match[0]) === n);
  if (!at) return null;
  const [front, rest] = [text.slice(Math.max(0, at.index - 48), at.index), text.slice(at.index + at[0].length)];
  // "4 se zyada nahi" and "in 45 minutes or later" turn it around at their end, and "kam se kam 45" has said it before.
  const [first] = after.slice(0, 4).filter(([words]) => words.test(rest));
  return (first ?? before.find(([words]) => words.test(front)) ?? after.find(([words]) => words.test(rest)))?.[1] ?? null;
}

/** The words that may stand between a number and what it is a number of: "4 or more stars", "spice level of at least 4". */
const link = "(?:\\s*(?:\\+|plus|(?:and|aur)(?= (?:above|over|up|more|higher|better|below|under|less|zyada|upar|kam)\\b)|or|ya|usse|isse|se|at|least|atleast|most|max(?:imum)?|min(?:imum)?|up|upto|to|under|below|over|above|more|less|than|higher|lower|better|greater|kam|zyada|jyada|zada|upar|neeche|tak|exactly|about|around|of|is|are|be|should|shud|must|a|an|the|ki|ka|ke|ho|only|just|sirf|range|between|beech|wal[aei]))*\\s*[:=-]?\\s*";
const units: [name: 'band' | 'spice' | 'stars' | 'hours' | 'minutes' | 'km' | 'price', front: string | null, rest: string][] = [
  ['band', 'price bands?', 'price band'],
  ['spice', '(?:spice|spicy|spiciness|mirch|teekhapan)(?: (?:level|lvl))?', '(?:(?:spice|mirch|spicy|teekh\\w*)(?: (?:level|lvl))?|(?:level|lvl)(?: (?:ki|ka|ke|of|wal[aei]))* (?:spice|mirch|spicy|teekh\\w*))'],
  ['stars', '(?:rated|ratings?|stars?)', '(?:rated|ratings?|stars?|out of 5)'],
  ['hours', null, '(?:hours?|hrs?|ghant\\w*)'], ['minutes', null, 'min(?:ute)?s?'], ['km', null, '(?:kms?|kilomet\\w+)'],
  ['price', "(?:₹|rs\\.?|inr|price[ds]?|cost(?:s|ing)?|budget|cap|ceiling|pay|spend(?:ing)?|daam|keemat|paise)", '(?:₹|/-|rs\\.?|inr|rupees?|rupaye|rupay|bucks)'],
];
const nextTo = units.map(([name, front, rest]) => ({ name, before: front ? new RegExp(`(?:^|[^\\p{L}])${front}(?![\\p{L}])${link}$`, 'u') : null, after: new RegExp(`^${link}${rest}(?![\\p{L}])`, 'u') }));
/** Stars, spice and price bands end at five. */
const upTo5 = ['stars', 'spice', 'band'];
/** "Under 500 calories" is a number of something that no menu here knows. */
const unknown = /^\s*-?\s*(?:%|percent|hundred|thousand|sau\b|hazaa?r|lakhs?|m\b|met(?:er|re)s?|ratings?|reviews?|votes?|g\b|gms?\b|grams?|kg|ml|k?cal\b|calories|protein|people|persons?|friends|log\b|plates?|portions?|servings?|dishes|items?|baje|bje|am\b|pm\b|o'?clock|:)/;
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
    const unit = unknown.test(rest) || /^k\b/.test(rest) ? undefined : (fit.find(({ after }) => after.test(rest)) ?? fit.find(({ before }) => before?.test(front)))?.name;
    return { n, at: match.index, end: match.index + match[0].length, front, rest, unit };
  });
  const spans = found.flatMap((low, i) => {
    const high = found[i + 1];
    if (!high || low.n >= high.n) return [];
    const middle = text.slice(low.end, high.at);
    const plain = /^\s*(?:₹|\/-|rs\.?|inr|rupees?|rupaye|min(?:ute)?s?|km)?\s*(to|se|-|–|and|aur|&)\s*(?:₹|rs\.?|inr)?\s*$/.exec(middle)?.[1];
    return plain && (/\bbetween\b[^\d]*$/.test(low.front) || /^[^\d]*\bbeech\b/.test(high.rest) || ['to', 'se', '-', '–'].includes(plain)) ? [[low, high] as const] : [];
  });
  const kitchens = named.length > 0 || new RegExp(`\\b${premises}\\b`).test(text);
  const [cooked, delivered] = [cooks.test(text), arrives.test(text)];
  const fieldOf = (unit: (typeof units)[number][0] | undefined, n: number, rest: string, sided: boolean): Field | null => {
    switch (unit) {
      case 'band': return 'price_band';
      case 'spice': return 'spice_level';
      case 'stars': return ofKitchen.test(text) && !ofDish.test(text) ? 'rating' : kitchens ? null : 'dish_rating';
      // "Cooked in 15 minutes, and here in 30" has both.
      case 'hours': case 'minutes': return cooked ? delivered ? null : 'prep_minutes' : made.test(text) ? null : 'eta_minutes';
      case 'km': return 'distance_km';
      case 'price': return 'total_inr';
      // Nobody waits 200 minutes or eats 200 portions, and nobody pays ₹5.
      default: return sided && n >= 50 && !unknown.test(rest) && !/^\s*k\b/.test(rest) ? 'total_inr' : null;
    }
  };
  return found.flatMap((one): Amount[] => {
    const span = spans.find(pair => pair.includes(one));
    const unit = one.unit ?? span?.find(other => other.unit)?.unit;
    const side = span ? null : sideOf(text, one.n);
    const field = fieldOf(unit, one.n, span ? span[1].rest : one.rest, !!side || !!span);
    if (!field) return [];
    const n = unit === 'hours' ? one.n * 60 : one.n;
    // "Price band 1" is that one, and "4 stars" are four at least.
    const range: Range | null = span ? (one === span[0] ? { at_least: n } : { at_most: n }) : side ? { [side.least ? side.strict ? 'over' : 'at_least' : side.strict ? 'under' : 'at_most']: n }
      : field === 'price_band' || field === 'spice_level' ? { at_least: n, at_most: n } : unit === 'stars' ? { at_least: n } : null;
    return range ? [{ n, field, range }] : [];
  });
}
