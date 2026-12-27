import { everyFood, inName } from '../close.ts';
import { onTheMenu, plainWords } from '../names.ts';
import { unsaid } from '../silent.ts';
import { listed } from '../wants.ts';
import { kitchensIn } from './kitchens.ts';
import { real } from './real-words.ts';

// People type fast. A model reads "smth widout diary" as it was meant, but the code that checks the model has to read it too, and
// without a model there is only the code. A wrong letter must not hide an allergy. A yes to an order is never read this way.

/** What people write in a chat instead of the whole word. */
const chat = new Map(`u you|ur your|r are|n and|pls please|plz please|plss please|plzz please|thx thanks|ty thanks|tnx thanks|thnx thanks|diary dairy|pnut peanut|restraunt restaurant|restaraunt restaurant|tommorow tomorrow|wen when|whn when|cookin cooking|startin starting|lookin looking|comin coming|gettin getting|makin making|takin taking|goin going|doin doing|eatin eating|cravin craving|feelin feeling|nothin nothing|somethin something|sumthin something|wat what|wut what|wht what|wats whats|smth something|sth something|smthin something|smthing something|sumthing something|
  nething anything|anythin anything|wid with|wth with|widout without|w/o without|btw|rn right now|tmrw tomorrow|tmr tomorrow|gimme give me|fud food|lemme let me|wanna want to|gonna going to|gud good|gd good|b4 before|abt about|bcoz because|coz because|
  swp swap|swop swap|chng change|nvm never mind|idc i dont care|dnt dont|dun dont|cnt cant|hav have|hv have|atleast at least|atmost at most|midnite midnight|tonite tonight|lite light|vegie veggie|insted instead|yday yesterday|mins minutes|lvl level|lvls levels|hw how|eggless egg free|firse phir se|kadhai kadai|kadhaai kadai|karahi kadai|mutter matar|mithi meethi|dese these|dis this|dat that|dem them|southindian south indian|northindian north indian|streetfood street food|chawal rice|chaawal rice|meats meat|machli fish|machhli fish|
  chaiye chahiye|chahie chahiye|chahye chahiye|chaheye chahiye|chiye chahiye|chaie chahiye|chahiy chahiye|chaahiye chahiye|dikao dikhao|dikhaao dikhao|dikhado dikha do|nhi nahi|nhin nahi|nahee nahi|naa na|kch kuch|kuchbhi kuch bhi|mje mujhe|mjhe mujhe|muje mujhe|
  btao batao|bta bata|btado bata do|kro karo|krdo kar do|krna karna|konsa kaunsa|konsi kaunsi|sbse sabse|sabsey sabse|jldi jaldi|jaldii jaldi|phle pehle|phla pehla|phli pehli|pehela pehla|dusraa doosra|zada zyada|jada zyada|del delete|rmv remove|wbt what about|hbt how about|xtra extra|tht that|ths this|shd should|shud should|cud could|wud would|nd and|frm from|fr for|lil little|sumn something|plis please|thru through|ppl people|qty quantity|nxt next|cn can|
  h hai|hn hain|kr kar|krke kar ke|krdijiye kar dijiye|tk tak|wla wala|wli wali|wle wale|sb sab|bht bahut|bhot bahut|phr phir|agr agar|kyu kyun|kux kuch|kuj kuch|mko mujhe|mjko mujhe|apka aapka|dalo daalo`
  .split('|').map(line => { const [from, ...to] = line.trim().split(' '); return [from!, to.join(' ')] as const; }));

/** The words that decide what happens to a message. A slip in one of these is put right. */
const words = [...new Set([...`cancel order orders remove delete replace change double empty another checkout review confirm arrived delivery cheaper cheapest expensive quicker quickest fastest slowest nearest nearby closest
  spicy spicier spiciest milder mildest vegetarian without except something anything everything nothing allergic allergy allergies allergen allergens intolerant gluten dairy peanut peanuts shellfish lactose
  ingredients contain contains cook cooks cooked cooking open opens opening closed just actually kitchen kitchens restaurant restaurants rating ratings rated lowest highest compare difference portion portions large special combo combos minutes under below above between price budget
  matter doesnt chinese south north indian street dessert desserts sweet sweets healthy seafood which should first second third fourth fifth sixth thanks please instead suggest recommend from tonight tomorrow
  chahiye dikhao batao kaunsa kaunsi kitna kitne sabse sasta teekha jaldi pehla pehle doosra doosre teesra chalega mujhe khana`.split(/\s+/), ...everyFood])];
