import { hasHindi } from './language.ts';
import { tidy } from './read.ts';

// "What goes with it?", "sides for this", "something to drink with it" and "iske saath kya loon" all ask for other dishes of the
// same kitchen, because one order holds one kitchen.

export type Beside = {
  /** What it should go with, in their words: "it", "the second one", "butter chicken", "my order". */
  with: string;
  /** What they would like to have with it, such as "something sweet". */
  wish: string;
  /** Whether these words can only mean a dish or the order in front of them. */
  sure: boolean;
  /** "From the same kitchen" is the one on their order, unless they are looking at another one. */
  there?: true;
};
const points = /^(?:it|this|that|these|those|them|these two|both|(?:the |this |that )?(?:first|second|third|fourth|fifth|sixth|last|1st|2nd|3rd|4th|5th|6th)(?: (?:one|dish))?|(?:this|that|the|my|our) (?:one|dish|order|meal|food|main|cart|basket|bill|plate))$/;
const [together, withIt] = ['(?:with|alongside|along with|next to)', '(?:for|with|alongside|along with|next to|to go with)'];
const patterns = [
  // "What goes well with it?", "does anything pair with the dal?"
  new RegExp(`\\b(?:goes|go|going|pairs?|paired|pairing|works?|suits?|tastes?) (?:\\w+ ){0,2}?${together} (.+)$`),
  // "What should I have with this?", "something to drink with it"
  new RegExp(`\\b(?:have|eat|get|order|take|try|drink|add|serve|want|need|sip|munch|dip|recommend|suggest) (?:\\w+ ){0,3}?${together} (.+)$`),
  // "What can I add to that?"
  /\b(?:what|which|anything|something)\b(?: \w+){0,4} (?:add|put|get|order) (?:\w+ ){0,2}?(?:to|on) (it|this|that|these|those|them|(?:my|the|this|that|our) (?:order|bill|cart|basket|meal))$/,
  // "Sides for this", "any bread with it", "something sweet with the biryani"
  new RegExp(`\\b(?:sides?|side dish(?:es)?|accompaniments?|add ?-?ons?|extras?|drinks?|beverages?|breads?|rice|naan|roti|desserts?|sweets?|salads?|starters?|snacks?|something|anything|what else|which \\w+|any \\w+) (?:\\w+ ){0,3}?${withIt} (.+)$`),
];
/** "What comes with it?" asks what is on the plate, and no menu says that. "Something wrong with it" and "for my son" are other things, too. */
const others = /^(?:is|are|was|were) (?!(?:there|ke|k|wal[aei])\b)|\b(?:com(?:es?|ing)|served|included?|given|wrong|problem|matter|issue|do|done|compar\w*|happen\w*|deal\w*|mix\w*|allerg\w*)\b[^,.;]*\b(?:with|for)\b|\b(?:saath|sath) (?:mein |me )?(?:kya |kuch |kaun\w* )?(?:kya )?(?:aat\w*|mil(?:t\w*|eg\w*)|det\w*)\b/;
const hindi = /^(.*?)\b(is|us|in|un|iss|uss|[a-z]+(?: [a-z]+){0,3}?) ?(?:ke|k) (?:saath|sath|saat|sang)\b(.*)$/;
const wishes = /\b(?:kya|kuch|koi|kaun\w*|konsa|konsi|aur|best|acch?[aei]\w*|achh?[aei]\w*|sahi|suggest\w*|batao|bata|dikhao|dikha)\b/;
/** Words that only ask, and name nothing to eat. */
const asking = /\b(?:what|which|whats|what's|goes|go|going|pairs?|paired|works?|well|best|nicely|good|great|sides?|side dish(?:es)?|accompaniments?|add ?-?ons?|extras?|should|could|can|would|shall|i|we|you|do|does|is|are|there|any|anything|something|some|a|an|the|to|have|eat|get|order|take|try|add|serve|want|need|recommend|suggest\w*|else|show|me|find|give|please|pls|with|for|and|loon|lun|lu|le|len[aei]?|sakt[aei]|hai|hain|h|hoon|hun|ho|hog[aei]|khaun|khau|khana|khaye|khayein|manga\w*|mangwa\w*|mil(?:t\w*|eg\w*)|order|karun|karu|karoon|chahiye|chaiye|rahega|rahegi|lagega|lagegi|jata|jaata|jayega|jaega|bhi|toh?|kya|kuch|koi|kaun\w*|konsa|konsi|aur|acch?[aei]\w*|achh?[aei]\w*|sahi|batao|bata|bataiye|dikhao|dikha|do|dijiye|na|yaar|bhai|ji|ko|ke|ka|ki|liye|mein|me)\b/g;

/** What they would like to have next to a dish. Null when they ask for something else. */
export function besideIn(raw: string): Beside | null {
  // "Sides 4 the 1st one", "bread w it", "rice 2 go with this"
  const text = tidy(raw).replace(/[?!.]+$/, '').replace(/,? (?:please|pls|plz|yaar|bhai|na)$/, '')
    .replace(/\bw\/? ?(?=(?:the|it|this|that|these|those|my)\b)/g, 'with ').replace(/\b4(?= (?:the|it|this|that|these|those|my)\b)/g, 'for').replace(/\b2(?= (?:go|eat|have|drink|pair)\b)/g, 'to').trim();
  if (others.test(text)) return null;
  const [, before, whose, after] = hindi.exec(text) ?? [];
  if (whose && wishes.test(`${before} ${after}`)) {
    const it = /^(?:is|us|in|un|iss|uss)$/.test(whose);
    return { with: it ? 'it' : `${before} ${whose}`.trim(), wish: left(it ? `${before} ${after}` : after!), sure: it || /\b(?:order|(?:pehl|dusr|doosr|teesr|tisr|chauth|akhir|aakhir)\w* (?:wal[aei]|dish))$/.test(whose) };
  }
  // "What else could we have?" is about more of the same order, when there is one.
  if (/^(?:(?:so|and|ok|okay|hmm|well|cool|great|now)[, ]+)*(?:what|anything) else (?:(?:can|could|should|do|would|shall|might) (?:i|we)|is there|there is|there)(?: (?:add|have|get|order|eat|take|want|to add|to have|to eat))*$|^(?:aur )(?:kya|kuch) (?:aur )?(?:le|add|order|mangwa|manga|kha)\w*(?: \w+){0,3}$/.test(text)) return { with: 'my order', wish: '', sure: false };
  if (/^(?:(?:so|and|ok|okay|hmm)[, ]+)*(?:any|some|what|which|got any|do (?:you|they) have(?: any)?) (?:good |nice |other )?(?:sides?|side dish(?:es)?|accompaniments?|add ?-?ons?|extras?)(?: (?:are there|do (?:you|they) have|is there|here|too|as well))?$/.test(text)) return { with: 'my order', wish: '', sure: false };
  const [, from] = /^(.*\b(?:more|else|other|others|another|dishes|something|anything|aur|kuch|kya)\b.*?)\b(?:(?:from|at|in|of) (?:this|that|the same|their|same)(?: (?:kitchen|restaurant|place|one))|from (?:there|here|them)|(?:yahan|wahan|yahin|wahin|isi|usi|us|is)(?: (?:kitchen|restaurant))? se)\b/.exec(text) ?? [];
  if (from !== undefined) return { with: 'my order', wish: left(from.replace(/\b(?:more|other|others|another|dishes|food|same|options?|milega|milta|sakta|hai|mil)\b/g, ' ')), sure: false, there: true };
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    const dish = match?.[1]?.replace(/ (?:please|too|also|now|today|tonight|then)$/, '').trim();
    // "The cheapest for me" is for somebody, and goes with nothing.
    if (!match || !dish || dish.split(' ').length > 5 || /^(?:me|us|myself|you|him|her|everyone|everybody)\b/.test(dish)) continue;
    return { with: dish, wish: left(text.slice(0, text.length - match[1]!.length)), sure: points.test(dish) };
  }
  return null;
}
/** "Something sweet" is left of "something sweet with it", and nothing of "what goes with it". */
function left(words: string): string {
  const said = words.replace(/\b(?:drinks?|beverages?|sip|peene|piyun|piu|pine|peena)\b/g, 'drinks').replace(asking, ' ').replace(/\s+/g, ' ').trim();
  return hasHindi(said) && !said.trim() ? '' : said;
}
/** Whether it is about the order, and not about one dish. */
export const ofTheOrder = (words: string) => /\b(?:order|cart|basket|bill|meal)\b/.test(words);
