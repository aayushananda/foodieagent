import type { Cart, SearchInput } from '../contract.ts';
import { plainWords } from '../names.ts';
import { isQuality } from '../silent.ts';
import { sweets } from '../wants.ts';
import { asksFor } from './change.ts';
import { eats, minutesIn, priceIn, termsIn } from './heard.ts';
import { light, nearest } from './light.ts';
import { amountsIn } from './measure.ts';
import { partsOf, tidy } from './read.ts';

// "Get me my usual" and "I'm hungry" name no dish. The first one is about their own orders from before, and the second one is worth a question.

/** How they speak of what they order most. */
const most = /\b(?:usual|usuals|(?:mera|meri|mere|apna|apni) wal[aei]|hamesha wal[aei]|roz wal[aei]|(?:my|mera|meri) (?:favou?rite|fav|regular)(?: (?:order|dish|one|food|khana))?|(?:what|jo|(?:the|that) (?:one|thing|dish|food|order)) (?:i|main|mai|hum|we) (?:always|usually|normally|mostly|hamesha|roz|aksar)(?: \w+)?|jo (?:hamesha|roz|aksar)(?: \w+){0,2}|(?:what|jo) (?:i|we) (?:order|get|have|eat) (?:most|the most|every time|all the time|usually|always|normally))\b/;
/** And of the last thing they ordered. */
const last = new RegExp('\\b(?:' + ['re-?order(?!\\w)', 'repeat (?:my |the |that |it|this )?(?:last |previous |old )?(?:order|one|meal)?', '(?:same|exact(?:ly)?) (?:\\w+ )?(?:as|like) (?:last|before|yesterday|the last|my last|the other|previous|earlier)(?: (?:time|order|night|day|one|week))?',
  '(?:order|get|give|send|bring|want|have|add)(?: me| us)? (?:the |my )?same(?: (?:thing|order|food|dish|again|one))+', '(?:what|(?:the|that) (?:one|thing|dish|food)|whatever|jo|wo[h]? jo) (?:i|we|maine|humne) (?:had|got|ordered|ate|took|mangaya|mangwaya|khaya|order kiya)(?: tha| thi)?(?: (?:last|before|yesterday|kal|pichh?l[aei]|the last|earlier|the other)(?: (?:time|night|week|baar|day))?)?',
  // "The last one" is the last one on the table. "My last one" isn't.
  '(?:my|the|mera|mere|meri) (?:last|previous|pichh?l[aei]) (?:order|meal)(?: (?:again|once more|phir se|dobara))?', '(?:(?:my|mera|mere|meri) (?:last|previous|pichh?l[aei]) one|the (?:last|previous) one (?:again|once more))', '(?:the|that|my) (?:dish|one|order|food|meal|thing) (?:from|of) (?:last (?:time|week|night)|before|yesterday)', 'wahi (?:purana|purani|pichh?l[aei]) (?:order|khana|wal[aei]|dish)', '(?:last|pichh?l[aei]) (?:time|baar) (?:wal[aei]|jais[aei]|ki tarah)', 'pichh?l[aei] (?:baar|order)(?: \\w+)*? (?:wal[aei]|dobara|phir se|repeat|jais[aei])',
  '(?:wahi (?:\\w+ ){0,4})?jo (?:(?:main|maine|humne|hum) )?(?:pichh?l[aei]|last) (?:baar|time|order)(?: \\w+){0,4}', '(?:the )?same (?:thing |dish |food |order |one |meal )?(?:that |which )?(?:i|we) (?:had|got|ordered|ate|took)(?: (?:last|before|yesterday|earlier|the other)(?: (?:time|night|week|day))?)?', 'wahi (?:order |khana |wal[aei] )?(?:phir se|phir|fir se|fir|dobara|repeat)'].join('|') + ')\\b');
/** Words around it that change nothing: "get me my usual", "mera usual mangwa do". */
const around = new Set(('get me us my the a an please pls i we want would like will have take order give send bring add can could you your do de do kar karo dijiye mangwa manga mangao mangwao bhej bhejo laga lagao lao la hi hey hello genie bhai yaar ji ok okay yes haan sure just only bas sirf today aaj now abhi again phir se ' +
  'hmm hm um uh oh no nope repeat well actually so mera meri mere apna apni wala wali wale chahiye hai one it that this thing dish food khana mujhe hume ll d need let lets s go with for tonight dinner lunch breakfast to eat ka ke ki ko once more so then last previous order purana purani').split(' '));
