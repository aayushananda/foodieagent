import { allergen } from '../catalog.ts';
import { inName } from '../close.ts';
import { kindOf, onTheMenu, plainWords } from '../names.ts';
import type { SearchInput } from '../contract.ts';
import { unsaid } from '../silent.ts';
import { countOf, isKitchen, isManner, listed, meaningOf, oneName, type Meaning } from '../wants.ts';
import { allergiesIn, hourIn, kitchenWishes, minutesIn, numbersIn, opens, priceIn, termsIn } from './heard.ts';
import { kitchensIn } from './kitchens.ts';
import type { Inquiry } from './look.ts';
import { amountsIn } from './measure.ts';
import type { About } from './plan.ts';

// What someone means, as far as that is certain from the words alone. Genie asks this first, so that a question about a label is
// never left to a model. It reads English and Hinglish, and it knows nothing about the catalogue.

/** "Spice Express 89" says nothing about spice, and "Chaat Point 23" nothing about chaat. */
const apartFromKitchens = (raw: string) => kitchensIn(raw).reduce((left, name) => left.replace(name, ' , '), raw);
/** "Only the North Indian ones" picks from what they were looking at, whatever food it names. */
export const narrows = /\b(?:only|just|sirf|bas|keval)\b(?: [\w-]+){1,4} (?:ones|wal[aei]|waal[aei])\b|\bthe(?: [\w-]+){1,3} ones\b|\b(?:in ?mein|in ?me|in (?:sab|dono|teeno) (?:mein|me)) (?:se )?(?:only|just|sirf|bas|keval)\b|\b(?:only|just|sirf|bas|keval)\b.*(?<!\b(?:one|two|three|four|five|six|ek|do|teen|char|chaar|paanch|\d+)) (?:of|from|among|out of) (?:these|those|them)\b/;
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
  /\b(?:top(?= (?:one|item|dish|option|choice)\b)|first(?! (?:of all|tell|show|check|let|things?|time|order|kitchen|restaurant))|1st|pehl[ai]|pahl[ai]|p[ea]hle(?= (?:wal[aei]|dish|option|number|mein|me|main|ka|ke|ki|ko|aur|ya|and|or)\b))\b/,
  /\b(?:second(?! (?:order|kitchen|restaurant))|2nd|(?<!koi )(?:doosr[aei]|dusr[aei])(?! kitchens?))\b/, /\b(?:third(?! (?:order|kitchen|restaurant))|3rd|teesr[aei]|tisr[aei])\b/,
  /\b(?:fourth|forth|4th|chauth[aei])\b/, /\b(?:fifth|5th|paa?nchv[aei]n?|paa?nchw[aei]n?)\b/, /\b(?:sixth|6th|chh?at?h[aei]|chh?atv[aei]n?)\b/,
];
/** "Dishes one and two", "options 1, 3 and 4", "1 vs 2": more than one place in a row. "1 or 2 hours" is something else. */
const place = '#?(?:[1-6]|one|two|three|four|five|six)';
const listOf = new RegExp(`(?:^|\\b(?:dish(?:es)?|options?|numbers?|nos?\\.?|items?|choices?|of|for|between|compare|about|in|is|are|which|than|both|(?:better|closer|nearer|faster|quicker|sooner|cheaper|spicier|hotter|milder|healthier|tastier|bigger):?) )(${place}(?:(?:,| and| &| n| or| vs\\.?| versus| aur| ya| with| to)+ ${place})+)(?=[?!.,:;]*(?:$| (?:which|what\\w*|is|are|has|have|does|do|comes?|gets?|mein|me|ka|ke|ki|ko|se|kaun\\w*|please|pls)\\b))`, 'g');
/** The places on the table that they name, such as "the second one". */
export function placesIn(text: string, choices: number) {
  const found = new Set<number>();
  for (const [, list = ''] of text.matchAll(listOf)) for (const [word] of list.matchAll(/\d|\b(?:one|two|three|four|five|six)\b/g)) found.add(numberIn(word));
  places.forEach((place, i) => { if (place.test(text)) found.add(i + 1); });
  // "The first two" and "pehle teen" are several places at once.
  const [, front, several] = text.match(new RegExp(`\\b(first|top|pehl[aei]|pahl[aei]|last|aa?khri) (?:ke )?${count}\\b(?! (?:min|rupees|portions?|plates?))`)) ?? [];
  // "Pehle ek naan daal do" wants a naan before that, and names no place.
  const run = several && numberIn(several) > 1 ? Math.min(numberIn(several), choices) : 0;
  for (let i = 0; i < run; i++) found.add(/^(?:last|aa?khri)$/.test(front!) ? choices - i : i + 1);
  for (const match of text.matchAll(/(?:\b(?:option|choice|number|no\.?|item|dish|line)\s*#?\s*|#)([1-9]\d?)\b(?!\s*(?:min|rupees|rs))/g)) found.add(Number(match[1]));
  // "Dish one and dish two". "The number one dish" is another thing.
  for (const match of text.matchAll(/\b(?:option|choice|item|dish|number) (one|two|three|four|five|six)\b(?! (?:of|that|which|dish|dishes|choice|rated|would|can|more|person|thing|\w+er)\b)/g)) found.add(numberIn(match[1]!));
  if (/\b(?:last|aa?khri|aakhiri)(?: (?:one|dish|option|wal[aei]))?\b/.test(text) && !/\b(?:last|aa?khri) (?:order|time|night|week|kitchen)\b/.test(text)) found.add(choices);
  return [...found].sort((a, b) => a - b);
}
export const it = /\b(?:it|its|it's|this|that|this one|that one|yeh?|is(?:me|mein|ka|ki|ke|ko)|ise|issi|woh?|us(?:me|mein|ka|ki|ke|ko)|use(?= )|iss?e)\b/;
/** "What do you have that's gluten free?" and "a dish that has rice" point at nothing with their "that". */
const relative = /(?<=\b(?!(?:is|are|was|does|do|did|has|and|but|so|if|ok|okay|no|yes|hey|hi|well|then|think|hope|sure|say|says|said|know|tell|me|see|with|of|in|about|like|than) )[a-z]+ )that(?='s\b| (?:is|are|has|have|contains?|includes?|can|could|does|doesn't|do|don't|comes?|takes?|costs?|was|will|won't|isn't|aren't|got|i|you|we|a|an)\b)/g;
/** "Which dish has the highest rating of all?" points at no dish, and looks for one. */
const ofAll = /\b(?:which|what|kaun ?s[aei])\b.*\b(?:best|highest|top|most|lowest|worst|sabse)\b|\b(?:best|highest|top|lowest|worst) (?:rated|rating)\b(?!.*\b(?:these|those|them)\b)/;
const those = /\b(?:these|those|any of|either|all of|each|which one|which ones|which of|which dish|which dishes|the (?:dishes|options)|in(?:me|mein|mein se|ka|ke|ki)|kaun ?s[aei]|sab (?:mein|me)|here|on the table)\b/;
/** "What can I get here?" and "vegetarian here, options?" speak of this place, and of no dish in front of them. */
const thisPlace = /\b((?:(?:can|could|do|may|should|to) (?:(?:i|we|you|they) )?(?:get|have|eat|order|find|sell|offer|serve|make|cook|buy|try)|is there to eat|available)(?: [\w-]+){0,3}?) here\b|^((?:(?:hi|hey|hello)[, ]+)?(?:an? |pure |strict )*(?:veg|vegetarian|vegan|jain|eggetarian|veggie)) here\b/g;
/** Only what is in front of them. "Which dish" can also mean any on the menu. */
const ofThese = /\b(?:of (?:these|those|them)|in(?:me|mein|mein se| sab mein| dono mein)|on the table)\b/;
/** "Which ones are Chinese?", "inme se sabse sasta kaunsa hai?" picks among the dishes on the table. "Which ones do you have?" doesn't. */
const picking = /^(?:(?:and|so|but|ok|okay|then|hey|genie|now|aur|toh?|achha|accha)[, ]+)*which (?:ones?|(?:are|come|have|contain|cost|take|arrive|get)(?!.*\b(?:kitchens?|restaurants?|places?)\b))\b(?! (?:do|can|could|would|should|will|did) (?:you|i|we|they)\b)|\b(?:which|what|any|how many|kaun ?s[aei]|kis\w*|kitn[ei]|koi)\b.*\b(?:(?:of|from|among|amongst|out of|in|on)(?: all)?(?: of)? (?:these|those|them|there|here|(?:this|the) (?:list|table|screen))\b(?! (?:kitchens?|restaurants?|places?)))|\b(?:in ?mein|in ?me|in (?:sab|dono|teeno) (?:mein|me))\b(?: se)?\b/;
/** "Cheapest out of these?", "the best one here" */
const ofAllThese = /\b(?:of|from|among|amongst|out of|in|on)(?: all)?(?: of)? (?:these|those|them|(?:this|the) (?:list|table|screen))\b(?! (?:kitchens?|restaurants?|places?))|\bone here\b/;
export const picksOne = (text: string) => (picking.test(tidy(text)) || (ofAllThese.test(tidy(text)) && termsIn(text).some(term => term.sort))) && !/\b(?:none|not any|don'?t (?:want|like)|other than|instead|something else|anything else|kuch aur|koi aur)\b/.test(tidy(text));

/** "My order", "what I ordered", "jo maine order kiya". */
export const mine = /\b(?:my|the|our|mera|mere|last|latest) (?:orders?|deliver(?:y|ies)|food|khana)\b|\btrack\b|\b(?:i|i've|we|we've|maine|humne)(?: have| had| just| already| abhi)* (?:ordered|order kiy[ae]|mangwa?ay[ae]|mangwa?y[ae]|manga+y[ae])\b|\bdid (?:i|we) (?:just )?order\b/;
const basket = /\b(?:my|the|whole) (?:basket|cart|bill|total)\b|\b(?:in all|altogether|total)\b/;
const labelWords = /\b(?:labels?|labell?ed|ingredients?|allergens?|allergy (?:info\w*|label|advice)|samagri|contents?)\b/;
const made = /\bwhat(?:'s| is| are|s| all)?(?: all| exactly| else| actually)?(?: is| are)?(?: there)? (?:in(?!(?: my| the)? (?:basket|cart|bill|order|total|hyderabad|mumbai|delhi|pune|chennai|bengaluru))|inside)\b|\bwhat (?:goes|went|do they put|do you put)(?: in| into)\b|\bmade (?:of|from|with|out of)\b|\bwhat does (?:it|this|that|the .+) (?:contain|have|include)\b/;
const kyaHai = /\b(?:is|us|in|wal[ae]|dish) ?(?:me|mein|main) (?:kya|kya kya|kaunsa|kaun kaun s[ae]) (?:kya )?(?:hai|hain|hota|hoti|daal[aeit]\w*|dal[aeit]\w*|mila\w*|pada|padta)\b|\b(?:me|mein|main) kya kya (?:hai|hain|daala|dala|hota)\b|\bkis (?:cheez|chiz) (?:se|ka|ki)\b|\bkya kya (?:hai|hain|daala|dala|hota)\b/;
const contains = /\b(?:contain(?:s|ing)?|includes?|have|has|got|free|without|bina|(?:is|us|in|un)?(?:mein|me|main)|in)\b/;
/** "Does it have rice?" and "pehle wale mein pyaaz hai?" ask what is in a dish. "Tell me if it's a rice dish" doesn't. */
export const asksInside = /\b(?:have|has|having|got|contain\w*|includ\w*|(?:come|comes|served) with|made (?:with|of|from)|(?:is|are) there|in (?:it|this|that|them|these|the)|(?:mein|main|me)(?=(?: \w+)* (?:hai|hain|hota|hoti|hoga|hogi|daal\w*|dala|dali)\b))\b/;
const safe = /\b(?:safe|suitable|(?:can|could|should|may) (?:i|we|he|she|they|my \w+) (?:eat|have|take|order)|kha sakt[aeiy]\w*|(?:theek|thik|sahi) (?:hai|rahega|rahegi)|(?:ok|okay|fine|all right|alright) (?:for|to eat|with my))\b/;
const allergic = /\b(?:allergic|allerg(?:y|ies)|intoleran\w+)\b/;
export const asks = /[?？]|^(?:is|are|does|do|did|has|have|can|could|would|should|will|what|whats|what's|which|how|who|tell|describe|explain|read|check|point out|identify|any|any(?:thing|one|body)(?= (?:here|(?:of|in|from|among) (?:these|those|them)|on (?:this|the) (?:table|list))\b)|kya|kaun\w*|kitn\w+|(?:is|are|does|do|did|has|have|can|could|will|wo|would|should)n?'?t (?:it|this|that|these|those|they|there|the|you|we|i|any))\b|\b(?:kya|kaun ?s[aei]|kitn[aei]|bata(?:o|iye|do| do| dijiye)?|batana|tell me|let me know|does (?:it|this|that|the)|is (?:it|this|that|the)|has (?:it|the)|do (?:they|these|any)|whether|i wonder|hai na|(?:hai|hain) kya)\b/;
/** "Egg or no egg?", "jain hai ya nahi", "with or without dairy?" want to know which it is, and ask for neither. */
const orNot = /\b(\w+)(?: (?:hai|hain|hota|hoti))? (?:(?:or|ya) (?:not|no|nahi|nahin|nai|without|bina)|(?:ki|ke) (?:not|no|nahi|nahin|nai))(?: (?:any )?(?:\1|it|that))?(?: (?:hai|hain|hota|hoti))?[?!. ]*$|^(?:(?:is|does|do) (?:it|this|that|these) (?:come )?)?with or without (?:any )?\w+[?!. ]*$/;
const vegOrNot = /\bveg\w* (?:or|ya) (?:is it )?non[ -]?veg\w*|\bnon[ -]?veg\w* (?:or|ya) (?:is it )?veg/;
const hotOrMild = /\b(?:spicy|hot|teekh[aei]|tikh[aei]) (?:or|ya) (?:mild|halk[aei]|fee?k[aei])\b|\b(?:mild|halk[aei]|fee?k[aei]) (?:or|ya) (?:spicy|hot|teekh[aei]|tikh[aei])\b/;
const nahiToh = /\b(?:toh?|to) (?:nahi|nahin|nai)\b/;
/** Somebody who is hungry wants to see food, however they put it. */
export const hungry = /^(?!.*\b(?:not|no|nahi|nahin|isn'?t|aren'?t|don'?t)\b).*\b(?:hungry|hunger|starv\w*|famished|peckish|crav\w*|munchies|appetite|bhoo?k\w*|mann? (?:hai|kar raha|ho raha))\b/;
/** They want to see dishes. "Something without dairy" is no question about a dish. */
const seeking = /\b(?:something|anything|some|kuch|koi|dishes|options|food|meals?|(?<!\bthe )sweets?|desserts?|khana|do you (?:have|sell|offer|serve|make)|(?:what|which)\b.*\b(?:can|do|could|would) (?:you|i|we|they) (?:have|sell|offer|serve|make|get|eat|order|recommend|suggest)|what(?:'s| is|s) (?:available|there)|have you got|show me (?:a|an|all|some|more|only)|find|search|suggest|recommend|looking for|craving|i (?:want|need)|dhoondo|dikhao)\b/;

const politely = "^(?:(?:please|pls|kindly|hey|hi|hello|genie|ok|okay|and|so|but|also|just)[, ]+)*";
/** What Genie can only say, after "can you". Everything else is something to do. */
const telling = '(?:tell|say|check|double[ -]?check|figure out|share|explain|confirm|describe|compare|read|look|find out|see (?:if|whether)|know|veri\\w+|guarantee|promise|assure|list|help|remind|let me know|be|have|eat|take|serve|sell|offer|do|(?:show|give|get|send) me (?:the |its |their )?(?:label|allergen|ingredient|detail|info|review|rating|price)\\w*)';
/** "Could I get paneer without gluten?" and "can you keep it dairy free?" are polite wishes. "Can I have it with my allergy?" is a question. */
const wishing = new RegExp(politely + "(?:(?:can|could|may|would|will) (?:i|we) (?:please |just |also )*(?:get|find|see|try|like|remove|leave|skip|hide|drop|filter|exclude|avoid|keep|take out|hold|stop|do without|get rid|not (?:get|find|see|include|add|use|have (?:any|anything)))\\b" +
  `|(?:(?:can|could|would|will) you|(?:is it|would it be) (?:possible|ok|okay|fine|alright) (?:for you )?to|are you able to|(?:can|could|may) (?:i|we) ask you to) (?:please |just |also |kindly |maybe |not )*(?!${telling}\\b)[a-z])`);
/** "Do not include any dairy" and "never put nuts in it" tell Genie what to do, and ask nothing. "Do not these have dairy?" does. */
const someone = '(?:these|those|they|it|you|u|we|i|he|she|the|this|that|any|all|most|some|both|know|understand|remember|think|get why|see why)';
const ordering = new RegExp(politely + `(?:(?:do not|don'?t|never) (?!${someone}\\b|(?:have|contain|come)\\b.*[?？])|(?:does not|doesn'?t) (?!${someone}\\b|.*[?？]))[a-z]`);

const units = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const ginti = ['', 'ek', 'do', 'teen', 'chaar', 'paanch', 'chhe', 'saat', 'aath', 'nau', 'das'];
export const numberIn = (word: string) => (/^\d+$/.test(word) ? Number(word) : Math.max(units.indexOf(word), ginti.indexOf(word.replace('char', 'chaar'))));
export const count = `(\\d{1,3}|${[...units, ...ginti].filter(Boolean).join('|')})`;
/** "Do" is two in "do plate", and no number at all in "how much do they cost". */
const helping = /\b(?:how (?:much|many|long|far|hot|spicy)|what|which|where|when|why|who|i|you|we|they|(?:i|we)'?(?:ll|d)|let'?s|let us|to|can|could|should|shall|please|will|would|just|not) do\b|\bdo (?=(?:the|they|them|these|those|this|that|you|i|we|it|its|not|your|my|our|their|all|any|both|dishes)\b)/g;
/** The same without that "do": "let's do the second one" is one portion, and no two. */
export const withoutHelp = (text: string) => text.replace(helping, words => words.replace(/\bdo\b/, ' ').replace(/\s+/g, ' '));
/** "Three portions", "2 plate", "for two of them". */
export function portionsIn(raw: string) {
  const text = withoutHelp(raw);
  const found = text.match(new RegExp(`\\b${count} (?:portions?|plates?|servings?|pieces?|of (?:it|them|those|these|that|the))\\b`)) ??
    text.match(new RegExp(`\\b(?:(?:price|cost|total|daam) (?:for|of)|(?:much|would|will|do|does)(?: (?:for|of|is|are|would))?) ${count}\\b(?! (?:min|rupees|dish|option|one))`));
  const n = found && numberIn(found[1]!);
  return n && n > 0 ? n : undefined;
}

/** Facts that somebody may want as well. What a dish is, such as spicy or vegetarian, is a word of the menu and heard with the rest of those. */
const facts: [About, RegExp][] = [
  ['price', /\b(?:prices?(?! bands?)|costs?|(?<!\b(?:people|they|you|we|i|users|customers|others|everyone|do|does|did|would|to) )rate|daam|how much(?! (?:time|spice|spicier|longer))|kitne (?:ka|ki|ke|rupaye|paise))\b/],
  ['minutes', /\b(?:takes? (?:very |too |so )?long|how (?:long|soon|fast|quickly)|how (?:many|much) (?:minutes|time)|delivery time|kitni der|kitna (?:time|samay|waqt)|kitne (?:minutes?|min)|(?<!\b(?:this|next|last|same|any|every|first) )time)\b/],
  ['spice', /\bhow (?:spicy|hot|mild)\b|\bspic(?:e levels?|iness)\b|\bkitn[aie] (?:teekh[aei]|tikh[aei]|spicy)\b/],
  ['kitchen_rating', /\b(?:good|nice|decent) (?:kitchen|restaurant)\b|\b(?:kitchen|restaurant)(?:'s)? rat(?:ing|ed)\b|\brating of (?:the|its|that) (?:kitchen|restaurant)\b|\b(?:kitchen|restaurant) (?:any )?good\b|\bhow good is (?:the|its|that) (?:kitchen|restaurant)\b/],
  ['rating', /\brat(?:ing|ed)\b|\bstars?\b|\b(?:any|is it|it's|is that|are they) (?:any )?good\b(?! (?:for|with|to))|\btasty\b/],
  ['km', /\bhow far\b|\bdistance\b|\bfar away\b|\bkitn[aie] door\b|\bkitne (?:km|kilomet\w+)\b/],
  ['kitchen', /\b(?:which|what|kis) (?:kitchen|restaurant)\b|\bwho (?:makes|cooks|sells)\b|\bwhere (?:is|does) .{1,30}\b(?:from|come)\b/],
  ['status', /\bwhere(?:'s| is)\b|\bwhen (?:will|does|is|do)\b|\bstatus\b|\b(?:arriv|reach|pahunch)\w*|\bkab (?:tak )?aa\w*|\bkahan (?:hai|tak)\b/],
];
/** What a kitchen can be asked about, besides its food. */
const ofKitchens: [About, RegExp][] = [
  ['hours', /\b(?:open(?:s|ing)?|close[sd]?|closing|shut|hours|timings?|khul\w*|band)\b/], ['kitchen_rating', /\brat(?:ing|ings|ed)\b|\bstars?\b|\bgood\b/],
  ['km', /\bfar\b|\bdistance\b|\b(?:kitn[aie] )?door\b|\bkitne (?:km|kilomet\w+)\b|\bwhere\b|\bkahan\b/], ['minutes', /\bhow (?:long|soon|fast|quickly)\b(?!.*\b(?:open|closed)\b)|\bkitni der\b|\bkitna (?:time|samay|waqt)\b/],
];
/** "How far is Dosa Point 12, and is it open?" is about the kitchen itself, and about none of its dishes. Null as soon as any other word is left. */
function aboutKitchen(raw: string): Inquiry | null {
  const [name, ...others] = kitchensIn(raw);
  const text = tidy(apartFromKitchens(raw));
  if (!name || others.length || !asks.test(text) || termsIn(text.replace(/\b(?:well|high|highly) rated\b/g, 'rated')).length || placesIn(text, 6).length || /^(?:can|could|will|would) you\b|\bwhat(?:'s| is|s)? good\b/.test(text)) return null;
  const about = ofKitchens.filter(([, words]) => words.test(text)).map(([topic]) => topic);
  const time = opens.test(text) ? hourIn(text) : null;
  const left = ofKitchens.reduce((rest, [, words]) => rest.replace(new RegExp(words, 'g'), ' '), text).replace(/\b(?:how|late|till|until|tak|away|kab|tomorrow|kal|midnight|noon|[ap]m|baje|raat|night|morning|evening|right|currently|well|high|highly|kais[aei]|never|tried|trying|eaten|ordered|heard|been|before|any)\b/g, ' ');
  return about.length && !dishWords(left) ? { at: [name], about, test: null, sort: null, ...(time && { open_at: time }) } : null;
}
/**
 * Words that no menu has a fact for, when they are what somebody asks about: "does it have onion?", "is it crispy?", "how much protein
 * is in it?" Palak can be the name of a dish as well, and a cold evening says nothing about the food. Cheese is part of dairy, and
 * the label has that.
 */
export function quietIn(raw: string): string[] {
  const text = ` ${plainWords(tidy(apartFromKitchens(raw)))} `;
  const known = (word: string | undefined) => !!word && (unsaid(word) || listed(word)?.is === 'allergen');
  return termsIn(raw).flatMap(({ meaning }) => {
    const said = meaning && meaning.is !== 'allergen' && unsaid(meaning.said) ? meaning.said : '';
    const at = said ? text.indexOf(` ${said} `) : -1;
    if (at < 0) return [];
    const [before, after] = [text.slice(0, at + 1), text.slice(at + said.length + 1)];
    const next = after.trim().split(' ')[0]!;
    const asked = countOf(said) ? /\b(?:how (?:much|many)|kitn\w+|high|rich|low|lots?|any|have|has|contain\w*|more|less|mein|there)\b/.test(text)
      : isManner(said) ? /\b(?:is|are|be|hai|hain|kya)\b/.test(text) && /^ (?:(?:dish|dishes|food|item|one|ones|enough|too|bhi|today|now|aaj|abhi) )*(?:$|(?:and|or|aur|ya|hai|hain|kya|nahi|nahin|na|but) )/.test(after)
      : !(inName(next) && !unsaid(next)) && (/\b(?:have|has|having|got|contain\w*|includ\w*|with|without|no|put|uses?|there|bina|(?:\w+)?(?:mein|main|me)) (?:any |some |a |an |the |too |much |extra )*$/.test(before) ||
        /^ (?:in|inside|hai|hain|hota|hoti|nahi|nahin|free|daal\w*|dala|dali|ke bina) /.test(after) || known(/(\w+) (?:and|or|aur|ya) (?:any |the )*$/.exec(before)?.[1]));
    return asked ? [said] : [];
  });
}
/** The question in these words with everything that it asks, or null when it isn't one that the menu answers. "Is it spicy, and does it have nuts?" is two. */
export function questionIn(raw: string): Inquiry | null {
  const q = aboutKitchen(raw) ?? firstQuestion(raw);
  if (!q || q.whatIf || q.about.includes('everything') || q.at.some(isKitchen)) return q;
  const text = tidy(apartFromKitchens(raw));
  const terms = termsIn(raw);
  const at = (topic: About) => { const found = facts.find(([other]) => other === topic)?.[1]; return found ? text.search(found) : -1; };
  const cap = q.about.includes('price') ? null : priceIn(text), wait = q.about.includes('minutes') ? null : minutesIn(text);
  // "How much protein" asks for no price.
  const plain = text.replace(/\b(?:how (?:much|many)|kitn[aei]) (\w+)/g, (all, word: string) => (countOf(word) ? ' ' : all));
  const others = facts.filter(([topic, words]) => words.test(plain) && !q.about.includes(topic) && (topic !== 'status' || q.at.length > 0) && !(topic === 'price' && cap) && !(topic === 'rating' && facts.find(([other]) => other === 'kitchen_rating')![1].test(text))).map(([topic]) => topic);
  const about = [...q.about, ...others].filter(topic => !(topic === 'rating' && others.includes('kitchen_rating'))).sort((a, b) => (a === 'label' ? -1 : b === 'label' ? 1 : at(a) - at(b)));
  // What a dish is comes on top of the first test: "Is it vegetarian and gluten free?"
  const mark = (m: Meaning) => (m.is !== 'mark' ? null : m.mark === 'meat' ? 'nonveg' : m.mark);
  const silent = quietIn(raw);
  const quiet = (m: Meaning) => silent.includes(m.said);
  const same = (a: Meaning, b: Meaning) => a.is === b.is && (quiet(b) ? a.said === b.said : mark(a) === mark(b) || q.which);
  const said = [...q.test?.with ?? []].map(meaningOf);
  // "Which of these have no rice and no dairy?" is about all of them, and the rice is no dish that it points at.
  const all = !q.at.length && (ofThese.test(text) || picksOne(raw)) && !placesIn(text, 6).length;
  const more = terms.filter(({ meaning, sort }) => !sort && (['mark', 'taste', 'cuisine', 'size', ...(all ? ['name'] : [])].includes(meaning!.is) || quiet(meaning!)) && !said.some(other => same(other, meaning!)) && !(meaning!.is === 'taste' && about.includes('spice')));
  // "Which of these is the cheapest without dairy?" is about these. "What is the cheapest without dairy?" is about the whole menu.
  const sort = (labelled(q) && those.test(text)) || ofThese.test(text) ? terms.find(term => term.sort)?.sort ?? null : null;
  const places = kitchenWishes(raw);
  if (!more.length && !places.length && !sort && !cap && !wait) return about.length === q.about.length ? q : { ...q, about };
  // "Does the first one have nuts, and is the second one spicy?" asks a fact of each, and looks for no dish that is both.
  if (labelled(q) && !those.test(text) && placesIn(text, 6).length > 1) {
    const kinds = { mark: 'diet', taste: 'spice', cuisine: 'cuisine', size: 'size' } as const;
    const nobody = more.filter(term => quiet(term.meaning!)).map(term => term.said);
    return { ...q, ...(nobody.length && { test: { ...q.test, with: nobody } }), about: [...new Set([...about, ...more.flatMap(term => kinds[term.meaning!.is as keyof typeof kinds] ?? []), ...(cap ? ['price' as const] : []), ...(wait ? ['minutes' as const] : [])])] };
  }
  const [yes, no] = [true, false].map(wants => [...more.filter(term => (term.wants !== false) === wants).map(term => term.said), ...places.filter(place => place.wants === wants).map(place => place.name)]) as [string[], string[]];
  const { with_any, exclude_allergens, ...first } = q.test ?? {};
  // "Not from Dosa Point 12" names the kitchen, and wants none of it.
  if (first.with) first.with = first.with.filter(word => !no.includes(word));
  // Among many dishes, it matters whether they hope for it or not.
  const labels = [...with_any ?? [], ...exclude_allergens ?? []];
  const { avoid } = allergiesIn(raw);
  // "Which of these are vegetarian or have egg?" takes either.
  if (those.test(text) && /\b(?:or|ya)\b/.test(text) && !/\b(?:and|aur|but|lekin)\b/.test(text) && !cap && !wait && !no.length && !avoid.length) {
    const { with: some = [], ...others } = first;
    return { ...q, ...(all && { at: ['table'] }), about: about.filter(topic => topic !== 'label'), sort, test: { ...others, with_any: [...some, ...yes, ...labels.map(label => label.replaceAll('_', ' '))] } };
  }
  const without = !!exclude_allergens || (labels.length > 0 && labels.every(label => avoid.includes(label)));
  const test: SearchInput = { ...first, ...(labels.length && (without ? { exclude_allergens: labels } : { with_any: labels })), ...((first.with?.length || yes.length) && { with: [...first.with ?? [], ...yes] }), ...(no.length && { without: no }),
    ...(cap && (cap.strict ? { under_inr: cap.inr } : { max_price_inr: cap.inr })), ...(wait && { max_eta_minutes: wait }) };
  return { ...q, ...(more.some(term => term.meaning!.is === 'name') && all && { at: ['table'] }), about, sort, test: Object.keys(test).length ? test : null };
}
const labelled = (q: Inquiry) => q.about.includes('label') && !!q.test;
/** "Rated above 4.5", "4 ya zyada teekhi": a number that this question has no place for. */
export function hasSpareNumber(raw: string, q: Inquiry): boolean {
  const { max_price_inr, under_inr, max_eta_minutes } = q.test ?? {};
  const placed = new Set([max_price_inr, under_inr, max_eta_minutes, q.count, q.whatIf?.count, ...(q.open_at ? [0, 1].flatMap(i => { const n = Number(q.open_at!.split(':')[i]); return [n, n % 12 || 12]; }) : []), ...placesIn(tidy(raw), 6)]);
  return numbersIn(apartFromKitchens(raw)).some(n => !placed.has(n));
}
function firstQuestion(raw: string): Inquiry | null {
  // "Leave the dairy out, ok?" asks nothing.
  const text = tidy(apartFromKitchens(raw)).replace(/[, ]+(?:ok|okay|alright|please|pls|plz|thanks)\s*[?？]+$/, '').replace(relative, 'which').replace(thisPlace, '$1$2');
  if (ordering.test(text)) return null;
  const labels = labelsIn(text);
  const silent = quietIn(raw);
  // "Is the butter chicken spicy?" is about the dish that it names, and "butter chicken teekha hai kya" as well.
  const points = placesIn(text, 6).length > 0 || it.test(text) || those.test(text);
  const named = !points && /^(?:(?:and|so|but|ok|okay|then|aur) )*(?:(?:is|are) (?!there\b|any\b)|kya\b)|\b(?:hai|hain|hota|hoti)(?: kya)?[?.! ]*$/.test(text) && !seeking.test(text) ? dishName(text) : '';
  const pointsAt = points || !!named;
  const either = orNot.test(text) || vegOrNot.test(text) || hotOrMild.test(text);
  const asking = either || asks.test(text) || nahiToh.test(text);
  const diet = /\bjains?\b/.test(text) ? 'jain' : /\bvegans?\b/.test(text) ? 'vegan' : /\b(?:veg|vegetarians?|veggie|shakahari)\b/.test(text) ? 'veg' : undefined;
  const quantity = portionsIn(text);
  const about = (topic: About | null, test: SearchInput | null = null, more: Partial<Inquiry> = {}): Inquiry => ({ at: [], about: topic ? [topic] : [], test, sort: null, ...(either && { which: true }), ...more });
  const money = /\b(?:prices?(?! bands?)|costs?|(?<!\b(?:people|they|you|we|i|users|customers|others|everyone|do|does|did|would|to) )rate|daam|total|pay|kitne (?:ka|ki|ke|mein|me|rupaye|paise)|kitn[ae] (?:hai|hoga|hoge|lagega|ka|paisa)|how much(?! (?:time|longer|more time|spice|spicier|later|faster)))\b/.test(text);
  if ((money && /\b(?:if|agar|suppose|would)\b|\b(?:karun|karu|karoon|karein|kar dun|lun|loon|mangaun) toh?\b/.test(text)) || /\bwhat if (?:i|we)\b|^agar\b.*\b(?:dun|doon|karun|loon|lun)\b/.test(text)) {
    const times = /\b(?:doubl\w*|twice)\b/.test(text) ? 2 : /\btripl\w*\b/.test(text) ? 3 : undefined;
    const many = quantity ?? numberIn(text.match(new RegExp(`\\b(?:make|made|had|have|order(?:ed)?|take|took|get|got|add(?:ed)?|kar\\w*|lun|loon|le\\w*) (?:it |that |them |this )?${count}\\b`))?.[1] ?? text.match(new RegExp(`\\b${count} (?:kar\\w*|lun|loon|le\\w*|hote|hoti)\\b`))?.[1] ?? '-');
    if (times || many > 0) return about('price', null, { whatIf: times ? { times } : { count: many } });
  }
  if (mine.test(text) || basket.test(text)) {
    // What their order costs and where it is has other answers. What is in its dishes is on the labels.
    if (!placesIn(text, 6).length && ((labels.length && asking && (contains.test(text) || safe.test(text) || nahiToh.test(text))) || labelWords.test(text) || (asking && /\bsafe\b/.test(text))))
      return { at: [/\b(?:last|latest|previous|pichhl[aei])\b/.test(text) ? 'orders' : 'bill'], about: ['label'], test: labels.length ? { with_any: labels } : null, sort: null, ...(safe.test(text) && { safe: true }) };
    if (silent.length && asking && !placesIn(text, 6).length && !seeking.test(text)) return { at: [/\b(?:last|latest|previous|pichhl[aei])\b/.test(text) ? 'orders' : 'bill'], about: [], test: { with: silent }, sort: null };
    const eats = /\bnon[ -]?veg\w*|\b(?:meat|maa?ns|maas)\b/.test(text) ? 'nonveg' : diet;
    if (eats && asking && !placesIn(text, 6).length && !seeking.test(text) && !/\b(?:options?|(?:is|are) there|for my)\b/.test(text)) return { at: [/\b(?:last|latest|previous|pichhl[aei])\b/.test(text) ? 'orders' : 'bill'], about: [], test: { with: [vegOrNot.test(text) ? 'veg' : eats] }, sort: null, ...(either && { which: true }) };
    if (mine.test(text) || (!labelWords.test(text) && !made.test(text))) return null;
  }
  const label = (safely = false, without = false) => about('label', labels.length ? without ? { exclude_allergens: labels } : { with_any: labels } : null, safely ? { safe: true } : {});

  if (labelWords.test(text) && !/\b(?:dishes|options|something|anything|food|meals?) (?:with|without) (?:no )?(?:labels?|allergens?)\b/.test(text)) return { ...label(safe.test(text) && /\bsafe\b/.test(text)), ...(/\b(?:ingredients?|samagri|contents?)\b/.test(text) && { made: true }) };
  // "Anything made with egg" is a wish, and "what is it made of?" a question.
  const recipe = made.test(seeking.test(text) && !pointsAt ? text.replace(/\bmade (?:of|from|with|out of)\b/g, ' ') : text);
  // "Paneer mein kya kya hai?" and "dairy items mein kya hai aapke paas?" ask what there is to eat, and not what is in a dish.
  const kinds = termsIn(text).filter(term => !term.sort);
  const shelf = !placesIn(text, 6).length && !it.test(text) && !/\b(?:in|un)(?:me|mein)\b/.test(text) && (/\b(?:aap|tum)(?:k[aei]|har[aei])? (?:paas|yahan)\b/.test(text) || (kinds.length > 0 && kinds.every(({ said }) => !onTheMenu.has(said))));
  if (recipe || (kyaHai.test(text) && !shelf)) return { ...label(), made: true };
  if (kyaHai.test(text) && shelf) return null;
  // "Biryani at midnight, who makes that?" looks for a biryani.
  if (/[,.;] ?(?:and |so )?who (?:else )?(?:makes|has|sells|does|serves|cooks|offers) (?:that|it|this|those|these|them|one|some)\b/.test(text) && termsIn(text.split(/[,.;]/)[0]!).some(term => !term.sort && term.wants !== false)) return null;
  if (seeking.test(text) && !pointsAt) return null;
  // "These look good, but I can't do dairy. What else?" looks for others.
  if (/\bwhat else\b(?! (?:is|are|goes) (?:in|inside)\b)|\b(?:something else|anything different|kuch aur|aur kuch)\b/.test(text) && !placesIn(text, 6).length) return null;
  if (wishing.test(text) && !allergic.test(text) && !/\bsafe\b/.test(text) && !placesIn(text, 6).length) return null;
  if (labels.length && (nahiToh.test(text) || (asking && (either || contains.test(text) || safe.test(text) || allergic.test(text) || pointsAt)))) {
    // A new allergy without a dish is something to remember, and no question.
    if (!pointsAt && !either && !asks.test(text)) return null;
    return label(safe.test(text), !either && /\b(?:free|without|bina)\b/.test(text));
  }
  // "Is it suitable for a Jain?" asks what it is, and nobody spoke of an allergy.
  if (asking && diet && (pointsAt || either) && !allergic.test(text) && /\b(?:safe|suitable|ok|okay|fine|good|right|meant) for\b/.test(text)) return about(null, { with: [diet] });
  if (asking && /\b(?:safe|suitable)\b/.test(text)) return label(true);
  // "Can I have the second one?" is the polite way to order it. "Can I eat it?" isn't, and neither is "can I have it with my allergy?".
  if (asking && (/\b(?:can|could|should) (?:i|we) eat (?:it|this|that|the)\b|\bshould (?:i|we) have (?:it|this|that|the)\b|\bkya (?:main|mai|hum) .*kha sakt/.test(text) || (allergic.test(text) && /\b(?:can|could|may) (?:i|we) have (?:it|this|that|the)\b/.test(text)))) return label(true);
  // "Does it have onion?", "how much protein is in the first one?": nobody can tell, and that is the answer. A model could only guess.
  if (silent.length && asking && (placesIn(text, 6).length || (!seeking.test(text) && (pointsAt || dishName(silent.reduce((left, word) => left.replaceAll(word, ' '), text)))))) return about(null, { with: silent });
  // "Cost of a palak bowl", "biryani ka daam".
  const priced = /\b(?:price|cost|rate|daam) (?:of|for)\b|\b(?:ka|ki|ke) (?:price|cost|rate|daam)\b/.test(text) && !!dishWords(text);
  if (!pointsAt && !asking && !priced) return null;
  if (vegOrNot.test(text)) return about(null, { with: ['veg'] });
  // The chicken in "is the butter chicken spicy?" is only its name.
  if (asking && /\b(?:non[ -]?veg\w*|meat|chicken|mutton|fish|maa?ns|maas)\b/.test(named.split(' ').reduce((left, word) => left.replace(word, ' '), text)) && /\b(?:is|does|has|have|contain\w*|hai|any|which|kaun\w*|mein|me)\b/.test(text) && pointsAt) return about(null, { with: ['nonveg'] });
  if (asking && diet && (pointsAt || either)) return about(null, { with: [diet] });
  // "Which of these are spicy?" wants to hear which, and "how spicy are these?" wants a number for each.
  const hot = /\b(?:spicy|hot|teekh[aei]|tikh[aei])\b/.test(text);
  if (asking && (hot || /\b(?:mild|halk[aei])\b/.test(text)) && /\b(?:which|any|kaun\w*|koi)\b/.test(text) && those.test(text) && !placesIn(text, 6).length && !termsIn(text).some(term => term.sort)) {
    return about(null, { with: [hot && !/\b(?:not|aren'?t|isn'?t|nahi|nahin|nai)\b/.test(text) ? 'spicy' : 'mild'] });
  }
  // Without a dish in it, this is about all the dishes on the table.
  if (either && !pointsAt && /\b(?:spicy|hot|mild|teekh[aei]|tikh[aei])\b/.test(text)) return about(null, { with: ['spicy'] });
  if (asking && /\b(?:spic(?:y|e|iness)|hot|mild|teekh[aei]|tikh[aei]|mirch\w*)\b/.test(text) && (pointsAt || /\bhow (?:spicy|hot)\b|\bkitn[ai] (?:teekh|tikh|spicy)/.test(text))) return about('spice');
  if (/\b(?:takes? (?:very |too |so )?long|how long|how much time|how many min(?:ute)?s|how soon|how fast|how quickly|delivery time|kitni der|kitna (?:time|samay|waqt)|kitne (?:minute|min))\b/.test(text) && (pointsAt || !/\b(?:order|food|delivery)\b/.test(text))) return about('minutes');
  // "It can't cost 200 or more" sets a price, and asks for none.
  if (money && !/\b(?:under|below|within|up to|less than|cheaper|any price|change)\b/.test(text) && !(amountsIn(text).some(({ field }) => field === 'total_inr') && !asking)) return about('price', null, quantity ? { count: quantity } : {});
  if (asking && (pointsAt || /^(?:how far|kitn[aie] door)\b/.test(text)) && /\bhow far\b|\bfar(?: away)?[?.! ]*$|\bkitn[aie] door\b|\bdoor hai\b/.test(text)) return about('km');
  if (asking && pointsAt && facts.some(([topic, words]) => topic === 'kitchen_rating' && words.test(text))) return about('kitchen_rating');
  if (asking && /\b(?:rating|rated|stars?|any good|good(?! (?:for|with)\b)|tasty)\b/.test(text) && pointsAt && !ofAll.test(text)) return about('rating');
  if (asking && /\b(?:which (?:kitchen|restaurant)|who (?:makes|cooks|sells)|where (?:is|does) (?:it|this|that|the .+) (?:from|come)|kahan se|kis (?:kitchen|restaurant))\b/.test(text)) return about('kitchen');
  if (/\b(?:tell me (?:more |something )?about|describe|(?:know |hear |say )?more about|details? (?:of|for|about|on)|info\w* (?:of|for|about|on)|explain|ke ba?are (?:me|mein|main)|what (?:kind|sort|type) of)\b/.test(text)) return about('everything');
  if (/^(?:what is|what's|whats) (?:the )?(?:first|second|third|fourth|fifth|sixth|last|it|this|that)\b/.test(text) || (pointsAt && /\b(?:wal[aei]|yeh?|woh?) kya (?:hai|hota)\b/.test(text))) return about('everything');
  // "Is the first one from Dosa Co 25?"
  const [kitchen, ...others] = kitchensIn(raw);
  if (kitchen && !others.length && asking && pointsAt && !dishWords(text)) return about(null, { with: [kitchen] });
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
  let text = tidy(apartFromKitchens(raw)).replace(/₹\s*[\d,.]+/g, ' ');
  // The names of allergens go, except as part of a dish: "egg biryani", "peanut chikki".
  const kept: string[] = [];
  text = text.replace(dishLike, name => { kept.push(name); return ` §${kept.length - 1} `; });
  for (const [word] of allergens) text = text.replace(word, ' ');
  text = text.replace(/§(\d+)/g, (_, i) => kept[Number(i)]!);
  return plainWords(text).split(' ').filter(word => word.length > 1 && !fillers.has(word) && !/^\d+$/.test(word)).join(' ');
}

/** The part of it that can be the name of a dish. "Chinese" and "sweet" say what kind of dish it is, except in "sweet corn". */
export function dishName(raw: string) {
  const words = dishWords(raw);
  const whole = oneName.exec(words)?.[0].split(' ') ?? [];
  return words.split(' ').filter(word => whole.includes(word) || (inName(word) && listed(word)?.is !== 'cuisine')).join(' ');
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
  const names = dishName(text).split(' ');
  // "Is it fried?" points with its first word, and "the fried one" with its second.
  const silent = it.test(text) || those.test(text) ? quietIn(raw) : [];
  const words = dishWords(text).split(' ').filter(word => word.length > 2 && !silent.includes(word) && (names.includes(word) || visible.some(dish => plainWords(dish.dish_name).split(' ').includes(word))));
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

/** Hours, distance and so on belong to the kitchen, whatever it cooks. */
export const ofKitchen = ({ about }: Pick<Inquiry, 'about'>) => about.length > 0 && about.every(topic => ['hours', 'km', 'kitchen_rating', 'price_band'].includes(topic));
/** Only the name or the place of a dish, as an answer to "Which dish do you mean?". */
export const onlyPoints = (raw: string) => {
  const text = tidy(raw).replace(/[.!]+$/, '');
  return text.split(' ').length <= 6 && !/\b(?:add|order|show|find|remove|delete|cancel|make|set|search|under|within|yes|no|dikhao|hata\w*|checkout|review|(?:de )?do$|dena|dedo|dijiye|lelo|chahiye)\b|\d{2,}/.test(text) && (placesIn(text, 6).length > 0 || !!dishWords(text));
};

/** The parts of a message that could each be a request: "remove the rice", "make the naan two". */
export const partsOf = (raw: string) => tidy(raw).replace(/[.!]+$/, '').split(/\s*(?:[,;.!]|\b(?:and then|and also|aur phir|and|then|phir|aur(?= (?!(?:ek|do|teen|chaa?r|paa?nch|\d+|chahiye|dikha\w*|zyada|kuch|bhi|de|dena|daal\w*|add|la\w*)\b))|plus|also)\b)\s*/).filter(part => part.trim());
