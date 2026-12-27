import { plainWords } from '../names.ts';
import { has, inOrder, type Facts, type Field } from '../wants.ts';
import { short } from '../why.ts';
import { besideIn } from './beside.ts';
import { hourIn, numbersIn, termsIn, withoutKitchens } from './heard.ts';
import { kitchensIn } from './kitchens.ts';
import { hinglish } from './language.ts';
import { amountsIn } from './measure.ts';
import type { Change } from './plan.ts';
import { count, dishName, it, narrows, numberIn, placesIn, pointedAt, tidy } from './read.ts';

// Reading is open, and changing is guarded. A model says what kind of change a message asks for and which dish it is about, because
// nobody can list every way to say so. Their own words can always stop it: a question, a condition, a doubt or a "don't" changes
// nothing, the number of portions has to be theirs, and a dish that they name themselves goes before the one a model has picked.

const few = '(?:ek|do|teen|char|paanch|one|two|three|four|five|[1-9])';
const verbs: Record<Exclude<Change['what'], 'review' | 'order' | 'allow'>, RegExp> = {
  add: /\b(?:add|put|take|(?:i'?d|we'?d|i would|we would) (?:like|love)|(?:i'?ll|we'?ll|i will|we will|let me|let us) try|(?:going|gonna go|hook (?:me|us) up) with|throw in|need|dena|choose|pick|include|want|select|get|give|(?:i'?ll|we'?ll|i will|we will|let (?:me|us)|can i|could i|may i|could we|can we|to) have|(?<!\b(?:my|your|the|this|that|last|previous|mera|mere|meri|an|any|new|old) )order(?! (?:from|at|by|history|status|mein|ka|ki|ke)\b)|go (?:with|for)|jod\w*|daal\w*|dalo|dal do|lena|lelo|le lo|lunga|lungi|loonga|loongi|de do|dedo|chahiye|mangwa\w*|manga\w*)\b/,
  set: /\b(?:make|change|set|increase|decrease|reduce|double|triple|twice|update|quantity|portions?|plates?|kar do|kardo|karo|kar dena|badal\w*|bana do|need|want|chahiye)\b/,
  more: new RegExp(`\\b(?:same again|more|another|extra|additional|add|plus|increase|badha\\w*|zyada)\\b|(?:^|\\s)\\+ ?\\d|\\b(?:${few}|thod[aei]) (?:plates? |portions? )?aur\\b|\\baur (?:(?:${few})\\b(?! ?(?:stars?|km|min\\w*|level|se|ya|or)\\b|\\.)|(?:chahiye|add|de|dena|dedo|dijiye|lena|lelo|daal\\w*|dal do|jod\\w*|manga\\w*|mangwa\\w*|bhej\\w*)\\b)`),
  less: /\b(?:less|fewer|reduce|decrease|remove|minus|drop|take (?:\w+ ){0,4}(?:out|off|away|back)|kam|ghata\w*|hata\w*)\b/,
  remove: /\b(?:remove|delete|drop|empty|clear|cancel|scrap|lose|ditch|kick (?:\w+ ){0,3}out|get rid of|take (?:\w+ ){0,4}(?:out|off|away|back)|(?:don'?t|do not|no longer) (?:want|need)(?!(?: (?:you|u|anyone|anybody|them|genie))? to\b)|(?<!\b(?:hata|nikaa?l|kar)n[aei] )nahi(?:n)? chahiye|hata\w*|nikaa?l\w*)\b/,
  swap: /\b(?:swap|switch|change|trade|replace|instead|exchange|in (?:its|their|that|the) place(?= of|$| please| pls)|in place of|(?<!\b(?:mann?|mood|dil|plan) )badal\w*|badle|jagah|(?:(?:hata|nikaa?l) ?(?:kar|ke)|(?:cancel|remove|delete) ?kar ?ke)(?= \S+ \S+))\b/,
  empty: /\b(?:empty|clear|remove|delete|cancel|start over|take (?:\w+ ){0,4}(?:out|off|away|back)|khaa?li|hata\w*|nikaa?l\w*|(?:don'?t|do not) (?:want|need) any\w*|kuch(?: bhi)? nahi(?:n)? chahiye)\b/,
  cancel: /\b(?:cancel|stop|radd|rok\w*|call (?:\w+ ){0,3}off|call off|abort|withdraw)\b/,
};
const whole = /\b(?:any of (?:it|them|this|that|these|those)|all|everything|cart|basket|order|bill|whole|sab\w*|poora|pura|khaa?li|empty)\b/;
/** Somebody who asks, hesitates or sets a condition hasn't told Genie to do anything. */
const unsure = /[?？]|\b(?:if|unless|stop|wait|no|not|don'?t|do not|(?:should|must|need)n'?t|never|nahi|nahin|mat|agar|kya|maybe|shayad|price|cost|how much|allergies|restrictions?|limits?|approve|confirm|cancel)\b/;
/** "I only want the North Indian ones" picks from the table. It takes one of these to put something on the order. */
export const surely = /\b(?:add|put|(?<!\b(?:my|your|the|this|that|last|previous|mera|mere|meri|an|any|new|old) )order(?! (?:from|at|by|history|status|mein|ka|ki|ke)\b)|jod\w*|daal\w*|dalo|dal do|mangwa\w*|manga\w*)\b/;
const polite = /^(?:(?:hey|hi|hello|ok(?:ay)?|please|genie)[, ]+)*(?:(?:can|could|would|will) you|can i (?:get|have|order))\s+(?:please |also |just |kindly )*(.+?)\s*\??$/;
const picks = /^(?:(?:ok(?:ay)?|yes|haan)[, ]+)?(?:the )?(?:first|second|third|fourth|fifth|sixth|last|\d(?:st|nd|rd|th))(?: one| dish| option)?$/;

/** What they tell Genie to do, without the words around it. "Can you add it?" is a request and no question. */
const plainly = (raw: string) => {
  // "Do zyada ho jayenge" says that two are too many, and asks for no more.
  const text = tidy(raw).replace(/\b(?:(?:\w+ )?(?:zyada|jyada|bahut|bohot|kaafi) (?:ho|pad|lag)\w*(?: (?:ja\w*|ga\w*|rah\w*|hai|hain))*|(?:\w+ )?(?:is|are|was|were|would be|will be) (?:\w+ )?too (?:much|many))\b/g, ' ')
    // "X cancel karke Y lagao" puts Y in the place of X.
    .replace(/\b(?:cancel|remove|delete) ?kar ?ke (?=\S+ \S+)/g, 'hata ke ').replace(/[.!]+$/, '').replace(/^(?:(?:no|nah|nope|nahi(?=,)|actually|arre|oh|never ?mind|nvm|(?:i(?:'ve)? )?changed my mind|on second thoughts?|ok(?:ay)?|so|then|and|hmm+)[, ]+)+(?=\w)/, '');
  const asked = polite.exec(text);
  const says = asked ? (/^(?:.*)can i /.test(text) ? 'get ' : '') + asked[1]! : text;
  // "Make it two, no peanuts" is a yes to two and a no to peanuts.
  return termsIn(says).filter(term => term.wants === false && !term.sort).reduce((left, { said }) => left.replace(new RegExp(`\\b(?:no|without|minus|bina|avoid(?:ing)?|(?:am|i'm) allergic to|allergic to)\\s+(?:any |all )?${said}\\w*`), ' '), says);
};
/** "I no longer need it" and "I'm not hungry any more" are reasons to cancel. "I don't want to cancel it" is none, and neither is "I don't need it cancelled". */
const reasons = /\b(?:no longer|don'?t|do not|not|never|won'?t|will not) (?:really |even )?(?:want|need|needed|required|hungry|at home|home|be home|be here|eat|have time)(?: (?:it|this|that|them|food|the food|my food|my order|the order|that order|anything))?(?: (?:any ?more|now|today|tonight|after all|at all))*(?=\s*(?:$|[,.;!]|(?:and|so|please|pls|just|then|isliye|toh)\b))|\b(?:ab )?(?:nahi|nahin) (?:chahiye|khana)(?: ab)?\b/g;
/**
 * "Less", "more", "kam", "zyada" and "aur" belong to an order only when nothing else claims them. In "less than 200", "4 or more
 * stars", "kam teekha", "sabse zyada rating" and "the rating doesn't matter any more" they say what a dish should be like.
 */
const quality = '(?:spic\\w*|hot\\w*|t[ei]+kh\\w*|mirch\\w*|masal\\w*|sweet|meeth\\w*|expensive|pricey|costly|mehng\\w*|sast\\w*|rated|ratings?|stars?|popular|famous|healthy|time|daam|paise|price|money|cost|oily|salty|filling|light|crispy|options?|choices?|dishes|kitchens?|places?|results?|ideas?|details?|info\\w*|like|level|wait\\w*|der|door|far|away)';
const described = new RegExp([
  '\\b(?:kam se kam|zyada se zyada|at (?:least|most))\\b',
  '\\b(?:more|less|fewer|greater|higher|lower|longer|shorter|later|earlier|sooner) than\\b',
  '\\bse (?:bhi |thoda )?(?:kam|zyada)\\b',
  '\\b(?:or|ya|and|aur|n) (?:(?:usse|isse) )?(?:more|less|fewer|kam|zyada)\\b',
  `\\b(?:less|more|kam|zyada|extra|fewer) ${quality}\\b`,
  `\\b${quality} (?:(?:sabse|bahut|bohot|thod[aei]|bit|a|bhi) )*(?:kam|zyada)\\b`,
  '\\b(?:any|no|once|show|show me|tell me|see|know|find) ?more\\b',
].join('|'), 'g');
/** "Want", "get", "give" and "take" may ask for a dish, or say what the dishes should be like: "the same but sooner", "I want it under 200". */
const elsewhere = /\b(?:order(?:ing)?|eat|have it|get it) (?:from|at)\b|\bto be\b|\bnone\b|\b(?:want|like|need|love) (?:it|them|these|those) (?:to be )?(?:big|large|small|hot|mild|spicy|sweet|veg\w*|vegan|jain|fast|quick\w*|cheap\w*|soon\w*|warm|cold|fresh|t[ei]+kh\w*|light)\b|\b(?:you|u|they)(?:'ve| have)?(?: got| have| sell| serve)$|\b(?:want|like|need|love) (?:(?:it|them|this|that|these|those) )?to (?!order\b|add\b|have\b|eat\b|get\b|take\b|try\b|go (?:with|for)\b|buy\b)\w+|\b(?:get|got|getting) rid of\b|\btake (?:me|us) (?:to|back)\b|\btake (?:\w+ ){0,4}(?:out|off|away|back)\b|\b(?:price|details?|info\w*|label|ingredients?|menu|reviews?|photos?|pictures?|address|number|hours|names?) (?:of|for|from|about)\b|\b(?:more|other|another|different|some|any) (?:options?|choices?|dishes|suggestions?|ideas?|results?|recommendations?|places?|kitchens?|restaurants?)\b|\bsame\b[^.;!?]*\b(?:but|with|without|from|in|only|just|par|lekin|bas)\b/;
/** "Something with dairy", "a mild dish" and "a large portion" can be many dishes, and a question takes none. */
const many = /\b(?:something|anything|nothing|kuch|koi|what|whats|which|whatever|whichever|kya|kaun\w*)\b|\b(?:a|an|some|any|your|either) (?:[\w-]+ ){0,4}?(?:dish(?:es)?|meals?|food|things?|portions?(?! of\b)|plates?(?! of\b)|ones?|place|kitchens?|restaurants?)\b|^(?:how|where|who|when|why|is|are|does|do|did|has|any|tell|show|remind|check|compare|let me see)\b|\btake (?:your time|as long|it easy)\b/;
/** Words for many dishes point at one only with "the", "that one" or "wala": "the veg one". */
const vague = (text: string) => termsIn(text).some(({ meaning, sort }) => !sort && ['mark', 'taste', 'allergen', 'size', 'cuisine'].includes(meaning!.is)) && !/\b(?:the|that|this|it|my|ones?|yahi|wahi|yeh?|woh?|wal[aei]|waal[aei])\b/.test(text);
/** "Make it street food" asks for no dish, and "the street food one" does. */
const vagueWish = (text: string) => termsIn(text).some(({ meaning, sort }) => !sort && ['mark', 'taste', 'allergen', 'size', 'cuisine'].includes(meaning!.is)) && !/\b(?:one|dish|plate|bowl|wal[aei]|waal[aei]|of the)\b/.test(text);
/** What comes after "but" is a condition: "I want these but veg". */
const butThen = /\b(?:but|par|lekin|magar)\b(?! (?:not|never|no) (?:the |that |this |any )?(?:[\w-]+ ){0,2}(?:ones?|wal\w+)\b)(?! (?:make (?:it|that) )?(?:just |only )?(?:ek|do|teen|char|one|two|three|four|five|[1-9])\b)/;
/** Whether some part of what they say takes a dish, and nothing in it looks for another one. */
const takesOne = (text: string) => !amountsIn(text).length && hourIn(text) === null && !elsewhere.test(text) && !many.test(text.replace(/\b(?:and |but )?nothing (?:else|more)\b/g, ' ')) && !vague(text) && !butThen.test(text.replace(/^\W*(?:but|par|lekin|magar)\b/, '')) &&
  text.split(/\s*[,.;!]+\s*|\s+(?:so|then|toh?)\s+/).some(part => verbs.add.test(part) && !termsIn(part).some(({ sort, said }) => sort && !/^(?:sabse|the most|most|least|best|top)\b|(?:est|best)\b/.test(said)));
/** "Drop it from my order" speaks of an order, and adds nothing. "Take the first one off and add the second" does both. */
const takesOff = /^(?!.*\b(?:add|put|instead|replace|swap)\b).*\b(?:remove|delete|drop|take (?:\w+ ){0,4}(?:out|off|away|back)|hata\w*|nikaa?l\w*)\b/;
/** "Put the best rated ones at the top" puts nothing on an order. */
const arranges = /\b(?:put|move|bring|keep|show|list|get)\b[^,.;]*\b(?:at|on|to|in) (?:the )?(?:very )?(?:top|front|start|beginning|bottom|end|order of)\b|\b(?:put|move|bring|keep|show|list)\b[^,.;]*(?<!\bthe) first$|\b(?:\w+est|(?:best|top|highest|lowest) rated|sabse \w+) (?:ones? )?(?:first|pehle|upar)\b|\border(?:ed)? (?:(?:them|these|those|it|the list|the dishes|dishes|all) )?by\b|\bside by side\b|\bnext to each other\b/;
/** "Take the spicy ones off the list" is about the dishes on the table. */
const onTheTable = /\b(?:from|off|out of|on|in) (?:the |this |that |these |your )?(?:list|table|results?|options?|screen|page|menu|choices)\b|\b(?:list|table|screen|menu) (?:mein |par )?se\b/;
/** "I don't want anything spicy", "meat nahi chahiye", "dairy wala khana nahi chahiye" and "not before 45 minutes" speak of dishes in general, and of none on the order. */
const general = (text: string) => !/\b(?:remove|delete|drop|empty|clear|cancel|scrap|get rid of|take|hata\w*|nikaa?l\w*)\b/.test(text) && (amountsIn(text).length > 0 || kitchensIn(text).length > 0 || /\b(?:any|anything|food|dishes|koi|kuch|waa?le|waa?l[ai] (?:khaa?n[ae]|cheez\w*|items|sab\w*))\b(?! ?more\b)/.test(text) || vague(text));
/** Whether their own words ask for this change. */
export function asksFor(raw: string, what: keyof typeof verbs): boolean {
  const text = plainly(raw);
  if (what === 'cancel') return verbs.cancel.test(text) && !/[?？]|\b(?:don'?t|do not|not|no|never|nahi|nahin|mat)\b/.test(text.replace(reasons, ' '));
  if (['less', 'remove', 'empty'].includes(what) && onTheTable.test(text)) return false;
  if (what === 'remove' || what === 'empty') {
    // "Isko hata do, nahi chahiye" says the same thing twice. "I don't want to remove it" and "I don't want it removed" say no.
    const left = text.replace(new RegExp(verbs[what], 'g'), ' ');
    if (what === 'remove' && general(text)) return false;
    return verbs[what].test(text) && !unsure.test(left) && !/\b(?:remov|delet|empti|clear|cancel|dropp|taken|tak(?:e|ing) )/.test(left) &&
      // "Remove that from my order" is about one dish.
      // And "everything that has dairy" isn't everything.
      (what === 'remove' || (!termsIn(text).some(term => !term.sort) && whole.test(text.replace(/\b(?:from|off|in|on|out of|of|se|mein) (?:my |the |this |that |mere )?(?:order|cart|basket|bill)\b|\b(?:order|cart|basket|bill) (?:se|mein)\b/g, ' '))));
  }
  if (unsure.test(text) || (narrows.test(text) && !surely.test(text))) return false;
  switch (what) {
    case 'add': return picks.test(text) || (!arranges.test(text) && !takesOff.test(text) && (surely.test(text) || (takesOne(text) && !termsIn(text).some(term => term.or))));
    case 'more': case 'less': return verbs[what].test(text.replace(described, ' '));
    // It takes a number: "make it two". "Make it milder" has none.
    case 'set': return verbs.set.test(text) && (countsIn(raw).length > 0 || /\b(?:quantity|number of|how many|doubl\w*|tripl\w*|twice|thrice|half|dugn\w*|dogun\w*|teen gun\w*|increase|decrease|reduce|kam|badha\w*|ghata\w*)\b/.test(text));
    case 'swap': return verbs.swap.test(text);
  }
}

/** "If you can" and "agar ho sake toh" are only polite. */
const kindly = /\b(?:if (?:you (?:can|could|don'?t mind)|(?:it'?s |that'?s |it is |that is )?(?:possible|ok(?:ay)?|fine|alright|available|there))|agar ho sake?(?: to?h?)?|ho sake? to?h?|agar (?:possible|available) (?:hai|ho)(?: to?h?)?)\b/g;
const waits = /\b(?:if|unless|agar|only when|as long as|provided|in case|maybe|may be|perhaps|shayad|should i|shall i|shall we|should we|what about|how about if|thinking (?:about|of)|not sure|wondering|wonder|would it|will it|does it|how much|how many (?:do|does|are|is)|kitn[aei] (?:ka|ke|ki|hoga|hogi|honge|lagega|lagenge)|baad mein|later on)\b/;
const wouldYou = /\b(?:can|could|would|will|may|might) (?:you|u|we|i)\b|\bmind\b|\bplease\b|\bpl[sz]\b|\b(?:sakt[aei]|dog[aei]|deng[ei]|karog[aei]|kareng[ei]|dijiyega|dijiye|kijiye)\b|\b(?:kar|de|hata|nikaa?l|daa?l|bana|badal|jod) (?:do|dena|dijiye) (?:na|kya|please|pls)\b|\bna[?？]/;
const inquires = /^(?:(?:can|could|will|would|do|does|is|are) (?:the|it|this|that|they|these|those)\b|what|whats|what's|which|how|why|when|where|who|is|are|was|were|am|does|do i|do they|do you have|did|has|have you|kya (?!aap|tum|hum|main)|kaun\w*|kitn[aei]|kab|kahan|kyo?u?n)\b/;
/** The part of a message that says no to something: "don't add it", "abhi mat hatao". */
const refuses = /\b(?:(?:don'?t|do not|never|please not|not|(?:should|must|need|would)n'?t) (?:(?:want|need|like|wish|mean|have|let|you|u|to|me|please|ever|even|just|really|go|and|try) ){0,4}(?:add|adding|put|take|remove|removing|delete|order|change|changing|make|swap|increase|reduce|touch|empty|clear|cancel)|(?:add|remove|order|change|swap|cancel|hata\w*|daa?l\w*|nikaa?l\w*|badal\w*|kar\w*) mat|mat (?:add|remove|order|change|swap|cancel|hata\w*|daa?l\w*|nikaa?l\w*|badal\w*|kar\w*|lena|dena|manga\w*))\b/;
/** Whether they ask, hesitate, set a condition or say no. Then nobody has told Genie to change anything, whatever a model makes of it. */
export function holdsBack(raw: string): boolean {
  // "Clear the order, please. Just thinking of food makes me sick." The first sentence asks, and the second only tells why.
  const sentences = tidy(raw).split(/[.!;]+(?=\s|$)/).filter(part => part.trim());
  if (sentences.length > 1 && !/[?？]/.test(raw) && !sentences.some(part => /^\s*(?:(?:but|and|so|par|lekin) )*(?:if|unless|only|agar|tabhi|wait|stop|no|not|don'?t|do not|never|mat|ruko|maybe|shayad|should|shall|or)\b/.test(part)) &&
    sentences.some(part => Object.values(verbs).some(verb => verb.test(part)) && !holdsBack(part))) return false;
  // "Yes, if you can make it two" is a yes with a condition, and "if you can, make it two" is only polite.
  if (/^\W*(?:yes|yeah|yep|yup|sure|haan|han|ji|ok(?:ay)?|theek hai|fine|go ahead|place|order|confirm)\b.*\b(?:if|unless|agar|only (?:when|after|once)|tabhi)\b/.test(tidy(raw))) return true;
  const text = tidy(raw).replace(/[.!]+$/, '').replace(kindly, ' ').replace(/^(?:(?:hey|hi|hello|ok(?:ay)?|genie|so|and|aur|acha|accha|achha|haan|yes|sorry|oh|actually|bhai|yaar)[, ]+)+/, '').replace(/\s+/g, ' ').trim();
  if (waits.test(text)) return true;
  if ((/[?？]/.test(text) || inquires.test(text)) && !wouldYou.test(text)) return true;
  // "Don't add the rice, add the naan" says no to one thing and yes to another.
  const parts = text.split(/\s*[,.;!]+\s*|\s+(?:but|lekin|par|magar|instead|balki)\s+/).filter(part => part.trim());
  return parts.some(part => refuses.test(part)) && !parts.some(part => !refuses.test(part) && Object.values(verbs).some(verb => verb.test(part)));
}

/** They look for dishes, or say what these should be like. */
const looks = /\b(?:find|show|search\w*|look(?:ing)? for|suggest\w*|recommend\w*|browse|see|dikha\w*|dhoon?d\w*|list|sort\w*|filter\w*)\b/;
/** Something in the message that a change can be about: a dish by its name or place, "it", a number of portions, or the order itself. */
const pointsAt = /\b(?:it|that|this|them|those|these|ones?|both|all|rest|other|another|last|same|is ?ko|us ?ko|ise|use|yeh?|woh?|wal[aei]|waal[aei]|dono|sab|baaki|order|cart|basket|bill|plates?|portions?|servings?)\b/;
const nth = '(?:(?:the )?(?:first|second|third|fourth|fifth|sixth|last|1st|2nd|3rd|4th|5th|6th|pehl[aei]|pahl[aei]|doosr[aei]|dusr[aei]|teesr[aei]|chauth[aei]))';
/** "Compare the first two", "1st vs 2nd", "kya farak hai" and "chinese or not" want to know something, with or without a question mark. */
const compares = new RegExp(`\\b(?:compar\\w*|vs|versus|differ\\w*|diff|fark|farak|antar|batao|bata(?:iye|na)|tell (?:me|us)|which|whch|what'?s?|better|behtar)\\b|\\bor not\\b|\\b(?:ya|ki) nahi\\b|\\b${nth} (?:one )?(?:or|ya) ${nth}|\\b(?:prices?|costs?|daam|ratings?|spice|distance|time|labels?) (?:of|for|ka|ki|ke)\\b`);
/** "One less" and "reduce it by one" count from what there is. "Reduce it to one" doesn't. */
const step = new RegExp(`\\bby ${few}\\b|\\b${few} (?:plates? |portions? |servings? )?(?:less|fewer|kam|more|extra|zyada|aur)\\b`);
/** Whether they want more or less of something, counted from what is on the order. "6 more guests are here, make the rice 5" sets the rice to five. */
export function stepOf(raw: string, count?: number): 'more' | 'less' | undefined {
  const by = step.exec(plainly(raw));
  if (!by || (count !== undefined && !(by[0].match(/\w+/g) ?? []).some(word => numberIn(word) === count))) return undefined;
  const [more, less] = [asksFor(raw, 'more'), asksFor(raw, 'less')];
  return more === less ? undefined : more ? 'more' : 'less';
}
/** Whether they only want to compare. "Compare the first two" changes nothing, whatever a model hears in it. */
export const onlyCompares = (raw: string): boolean => compares.test(plainly(raw)) && !(['add', 'swap', 'set', 'more', 'less'] as const).some(what => asksFor(raw, what));
/** Everything on the order at once: "bin the lot", "start from scratch". */
export const everyDish = /\b(?:lot|scratch|whole|entire|everything|all|nothing|none|sab\w*|poora|pura|khaa?li|empty|clear)\b/;
/**
 * Whether their words tell Genie to change something. A model may say what kind of change it is, in whatever way they have put it.
 * But the message has to be about a dish or the order, and a search, a limit, an opinion or a question changes nothing.
 */
export function tells(raw: string, what: keyof typeof verbs, points: boolean): boolean {
  if (asksFor(raw, what)) return true;
  if (what === 'cancel' || holdsBack(raw)) return false;
  const text = plainly(raw);
  // They ask for the very thing that a model didn't hear.
  if (compares.test(text) || (['add', 'swap', 'set', 'more', 'less'].includes(what) && asksFor(raw, 'cancel') && !asksFor(raw, 'swap'))) return false;
  if (['add', 'swap'].includes(what) && butThen.test(text)) return false;
  const terms = termsIn(text);
  // "Bread or rice with the first one?" asks what there is. Nobody has picked anything yet, least of all the first one.
  if (what === 'add' && (terms.some(term => term.or) || besideIn(raw))) return false;
  // "Make it street food", "the same, but not from there" and "it doesn't have to be veg" say what a dish should be like.
  const names = terms.some(term => term.meaning?.is === 'name' && term.wants !== false);
  if (/\b(?:doesn'?t|don'?t|need ?n'?t) (?:have|need) to\b|\bas \w+ as\b|\b(?:it|they|these|those|food) can (?:also )?be\b/.test(text) || (!names && kitchensIn(raw).length > 0 && ['add', 'swap'].includes(what) && /\b(?:not|except|but|without|leave|out of|alawa|nahi|nahin)\b/.test(text))) return false;
  if (!names && ['add', 'swap'].includes(what) && vagueWish(text)) return false;
  if (looks.test(text) || arranges.test(text) || narrows.test(text) || onTheTable.test(text) || (['remove', 'less', 'empty'].includes(what) && general(text) && !(what === 'less' && points))) return false;
  // "4 or more stars" says what a dish should be like, whichever dish it is about.
  if (/\b(?:stars?|rating|rated|sitare)\b/.test(text) && !names) return false;
  // "Under 200" does too. "The 200 rupee one" is a dish.
  if ((amountsIn(text).length || hourIn(text) !== null) && !points) return false;
  // "The same but sooner" looks for another one.
  if (!['add', 'swap'].includes(what) && (termsIn(text).some(term => term.sort) && !points || /\b(?:something|anything|kuch|koi)\b/.test(text))) return false;
  return points || pointsAt.test(text) || countsIn(raw).length > 0 || placesIn(text, 6).length > 0 || termsIn(text).some(term => term.meaning?.is === 'name');
}

const kinds = ['swap', 'remove', 'less', 'more', 'set', 'add', 'empty'] as const;
/** What a message still asks for when only its first part is done: "pehli wali hata do aur doosri do kar do". Undefined when a model has everything already. */
export function secondPart(parts: string[], what: Change['what'], here: (words: string) => boolean): string | undefined {
  if (parts.length < 2 || !['add', 'set', 'more', 'less', 'remove'].includes(what)) return undefined;
  const asksOwn = (part: string) => kinds.find(kind => asksFor(part, kind));
  // "Please" and "thanks" ask for nothing.
  const names = (part: string) => termsIn(part).length > 0 || placesIn(tidy(part), 6).length > 0;
  // Neither does "I'm so hungry", in front of what they want.
  const [first = '', ...said] = parts.slice(Math.max(0, parts.findIndex(part => names(part) || asksOwn(part))));
  // "I would like it, so put it in" says the same thing twice.
  const again = (part: string) => asksOwn(part) === what && !names(part) && !countsIn(part).length;
  // "Add the manchurian, two plates" says how many.
  const others = said.filter(part => (names(part) || asksOwn(part)) && !again(part) && onlyCount(part) === undefined);
  if (!asksOwn(first) || !others.length) return undefined;
  // "Remove the rice and the naan" says the verb once, and it holds for both.
  const verb = { add: 'add', remove: 'remove', less: '', set: '', more: '' }[what as 'add'];
  const left = others.flatMap(part => (holdsBack(part) || keepsIt.test(tidy(part)) ? [] : asksOwn(part) && (here(part) || it.test(part) || countsIn(part).length) ? [part] : verb && names(part) && here(part) && plainWords(part).split(' ').length <= 5 ? [`${verb} ${part}`] : []));
  return left.length === others.length ? left.join(' and ') : undefined;
}

/** "And leave the rice", "sirf chawal rehne do": that stays where it is. */
export const keepsIt = /\b(?:rehne (?:do|dena|de)|rakho|rakhna|rakhiye|rakh lo|keep|leave|stays?)\b/;
/** "Tell them to pack it in steel boxes" is for the kitchen, and changes nothing on the order. */
export const forTheKitchen = /^(?:(?:and|also|aur|please|then) )*(?:(?:tell|ask|let) (?:them|the (?:\w+ )?(?:kitchen|cook|chef|restaurant|rider|driver|guy|boy|staff))\b|(?:unko|unhe|unse|kitchen ko|chef ko|rider ko) (?:bol|keh|bata))/;
const doings = ['add', 'swap', 'set', 'more', 'less', 'remove', 'empty', 'cancel'] as const;
/** A later part of a message: whether it asks for a change of its own. "Ravi bailed on us" only says why. */
export function changesMore(raw: string): boolean {
  const text = tidy(raw);
  if (forTheKitchen.test(text)) return false;
  return doings.some(kind => asksFor(raw, kind)) || termsIn(raw).some(term => term.meaning?.is === 'name') || placesIn(text, 6).length > 0 || countsIn(raw).length > 0;
}

const more: Record<string, number> = { couple: 2, pair: 2, both: 2, dono: 2, eleven: 11, twelve: 12, dozen: 12, fifteen: 15, twenty: 20 };
/** How many portions they say. Prices, minutes, hours, houses and places on the table are other numbers. */
export function countsIn(raw: string): number[] {
  // "From Masala Kitchen 17" is where it comes from, and nobody wants 17 of it. "Something under 200" is a price.
  const text = tidy(withoutKitchens(raw)).replace(/(?<=\d),(?=\d{3}\b)/g, '')
    // "Vada pav x4", "4x", "4 pcs".
    .replace(/(?<=^|\s)[x×*] ?(\d{1,2})\b/g, '$1').replace(/\b(\d{1,2}) ?(?:[x×]|pcs?|nos|pieces?)(?=$|[\s,.!])/g, '$1')
    .replace(/\b(?:at |by |around )?\d{1,2}(?::\d\d)?\s*(?:am|pm|baje|bje|o'?clock)\b|\b\d{1,2}:\d\d\b|\b\d+\s*(?:%|percent\b|hours?\b|hrs?\b|ghant\w*)/g, ' ')
    .replace(/\b(?:spicy?|spice|mirch|level|rated|rating|flat|floor|house|door|room|apartment|block|sector|table|street|lane|gate|tower|phone|pin)(?: (?:level|of|no\.?|number|is))*\s*\d+(?:\.\d+)?/g, ' ')
    .replace(/\b(?:the|wo|woh|yeh?) \d{2,} (?:one|wal[aei])\b|\b(?:for|at|costs?|costing)\s+(?:[5-9]\d|\d{3,})\b(?!\s*(?:people|persons?|portions?|plates?|servings?))/g, ' ')
    .replace(/\b\d+\.\d+/g, ' ')
    .replace(/\b(?:under|below|less than|cheaper than|up ?to|at most|within|over|above|max(?:imum)?(?: of)?|budget(?: of| is)?)\s*(?:₹|rs\.?|inr)?\s*[\d,.]+|\b[\d,.]+\s*(?:ke andar|se kam|se neeche|tak)\b/g, ' ').replace(/(?:₹|\brs\.?|\binr)\s*[\d,.]+|\b[\d,.]+\s*(?:rs|rupees?|rupaye|min\w*|km|stars?)\b/g, ' ').replace(/(?:\b(?:option|choice|number|no\.?|item|dish|line)\s*#?\s*|#)\d+/g, ' ')
    // "One of these two" speaks of dishes, and of no two portions.
    // "Number two" is a place.
    .replace(/\b(?:number|option|choice|item|dish) (?:one|two|three|four|five|six)\b(?! (?:portions?|plates?|servings?|of))/g, ' ')
    .replace(/\b(?:these|those|the|of|in|inn|un|yeh?|woh?) (?:two|three|four|five|six|do|teen|chaa?r|[2-6])\b(?! (?:portions?|plates?|servings?))|\b(?:inn?|unn?) dono\b/g, ' ')
    // "Kar do", "pehla wala do" and "do you have" are no two, and neither is "give me the second one" a one.
    .replace(/(?<=\S )do(?=(?: (?:please|pls|na|yaar|bhai|ji|abhi))*\s*(?:$|[,.;!?]))/g, ' ')
    .replace(/\bdo (?=you|we|i|they|it|not|the|these|those|this|that|any)\b/g, ' ')
    // "Let's do dosa" and "I'll do the first" are English, and so is "what do people like?"
    .replace(/\b(?:let'?s|let us|(?:i|we)'?ll|gonna|going to) do\b/g, ' ')
    .replace(/\b(?:what|how|why|where|when|who|which)\b[^,.;!?]*?\bdo\b/g, left => (hinglish(raw) ? left : ' '))
    .replace(/\b(kar|de|daal|dal|hata|bana|laga|dikha|mangwa|manga|badha|ghata|nikaal|nikal|jod|bata|rakh|badal) do\b/g, '$1').replace(/\b(the|this|that|first|second|third|fourth|fifth|sixth|last|which|other|another|\w+(?:est|y)) one\b/g, '$1');
  // "250 ke neeche" and "4 ya zyada teekhi" are limits, whatever stands around them.
  const [said, limits] = [numbersIn(withoutKitchens(raw)), amountsIn(raw).map(({ n }) => n)];
  const isLimit = (n: number) => limits.includes(n) && said.filter(other => other === n).length <= limits.filter(other => other === n).length;
  return [...new Set([...text.matchAll(new RegExp(`\\b${count}\\b`, 'g'))].map(match => numberIn(match[1]!)).concat(text.split(/\W+/).flatMap(word => more[word] ?? [])).filter(n => n > 0 && !isLimit(n)))];
}

/** "3", "make it two", "teen plate please": a number of portions and nothing else. */
export function onlyCount(raw: string): number | undefined {
  const text = tidy(raw).replace(/[.!]+$/, '');
  const [n, ...others] = countsIn(text);
  const rest = plainWords(text.replace(new RegExp(`\\b${count}\\b`, 'g'), ' ')).split(' ').filter(Boolean);
  return n && !others.length && !/\b(?:both|dono)\b/.test(text) && rest.every(word => aroundCount.has(word)) ? n : undefined;
}
const aroundCount = new Set(('a make it that them this these those of portion portions plate plates serving servings piece pieces please pls just only i want need will have take the then ok okay yes kar de do dena dijiye chahiye bas sirf ' +
  'karo kardo hi ji haan would like id ill lets let s ll d go with for me us total in more').split(' '));

const everything = '(?:everything|every ?one|all|anything|(?:all )?(?:the )?(?:rest|others?|other (?:ones?|dish(?:es)?|items?|things?|stuff|food))|(?:all|every) (?:the )?(?:dish(?:es)?|items?|things?|food|stuff))(?: of (?:it|them|those|these|this|that))?(?: else)?(?: (?:on|in|from|off) (?:my |the |this )?(?:order|cart|basket|bill))?';
const away = `(?:(?:remove|delete|drop|clear|cancel|scrap|empty|lose|ditch|get rid of|(?:take|throw|kick|cut) (?:out|off|away)) ${everything}|(?:take|throw|kick|cut) ${everything} (?:out|off|away)|(?:clear|empty) (?:out )?(?:my |the |this )?(?:order|cart|basket|bill))(?: (?:from|off) (?:my |the |this )?(?:order|cart|basket|bill))?`;
const allElse = '(?:baaki|baki|sab(?:hi)?|dusr[aei]|doosr[aei]|saar[aei])(?: (?:sab|kuch|bhi|dish(?:es)?|cheez\\w*|wal[aei]))*';
const goes = '(?:hata\\w*|nikaa?l\\w*|remove|delete|cancel|clear|drop)';
const remains = '(?:rakho|rakhna|rakhiye|rakh (?:do|lo|dena|dijiye)|rehne (?:do|dena|dijiye)|rahne (?:do|dena)|chh?od (?:do|dena)|chh?odna)';
const stays = [
  `\\b${away},? (?:except|but|other than|besides|apart from|aside from|excluding|bar|save|minus)(?: for| from)?(?: only| just| keep| leave)* (.+)$`,
  `\\b${away}[,;. ]+(?:(?:and|but|then|just|only) )*(?:keep|leave)(?: only| just)? (.+)$`,
  `\\b(?:keep|leave)(?: me)?(?: only| just)? (.+?)(?:[,;.]+| and| but| then)+ (?:please )?${away}`,
  '^(?:please )?(?:(?:i )?(?:only|just) (?:want to |need to )?keep|(?:i )?(?:want to )?keep (?:only|just)|leave (?:only|just)) (.+)$',
  '^(?:please )?(?:i )?(?:only|just) want (.+) (?:on|in) (?:my |the )?(?:order|cart|basket|bill)$',
  '\\b(?:remove|delete|drop|clear|scrap|lose|ditch|get rid of|(?:take|throw|kick|cut) (?:out|off|away)) (?:everything|anything|all|whatever|(?:all |any )?(?:the )?(?:ones|dishes|items|things|food))(?: (?:on|in|from|off) (?:my |the )?(?:order|cart|basket|bill))? (?:(?:that|which)(?:\'s| is|\'re| are)? not|(?:that|which) (?:isn\'?t|aren\'?t)|without|(?:that|which) (?:has|have) no|(?:that|which) (?:doesn\'?t|don\'?t|does not|do not) (?:have|contain|include))(?: any| an?)? (.+)$',
  `^(.+?) (?:ko )?(?:(?:ke|k) (?:alawa|siwa\\w*|ila[wv]a)|chh?od ?(?:ke|kar)|chh?odkar) ${allElse}\\b.*${goes}`,
  `^(?:(?:bas|sirf|only) )?(.+?) (?:ko )?(?:hi )?${remains}[,;. ]+(?:(?:aur|and|toh) )?${allElse}\\b.*${goes}`,
  `\\b${allElse} (?:ko )?${goes}(?: (?:do|dena|dijiye|karo|kar do))?[,;. ]+(?:(?:aur|and|bas|sirf|only) )*(.+?) (?:ko )?(?:hi )?${remains}`,
  `^(?:bas|sirf|only) (.+?) (?:ko )?(?:hi )?${remains}$`,
].map(words => new RegExp(words));
/** "Remove the paneer, but keep the rice" takes only the paneer off. */
export const withoutKept = (raw: string) => tidy(raw).replace(/[.!]+$/, '')
  .replace(/^(?:please )?(?:keep|leave) (?!out\b|off\b).+?(?:[,;.]+| and| but| then)+ (?=(?:please )?(?:remove|delete|drop|take|get rid|lose|scrap|cancel)\b)/, '')
  .replace(/(?:[,;.]+| and| but| just)+ (?:please )?(?:just |only )?(?:keep|leave) (?!out\b|off\b).+$/, '');
/** "Remove everything except the rice", "keep only the rice" and "rice ke alawa sab hata do": their words for what stays on the order. */
export function staying(raw: string): string | null {
  const text = tidy(raw).replace(/[.!]+$/, '').replace(/,? (?:please|pls|plz|thanks)$/, '');
  if (/[?？]/.test(text)) return null;
  for (const words of stays) { const kept = words.exec(text)?.[1]?.replace(/ (?:on|in|from) (?:my |the )?(?:order|cart|basket|bill)$/, '').trim(); if (kept) return kept; }
  return null;
}

/** What comes stands before what goes. */
const turned = (match: RegExpMatchArray | null) => (match ? [match[0], match[2] ?? 'it', match[1]!] as const : null);
/** Any other dish, and nothing about which. */
const another = /^(?:(?:i|we|want|need|would|like|have|get|give|me|us|to|please|show|an?|the|some|any|just|kuch|koi|ek) )*(?:(?:different|other|another|new|doosr[aei]|dusr[aei]|alag|aur)(?: (?:one|ones|dish|dishes|thing|item|food|meal|option|wal[aei]|cheez|dikhao|do))*|(?:something|anything) (?:else|different|new))(?: (?:please|pls|then))?$/;
/** "Kuch halka" in the place of a hot curry is a milder dish. */
export const milder = (words: string) => words.replace(/\bhalk[aei]\b(?! (?:sa |si |se )?(?:teekh|tikh|spicy|mirch))/gi, 'kam teekha');
/** What goes and what comes when they swap: "the dosa" and "something milder". Null when the words don't have two sides. */
export function sides(raw: string): { out: string; wanted: string } | null {
  for (const part of tidy(raw).split(/[,;.!?]/)) {
    const text = part.trim();
    if (!verbs.swap.test(text) && !/\S (?:cancel|remove|delete) ?kar ?ke \S/.test(text)) continue;
    const [, out, wanted] = text.match(/\b(?:swap|replace|exchange|switch|change|trade)\s+(?:out )?(?!(?:for|with|to|by)\b)(.+?)\s+(?:for|with|to|by)\s+(.+)$/) ?? text.match(/^(is|us|in|un)(?:ki|ke) (?:jagah|badle)\s+(.+)$/) ?? text.match(/^(.+?)\s+(?:ki|ke) (?:jagah|badle)\s+(.+)$/) ??
      // "Switch to a less spicy dish", and "make it something milder"
      turned(text.match(/\b(?:switch|change|swap) (?:for|to) ((?:an? |some)\w*.*)$/)) ??
      // "Show me something cheaper to replace it", "something quicker in its place"
      turned(text.match(/^(.+?) (?:to (?:replace|swap)|in (?:the )?place of) (it|this|that|them|these|(?:the|my) [\w ]+?)(?: with)?(?: please| pls)?$/)) ?? turned(text.match(/^(.+?) in (?:its|their|that|this)(?: one'?s)? place(?: please| pls)?$/)) ?? text.match(/^(?:(?:please|pls|no|ok|okay|actually|hmm) )*instead of (it|this|that|them|these|the [\w ]+?|my [\w ]+?) (?:(?:please|pls|can|could|may|i|we|you|would|'d|will|like|want|prefer|rather|need|have|get|give|show|find|bring|me|us|to)\s+)*(.+)$/) ??
      // "I'd rather have something mild instead", "something cheaper instead of it"
      turned(text.match(/^(?:(?:please|pls|no|ok|okay|actually|hmm|can|could|may|i|we|you|would|'d|i'd|we'd|will|like|want|prefer|rather|need|have|get|give|show|find|bring|me|us|to) )*(.+?) instead(?: of (it|this|that|them|these|the [\w ]+|my [\w ]+))?(?: please| pls)?$/)) ?? text.match(/^(.+?)\s+(?:(?:hata|nikaa?l|chh?od|badal) ?(?:kar|ke)|(?:cancel|remove|delete) ?kar(?: ?ke)?)\s+(.+)$/) ?? [];
    // "A different dish instead, something cheaper" says in its second part what for.
    const others = out && wanted && another.test(wanted) ? tidy(raw).replace(part, ' ').replace(/^[\s,;.!?]+/, '') : '';
    if (out && wanted) return { out, wanted: milder(termsIn(others).length ? others : wanted) };
  }
  const [, made] = /^(?:(?:please|pls|no|ok|okay|actually|hmm|can|could|you|just)[, ]+)*make (?:it|that|this) ((?:something|an?) .+)$/.exec(tidy(raw).replace(/[.!]+$/, '')) ?? [];
  if (made && termsIn(made).some(term => term.sort || ['taste', 'mark', 'cuisine', 'name'].includes(term.meaning?.is ?? ''))) return { out: 'it', wanted: made };
  // "Swap it. I'd like something milder" and "ise badal do, thoda aur teekha" say it in two sentences. So does "remove it, I'd rather have a dosa".
  const parts = tidy(raw).split(/\s*[,;.!]\s*/).filter(Boolean);
  const rather = parts.some(part => /\b(?:rather|prefer|instead)\b/.test(part));
  const [it, ...others] = parts.filter(part => onlySwaps.test(part) || (rather && onlyTakesOff.test(part)));
  const left = parts.filter(part => part !== it).join(', ');
  return it && !others.length && termsIn(left).some(term => term.wants !== false) ? { out: onlyTakesOff.exec(it)?.slice(1).find(Boolean) ?? 'it', wanted: left } : null;
}
/** Whether they ask for a swap that has both of its sides. "Swap it for something not spicy" has a no in it, and still does. */
export const asksToSwap = (raw: string) => termsIn(sides(raw)?.wanted ?? '').length > 0 && !/\b(?:don'?t|do not|never|mat|nahi)\b[^,.;]*\b(?:swap|replace|change|exchange|switch|trade|badal\w*)\b|\bbadal\w* (?:mat|nahi)\b/.test(tidy(raw));
/** "Remove it", "take the salad off". */
const onlyTakesOff = /^(?:(?:please|pls|ok|okay|actually|no|hmm|so|and|then|just) )*(?:(?:remove|delete|drop|cancel|scrap|skip|forget|lose) (it|this|that|them|(?:the|my) [\w ]+)|take (it|this|that|(?:the|my) [\w ]+) (?:off|out|away)|(is[ek]o?|usko|use|yeh?) (?:hata|nikaa?l|chh?od)\w*(?: (?:do|dijiye|karo|kar do|dena))?)(?: (?:please|pls|then|now))?$/;
/** "Swap it", and nothing about what for. */
const onlySwaps = /^(?:(?:please|pls|ok|okay|actually|no|hmm|so|and|then|just) )*(?:(?:swap|replace|change|exchange|switch) (?:it|this|that|them)(?: out)?|(?:is[ek]o?|usko|use|yeh?|isse) (?:badal|badl|change|swap|replace)\w*(?: (?:do|dijiye|karo|kar do|dena))?)(?: (?:please|pls|then|now))?$/;

const size = '(?:regular|large|combo|special|bad[aei]|chh?ot[aei]|big|bigger|small|smaller)';
const inSize = new RegExp(`\\b(?:in|as)(?: an?| the)? ${size}\\b|\\b${size}(?: size| portion| plate)? (?:mein|me|main)\\b|\\b(?:make|get|have|want|give me|kar do) (?:it|that|this|them)(?: an?| the)? ${size}\\b`);
/** "Can I get that in large?" asks for another size of something, and names no dish. Whoever says this hasn't picked one yet. */
export const otherSize = (raw: string): string | undefined => {
  const terms = termsIn(raw);
  return inSize.test(tidy(raw)) && !terms.some(term => term.meaning?.is === 'name') ? terms.find(term => term.meaning?.is === 'size')?.said : undefined;
};

export type Row = Pick<Facts, 'dish_name' | 'allergens' | 'veg_type' | 'jain_friendly'> & { dish_id: string; price_inr?: number } & Partial<Record<Field, number>>;
/** What tells dishes apart: their names, and the price as well when a kitchen has two of the same name. */
export const namesOf = (rows: { dish_name: string; price_inr?: number }[]) => rows.map(({ dish_name, price_inr }) => (
  rows.filter(other => short(other.dish_name) === short(dish_name)).length > 1 ? `${short(dish_name)} for ₹${price_inr}` : short(dish_name)));
/** They would rather leave the order as it is. */
export const leavesIt = (raw: string) => /^(?:(?:no|nope|nah|nahi|nahin|oh|umm?|hmm+|actually|sorry|ok(?:ay)?|just)[, ]+)*(?:neither|none|nothing|not any|no one|leave|keep|forget|never ?mind|don'?t|do not|(?:koi|kuch|dono|sab) (?:bhi )?(?:nahi|nahin|rakho|rehne do)|rehne do|chh?odo|mat (?:karo|hatao))(?:[, ]+(?:it|them|that|these|those|both|all|everything|my|the|order|of|one|two|as|is|are|it's|they|they're|alone|be|there|on|change|touch|remove|do|anything|please|pls|thanks|now|then|either|hatao|karo|do|hai|rehne|bhi))*$/
  .test(tidy(raw).replace(/[.!]+$/, ''));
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
  /** "The spicy one", and none of them is. */
  none?: true;
};
/** "I don't want the spicy one" and "spicy wala nahi chahiye" say no to a dish, and not to the spice in it. */
const noThanks = /\b(?:(?:i|we) )?(?:(?:don'?t|do not|no longer|never) (?:really )?(?:want|need|like|have)|(?:nahi|nahin|nai) (?:chahiye|lena|khana|mangta|karna)|(?:hata|nikaa?l)(?: ?(?:do|dijiye|dena|de|kar|ke|o|na))?|remove|delete|drop|hide|skip|ditch|omit|scrap|lose|cancel|get(?:ting)? rid of|(?:take|leave|cut) (?:out|off|away))\b/g;
/** "Take the spicy one off" */
const takeOff = /\b(?:take|leave|cut) (?!out\b|off\b|away\b)((?:[\w'-]+ ){1,5}?)(?:out|off|away)\b/g;
/** A dish by its price, and not a limit: "the ₹341 one", "286 wala". */
const byPrice = /(?<!\b(?:under|below|over|above|than|within|to|max|around) (?:₹|rs\.? ?)?)(?<![\d₹])(?:₹|rs\.? ?)?\b(\d{2,4}) ?(?:rs|rupees?|rupaye|bucks)? ?(?:ones?|wal[aei]|waal[aei])\b/;
/** Which of these dishes they mean, by its place, its name or what they say about it: "the second", "the paneer one", "the cheapest". */
export function which<T extends Row>(raw: string, rows: T[], near: { open?: string; focus?: string } = {}): Which<T> {
  const text = tidy(raw).replace(takeOff, '$1').replace(noThanks, ' ').replace(/\s+/g, ' ').trim();
  const found = pointedAt<T>(text, { choices: rows, lines: [], ...near });
  const apart = (some: T[]) => [...new Map(some.map(row => [row.dish_id, row])).values()];
  const result = (some: T[]): Which<T> => { const all = apart(some); return all.length === 1 ? { one: all[0]!, among: [] } : { among: all }; };
  if (found.by === 'place') return result(found.dishes);
  if (found.by === 'nowhere') return { among: [], nowhere: true };
  // "The ₹341 one", "286 wala" and "the bowl for 218" say which dish it is by its price.
  const price = Number(byPrice.exec(text)?.[1] ?? (found.by === 'name' ? /\b(?:for|at) (?:₹|rs\.? ?)?(\d{2,4})\b(?! ?(?:min|km|people|log))/.exec(text)?.[1] : undefined));
  const costing = price ? (found.by === 'name' ? found.dishes : rows).filter(row => row.total_inr === price || row.price_inr === price) : [];
  if (costing.length) return result(costing);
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
    // "The one with dairy" is a question when all of them have it.
    if (left.length && (left.length < rows.length || (/\b(?:one|wal[aei])\b/.test(text) && !it.test(text)))) return result(left);
    if (!left.length) return { among: [], none: true };
  }
  return result(found.dishes);
}

const aroundName = new Set(('the a an one ones dish dishes order line item number please pls plz i mean meant want need chahiye mujhe it its is was no that this these those thats then so now maybe think guess yes yeah haan han ok okay na ji wala wali wale waala waali waale ka ki ke ko ' +
  'ho hai hi toh to sorry just only of with without from my on portion portions plate plates remove delete drop take get rid off out away hata hatao hatado do dena de dijiye nikal nikaal nikalo nikaalo first second third fourth fifth sixth last ' +
  '1st 2nd 3rd 4th 5th 6th 1 2 3 4 5 6 two three four pehla pehli pehle pahla pahli pahle doosra doosri doosre dusra dusri dusre teesra teesri teesre chautha chauthi chauthe aakhri both dono all').split(' '));
const allOfThem = /^(?:(?:no|yes|haan|ok(?:ay)?)[, ]+)?(?:(?:remove |take |delete )?(?:both|all|all of (?:it|them|these|those)|both of (?:them|these|those)|both dishes|everything|each(?: of them)?|dono|dono hi|sab|sabhi|teeno)(?: (?:off|out|hata do|hatao|please|pls))*)$/;
/** The dishes on their order that they name after "Which one do you mean?". With `every` they mean each of these, and otherwise one of them. Null when they talk about something else. */
export function amongThese<T extends Row>(raw: string, rows: T[]): { these: T[]; every?: boolean } | null {
  const text = tidy(raw).replace(/[.!]+$/, '').replace(/^(?:(?:no|nope|nahi|sorry|yes|haan?|ok(?:ay)?|oh|umm?|hmm+)(?:[,.]+ | (?=(?:the|that|this|i|it|remove|take|first|second|third|last|both|all|dono|sab)\b)))+/, '');
  if (/[?？]/.test(text) || /^(?:is|are|does|do|did|can|could|what|which|how|why|when|where)\b/.test(text)) return null;
  if (allOfThem.test(text)) return { these: rows, every: true };
  const parts = text.split(/\s*(?:[,&]|\b(?:and|aur|plus)\b)\s*/).filter(Boolean);
  if (parts.length > 1) {
    const each = parts.map(part => amongThese(part, rows)?.these ?? []);
    return each.every(these => these.length === 1) ? { these: [...new Set(each.flat())], every: true } : null;
  }
  // "No dairy" is a wish of its own, and "the one with no dairy" points at a dish.
  if (/^(?:no|not|without|bina|nahi|nahin)\b/.test(text) && !/\b(?:ones?|wal[aei]|waal[aei]|dish)\b/.test(text)) return null;
  // Two of the same name differ in their price.
  const price = /^(?:the |rs\.? ?|₹ ?)*(\d{2,4})(?: (?:one|wal[aei]|waal[aei]|rupees?|rs))*$/.exec(text)?.[1];
  const costing = rows.filter(row => String(row.price_inr) === price);
  if (costing.length === 1) return { these: costing };
  const said = new Set([...namesOf(rows), ...rows.map(row => row.dish_name), ...termsIn(text).map(term => term.said)].flatMap(words => plainWords(words).split(' ')));
  if (!plainWords(text).split(' ').every(word => said.has(word) || aroundName.has(word))) return null;
  // The whole name is that dish, also when a longer one has it in it.
  const names = namesOf(rows);
  const exact = rows.filter((row, i) => [names[i]!, row.dish_name].some(name => plainWords(name) === plainWords(text)));
  if (exact.length === 1) return { these: exact };
  const { one, among } = which(text, rows);
  return one ? { these: [one] } : among.length ? { these: among } : null;
}