/** Their own orders from before, when a message is about nothing else. */
export function ofBefore(raw: string): 'usual' | 'last' | null {
  const text = tidy(raw).replace(/[.!?]+$/, '');
  if (/\b(?:track|where|cancel|status|when|kahan|kab|not|don'?t|never|nahi|mat|how much|what (?:is|was|are)|kya)\b/.test(text) || priceIn(text)) return null;
  const which = last.test(text) ? 'last' : most.test(text) ? 'usual' : null;
  if (!which) return null;
  const left = text.replace(which === 'last' ? last : most, ' ').replace(most, ' ').replace(/[^\w']+/g, ' ');
  return plainWords(left).split(' ').every(word => !word || around.has(word)) ? which : null;
}
/** Whether it is a part of the message, next to something else. */
export const speaksOfBefore = (raw: string) => (last.test(tidy(raw)) ? 'last' as const : most.test(tidy(raw)) ? 'usual' as const : null);
/** "My last order was bad, so show me other kitchens" and "something different from last time" speak of it, and want something else. */
const somethingElse = /\b(?:cancel\w*|track|where|status|kahan|not|don'?t|nahi|mat|bad|worst|terrible|horrible|awful|disappointing|wrong|stale|bekar|bekaar|bakwas|kharab|different|else|unlike|similar|instead|than|except|doosr[aei]|dusr[aei]|alag)\b|\bothers?\b(?! (?:day|night|time|week|evening))/;
/** Their own order from before, when that is what they'd like. */
export const wantsBefore = (raw: string) => (somethingElse.test(tidy(raw)) ? null : speaksOfBefore(raw));

export type Before = Pick<Cart, 'restaurant_id' | 'restaurant_name' | 'lines'>;
/** The dish and the kitchen that they order most, with as many portions as they mostly take. Orders come newest first, and the newer one wins a tie. */
export function mostOrdered(orders: Before[]): Before | null {
  const seen = new Map<string, { order: Before; line: Cart['lines'][number]; portions: number[] }>();
  for (const order of orders) for (const line of order.lines) {
    const known = seen.get(line.dish_id) ?? { order, line, portions: [] };
    seen.set(line.dish_id, known);
    known.portions.push(line.quantity);
  }
  const [best] = [...seen.values()].sort((a, b) => b.portions.length - a.portions.length);
  if (!best) return null;
  const often = (n: number) => best.portions.filter(other => other === n).length;
  const [quantity] = [...new Set(best.portions)].sort((a, b) => often(b) - often(a) || a - b);
  return { ...best.order, lines: [{ ...best.line, quantity: quantity! }] };
}

const meal = /\b(?:breakfast|lunch|dinner|supper|brunch|meals?|khana|khaana|khane|food|bhook\w*|bhukh\w*|hungry|hunger|starving|starved|famished|peckish|snacky|eat|eating|eaten|ate|pet (?:khaa?li|mein chuh\w*)|khaun|khaunga|khaungi|khaye|feed|fed|order (?:me |us )?(?:something|anything)|khila\w*|nashta|naashta|munch|bite)\b/;
const idle = new Set(('tired exhausted sleepy lazy bored long day week busy working worked work shift cook cooking cant cannot dont didnt havent been t ve back order get give bring send find me us my our some something anything a an the to for of i im am ill id we are is it want need would like love could can you your please pls plz so very really super bit little quite too kind now right tonight today here home everyone family guys folks evening morning night afternoon late early dinner lunch breakfast supper brunch ' +
  'feed fed help out rahi mangwana mangwani mangana mangani meal meals food foods eat eating hungry hunger starving starved famished peckish nice good tasty yummy delicious great proper decent munch bite have having feel feeling fancy get got time lets let s d ll m re just only hi hey hello genie twiggy bhai yaar ji ok okay well then and ' +
  'bhook bhookh bhukh lagi laga lag rahi raha hai hain hoon hun ho khana khaana khane khila khilao khilado do de dijiye kuch kucch mangwa manga mangao mangwao order karo kar karna karni chahiye mujhe hume humein hum main mai mera ka ke ki ko liye aaj raat shaam dopahar subah abhi accha achha badhiya bahut bohot bada badi zor jor se mast nashta naashta karwa de dena la lao laao').split(' '));
const wishing = /\b(?:order|get|give|bring|send|need|want|like|have|please|pls|plz|can|could|let|lets|time|mangwa\w*|manga\w*|chahiye|help|feed|do|de|dedo|dijiye|karo|khila\w*|hungry|hunger|starv\w+|famished|peckish|bhoo?kh?|bhukh|eat|khane|khana|feel\w*)\b/;
/** "Order me some dinner", "I'm so hungry", "bhook lagi hai": they want to eat, and have said nothing about what. */
export function unclear(raw: string): boolean {
  const text = tidy(raw).replace(/[.!?]+$/, '');
  const words = plainWords(text.replace(/[^\p{L}\p{N}' ]+/gu, ' ')).split(' ');
  return meal.test(text) && wishing.test(text) && words.every(word => idle.has(word)) && says(text);
}
/** "I'm not hungry", "no dinner for me", "khana nahi chahiye". "I don't know what to eat" is still hungry. */
const full = /\b(?:not|no longer|never|isn'?t|aren'?t|wasn'?t)(?: \w+){0,2} (?:hungry|peckish|starving|eating)\b|\b(?:don'?t|do not) (?:really )?(?:want|need|feel like|fancy)(?: (?:to|any|eat|eating|have|order|ordering|some|more))* (?:food|dinner|lunch|breakfast|meals?|khana|eat|eating|anything)\b|\bno (?:more )?(?:food|dinner|lunch|breakfast|meals?)\b|\b(?:bhoo?kh?|bhukh|khana|khaana|dinner|lunch|nashta)(?: \w+)? (?:nahi|nahin|mat)\b|\balready (?:ate|eaten|had)\b/;
/** They speak of food, and say nothing about which. */
export const wantsFood = (raw: string) => meal.test(tidy(raw)) && !full.test(tidy(raw)) && says(tidy(raw).replace(/\bpet (?:khaa?li|mein chuh\w*)/, ' '));
/** What has been, a condition, and another time than now set no limit: "you said 30 minutes", "go ahead if it's under 300", "order it in an hour". */
const noLimit = /\b(?:took|was|were|late|ago|already|yesterday|last (?:time|night|week)|said|told|promised|paid|waited|waiting|kal|pichhl\w*|if|unless|agar|provided|as long as|later|after|baad|not (?:now|yet|before))\b|\b(?:right|correct|isn't it|won't it|na) ?\?|\b(?:order|place|book|schedule|remind|call|start|cook)\b[^,.;?!]*\bin (?:\d+|an?|half|one|two)\b/;
/** "Is it spicy?" and "why does it take 40 minutes?" ask about something. "What can I have for 200?" is a wish. */
const asksAbout = /^(?:(?:and|but|so|ok|okay) )*(?:is|are|does|did|do (?:they|these|those)|why|how|which|who|when|where|kyu?n?|kyon|kaise|kitn\w+)\b/;
const asMinutes: [RegExp, string][] = [[/\bhalf an? hour\b|\bhalf hour\b/g, '30 minutes'], [/\b(?:an|one) hour\b/g, '60 minutes']];
/**
 * "All I can spend is 500", "the match begins in half an hour, and we want to be eating by then", "keep the food mild", "we're all Jain": they set a
 * limit for the food that they want. It holds, whatever a model makes of the rest.
 */
export function setsLimit(raw: string): boolean {
  const text = tidy(raw);
  if (eats(raw)) return true;
  if (full.test(text) || noLimit.test(text)) return false;
  const parts = partsOf(asMinutes.reduce((left, [words, minutes]) => left.replace(words, minutes), text)).filter(part => !asksAbout.test(part));
  const sided = parts.some(part => amountsIn(part).some(({ field, range }) => ['total_inr', 'eta_minutes'].includes(field) && (range.at_most ?? range.under) !== undefined));
  return sided || ((meal.test(text) || wishing.test(text)) && (priceIn(text) !== null || parts.some(part => termsIn(part).some(({ meaning, sort }) => !sort && ['taste', 'mark'].includes(meaning?.is ?? '')))));
}
/** "No idea what", "I can't decide". */
const undecided = /\b(?:no idea|not sure|unsure|(?:i )?(?:don'?t|do not|dunno|can'?t|cannot) (?:really )?(?:know|decide|say))(?: (?:what|which)(?: (?:to (?:eat|have|order|get)|i want))?)?\b/g;
/** Nothing in it that a menu could answer, and nothing to do to an order. */
export function says(raw: string): boolean {
  const text = raw.replace(undecided, ' ');
  if (termsIn(text).length || priceIn(text) || minutesIn(text) !== null) return false;
  // "Breakfast" by itself is a word to look for, and no menu says which dishes are good for it.
  if ((/^\W*\w+\W*$/.test(text) && isQuality(text.replace(/\W/g, ''))) || /\b(?:good|nice|best) for\b/.test(text)) return false;
  if ((['remove', 'swap', 'set', 'more', 'less', 'empty', 'cancel'] as const).some(kind => asksFor(text, kind))) return false;
  return !/\b(?:show|see|find(?! (?:me|us) (?:something|anything|food|dinner|lunch|breakfast|a meal)\b)|search|browse|looking|list|menu|everything|all(?! (?:day|morning|night|week|evening|afternoon|of us)\b)|options?|available|what(?! (?:to|a|should|shall|do (?:we|i) (?:do|eat|get|order))\b)|which|kya(?! (?:khau|mangwau|mangau|khaye|mangwaye|mangaye|order karu)\w*)|dikha\w*|sab|surprise|recommend|suggest\w*|choose|decide|best|popular)\b/.test(text);
}
/** They leave it to Genie after such a question. */
export const anyOfThem = /^(?:(?:oh|um|hmm+|well|no|ok(?:ay)?|genie|yaar|bhai)[, ]+)*(?:any(?:thing|one|of (?:them|these))?|whatever|whichever|either|both|all|you (?:choose|decide|pick)|surprise me|kuch bhi|koi bhi|jo bhi|(?:i )?(?:don'?t|do not) (?:know|mind|care)|no (?:idea|preference)|pata nahi)(?: (?:is (?:fine|ok(?:ay)?)|works?|will do|chalega|de do|khila do|mangwa do|please|yaar|bhai|really))*$/;

type Idea = { label: string; en: string; hi: string; search: SearchInput; /** When nobody here has any of it. */ or?: Idea };
const ideas = {
  spicy: { label: 'Something spicy', en: 'something spicy', hi: 'kuch teekha', search: { with: ['spicy'] } },
  light: { label: 'Something light', en: 'something light', hi: 'kuch halka', search: light,
    or: { label: 'Something mild', en: 'something mild', hi: 'kuch kam teekha', search: nearest } },
  sweet: { label: 'Something sweet', en: 'something sweet', hi: 'kuch meetha', search: { cuisine: sweets } },
  south: { label: 'South Indian', en: 'something South Indian', hi: 'kuch South Indian', search: { cuisine: 'South Indian' } },
  north: { label: 'North Indian', en: 'something North Indian', hi: 'kuch North Indian', search: { cuisine: 'North Indian' } },
  street: { label: 'Street food', en: 'some street food', hi: 'kuch street food', search: { cuisine: 'Street Food' } },
} satisfies Record<string, Idea>;
/** What people feel like at this hour in India. Every list has more than are asked for, because not all of them can be had everywhere. */
const hours: { until: number; en: string; hi: string; ideas: Idea[] }[] = [
  { until: 5, en: "It's late.", hi: 'Raat kaafi ho gayi hai.', ideas: [ideas.light, ideas.sweet, ideas.spicy, ideas.street] },
  { until: 11, en: "It's breakfast time.", hi: 'Naashte ka time hai.', ideas: [ideas.south, ideas.light, ideas.street, ideas.sweet] },
  { until: 16, en: "It's lunch time.", hi: 'Lunch ka time hai.', ideas: [ideas.spicy, ideas.light, ideas.north, ideas.south] },
  { until: 18.5, en: "It's snack time.", hi: 'Snacks ka time hai.', ideas: [ideas.street, ideas.sweet, ideas.spicy, ideas.light] },
  { until: 23, en: "It's dinner time.", hi: 'Dinner ka time hai.', ideas: [ideas.spicy, ideas.light, ideas.north, ideas.south] },
  { until: 24, en: "It's late.", hi: 'Raat kaafi ho gayi hai.', ideas: [ideas.light, ideas.sweet, ideas.spicy, ideas.street] },
];
/** `time` is the clock in India, "19:30". */
export function mealAt(time: string) {
  const [h, m] = time.split(':').map(Number);
  return hours.find(({ until }) => h! + m! / 60 < until) ?? hours[0]!;
}
