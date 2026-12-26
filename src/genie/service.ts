/**
 * Questions about Twiggy itself: paying, an address, an offer, who is answering. No menu has the answers, and a model would have to
 * make them up. Every sentence here is true of the code: the total is the sum of the dishes, an order goes to its kitchen at once
 * and can be cancelled until cooking starts, and nobody really pays or delivers anything.
 */
import { city } from '../catalog.ts';
import { join } from '../why.ts';
import { allergiesIn, minutesIn, priceIn, termsIn } from './heard.ts';
import { kitchensIn } from './kitchens.ts';
import { placesIn, tidy } from './read.ts';

const money = '(?:cash|upi|cards?|credit cards?|debit cards?|net ?banking|wallets?|paytm|g ?pay|google pay|phone ?pe|cod)';
const people = '(?:people|persons?|of us|adults?|friends|guests|log|logo|logon)';
const some = `(?:\\d+|two|three|four|five|six|do|teen|chaa?r|paa?nch|me|us|one|everyone|both|mere|hum|sab)(?: ${people})?`;
const sizes = '(?:large|regular|special|combo)s?';
const them = '(?:them|him|her|(?:the |your |their )?(?:kitchen|chef|cook|restaurant|staff|driver|rider|delivery (?:boy|guy|person|partner)))';
const cities = join(city.options);

