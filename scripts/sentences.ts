import { inName, isFood } from '../src/close.ts';
import { termsIn } from '../src/genie/heard.ts';
import { count, dishWords, numberIn, tidy } from '../src/genie/read.ts';
import { plainWords } from '../src/names.ts';

// How Genie read sentences before it had a model. Only the stand-in for the model uses this now, in tests and in the demo.

const cuisines: [RegExp, string][] = [[/\bsouth[ -]?indian\b/g, 'South Indian'], [/\bnorth[ -]?indian\b|\bpunjabi\b/g, 'North Indian'], [/\bstreet[ -]?food\b|(?<!\bsprouts? )\bchaats?\b(?! ?masala)/g, 'Street Food'],
  [/\b(?:indo[ -]?)?chinese\b/g, 'Chinese'], [/\bsea ?food\b/g, 'Seafood'], [/\bhealthy\b|\bhealthier\b/g, 'Healthy']];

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
  andar neeche upar halka halki kam zyada bahut most least really very super so too much more nothing's maybe perhaps think thinking guess suppose hmm um uh oh well going get getting got sell sells selling sold serve serves serving available stock home hot cold warm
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
  const enough = termsIn(raw).some(term => !term.sort && ['taste', 'cuisine'].includes(term.meaning!.is));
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
    // "Haggis, under 500, no dairy" starts with the dish.
    const first = part === parts[0] && /,/.test(raw) ? part : raw;
    if (!known.length && !asked && !enough && left.length && first.trim().split(/\s+/).length <= 3) guess ??= left.join(' ');
    const name = known.length ? words.filter(inName).join(' ') : left.length <= 3 && asked ? left.join(' ') : '';
    if (!name) continue;
    const before = part.match(new RegExp(`(?:^|\\s)${count}(?:\\s+(?:x|plates?|portions?|servings?|pieces?)(?: of)?)?\\s+(?!(?:min|rupees|rs)\\b)`));
    const quantity = before ? numberIn(before[1]!) : 1;
    dishes.set(name, (dishes.get(name) ?? 0) + (quantity > 0 ? quantity : 1));
  }
  return { dishes: [...dishes].map(([name, quantity]) => ({ name, quantity })), either: /\bor\b|\bya\b/.test(text), ...(guess && !dishes.size && { guess }) };
}

const notATaste = /\bsweet (?:corn|potato(?:es)?|lime|and sour|n sour|chilli|chili|chutney|lassi)\b/g;
