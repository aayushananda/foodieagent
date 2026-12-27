import { plainWords } from '../names.ts';
import { minutesIn, priceIn, termsIn } from './heard.ts';
import { hasHindi, language } from './language.ts';
import type { About, Find, Look, Change, Talk } from './plan.ts';
import { tidy } from './read.ts';
import { answerTo, isTopic } from './service.ts';

// Two things that no search can answer: what no menu says, and what Twiggy can't do. A model names them in a few words, in the
// customer's language, and Genie says so in one sentence. It never promises to do it later, and never offers a button for it.

/** Words that say nothing about what is asked, also the ones that only point at a dish. */
const idle = new Set(('if whether how much many what which who when where why that the a an is are it its this these those they them there any all of for to in on at with has have having had contain contains containing do does can could be been or and not no from as by about ' +
  'first second third fourth fifth sixth last other than pehla pehli pehle doosra doosri doosre dusra dusri dusre teesra teesri teesre chautha chauthi aakhri wala wali wale ' +
  'dish dishes food item items meal meals one ones ki kya koi kaun kaunsa kaunsi kaunse kitna kitni kitne yeh ye yah woh is ismein isme inmein hai hain ho hota hoti hote mein me ka ke ko se par aur ya nahi').split(' '));
const content = (words: string) => plainWords(tidy(words)).split(' ').filter(word => word && !idle.has(word));
/** Words for what every dish has on the menu. */
const columns = new Set(('price prices priced cost costs costing daam paisa paise total totals sum amount bill minute minutes time times delivery arrive arrives arrival spice spicy spiciness heat rating ratings rated distance far farther near nearer nearest close closer closest paas door zyada label labels listed ' +
  'veg vegetarian size sizes cuisine kitchen kitchens restaurant hours open free level portion portions plate plates two three four five six do teen chaar paanch order orders cheap cheaper cheapest expensive quick quicker quickest same different both ' +
  'difference between diff compare compared comparison versus vs gap more less long until till whole door my mine take takes left eta deliver delivered delivery home get gets reach reaches come comes jaldi der lagega lagta poora pura ghar pahunchega aayega').split(' '));
/** Words that ask what kind of milk, nuts or flour it is, and not whether there is any. */
const beyond = /\b(?:pasteuri[sz]ed|organic|a2|raw|roasted|boiled|homemade|home made|fresh\w*|frozen|toned|skimmed|full cream|low fat|fat free|lactose|vegetable|plant|cow\w*|buffalo\w*|goat\w*|desi|brand\w*|amul|mother dairy|whole ?wheat|multi ?grain|refined|maida|quality|imported|local\w*|farm\w*|cage|free range|size|big|small|many|much|kitn\w*|kaun\w*|kis|kaise|which|what (?:kind|type|sort|brand|colou?r))\b/i;
/** Whether the menu does say this, such as "if it has nuts" or "how spicy the dosa is". Then nobody may deny it. */
function onTheLabel(words: string): boolean {
  // No menu gives a reason for anything, or tells what else goes through the same pan.
  if (/\b(?:why|reason|kyu?o?n?|kyon|kis ?liye|wajah|traces?|same (?:\w+ )?(?:wok|pan|oil|pot|kadh?ai|tawa|grill|fryer|kitchen|utensils?|spoon)|separate\w*|cross|contaminat\w*|alag (?:bartan|kadh?ai|tawa|tel|chamm?ach|kitchen|se))\b/i.test(words)) return false;
  // What lies next to a dish on the plate is on no menu: "which chutney comes with the idli".
  if (/\b(?:which|what|kaun\w*|kya|kis)\b.*\b(?:comes?|served|given|gets?|saath) (?:with|aat\w*|milt\w*|mein)\b/i.test(words)) return false;
  const terms = termsIn(words);
  // What is on a label is read from the label, whatever else stands around it.
  if (/\ballerg|\blabel/i.test(words) || priceIn(words) || minutesIn(words) !== null) return true;
  // "If it's made from pasteurised milk" asks more than whether there is milk in it.
  if (terms.some(term => term.meaning?.is === 'allergen')) return !beyond.test(words);
  // "Healthy" is a kind of kitchen, and says nothing about a dish.
  const known = new Set(terms.filter(term => !/^health/.test(term.said)).flatMap(term => (term.sort || term.meaning!.is !== 'unsaid' ? term.said.split(' ') : [])));
  return content(words).every(word => known.has(word) || columns.has(word) || /^\d+$/.test(word));
}
const topics: [RegExp, About][] = [[/\b(?:pric\w*|cost\w*|daam|paise|rupees|expensive|cheap\w*|mehng\w*|sast\w*)\b/i, 'price'], [/\b(?:how far|far(?:ther|thest)?|distance|km|dur|duri|near\w*|clos(?:er|est)|paas)\b/i, 'km'],
  [/\b(?:minutes?|time|eta|how long|kitni der|fast\w*|quick\w*|soon\w*|jaldi)\b/i, 'minutes'], [/\b(?:rating|rated|stars?)\b/i, 'rating'], [/\b(?:spic\w*|teekh\w*|mirch\w*)\b/i, 'spice'], [/\b(?:size|portion size)\b/i, 'size'],
  [/\b(?:contain\w*|label\w*|allergens?)\b/i, 'label'], [/\b(?:open(?:s|ing)?|clos(?:e|es|ing)|hours|khul\w*|(?:service|serving|kitchens?) (?:\w+ )?(?:begins?|starts?)|(?:begins?|starts?) (?:serving|service))\b/i, 'hours']];