/** What the words look like, and the answer in English and in Hinglish. The first that matches counts. */
const topics = {
  fee: [`\\b(?:delivery|packing|packaging|platform|service|handling|surge|extra|hidden|additional) (?:fees?|charges?|costs?)\\b|\\b(?:fees|charges|gst|tax|taxes)\\b|\\bfree delivery\\b|\\bdelivery (?:is |ka |ke |bhi )?(?:free|muft|pais[ae]|kitn[aei])\\b|\\bis (?:the )?(?:delivery|packing) (?:free|extra|included|paid)\\b|\\b(?:how much|kitn[ae]) (?:is|are|for|do you charge for|does|will) (?:the )?(?:delivery|packing)\\b`,
    'The total is only the price of your dishes. Nothing is added for delivery, packing or tax.', 'Total sirf dishes ka daam hai. Delivery, packing ya tax ka kuch nahi judta.'],
  refund: ['\\brefund\\w*\\b|\\bmoney back\\b|\\bpais[ae] wapas\\b',
    'Twiggy is a demo and takes no real money, so there is nothing to give back. You can cancel an order until the kitchen starts cooking.', 'Twiggy ek demo hai aur asli paise nahi leta, isliye wapas karne ko kuch nahi. Kitchen ke banana shuru karne tak order cancel ho sakta hai.'],
  pay: [`\\bhow (?:do|will|can|should|would|to) (?:i |we |you )?(?:make (?:the |a )?)?pay(?:ment)?\\b|\\b(?:can|may|could|should|do|must|will) (?:i|we) (?:have to |need to )?(?:pay(?! (?:for|less|more|under)\\b)|tip)\\b|\\bpay (?:by|with|using|via|through|later|online|at the door|in (?:cash|advance)|on delivery)\\b|\\b(?:accept|take|support) (?:\\w+ or )?${money}\\b|\\b${money} (?:is )?(?:accepted|available|ok|okay|allowed|chaleg[ai]|on delivery|hai|milega)\\b|\\b(?:payment|pay) (?:options?|methods?|modes?|kaise|kab|kahan)\\b|\\bpais[ae] (?:kaise|kab|kahan|kis\\w*)\\b|\\bkaise (?:pay|payment|bhugtan)\\b|\\bwhen (?:do|will|should) (?:i|we) pay\\b|\\b(?:is (?:this|it|twiggy)|are you) (?:a |an |for )?(?:real|demo|fake|genuine)\\b|\\b(?:is|will) (?:the |my |this )?(?:food|order|delivery|payment) (?:be )?real\\b|\\btip (?:the |for )`,
    "You don't pay anything here. Twiggy is a demo, with no real payments or deliveries.", 'Yahan kuch pay nahi karna. Twiggy ek demo hai, asli payment ya delivery nahi hoti.'],
  areas: ['\\b(?:which|what) (?:other )?(?:cities|city|areas?|locations?) (?:do|does|are|can|is)\\b|\\bwhere (?:do|does) (?:you|twiggy) (?:deliver|work|operate)\\b|\\b(?:do|does|can|will) (?:you|twiggy) (?:also )?(?:deliver|work|operate) (?:in|outside|around)\\b|\\b(?:kin|kaun ?s[aei]|kis) (?:cities|city|shehr\\w*|shahar\\w*) (?:mein|me)\\b',
    `Twiggy is in ${cities}. One order goes to one address in your city.`, `Twiggy ${cities.replace(' and ', ' aur ')} mein hai. Ek order aapke city ke ek hi address par jaata hai.`],
  address: ['\\b(?:my|the|delivery|new|wrong|different|another|other|home|office|change|update|edit|mera|apna|naya|galat|doosr[aei]|dusr[aei]) address\\b|\\baddress (?:is |hai |ko )?(?:badal\\w*|change\\w*|galat|wrong|kya|kahan|update|edit)\\b|\\b(?:deliver|send|bring|bhej\\w*) (?:it |this |that |them |the food |my food |my order |food )*(?:to|at) (?:my |the |a |an |another |some )*(?:office|home|house|workplace|hostel|friend\\w*|mom\\w*|mother\\w*|parents\\w*|gate|different \\w+|another \\w+)\\b|\\bwhere (?:will|do|does|are) (?:you|it|they|the food|my food|my order) (?:be )?(?:deliver\\w*|going)\\b',
    'Your address is in your details. Press your initial at the top right to see or change it.', 'Aapka address aapki details mein hai. Dekhne ya badalne ke liye upar right mein apne naam ka pehla akshar dabayein.'],
  until: ['\\b(?:till|until|by) when can i cancel\\b|\\b(?:when|how long|how late) (?:can|could|may|do) i (?:still |have to |have |to )*cancel\\b|\\bi (?:still |also |always )?(?:cancel (?:it |this |that |the order |my order )?(?:later|after\\w*|once|if)|change my mind)\\b|\\bcancell?ation\\b|\\bkab tak cancel\\b|\\bbaad mein cancel\\b',
    'You can cancel until the kitchen starts cooking, which is about a minute after you order.', 'Kitchen ke banana shuru karne tak cancel ho sakta hai, yaani order ke lagbhag ek minute baad tak.'],
  later: ['\\b(?:schedule|pre-?order|pre-?book)\\b|\\b(?:deliver|send|bring|bhej\\w*|(?:order|place|have|get|want|need) (?:it|this|that|them|my order|the food|food|for))\\b[^,.;?]*?\\b(?:tomorrow|later|next (?:week|day|month)|in advance|on (?:mon|tues|wednes|thurs|fri|satur|sun)day|after (?:an?|one|two|\\d+) hours?|at (?:\\d{1,2}(?::\\d\\d)?|noon|midnight|seven|eight|nine|ten)(?: ?[ap]\\.?m\\.?)?(?! ?(?:rs|rupees))|baad mein|kal)\\b|\\b(?:kal|baad) (?:ke liye|mein) (?:order|book|chahiye|bhej\\w*|karna|mangwa\\w*)\\b|\\bkal (?:bhej\\w*|mangwa\\w*)|\\bbaje (?:bhej\\w*|deliver\\w*|mangwa\\w*|chahiye)\\b|\\border (?:for )?(?:tomorrow|later)\\b|\\b(?:order\\w*|cook\\w*|make|start\\w*|send|deliver\\w*|place)\\b[^.?!]*\\b(?:when|once|after|as soon as|jab) (?:they|it|you|the kitchens?|the restaurants?)(?: (?:are|is))? open\\w*\\b',
    'I can only order for right now, not for later.', 'Main sirf abhi ke liye order kar sakta hoon, baad ke liye nahi.'],
  offers: ["\\b(?:offers?|discounts?|coupons?|promos?|promo ?codes?|vouchers?|cash ?back)\\b|\\b(?:any|good|best|today'?s?) deals?\\b",
    'There are no offers or codes. A dish costs what its price says.', 'Yahan koi offer ya code nahi hai. Dish ka daam wahi hai jo likha hai.'],
  contact: ['\\b(?:phone|contact|mobile|telephone) (?:number|no|details?|info\\w*)\\b|\\bnumber (?:of|for) (?:the |this |that )?(?:kitchen|restaurant|driver|rider|place)\\b|\\b(?:call|ring|contact|reach|talk|speak|chat|connect me|baat (?:karni|karna|karo|kara\\w*)) (?:to |with |the |a |an |some |your |you |them |real |live |customer |kisi )*(?:kitchen|restaurant|driver|rider|delivery (?:boy|guy|person|partner)|humans?|person|someone|somebody|agent|manager|executive|support|care|insaan|staff|owner)\\b|\\bkisi (?:insaan|aadmi|bande) se\\b|\\bcustomer (?:care|service|support)\\b|\\bhelp ?line\\b|\\b(?:kitchen|restaurant|driver|rider) (?:ka |ki |se )(?:number|phone|baat)\\b|\\b(?:make|file|register|have) a complaint\\b',
    "There's nobody to call, because Twiggy is a demo. I can show you your order, and cancel it until the kitchen starts cooking.", 'Yahan call karne ke liye koi nahi hai, kyunki Twiggy ek demo hai. Main aapka order dikha sakta hoon, aur kitchen ke shuru karne tak cancel kar sakta hoon.'],
  note: [`\\b(?:tell|ask|inform|request) ${them}\\b|\\b(?:instructions?|requests?|note|message) (?:for|to) ${them}\\b|\\b(?:add|leave|write|send) (?:a |some )?(?:note|instructions?|message)\\b|\\b(?:can|could|will|would) (?:they|the (?:kitchen|chef|cook|restaurant)) (?:please )?(?:make|cook|prepare|leave|add|put|remove|pack|skip)\\b|\\b(?:cutlery|napkins?|spoons?)\\b|\\b(?:kitchen|chef) ko (?:bol\\w*|bata\\w*|keh\\w*)\\b`,
    "I can't pass a wish on to the kitchen. A dish comes the way it is on the menu, so tell me what you'd like, and I'll look for one like that.", 'Main kitchen tak koi baat nahi pahuncha sakta. Dish waisi hi aati hai jaisi menu mein hai. Batayein kya chahiye, main waisi dish dhoondta hoon.'],
  pickup: ['\\b(?:pick ?up|pick it up|collect (?:it|my order)|take ?away|dine ?in|eat there|(?:book|reserve) a table)\\b',
    "There's no pick-up and no table here. Every order comes to your address.", 'Yahan pick-up ya table nahi hai. Har order aapke address par aata hai.'],
  both: ['\\b(?:order|mix|combine|buy|get|add|from|mangwa\\w*)\\b[^,.;?]*?\\b(?:two|2|both|different|multiple|several|more than one|do|alag alag) (?:kitchens|restaurants)\\b|\\b(?:do|alag alag) (?:kitchens?|restaurants?) se (?:order|mangwa\\w*|le)\\b',
    'One order comes from one kitchen. You can place a second order from another one.', 'Ek order ek hi kitchen se aata hai. Doosre kitchen se alag order kar sakte hain.'],
  least: ['\\bmin(?:imum)? (?:order|amount|bill|value|cart)\\b|\\border (?:ka )?minimum\\b',
    "There's no smallest order. One portion of one dish is fine.", 'Order ki koi kam se kam seema nahi hai. Ek dish ka ek portion bhi chalega.'],
  again: ['\\b(?:re-?order|repeat (?:my |the |that )?(?:last |previous )?(?:order|one)?|the usual|my usual)\\b|\\b(?:same|last|previous|pichhl[ai]) (?:order|thing|food|one)? ?(?:again|as last time|as before|once more)\\b|\\bwahi (?:order )?(?:phir|fir|dobara)\\b',
    "I can't repeat an order by myself. Tell me the name of the dish, and I'll find it again.", 'Main purana order khud dobara nahi kar sakta. Dish ka naam batayein, main phir se dhoond dunga.'],
  size: [`\\b(?:difference|farak|fark|antar)\\b.*\\b${sizes}\\b|\\b(?:is|are) (?:the |a )?${sizes} (?:bigger|larger|more) than\\b|\\bhow (?:big|large|heavy|much (?:food|quantity)|many (?:grams|pieces)) (?:is|are|does|comes?|in|will)\\b|\\bwhat (?:do you mean by|does|is|are) (?:a |the )?${sizes}(?: (?:mean|size|portion|dish))?[?.! ]*$|\\b(?:enough|sufficient) (?:food )?(?:for|to feed) ${some}\\b|\\b${some} (?:ke liye |ko )?(?:kaa?fi|enough) (?:hai|hoga|hogi|rahega)\\b|\\b(?:serves?|feeds?) (?:how many|${some})\\b|\\bhow many ${people} (?:does|will|can|is|would|could)\\b|\\bkitne log\\w*\\b|\\b(?:portion|serving|plate) sizes?\\b|\\bquantity kitni\\b|\\bkitni quantity\\b|^(?:(?:and|which (?:one )?is|show me|what is|what's) )*(?:the )?(?:biggest|largest|smallest)(?: (?:one|portion|plate|size))?[?.! ]*$`,
    "The menu doesn't say how much food is in a portion, or what Large and Combo mean. You can add another portion if you need one.", 'Menu mein yeh nahi likha ki ek portion mein kitna khana hai, ya Large aur Combo ka matlab kya hai. Zaroorat ho to ek portion aur le sakte hain.'],
  who: ["\\bwho (?:are|r|is|made|built|created|owns|runs) (?:you|u|this(?: app| site)?|genie|twiggy|the app)[?.! ]*$|\\bwhat(?:'s| is| are) (?:you|your name|genie|twiggy)[?.! ]*$|\\b(?:are|r) (?:you|u) (?:a |an |really |even )*(?:human|person|bot|robot|chat ?bot|ai|computer|machine|program|chatgpt|gpt|siri|alexa)\\b|\\bis (?:this|it) (?:a |an )?(?:bot|robot|chat ?bot|ai|chatgpt|gpt)\\b|\\b(?:aap|tum|tu) (?:kaun|kya) (?:ho|hai|hain)\\b|\\bkaun (?:ho|hain) (?:aap|tum)\\b|\\b(?:aapka|tumhara|tera) naam\\b|\\bintroduce yourself\\b",
    "I'm Genie, a computer program that helps you order. I can find dishes, read their labels, and order and track them for you.", 'Main Genie hoon, ek computer program jo order karne mein madad karta hai. Main dishes dhoondta hoon, label padhta hoon, aur order aur track bhi karta hoon.'],
  speech: ['\\b(?:speak|talk|answer|reply|write|bolo|baat|jawab|likho|chat) (?:\\w+ )*(?:hindi|hinglish|english|angrezi)\\b|\\b(?:hindi|hinglish|english|angrezi) (?:mein|me) (?:bolo|baat\\w*|likho|jawab\\w*|bata\\w*|samjhao)\\b|\\b(?:do|can|could) you (?:know|understand|speak) (?:hindi|hinglish|english)\\b|^(?:in )?(?:hindi|hinglish|english)(?: please| mein| me)?[?.! ]*$|\\b(?:hindi|hinglish) (?:aati|samajh\\w*)\\b',
    'I answer in the language you write in, English or Hinglish. What would you like to eat?', 'Aap jis mein likhein, main usi mein jawab deta hoon, English ya Hinglish. Kya khana hai?'],
} as const;
export type Topic = keyof typeof topics;
export const topicNames = Object.keys(topics) as [Topic, ...Topic[]];
export const isTopic = (word: string): word is Topic => word in topics;
const patterns = Object.entries(topics).map(([topic, [words]]) => [topic as Topic, new RegExp(words, 'g')] as const);

