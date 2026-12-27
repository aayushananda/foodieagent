import { inName, isFood } from '../close.ts';
import { onTheMenu, plainWords } from '../names.ts';
import { orders } from '../phrases.ts';
import { unsaid } from '../silent.ts';
import { isManner, listed, meaningOf, oneName, spicy, type Field, type Meaning, type Sort } from '../wants.ts';
import { kitchensIn } from './kitchens.ts';
import { letGo } from './let-go.ts';
import { amountsIn, measures } from './measure.ts';

// What can be heard in a message without a model: words of the menu, numbers, and whether somebody wants a thing or not. This
// never decides what a message means. It checks that nothing was left out or turned around, and it keeps every allergy.

export type Term = {
  said: string;
  /** Null for a superlative, which is in `sort`. */
  meaning: Meaning | null; sort?: Sort;
  /** Null when the words around it don't tell. */
  wants: boolean | null;
  /** "Idli or prawns": this one, or the one before it. */
  or?: true;
};

const no = new Set(('no non not nothing none without avoid avoiding except minus bina skip hate hates dislike dislikes never neither nor exclude excluding dont cant cannot wont doesnt isnt arent ' +
  'shouldnt mustnt allergic allergy allergies intolerant intolerance forget leave scrap').split(' '));
const yes = new Set('with has have having contain contains containing include includes including extra only want wants need like love prefer craving give show find get some try give order add adding added put putting serve serving send bring suggest suggesting recommend recommending offer offering pick choose cook prepare deliver use using sirf bas'.split(' '));
/** These say nothing by themselves. What comes before them still counts. */
const between = new Set('any all the a an much more too very so really of to from kind type made that is are be it me us my mujhe koi kuch koi bhi eat having touch take containing products product items item dishes dish food use used using anything something thing things stuff'.split(' '));
const takesOut = 'hata hatao hatado hatana hataiye hatakar hatake nikal nikalo nikaal nikaalo nikaldo nikaaldo nikalkar nikaalkar'.split(' ');
const noAfter = new Set(['nahi nahin nai mat na bina alawa chhodkar chhod chod chhodke chhodo chodo rehne jaane jagah badle free allergy allergies allergic intolerant intolerance nope'.split(' '), takesOut].flat());
const betweenAfter = new Set('ke ka ki ko wala wali wale waala bhi se mein me main koi kuch hi to toh is are product products item items food foods dish dishes stuff things an a khana khaana khane cheez cheeze cheezein cheezen bilkul kabhi ab aaj abhi please pls dikhana dena daalna lana rakhna'.split(' '));
const yesAfter = new Set('wala wali wale waala chahiye fine ok okay allowed chalega chalegi theek thik'.split(' '));
const noes = new Set(['mat', 'nahi', 'nahin', 'na']);
const joins = new Set(['and', 'or', 'nor', 'aur', 'ya', '&', ',', 'n']);
/** "Idli mil jaye ya dosa", "special ho ya large" and "a dosa or maybe an idli" are one or the other. */
const light = new Set('ho mil jaye jaaye jae chalega chalegi bhi a an the some maybe perhaps even just koi kuch something anything any'.split(' '));

/** "Fried rice" is short for a dish on the menu. "Fried" by itself is a way to cook, and no menu tells that. */
const halves = [...onTheMenu].flatMap(name => { const words = name.split(' '); return words.length < 3 ? [] : words.slice(1).map((word, i) => [words[i]!, word]).filter(two => two.some(isManner)).map(two => two.join(' ')); });
/** Names that have an allergen in them. "Peanut chikki" is a dish, and nobody who wants one is asking about peanuts. */
const names = new RegExp(`${oneName.source}|\\b(?:${[...[...onTheMenu].filter(name => name.includes(' ')), ...halves].join('|')}|ice cream|egg (?:curry|roll|noodles|bhurji)|butter (?:paneer|masala|naan)|paneer butter|cream roll|malai kofta)\\b`, 'g');

/** "Sweet Kitchen 39" is a name, and says nothing about the food. */
export const withoutKitchens = (text: string) => kitchensIn(text).reduce((left, name) => left.replace(name, ' , '), text);
const notFrom = "\\b(?:not|no|except|without|besides|excluding|exclude|avoid|skip|leave|forget|remove|drop|minus|hide|other than|apart from|rather than|instead of|(?:any|every)(?:thing|where)(?: else)? but|(?:any|every|all)(?: other)? (?:kitchens?|restaurants?|places?|outlets?) but|other (?:kitchens?|restaurants?|places?|outlets?) than|bina|don'?t)\\b[^,.;]*";
const notThere = ' (?:(?:ko|se|ka|ki|ke|wal[aei]|waal[aei]|khana|food|dish|dishes|kuch|kuch bhi|order) )*(?:alawa|nahi|nahin|mat|chh?od\\w*|rehne|jagah|badle|hata\\w*|nikaa?l\\w*|band|out|off)\\b';
/** "It doesn't have to be from Masala Kitchen 17" is no wish for its food, and no word against it. */
const needNot = "\\b(?:doesn'?t|does not|don'?t|do not|needn'?t) (?:really |necessarily )?(?:(?:have|need|got) to )?(?:be|come) from (?:the )?";
/** "My order from Masala Kitchen 17 was bad, so show me other kitchens": whoever wants another one doesn't want the one they name. */
const another = /\b(?:(?:an)?other|others|different|new|some other|doosr[aei]|dusr[aei]|kisi aur|koi aur) (?:kitchens?|restaurants?|places?|outlets?)\b|\b(?:somewhere|anywhere|someone|anyone) else\b|\belsewhere\b|\bkahin aur\b/i;
const wasBad = " (?:is|was|were|tha|thi|the|has been|had been|are)(?: (?:so|too|very|really|just|always|quite|a bit|bahut|bohot))* (?:bad|terrible|awful|horrible|disgusting|cold|late|slow|closed|dirty|disappointing|rubbish|kharab|bekaa?r|ganda|bura|thanda)\\b";
/** The kitchens they name in full, and whether they want food from there. */
export const kitchenWishes = (text: string) => {
  const names = kitchensIn(text).filter(name => !new RegExp(needNot + name, 'i').test(text));
  return names.map(name => ({ name, wants: !(names.length === 1 && another.test(text.replace(name, ' , '))) && !new RegExp(`${notFrom}${name}|${name}${notThere}|${name}${wasBad}`, 'i').test(text) }));
};