/** What of the menu these words are about: "how far the kitchen is". */
export const topicsIn = (words: string): About[] => topics.flatMap(([pattern, topic]) => (pattern.test(words) ? [topic] : []));
const others: Partial<Record<About, RegExp>> = {
  diet: /\b(?:veg|vegg?ies?|non ?veg|vegetarian|eggetarian|vegan|jain|meat|fish|diet)\b/i, label: /\b(?:allerg\w*|label\w*|contain\w*)\b/i, kitchen: /\b(?:kitchen|restaurant|place|where|who|kahan|kaun)\b/i,
  kitchen_rating: /\b(?:rating|rated|stars?)\b/i, price_band: /\b(?:expensive|cheap\w*|pricey|mehng\w*|sast\w*)\b/i, cuisine: /\bcuisine\b/i, cooking: /\b(?:cook\w*|prepar\w*|ban\w*)\b/i, hours: /\b(?:open|clos\w+|hours|khul\w*|band)\b/i,
  status: /\b(?:order|status|track|where|kahan)\b/i, total: /\b(?:total|bill|altogether|in all|kul)\b/i, everything: /\b(?:about|details?|describe|info|baare)\b/i,
};
/** What of all this their own words ask for. Next to a thing that no menu says, a model likes to put another fact, and that is no answer. */
export function askedFor(about: About[], theirs: string): About[] {
  const words = tidy(theirs);
  const theirOwn = topicsIn(words);
  return about.filter(topic => theirOwn.includes(topic) || others[topic]?.test(words) || (topic === 'label' && termsIn(theirs).some(term => term.meaning?.is === 'allergen')));
}
/** What Twiggy does every day. Nobody may say that it can't. */
const does = new Set('order orders ordering place placing add adding remove removing swap swapping change changing cancel cancelling track tracking show showing find finding search searching see tell telling answer help kar karna karo karke dikha dikhana bata batana hata hatana daal daalna mangwana review'.split(' '));