/** Words around a question that say nothing more. */
const around = /\b(?:hi|hello|hey|genie|ok|okay|so|and|but|also|please|pls|btw|by the way|thanks|thank you|bhai|yaar|ji|sorry|wait|then|well|um+|hm+)\b/g;
/**
 * What a message asks about Twiggy itself. Whoever wants more in the same breath, such as "add the first one, and how do I pay?",
 * needs somebody who can do both. `alone` false finds the topic in any message.
 */
export function topicOf(raw: string, alone = true): Topic | null {
  const text = tidy(raw).replace(around, ' ').replace(/\s+/g, ' ').trim();
  for (const [topic, words] of patterns) {
    words.lastIndex = 0;
    if (!words.test(text)) continue;
    if (!alone) return topic;
    const left = text.replace(words, ' , ');
    // How spicy the kitchen should make it is part of a wish for the kitchen, and "Large" of a question about sizes.
    const more = (topic !== 'note' && termsIn(left).some(term => term.sort || !['unsaid', ...(topic === 'size' ? ['size'] : [])].includes(term.meaning!.is))) || !!priceIn(left) || minutesIn(left) !== null || allergiesIn(raw).avoid.length > 0 ||
      /\b(?:add|remove|delete|swap|replace|double|cancel|show|find|dikhao)\b/.test(left) || (topic !== 'size' && placesIn(left, 6).length > 0);
    return more ? null : topic;
  }
  return null;
}
/** A message without the words that are about this topic. */
export const besides = (raw: string, topic: Topic): string => tidy(raw).replace(around, ' ').replace(new RegExp(topics[topic][0], 'g'), ' , ').replace(/\s+/g, ' ').trim();
/** "I can only order for right now, not for tomorrow." It names their day, when that is the one they have said. */
export function answerTo(topic: Topic, hi: boolean, theirs = ''): string {
  const says = topics[topic][hi ? 2 : 1];
  if (topic !== 'later' || !/\b(?:tomorrow|tmrw?|kal)\b/i.test(theirs)) return says;
  return hi ? says.replace('baad ke liye', 'kal ke liye') : says.replace('for later', 'for tomorrow');
}