const vocabulary = new Set(words);
const known = (word: string) => vocabulary.has(word) || real.has(word) || inName(word) || !!listed(word) || plainWords(word) !== word || unsaid(word);

/** How many letters are wrong, missing, too many or swapped with the next one. Anything above `most` doesn't matter. */
function slips(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let [before, row]: [number[], number[]] = [[], Array.from({ length: b.length + 1 }, (_, i) => i)];
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      next[j] = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (same ? 0 : 1), i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? before[j - 2]! + 1 : Infinity);
    }
    if (Math.min(...next) > most) return most + 1;
    [before, row] = [row, next];
  }
  return row[b.length]!;
}
/** "Whch" and "undr": every letter but the first is there, except for the vowels. */
const bones = (word: string) => word.slice(0, 1) + word.slice(1).replace(/[aeiou]/g, '');
const boned = Map.groupBy(words, bones);
/** Whether nothing but letters are missing. */
const shortened = (word: string, other: string) => { let at = 0; for (const letter of other) if (letter === word[at]) at++; return at === word.length; };
function meant(word: string): string {
  const own = chat.get(word);
  if (own !== undefined) return own;
  if (known(word) || word.length < 3) return word;
  // "Spicyyy"
  const long = /(.)\1\1/.test(word) && [word.replace(/(.)\1{2,}/g, '$1$1'), word.replace(/(.)\1{2,}/g, '$1')].find(known);
  if (long) return long;
  // "Portns" still has one of its vowels.
  const short = (boned.get(bones(word)) ?? []).filter(other => word === bones(word) || (word.length > 4 && shortened(word, other)));
  if (short.length === 1) return short[0]!;
  // A short word is only put right when it has lost a letter, such as "larg". Too many short words are one letter apart.
  if (word.length < 4) return word;
  const most = word.length < 9 ? 1 : 2;
  let [best, least]: [string[], number] = [[], most + 1];
  for (const other of words) {
    if (word.length < 5 ? other.length !== word.length + 1 : other.length < 4) continue;
    const n = slips(word, other, Math.min(most, least));
    if (n < least) [best, least] = [[other], n];
    else if (n === least && n <= most) best.push(other);
  }
  // "Cookd" could be cooks as well, and a missing vowel is the likelier slip.
  const alike = best.filter(other => bones(other) === bones(word));
  if (alike.length === 1) return alike[0]!;
  // "Peanutt" is as near to one peanut as to many.
  const [first, ...others] = best.sort((a, b) => a.length - b.length);
  return first && others.every(other => other === first + 's') ? first : word;
}

/** Puts typing mistakes right. Names of kitchens, numbers and everything that isn't clearly a slip stay as they are. */
function spelled(raw: string): string {
  const names = kitchensIn(raw);
  const parts = names.length ? raw.split(new RegExp(`(${names.map(name => name.replace(/[^\p{L}\p{N}]/gu, '\\$&')).join('|')})`)) : [raw];
  return parts.map(part => (names.includes(part) ? part : part.replace(/w\/o\b|(?<![\p{L}\p{N}'’])[A-Za-z]{1,}(?![\p{L}\p{N}'’])|\bb4\b/gu, word => { const right = meant(word.toLowerCase()); return right === word.toLowerCase() ? word : right; }))).join('');
}