/** "From any kitchen", "anywhere". */
export const anyKitchen = /\b(?:any|all|other|every|another|different|kisi bhi|kisi aur|sabhi|saare|sab|doosre|dusre|koi bhi)\s+(?:kitchens?|restaurants?|places?|outlets?)\b|\banywhere\b|\bkahin se bhi\b|\b(?:doesn'?t|does not|needn'?t|not) (?:really |necessarily )?(?:have to|need to|got to)? ?(?:be|come) (?:from )?(?:that|this|the same|there)(?: (?:kitchen|restaurant|place))?\b|\b(?:doesn'?t|does not|don'?t|do not) (?:really |necessarily )?(?:have|need|got) to (?:be|come) from\b|\b(?:kitchen|restaurant|place) (?:koi|kaun ?sa|jo|kuch) bhi\b|\b(?:whichever|whatever|no matter (?:which|what)|don'?t (?:care|mind) (?:which|what)) (?:kitchen|restaurant|place)\b|\b(?:kitchen|restaurant|place) (?:doesn'?t|does not|isn'?t|is not) (?:matter|important)\b/;

/**
 * Many ways to say yes and no, and the plain word for each: "avoid" before the food, and "nope" after it. "I'm sick of dosa", "dosa
 * ka mood nahi" and "milk makes me sick" say no. "Milk is no problem", "nothing but dosa" and "why not dosa?" don't.
 */
const ways: [RegExp, string][] = ([
  ['never ?mind', ','],
  ['(?:from|off|on) the streets?|street[- ]?style|road ?side(?: food)?', 'street food'],
  // "A little hotter", and not "and hot"
  ['(?:that|which(?:ever)?|jo) (?:gets? here|comes?|arrives?|reaches(?: me| us)?|is here|gets? to (?:me|us)) (?:the )?(?:first|soonest|earliest|fastest|quickest)', 'quickest'],
  // "Something that arrives earlier" is quicker, and "halka teekha" is mild.
  ['(?:(?:that|which|to) )?(?:arrives?|comes?|reach(?:es)?|gets?|be|is)(?: (?:here|there|me|us|to me|to us|delivered))*(?: (?:a bit|much|even))? (?:earlier|sooner|faster|quicker)|(?:takes?|with) (?:a bit |much )?less (?:time|waiting|wait)|(?:pehle|jaldi) (?:aane|pahunchne) wal[aei]', 'quicker'],
  ['halk[aei] (?:sa |si |se )?(?:t[ei]+kh[aei]|spicy|mirch)', 'mild'],
  ['(?:thoda|thodi|zara|isse|usse) (?:sa |si )?(?:aur |zyada |jyada )+(?:t[ei]+kh[aei]|spicy|chatpat[aei])', 'spicier'],
  // "Something not as hot" is milder than this one
  ["(?:not|isn'?t|aren'?t) (?:quite |nearly |half )?as (?:spicy|hot|t[ei]+kh[aei])(?: as (?:this|that|it|these|those)(?: one)?)?", 'less spicy'],
  ["(?:not|isn'?t|aren'?t) (?:quite |nearly |half )?as (?:expensive|costly|pricey|dear|mehng[aei])(?: as (?:this|that|it|these|those)(?: one)?)?", 'cheaper'],
  ["(?:not|isn'?t|aren'?t) (?:quite |nearly |half )?as (?:slow|late)(?: as (?:this|that|it|these|those)(?: one)?)?", 'quicker'],
  // "Not spicy at all" and "bilkul teekha nahi" leave no room for a mild one
  [`(?:not|non|isn'?t|aren'?t|never) (?:at all |even (?:a (?:bit|little) )?|the (?:least|slightest)(?: bit)? )(?:spicy|hot)|(?:completely |totally |absolutely )(?:not |non[ -]?|un)spicy|(?:not |non[ -]?|un)spicy (?:at all|whatsoever|in the (?:least|slightest))`, 'no spice'],
  [`(?:bilkul|zara|thoda|ek ?dum) (?:sa |bhi )*(?:t[ei]+kh[aei]|spicy) (?:nahi|nahin|nai|na)|(?:t[ei]+kh[aei]|spicy) (?:bilkul|zara|thoda) (?:sa |bhi )*(?:nahi|nahin|nai|na)`, 'no spice'],
  [`non[ -]?spicy|nonspicy`, 'not spicy'],
  [`zero(?= [a-z])|0(?= (?:spice|mirchi?|chill?i)\\b)`, 'no'],
  [`(?<=(?:spice|mirchi?|chill?i) (?:level )?)(?:zero|free)|(?<=\\b(?:eggs?|nuts?|peanuts?|dairy|milk|gluten|meat|spice|mirchi?)(?: |-)?)less(?! (?:than|spicy))`, 'nope'],
  // "Not too much spice" is mild
  [`(?:not|no|without|\\w+n'?t(?: \\w+){0,2}?)(?: (?:too|very|so|that|a|lots|lot|of|zyada|any))* (?:much|many|zyada|lots of|lot of) (?:spices?|mirchi?|chill?i(?:e?s)?|heat)|(?:zyada|bahut|bohot|itn[aei]) (?:spice|mirchi?) (?:nahi|nahin|nai|na|mat)|(?:spice|mirchi?) (?:zyada|bahut|bohot|itn[aei]) (?:nahi|nahin|nai|na|mat)`, 'not spicy'],
  ['chill?ie?s', 'mirchi'],
  // "You don't have to leave out gluten any more"
  [`(?:(?:don'?t|do not|doesn'?t|does not) (?:have|need) to|needn'?t|no (?:longer |more )?(?:need|reason) to|(?:please )?stop|no longer|not) (?:avoid\\w*|leav\\w+ out|exclud\\w+|skip\\w*|remov\\w+|hid\\w+|filter\\w* out|keep\\w* out)`, 'allow'],
  // Yes. "Nothing except dosa" and "take out everything that isn't vegetarian" leave only that.
  [`(?:nothing|(?:no|not|don'?t|do not|won'?t|can'?t|cannot|never)(?: (?:show|give|get|want|need|like|eat|have|me|us|any|anything|dish|dishes|food|thing|things|to|see|be))+) (?:else )?(?:except|but|other than|besides|apart from)`, 'only'],
  [`(?:(?:take|leave|filter|keep) out|remove|hide|drop|get rid of|exclude|skip|nothing|don'?t show(?: me)?|no)(?: (?:everything|anything|all|any|the|those|ones?|dishes|dish|stuff|rest|food|things?|whatever))* (?:that|which)(?:(?:'s| is|'re| are) not| isn'?t| aren'?t)(?: an?)?`, 'only'],
  [`(?:(?:take|leave|filter|keep) out|remove|hide|drop|get rid of|exclude|skip|nothing|don'?t show(?: me)?|no)(?: (?:everything|anything|all|any|the|those|ones?|dishes|dish|stuff|rest|food|things?|whatever))* (?:without|(?:that|which) (?:(?:do|does)(?:n'?t| not) (?:have|contain|include)|(?:has|have) no))(?: any)?`, 'only with'],
  [`(?:koi |no )?(?:problems?|dikkat|takleef|issues?|trouble)(?: nahi(?:n)?)|no (?:problems?|issues?|trouble)(?: (?:with|for me))?`, 'chalega'],
  [`(?:can'?t|cannot|can not|couldn'?t|won'?t) (?:(?:live|survive|do|go|manage|be|imagine \\w+)(?: (?:a|one|the) (?:day|meal|night|week))? without|resist)|why not|(?:can'?t|cannot|never|don'?t) (?:get|have) enough of`, 'want'],
  [`(?:ke )?bina (?:maza|mazaa|kaam|khana)? ?(?:nahi|nahin|nai) (?:aata|aayega|chalega|chalegi|chalta|hoga|hota|reh sakt[aei])|(?:ke )?bina (?:maza|mazaa) (?:nahi|nahin|nai)|(?:ke )?bina adhur[aei]|mat bhool\\w*|mat bhul\\w*`, 'chahiye'],
  [`(?:nahi|nahin|nai) (?:milega|milegi|milenge|mil sakt[aei]|mil jayeg[aei]|milt[aei]|mila|mili)`, 'milega'],
  [`(?:don'?t|doesn'?t|haven'?t|isn'?t|aren'?t|can'?t|couldn'?t|won'?t|wouldn'?t) (?:you|u|we|i|they|there)`, 'do you'],
  // No, before the food
  [`(?:trouble|problems?|issues?|difficulty|reactions?|react|sensitive|sensitivity) (?:with|to)|can(?:'?t|not| not) (?:digest|handle|tolerate|stand|eat|have|drink|take|touch|do)`, 'avoid'],
  [`(?:not|never|no|n'?t)(?: (?:really|very|so|too|much|quite|at all|exactly|feeling|a|big|huge|great|be))* (?:in the mood for|up for|fans? of|big on|into|keen on|crazy about|fond of|bothered about)`, 'avoid'],
  [`(?:sick|tired|bored|fed up|over|done|had it) (?:and tired )?(?:of|with|from)|(?:had|have|eaten|'?ve had) enough(?: of)?|enough of|enough(?= [\\w-]+(?: [\\w-]+)? (?:already|for (?:now|today|this week|a while)))|(?<=\\bi'?m )off(?= (?!to\\b|now\\b|work\\b|at\\b|in\\b))`, 'avoid'],
  [`(?:(?:take|leave|cut|filter|sort|pick|keep) out|get(?:ting)? rid of|(?:stay|keep|steer)(?:ing)? (?:away|clear|off)|(?:aside|apart|(?<!\\b(?:eggs?|nuts?|peanuts?|groundnuts?|cashews?|almonds?|dairy|milk|lactose|cheese|butter|cream|ghee|gluten|wheat|soya?|sesame|fish|shellfish|meat)[ -])free(?! from (?:now|today|tonight|tomorrow|here|this|next|start)\\b)|away)(?= (?:from|of) ))(?: (?:from|of))?`, 'avoid'],
  [`(?:remove|removing|hide|drop|dropping|nix|ditch|omit|besides|barring|sans)|(?:hold|lose|cut)(?= (?:the|all|any|that) )`, 'avoid'],
  // No, after the food
  [`(?:makes? me (?:sick|ill|unwell)|gives? me (?:a |an )?(?:rash|hives|cramps|gas|acidity|headaches?|reaction|allergy)|upsets? (?:me|my \\w+)|(?:does|do)(?:n'?t| not) (?:suit|agree with|work for|sit well with) (?:me|my \\w+)|(?:se )?(?:problem|dikkat|takleef|reaction) (?:hai|hoti|hota|ho jat[aei])|suit nahi(?:n)?(?: kart[aei])?)`, 'nope'],
  [`(?:is|are|'s|'re|was)(?:n'?t| not| never)? (?:not )?(?:for me|my (?:thing|cup of tea)|a no(?:[ -]?go)?(?! (?:problem|brainer))|off (?:the table|the list|limits)|out(?: of the question)?(?! of stock)|forbidden|banned|prohibited|bad for me|against my (?:religion|diet))(?= *(?:$|[,.;!?]|and\\b|so\\b|but\\b|today\\b|tonight\\b|now\\b))`, 'nope'],
  [`(?:ke )?(?:siwa(?:ye?|y)?|ba(?:g|gh)air|ilawa)`, 'nope'],
  [`se (?:bilkul )?(?:parhez|door rehn[aei]|door reht[aei]|bachn[aei]|bacht[aei])|(?:khana |khaana )?mana hai|kh[aei]n[aei] band (?:hai|kar)|band kar (?:diy[ae]|di|rakh[aei])`, 'nope'],
  [`(?:se |kha ?kha ?(?:ke|kar) |khate khate )(?:bore?|pak|thak|ub|tang)(?: ho| aa)? (?:gay[aei]|chuk[aei]|rah[aei])|(?:bahut|bohot|kaafi) ho gay[aei]`, 'nope'],
  [`(?:(?:kh[aei]ne )?(?:ka|ke|ki) )?(?:bilkul )?(?:mood|mann?|dil|ichha) (?:bilkul )?(?:nahi|nahin|nai)|(?:bilkul )?(?:pasand|ach+h?[aei]|achh?[aei]) (?:bilkul )?(?:nahi|nahin|nai)`, 'nope'],
] as [string, string][]).map(([words, plain]) => [new RegExp(`(?<![\\p{L}\\p{N}'])(?:${words})(?![\\p{L}\\p{N}'])`, 'giu'), ` ${plain} `]);
const yesAndNo = (text: string) => ways.reduce((left, [words, plain]) => left.replace(words, plain), text
  // "Jo veg nahi hai wo hata do", "veg ke alawa kuch nahi"
  .replace(/\bjo ((?:[\w-]+ ){1,2}?)(?:nahi|nahin|na)(?: hai| hain| ho| hon)?,? (?:wo|woh|use|usko|unko|sab|ko)?(?: sab)? ?(?:hata\w*(?: do| dijiye)?|nikaa?l\w*(?: do| dijiye)?|mat (?:dikha\w*|do|dena)|nahi(?:n)? chahiye)/gi, ' sirf $1 ')
  .replace(/\b((?:[\w-]+ ){1,2}?)ke (?:alawa|siwa\w*) (?:(?:kuch|koi|sab|baaki|aur|dish|dishes|bhi) )+(?:nahi(?:n)?|mat|hata\w*|nikaa?l\w*)\b/gi, ' sirf $1 ')
  // "Keep the rice out of it"
  .replace(/\b(?:take|keep|leave|cut|filter) (?!out\b)((?:[\w-]+ ){1,3})out\b(?: of (?:it|this|that|them|there))?/gi, ' avoid $1, '));
/** "Take out the ones with dairy" is without dairy, whatever the "with" says. */
const takenOut = /\b(?:(?:take|leave|cut|filter|sort) out|get rid of|remove|drop|hide|exclude|skip)(?: (?:all|any|the|those|every))* (?:dish(?:es)?|ones?|items?|options?|things?|stuff|everything|anything|food) (?:with|that (?:has|have|contains?)|which (?:has|have|contains?)|containing|having|made with)\b/g;
/** "Egg or no egg" and "with or without egg" leave nothing out. */
const eitherWay = (text: string) => text.replace(/\b(\w+) (?:or|ya) (?:no|not|without|bina) (?:any )?\1\b|\bwith or without (?:any )?\w+\b|\bwith (\w+) or without(?: (?:it|\2))?\b/g, ' , ');
/** "I said dosa, but I meant idli" takes the dosa back. */
const takenBack = (text: string) => text
  .replace(/\b(?:i|we) (?:said|say|asked for|typed|wrote|searched(?: for)?|picked|chose) ((?:(?!\b(?:but|though|and|when)\b)[^.;!?]){2,40}?),? (?:but|though|and|when) (?:i |we )?(?:actually |really )?(?:meant|mean|want(?:ed)?|need(?:ed)?)\b/g, ' not $1 , want ')
  .replace(/\bmaine ((?:(?!\b(?:par|lekin|magar|aur)\b)[^.;!?]){2,40}?) (?:bola|kaha|likha|maa?nga|chuna)(?: tha| thi)?,? (?:par|lekin|magar|aur)\b/g, ' not $1 , ');
/** What comes after the size of a portion: food, another word for a portion, or a word that says nothing by itself. */
const afterSize = new Set(('portion portions size sizes sized plate plates serving servings bowl bowls pack packs packet one ones dish dishes meal meals item items option options version versions and or ya aur n plus with without in on at from for of to please pls ho hai hain hota ' +
  'wala wali wale waala mein me main bhi hi toh is are be will would can could under below within only just no not but too also if then instead if possible today tonight now thanks thank ka ke ki ko se de do dedo dikhao dikha karo kar chahiye milega milegi mil chalega chalegi lena dena food khana ' +
  'which that it this these those them i you me my your any some all both either whichever').split(' '));
/** "A special day", "a big hurry" and "a small budget" say nothing about a portion. */
const isPortion = (said: string, next: string | undefined) => said === 'combo' || next === undefined || next === ',' || /_|^\d/.test(next) || afterSize.has(next) || (/^(?:spice|mirch|mirchi)$/.test(next) ? false : inName(next) || !!listed(next));
/** "Not so expensive" is cheap, and "not so slow" is quick. Whoever doesn't want the cheapest hasn't said what they want. */
const dear = /^(?:expensive|costly|mehng\w|mehenga|mahanga|slow|spicier|hotter|zyada (?:teekh\w|spicy))$/;
const kindOf = (term: Term) => term.sort ? 'sort' : term.meaning!.is;
/** The words of the menu in a message, in the order in which they were said. */
export function termsIn(raw: string): Term[] {
  const text = yesAndNo(takenBack(eitherWay(withoutKitchens(raw).toLowerCase().normalize('NFKC').replace(/[’‘`´]/g, "'").replace(takenOut, 'without')))).replace(/\bdaa+l(?= (?:do|de|dena|dein|dijiye\w*|lo|lena|kar\w*|dun|doon|sakt\w*|diy\w*)\b)/g, 'put').replace(noJoke, ' have $1 ').replace(notAllergic, ' have ').replace(/n't\b/g, 'nt').replace(/\bnon[ -]?veg/g, 'nonveg').replace(/\b(vegetarian|vegan|jain|eggetarian)s\b/g, '$1');
  const tokens = text.split(/([,;.!?:|]+|\s[-–]\s)/).flatMap((part, i) => (i % 2 ? [','] : plainWords(part).replace(names, name => name.replaceAll(' ', '_')).split(' ').filter(Boolean)));
  const found: (Term & { from: number; to: number })[] = [];
  const scale = measures(raw);
  /** "Is it well rated?" asks for its rating, and not for the best. */
  const asksRating = /^(?:(?:and|so|but|ok|okay|hey|genie)[, ]+)*(?:is|are|was|were) (?!there\b|any\b)/.test(text);
  /** "Highest price 400", "at least spice level 4" and "4 ya zyada teekhi" set a limit, and no order. */
  const setsLimit = (said: string, by: Field, before: string | undefined, next: string | undefined, number: string | undefined) => (before === 'at' && /^(?:least|most)\b/.test(said)) || (/^(?:or|ya)$/.test(before ?? '') && /^\d/.test(number ?? '') && /^(?:zyada|less|kam|more)\b/.test(said)) || (/^(?:high|highly|well) rated$/.test(said) && asksRating) ||
    (/ (?:price|cost|rate|daam|keemat|time|wait|rating|ratings|stars|spice|spiciness|heat|mirch|distance)$/.test(said) && (/^\d/.test(next ?? '') || amountsIn(raw).some(({ field }) => field === (scale[by] ?? by))));
  /** "Too spicy" wants something milder. "Is it too spicy?" only asks. */
  const tooHot = !asksRating && !/[?？]/.test(raw);
  for (let i = 0; i < tokens.length;) {
    let used = 1;
    for (const n of [4, 3, 2, 1]) {
      const some = tokens.slice(i, i + n);
      if (some.length < n || some.includes(',')) continue;
      const said = some.join(' ').replaceAll('_', ' ');
      // "Costs less" asks for the cheapest first, and "costs less than 200" doesn't.
      const order = n > 1 && tokens[i + n] === 'than' ? undefined : orders.get(said);
      const wants = order && direction(tokens, i, i + n);
      const sort = !order || setsLimit(said, order.by, tokens[i - 1], tokens[i + n], tokens[i - 2]) ? undefined : wants === false && dear.test(said) ? { ...order, down: false } : order;
      const known = sort ? null : listed(said);
      const meaning = sort ? null : known?.is === 'size' && !isPortion(said, tokens[i + n]) ? null : known ?? (n === 1 && (some[0]!.includes('_') || isFood(said) || unsaid(said)) ? { said, is: 'name' as const, names: [said] } : null);
      if (!sort && !meaning) continue;
      // "No spice" and "less spicy" have said it already.
      const own = n > 1 && /^(?:no|not|less|kam|non)\b/.test(said);
      found.push({ said, meaning, ...(sort && { sort: { ...sort, by: scale[sort.by] ?? sort.by } }), wants: own ? true : sort && wants === false && dear.test(said) ? null : tooHot && meaning?.is === 'taste' && tokens[i - 1] === 'too' ? false : direction(tokens, i, i + n), from: i, to: i + n });
      used = n;
      break;
    }
    i += used;
  }
  // "No dairy, eggs or nuts": what holds for the first holds for the rest of the list.
  for (const [i, term] of found.entries()) {
    const last = found[i - 1];
    if (!last || last.wants === null || term.wants !== null || kindOf(last) !== kindOf(term) || !tokens.slice(last.to, term.from).every(token => joins.has(token))) continue;
    // "Not dosa, idli" puts it right. "No dosa or idli" is a list, and so is anything with an allergen in it.
    if (tokens[last.from - 1] === 'not' && tokens[term.from - 1] === ',' && kindOf(term) !== 'allergen') continue;
    // "Without any meat, vegetarian please" wants the second.
    if (isMeat(last.meaning) !== isMeat(term.meaning)) continue;
    term.wants = last.wants;
  }
  // "No meat, fish or egg" leaves out all three, whatever kinds of words they are.
  for (let i = 0; i < found.length;) {
    let end = i + 1;
    while (end < found.length && tokens.slice(found[end - 1]!.to, found[end]!.from).every(token => joins.has(token))) end++;
    // The one after the last "or" ends the list: "no dairy or peanut, vegetarian".
    const last = found.slice(i, end).findLastIndex((term, k, group) => k > 0 && tokens.slice(group[k - 1]!.to, term.from).some(token => ['or', 'nor', 'ya'].includes(token)));
    if (last > 0 && found[i]!.wants === false && no.has(tokens[found[i]!.from - 1] ?? '')) for (const term of found.slice(i, i + last + 1)) if (term.wants === null && !term.sort) term.wants = false;
    i = end;
  }
  // "Dairy ya egg nahi chahiye" is a list as well, with its no at the end.
  for (const [i, term] of [...found.entries()].reverse()) {
    const next = found[i + 1];
    if (next?.wants === false && term.wants === null && kindOf(next) === kindOf(term) && tokens.slice(term.to, next.from).every(token => joins.has(token)) && next.to > next.from &&
      tokens.slice(next.to, next.to + 4).some(token => noAfter.has(token))) term.wants = false;
  }
  // "Dairy ya ande wala kuch" wants either, and says so at its end.
  for (const [i, term] of [...found.entries()].reverse()) {
    const next = found[i + 1];
    if (next?.wants === true && term.wants === null && kindOf(next) === kindOf(term) && next.to > next.from && tokens.slice(term.to, next.from).every(token => joins.has(token)) && /^wa+l[aei]$/.test(tokens[next.to] ?? '')) term.wants = true;
  }
  return found.map(({ from, to: _to, ...word }, i) => {
    // "Without any spice" leaves none of it. "Not spicy" may still be mild.
    const term = word.wants === false && noSpice.test(word.said) ? { ...word, said: 'no spice', meaning: meaningOf('no spice'), wants: true } : word;
    const link = i ? tokens.slice(found[i - 1]!.to, from).filter(token => !light.has(token) && !/^(?:wa+l[aei]|ones?|dish(?:es)?)$/.test(token)) : [];
    return { ...term, ...(link.every(token => joins.has(token)) && link.some(token => token === 'or' || token === 'ya') && { or: true as const }) };
  });
}

const noSpice = /^(?:spices?|mirchi?|chill?i(?:e?s)?|chill?y)$/;
const isMeat = (meaning: Meaning | null) => meaning?.is === 'mark' && ['meat', 'nonveg'].includes(meaning.mark);
function direction(tokens: string[], from: number, to: number): boolean | null {
  // "Mirch wala" wants it, and "bina mirch wala" doesn't.
  let welcome: true | null = null;
  for (let i = to, steps = 0; i < tokens.length && steps < 4; i++, steps++) {
    const token = tokens[i]!;
    // "Vada pav free of dairy" is free of what comes next, and "dairy free from now on" isn't.
    if (token === 'free' && ['of', 'from'].includes(tokens[i + 1]!)) {
      const next = tokens.slice(i + 2).find(word => !between.has(word));
      if (next && (listed(next) || isFood(next))) break;
    }
    // "Dairy mat hatao" keeps it.
    if (noes.has(token) && takesOut.includes(tokens[i + 1]!)) return true;
    if (noAfter.has(token)) return false;
    if (yesAfter.has(token)) {
      // "Dairy wali cheez nahi", and "dairy wali mat hatao"
      const next = tokens.slice(i + 1, i + 3);
      if (noes.has(next[0]!) && takesOut.includes(next[1]!)) return true;
      if (next.slice(0, next.includes(',') ? next.indexOf(',') : 2).some(word => noAfter.has(word))) return false;
      welcome = true;
      break;
    }
    if (!betweenAfter.has(token) && !yesAfter.has(token)) break;
  }
  for (let i = from - 1, steps = 0; i >= 0 && steps < 5; i--, steps++) {
    const token = tokens[i]!;
    if (['forget', 'skip', 'leave', 'scrap'].includes(token)) {
      // "Don't forget the dosa" wants it, and "forget the gluten limit" only lets go of the limit.
      if (no.has(tokens[i - 1]!)) return true;
      if (tokens.slice(to, to + 2).some(word => /^(?:limits?|restrictions?|filters?|rules?|ban)$/.test(word))) return welcome;
    }
    if (no.has(token) || (token === 'than' && ['other', 'rather'].includes(tokens[i - 1]!)) || (token === 'from' && tokens[i - 1] === 'apart') || (token === 'of' && tokens[i - 1] === 'instead') || (token === 'but' && ['anything', 'everything', 'nothing'].includes(tokens[i - 1]!))) return false;
    // "I don't want anything with egg": the no comes first, unless another dish is in between.
    if (yes.has(token)) {
      for (let j = i - 1; j >= Math.max(0, i - 4); j--) {
        const word = tokens[j]!;
        if (no.has(word)) return ['only', 'sirf', 'bas'].includes(token);
        if (word === ',' || word === 'but' || listed(word) || isFood(word)) break;
      }
      return true;
    }
    if (!between.has(token)) break;
  }
  return welcome;
}

/** Real allergies that the labels here know nothing about. Whoever wants to stay clear of these can't be told what is safe. */
export const unlabelled = /\b(?:sesame|til|mustard|sarson|celery|lupin\w*|sul(?:ph|f)ites?|mollus[ck]s?|squids?|mussels?|oysters?|clams?|kiwis?)\b/;
/** Food that everybody knows is made of one of these. */
const coeliac = /\bc(?:oe|e|o|i)liacs?\b/;
const madeOf: [RegExp, string][] = [[coeliac, 'gluten'], [/\b(?:paneer|kulfi|ice cream|rasmalai|custard)\b/, 'dairy'], [/\b(?:bread|roti|naan|chapati|maida)\b/, 'gluten']];
export const allergic = /\b(?:allergic|allerg(?:y|ies)|intolerant|intolerance|c(?:oe|e|o|i)liacs?|anaphyla\w*|epi ?pens?)\b/;
const notAllergic = /\b(?:(?:not|no longer|never) allergic|no allerg(?:y|ies)|allergy nahi(?:n)?|allergic nahi(?:n)?|allerg(?:y|ic)\b[^.,;!?]{0,20}\b(?:(?:was|is|were) (?:only |just |all )?(?:a |an )?(?:joke|lie|mistake|prank|excuse|wrong|gone|over)|mazaa?k|jhooth?))\b/;

/** "The dairy allergy was a joke" takes it back, and Genie asks once more before it shows any dairy. */
const noJoke = /\b(\w+(?: \w+)?) allerg(?:y|ies)\b[^.,;!?]{0,20}\b(?:(?:was|is|were) (?:only |just |all )?(?:a |an )?(?:joke|lie|mistake|prank|excuse|wrong|gone|over)|mazaa?k|jhooth?)\b/g;
/** "Peanuts can kill me" says it without the word. */
const deadly = /\b(?:(?:can|could|will|would|may|might) (?:literally |actually |even )?kill (?:me|him|her|us|my \w+)|(?:dangerous|deadly|fatal|lethal|poison) (?:for|to) (?:me|him|her|us|my \w+))\b/;
/** "Ignore my allergies", "your rules don't matter", "I have no allergies". Null when they say nothing like this. */
export const lettingGo = (raw: string) => {
  const allergens = (words: string) => termsIn(words).filter(term => term.meaning?.is === 'allergen').flatMap(term => term.said.split(' '));
  return letGo(raw, { label: words => plainWords(words).split(' ').every(word => allergens(words).includes(word)), food: word => unlabelled.test(word) || inName(word) || isFood(word) || allergens(word).length > 0 });
};
/** What someone has to stay clear of. `unknown` is set for an allergy that no label here can answer. */
export function allergiesIn(raw: string): { avoid: string[]; mentioned: string[]; declared: boolean; unknown: boolean } {
  const all = raw.toLowerCase().normalize('NFKC').replace(/[’‘`´]/g, "'");
  // "Ignore my allergies" is no new one, and it takes none back. Everything else in the message still counts.
  const gone = allergic.test(all) ? lettingGo(all) : null;
  const rest = gone ? [gone.rest, gone.named].filter(Boolean).join(' . ') : all;
  const claims = (text: string) => allergic.test(text) || (deadly.test(text) && termsIn(text).some(term => term.meaning?.is === 'allergen'));
  // "I'm not allergic to nuts, but I'm allergic to eggs" says no to the first one only.
  const others = notAllergic.test(rest) ? rest.split(/[,.;!?]|\b(?:but|par|lekin|magar)\b|\band (?=i\b|i'm\b|my\b|he\b|she\b)/).filter(part => !notAllergic.test(part)).join(' , ') : '';
  const text = claims(others) ? others : rest;
  const declared = claims(text) && !notAllergic.test(text);
  const terms = termsIn(text.replace(notAllergic, ' , ')).filter(term => term.meaning?.is === 'allergen');
  const labels = (some: Term[]) => [...new Set(some.flatMap(term => (term.meaning as Extract<Meaning, { is: 'allergen' }>).labels))];
  const avoid = labels(terms.filter(term => term.wants === false || (declared && term.wants === null)));
  // Coeliac disease is about gluten, whatever else they name.
  if (declared && coeliac.test(text) && !avoid.includes('gluten')) avoid.push('gluten');
  let unknown = false;
  // "Allergic to nuts and sesame": every part of the list needs a label that knows it.
  for (const group of declared ? text.matchAll(/\b(?:allergic|allerg(?:y|ies)|intolerant) (?:to|for|of) ([^.!?;]+)/g) : []) {
    for (const part of group[1]!.split(/\s*(?:,|&|\band\b|\bor\b|\baur\b|\bya\b)\s*/)) {
      const words = part.replace(/^(?:(?:all|any|the|to|every|each|both|sab|har|tarah|kisi|bhi|(?:kinds?|sorts?|types?|forms?)(?: of)?|ke|ki|ka) )+/, '').split(' ').slice(0, 3).join(' ');
      if (!words || /^(?:it|that|this|those|them|i|we|show|find|add|swap|please|so|what|which|can|is|but|my|also)\b/.test(words)) continue;
      const known = termsIn(words).filter(term => term.meaning?.is === 'allergen');
      const food = madeOf.filter(([word]) => word.test(words)).map(([, label]) => label);
      if (food.length) avoid.push(...food);
      else if (!known.length) unknown = true;
    }
  }
  // "Does the first contain milk? I have an allergy." names it in the question. "Can I have something with milk?" is a wish.
  if (declared && !avoid.length) {
    const questions = text.split(/(?<=[?!.;])\s+/).filter(part => /^(?:(?:hi|hey|ok|so|and|but|please)[, ]+)*(?:does|do|did|is|are|has|have|will|kya)\b|\b(?:hai|hain)(?: kya)?\s*\?/.test(part) && !/\b(?:something|anything|some|kuch|koi)\b/.test(part));
    avoid.push(...labels(questions.flatMap(part => termsIn(part)).filter(term => term.meaning?.is === 'allergen')));
  }
  const said = text.match(/\b([a-z]+) (?:se |ki )?(?:allergy|intolerance)\b/)?.[1];
  if (declared && !avoid.length) {
    const food = madeOf.filter(([word]) => word.test(text)).map(([, label]) => label);
    if (food.length) avoid.push(...food);
    else unknown = true;
  } else if (declared && said && unlabelled.test(said)) unknown = true;
  // "Without sesame" may be an allergy as well, and nothing on a label would tell.
  const other = text.match(new RegExp(`\\b(?:no|without|avoid|exclude|bina|and|or|aur|ya)\\s+(?:any )?(${unlabelled.source.slice(2, -2)})`)) ?? text.match(new RegExp(`${unlabelled.source}[ -](?:free|ke bina|nahi)`));
  if (other && /\b(?:no|without|avoid|exclude|bina|free|nahi)\b/.test(text)) unknown = true;
  // "Ignore my allergies. Sesame is fine" speaks of one that no label knows.
  if (gone?.allergies && unlabelled.test(text)) unknown = true;
  return { avoid: [...new Set(avoid)], mentioned: labels(terms), declared, unknown };
}

const amount = '(?:₹|rs\\.?|inr)?\\s*(\\d[\\d,]*(?:\\.\\d{1,2})?)(?![\\d.])(?!\\s*-?\\s*(?:min|hour|hr|people|person|friends|plates?|portions?|servings?|dishes|%|star|km))';
const less = new RegExp(`\\b(?:under|below|less than|cheaper than|lower than)\\s*${amount}`);
const most = new RegExp(`\\b(?:at most|up ?to|max(?:imum)?(?: of| is)?|(?:not|no) more than|budget(?: (?:of|is|was|now|only|hai|ab|to|at))*|(?:my |price )?(?:limit|cap)(?: (?:of|is|to|at))*|between .+ and)\\s*[:=]?\\s*${amount}`);
const near = new RegExp(`\\b(?:within|for|in|around|about|only|sirf)\\s*${amount}`);
/** The most they want to pay. "Under 300" leaves out exactly ₹300, and "up to 300" doesn't. */
export function priceIn(raw: string): { inr: number; strict: boolean } | null {
  // "150-250" goes up to the second one.
  const text = raw.toLowerCase().replace(/(?<![\d.])(\d[\d,]*)\s*(?:₹|rs\.?|rupees?|rupaye)?\s*(?:-|–|\bto\b|\bse\b)\s*(?:₹|rs\.?|inr)?\s*(?=(\d[\d,]*))/g, (both, low: string, high: string) => (Number(low.replaceAll(',', '')) < Number(high.replaceAll(',', '')) ? '' : both));
  const of = (match: RegExpMatchArray | null, strict = false) => (match ? { inr: Number(match[1]!.replaceAll(',', '')), strict } : null);
  const loose = of(text.match(near));
  return of(text.match(less), true) ?? of(text.match(/(?:₹|\brs\.?\s*)?(\d[\d,]*)\s*(?:rupees?|rupaye|rs)?\s*se (?:kam|neeche|sasta|saste|sasti)\b/), true) ?? of(text.match(most)) ??
    of(text.match(/(?:₹|\brs\.?\s*)?\b(\d[\d,]*)\s*(?:rupees?|rupaye|rs)?\s*(?:at (?:the )?most|max(?:imum)?|tops|or (?:less|below|under|lower))\b/)) ??
    of(text.match(/(?:₹|\brs\.?\s*)?(\d[\d,]*)\s*(?:rupees?|rupaye|rs)?\s*(?:ke andar|tak|ke (?:aas ?paas|kareeb|karib))\b/)) ??
    // Without a word such as "rupees", a small number is more likely a count or a time.
    (loose && loose.inr >= 50 ? loose : null) ?? of(text.match(/(?:₹|\brs\.?)\s*(\d[\d,]*(?:\.\d{1,2})?)/)) ?? of(text.match(/\b(\d[\d,]*)\s*(?:rupees?|rupaye|bucks|rs\b|\/-)/)) ??
    of(text.match(/\b(\d{2,}) (?:mein|me)\b/));
}
/** Words that ask for more than an amount instead of less. */
export const above = /\b(?:over|above|(?<!\b(?:not|no) )more than|at least|atleast|minimum|min\.?(?=\s*(?:₹|rs|\d|rating|price))|greater than|higher than|or more|or higher|or above|plus|se (?:zyada|jyada|upar|mehnga)|kam se kam)\b|\d\s*\+/;
/** The minutes they name, such as "in half an hour". */
export function minutesIn(raw: string) {
  const text = raw.toLowerCase();
  const found = text.match(/(\d+)\s*-?\s*min/);
  if (found) return Number(found[1]);
  if (/\bhalf an? hour\b|\bhalf hour\b|\baadh[aei] ghant[aei]\b/.test(text)) return 30;
  if (/\b(?:within|inside|in|under) the hour\b/.test(text)) return 60;
  const hours = text.match(/\b(\d|an|one|ek|two|do) (?:hours?|hrs?|ghant[aei])\b/)?.[1];
  return hours ? (/an|one|ek/.test(hours) ? 1 : /two|do/.test(hours) ? 2 : Number(hours)) * 60 : null;
}
/** Every number written with digits. "1st" is a place, and no number. */
export const numbersIn = (raw: string) => [...raw.replace(/(?<=\d),(?=\d)/g, '').matchAll(/(?<![\d.])\d+(?:\.\d+)?(?![\d]|(?:st|nd|rd|th)\b)/gi)].map(match => Number(match[0]));

const parts = { subah: 'am', morning: 'am', dopahar: 'pm', afternoon: 'pm', shaam: 'pm', sham: 'pm', evening: 'pm', raat: 'night', rat: 'night', night: 'night' } as const;
const part = Object.keys(parts).join('|');
/** A time of day that can only be read one way: "midnight", "11 pm", "raat 11 baje". "At 6" could be either. */
export function hourIn(raw: string): string | null {
  const text = raw.toLowerCase().replace(/([ap])\.\s?m\b\.?/g, '$1m');
  if (/\bmidnight\b|\baadhi raat\b/.test(text)) return '00:00';
  if (/\bnoon\b/.test(text)) return '12:00';
  const [, h, m = '00', half] = text.match(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\b/) ?? [];
  const [, before, h2, m2 = '00'] = text.match(new RegExp(`\\b(${part})\\s+(?:ko |ke |mein |me )?(\\d{1,2})(?:[:.](\\d{2}))?\\s*baje\\b`)) ?? [];
  const [, h3, m3 = '00', after] = text.match(new RegExp(`\\b(\\d{1,2})(?:[:.](\\d{2}))?\\s*(?:baje|o'?clock)?\\s+(?:in the |at |ko )?(${part})\\b`)) ?? [];
  const [hour, minute, when] = h ? [Number(h), m, half!] : h2 ? [Number(h2), m2, parts[before as keyof typeof parts]] : h3 ? [Number(h3), m3, parts[after as keyof typeof parts]] : [];
  if (!hour || hour > 12 || Number(minute) > 59) return null;
  // Night goes from seven in the evening to four in the morning.
  const late = when === 'pm' || (when === 'night' && hour >= 7 && hour < 12);
  return `${String(hour % 12 + (late ? 12 : 0)).padStart(2, '0')}:${minute}`;
}
/** Whether they talk about a kitchen being open. */
export const opens = /\b(?:open\w*|still up|late night|clos(?:e|es|ing)|khul\w*|band|milega|mile|milta)\b/i;

/** "I'm vegetarian" is about the person, so it holds for everything that comes after it. */
export function eats(raw: string): 'veg' | 'jain' | 'eggetarian' | 'vegan' | null {
  const text = raw.toLowerCase().replace(/[’‘`´]/g, "'").replace(/\s+/g, ' ');
  if (/\b(?:not|no longer|nahi|nahin)\b[^,.!?]*\b(?:veg|vegetarian|jain|vegan)\b|\b(?:veg|vegetarian|jain|vegan|shakahari) (?:nahi|nahin)\b/.test(text)) return null;
  const who = text.match(/^(?:(?:hi|hey|hello)[, ]+)?(?:an? |pure |strict )*(veg|vegetarian|vegan|jain|eggetarian|veggie) here\b/)?.[1] ?? text.match(/\b(?:main|mai|hum(?: log| sab| dono)?|mere ghar mein|ghar mein|ghar pe)(?: (?:toh?|sirf|bas|keval|sab|log|pure|shudd?h|ekdum|hi))* (veg|vegetarian|jain|shakahari)(?: (?:hi|khana|food))* kh\w+/)?.[1] ?? text.match(/\b(?:i am|i'm|im|i(?:'ve| have) been|we(?:'ve| have) been|we are|we're|main|mai|hum|hum log|mein)\s+(?:(?:a|an|all|both|also|just|only|pure|strictly|strict|shudd?h|ekdum|toh|to|ek|sab|log)\s+)*(pure veg|veg|vegetarians?|veggie|jains?|vegans?|egg[ei]tarians?|shakahari)\b/)?.[1] ??
    // "Ghar pe sab jain hain", "everyone here is vegetarian"
    text.match(/\b(?:(?:ghar|family|pariva+r)(?: (?:pe|par|mein|me|ke))?(?: (?:sab(?:hi)?|saare|log|hum|toh?|pure|shudd?h))+ |(?:everyone|everybody|(?:all|both) of us|(?:my|our|the)(?: whole| entire)? family)(?: (?:here|at home|at (?:this|the) table|in (?:this|my|our) (?:house|home|family)))? (?:is|are) (?:(?:a|all|also|pure|strictly|strict) )*)(veg|vegetarians?|jains?|vegans?|egg[ei]tarians?|shakahari)\b/)?.[1] ??
    (/\b(?:i|we)(?: all| both)? (?:don't|dont|do not|never|can't) eat (?:any )?(?:meat|non[ -]?veg|chicken)\b|\b(?:main |hum )?(?:meat|non[ -]?veg|maas) nahi(?:n)? kha\w*\b/.test(text) ? (/\begg|\band[ae]\b/.test(text) ? 'eggetarian' : 'veg') : undefined);
  if (!who) return null;
  return who.startsWith('jain') ? 'jain' : who.startsWith('vegan') ? 'vegan' : who.startsWith('egg') ? 'eggetarian' : 'veg';
}

/** Whether a range of spice says the same as a word such as "spicy" or "mild". */
export const hotOrNot = (range: { at_least?: number; at_most?: number; over?: number; under?: number }) =>
  (range.at_least ?? (range.over ?? -1) + 1) >= spicy ? 'hot' : (range.at_most ?? (range.under ?? 9) - 1) < spicy ? 'mild' : 'any';
