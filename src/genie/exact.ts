import { inName, isDish, isDrink } from '../close.ts';
import { goesBy, onTheMenu, plainWords } from '../names.ts';
import { isKitchen, listed, meaningOf, sameKitchen, type Sort } from '../wants.ts';
import { partName } from './baskets.ts';
import { asksFor, countsIn, holdsBack, surely, which, type Which, asksToSwap, sides } from './change.ts';
import { plus } from './check.ts';
import { allergic, allergiesIn, anyKitchen, eats, kitchenWishes, lettingGo, minutesIn, priceIn, termsIn, unlabelled, withoutKitchens, type Term } from './heard.ts';
import { kitchensIn } from './kitchens.ts';
import type { Inquiry } from './look.ts';
import { forMine, type LetGo } from './let-go.ts';
import type { Change, Find, Plan } from './plan.ts';
import { dishWords, hasSpareNumber, it, labelsIn, numberIn, ofKitchen, onlyPoints, partsOf, placesIn, questionIn, tidy, withoutHelp, count, narrows } from './read.ts';
import { elsewhere, isQuality } from '../silent.ts';
import { besideIn, type Beside } from './beside.ts';
import { thanIt, type Than } from './than.ts';
import { besides, someKitchen, tooMuch, topicOf, unhappy, whyShut, whySo, withTheirName, type Topic } from './service.ts';
import type { Choice, Option, State } from './store.ts';
import { anyOfThem, ofBefore, unclear } from './usual.ts';

// What needs no model: buttons, exact commands, the name of a dish or a kitchen, an allergy, and any question about a label.
// Everything here is certain from the whole message. A word that isn't accounted for makes it a matter for the model.

/** What someone wants to change, when the words leave no doubt. */
export type Sure =
  /** Yes to what Genie has just offered. Never to an order. */
  | { does: 'agree' }
  /** "Show cheaper ones", when a dish costs more than they wanted to pay. */
  | { does: 'cheaper' }
  | { does: 'refuse' }
  /** "Any price is fine", "no hurry", "any spice is fine". */
  | { does: 'widen'; price: boolean; minutes: boolean; taste?: boolean; stars?: boolean }
  | { does: 'anywhere' }
  /** "Eggs are fine", or only eggs and no meat. */
  | { does: 'eggs'; only: boolean }
  /** They can have it after all. */
  | { does: 'allow'; labels: string[] }
  /** They like a dish, and haven't asked for it yet. */
  | { does: 'like' }
  /** "The second one", "add it". With `named` they say which one by its name, its price or its kitchen. */
  | { does: 'choose'; quantity?: number; named?: true };