const meat = "(?:meat|non[ -]?veg|chicken|maas|fish)(?:,? (?:or|and|ya|aur) (?:meat|fish|chicken|non[ -]?veg))?";
const noMeat = `(?:(?:i |we )?(?:do not|don'?t|never|can'?t) (?:eat |have |take |touch |want )?(?:any )?${meat}|(?:no|not|without|bina) (?:any )?${meat}|${meat} (?:nahi|nahin|nai|mat)(?: (?:kha\\w*|chalega|chahiye))?(?: (?:hoon|hu|hun|hain|hai))?)`;
const eggsToo = "(?:(?:i |we )(?:do |only |can |also |usually )*(?:eat|have|take) (?:only )?eggs?|eggs? (?:are |is )?(?:ok|okay|fine|allowed|alright|all right)|(?:main |mai |hum )?(?:anda|ande|eggs?) (?:kha\\w* (?:hoon|hu|hun|hain|hai)|chalega|chalta hai|chalte hain|theek hai|thik hai))";
const but = "(?:,? (?:but|and|though|par|lekin|magar|aur)|,)?";
/** "I eat eggs but no meat" is how somebody eats, and no wish for a dish with egg. There is one word for it. */
const eatsEggs = new RegExp(`\\beats (?:only )?eggs?${but} ${noMeat}(?![\\p{L}])`, 'giu');
const eggetarian = new RegExp(`(?<![\\p{L}])(?:${eggsToo}${but} ${noMeat}|${noMeat}${but} ${eggsToo})(?![\\p{L}])`, 'giu');

/** "Mirch kam ho" says the same as "kam mirch". "Mirch kam se kam 3" is about a number. */
const less = /(?<![\p{L}])(mirch|mirchi|teekh[aei]|tikh[aei]|spice|spicy|daam|paise|keemat) (kam)(?![\p{L}])(?! se\b)/giu;

/** "Idli/dosa" is one or the other, and "dosa w/ chutney" has both. */
const slashes = (text: string) => text.replace(/(?<![\p{L}\p{N}])w\/\s*(?=\p{L}{2})/giu, 'with ').replace(/\band\/or\b/gi, 'or').replace(/(?<=\p{L}{3})\s*\/\s*(?=\p{L}{3})/gu, ' or ');

/** "Ek aur daal do" puts another one in, and orders no dal. "200 k andar" is "200 ke andar". */
const spoken = (text: string) => text.replace(/(?<=\S[ ,]+)(?:daal|dal) (?:do|dijiye|dena|dijiyega)(?![\p{L}])(?! (?:plates?|portions?|servings?|bowls?|katori))/giu, 'add karo')
  .replace(/(?<![\p{L}\p{N}])k (?=(?:andar|under|baad|saath|sath|liye|bina|alawa|neeche|niche|aas|paas|kareeb)(?![\p{L}]))/giu, 'ke ');
/** A message with its typing mistakes put right, and with one word for how somebody eats. */
/** "It has 2 reach me", "something 2 eat" and "2 plates 4 me" have a word in the place of the number. */
const sounds = (raw: string) => raw.replace(/\b2 (?=(?:reach|be|get|come|arrive|eat|have|go|try|see|share|start|cook|deliver|order)\b)/gi, 'to ').replace(/\b4 (?=(?:me|us|him|her|them|my|tonight|dinner|lunch|breakfast|some\w*|smthng?|sumthin\w*|sth|any\w*|a|an)\b)/gi, 'for ');
/** "Two butter chickens": more than one of a dish is still that dish. */
const several = new RegExp(`\\b(${[...onTheMenu].filter(name => !name.endsWith('s')).join('|')})e?s\\b`, 'gi');
/** "A jain diet" is how somebody eats, and no diet food. */
const eating = /(?<![\p{L}])(veg|vegetarian|jain|vegan|eggetarian|no[- ]?meat) diets?(?![\p{L}])/giu;
export const mend = (raw: string) => spoken(slashes(spelled(sounds(raw)))).replace(eating, '$1 food').replace(/\b(?:the )?(?:one|dish) (?:on|at)(?: the)? top\b|\bthe top (?:one|dish)\b/gi, 'the first one').replace(several, '$1').replace(eatsEggs, 'needs eggetarian food').replace(eggetarian, "I'm eggetarian").replace(less, '$2 $1');