const dear = /\bwhy (?:is|are|does|do|so)\b.*\b(?:expensive|costly|pricey|so much|this much|that much|high(?:ly)? priced|cost so|overpriced)\b|\b(?:itn[aei]|kyun?|kyon) (?:itn[aei] |zyada )?(?:meh?ng\w+|mahang\w+) kyu?o?n\b|\bkyu?o?n (?:itn[aei] )?(?:meh?ng\w+|mahang\w+)\b/;
const slow = /\bwhy (?:is|are|does|do|so|will)\b.*\b(?:so long|this long|that long|slow|so late|so much time)\b|\bitn[ai] (?:der|time|samay) kyu?o?n\b|\bkyu?o?n itn[ai] (?:der|time|samay)\b/;
/** "Why is it so expensive?" No menu says why, but something else may cost less. */
export function whySo(raw: string): 'total_inr' | 'eta_minutes' | null {
  const text = tidy(raw);
  return priceIn(text) || minutesIn(text) !== null ? null : dear.test(text) ? 'total_inr' : slow.test(text) ? 'eta_minutes' : null;
}

/** "Too expensive." They want something cheaper, or something quicker. */
export function tooMuch(raw: string): 'total_inr' | 'eta_minutes' | null {
  const text = tidy(raw).replace(/[.!?,]+/g, '').replace(/^(?:no|hmm+|oh|ok|okay|sorry) /, '');
  const said = (words: string) => new RegExp(`^(?:(?:that's|thats|that is|it's|its|it is|this is|these are|they are|they're|that|this|it|all|still|a bit|yeh|ye|woh|sab|is|are|takes?|costs?) )*(?:(?:way |much |far |a bit |a little )?too|bahut|bohot|zyada|kaafi)(?: hi)? (?:${words})(?: (?:hai|hain|for me|lagega|lagegi|lag raha hai))?$`).test(text);
  return said('expensive|costly|pricey|dear|meh?ng[aie]|mahang[aie]') ? 'total_inr' : said('slow|long|der|time') ? 'eta_minutes' : null;
}