/** A few words without a full stop, a quotation mark or a number of their own. */
function few(words: string | undefined, theirs: string): string | null {
  const plain = words?.trim().replace(/\s+/g, ' ').replace(/^["“”'‘’….\s]+|["“”'‘’….!?।\s]+$/gu, '') ?? '';
  const numbers = new Set(theirs.match(/\d+/g) ?? []);
  return plain && plain.length <= 120 && !/[₹{}<>[\]_]|https?:/.test(plain) && (plain.match(/\d+/g) ?? []).every(n => numbers.has(n)) ? plain : null;
}
const small = (words: string) => (/^(?:I\b|[A-Z][A-Z]|[A-Z]\w* [A-Z])/.test(words) ? words : words[0]!.toLowerCase() + words.slice(1));
/** "Make a group order" is something to do, and "group order" is a thing. */
const toDo = /^(?:add|apply|arrange|ask|book|bring|buy|call|carry|change|charge|check|chat|collect|combine|connect|contact|cook|create|customi[sz]e|deliver|do|email|find|fix|get|gift|give|guarantee|handle|help|hold|invite|join|keep|know|leave|let|look|make|merge|message|mix|offer|open|order|pass|pay|place|plan|play|print|process|promise|provide|put|reach|recommend|record|remind|repeat|replace|reserve|ring|save|say|schedule|see|sell|send|set|share|show|sign|skip|speak|split|store|take|talk|tell|text|track|translate|use|wait|wrap|write)\b/i;

/** "The menu doesn't say if a dish suits diabetics." */
export function notOnMenu(given: string | undefined, theirs: string, hi: boolean): string | null {
  const plain = few(given?.replace(/^(?:the )?menu (?:doesn'?t|does not) (?:say|tell|mention)\s*/i, '').replace(/^menu mein (?:yeh? )?nahi(?:n)? likha(?: hai)?\s*/i, ''), theirs);
  if (!plain || onTheLabel(plain)) return null;
  const words = small(plain.replace(/^(?:ki|kya)\s+/i, '').replace(/\s+kya$/i, ''));
  // In the wrong language it's better to say less.
  if (!hi && language(words) === 'hinglish') return "The menu doesn't say that.";
  if (hi && language(words, 'hinglish') === 'english') return 'Menu mein yeh nahi likha.';
  // "Do they make it on the same tawa" becomes "if they make it on the same tawa".
  const [, verb, who, what] = (!hi && /^(is|are|was|were|do|can|could|will|would|has|have|had|should) (it|they|this|that|these|those|he|she|we|you|i) (.+)$/i.exec(words)) || [];
  if (verb && who && what) return `The menu doesn't say if ${who} ${/^do$/i.test(verb) ? '' : verb.toLowerCase() + ' '}${what}.`;
  // A question makes no part of a sentence.
  if (!hi && /^(?:is|are|was|were|does|do|did|can|could|will|would|has|have|had|should)\b/i.test(words)) return "The menu doesn't say that.";
  if (hi && /^(?:kitn\w*|kaun\w*|kab|kaise|kahan|kis\w*)\b/i.test(words)) return `Menu mein yeh nahi likha ki ${words}.`;
  if (hi && /\b\w+(?:e?ga|e?gi|enge|oge|unga|ungi)\b/i.test(words) && !/\b(?:hoga|hogi|honge)$/i.test(words)) return `Menu mein yeh nahi likha ki ${words}.`;
  if (hi) {
    return /\b(?:hai|hain|ho|hota|hoti|hote|hoga|hogi|honge|lagta|lagti|lagega|sakta|sakti|sakte|tha|thi|the|chalega|chalegi|banta|banti|bana|bani|aata|aati)$/i.test(words) ? `Menu mein yeh nahi likha ki ${words}.` : `Menu mein ${words} ke baare mein kuch nahi likha.`;
  }
  return /^(?:if|whether|how|what|which|who|whose|when|where|why|that|anything)\b/i.test(words) ? `The menu doesn't say ${words}.` : `The menu doesn't say anything about ${words}.`;
}

/** "I don't know who brings the order." That is about Twiggy, and no menu has to do with it. */
function notKnown(given: string | undefined, theirs: string, hi: boolean): string | null {
  // "GST bill" is a thing, and nothing that anybody could know.
  if (given && !hi && !/^(?:who|what|whats|when|where|why|which|how|if|whether|the|your|my|their|his|her|its|a|an)\b/i.test(given.trim())) return notPossible(given, theirs, hi, false);
  const says = notOnMenu(given, theirs, hi);
  return says && (hi ? says.replace(/^Menu mein yeh nahi likha\.$/, 'Yeh mujhe nahi pata.').replace(/^Menu mein yeh nahi likha ki /, 'Mujhe nahi pata ki ').replace(/^Menu mein (.+) ke baare mein kuch nahi likha\.$/, 'Mujhe $1 ke baare mein nahi pata.')
    : says.replace("The menu doesn't say that.", "I don't know that.").replace(/^The menu doesn't say (?:anything about )?/, "I don't know "));
}

/** "I can only order for right now, not for later." */
export function notPossible(given: string | undefined, theirs: string, hi: boolean, alone: boolean): string | null {
  const topic = given?.trim().toLowerCase() ?? '';
  // Next to something else, the first sentence is enough.
  if (isTopic(topic)) return alone ? answerTo(topic, hi, theirs) : answerTo(topic, hi, theirs).split(/(?<=\.) /)[0]!;
  const plain = few(given?.replace(/^(?:i |twiggy |main )?(?:can'?t|cannot|can not)\s+/i, '').replace(/^(?:main|to)\s+/i, '').replace(/\s+(?:nahi(?:n)?\s+)?(?:kar(?:na|o|ke|)\s+)?(?:sakt[aei]|paa?unga)?\s*(?:hoon|hun|hu)?$/i, ''), theirs);
  // "No dish without dairy" is what a model has found, and nothing that they have asked for.
  if (!plain || /^(?:no|not|nothing|none)\b/i.test(plain) || content(plain).every(word => does.has(word))) return null;
  const words = small(plain);
  // "Tell the cook to use a clean pan" is a message to the cook. Genie doesn't cook.
  const [, asked] = /\b(?:tell|ask|inform|request|remind|get|have)\b (?:\w+ ){1,3}to (.+)$/i.exec(theirs.toLowerCase()) ?? [];
  if (!hi && asked && content(plain).length > 0 && !/^(?:tell|ask|inform|request|remind|send|pass)\b/i.test(words) && content(plain).every(word => plainWords(asked).split(' ').includes(word))) return answerTo('note', hi).split(/(?<=\.) /)[0]!;
  if (hi && !hasHindi(words)) return 'Yeh main nahi kar sakta.';
  if (!hi && !toDo.test(words)) return `There's no ${words.replace(/^(?:an?|the) /i, '')} here.`;
  // "Rider ko message de" becomes "main rider ko message nahi de sakta".
  const [, what, verb] = (hi ? /^(.+)\s+(de|bol|bata|bhej|la|le|rakh|dikha|bana|mila|pahuncha|baant|laga|hata|jod|likh|gin|chala|karva|karwa)(?:na|o|do|iye|ne)?(?: (?:do|dena|dijiye))?$/i.exec(words) : null) ?? [];
  if (what && verb) return `Main ${what} nahi ${verb.toLowerCase()} sakta.`;
  return hi ? `Main ${words.replace(/\s+(?:kar|karna|karo)$/i, '')} nahi kar sakta.` : `I can't ${words}.`;
}

/** Everything of a plan that can't be done or known, one sentence for each. */
export function asides(plan: Find | Look | Change | Talk, theirs: string, hi: boolean, alone: boolean): string[] {
  const cant = notPossible(plan.cant, theirs, hi, alone);
  const unknown = 'unknown' in plan ? plan.unknown : undefined;
  // "Apply coupon" and "apply a coupon" are one thing, and it is said once.
  const same = cant && unknown && plan.cant && content(unknown).every(word => content(plan.cant!).includes(word));
  return [cant, same ? null : (plan.do === 'talk' ? notKnown : notOnMenu)(unknown, theirs, hi)].filter(says => says !== null);
}
