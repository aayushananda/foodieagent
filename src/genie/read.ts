import { allergen } from '../catalog.ts';
import { inName, isFood } from '../close.ts';
import { kindOf, plainWords } from '../names.ts';

// What someone means, as far as that is certain from the words alone. Both modes of Genie ask this first, so that a question
// about a label is never left to a model. It reads English and Hinglish, and it knows nothing about the catalogue.

export type Topic = 'label' | 'diet' | 'spice' | 'price' | 'time' | 'rating' | 'kitchen' | 'all';
/** A question about dishes that their labels answer. It never changes a limit or the basket. */
export type Question = {
  topic: Topic;
  /** The allergens they name. */
  labels: string[];
  /** Whether a dish is safe for them. Nobody can promise that, but the label can say no. */
  safe?: boolean;
  diet?: 'veg' | 'jain' | 'vegan' | 'egg' | 'meat';
  quantity?: number;
  /** "If I doubled it, how much?" The order stays as it is. */
  whatIf?: { quantity?: number; times?: number };
  /** "Without dairy": they hope that the answer is no. */
  without?: boolean;
  /** They want to have it as well: "add the first, but what's in it?" */
  adding?: boolean;
};

export const tidy = (raw: string) => raw.toLowerCase().normalize('NFKC').replace(/[’‘`´]/g, "'").replace(/[“”"]/g, '').replace(/\s+/g, ' ').trim();

/** Words for allergens on a label, and for food that always counts as one of them. */
const allergens: [RegExp, string[]][] = [
  [/\b(?:pea ?nuts?|ground ?nuts?|mo?o?ng ?(?:ph|f)ali|sing ?dana)\b/g, ['peanut']],
  [/\b(?:tree[ _-]?nuts?|almonds?|cashews?|cashew ?nuts?|walnuts?|pistachios?|hazelnuts?|badam|kaju|akhrot|pista)\b/g, ['tree_nut']],
  [/\bnuts?\b/g, ['peanut', 'tree_nut']],
  [/\b(?:dairy|milk|lactose|doo?dh|dudh|cheese|cream|ghee|curd|yogh?urt|dahi|malai)\b/g, ['dairy']],
  [/\b(?:gluten|wheat|maida|atta|gehu[n]?)\b/g, ['gluten']],
  [/\b(?:soy|soya|soy ?beans?|soya ?beans?)\b/g, ['soy']],
  [/\b(?:eggs?|and[ae]|ande?y)\b/g, ['egg']],
  [/\b(?:shell ?fish|prawns?|shrimps?|crabs?|jhing[ae])\b/g, ['shellfish']],
];
const dishLike = /\b(?:peanut chikki|ice ?creams?|egg (?:biryani|fried rice|curry|roll)|chicken|prawn curry|crab masala|butter chicken|paneer)\b/g;
/** The allergens in these words. A dish such as "peanut chikki" isn't one. */
export function labelsIn(text: string) {
  let rest = text.replace(dishLike, ' ');
  const found = new Set<string>();
  for (const [word, labels] of allergens) {
    rest = rest.replace(word, () => { for (const label of labels) found.add(label); return ' '; });
  }
  return allergen.options.filter(label => found.has(label)) as string[];
}

const places: RegExp[] = [
  /\b(?:top(?= (?:one|item|dish|option|choice)\b)|first(?! (?:of all|tell|show|check|let|things?|time|order|kitchen|restaurant))|1st|pehl[ai]|pahl[ai]|p[ea]hle(?= (?:wal[aei]|dish|option|number|mein|me|main|ka|ke|ki|ko)\b))\b/,
  /\b(?:second(?! (?:order|kitchen|restaurant))|2nd|(?<!koi )(?:doosr[aei]|dusr[aei])(?! kitchens?))\b/, /\b(?:third(?! (?:order|kitchen|restaurant))|3rd|teesr[aei]|tisr[aei])\b/,
  /\b(?:fourth|forth|4th|chauth[aei])\b/, /\b(?:fifth|5th|paa?nchv[aei]n?|paa?nchw[aei]n?)\b/, /\b(?:sixth|6th|chh?at?h[aei]|chh?atv[aei]n?)\b/,
];
/** The places on the table that they name, such as "the second one". */
export function placesIn(text: string, count: number) {
  const found = new Set<number>();
  places.forEach((place, i) => { if (place.test(text)) found.add(i + 1); });
  for (const match of text.matchAll(/(?:\b(?:option|choice|number|no\.?|item|dish)\s*#?\s*|#)([1-9]\d?)\b(?!\s*(?:min|rupees|rs))/g)) found.add(Number(match[1]));
  if (/\b(?:last|aa?khri|aakhiri)(?: (?:one|dish|option|wal[aei]))?\b/.test(text) && !/\b(?:last|aa?khri) (?:order|time|night|week|kitchen)\b/.test(text)) found.add(count);
  return [...found].sort((a, b) => a - b);
}
const it = /\b(?:it|its|it's|this|that|this one|that one|yeh?|is(?:me|mein|ka|ki|ke|ko)|ise|issi|woh?|us(?:me|mein|ka|ki|ke|ko)|use(?= )|iss?e)\b/;
const those = /\b(?:these|those|any of|either|all of|each|which one|which ones|which of|which dish|which dishes|the (?:dishes|options)|in(?:me|mein|mein se|ka|ke|ki)|kaun ?s[aei]|sab (?:mein|me)|here|on the table)\b/;

const orders = /\b(?:my|the|our|mera|mere|last|latest) (?:orders?|deliver(?:y|ies)|food|khana)\b|\btrack\b/;
const basket = /\b(?:my|the|whole) (?:basket|cart|bill|total)\b|\b(?:in all|altogether|total)\b/;
const labelWords = /\b(?:labels?|labell?ed|ingredients?|allergens?|allergy (?:info\w*|label|advice)|samagri|contents?)\b/;
const made = /\bwhat(?:'s| is| are|s| all)?(?: all| exactly| else| actually)?(?: is| are)?(?: there)? (?:in(?!(?: my| the)? (?:basket|cart|bill|order|total|hyderabad|mumbai|delhi|pune|chennai|bengaluru))|inside)\b|\bwhat (?:goes|went|do they put|do you put)(?: in| into)\b|\bmade (?:of|from|with|out of)\b|\bwhat does (?:it|this|that|the .+) (?:contain|have|include)\b/;
const kyaHai = /\b(?:is|us|in|wal[ae]|dish) ?(?:me|mein|main) (?:kya|kya kya|kaunsa|kaun kaun s[ae]) (?:kya )?(?:hai|hain|hota|hoti|daal[aeit]\w*|dal[aeit]\w*|mila\w*|pada|padta)\b|\b(?:me|mein|main) kya kya (?:hai|hain|daala|dala|hota)\b|\bkis (?:cheez|chiz) (?:se|ka|ki)\b|\bkya kya (?:hai|hain|daala|dala|hota)\b/;
const contains = /\b(?:contain(?:s|ing)?|includes?|have|has|got|free|without|bina|mein|me|main|in)\b/;
const safe = /\b(?:safe|suitable|(?:can|could|should|may) (?:i|we|he|she|they|my \w+) (?:eat|have|take|order)|kha sakt[aeiy]\w*|(?:theek|thik|sahi) (?:hai|rahega|rahegi)|(?:ok|okay|fine|all right|alright) (?:for|to eat|with my))\b/;
const allergic = /\b(?:allergic|allerg(?:y|ies)|intoleran\w+)\b/;
const asks = /[?？]|^(?:is|are|does|do|did|has|have|can|could|would|should|will|what|whats|what's|which|how|who|tell|describe|explain|read|check|any|kya|kaun\w*|kitn\w+)\b|\b(?:kya|kaun ?s[aei]|kitn[aei]|bata(?:o|iye|do| do| dijiye)?|batana|tell me|let me know|does (?:it|this|that|the)|is (?:it|this|that|the)|has (?:it|the)|do (?:they|these|any)|whether|i wonder|hai na|(?:hai|hain) kya)\b/;
const nahiToh = /\b(?:toh?|to) (?:nahi|nahin|nai)\b/;
/** They want to see dishes. "Something without dairy" is no question about a dish. */
const seeking = /\b(?:something|anything|some|kuch|koi|dishes|options|food|meals?|sweets?|desserts?|khana|do you (?:have|sell)|have you got|show me (?:a|an|all|some|more|only)|find|search|suggest|recommend|looking for|craving|i (?:want|need)|dhoondo|dikhao)\b/;

const units = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const ginti = ['', 'ek', 'do', 'teen', 'chaar', 'paanch', 'chhe', 'saat', 'aath', 'nau', 'das'];
export const numberIn = (word: string) => (/^\d+$/.test(word) ? Number(word) : Math.max(units.indexOf(word), ginti.indexOf(word.replace('char', 'chaar'))));
const count = `(\\d{1,3}|${[...units, ...ginti].filter(Boolean).join('|')})`;
/** "Three portions", "2 plate", "for two of them". */
export function portionsIn(text: string) {
  const found = text.match(new RegExp(`\\b${count} (?:portions?|plates?|servings?|pieces?|of (?:it|them|those|these|that|the))\\b`)) ??
    text.match(new RegExp(`\\b(?:price|cost|total|daam|much|would|will|do|does) (?:for |of |is |are |would )?${count}\\b(?! (?:min|rupees|dish|option|one))`));
  const n = found && numberIn(found[1]!);
  return n && n > 0 ? n : undefined;
}

/** The question in these words, or null when they aren't a question that a label answers. */
export function questionIn(raw: string): Question | null {
  const text = tidy(raw);
  const labels = labelsIn(text);
  const pointsAt = placesIn(text, 6).length > 0 || it.test(text) || those.test(text);
  if (orders.test(text) || (basket.test(text) && !labelWords.test(text) && !made.test(text))) return null;
  const adding = /^(?:please |ok(?:ay)? |yes |haan )?(?:add|put|take|give me|i(?:'ll| will) (?:have|take))\b/.test(text);
  const asking = asks.test(text) || nahiToh.test(text);
  const quantity = portionsIn(text);
  const money = /\b(?:price|prices|costs?|rate|daam|total|pay|kitne (?:ka|ki|ke|mein|me|rupaye|paise)|kitn[ae] (?:hai|hoga|hoge|lagega|ka|paisa)|how much)\b/.test(text);
  if ((money && /\b(?:if|agar|suppose|would)\b/.test(text)) || /\bwhat if (?:i|we)\b|^agar\b.*\b(?:dun|doon|karun|loon|lun)\b/.test(text)) {
    const times = /\b(?:doubl\w*|twice)\b/.test(text) ? 2 : /\btripl\w*\b/.test(text) ? 3 : undefined;
    const many = quantity ?? numberIn(text.match(new RegExp(`\\b(?:make|made|had|have|order(?:ed)?|take|took|get|got|add(?:ed)?|kar\\w*|lun|loon|le\\w*) (?:it |that |them |this )?${count}\\b`))?.[1] ?? text.match(new RegExp(`\\b${count} (?:kar\\w*|lun|loon|le\\w*|hote|hoti)\\b`))?.[1] ?? '-');
    if (times || many > 0) return { topic: 'price', labels: [], whatIf: times ? { times } : { quantity: many } };
  }
  const about = (topic: Topic, more: Partial<Question> = {}): Question => ({ topic, labels, ...more, ...(adding && { adding }) });

  if (labelWords.test(text) && !/\b(?:dishes|options|something|anything|food|meals?) (?:with|without) (?:no )?(?:labels?|allergens?)\b/.test(text)) return about('label', { safe: safe.test(text) && /\bsafe\b/.test(text) });
  if (made.test(text) || kyaHai.test(text)) return about('label');
  if (seeking.test(text) && !pointsAt) return null;
  if (labels.length && (nahiToh.test(text) || (asking && (contains.test(text) || safe.test(text) || allergic.test(text) || pointsAt)))) {
    // A new allergy without a dish is something to remember, and no question.
    if (!pointsAt && !asks.test(text)) return null;
    return about('label', { safe: safe.test(text), without: /\b(?:free|without|bina)\b/.test(text) });
  }
  if (asking && /\b(?:safe|suitable)\b/.test(text)) return about('label', { safe: true });
  if (asking && /\b(?:can|could|should) (?:i|we) (?:eat|have) (?:it|this|that|the)\b|\bkya (?:main|mai|hum) .*kha sakt/.test(text)) return about('label', { safe: true });
  // "Cost of a palak bowl", "biryani ka daam".
  const priced = /\b(?:price|cost|rate|daam) (?:of|for)\b|\b(?:ka|ki|ke) (?:price|cost|rate|daam)\b/.test(text) && !!dishWords(text);
  if (!pointsAt && !asking && !priced) return null;
  if (asking && /\b(?:non[ -]?veg\w*|meat|chicken|mutton|fish|maa?ns|maas)\b/.test(text) && /\b(?:is|does|has|have|contain\w*|hai|any|which|kaun\w*|mein|me)\b/.test(text) && pointsAt) return about('diet', { diet: 'meat' });
  const diet = /\bjain\b/.test(text) ? 'jain' as const : /\bvegan\b/.test(text) ? 'vegan' as const : /\b(?:veg|vegetarian|veggie|shakahari)\b/.test(text) ? 'veg' as const : undefined;
  if (asking && diet && pointsAt) return about('diet', { diet });
  if (asking && /\b(?:spic(?:y|e|iness|ier|iest)|hot|mild|teekh[aei]|tikh[aei]|mirch\w*)\b/.test(text) && (pointsAt || /\bhow (?:spicy|hot)\b|\bkitn[ai] (?:teekh|tikh|spicy)/.test(text))) return about('spice');
  if (/\b(?:how long|how many minutes|how soon|how fast|how quickly|delivery time|kitni der|kitna (?:time|samay|waqt)|kitne (?:minute|min))\b/.test(text) && (pointsAt || !/\b(?:order|food|delivery)\b/.test(text))) return about('time');
  if (money && !/\b(?:under|below|within|up to|less than|cheaper|any price|change)\b/.test(text)) return about('price', { quantity });
  if (asking && /\b(?:rating|rated|stars?|popular|any good|good|tasty|best)\b/.test(text) && pointsAt) return about('rating');
  if (asking && /\b(?:which (?:kitchen|restaurant)|who (?:makes|cooks|sells)|where (?:is|does) (?:it|this|that|the .+) (?:from|come)|kahan se|kis (?:kitchen|restaurant))\b/.test(text)) return about('kitchen');
  if (/\b(?:tell me (?:more |something )?about|describe|(?:know |hear |say )?more about|details? (?:of|for|about|on)|info\w* (?:of|for|about|on)|explain|ke ba?are (?:me|mein|main)|what (?:kind|sort|type) of)\b/.test(text)) return about('all');
  if (/^(?:what is|what's|whats) (?:the )?(?:first|second|third|fourth|fifth|sixth|last|it|this|that)\b/.test(text) || (pointsAt && /\b(?:wal[aei]|yeh?|woh?) kya (?:hai|hota)\b/.test(text))) return about('all');
  return null;
}

/** Words that say nothing about which dish someone means. */
const fillers = new Set((`a an the and or of for to in on at from with without by is are am be was do does did has have had can could would should will shall may might must
  i me my mine we us our you your he she they them it its this that these those one ones there here what whats which who how when where why if whether so just only also too
  please pls kindly ok okay yes no not any some all each every more other another else about tell show find get give read check see look search suggest recommend describe explain know want need like
  order add take put have eat food dish dishes meal meals item items option options choice plate plates portion portions serving servings label labels labelled labeled ingredient ingredients allergen allergens
  allergy allergic allergies contain contains containing include includes free safe suitable price prices cost costs much many rate long minutes minute min time soon fast quickly delivery
  spicy spice spiciness hot mild veg vegetarian vegan jain nonveg non meat rating rated stars star good popular tasty best made makes make inside goes into put actually exactly really still now today tonight
  first second third fourth fifth sixth last 1st 2nd 3rd 4th 5th 6th number no kitchen restaurant details detail info information
  kya hai hain ho hota hoti hote hun hoon tha thi mein me main ka ke ki ko se par pe aur ya toh to nahi nahin nai na bhi hi wala wale wali yeh ye woh wo is us isme ismein iska iske iski isko ise usme usmein uska uske uski
  inme inmein kaun kaunsa kaunsi kaunse sa si se kitna kitne kitni batao bata bataiye batana dijiye do de dena dikhao dikha mujhe mere mera meri hum humko chahiye khana khane kha sakta sakte sakti baare bare koi kuch
  pehla pehli pehle pahla pahli pahle doosra doosri doosre dusra dusri dusre teesra teesri teesre chautha chauthi chauthe paanchva paanchvi chhatha chhathi aakhri akhri
  under below within less than up most max maximum budget limit cap strictly around ll re ve wait top off out back again same
  two three four five six seven eight nine ten ek do teen char chaar paanch chhe saat aath nau das dono both
  teekha teekhi teekhe tikha tikhi mirch mirchi daam rupaye rupees paisa paise lagega lagta der samay theek accha acha bhai yaar bhaiya ji abhi aaj there's what's it's`).split(/\s+/));
/** What is left when everything else is taken away. With luck, that is the name of a dish. */
export function dishWords(raw: string) {
  let text = tidy(raw).replace(/₹\s*[\d,.]+/g, ' ');
  // The names of allergens go, except as part of a dish: "egg biryani", "peanut chikki".
  const kept: string[] = [];
  text = text.replace(dishLike, name => { kept.push(name); return ` §${kept.length - 1} `; });
  for (const [word] of allergens) text = text.replace(word, ' ');
  text = text.replace(/§(\d+)/g, (_, i) => kept[Number(i)]!);
  return plainWords(text).split(' ').filter(word => word.length > 1 && !fillers.has(word) && !/^\d+$/.test(word)).join(' ');
}

type Named = { dish_name: string; dish_id: string };
export type Seen<T extends Named> = {
  /** On the table, in screen order. */
  choices: T[];
  /** On the bill. */
  lines: T[];
  /** The dish whose page is open, and the one that was talked about last. */
  open?: string; focus?: string;
};
export type Pointed<T> = { dishes: T[]; by: 'place' | 'name' | 'it' | 'all' | 'only' } | { dishes: []; by: 'nowhere' | 'unknown' };
/** The dishes on the table or on the bill that someone means. */
export function pointedAt<T extends Named>(raw: string, { choices, lines, open, focus }: Seen<T>): Pointed<T> {
  const text = tidy(raw);
  const spots = placesIn(text, choices.length);
  if (spots.length) {
    const dishes = spots.flatMap(spot => choices[spot - 1] ?? []);
    return dishes.length === spots.length ? { dishes, by: 'place' } : { dishes: [], by: 'nowhere' };
  }
  const visible = [...new Map([...choices, ...lines].map(dish => [dish.dish_id, dish])).values()];
  const phrase = ' ' + plainWords(text) + ' ';
  const whole = visible.filter(dish => phrase.includes(' ' + plainWords(kindOf(dish.dish_name)) + ' '));
  if (whole.length) {
    // "Rasmalai (Large)" is one of two on the table. A longer name can end in a shorter one, so the longest counts.
    const longest = Math.max(...whole.map(dish => kindOf(dish.dish_name).length));
    const kind = whole.filter(dish => kindOf(dish.dish_name).length === longest || !whole.some(other => other !== dish && plainWords(kindOf(other.dish_name)).includes(plainWords(kindOf(dish.dish_name))) && kindOf(other.dish_name).length > kindOf(dish.dish_name).length));
    const sized = kind.filter(dish => { const size = /\(([^)]+)\)\s*$/.exec(dish.dish_name)?.[1]?.toLowerCase(); return size && phrase.includes(' ' + size + ' '); });
    return { dishes: sized.length ? sized : kind, by: 'name' };
  }
  const words = dishWords(text).split(' ').filter(word => word.length > 2 && (inName(word) || visible.some(dish => plainWords(dish.dish_name).split(' ').includes(word))));
  const partly = visible.filter(dish => { const name = plainWords(dish.dish_name).split(' '); return words.length && words.every(word => name.includes(word)); });
  if (partly.length) return { dishes: partly, by: 'name' };
  if (words.length) return { dishes: [], by: 'unknown' };
  if (those.test(text) && choices.length) return { dishes: choices, by: 'all' };
  const near = [open, focus].flatMap(id => visible.find(dish => dish.dish_id === id) ?? [])[0];
  if (near) return { dishes: [near], by: 'it' };
  if (choices.length === 1) return { dishes: choices, by: 'only' };
  if (!choices.length && lines.length === 1) return { dishes: lines, by: 'only' };
  return { dishes: [], by: 'unknown' };
}

/** What someone wants to change, when the words leave no doubt. */
export type Sure =
  /** Yes to what Genie has just offered. Never to an order. */
  | { does: 'agree' }
  | { does: 'refuse' }
  /** "Any price is fine", "no hurry". */
  | { does: 'widen'; price: boolean; minutes: boolean }
  | { does: 'anywhere' }
  /** "Eggs are fine", or only eggs and no meat. */
  | { does: 'eggs'; only: boolean }
  /** They can have it after all. */
  | { does: 'allow'; labels: string[] }
  /** They like a dish, and haven't asked for it yet. */
  | { does: 'like' }
  /** "The second one", "add it". */
  | { does: 'choose'; quantity?: number };

const willing = /^(?:(?:yes|yeah|yep|yup|ya|ok(?:ay)?|sure|fine|please|haan?|ji|ji haan|haan ji|theek hai|thik hai|chalega|chalegi|done|great|perfect|sounds good|go ahead|why not|bilkul|dikhao|dikha do|show me|do it|do that|kar do|badha do|raise it|raise|increase it|allow it|add it|add that|daal do|yes please|show it|show that)[\s,.!]*)+$/;
const unwilling = /^(?:(?:no|nope|nah|nahi|nahin|no thanks?|no thank you|nahi chahiye|rehne do|leave it|never ?mind|dismiss|stop|mat karo)[\s,.!]*)+$/;
const anyPrice = /\b(?:any price|(?:price|money|cost|budget) (?:doesn'?t|does not|isn'?t|is not|is no) (?:matter|a problem|an issue|important|bar|problem|issue|object)|(?:forget|ignore|remove|drop|lift|skip|clear|no more|without a|without any) (?:the |my |about |about the |about my |any )*(?:budget|price|cap|price limit|price cap|spending limit)|no (?:budget|price limit|price cap|limit on (?:the )?price)|(?:budget|paise|paiso|price|daam) (?:ki|ka) (?:koi )?(?:chinta|baat|tension|fikar|problem|limit|fark) (?:nahi|nahin|mat)|kitne (?:ka|ke|ki)? ?bhi (?:ho|chalega|chalegi)|koi bhi (?:price|daam|budget)|budget (?:hata|hatao|hata do|bhool jao))\b/;
const anyTime = /\b(?:no (?:hurry|rush)|not in (?:a |any )?(?:hurry|rush)|any ?time (?:is |will be )?(?:fine|ok|okay|works)|(?:time|delivery time) (?:doesn'?t|does not|isn'?t|is not|is no) (?:matter|a problem|an issue|important|problem|issue)|take your time|(?:forget|ignore|remove|drop|lift|skip|clear|no) (?:the |my |about |about the |any )*(?:time limit|delivery time|minutes limit|time)|i can wait|(?:koi )?jaldi nahi(?:n)?|aaram se|kitn[ai] bhi (?:der|time)|time ki koi (?:chinta|baat|limit) nahi)\b/;
const anyKitchen = /\b(?:any|all|other|every|another|different|kisi bhi|kisi aur|sabhi|saare|sab|doosre|dusre|koi bhi)\s+(?:kitchens?|restaurants?|places?|outlets?)\b|\banywhere\b|\bkahin se bhi\b/;
const okay = '(?:(?:is|are|r|would be|should be|bhi|also|too) )*(?:ok|okay|fine|allowed|alright|all right|good|no problem|not a problem|chalega|chalegi|chalta hai|chalte hain|theek hai|thik hai|kha (?:leta|leti|sakta|sakti)|khata|khati)';
const eggWords = "(?:eggs?|and[ae])";
const eggsFine = new RegExp(`\\b${eggWords} ${okay}\\b|\\bi (?:do |can |also )*(?:eat|have) eggs?\\b|\\b(?:allow|include) eggs?\\b|\\beggetarian\\b|\\bwith eggs? (?:is|are) (?:ok|okay|fine)\\b`);
const eggsOnly = /\beggetarian\b|\b(?:no|not|but no|without|nahi) (?:meat|chicken|non ?-?veg)\b|\b(?:veg|vegetarian)\w* (?:and|plus|with|aur|\+) (?:eggs?|and[ae])\b/;
const negative = /\b(?:no|not|never|don'?t|doesn'?t|isn'?t|aren'?t|can'?t|cannot|won'?t|nahi|nahin|mat|na|without|except|but not|avoid)\b/;
/** Words that are only there to be polite, or to point. */
const around = "(?:(?:please|pls|ok(?:ay)?|yes|haan|i(?:'ll| will| would| want to|'d like to)?|let'?s|can you|could you|mujhe|mere liye|bas|just|now|abhi) )*";
const place = '(?:first|second|third|fourth|forth|fifth|sixth|last|1st|2nd|3rd|4th|5th|6th|pehl[aei]|pahl[aei]|doosr[aei]|dusr[aei]|teesr[aei]|tisr[aei]|chauth[aei]|paa?nch[vw][aei]n?|chh?at?h[aei]|aa?khri|(?:option|number|no\\.?|dish|item) ?#?[1-6]|#[1-6])';
const one = '(?: (?:one|dish|option|item|wal[aei]))?';
const choosing = new RegExp(`^${around}(?:(?:add|take|have|order|get|choose|pick|select|go with|go for|want|give me|put|include|get me|i(?:'ll| will) (?:have|take)) )?(?:${count} (?:x |of |plates? of |portions? of |servings? of |plates? |portions? )?)?(?:the |that |this )?(?:${place}${one}|(?:it|this|that|this one|that one|yeh?|ise|isko|wo|woh|yeh? wal[aei]))(?: (?:in|please|pls|to (?:my |the )?(?:basket|cart|bill|order)|add|add kar do|daal do|daalo|de do|dedo|do|dena|lena|lelo|le lo|chahiye|jodo|jod do|kar do|mangao))*[.!]*$`);
const liking = /\b(?:i (?:really )?(?:like|love|prefer|fancy)|looks? (?:good|nice|great|tasty|yummy)|sounds? (?:good|nice|great|tasty|yummy)|(?:mujhe )?.*(?:pasand (?:hai|aaya|aayi)|(?:accha|acha|achha|acchi) (?:lag|hai)))\b/;

const small = new Set('fine okay works ok great cool budget price cap limit money matter hurry rush wait chinta tension fikar baat bar problem issue anytime chalega chalegi karo se try guys mate thanks thank'.split(' '));

/** What they want, if there's no doubt about it. Both modes of Genie act on it without a model. */
export function sureOf(raw: string, offered: boolean): Sure | null {
  const text = tidy(raw).replace(/[.!]+$/, '');
  const question = /[?？]/.test(text) || /^(?:is|are|does|do|did|can|could|would|will|what|which|how|if|kya|agar)\b/.test(text) || /\b(?:if|unless|agar|kya)\b/.test(text);
  if (offered && willing.test(text)) return { does: 'agree' };
  if (offered && unwilling.test(text)) return { does: 'refuse' };
  if (question) return null;
  const labels = labelsIn(text);
  // Whatever is left once these wishes are taken out. Anything that still says something is for others to read.
  const rest = dishWords(text.replace(anyPrice, ' ').replace(anyTime, ' ').replace(anyKitchen, ' ')).split(' ').filter(word => word && !small.has(word));
  const price = anyPrice.test(text);
  const minutes = anyTime.test(text);
  if (/\d/.test(text) && !choosing.test(text)) return null;
  if ((price || minutes) && !labels.length && !rest.length) return { does: 'widen', price, minutes };
  if (anyKitchen.test(text) && !labels.length && !rest.length) return { does: 'anywhere' };
  if (eggsFine.test(text) && !/\b(?:no|not|without|don'?t|nahi) (?:eat |have |any )*eggs?\b|\b(?:and[ae]|eggs?) (?:is |are )?(?:not|nahi)\b/.test(text)) return { does: 'eggs', only: eggsOnly.test(text) };
  if (labels.length && !negative.test(text) && !placesIn(text, 6).length && new RegExp(`\\b(?:allow|i can (?:now )?(?:eat|have)|not allergic|stop (?:excluding|avoiding|leaving out))\\b|\\b${okay}\\b|\\bhata (?:do|dijiye)\\b`).test(text)) return { does: 'allow', labels };
  if (choosing.test(text) && !negative.test(text)) {
    const n = text.match(new RegExp(`\\b${count} (?:x |of |plates? of |portions? of |servings? of |plates? |portions? )?(?:the |that |this )?(?:${place}|it|this|that)`));
    return { does: 'choose', ...(n && numberIn(n[1]!) > 0 && { quantity: numberIn(n[1]!) }) };
  }
  if (liking.test(text) && !negative.test(text) && (placesIn(text, 6).length || it.test(text))) return { does: 'like' };
  return null;
}

/** Only the name or the place of a dish, as an answer to "Which dish do you mean?". */
export const onlyPoints = (raw: string) => {
  const text = tidy(raw).replace(/[.!]+$/, '');
  return text.split(' ').length <= 6 && !/\b(?:add|order|show|find|remove|delete|cancel|make|set|search|under|within|yes|no|dikhao|hata\w*|checkout|review)\b|\d{2,}/.test(text) && (placesIn(text, 6).length > 0 || !!dishWords(text));
};

const cuisines: [RegExp, string][] = [[/\bsouth[ -]?indian\b/g, 'South Indian'], [/\bnorth[ -]?indian\b|\bpunjabi\b/g, 'North Indian'], [/\bstreet[ -]?food\b|(?<!\bsprouts? )\bchaats?\b(?! ?masala)/g, 'Street Food'],
  [/\b(?:indo[ -]?)?chinese\b/g, 'Chinese'], [/\bsea ?food\b/g, 'Seafood'], [/\bhealthy\b|\bhealthier\b/g, 'Healthy']];
/** The cuisine they name. "Biryani" is a dish, and "sweet" is a taste. */
export const cuisineIn = (raw: string) => cuisines.find(([word]) => tidy(raw).search(word) >= 0)?.[1];

const limitWords = [
  /\b(?:strictly |just |only )?(?:under|below|less than|cheaper than|at most|up ?to|within|max(?:imum)?|not more than|no more than|around|about|budget(?: of| is)?|for|in)\s*(?:₹|rs\.?|inr)?\s*\d[\d,.]*\s*-?\s*(?:min\w*|rupees?|rs\.?|inr|bucks?|k)?(?![\w])/g,
  /(?:₹|\brs\.?|\binr)\s*[\d,.]+(?:\s*\/-)?|[\d,.]+\s*(?:₹|rs\.?\b|inr\b|rupees?\b|rupaye\b|bucks?\b|\/-)/g,
  /\b\d+\s*(?:min\w*|hours?|hrs?)\b|\b(?:half an hour|an hour)\b/g, /\b\d[\d,.]*\s*(?:ke andar|se kam|tak|mein|me|wal[aei])\b/g,
  /\b(?:allergic to|allerg(?:y|ies) to|without|avoid(?:ing)?|exclud(?:e|ing)|free of|no|bina|minus|except)\s+(?:any |all )?(?:§?[a-z_-]+)(?:\s*(?:,|and|or|&|aur|ya)\s*(?:no )?(?=(?:pea|tree|nut|dairy|milk|gluten|wheat|soy|egg|shell|cheese))[a-z_ -]+?(?=\b))*/g,
  /\b[a-z_]+[ -]free\b|\b(?:mujhe )?[a-z]+ se allergy(?: hai)?\b|\b[a-z]+ (?:nahi|nahin) (?:chahiye|khat[aei]|kha sakt[aei]|khana)\b/g,
];
/** Words for a mood or a time of day. They say something about the person and nothing about the dish. */
const moods = new Set(`something anything nothing thing things stuff nice nicely lovely great awesome amazing delicious yummy light lighter heavy fresh filling hungry starving famished bhook bhookh lagi dinner lunch breakfast brunch supper snack bite tonight
  cheap cheaper cheapest affordable sasta saste sasti mehnga expensive quick quicker quickest fastest jaldi turant asap urgent best rated new different similar feel feeling feels craving cravings mood mann man kar raha rahi rahe
  people person friends family kids guests us everyone two three four five six seven eight nine ten ek teen char chaar paanch chhe saat aath nau das couple few lot lots bit little big small large regular special combo size extra full half
  hi hello hey namaste morning evening night afternoon thanks thank sir madam genie twiggy looking after around instead place placing ordering ordered eating food's veggie shakahari wise style type kind sort order's gonna wanna gimme lemme bro dude fine okay ok sab kuchh everything every whatever
  halka halki kam zyada bahut most least really very super so too much more nothing's maybe perhaps think thinking guess suppose hmm um uh oh well going get getting got sell sells selling sold serve serves serving available stock home hot cold warm
  masala checkout check preview review confirm dismiss cancel undo back track tracking orders basket cart bill total menu page next remove delete swap replace switch double triple change make set place kitchen's status update address city profile
  suggestion suggestions recommendation recommendations idea ideas pick picks selection variety range list menus choices results available nearby near local area
  yes yeah yep sure absolutely nope skip leave never reset filters filter clear everything's limits`.split(/\s+/));
/**
 * The dishes they name, in their own words. "Paneer or mushrooms" is one wish for either, and "a dosa and two idlis" is two
 * wishes. Food that nobody sells counts as well, so that the answer can say so. A guess is a word or two that could be a dish.
 */
export function dishesIn(raw: string): { dishes: { name: string; quantity: number }[]; either: boolean; guess?: string } {
  let text = tidy(raw).replace(notATaste, words => words.replace('sweet ', 'sweet_'));
  for (const words of limitWords) text = text.replace(words, ' ');
  for (const [word] of cuisines) text = text.replace(word, ' ');
  text = text.replace(/\b(?:sweets?|desserts?|deserts?|meeth[aei]|mith[aei]|mithai|spicier|masaledar|chatpat[aei]|sweet ?tooth)\b/g, ' ');
  // "Something sweet for the match" says enough already. An unknown word next to it is no dish.
  const enough = tasteIn(raw) !== null || cuisineIn(raw) !== undefined;
  const dishes = new Map<string, number>();
  let guess: string | undefined;
  const parts = text.split(/\s*(?:,|\+|&|\band\b|\bwith\b|\bor\b|\baur\b|\bya\b|\bplus\b)\s*/);
  for (const part of parts) {
    const words = dishWords(part).replaceAll('_', ' ').split(' ').filter(Boolean);
    const known = words.filter(isFood);
    const left = words.filter(word => !moods.has(word));
    // Known food says enough. An unknown word is food when they ask for it, or when they say nothing else.
    // They ask for it when it comes right after "show me" or right before "chahiye".
    const wanted = part.match(/\b(?:show|find|get|give|want|need|order|search(?: for)?|craving|looking for|have|sell|serve|try)\s+(?:me |us )?(?:some |a |an |the |any )?([a-z' -]+)$/)?.[1] ?? part.match(/^\s*(?:mujhe |hume |koi |kuch )?([a-z' -]+?) (?:chahiye|khana hai|khani hai|dikhao|dikha do|mangao|milega|milegi)\b/)?.[1] ?? '';
    const asked = !enough && left.length > 0 && left.every(word => plainWords(wanted).split(' ').includes(word));
    if (!known.length && !asked && !enough && left.length && raw.trim().split(/\s+/).length <= 3) guess = left.join(' ');
    const name = known.length ? words.filter(inName).join(' ') : left.length <= 3 && asked ? left.join(' ') : '';
    if (!name) continue;
    const before = part.match(new RegExp(`(?:^|\\s)${count}(?:\\s+(?:x|plates?|portions?|servings?|pieces?)(?: of)?)?\\s+(?!(?:min|rupees|rs)\\b)`));
    const quantity = before ? numberIn(before[1]!) : 1;
    dishes.set(name, (dishes.get(name) ?? 0) + (quantity > 0 ? quantity : 1));
  }
  return { dishes: [...dishes].map(([name, quantity]) => ({ name, quantity })), either: /\bor\b|\bya\b/.test(text), ...(guess && !dishes.size && { guess }) };
}

const notATaste = /\bsweet (?:corn|potato(?:es)?|lime|and sour|n sour|chilli|chili|chutney|lassi)\b/g;
/** Sweet, spicy or mild, when they ask for it. "Sweet corn soup" is a soup. */
const spicyWords = /\b(?:spicy|spicier|teekh[aei]|tikh[aei]|mirch(?:i)?(?: wal[aei])?|masaledar|chatpat[aei]|hot and spicy|fiery)\b/;
/** "Sweet and spicy" asks for both. */
export const alsoSpicy = (raw: string) => tasteIn(raw) === 'sweet' && spicyWords.test(tidy(raw).replace(notATaste, ' '));
export function tasteIn(raw: string): 'sweet' | 'spicy' | 'mild' | null {
  const text = tidy(raw).replace(notATaste, ' ');
  if (/\b(?:not (?:too |so |very )?(?:spicy|hot)|less spicy|mild|kam (?:teekha|tikha|mirch|spicy)|(?:zyada )?(?:teekha|tikha|spicy) (?:nahi|na ho|mat)|no spice|without (?:any )?spice|bina mirch\w*)\b/.test(text)) return 'mild';
  if (/\b(?:sweets?|sweet ?tooth|sweet dish(?:es)?|desserts?|deserts?|meeth[aei]|mith[aei]|mithai|mitha)\b/.test(text)) return 'sweet';
  if (spicyWords.test(text)) return 'spicy';
  return null;
}