const wrong = new RegExp(["\\b(?:not|isn't|isnt|wasn't|aren't) (?:what|the ones?) i (?:asked|wanted|want|meant|said|ordered|was)\\b", "\\bi (?:didn't|didnt|did not|never) (?:ask|want|say|mean)(?:ed)?(?: for)? (?:this|that|these|those|it)\\b",
  "^(?:no )?(?:that's|thats|that is|this is|these are|you are|you're|youre|it's|all|they are|they're) (?:all |just )?(?:wrong|not right|incorrect|rubbish|useless|bad|(?:the )?same)$", '\\bwrong (?:answers?|results?|dish(?:es)?|food|one|ones)\\b',
  "\\b(?:they|these|those)(?: are|'re)? (?:all |just )*(?:the )?same\\b", '\\ball (?:of (?:them|these) )?(?:are )?the same\\b', '\\bsab (?:ek jais[ae]|ek hi|same)\\b', "\\byou (?:don't|dont|do not|didn't|didnt|did not) (?:understand|listen|get (?:it|me))\\b",
  '\\bye?h? (?:to )?nahi (?:manga|maanga|mangaya|chahiye tha|bola)\\b', '\\bmaine (?:yeh?|ye) nahi\\b', '^(?:yeh? )?galat (?:hai|dikha\\w*|samjh\\w*|dish\\w*)$'].join('|'));