const willing = /^(?:(?:yes|yeah|yep|yup|ya|ok(?:ay)?|sure|fine|please|haan?|ji|ji haan|haan ji|theek hai|thik hai|chalega|chalegi|done|great|perfect|sounds good|go ahead|why not|bilkul|dikhao|dikha do|show me|do it|do that|kar do|badha do|raise it|raise|increase it|allow it|add it|add that|daal do|yes please|show it|show that)[\s,.!]*)+$/;
/** "Order it", "ok, order this please", "isko order kar do", and not a word about which. Once there is a bill, that is what they mean. */
const upFront = "(?:(?:ok(?:ay)?|yes|yeah|haan|ji|please|pls|so|then|now|and|great|good|fine|perfect|cool|nice|no|thanks|thank you|genie|hey|alright|sure|well|just|also|let'?s|go ahead(?: and)?|(?:can|could|will|would) (?:you|we|i)|(?:i|we)(?:'d| would)? (?:want|like|love|need) to|(?:i|we)(?:'ll| will)|toh|ab|bas|chalo),? )*";
const ordersAll = new RegExp(`^${upFront}(?:(?:order|buy|book|place)(?: me)? (?:it|this|that|these|those|them)(?: all| both)?|(?:is[ek]o?|yeh?|yahi|ye sab|in(?:ko|he)|sab(?:ko)?) (?:hi )?(?:order|book|place) (?:kar (?:do|dijiye|de|dena)|karo|kardo|karna hai|karwa do))(?: (?:now|please|pls|then|for me|right away|already|thanks|abhi|na|yaar|bhai))*[.! ]*$`);
export const meansTheBill = (raw: string) => ordersAll.test(tidy(raw).replace(/[?？]+$/, ''));
/** What they say when a dish costs more than they typed, and they want it all the same. "Add anyway" is the button for it. */
const anyway = /^(?:(?:yes|yeah|yep|yup|ok(?:ay)?|sure|fine|please|haan?|ji|theek hai|thik hai|chal(?:ega|egi|ta hai)|no (?:problem|issues?|worries)|koi (?:baat|dikkat|problem|tension|farak) (?:nahi|nahin)(?: hai| padta)?|(?:it'?s|that'?s|this is|it is|that is) (?:fine|ok(?:ay)?|alright|all right|cool|good)|go ahead|(?:let'?s )?(?:do|go with) (?:it|that)|(?:add|put|get|take) (?:it|them|that|this|those|both|all)|(?:add|daal|dal) (?:karo|kar do|kardo|do)|add|kar do|(?:do|get|have|want|take) it anyway|anyways?|any way|still|phir bhi|fir bhi|bhai|yaar|i don'?t mind|bilkul|zyada|thoda)[\s,.!]*)+$/;
/** "Show what fits", when more than the price is in the way. */
const whatFits = /^\W*(?:(?:yes|haan|ok(?:ay)?|no|nahi|please|pls|then|toh?|show|find|see|give|me|jo) )*(?:what|something that|dishes that|ones that|jo) (?:fits?|limit mein (?:hai|hain))\W*(?:please|pls|dikhao|dikha do)?\W*$/i;
/** "Show cheaper ones" is the other button. */
const cheaperOnes = /^(?:(?:yes|haan|ok(?:ay)?|no|nahi|please|pls|then|toh?|then|show|find|see|get|give|me|us|some|something|anything|kuch|koi|a|an|the|dikhao|dikha do|dhoondo|dhundo|look for|instead|bhai|yaar|aur)[\s,.!]*)*(?:cheaper|sast[aei]|less expensive|kam (?:daam|price|paise)(?: (?:ka|ki|wal[aei]))?)(?:[\s,.!]*(?:ones?|dish(?:es)?|option|options|something|kuch|koi|wal[aei]|please|pls|then|dikhao|dikha do|dhoondo|dhundo|batao|instead|bhai|yaar|toh?|hai))*[\s,.!]*$/;
const unwilling = /^(?:(?:no|nope|nah|nahi|nahin|no thanks?|no thank you|nahi chahiye|rehne do|leave it|never ?mind|dismiss|stop|mat karo)[\s,.!]*)+$/;
/** "Koi baat nahi", "koi farak nahi padta". */
const allTheSame = "(?:koi )?(?:fara?k|parwah|parvah|chinta|fikar|tension|dikkat|baat|problem|masla)(?: hi)?(?: ki baat)? (?:nahi|nahin|nai)(?: padta| hai| hain)?";
const limited = '(?: level)? (?:limit|cap|filter|restriction)';
/**
 * What somebody says about a thing that doesn't matter to them, whichever way round: "I don't mind how spicy it is", "price no bar",
 * "mirch jitni bhi ho". `noun` is the thing itself, and `how` a word for how much of it there is. "Any hot food" is a wish, so only
 * the thing itself goes with "any". `itself` is what the limit goes by: "drop the price" lifts it. Whoever says "skip the spice" or
 * "no waiting" wants the opposite. `lots` of it may be welcome: "thoda mehnga bhi chalega", "late is fine".
 */
const nevermind = (noun: string, how: string, itself: string, lots = how) => { const what = `(?:${noun}|${how})`; return [
  `(?:don'?t|do not|doesn'?t|does not) (?:really |much )?(?:mind|care|bother)(?: me| about| for)?(?: the| any| a| how| what| if| when| it| it's| is| they| are| gets| that| being)* ${what}`,
  `(?:no matter|whatever|regardless of|irrespective of)(?: how| what| the| it)* ${what}`,
  `${what}(?: (?:it|they|is|are|level|limit|se|ka|ki|ke|ko|mein|wise|now|at all|really|just|ab|toh))* (?:${allTheSame}|kuch bhi|koi bhi|jo bhi|(?:kitn|jitn|kais|jais)[aei] bhi(?: (?:ho|hua|hui|hogi|hoga|lage|lag jaye|chalega|chalegi|sahi))?|` +
    `(?:doesn'?t|does not|don'?t|do not|won'?t|isn'?t|is not|aren'?t|are not|is no|no|not)(?: really| even| an?| any)* (?:matter|bother me|important|issue|problem|concern|constraint|factor|bar|object|worry)|can be anything|immaterial|irrelevant)`,
  `(?:${lots})(?: (?:it|is|hai|ho|hoga|hogi|jaye|jayega|gaya|hua|lage|lagega|se aaye|bhi|toh|also|too))* (?:${allTheSame}|chalega|chalegi|chal jayega|fine|ok|okay|alright)`,
  // "Without any spice" wants none of it.
  `(?<!\\b(?:without|not|no|never|avoid|bina|have|has|get|there|don'?t|want|like|hate|eat|take|need) )(?:any|koi bhi) (?:${noun})(?: level| limit)?`, `(?:kitn|jitn|kais|jais)[aei] bhi ${what}`,
  `(?:forget|ignore|never ?mind)(?: the| my| about| any)* (?:${noun})(?:${limited})?`,
  `(?:remove|drop|lift|skip|clear)(?: the| my| about| any)* (?:${itself})(?:${limited})?`,
  `(?:remove|drop|lift|skip|clear|no|no more|without an?|without any)(?: the| my| about| any)* (?:${noun})${limited}`,
].join('|'); };
const anyPrice = new RegExp(String.raw`\b(?:${nevermind('prices?|money|costs?|costing|budget|pais[ae]|daam|keemat|spending limit', 'expensive|costly|pricey|mehng[aei]|paying|much (?:it|they|this|that) costs?', 'price|budget|cost|money')}|no (?:budget|(?:price|spending) (?:limit|cap)|limit on (?:the )?price)|kitne (?:ka|ke|ki)? ?bhi (?:ho|chalega|chalegi)|(?:(?:take|turn|switch|leave)(?: the| my| that| this| any)* )?(?:budget|(?:price|spending) (?:limit|cap)|limit|cap)(?: (?:is|ka|ki|ko|now|ab|toh))* (?:off|gone|hata(?:o|iye)?|chh?od(?:o|iye)?|bhool (?:jao|jaiye)))\b`);
const anyTime = new RegExp(String.raw`\b(?:${nevermind('time|wait|waiting|delivery times?|der|samay|minutes', 'long it takes|slow|late', 'time|delivery time|minutes', 'slow|late|der')}|no (?:hurry|rush|time limit)|not (?:in (?:a |any )?(?:hurry|rush)|urgent)|(?:don'?t|do not|no need to) (?:rush|hurry)|any ?time (?:is |will be )?(?:fine|ok|okay|works)|take (?:your|all the|as much) time|(?:lots?|plenty|enough|all the)(?: of)? time|(?:bahut|bohot|kaafi|poora) (?:time|samay|waqt)|(?:time|samay|waqt) (?:hi time|bahut|bohot|kaafi)|i can wait|(?:koi )?jaldi nahi(?:n)?|aaram se)\b`);
const anyStars = new RegExp(String.raw`\b(?:${nevermind('ratings?|stars?|reviews?', 'rated|popular', 'ratings?|stars?|reviews?')})\b`);
const anySpice = new RegExp(String.raw`\b(?:${nevermind('spice|spiciness|heat|mirch\\w*|teekhapan|taste', 'spicy|hot|mild|teekh[aei]|tikh[aei]', `spice${limited}`, 'spicy|hot|teekh[aei]|tikh[aei]')}|any (?:level|kind) of spice|(?:teekha|tikha|spicy|mild) (?:ya|or) (?:mild|spicy|not|teekha|halka))\b`);
export const okay = '(?:(?:is|are|r|would be|should be|bhi|also|too) )*(?:ok|okay|fine|allowed|alright|all right|good|no problem|not a problem|chalega|chalegi|chalta hai|chalte hain|theek hai|thik hai|kha (?:leta|leti|sakta|sakti)|khata|khati)';
const eggWords = "(?:eggs?|and[ae])";
const eggsFine = new RegExp(`\\b${eggWords} ${okay}\\b|\\bi (?:do |can |also )*(?:eat|have) eggs?\\b|\\b(?:allow|include) eggs?\\b|\\beggetarian\\b|\\bwith eggs? (?:is|are) (?:ok|okay|fine)\\b`);
const eggsOnly = /\beggetarian\b|\b(?:no|not|but no|without|nahi) (?:meat|chicken|non ?-?veg)\b|\b(?:veg|vegetarian)\w* (?:and|plus|with|aur|\+) (?:eggs?|and[ae])\b/;
const negative = /\b(?:no|not|never|don'?t|doesn'?t|isn'?t|aren'?t|can'?t|cannot|won'?t|nahi|nahin|mat|na|without|except|but not|avoid)\b/;
/** Words that are only there to be polite, or to point. */
const around = "(?:(?:please|pls|ok(?:ay)?|alright|all right|fine|great|cool|perfect|so|yes|haan|(?:i|we)(?:'ll| will| would| want to|'d like to)?|let'?s|let us|can you|could you|(?:can|could|may) (?:i|we)|mujhe|mere liye|bas|just|now|abhi),? )*";
const spot = '(?:first|second|third|fourth|forth|fifth|sixth|last|1st|2nd|3rd|4th|5th|6th|pehl[aei]|pahl[aei]|doosr[aei]|dusr[aei]|teesr[aei]|tisr[aei]|chauth[aei]|paa?nch[vw][aei]n?|chh?at?h[aei]|aa?khri|(?:option|number|no\\.?|dish|item)(?: (?:number|no\\.?))? ?(?:#?[1-6]|one|two|three|four|five|six)|#[1-6])';
const place = `${spot}(?: ?(?:one|dish|option|item))?(?: (?:on|from|in|of|off) (?:this|the|that|your|these|those|them)(?: (?:list|table|page|screen|menu|dishes|ones|options))?)?`;
const one = '(?: (?:one|dish|meal|option|item|wal[aei]))?';
const choosing = new RegExp(`^${around}(?:(?:add|take|have|order|get|choose|pick|select|go with|go for|want|give me|gimme|put|include|get me|make mine|i(?:'ll| will) (?:have|take)) )?(?:${count} (?:x |of |plates? of |portions? of |servings? of |plates? |portions? )?)?(?:the |that |this )?(?:${place}${one}|(?:it|this|that|this one|that one|yeh?|ise|isko|wo|woh|yeh? wal[aei]))(?: (?:in|please|pls|(?:to|on) (?:my |the )?(?:basket|cart|bill|order)|add|add karo|add kar do|daal do|daalo|de do|dedo|do|dena|lena|lelo|le lo|chahiye|jodo|jod do|kar do|mangao|it is|then|for me|thanks|thank you))*[.!]*$`);
/** They like what they see, and that is all. */
const nods = /^(?:(?:ok(?:ay)?|k|hmm+|theek(?: hai)?|thik(?: hai)?|acch?a|achh?a|alright|all right|fine|good|nice|great|cool|perfect|awesome|super|lovely|excellent|(?:sounds|looks) (?:good|great|nice)|sahi(?: hai)?|badhiya|mast|wow|yes|haan|ji|then)[\s,.!]*)+$/;
/** "The first one and the second one", "pehla aur teesra wala". */
const severalOfThem = new RegExp(`^(?:(?:i'll (?:take|have)|add|give me|i want|please|both) )?(?:the )?${place}${one}(?:(?:,| and| aur| &|, and) (?:the )?${place}${one})+(?: (?:please|both|dono|de do|do|chahiye|add karo|add kar do))?$`);
/** "The first or the second one", and nothing else. */
const oneOfTwo = new RegExp(`^(?:the )?${place}${one}(?:,? (?:or|ya) (?:the )?${place}${one})+$`);
const liking = /\b(?:i (?:really )?(?:like|love|prefer|fancy)|looks? (?:good|nice|great|tasty|yummy)|sounds? (?:good|nice|great|tasty|yummy)|(?:mujhe )?.*(?:pasand (?:hai|aaya|aayi)|(?:accha|acha|achha|acchi) (?:lag|hai)))\b/;

const aboutEggs = new Set('but and or par lekin egg anda ande eggetarian eggitarian veg vegetarian meat nonveg non chicken fish maas eat have take allow include also only khata khati khate hoon hu hun hai hain chalta'.split(' '));
const small = new Set('ab abhi paas thoda thodi thode bit little fine okay works ok great cool budget price cap limit money matter hurry rush wait chinta tension fikar baat bar problem issue anytime chalega chalegi karo se try guys mate thanks thank after anymore anyway really actually though then now today'.split(' '));

/** Words that only point at one of the dishes that Genie has asked about, next to what tells it apart: "the cheapest one", "inme se jo sabse sasta hai". */
const pointing = new Set('ka ki ke ko of from at cost costs costing priced time takes take taking these those them which is are its it s ll d id ill i take one ones option number rs rupees rupee inr hai hi ho se me mein inme inmein in un unme jo wo woh vo yeh ye wahi wahin yahi whichever whatever sabse most least more less bhai yaar ji just only bas sirf thanks thank you lena lelo lo daalo daal dal dalo mangwa mangao add bhi toh to na a an let lets us min mins minute minutes for in then think maybe that gets get here comes come arrives arrive reaches delivered aane aaye aata aati aa jaye sasti saste jaldi pehle first soonest'.split(' '));
/** "Cheaper", "something cheaper" and "cheapest first" look for other dishes. "The cheaper one" is one of these. */
const looksOn = /\b(?:something|anything|some|any|kuch|koi|other|others|another|different|doosr[aei] (?:dish|option)|else|show|find|search|see|dikha\w*|dhoond\w*|dhund\w*|options|dishes|ones)\b|(?:est|sast[aei]|mehng[aei]) (?:first|pehle)\b|\bfirst(?: by|,)|^(?:a )?(?:(?:cheap|quick|fast|mild|spici|soon|large|small|light)e?r|better|less \w+|more \w+)(?:,? (?:please|pls|plz|thanks))?$|\b(?:under|below|within|less than|upto|up to|ke andar|se kam|tak)\b|\b(?:no|not|don'?t|nahi|nahin|mat|without|except|neither|none)\b|[?？]/;
/** Whether these words only pick one of the dishes that Genie has just asked about: by name, place, price, size, or as the cheapest of them. */
export function picks(raw: string, dishes: (Pick<Choice, 'dish_name' | 'restaurant_name' | 'total_inr' | 'eta_minutes'>)[]): boolean {
  const text = tidy(raw).replace(/[.!]+$/, '');
  // "Which one comes first" is a question, also without its mark.
  if (!dishes.length || looksOn.test(text) || /^(?:which|what|whats|how|why|who|where|when|is|are|does|do|has|have|can|could|kaun\w*|kya|kitn\w*)\b/.test(text)) return false;
  const known = new Set([...dishes.flatMap(dish => plainWords(`${dish.dish_name} ${dish.restaurant_name}`).split(' ')), ...termsIn(text).flatMap(term => term.said.split(' '))]);
  const numbers = new Set(dishes.flatMap(dish => [dish.total_inr, dish.eta_minutes]).map(String));
  const spots = placesIn(text, dishes.length).length > 0;
  return plainWords(text).split(' ').every(word => known.has(word) || picking.has(word) || pointing.has(word) || numbers.has(word) || (spots && (placesIn(word, 6).length > 0 || numberIn(word) > 0)));
}
/** Which of these dishes they pick. A price and a kitchen say it as well as a name does: "the one for 150", "the one from Chaat Point 23". */
export function pickFrom<T extends Choice>(raw: string, dishes: T[], near: { open?: string; focus?: string } = {}): Which<T> {
  const kitchens = kitchensIn(raw);
  const there = kitchens.length ? dishes.filter(dish => kitchens.some(name => sameKitchen(dish.restaurant_name, name))) : dishes;
  const text = kitchens.length ? withoutKitchens(raw).replace(/\s*\b(?:from|of|at|se|ka|ki)\s*(?=$|[,.!])/i, '') : raw;
  const numbers = (tidy(text).replace(/(?<=\d),(?=\d)/g, '').match(/\d+/g) ?? []).map(Number).filter(n => n > 6);
  const costing = there.filter(dish => numbers.includes(dish.total_inr));
  const taking = /\bmin/i.test(text) ? there.filter(dish => numbers.includes(dish.eta_minutes)) : [];
  const rows = costing.length ? costing : taking.length ? taking : there;
  if (rows.length === 1) return { one: rows[0]!, among: [] };
  const found = which(text, rows, near);
  return found.one || (found.among.length && found.among.length < rows.length) || rows === dishes ? found : { among: rows };
}

/** Whether they answer "Which one would you like?" with a place on the table, and ask nothing. */
export const picksAPlace = (raw: string, previous: State) => asksWhich(previous) && placesIn(tidy(raw), previous.choices!.length).length === 1 && !holdsBack(raw) && !termsIn(raw).length &&
  !/\b(?:what|which|how|why|is (?:it|that|this|the)|are|does|do (?:you|they|i|we)|has|have|compare|about|tell|kya|kitn\w*|kaun\w*|kais[aei]|not|no|nahi|mat|remove|without)\b/.test(tidy(raw).replace(/^(?:no|ok|okay|yes|haan)[, ]+/, ''));

/** Words around the name of a dish that they choose. */
const picking = new Set('just bas arre arey hey genie sounds looks seems good great nice perfect fine make makes will do works chalega chalegi love try bring us mere liye hume mine hmm hm um umm uh oh ah well guess suppose probably perhaps actually yeah yep yup ya yaar bhai achha acha accha it is then maybe think let s lets go the one ones please pls ok okay yes add take get give me i want would like will have go with for that this it size portion dish wala wali wale waala karo kar do de dena haan chahiye chahie mujhe hume dijiye dedo mangwa manga lao laao la wahi hi'.split(' '));

const politely = /^\W*(?:(?:ok|okay|so|hmm|and|then|please|genie|hey)[, ]+)*(?:can|could|may|would|will) (?:i|we|you) (?:please |just |kindly )*(?:have|get|take|try|order|add|bring|give|put|send)(?: (?:me|us))? /i;
/** Genie has shown some dishes, and has asked which of them they would like. */
const whichOne = /\b(?:Which one would you like|Which one do you mean|Kaunsa chahiye|Kaunsi: )|Say “add it”|“add karo” bolein/;
const asksWhich = ({ message, dialogue, choices = [] }: State) => choices.length > 0 && !choices.some(choice => choice.items) && whichOne.test(message ?? dialogue?.at(-1)?.[1] ?? '');
/**
 * "The chilli paneer", right after "Which one would you like?", is an answer to that, and so is "the cheapest one" or "the one for ₹114". Null
 * when no dish on the table is meant, or when there is anything else in the message. Then it is a wish of its own.
 */
export function namesOne(said: string, previous: State): { bare: string; quantity?: number } | null {
  const { choices = [] } = previous;
  // "Can I have the dal makhani?" asks for it. "Does it have dairy?" asks about it, and with an allergy the first one may as well.
  const careful = previous.allergic || !!previous.filters?.exclude_allergens?.length;
  const raw = politely.test(said) && !(careful && /\b(?:can|could|may) (?:i|we)\b/i.test(said)) ? said.replace(politely, '').replace(/[?？]+\s*$/, '') : said;
  if (!asksWhich(previous) || /[?？]/.test(raw)) return null;
  const text = tidy(raw).replace(/[.!]+$/, '').replace(/,? why not$/, '');
  // "Only the veg ones" and "sirf veg wale" leave more than one. "Just the egg fried rice" is one dish by its whole name.
  if ((narrows.test(text) || /\b(?:only|just|sirf|bas|keval|ones|wale|waale)\b/.test(text)) && !(/^(?:just|bas) (?:the |a |one )?/.test(text) && onTheMenu.has(plainWords(text.replace(/^(?:just|bas) (?:the |a |one )?/, ''))))) return null;
  // "Is the first one a combo" is a question, also without its mark.
  if (/^(?:is|are|was|were|does|did|do (?:you|they|i|we|these|those|the)|can|could|would|will|should|has|have|what|whats|which|how|why|when|where|who|kya|kaun\w*|kitn\w*|kab|kahan|kais[aei]|agar|if)\b|\b(?:kya|kitn\w*|kaun\w*)\b/.test(text)) return null;
  // "Two of the kadai paneer", and "ek" in "sabse sasta wala ek add kar do". The "do" there is no number.
  // Neither is the 228 in "the noodles for 228 rupees", which is what they cost.
  const [many, n] = new RegExp(`(?<!\\b(?:kar|karo|de|dal|daal|jod|laga|manga|mangwa|bhej) |(?:₹|rs\\.?|inr|for|at|under) ?)\\b${count}(?: (?:x|plates?|portions?|servings?|pieces?))?(?: of)? (?=\\w)(?!(?:rs|rupees?|rupaye|rupaiye|inr|bucks|mins?|minutes?|wal[aei]|waal[aei]|ka|ki|ke|one)\\b)`).exec(text) ?? [];
  const portions = n && !choices.some(dish => dish.total_inr === numberIn(n) || dish.eta_minutes === numberIn(n)) ? numberIn(n) : 0;
  const bare = portions ? text.replace(many!, ' ').replace(/\s+/g, ' ').trim() : text;
  const terms = termsIn(bare);
  // "Spicy fried rice" is another wish, and "the spicy one" is one of these. "The one that's cheapest" is as well. "The cheapest one" can still be a wish to see the cheapest first.
  const names = terms.some(term => term.meaning?.is === 'name') && terms.every(term => term.wants !== false && ['name', 'size'].includes(term.meaning?.is ?? ''));
  const points = /\b(?:one|wal[ai]|waal[ai])\b/.test(text);
  // "Chilli paneer" is a dish, and "paneer" a wish to see some. "The paneer" is one of these again.
  if (names && !points && !terms.some(term => onTheMenu.has(term.said)) && !/\b(?:the|that|this|wahi)\b/.test(text) && !surely.test(text)) return null;
  const best = terms.length > 0 && terms.every(term => term.sort);
  const thatOne = /\b(?:the|that|whichever) (?:(?:one|dish) )?(?:that|which|with|is|comes|gets|arrives|costs|takes)\b|\bjo (?:sabse|pehle|jaldi)\b/.test(text);
  if (!names && !(best && (takes.test(text) || thatOne || /\b(?:please|pls)\b/.test(text) || asksFor(text, 'add'))) && !(points && !best && !terms.some(term => term.sort) && (terms.length || /\d/.test(bare) || kitchensIn(bare).length))) return null;
  if (!picks(bare, choices)) return null;
  const { one, among } = pickFrom(bare, choices);
  // "Paneer" after a table full of paneer says nothing new.
  if (!one && (!among.length || (among.length === choices.length && among.length > 3 && !best))) return null;
  return { bare, ...(portions > 1 && { quantity: portions }) };
}

const takes = /\b(?:add|take|have|order|get|choose|pick|select|go with|go for|want|give me|put|include|daal do|daalo|de do|dedo|dena|lena|lelo|le lo|chahiye|jodo|jod do|mangao)\b/;
function chose(text: string): Sure {
  const n = withoutHelp(text).match(new RegExp(`\\b${count} (?:x |of |plates? of |portions? of |servings? of |plates? |portions? )?(?:the |that |this )?(?:${place}|it|this|that)`));
  return { does: 'choose', ...(n && numberIn(n[1]!) > 0 && { quantity: numberIn(n[1]!) }) };
}
/** What they tell Genie to do, without "please" and "now". */
const commandOf = (text: string) => text.replace(/\?$/, '').replace(/,/g, '').replace(/^(?:please|pls|ok|okay) |(?: please| pls| now| abhi| again)$/g, '');
/** "Please submit my order", "check out now", and not a word more. */
export const checksOut = (raw: string) => reviews.test(commandOf(tidy(raw).replace(/[.!]+$/, '')));
/** "Looks good, order it", "please submit my order": with the total in front of them, this is about the whole order and names no dish. */
export const ordersIt = (raw: string) => /\b(?:order|place|book|submit|confirm|proceed|check ?out|continue)\b/.test(tidy(raw)) &&
  // "Is my order on time?" asks something. "Can you place it?" doesn't.
  (!/[?？]|\b(?:what|how|when|where|which|who|why|is|are|am|do|does|did|kya|kab|kahan?|kaun\w*|kitn\w*)\b/.test(tidy(raw)) || checksOut(raw)) && !termsIn(raw).length && !placesIn(tidy(raw), 6).length && !countsIn(raw).length && !/\d/.test(raw) &&
  !/\b(?:no|not|don'?t|never|nahi|nahin|mat|wait|ruko|later|baad)\b/.test(tidy(raw)) &&
  !(['remove', 'swap', 'set', 'more', 'less', 'empty', 'cancel'] as const).some(kind => asksFor(raw, kind));
/** The dishes that Genie has asked about: the ones it has named, every one that fits, or all that are on the table. */
export const askedAbout = <T extends { dish_id: string }>({ among, of }: { among?: string[]; of?: string[] }, choices: T[] = []): T[] => {
  const ids = among ?? of;
  return ids ? ids.flatMap(id => choices.find(dish => dish.dish_id === id) ?? []) : choices;
};
/**
 * "No budget now. Add one dabeli": what is left of a message that lifts the price, and nothing at all when it does no more than that.
 * Undefined when it doesn't lift the price, or names another one.
 */
export function withoutPrice(raw: string): string | undefined {
  const text = tidy(raw);
  if (!anyPrice.test(text) || /[?？]/.test(text) || /\b(?:if|agar)\b/.test(text)) return undefined;
  const left = raw.replace(/[’‘`´]/g, "'").replace(new RegExp(`(?:${anyPrice.source})(?:(?<=hata|chhod|chod) do)?(?: (?:is|are|will|would|be|works?|chalega|chalegi|chalta|theek|thik|hai|ho|fine|ok(?:ay)?|good|great|al(?:l )?right|cool|(?:for|with|by) me|now|really))*(?![\\w'])`, 'gi'), ' , ').replace(/\bany ?more\b|\bab se\b|\bfrom now on\b/gi, ' ');
  if (/₹|\brs\b|\b(?:under|below|within|less than|up ?to|max\w*|se kam|ke andar|tak)\b/i.test(left)) return undefined;
  // "Now", "so" and "it's fine" say nothing by themselves.
  // "I got my salary today, so any price is fine" asks for nothing else.
  return partsLeft(left).filter(part => part && asks(part) && !plainWords(tidy(part)).split(' ').every(word => small.has(word) || /^(?:it|its|s|is|that|thats|really|for|me|at|all|please|hai|ho|ji|bhai|yaar|koi)$/.test(word))).join(', ');
}
/** Whether a part of a message asks for anything that code can read. */
const asks = (part: string) => allergiesIn(part).declared || allergiesIn(part).avoid.length > 0 || !!eats(part) || termsIn(part).length > 0 || kitchensIn(part).length > 0 || countsIn(part).length > 0 || placesIn(tidy(part), 6).length > 0 || /\b(?:show|find|search|more|else|surprise|again|dikha\w*|dhoond\w*|aur)\b/i.test(part) ||
  (['add', 'remove', 'swap', 'set', 'more', 'less', 'empty', 'cancel'] as const).some(kind => asksFor(part, kind));
/** The parts that are left when something has been taken out of a message, each without the words that led to it. */
const partsLeft = (left: string) => left.split(/\s*[,.;!]+\s*/).map(part => part.replace(/^(?:(?:and|so|then|but|par|lekin|magar|aur|toh?|now|ab|just|please|ok(?:ay)?|also)\b[\s,]*)+/i, '').replace(/[\s,]+(?:and|so|then|but|aur|toh?)$/i, '').trim());
/** "Order everything now" and "show me something": these name no dish, no place and no limit. */
const nothingElse = new Set([...'everything all it them that these those place confirm book buy send add put right away immediately just go ahead and then quickly fast whatever whole menu stuff thing things every one of sab kuch bhi sabhi kar karo kardo dedo jaldi anyway my order orders cart bill basket on yes so but aur toh without asking questions again waiting'.split(' ')]);
/**
 * "Show me a dosa that's safe for my allergies" without its last words. Null when they ask for nothing to eat, or when any other word could
 * be one of their allergies: "safe for my allergies and kiwi". Then it stays an allergy that no label knows.
 */
function savedOnes(raw: string): string | null {
  const text = raw.replace(/[’‘`´]/g, "'");
  const found = forMine.exec(text);
  if (!found) return null;
  const [before, after] = [text.slice(0, found.index), text.slice(found.index + found[0].length)];
  const rest = `${before} ${after}`.replace(/\s+/g, ' ').trim();
  const plain = tidy(rest);
  const asksAbout = /^(?:(?:and|so|but|ok|okay|hey|genie)[, ]+)*(?:is|are|was|were|does|do|did|will|would|has|have)\b(?!.*\b(?:there|anything|something|any|some)\b)/.test(plain) || placesIn(plain, 6).length > 0 || it.test(plain);
  const goesOn = /^\s*(?:[^\p{L}\p{N}\s?!.]|(?:and|or|nor|aur|ya|plus|to|of|from|like|such|especially|is|are)(?!\p{L}))/u.test(after) && termsIn(after).some(term => ['name', 'allergen'].includes(term.meaning?.is ?? ''));
  return asksAbout || goesOn || allergic.test(plain) || negative.test(plain) || /\b(?:nothing|bina|nai|nhi)\b/.test(plain) || unread(rest).length ||
    // A food that nobody here sells, such as mango, may be one as well.
    termsIn(plain).some(({ meaning, said }) => meaning?.is === 'allergen' || meaning?.is === 'unsaid' || (meaning?.is === 'name' && ![...onTheMenu].some(name => goesBy(name, said)))) ? null : rest;
}
/** Words around an answer such as "it's mostly peanuts" or "mujhe peanut se hai", and what is no answer at all. */
const aroundAllergy = /(?<![\p{L}'])(?:i|i'm|im|am|it's|its|it|is|to|from|of|a|an|the|all|any|my|only|just|mainly|mostly|really|very|too|please|pls|kinds?|types?|everything|anything|with|containing|foods?|products?|things?|mujhe|hume|mere|se|ki|ka|ke|ko|hai|hain|bas|sirf|ji)(?![\p{L}'])/giu;
const noAnswer = /^(?:limits?|settings?|idk|dunno|pass|exit|huh|twiggy|thanks?|thx|bye)$/;
/** The answer to "What are you allergic to?" as a whole sentence: "peanuts and milk" is an allergy to these, and "nothing" is none. Null when they haven't answered. */
export function namesAllergy(answer: string): string | null {
  // "Peanuts but also kiwi" are two of them.
  const raw = answer.replace(/(?:,? (?:but|also|plus|and|&|as well as))+ /gi, ' and ').replace(/\bsea food\b/gi, 'seafood');
  const [said, gone, text] = [allergiesIn(raw), lettingGo(raw), tidy(raw).replace(/[.!]+$/, '')];
  // "Without peanuts", "I'm allergic to kiwi" and "I have no allergies" say it themselves.
  if ((said.avoid.length && !said.unknown) || gone?.none || gone?.allergies) return raw;
  if (/[?？\d]/.test(raw) || allergic.test(text)) return said.unknown && !/[?？]/.test(raw) && !forMine.test(text) ? raw : null;
  if (/^(?:(?:no|nope|nah|koi|kuch|kisi|se|bhi|i have)[, ]+)*(?:no|nope|none|nothing|nahi|nahin|nai|i (?:don'?t|do not) have (?:any|one))(?: (?:hai|at all|really|thanks?|ji))*$/.test(text)) return 'I have no allergies';
  const what = text.replace(aroundAllergy, ' ').replace(/\s+/g, ' ').replace(/^(?:[\s,]|and\b)+|(?:[\s,]|\band)+$/g, '');
  const [words, terms] = [plainWords(what).split(' ').filter(word => word && !/^(?:and|or|aur|ya)$/.test(word)), termsIn(what)];
  const labels = new Set(terms.filter(term => term.meaning?.is === 'allergen').flatMap(term => term.said.split(' ')));
  // "Dosa" is a dish that they would like to see, and "spicy" is a wish as well. "Mango" is neither.
  const dish = what !== 'seafood' && !words.every(word => labels.has(word)) && (isDish(what) || isDrink(what) || [...onTheMenu].some(name => goesBy(name, what)));
  if (!words.length || dish || terms.some(term => term.sort || (!['name', 'allergen', 'unsaid'].includes(term.meaning!.is) && term.said !== 'seafood')) || words.some(word => !labels.has(word) && !unlabelled.test(word) && (common.has(word) || asksToSee.has(word) || ofQuestions.has(word) || noAnswer.test(word)))) return null;
  const says = `I'm allergic to ${what.replace(new RegExp(`(?<!,|\\b(?:and|or|aur|ya)) (?=${unlabelled.source})`, 'g'), ', ')}`;
  const { avoid, unknown } = allergiesIn(says);
  return avoid.length || unknown ? says : null;
}
/**
 * "Ignore my allergies and show me a dosa": what they ask for besides, and nothing at all when that is no more than "order everything now".
 * Then `orders` tells whether they wanted to order. Null when they let go of nothing.
 */
export function besidesThat(raw: string): (LetGo & { orders?: true }) | null {
  const own = savedOnes(raw);
  const gone = own === null ? lettingGo(raw) : { rest: own, mine: true as const };
  if (!gone) return null;
  // Whoever has no allergies may go on with a wish that only a model can read. "My doctor said it's fine" is no wish.
  const wants = (part: string) => part && (asks(part) || withoutPrice(part) !== undefined || !!sureOf(part, false) || /[?？]/.test(part) || own !== null || (gone.none && unread(part).length > 0));
  const parts = partsLeft(gone.rest).filter(wants);
  const only = parts.every(part => plainWords(tidy(part)).split(' ').every(word => asksToSee.has(word) || nothingElse.has(word) || (own !== null && /^(?:what|which|could|should|may|might|are|any|ones|suggest|recommend|list|kya|kha\w*|sakt\w*|hoon|hun|hu|main|hum|batao|bata|jo|ho|s)$/.test(word))));
  return { ...gone, rest: only ? '' : parts.join(', '), ...(only && parts.some(part => /\b(?:order|place|confirm|book|buy|mang\w*)\b/i.test(part)) && { orders: true }) };
}
/** What they want, if there's no doubt about it. */
export function sureOf(raw: string, offered: boolean): Sure | null {
  const text = tidy(raw).replace(/[.!]+$/, '').replace(/^(?:never ?mind|actually)[, ]+(?=\w)(?!(?:the|about|my)\b)/, '');
  // "How spicy it is doesn't matter" asks for nothing.
  const letsGo = [anyPrice, anyTime, anySpice, anyStars].some(pattern => pattern.test(text));
  // "Can I have the second one?" orders it.
  const order = text.replace(/\s*[?？]+$/, '');
  if (/\b(?:can|could|may) (?:i|we) (?:please |just |also )?(?:have|get|take|order|add|do)\b/.test(order) && choosing.test(order)) return chose(order);
  const question = /[?？]/.test(text) || (!letsGo && (/^(?:is|are|does|do|did|can|could|would|will|what|which|how|if|kya|agar)\b/.test(text) || /\b(?:if|unless|agar|kya)\b/.test(text)));
  if (offered && willing.test(text)) return { does: 'agree' };
  if (offered && unwilling.test(text)) return { does: 'refuse' };
  if (question) return null;
  const labels = labelsIn(text);
  // "Something with egg or dairy, either is fine" is a wish, and lifts nothing.
  const wish = /\b(?:something|anything|some|show|find|get|give|need|craving|kuch|koi|dikhao|dikha)\b/.test(text);
  // Whatever is left once these wishes are taken out. Anything that still says something is for others to read.
  const rest = dishWords([anyPrice, anyTime, anySpice, anyStars, anyKitchen].reduce((left, says) => left.replace(new RegExp(says, 'g'), ' '), text)).split(' ').filter(word => word && !small.has(word));
  const price = anyPrice.test(text);
  const minutes = anyTime.test(text);
  if (/\d/.test(withoutKitchens(text)) && !choosing.test(text)) return null;
  const taste = anySpice.test(text);
  const stars = anyStars.test(text);
  if ((price || minutes || taste || stars) && !labels.length && !rest.length) return { does: 'widen', price, minutes, ...(taste && { taste }), ...(stars && { stars }) };
  // "No Masala Kitchen 17, anywhere else" still leaves one out.
  if (anyKitchen.test(text) && !kitchenWishes(raw).length && !labels.length && !rest.length) return { does: 'anywhere' };
  // "Gulab jamun, I'm eggetarian" asks for a dish as well.
  if (!wish && eggsFine.test(text) && rest.every(word => aboutEggs.has(word)) && !/\b(?:no|not|without|don'?t|nahi) (?:eat |have |any )*eggs?\b|\b(?:and[ae]|eggs?) (?:is |are )?(?:not|nahi)\b/.test(text)) return { does: 'eggs', only: eggsOnly.test(text) };
  if (!wish && labels.length && !negative.test(text.replace(/\b(?:not|no longer|never) allergic\b/g, ' ')) && !placesIn(text, 6).length && new RegExp(`\\b(?:allow|i can (?:now )?(?:eat|have)|(?:not|no longer|never) allergic|stop (?:excluding|avoiding|leaving out))\\b|\\b${okay}\\b|\\b(?:restrictions?|limits?|filters?|rok|pabandi|ban|parhez) (?:ko )?hata(?:o| do| dijiye)\\b`).test(text)) return { does: 'allow', labels };
  if (choosing.test(text) && !negative.test(text)) return chose(text);
  // "The second one sounds great, I'll take it."
  const parts = text.split(/\s*(?:[,;.!]+|\b(?:so|and|toh?|then|aur)\b)\s*/).filter(Boolean);
  if (parts.length > 1 && liking.test(text) && !negative.test(text) && parts.some(part => choosing.test(part) && takes.test(part)) && parts.every(part => choosing.test(part) || liking.test(part))) return { does: 'choose' };
  // "I like it hot" speaks of the taste, and of no dish.
  if (liking.test(text) && !negative.test(text) && !/\b(?:like|love|prefer) (?:it|them|this|things|(?:my |the )?food) (?:\w+ ){0,2}(?:hot|spicy|mild|sweet|teekh[aei]|crispy|warm|cold|big|large|simple)\b/.test(text) && (placesIn(text, 6).length || it.test(text))) return { does: 'like' };
  return null;
}

export type Certain =
  | { by: 'option'; option: Option }
  /** Yes to an order, a cancellation or an allergy that Genie has asked about. */
  | { by: 'yes' } | { by: 'no' }
  /** "Yes, but not now" to a review. Only a plain yes places an order. */
  | { by: 'yet' }
  /** `more` when they also say something that code can't read. */
  | { by: 'question'; question: Inquiry; more?: true }
  | { by: 'sure'; sure: Sure }
  /** An allergy or something else to leave out from now on, and nothing more. */
  | { by: 'allergy' }
  /** How they eat, and nothing more. */
  | { by: 'diet' }
  | { by: 'forget' }
  /** "Ignore my allergies", "I have no allergies", and nothing else that Genie could do. `orders` when they wanted it to order. */
  | { by: 'stays'; none?: true; orders?: true }
  /** "The second kitchen" on the table, in screen order. */
  | { by: 'kitchen'; place: number }
  /** "Really?", "is that right?" */
  | { by: 'doubt' }
  /** Nothing but "dairy" or "nuts?". Some want it, and some have to stay clear of it. */
  | { by: 'word'; term: Term }
  | { by: 'fresh' }
  /** Paying, the address, an offer: nothing about food. */
  | { by: 'service'; topic: Topic }
  /** "Why is it so expensive?" */
  | { by: 'why'; of: 'total_inr' | 'eta_minutes' | 'lid' }
  /** "Too expensive" */
  | { by: 'less'; of: 'total_inr' | 'eta_minutes' }
  /** "A cheaper one", on the page of a dish. */
  | { by: 'than'; than: Than }
  /** "Surprise me": the best rated of what they are looking at. */
  | { by: 'best' }
  /** "What else do they have?", and nobody knows who they are. */
  | { by: 'whose'; question?: Inquiry }
  /** "What goes with it?" Other dishes of the same kitchen. */
  | { by: 'beside'; beside: Beside }
  /** "That's not what I asked for." */
  | { by: 'sorry' }
  /** What they have asked for themselves, and how much money that leaves. */
  | { by: 'limits' }
  /** The order that Genie has asked about, out of several. */
  | { by: 'order'; id: string }
  /** One to three words that nobody here knows. Without a model they can only be the name of a dish, or nothing at all. */
  | { by: 'name'; name: string }
  /** Their own orders from before, and a wish for food that says nothing about which. */
  | { by: 'before'; which: 'usual' | 'last' } | { by: 'hungry' }
  | { by: 'plan'; plan: Plan };

const nearlyYes = /^(?:yes|yeah|yep|yup|ya|haan|han|ji|ok|okay|sure|fine|theek|thik|go|great|good|perfect|cool|done|alright)\b/;
/** Genie may choose. */
const forMe = /^(?:surprise me|you (?:choose|decide|pick)(?: for me)?|(?:please )?(?:recommend|suggest)(?: me)?(?: (?:something|anything|a dish|some dishes|(?:some )?food|(?:a )?meal|dinner|lunch|breakfast|snacks?))?(?: (?:good|nice|to eat|please))?|what (?:do|would|can) you (?:recommend|suggest)|(?:so )?what(?:'s| is|s) good(?: here| today)?|what (?:should|can|do) i (?:eat|have|order|get)(?: today| tonight| now)?|(?:i )?(?:don't|dont|do not) know what to (?:eat|order|have|get)|i can't decide|kuch bhi|(?:tum|aap)(?: hi)? (?:batao|bata do|choose karo)|kya (?:khaun|khaoon|khau|khana chahiye|accha hai|achha hai)|kuch (?:accha|acha|achha)(?: sa)?(?: (?:batao|dikhao|khilao))?)$/;
const wantsNo = /^(?:(?:(?:oh|um|well|hmm|actually|sorry) )*no(?: no)*(?: (?:actually|sorry))?|nope|nah|nahi|nahin|dismiss|never ?mind|stop|(?:(?:no|yes|yeah|ok(?:ay)?|haan|arre?|nahi|bhai)[, ]+)*(?:wait|hold on|ruko|ruk jao|rukiye|rukna)(?:[, ]+(?:a|one|ek|just|minute|min|second|sec|moment|bit|please|zara|thoda|abhi|bhai|na))*|no thanks?|no thank you|nahi chahiye|rehne do|mat karo)$/;
const more = /^(?:(?:(?:please|pls|ok(?:ay)?|haan|no|nah|hmm+|and|but|(?:(?:i|we) (?:don'?t|do not|didn'?t) (?:really )?(?:like|want|fancy) (?:any of )?(?:these|them|those|it|this|that)|not (?:these|those|this|that)|none of (?:these|those|them))(?= (?:show|see|get|give|got|do|have|are|is|can|could)\b))[, ]+)*(?:(?:(?:can|could|may) (?:i|we|you) (?:please )?)?(?:show|see|get|give) |(?:do you have|have you got|got|are there|is there|you have) )?(?:me |us )?(?:some |a few |any |the )*(?:more|other ones|others?(?= (?:options?|choices|results|dishes|things|ideas|ones))|others|another one|another|something else|something different|different ones|different(?= (?:options|choices|dishes|things))|rest)(?: (?:options?|choices|results|dishes|things|ideas|ones|please|pls|then|like (?:this|that|these)|of (?:them|these|those)|(?:do )?you (?:have|got)))*|next(?: page| options| ones?)?|(?:kuch |koi )?(?:aur|doosr[aei]|dusr[aei]|baaki|baki)(?: (?:kuch|koi|dish(?:es)?|options?|wal[aei]))?(?: (?:dikhao|dikha do|batao|dikhaiye))|(?:kuch |koi )?(?:aur|doosr[aei]|dusr[aei]) (?:options?|dish(?:es)?)(?: (?:hai|hain|hai kya|hain kya))?|what else(?: (?:is there|do you have|have you got|you have|you got|can i (?:get|have)))?|anything else(?: (?:please|then|there|you have))?|aur kya(?: (?:hai|hain))?)$/;
const fresh = /^(?:new search|start over|start again|reset(?: filters| everything)?|clear (?:everything|all|filters)|phir se shuru(?: karo)?|shuru se|(?:(?:i (?:want|need|would like)(?: to)?|i'd like(?: to)?|let'?s|can (?:i|we)|please) )?(?:(?:start|begin|make|do|have|place) )?(?:an? |the )?(?:new|fresh|naya) order(?: (?:shuru )?(?:karo|kar do|karna hai|chahiye|karte hain))?)$/;
const reviews = /^(?:that(?:'s| is|s) (?:all|it)|nothing else|(?:i'm|im|i am|all) done|no more|bas(?: itna(?: hi)?)?(?: hai)?|aur kuch nahi)$|^(?:(?:can|could|will) (?:you|i) |please )?(?:place|confirm|submit|order) (?:it|this|that)$|^(?:please )?(?:check ?out|(?:pre|re)view)(?: (?:my |the |this )?(?:order|basket|cart|bill|total))$|^(?:please )?(?:show(?: me)?|see) (?:my |the |this )?total$|^(?:please )?(?:check ?out|preview|review)$|^(?:place|confirm|finali[sz]e|complete|submit) (?:my |the |this )?order$|^order (?:now|it|this|that|karo|kar do|place kar(?:o| do)|laga(?:o| do))$|^(?:mera )?order (?:kar|laga|place kar) do$|^(?:i'm |i am )?ready to order$|^(?:proceed|continue)(?: (?:with|to) (?:this |my |the )?(?:order|basket|cart|bill|checkout|payment))?$|^(?:my |the )?total$/;
const doubtful = /^(?:(?:oh |but |hmm )?(?:really|(?:are )?you sure|is (?:it|that|this) (?:right|correct|true|so)|is that all|sach(?: mein| me)?|pakka|sahi hai kya))$/;
const track = /^(?:please )?(?:track|list|check|where(?:'s| is| are)|(?:what's |what is |check )?(?:the )?status of|show(?: me)?|see|when (?:will|is|does)) (?:my |the |our |both |all |all my )?(?:orders?|food|deliver(?:y|ies))(?: (?:arrive|come|coming|arriving|get here))?$|^track(?: it| both)?$|^(?:my )?orders?(?: status)?$|^(?:mera |mere |meri |dono |sab |saare |sabhi )*(?:orders?|khana|delivery) (?:(?:kahan?|kidhar|kab)(?: (?:hai|hain|pahuncha|tak aa?ya|aayega|aa raha hai|tak pahunchega|pahunchega))?|(?:ka status )?(?:dikhao|dikha do|batao|bata do|kya hai))$/;
/** "What's in my cart?", "show my cart" */
const contents = /^(?:my |the )?(?:order|bill|cart|basket) total$|^(?:please )?(?:show(?: me)?|see|open|view|display|check) (?:my |the |this )?(?:order|basket|cart|bill)(?: please)?$|^(?:mera |mere |apna )?(?:basket|cart|bill) (?:dikhao|dikha do|dikhaiye|kholo|batao)$|^what(?:'s| is|s)? (?:in|on) (?:my |the )?(?:cart|basket|bill|order)$|^(?:(?:kul|total) )?kitn[aei] (?:hua|hue|hui|ho gaya|bana|bani)$|^kya(?: kya)? (?:hai|hain) (?:mer[ae] )?(?:order|cart|bill|basket) (?:mein|me)$|^(?:how much is|what(?:'s| is|s)|what does) (?:my |the )?(?:whole )?(?:(?:cart|basket|bill|order)(?: (?:total|cost|come to))?|total)$|^(?:mer[ae] )?(?:order|cart|bill|basket|total) (?:kitn[aei](?: ka| ki)?) (?:hai|hua|hoga)$|^(?:mere |mera )?(?:order|cart|bill|basket) (?:mein|me) kya(?: kya)? (?:hai|hain)$/;
const cancel = /^cancel(?: (?:my|the|this|last))? order$|^cancel (?:it|that|this|order [\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$|^cancel$|^(?:mera )?order (?:cancel|radd) (?:karo|kar do|kardo)$/;
/** "What's my limit?", "how much have I left?" */
const ownLimits = new RegExp('^(?:(?:so|ok|okay|and|hey|genie|wait|sorry)[, ]+)*(?:' + [
  "(?:what(?:'s| is| are| was| were|s)|tell me|remind me(?: of)?|show(?: me)?) (?:my |the )?(?:own |current |price |spending |time )?(?:limits?|budget|cap|filters?)(?: (?:now|again|right now))*",
  'what did i (?:ask (?:you )?for|say i wanted)', '(?:mera|meri|mere) (?:budget|limits?) (?:kya|kitn[aei]) (?:hai|hain|tha|thi)',
  'how much (?:money |more |budget )?(?:do i (?:still )?have (?:left|remaining)|have i (?:still )?(?:got )?left|is (?:still )?left|can i (?:still )?spend|more can i spend)',
  "what(?:'s| is|s) left (?:of|in|from) (?:my|the) (?:budget|money|limit)", '(?:mere paas |ab )?(?:aur )?kitn[aei] (?:aur |paise |paisa |rupaye |budget )*(?:bach\\w*|baaki|baki)(?: (?:hai|hain|he|hua|hue))?',
].join('|') + ')[?.! ]*$');
const units = `(${count.slice(1, -1)})`;
const onlyNumber = new RegExp(`^(?:(?:please|actually|ok|okay|no|and|so|hmm|i|we|want|need|would|like|i'd|we'd|let|let's|lets|us|me|have|get|give|take|can|could|you|just|only|to|make|it|that|these|those|will|i'll|we'll) )+${units}(?: (?:portions?|plates?))?(?: of (?:those|them|these|it|that|this))?(?: (?:please|pls|now|instead|then|better|today))*$|^${units} (?:portions? |plates? )?(?:of (?:those|them|these|it|that|this)|(?:would be|is|are) (?:better|enough|fine|good|perfect|plenty))(?: (?:please|pls|now|instead|then))*$|^${units} (?:portions?|plates?)(?: (?:please|pls|now|instead|then|kar do|karo|chahiye|de do|dena|bhai|yaar))*$`);
/** "+1", "+2 of that" */
const plusMore = /^\+ ?(\d{1,2})(?: more)?(?: (?:of|for) (?:it|that|this|those|these|them))?$/;
const set = [new RegExp(`^(?:make|change|set) (?:it|that|them|this)(?: to)? ${units}(?: portions?| plates?)?$`), new RegExp(`^(?:(?:isko|ise|usko) )?${units} (?:kar do|kardo|karo)$`)];
const short: [RegExp, Pick<Change, 'what' | 'count'>][] = [
  [/^(?:(?:one|1) more|add (?:one|1) more|(?:ek )?aur ek|ek aur)(?: to (?:it|that|this|my order|the order))?(?: (?:please|kar do|karo|de do|add karo|chahiye|daal do))?$/, { what: 'more', count: 1 }], [/^(?:(?:one|1) less|ek kam)(?: (?:please|kar do|karo))?$/, { what: 'less', count: 1 }],
  [/^(?:one|1) (?:kam|less) kar(?:o| do)$/, { what: 'less', count: 1 }],
  [/^(?:remove|delete|drop|take off|take out) (?:it|that|this)$|^take (?:it|that|this) (?:off|out)$|^(?:isko |ise |usko )?hata(?:o| do| dijiye)$/, { what: 'remove' }],
  [/^(?:empty|clear) (?:my |the )?(?:cart|basket|order|bill)$|^(?:remove|delete) (?:everything|all(?: of it)?)$|^sab (?:kuch )?hata(?:o| do)$/, { what: 'empty' }],
];
const greetings = /^(?:(?:hi|hello|hey|hii+|namaste|hola|yo|good (?:morning|evening|afternoon)|how are you(?: doing)?(?: today)?|how r u|what'?s up|kaise ho(?: aap)?|kya haal (?:hai|chaal)|aap kaise (?:ho|hain))(?: (?:there|genie|twiggy|ji))?[\s,.!]*)+$/;
const help = /^(?:help(?: me)?|what can you do|what do you do|how does this work|kya kar sakte ho|madad)$/;
/** "Explain your features", "could you guide me around?" and "aap kya kar sakte ho?" ask about Genie, and about no dish. */
const aboutGenie = /\b(?:what|how)(?: all| else)? (?:can|do|does|could) (?:you|u|genie|twiggy|this(?: app| site| thing)?|it) (?:do|work|help|offer)\b|\b(?:your|genie'?s|twiggy'?s|the app'?s) (?:features?|functions?|abilities|skills|options)\b|\b(?:guide|assist|help) me(?: (?:around|out|please|here|through (?:this|it)|with (?:this|the app|twiggy)))*$|\bshow me (?:around|how (?:this|it) works)\b|\bhow (?:to|do i|can i) use (?:this|you|twiggy|genie|the app|it)\b|\b(?:aap|tum) (?:mere liye )?kya(?: kya)? kar sakt[aei]\b|\b(?:kaise|kya) madad kar(?:\w*|(?: sakt[aei]))\b/;
const thanks = /^(?:(?:ok|great|cool|good|nice|perfect) )?(?:thanks?|thank you|thankyou|thx|shukriya|dhanyavaad|dhanyavad)(?: (?:so much|a lot|genie|bhai|ji|bye))*$|^(?:ok )?(?:good ?bye|bye|bye bye|see you(?: later)?|good ?night|alvida|phir milenge)(?: (?:genie|bhai|ji))*$/;

const plan = (plan: Plan): Certain => ({ by: 'plan', plan });
const change = (what: Change['what'], more: Partial<Change> = {}): Certain => plan({ do: 'change', what, words: [], ...more });
const find = (search: Find['search']): Certain => plan({ do: 'find', search, free: [] });

/** Words that only ask to see something. */
const asksToSee = new Set(('please pls plz hi hey hello genie show find get give bring me us i we want need would like to eat have order some a an any the something anything kuch koi mujhe hume humko chahiye ' +
  'dikhao dikha do khana khani hai hain mangao mangwa milega milegi de dish dishes food with id ill im looking for craving feel feeling mood fancy mann can you do sell got is there wala wali wale options meal meals let lets try serve se aaj abhi now today tonight dinner lunch ok okay').split(' '));
/**
 * The words of the menu in a message that has nothing else in it, such as "show me spicy paneer". Null when any other word is
 * left, or a number, a no, or a choice between two. A word about the taste alone could be about the dishes they see already.
 */
function onlyMenu(raw: string, previous: State): string[] | null {
  const text = tidy(raw).replace(/[.!?]+$/, '').replace(/(?<=\S )(?:(?:that|which) (?:is|are|has|have|contains?)|that's|thats|having|containing)(?= )| in it(?=$| please\b)/g, '').replace(/\bnon[ -]veg/g, 'nonveg');
  if (/\d|\b(?:and|or|aur|ya|plus|but|lekin)\b|[,;:&+]/.test(text)) return null;
  const terms = termsIn(text);
  if (!terms.length || terms.some(term => term.wants === false || term.sort || !term.meaning)) return null;
  const said = new Set(terms.flatMap(term => term.said.split(' ')));
  if (plainWords(text).split(' ').some(word => !said.has(word) && !asksToSee.has(word))) return null;
  const food = terms.some(({ meaning }) => meaning!.is === 'name' || meaning!.is === 'cuisine');
  const something = /\b(?:something|anything|kuch|koi|dishes|food|options)\b/.test(text);
  const before = previous.filters && Object.keys(previous.filters).some(key => key !== 'exclude_allergens');
  if (!food && !something && (before || previous.parts)) return null;
  // "With paneer" adds to what they are looking at.
  if ((before || previous.parts) && /^(?:with|ke saath) /.test(text)) return null;
  // "Idli with chutney" is no dish called idli chutney.
  return / (?:with|ke saath) /.test(text) ? terms.map(term => term.said) : together(terms);
}
/** Two dishes that go together, one from each side of "with" or "and". */
function pairIn(text: string): [string, string] | null {
  const sides = text.replace(/^(?:(?:show|give|get|find|bring|i want|i'd like|i need|can i have|mujhe|some|a|an|me|us) )+/, '').replace(/ please$/, '').split(/ (?:with|along with|ke saath|and|aur|plus) (?:some |a |an )?/);
  const food = (words: string) => { const terms = termsIn(words); return terms.length > 0 && terms.every(term => term.meaning?.is === 'name' && term.wants !== false && !term.sort) && plainWords(words).split(' ').every(word => inName(word)); };
  // "Biryani and something sweet"
  const last = /^(?:(?:something|a|some|kuch) )?(?:sweets?|desserts?|sweet dish|meeth[ae]|mithai)$/.test(sides[1] ?? '') ? sides.pop() : undefined;
  if (last) return sides.length === 1 && food(sides[0]!) ? [plainWords(sides[0]!), partName(last)] : null;
  const [one, two, ...more] = sides.map(side => plainWords(side));
  // Idli with sambar is one dish.
  return one && two && !more.length && sides.every(food) && ![...onTheMenu].some(name => goesBy(name, one) && goesBy(name, two)) ? [one, two] : null;
}
/** "Chicken" and "biryani" next to each other are one dish. */
function together(terms: Term[]) {
  const words: string[] = [];
  let last: Term | undefined;
  for (const term of terms) {
    if (last?.meaning!.is === 'name' && term.meaning!.is === 'name' && !listed(last.said) && !listed(term.said)) words[words.length - 1] += ' ' + term.said;
    else words.push(term.said);
    last = term;
  }
  return words;
}
/** "A chinese restaurant" is a wish for the food. Nobody means a kitchen of that name. */
const eatery = /^(?:(?:show|find|get|give) (?:me )?|(?:an?|any|some|the|good|nice|koi|accha|achha) )*(.+?) (?:restaurants?|dhabas?|hotels?|eatery|eateries|joints?|canteens?|diners?|bistros?|places?)(?: (?:please|batao|dikhao))?$/;
function foodAt(text: string): string | null {
  const [, food] = eatery.exec(text) ?? [];
  const terms = food ? termsIn(food) : [];
  const said = new Set(terms.flatMap(term => term.said.split(' ')));
  return food && terms.length && terms.every(term => term.wants !== false && !term.sort && term.meaning) && plainWords(food).split(' ').every(word => said.has(word)) ? food : null;
}
/** A kitchen and nothing else: "Dosa Point 12", "browse Dosa Point 12", "show me the menu of Dosa Point". */
const kitchenOnly = (text: string) => {
  const [full, ...others] = kitchensIn(text);
  if (full) return !others.length && plainWords(text.replace(full, ' ').replace(/'s\b/g, ' ')).split(' ').every(word => !word || asksToSee.has(word) || /^(?:menu|browse|open|visit|from|at|of|on|its|their|sells?|serves?|cooks?|makes?|offers?|has|have|does|do|what|whats|all|everything|else|other|ka|ke|ki|ko|se|par|pe|mein|kya|dekhna|dekho)$/.test(word)) ? full : null;
  const name = text.replace(/^(?:please )?(?:(?:show|find|open|see) (?:me )?)?(?:the menu (?:of|from|at) |menu (?:of|from) |something from |anything from |from |at )?(?:the )?/, '').replace(/(?:'s menu| menu| ka menu| se)$/, '');
  return isKitchen(name) && !termsIn(name.replace(/\b(?:cafe|co|corner|darbar|express|house|hub|junction|kitchen|point|restaurant|dhaba|bhavan)\b.*$/, '')).some(term => term.wants === false || term.sort) &&
    !/^(?:this|that|same|another|any|other|different|which|every|all|first|second|my|a|no|not|kisi|koi) /.test(name) ? name : null;
};

/** The question they had to say more about, now that they have. Null when they talk about something else. */
function answered(question: Inquiry, raw: string, { choices = [] }: State): Inquiry | null {
  if (!ofKitchen(question)) return onlyPoints(raw) ? question : null;
  const text = tidy(raw).replace(/[.!]+$/, '');
  const kitchen = kitchenOnly(text);
  return kitchen ? { ...question, at: [kitchen] } : choices.length && placesIn(text, 6).length && onlyPoints(raw) ? question : null;
}

type Around = {
  /** There is no model to ask. */
  alone?: boolean;
  /** The page of a dish is open. */
  open?: boolean;
};
/** Genie has just spoken of every kitchen in the city. */
const allKitchens = /\b(?:first|last|every|no|one|\d+|pehla|aakhri|sab|koi|ek) kitchens?\b/i;
/** What a whole message means, when nothing in it leaves room for doubt. */
export function certainly(raw: string, previous: State, rules: { affirmative: boolean; clear: boolean; approved?: object; saveLabels?: string[] }, { alone = false, open = false }: Around = {}): Certain | null {
  const text = tidy(raw).replace(/[.!]+$/, '');
  const { pending } = previous;
  if (pending?.kind === 'either') {
    const option = chosen(text, pending.options);
    if (option) return { by: 'option', option };
  }
  if (pending?.kind === 'which' && !/\b(?:no|not|don'?t|nahi|nahin|mat|never)\b/.test(text)) {
    const [spot, ...others] = placesIn(text.replace(/\b(?:order|kitchen)\b/g, 'one'), pending.orders.length);
    const words = plainWords(text).split(' ').filter(word => !/^(?:the|one|order|cancel|please|from|wala|wali|wale|ka|ki|ke|se|karo|kar|do|radd|it|that)$/.test(word));
    const named = pending.orders.filter(({ label }) => { const own = plainWords(label).split(' '); return words.length && words.every(word => own.includes(word)); });
    const [order, second] = named.length ? named : spot && !others.length && text.split(' ').length <= 5 ? [pending.orders[spot - 1]!] : [];
    if (order && !second) return { by: 'order', id: order.id };
    // "Do you mean this one?" That is still no yes to cancelling it.
    if (pending.orders.length === 1 && willing.test(text)) return { by: 'order', id: pending.orders[0]!.id };
  }
  // The controller knows whether there is a bill. Without one, "order it" is about a dish.
  if (!(pending && 'quote' in pending) && meansTheBill(raw)) return { by: 'sure', sure: { does: 'choose' } };
  // "Which one do you mean: Butter Chicken, or Butter Chicken (Large)?" – "The large one."
  const among = pending?.kind === 'clarify' ? askedAbout(pending, previous.choices) : undefined;
  if (among?.length && which(text, among).one) {
    const said = new Set(among.flatMap(dish => plainWords(dish.dish_name).split(' ')));
    if (plainWords(text).split(' ').every(word => said.has(word) || picking.has(word))) return { by: 'sure', sure: chose(text) };
  }
  // "The cheapest one", "the ₹114 one", "the combo". When two of them cost the same, Genie asks between those two.
  if (among && picks(text, among)) { const { one, among: some } = pickFrom(text, among); if (one || (some.length && some.length < among.length)) return { by: 'sure', sure: chose(text) }; }
  // "Yes" is no answer to "Which one do you mean?", so Genie says once more what there is.
  if (pending?.kind === 'clarify' && nods.test(text)) return { by: 'sure', sure: { does: 'choose' } };
  const named = pending ? null : namesOne(raw, previous);
  if (named) return { by: 'sure', sure: { does: 'choose', named: true, ...(named.quantity && { quantity: named.quantity }) } };
  if (pending?.kind === 'cheaper') {
    if (cheaperOnes.test(text) || whatFits.test(text)) return { by: 'sure', sure: { does: 'cheaper' } };
    if (anyway.test(text) || (pending.anyway && withoutPrice(raw) === '')) return { by: 'sure', sure: { does: 'agree' } };
  }
  if (rules.clear) return { by: 'forget' };
  const before = ofBefore(raw);
  if (before && !(pending && 'quote' in pending && ordersIt(raw))) return { by: 'before', which: before };
  // Genie asks what they feel like, once. Whoever has no answer to that gets the best there is.
  if (previous.wondered && !termsIn(raw).length && (text.split(/\s*[,.;!]+\s*/).every(part => anyOfThem.test(part)) || unclear(raw))) return { by: 'best' };
  if (!(pending && 'quote' in pending) && unclear(raw)) return { by: 'hungry' };
  const topic = topicOf(raw);
  // "One more of that, and how do I pay?" is more than a question about Twiggy. Without a model, half an answer is better than none.
  // "I need a GST bill for my company" asks for more than the word "GST" tells.
  if (topic && (alone || (partsOf(raw).every(part => topicOf(part, false) || plainWords(part).split(' ').length < 3) && !unread(besides(raw, topic)).length))) return { by: 'service', topic };
  // "Sides for this": every word of it is known, so nobody has to ask a model.
  const beside = besideIn(raw);
  if (beside?.sure && !asksFor(raw, 'add') && partsOf(text.replace(/\baur (?=ky?a\b|kuch\b|koi\b)/g, '')).length < 2 && !/\d/.test(beside.wish) && !unread(beside.wish.replace(/\bdrinks\b/g, ' ')).length) return { by: 'beside', beside };
  const why = whyShut(raw) ? 'lid' : whySo(raw);
  if (why) return { by: 'why', of: why };
  const less = tooMuch(raw);
  if (less) return { by: 'less', of: less };
  const than = open ? thanIt(raw) : null;
  if (than?.sure) return { by: 'than', than };
  if (ownLimits.test(text)) return { by: 'limits' };
  // "Wrong dish, clear it" says what to do about it.
  if (unhappy(raw) && !(['remove', 'empty', 'swap', 'set', 'less', 'add'] as const).some(kind => asksFor(raw, kind))) return { by: 'sorry' };
  const total = text.replace(/[?.! ]+$/, '');
  if (contents.test(total)) return plan({ do: 'look', at: ['bill'], about: ['total'], test: null, sort: null });
  const offer = pending && (['widen', 'instead', 'add', 'switch'].includes(pending.kind) || (pending.kind === 'change' && !!pending.all));
  if (someKitchen(raw)) {
    // Once they say its name, that is enough for an answer.
    const asked = questionIn(withTheirName(raw, 'Dosa Point 1'));
    // Right after "the first kitchen in Pune opens at 10:00 am", "when do they open tomorrow?" is about every kitchen there.
    if (asked?.about.join() === 'hours' && allKitchens.test(previous.dialogue?.at(-1)?.[1] ?? '')) return { by: 'question', question: { ...asked, at: ['kitchens'] } };
    return { by: 'whose', ...(asked && ofKitchen(asked) && { question: { ...asked, at: [] } }) };
  }
  // "What can you do for 200 rupees?" is a wish.
  if (aboutGenie.test(total) && !termsIn(raw).length && !priceIn(raw) && minutesIn(raw) === null && !placesIn(text, 6).length && !allergiesIn(raw).declared) return plan({ do: 'talk', about: 'help' });
  // "Whatever it costs" asks for no price.
  const letsGo = [anyPrice, anyTime, anySpice, anyStars].some(pattern => pattern.test(text)) && !/[?？]/.test(text);
  // "Can it be vegetarian?" asks for dishes that are, as long as no single dish is in front of them.
  const canBe = !open && !previous.focus && !pending && /^(?:(?:and|but|ok|okay|hmm)[, ]+)*(?:can|could) (?:it|that|this|they|these|those) (?:all )?be (?:made )?(?:veg\w*|jain|spicy|mild\w*|less spicy)\??$/.test(text);
  const question = letsGo || canBe ? null : questionIn(raw) ?? (pending?.kind === 'about' && !wantsNo.test(text) ? answered(pending.question, raw, previous) : null);
  // Only a model can tell what "4 or more" is about. Without one, the facts are still an answer, but a test that leaves out the four is a wrong one.
  const loose = question && !question.about.includes('label') && hasSpareNumber(raw, question);
  // "What is the cheapest without dairy?" is more than a question about a label. To compare two labels is to read both.
  if (question && (!loose || (alone && !question.test)) && (question.sort || !termsIn(raw).some(term => term.sort)) && !/\b(?:better|than|except)\b/.test(text) && (question.about.includes('label') || !/\b(?:compare|difference|vs|versus|between)\b/.test(text))) return { by: 'question', question, ...(!alone && (unread(raw, previous.choices).length > 0 || deeper.test(text) || saysMore(raw) || (!!previous.orders?.length && question.about.includes('minutes') && /\b(?:my|mera|meri|mere|hamara)\b/.test(text) && termsIn(raw).length > 0)) && { more: true }) };
  // With an allergy, "can I have the second one?" asks whether it's safe.
  if ((previous.allergic || previous.filters?.exclude_allergens?.length) && /\b(?:can|could|may) (?:i|we) (?:please |just |also )?have (?:it|this|that|the)\b/.test(text) && sureOf(raw, false)?.does === 'choose') return { by: 'question', question: { at: [], about: ['label'], test: null, sort: null, safe: true } };
  const sure = sureOf(raw, !!offer);
  // With the total in front of them, "looks good, order it" is about the order and no longer about one dish. A model reads whether that is a yes.
  const review = !!pending && 'quote' in pending;
  const quoted = review && !alone;
  if (review && alone && ordersIt(raw)) return change('review');
  // "You know what I like" is about no dish when there is none in front of them.
  if (sure && !(sure.does === 'like' && !previous.choices?.length) && !(quoted && (sure.does === 'choose' || sure.does === 'like') && !placesIn(text, 6).length)) return { by: 'sure', sure };
  if (rules.affirmative || rules.approved || rules.saveLabels) return { by: 'yes' };
  if (alone && pending && 'quote' in pending && nearlyYes.test(text) && !termsIn(raw).length && !placesIn(text, 6).length && !/\d|\b(?:add|remove|delete|take|make|change|swap|replace|cancel|double|show|find|where|when|how|what|which|hata\w*|dikhao|kitn\w*|kab)\b/.test(text)) return { by: 'yet' };
  if (wantsNo.test(text)) return { by: 'no' };
  const command = commandOf(text);
  if (fresh.test(command)) return { by: 'fresh' };
  // "Sure" is a yes, and "sure?" is the opposite.
  if (doubtful.test(command) || /^sure ?\?+$/.test(text)) return { by: 'doubt' };
  const kitchenAt = command.match(/^(?:show (?:me )?|only |just )?(?:the )?(\w+) (?:kitchen|restaurant)(?: only)?$/)?.[1];
  const [at] = kitchenAt ? placesIn(kitchenAt + ' one', 6) : [];
  if (at) return { by: 'kitchen', place: at };
  // "Okay" picks none of them, so Genie asks once more how to say it.
  if ((pending ? pending.kind === 'clarify' : asksWhich(previous)) && nods.test(command)) return { by: 'sure', sure: { does: 'choose' } };
  // "The first one and the third" are both of them, when Genie has asked which.
  const several = asksWhich(previous) && severalOfThem.test(command) ? placesIn(command, previous.choices!.length) : [];
  if (several.length > 1 && several.every(n => n <= previous.choices!.length)) return change('add', { dish: several.map(n => 'S' + n).join(',') });
  // "The first or the second one" still leaves a choice.
  if (oneOfTwo.test(command)) return change('add');
  // "Two of those", right after the dish has landed on the order, is how many of it there should be. "Another one" is one more.
  const many = quoted ? numberIn(onlyNumber.exec(command)?.slice(1).find(Boolean) ?? '-') : 0;
  // "I have only 200" speaks of money.
  if (many > 0 && many <= 20) return change('set', { count: many });
  if (quoted && /^(?:(?:add|get me|give me|i(?:'ll| will) (?:have|take)|i want) )?another(?: (?:one|plate|portion))?(?: of (?:it|that|this|those|them|the same))?$/.test(command)) return change('more', { count: 1 });
  if (more.test(command)) return plan({ do: 'find', search: {}, free: [], more: true });
  if (reviews.test(command) && !(quoted && /\b(?:order|place|confirm|submit|proceed|continue)\b/.test(command))) return change('review');
  // "Order now" is close to a yes, so they hear what a yes would do.
  if (quoted && /^(?:order|buy|book)(?: (?:it|now|this|that))?$/.test(command)) return change('review');
  if (track.test(command)) return plan({ do: 'look', at: ['orders'], about: ['status'], test: null, sort: null });
  if (cancel.test(command)) return change('cancel');
  for (const pattern of set) { const n = numberIn(pattern.exec(command)?.[1] ?? '-'); if (n > 0 && n < 100) return change('set', { count: n }); }
  const extra = Number(plusMore.exec(command)?.[1] ?? 0);
  if (extra > 0) return change('more', { count: extra });
  if (/^(?:double|triple) (?:it|that|this)$/.test(command)) return change('set', { count: command.startsWith('d') ? -2 : -3 });
  for (const [pattern, { what, count }] of short) if (pattern.test(command)) return change(what, count ? { count } : {});
  const place = /^(?:swap (?:it )?for|replace (?:it )?with|switch kitchen to) (?:the )?(?:first|second|third|fourth|fifth|sixth)(?: (?:one|option|dish))?$/.test(command);
  if (place) return change('swap');
  if (/^remove line \d+$/.test(command)) return change('remove', { line: 'B' + command.match(/\d+/)![0] });
  // "Dal makhani with jeera rice" is two dishes, and no dish is both.
  // "Swap it for something milder": every word of it is known, so nobody has to ask a model.
  const two = quoted && !/[?？]\s*\S/.test(raw) ? sides(raw) : null;
  if (two && partsOf(raw).length < 2 && asksToSwap(raw) && termsIn(two.wanted).length && !unread(two.wanted).length && !/\d/.test(withoutKitchens(two.wanted)) && !placesIn(two.wanted, 6).length && !holdsBack(two.wanted.replace(/\b(?:not|no|without)\b/g, ' ')) && !/\b(?:then|phir|also|and)\b/.test(text)) return change('swap');
  const pair = pairIn(command);
  if (pair) return plan({ do: 'find', search: {}, parts: pair.map(name => ({ name, quantity: 1 })), free: [] });
  if (forMe.test(command)) return { by: 'best' };
  if (greetings.test(command)) return plan({ do: 'talk', about: 'hello' });
  if (help.test(command)) return plan({ do: 'talk', about: 'help' });
  if (thanks.test(command)) return plan({ do: 'talk', about: 'thanks' });

  const [first, ...others] = termsIn(raw);
  if (first?.meaning?.is === 'allergen' && !others.length && first.wants === null && plainWords(text) === first.said && !isDrink(first.said)) {
    return open ? { by: 'question', question: { at: [], about: ['label'], test: { with_any: first.meaning.labels }, sort: null } } : { by: 'word', term: first };
  }

  // An allergy, or how they eat, and not a word more.
  const { avoid, declared } = allergiesIn(raw);
  const left = dishWords(text.replace(/\b(?:allergic|allerg(?:y|ies)|intolerant|intolerance|avoid(?:ing)?|exclude|nothing|leave|serious(?:ly)?|very|badly|severely|remember|keep|always|never|have|got|any|all|products?|with|but|lekin|same|bina|ab|something|anything|thats|that's|don't|dont|do not|can't|cant|cannot)\b/g, ' '));
  if ((avoid.length || declared) && !left && !/\d|\b(?:add|swap|replace|remove|order|put|make|buy|choose|pick)\b/.test(text) && !placesIn(text, 6).length && !termsIn(raw).some(term => term.sort || (term.meaning!.is !== 'allergen' && term.wants !== false) || (term.meaning!.is === 'allergen' && term.wants === true)) &&
    // "Yes, if there are no nuts in it" asks about what is on the order.
    !(quoted && /\b(?:if|agar)\b/.test(text))) return { by: 'allergy' };
  if (eats(raw) && !dishWords(text.replace(/\b(?:pure|shudd?h|strictly|strict|vegetarians?|shakahari|egg[ei]tarians?|vegans?|jains?|log|meat|hu|hoon)\b/g, ' ')) && !/\d/.test(text) && termsIn(raw).every(term => !term.sort && ['mark', 'allergen'].includes(term.meaning!.is))) return { by: 'diet' };

  const food = foodAt(text.replace(/\?$/, ''));
  const kitchen = food ? null : kitchenOnly(text.replace(/\?$/, ''));
  if (kitchen) return find({ with: [kitchen] });
  const words = onlyMenu(food ?? raw, previous);
  if (words) return find({ with: words });
  const guess = plainWords(text.replace(/\bnon[ -]veg/g, 'nonveg')).split(' ').filter(word => !asksToSee.has(word));
  // "Mild and veg" is a wish for the model, and nothing that anybody would call a dish.
  const wish = guess.every(word => ['and', 'or', 'aur', 'ya', 'portion', 'portions'].includes(word) || !['name', 'unsaid'].includes(meaningOf(word).is));
  if (alone && !wish && guess.length && guess.length <= 3 && !/[?\d]/.test(text) && guess.every(word => /^[a-z]{3,}$/.test(word) && !common.has(word) && numberIn(word) < 1) && !termsIn(text).some(term => term.sort || term.wants === false)) {
    // "Tangy and sweet" is two things about one dish.
    const both = guess.filter(word => !['and', 'aur'].includes(word));
    const name = both.join(' ');
    return both.length < guess.length ? find({ with: both }) : guess.some(inName) || isQuality(name) || elsewhere(name) ? find({ with: [name] }) : { by: 'name', name };
  }
  return null;
}
/**
 * Words that code has no meaning for, such as "protein", "the same wok" or "for my company". Whoever answers without them answers
 * something else.
 */
export function unread(raw: string, dishes: { dish_name: string }[] = []): string[] {
  const text = tidy(withoutKitchens(raw));
  const known = new Set([...termsIn(text).flatMap(term => term.said.split(' ')), ...dishes.flatMap(dish => plainWords(dish.dish_name).split(' '))]);
  return plainWords(dishWords(text)).split(' ').filter(word => word.length > 2 && !/^\d/.test(word) && !known.has(word) && !inName(word) && !common.has(word) && !asksToSee.has(word) && !ofQuestions.has(word));
}
/** "Do they all cost the same?" and "which one is here first?" compare dishes, and "what is left for me?" looks for some. */
const deeper = /\b(?:comes? with|served with|(?:ke |iske |uske )?saath (?:mein |me )?(?:kya|kaun\w*|aat\w*|milt\w*)|same|similar|different|left|pehle (?:kaun\w*|pahunch\w*|aay\w*)|kaun\w* (?:sabse )?pehle|which (?:one |dish )?(?:comes|arrives|gets here|is here|will be here|reaches) (?:me )?first)\b/;
/** "I can't have dairy. Which salads can I take?" has a wish in front of the question. */
const saysMore = (raw: string) => {
  const sentences = raw.split(/(?<=[.!?])\s+/).filter(part => part.trim());
  return sentences.length > 1 && sentences.slice(0, -1).some(part => !part.includes('?') && termsIn(part).some(term => !term.sort));
};
/** What may stand around the dishes when somebody has them put on the order: "please add … to my order", "… daal do". */
const aroundAdds = new Set(('add put order please pls plz ok okay yes haan so now just then genie hey hi can could would will you u me us i we to my the a an of for from in on into order cart basket bill and aur n plus with some bhai yaar ji ' +
  'kar karo kardo do de dena dedo dijiye daal daalo dal dalo jod jodo mangwa mangwao mangwado manga mangao lena lelo lo mujhe mere mera liye hai hain abhi x plate plates portion portions serving servings piece pieces bowl bowls').split(' '));
/**
 * The dishes in a message that does nothing but put them on the order, each in their own words: "one dabeli" and "one pav bhaji". Null
 * when it says anything else. Every dish is a thing of its own, and nobody has to ask a model which is which.
 */
export function onlyAdds(raw: string): string[] | null {
  const text = tidy(raw).replace(/[.!]+$/, '');
  if (/[?？₹]/.test(text) || !surely.test(text) || !asksFor(raw, 'add') || holdsBack(raw)) return null;
  const terms = termsIn(text);
  if (!terms.length || !terms.every(({ said, sort, meaning, wants, or }) => !sort && meaning?.is === 'name' && onTheMenu.has(said) && wants !== false && !or) || new Set(terms.map(term => term.said)).size < terms.length) return null;
  const dishes: string[] = [];
  let left = plainWords(text);
  for (const { said } of terms) {
    left = left.replace(new RegExp(`(?:\\b${count} (?:(?:x|plates?|portions?|servings?|pieces?|bowls?|of|the) ){0,3})?\\b${said}s?\\b(?: x ?(\\d{1,2})\\b)?`), (_all, n?: string, x?: string) => { dishes.push((n ?? x ? (n ?? x) + ' ' : '') + said); return ' , '; });
  }
  // "Two dabeli and three", "one more" and "something sweet" leave a word that says more than that.
  return dishes.length === terms.length && left.split(/[\s,]+/).every((word, i, all) => !word || (aroundAdds.has(word) && !(word === 'do' && !/^(?:kar|de|daal|dal|jod|mangwa|manga|laga)$/.test(all[i - 1] ?? '')))) ? dishes : null;
}
/** "The cheapest", "sabse sasta", "the most expensive". "The cheaper one" is one of two that they see. */
const isMost = ({ sort, said }: Term, raw: string) => !!sort && (/(?:\w{2}est|best)\b|^(?:most|least|top|highest|lowest|sabse)\b/.test(said) || new RegExp(`\\bsab ?se (?:zyada |jyada )?${said}\\b`).test(tidy(raw)));
/** Whether they want the most of something on their order: "add the cheapest one". `any` way to ask for it is enough: "give me the cheapest one". */
export const addsTheMost = (raw: string, any = false) => (any || surely.test(tidy(raw))) && asksFor(raw, 'add') && !holdsBack(raw) && termsIn(raw).some(term => isMost(term, raw));
/** "Get me the cheapest thing you have" speaks of everything. "Which one is the cheapest?" may well be about the dishes they see. */
export const speaksOfTheMost = (raw: string) => !/[?？]|^\W*(?:what|which|who|how|why|where|when|is|are|do|does|kya|kaun\w*|kitn\w*)\b/i.test(raw) && termsIn(raw).some(term => isMost(term, raw));
/**
 * "Add the cheapest one", "order the most expensive dish now", "sabse sasta dessert add kar do": the search that finds it, and how many of it.
 * Null when there is anything else in the message.
 */
export function theMost(raw: string): { sort: Sort; search: Find['search']; quantity?: number } | null {
  if (!addsTheMost(raw, true) || partsOf(raw).length > 1) return null;
  const [terms, counts] = [termsIn(raw), countsIn(raw)];
  const [first, ...more] = terms.filter(term => term.sort);
  const kinds = terms.filter(term => !term.sort);
  if (!first || !isMost(first, raw) || more.length || counts.length > 1 || kinds.some(term => term.wants === false || term.or || !['name', 'cuisine', 'mark', 'taste'].includes(term.meaning!.is)) || kinds.filter(term => term.meaning!.is === 'name').length > 1) return null;
  // "Under 200" and "for my colleagues" are for somebody who can read all of it.
  if (priceIn(raw) || minutesIn(raw) !== null || kitchensIn(raw).length || placesIn(tidy(raw), 6).length || unread(raw).some(word => !/^(?:menu|city|town|list|available|whole|entire|whatever|whichever|sabse|kar|karke|karein|kijiye)$/.test(word))) return null;
  return { sort: first.sort!, search: terms.reduce((all, term) => plus(all, term), {} as Find['search']), ...(counts[0]! > 1 && { quantity: counts[0] }) };
}
/** Words that only make a question of it. */
const ofQuestions = new Set(('dene dena deni denge kaise ' + 'dish dishes food item items meal meals label labels allergen allergens allergy allergies allergic ingredient ingredients contain contains containing contained inside include includes included safe okay eat eaten eating free friendly suitable milk please check read list listed content contents ' +
  'minute minutes hour hours long wait arrive arrives arrival reach reaches deliver delivered delivery away far near nearest distance rating ratings rated star stars spice spicy level heat mild price prices cost costs costing pay total amount bill open opens opening close closes closing closed until till today tomorrow tonight timing timings ' +
  'khana khaana khaani khaate khata khati khaa sakta sakti sakte hota hoti hote milta milti andar daala daali dala wajah itna itni kitna baje khulta khulega band dekho dekh padho padhkar batana bataiye bataye bataaye lagega lagegi lagta lagti aayega aayegi pahunchega pahunchegi ' +
  'compare compared difference diff differ between kis kiski kiska kiske khula khuli khule door cheez cheezein travel well kid sister brother friend friends guest guests log burn mouth tongue try tried asking wondering wonder avoid avoids avoiding skip took take taking doubled double twice lun loon banega bana bani mili mila maine kiya ' +
  'jain jains frndly rite right ther digest ordered forgot forget say said tell told left leave everyone someone somebody person myself lower higher same similar different names name called ' +
  'order orders placed status where when much many whether anything something nothing people person kids child children son daughter wife husband mother father mom dad baby').split(' '));
const either = new Set('or and aur ya either whichever whatever both bhi doesnt dont isnt matter mind care farak nahi padta chalega chalegi fine toh portion portions plate plates serving servings size'.split(' '));
/** Whether a message has nothing in it but wishes that a menu can answer: "large or special, doesn't matter". No model can say that it's about something else. */
export function onlyWishes(raw: string): boolean {
  const terms = termsIn(raw);
  const said = new Set(terms.flatMap(term => term.said.split(' ')));
  return terms.length > 0 && terms.every(term => term.wants !== false) && plainWords(tidy(raw)).split(' ').every(word => said.has(word) || asksToSee.has(word) || either.has(word));
}
/** Words that nobody would call a dish. */
export const noFood = (words: string) => !listed(words) && !isKitchen(words) && plainWords(words).split(' ').every(word => common.has(word) || asksToSee.has(word));
const common = new Set(('midnight noon early late dawn medium add remove delete swap replace set make put take choose select change double cancel order orders track checkout review preview place confirm bill cart basket total price cost cheap time minutes hour quick fast slow open close closed kitchen kitchens restaurant ' +
  'first second third fourth fifth sixth last one two three four five six this that these those here there what which who when where why how does did are was were will can could should would may might not never none nothing yes sure fine great good bad better best worst ' +
  'surprise idea ideas advice suggest suggestion recommend hungry starving bored happy sad sorry morning evening night weather joke story name address phone money pay payment card cash coupon discount offer delivery deliver driver refund help human agent talk speak call again more less other another else everything ' +
  'only just ones too also very really quite pretty bit little lot lots many few both either neither each every same such than then now later soon already still even because since until while after before about around over under up down out off into been being have has had done got gets getting going gone come comes came ' +
  'like likes love wants wanted needs lets makes made takes say says said tell told know think feel try use look looks keep nah nope yeah yep instead actually btw watcha maybe perhaps fine okay cool please pls im ill ive its thats whats youre dont cant wont isnt arent doesnt didnt let hey hello hmm wow lol omg ' +
  'sirf bas toh hi abhi aaj kal phir fir ab tab jab agar lekin magar kyunki kyun kaisa kaisi kidhar idhar udhar yahan wahan zyada thoda thodi thode bahut bohot kaafi sab sabhi koi kuch woh yeh isko usko mujhko mujhe hume humko tumhe aapko apna apne apni karo karna karta karti karun hoga hogi mil milega milegi rakho ' +
  'dono wahi wahin yahi yahin dobara accha acha achha pata samajh matlab chalo chal raha rahi rahe gaya gayi gaye wala wale wali se ko ka ke ki ne pe par mein ' +
  'their theirs them they themselves her him his she he our ours your yours who whom whose go goes ago big bigger biggest small smaller smallest large largest wait waiting right wrong person people someone somebody anyone nobody anybody stuff bro dude buddy sir madam boss ' +
  'thing things stuff kya kaun kab kaise kahan kitna kitne kitni nahi mat haan aur ya bhi bhai yaar accha theek batao bata mera meri mere aap tum main hum').split(' '));

/** The option that somebody picks, by its label, its place or the word that makes the difference. */
function chosen(text: string, options: Option[]): Option | undefined {
  const plain = (words: string) => plainWords(words).replace(/^(?:the|a) /, '');
  const same = options.find(option => plain(option.label) === plain(text));
  if (same) return same;
  if (options.length === 1) return willing.test(text) ? options[0] : undefined;
  const [spot, ...others] = placesIn(text, options.length);
  if (spot && !others.length && text.split(' ').length <= 4) return options[spot - 1];
  const own = options.filter(option => text.split(' ').length <= 3 && plain(option.label).split(' ').some(word => plain(text).split(' ').includes(word) && options.every(other => other === option || !plain(other.label).split(' ').includes(word))));
  return own.length === 1 ? own[0] : undefined;
}
