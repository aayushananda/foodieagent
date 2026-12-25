import type { Field } from '../wants.ts';

// Two things about a number that a model gets wrong and the words tell plainly: what it is a number of, and on which side of it
// somebody wants to stay.

const premises = '(?:kitchens?|restaurants?|places?|outlets?)';
const rated = '(?:rated|ratings?|stars?|reviews?)';
const good = '(?:best|top|better|finest|highest|high|higher|well|good|great|nice|decent|worst|lowest|achh?[aei]|achh?i|badhiya|behtar\\w*)';
/** "The best kitchen", "kitchens rated over 4.5", "4.5 rating wale kitchen", "which kitchen is better?" */
const ofKitchen = new RegExp(`\\b(?:${good}|${rated})(?:[ -](?:${rated}|\\+|\\d(?:\\.\\d)?|wal[aei]|and up|or (?:more|higher|above)))* ${premises}\\b|\\b${premises} (?:(?:that|which|with|having|jo|jis\\w*|jin\\w*|ki|ka|ke|is|are|has|have|a|an|the|its|only|more|less|than|over|above|under|below|at|least|atleast|minimum|or|higher|se|zyada|upar|kam|\\d(?:\\.\\d)?\\+?) )*(?:${good} )?${rated}\\b|` +
  `\\b${premises}(?: (?:is|are|was|sabse|zyada|kaun ?s[aei]|one is|ones are))* ${good}(?=\\s*(?:$|[?.!,]|hai\\b|hain\\b|or\\b|ya\\b))`);
const ofDish = new RegExp(`\\b(?:dish(?:es)?|food|meals?|items?|khana)(?: (?:that|which|is|are|with|a|the|jo|jiski|ki|ka))* (?:${good} )?(?:${good}|${rated})\\b|\\b(?:${good}|${rated})(?: (?:${rated}|wal[aei]))* (?:dish(?:es)?|food|meals?|items?|khana)\\b`);
const cooks = /\b(?:cook(?:s|ed|ing)?|prep(?:s|ped|are[sd]?|aring|aration)?|made (?:in|within|under)|(?:quick|fast|easy|long|time|minutes?) to make|ban(?:t[aeiy]|n[aei]|aa?n[aei]|kar|k[ae]|e|eg[aei]| ?ja\w*)|pak(?:t[aei]|n[aei]|a?kar|e|eg[aei]| ?ja\w*)|tai?yy?a+r)\b/;
/** "Freshly cooked, within 30 minutes" speaks of the food, and then of the way to the door. */
const asFood = /\b(?:fresh(?:ly)?|well|slow|home|half|just|nicely|properly|perfectly)[ -](?:cooked|prepared|made)\b|\bhome cooking\b/g;
const arrives = /\b(?:arriv\w*|deliver\w*|reach\w*|(?:get|be|come)s? (?:to me|here)|here in|pahunch\w*|aa(?:ye|yeg[aei]|t[aei]|n[aei]|ja\w*)|mil(?:e|eg[aei]|t[aei]|ja\w*))\b/;

/** What a word such as "best" or "quickest" measures in this message, where it isn't what it mostly is: the dish itself, and the time until it's here. */
export function measures(raw: string): Partial<Record<Field, Field>> {
  const text = raw.toLowerCase().replace(/[’‘`´]/g, "'").replace(/\s+/g, ' ').replace(asFood, ' ');
  return { ...(ofKitchen.test(text) && !ofDish.test(text) && { dish_rating: 'rating' as const }), ...(cooks.test(text) && !arrives.test(text) && { eta_minutes: 'prep_minutes' as const }) };
}

export type Side = {
  /** They want this number or more, and not this number or less. */
  least: boolean;
  /** The number itself is out: "under 300", "more than 4". */
  strict: boolean;
};
/** A no, and the words that may stand between it and "under". "Not spicy, and under 200" says no to the spice only. */
const none = "\\b(?:no|not|nothing|none|never|cannot|(?:do|does|did|is|are|should|would|could|ca|wo|must|need)n'?t)\\b(?: (?:show|give|get|want|need|me|us|any|anything|thing|things|dish|dishes|food|meals?|ones?|it|that|which|is|are|be|to|cost\\w*|tak\\w*|com\\w*|arriv\\w*|deliver\\w*|priced|rated|of|a|the|much|go|goes))*";
const what = "(?:\\s*(?:₹|rs\\.?|inr|price|spice(?: level)?|level|rating|rated|stars?|about|around|exactly|a|the|of|is))*\\s*$";
const unit = '\\s*(?:(?:₹|/-|rs\\.?|inr|rupees?|rupaye|rupay|bucks|min(?:ute)?s?|km|kms|kilomet\\w+|stars?|level|out of 5|rating|ki|ka|ke|wal[aei])\\s*)*';
const nahi = '(?:[^,.;!?]{0,12})\\b(?:nahi|nahin|nai|na|mat)\\b';
/** "Over 100 and up to 200" says something about the next number, and "100 and up" about this one. */
const alone = '(?!\\s*(?:to|than)?\\s*(?:₹|rs\\.?|inr)?\\s*\\d)';
/** The words before a number, or after it, and what they say. The first that fits counts. */
const before: [RegExp, Side][] = [
  [new RegExp(`${none} (?:under|below|less than|fewer than|lower than|cheaper than|before|within|in|earlier than|sooner than|quicker than|faster than|nearer than|closer than)${what}`), { least: true, strict: false }],
  [new RegExp(`${none} (?:over|above|more than|greater than|higher than|later than|longer than|after|beyond|further than|farther than|costlier than)${what}`), { least: false, strict: false }],
  [new RegExp(`(?:\\b(?:over|above|more than|greater than|higher than|bigger than|longer than|later than|after|beyond|further than|farther than|exceeding)|>)${what}`), { least: true, strict: true }],
  [new RegExp(`(?:\\b(?:at ?least|atleast|min(?:imum)?(?: of)?|kam se kam|starting(?: at| from)?|from)|>=)${what}`), { least: true, strict: false }],
  [new RegExp(`(?:\\b(?:under|below|less than|fewer than|lower than|cheaper than|before|quicker than|faster than|nearer than|closer than)|<)${what}`), { least: false, strict: true }],
  [new RegExp(`(?:\\b(?:within|in|inside|up ?to|at ?(?:the )?most|max(?:imum)?(?: of)?|by|till|until|budget(?: of| is)?|limit(?: of| is)?|cap(?: of| is)?)|<=)${what}`), { least: false, strict: false }],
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