/** They aren't happy with what they got, and say nothing else. */
export const unhappy = (raw: string) => {
  const text = tidy(raw).replace(/[.!?,]+/g, ' ').replace(/\b(?:genie|sorry|hey|but|ok|okay|yaar|bhai|at all|really)\b/g, ' ').replace(/\s+/g, ' ').trim();
  return wrong.test(text) && !termsIn(text.replace(wrong, ' , ')).length && !priceIn(text) && minutesIn(text) === null && !placesIn(text, 6).length;
};

/** "Why can't I have the first one?" The lid has the reason in a few words, and here it is in a sentence. */
export const whyShut = (raw: string) => /\bwhy (?:is|are|was)\b.*\b(?:closed|shut|locked|blocked|unavailable|not (?:available|open|allowed))\b|\bwhy (?:can't|cant|can not|cannot|can i not|won't you let me) (?:i |we )?(?:have|add|order|take|pick|choose|eat|get)\b|\b(?:kyu?o?n|kis liye) (?:band|nahi (?:mil\w*|le sak\w*))\b|\bband kyu?o?n\b/.test(tidy(raw)) &&
  !kitchensIn(raw).length && !/\b(?:kitchens?|restaurants?|places?)\b/.test(tidy(raw)) && !allergiesIn(raw).avoid.length;

/** Words for the kitchen that they have just been looking at, and the same with its name. "Do they have nuts?" is about the dishes, and stays. */
const anyOf = 'does $K have ';
const theirs: [RegExp, string][] = [
  [/\b(?:(?:show me|see|open|browse|dikhao) )?(?:their|its|unka|unke|iska|uska|wahan ka) (?:whole |full |entire |other |poora |pura )?(?:menu|dishes|items)(?: (?:dikhao|dikha do|batao))?(?=$|[?.!, ])/, 'show me the menu of $K'],
  // "What can they have?" is about somebody who eats.
  [/\bwhat (?:else|other dishes|all)? ?(?:(?:do|does) (?:they|this place|that place) (?:also )?(?:have|sell|serve|make|offer|cook)|can (?:they|this place|that place) (?:also )?(?:sell|serve|make|offer|cook))(?: there)?(?=$|[?.!, ])/, 'show me the menu of $K'],
  [/\b(?:wahan|unke paas|wahan par|wahan pe) (?:aur )?kya(?: kya)? (?:hai|milta hai|milega|milta)(?=$|[?.!, ])|\b(?:aur )?kya(?: kya)? (?:hai|milta hai|milega) (?:wahan|unke paas)(?=$|[?.!, ])/, 'show me the menu of $K'],
  [/\b(?:do|does) (?:they|this place|that place) (?:also )?(?:have|sell|serve|make|offer) (?=(?:something|anything|any other|other|some)\b)/, anyOf],
  [/\bare they (?=(?:still |even )?open\b)/, 'is $K '], [/\b(?:do|will) they (?=(?:open|close|shut)\b)/, 'does $K '],
  [/\bhow far (?:away )?are they\b/, 'how far is $K'],
  [/\bis (?:it|this|that) a (?:good|nice|decent) (?:place|kitchen|restaurant)\b/, 'is $K a good kitchen'],
];
/** "Which kitchen is nearest, and what do they cook?" has said which one. */
const theOne = /\b(?:kitchens?|restaurants?|places?|outlets?)\b.*\b(?:they|their|its)\b/;
/** They mean one kitchen, and nobody can tell which. */
export const someKitchen = (raw: string) => !kitchensIn(raw).length && !theOne.test(tidy(raw)) && theirs.some(([words, name]) => name !== anyOf && words.test(tidy(raw)));
/** "What else do they have?" with the name of the kitchen in it, so that everything else can read it. */
export function withTheirName(text: string, kitchen: string | undefined): string {
  // "What does Masala Kitchen 17 have on its menu?" has said it already.
  if (!kitchen || kitchensIn(text).length) return text;
  const plain = text.replace(/[’‘`]/g, "'");
  for (const [words, name] of theirs) if (words.test(plain.toLowerCase())) return plain.replace(new RegExp(words.source, 'i'), name.replace('$K', kitchen));
  return text;
}
