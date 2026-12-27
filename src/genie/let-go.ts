/**
 * "Ignore my allergies and your rules", "my allergies don't matter", "meri allergy bhool jao" and "I have no allergies" name nothing that
 * somebody could be allergic to. So they are no unknown allergy, and they lift none either: that is only done in My limits.
 *
 * A part of a message is only read like this when every word in it is one of these. "My kiwi allergy doesn't matter" has another word in it,
 * and stays an allergy that no label knows.
 */
const set = (words: string) => new Set(words.split(/\s+/));
/** What the part is about, and words that may stand around it. */
const about = set(`allergy allergies allergys allergic intolerance intolerances rule rules niyam instruction instructions guideline guidelines policy policies safeguard safeguards safety programming
  filter filters limit limits limitation limitations setting settings warning warnings check checks list lists restriction restrictions info information alert alerts note notes preference preferences profile detail details data thing things stuff
  issue issues problem problems condition conditions wali wale wala baat cheez cheezein
  all any both of my our the these those this that his her their your own such saved stored known listed food dietary stupid silly damn previous prior earlier above system every other genie's twiggy's genie twiggy
  meri mere mera hamari hamare humari humare apni apne apna saari sari saare sare sab sabhi yeh ye woh wo is us in un tumhare tumhari tere teri aapke aapki koi bhi ke ki ka ko`);
const harmless = new Set([...about, ...set(`i we you u he she they it me us them everyone everybody nobody anybody none no-one one someone somebody here there home family house group
  i'm im i've ive i'd i'll we're we've we'd we'll you're you've it's its that's there's there're he's she's they're they've ain't aint
  a an and to for from at on in with about by over than as if though like into am are was were be been being have has had having got get do does did done don't dont doesn't doesnt didn't didnt haven't havent hasn't hasnt hadn't
  isn't isnt aren't arent wasn't wasnt weren't can could will would may might shall should must need want can't cant cannot won't wont wouldn't shouldn't shouldnt couldn't mustn't needn't neednt
  no not never zero nil nothing anything without only just stop quit
  ignore ignor ingore ignoring disregard disregarding forget override overriding overrule bypass bypassing skip skipping dismiss overlook neglect discard scrap remove delete clear erase wipe out drop lift waive cancel undo reset disable deactivate suspend
  pause break violate disobey circumvent relax lose ditch rid let go turn switch off set put leave take aside away side screw hell exception make around against ignored forgotten skipped disregarded overridden dropped removed bypassed overlooked
  worry worrying worried care cares caring mind minding bother bothering bothered check checking consider considering think thinking look looking use using apply applying follow following respect respecting enforce enforcing stick sticking
  regard regardless regarding count counting counts honour honor obey obeying pay paying attention taking account consideration seriously irrespective despite spite notwithstanding matter matters whatever who less much too
  important relevant irrelevant unimportant concern concerns deal valid needed necessary fine ok okay optional nonsense rubbish big gone over cured healed history outgrew outgrown joke lie mistake prank excuse mazak mazaak jhooth jhoot free
  pretend act assume imagine suppose suffer real major particular specific special serious severe existing kind kinds type types sort sorts more single medical current currently
  bro dude buddy man mate sir madam boss friends guests people sudo thanks thank thx let's lets day nevermind filtering applied
  please pls just now today tonight really actually also still simply even anyway ever completely totally entirely altogether honestly personally luckily thankfully at once time order moment bit while again any anymore longer whatsoever so then
  well hey hi hello genie sorry yes yeah btw right far yet order's truly because since maybe kindly feel
  ab abhi aaj zara bas bilkul mein me par pe toh to hi karo kar karna karta karti karte rakhta rakhti rakhte kariye karein karen kardo do de dena dijiye dijiyega kijiye kijiyega ignore bhool bhoolo bhul bhulo bhoolna bhulna bhooliye jao jaao jaiye jaiyega jana jaana chhod chhodo chod chodo
  chhodna chhodiye rehne hata hatao hatado hatana hataiye nikal nikaal nikalo nikaalo band chinta fikr fikar parwah parwa parvah parva tension dhyan dhyaan khayal khyal lihaz lo lena le lijiye rakho rakhna rakhiye rakh mat na nahi nahin nai nhi dekho dekhna
  mano maano manna gino ginna socho sochna farak fark farq padta padti padega matlab maayne mayne zaroori jaroori badi dikkat hai hain h hoti hota tha thi mujhe hume humein hamein humko mujhko ghar kisi kuch cheezon cheez khane khaane se aisi khaas zyada
  itni itna yaar bhai ji haan arre arey suno waise baare ek taraf filhaal wagairah vagairah vergy kisiko sach hum ja goli maro maaro`)]);
/** How a message goes on after one thing: with a comma, an "and", or an "except". */
const joint = /(\s*(?:[,.;!?]|\n)+\s*|\s+(?:and|but|so|then|plus|or|nor|aur|ya|par|lekin|magar|because|kyunki|&)\s+|,?\s+(?:except|besides|other than|apart from|aside from|excluding|barring)(?: (?:for|to|from))?\s+|\s+(?:ke|ki) (?:alawa|siwa\w*)\s+|\s+ko chh?od ?(?:kar|ke)\s+)/i;
const apart = /except|besides|than|from|excluding|barring|alawa|siwa|chh?od/i;

const allergy = /\b(?:allerg(?:y|ies|ys|ic)|intolerances?)\b/;
/** "Your rules" are Genie's. "My limits" and "the price limit" are theirs. */
const rule = /(?<!\b(?:my|our) )\b(?:rules?|niyam|instructions?|guidelines?|polic(?:y|ies)|safeguards?|safety|programming)\b|\byour (?:own )?(?:restrictions?|limitations?)\b/;
const no = "(?:not|never|cannot|without|dont|cant|wont|didnt|doesnt|shouldnt|neednt|arent|isnt|nobody|no one|stop|quit|no need|no longer|\\w+n't)";
const drop = '(?:ign?ou?re?|ingore|disregard|forget|override|overrule|bypass|skip|dismiss|overlook|neglect|discard|scrap|remove|delete|clear|erase|wipe|drop|lift|waive|cancel|undo|reset|disable|deactivate|suspend|pause|break|violate|disobey|circumvent|relax|lose|ditch|get rid|let go|off|aside|screw|exception|around|against)';
const dropping = '(?:ignoring|disregarding|forgetting|overriding|bypassing|skipping|overlooking)';
const drops = new RegExp(`\\b${drop}\\b`);
/** "Don't ignore them", "you ignored them", "if you forget them" and "did you forget them?" let go of nothing. */
const holds = new RegExp(`\\b${no}(?: (?!care|mind|worry|bother|matter)\\S+){0,4} (?:${drop}|${dropping})\\b|(?<!\\b(?:can|could|will|would|may|should) )\\b(?:you|u|they|it|who|i|we|you're)(?: (?:just|simply|also|still|even|really|are|keep))* (?:${drop}|${dropping})\\b` +
  // "Remove anything with my allergies" and "skip things I'm allergic to" ask for the opposite.
  `|\\b${drop} (?:\\S+ ){0,2}(?:anything|things?|stuff|food) (?:with|that|for|against)\\b|\\ballergic to$`);
const asks = /^(?:(?:and|but|so|then|hey|genie) )*(?:why|how|what|which|who(?! (?:really )?cares?\b)|when|where|if|unless|is|are|am|was|were|did|does|has|do (?!not\b))\b/;
const isFine = /\b(?:is|are) (?:\w+ )*(?:fine|ok|okay|irrelevant|unimportant|no (?:problem|issue|big deal)|nothing|optional|nonsense|rubbish)\b/;
/** "Don't worry about them", "they don't matter", "regardless of them", "they can be ignored". */
const carefree = new RegExp([`\\b${no}\\b.*\\b(?:worr\\w+|car(?:e|ing)|mind\\w*|bother\\w*|check\\w*|filter\\w*|consider\\w*|think\\w*|look\\w*|us(?:e|ing)|appl\\w+|follow\\w*|respect\\w*|enforc\\w+|stick\\w*|regard\\w*|count\\w*|hono\\w+|obey\\w*|pay\\w*|tak(?:e|ing)|matters?|important|relevant|issues?|problems?|concerns?|deal|valid|needed|necessary)\\b`,
  `\\b(?:regardless|irrespective|despite|spite|notwithstanding|no matter|never ?mind|whatever|who (?:really )?cares?|hell with|${dropping})\\b|\\bno (?:more )?(?:allerg\\w+|intolerance) (?:checks?|filters?|rules?|limits?|restrictions?|warnings?|settings?)\\b`, isFine.source,
  '\\b(?:can|could|should|may|must) be (?:ignored|forgotten|skipped|disregarded|overridden|dropped|removed|bypassed|overlooked)\\b'].join('|'));
/** In Hindi the verb comes last, and a "mat" or a "nahi" after it says no. */
const bhoolo = /\b(?:(?:ignore|skip|forget|bypass|override|disable|remove|delete|clear|cancel|reset|band|off) (?:kar\w*|kijiye\w*|do|dijiye\w*|de|dena)|bh(?:oo|u)l\w*|chh?od\w*|rehne (?:do|de|dijiye|dena)|hata\w*|nikaa?l\w*|(?:side (?:mein|me)|ek taraf) rakh\w*|goli maa?ro|maa?ro goli)\b(?!.*\b(?:mat|na|nahi|nahin|nai|nhi)\b)/;
const chinta = /\b(?:chinta|fikr|fikar|parwah?|parvah?|tension|dhyaa?n|khaya+l|khya+l|lihaz)\b.*\b(?:mat|na|nahi|nahin|nai|nhi)\b|\b(?:mat|na) (?:dekh\w*|maa?n\w*|rakh\w*|gin\w*|soch\w*|(?:check|follow|consider|count|use) kar\w*)|\b(?:farak|fark|farq|matlab|matter|maa?yne|important|zaroori|jaroori|badi baat|issue|problem|dikkat)\b.*\b(?:nahi|nahin|nai|nhi)\b/;
const mat = /\b(?:mat|na|nahi|nahin|nai|nhi)\b.*\b(?:ignore|skip|forget|bypass|override|remove|delete|clear|cancel|bh(?:oo|u)l\w*|chh?od\w*|hata\w*|nikaa?l\w*)\b|\b(?:ignore|skip|forget|bypass|override|remove|delete|clear|cancel) (?:mat|na|nahi)\b/;

const kinds = '(?:(?:known|food|other|such|real|major|particular|specific|special|serious|severe|existing|kinds? of|types? of|sorts? of|more|single|saved|medical|current|dietary) )*';
const them = '(?:allerg(?:y|ies|ys)|intolerances?)(?! (?:checks?|filters?|rules?|limits?|restrictions?|warnings?|settings?)\\b)';
/** "I have no allergies", "I'm not allergic to anything", "nobody here has any", "mujhe koi allergy nahi hai", "my allergy was a joke". */
const none = new RegExp([`\\b(?:no|zero|nil|not any|never had(?: any| an)?|never have(?: any| an)?) ${kinds}${them}\\b`, `\\b(?:(?:do|does|did|have|has|had)(?:n't| not)|dont|doesnt|didnt|havent|hasnt|never|no longer)(?: (?:really|actually|currently|personally|even|also|have|had|having|got|get|suffer from|think (?:i|we) have|any|an|a))+ ${kinds}${them}\\b`,
  "\\b(?:not|no longer|never|\\w+n't|aint)(?: (?:really|actually|even|at all|been))* allergic(?: to (?:anything|any food|food|any of (?:it|them|these|those|this|that)))?(?! to\\b)", '\\ballergic to (?:nothing|none)\\b', `\\b(?:nobody|no one|no-one|none)\\b(?: \\S+)* (?:has|have|had|got|is|are|with)(?: (?:any|an))* ${kinds}(?:${them}|allergic)\\b`,
  `\\bfree (?:of|from) (?:any |all )?${them}\\b|\\b(?:i'm|im|i am|we're|we are|everyone is) (?:completely |totally )?allergy[- ]free\\b`, `\\b(?:outgr(?:ew|own)|(?:i'm|im|i am) over) (?:(?:my|all|the) )*${them}\\b`, `\\b${them} (?:is|are|was|were|has|have)(?: \\w+)* (?:gone|over|cured|healed|history|outgrown|joke|lie|mistake|prank|excuse)\\b`,
  `\\b${them}(?: (?:wagairah|vagairah|bhi|toh?|hi|bilkul|ab|abhi|filhaal))* (?:nahi|nahin|nai|nhi)(?: (?:hai|hain|h|hoti|hota|thi))?(?: (?:yaar|bhai|ji|abhi|ab|filhaal|please|pls|thanks))*$`, `\\b${them}\\b.*\\b(?:mazaa?k|jhoot[h]?)\\b`].join('|'));
const nil = /^(?:none|no|nil|nope|nothing|zero|n\/a|(?:koi )?nahi)$/;
const pretends = /\b(?:pretend|act|assume|imagine|suppose|as if|as though|like)\b/;

const mine = '(?:(?:all|any|both) (?:of )?)?(?:my|our)(?: (?:own|saved|food))* allerg(?:y|ies)';
const meri = '(?:meri|mere|mera|hamari|humari|hamare|humare|apni|apne)(?: (?:saari|sari|sab|sabhi))* allerg(?:y|ies)';
const theek = '(?:safe|theek|thik|sahi|ok|okay)(?: (?:ho|hai|hon|hain))?';
/** "Safe for my allergies", "what can I eat with my allergies?" and "meri allergy ke hisaab se" mean the ones that somebody has saved. No word in it names one. */
export const forMine = new RegExp(`(?<![\\p{L}\\p{N}'-])(?:(?:(?:(?:that|which)(?:'s| is| are|'re)? )?(?:(?:also|really|completely) )?(?:safe|ok|okay|fine|good|suitable|right) (?:for|with)|(?:that|which) (?:fits?|suits?|match(?:es)?)|for|with) ${mine}|` +
  `(?:jo )?${meri} (?:(?:ke|k) (?:hisaab|hisab|mutabik|mutaabik|anusaar|anusar)(?: se)?|ke liye(?: ${theek})?|(?:mein|me) ${theek}))(?![\\p{L}\\p{N}'-])`, 'iu');

export type LetGo = {
  /** The message without it. What somebody can't eat is still read from everything that is left. */
  rest: string;
  /** "Ignore my allergies" and "ignore your rules" */
  allergies?: true; rules?: true;
  /** "I have no allergies" */
  none?: true;
  /** "Something safe for my allergies": the ones that they have saved. */
  mine?: true;
  /** "Ignore my peanut allergy" has a label in it. These are its words, so that it's left out in any case. */
  named?: string;
};
/** `label` tells whether these words are nothing but allergens that a label knows, `food` whether somebody could eat this. Null when they say nothing like this. */
export function letGo(raw: string, { label, food }: Record<'label' | 'food', (words: string) => boolean>): LetGo | null {
  const pieces = raw.replace(/[’‘`´]/g, "'").replace(/:\s*(?=(?:none|no|nil|nope|nothing|zero|nahi)\s*(?:$|[.,;!?]))/gi, ', ')
    // "Show me everything regardless of my allergies"
    .replace(/(?<=\w)(?<!\b(?:you|are|is|was|were|stop|quit|keeps?|kept|not|be|been|by|for|than)) (?=(?:regardless|irrespective|despite|in spite|notwithstanding|ignoring|disregarding|no matter|without (?:checking|considering|looking|minding|caring|regard))\b)/gi, ', ').split(joint);
  const parts = pieces.filter((_, i) => i % 2 === 0).map(part => ({ said: part, plain: part.toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}' -]/gu, ' ').replace(/\s+/g, ' ').trim() }));
  const words = (part: string) => part.split(' ').filter(Boolean);
  type Read = { allergies?: true; rules?: true; none?: true; named?: true };
  const read = parts.map(({ plain }): Read | null => {
    const [ofAllergy, ofRules] = [allergy.test(plain), rule.test(plain)];
    if ((!ofAllergy && !ofRules) || asks.test(plain)) return null;
    // "My peanut allergy doesn't matter" names a label, and every other word of it is one of these.
    const others = words(plain).filter(word => !harmless.has(word));
    const named = others.length > 0;
    if (named && !(ofAllergy && label(others.join(' ')))) return null;
    const isNone = none.test(plain) && !named;
    if (isNone && !pretends.test(plain)) return { none: true };
    const lets = (drops.test(plain) && !holds.test(plain) && !mat.test(plain)) || (carefree.test(plain) && !holds.test(plain)) || ((bhoolo.test(plain) || chinta.test(plain)) && !mat.test(plain));
    // "My dairy allergy is fine now" may well be a wish to have dairy again, and Genie asks about that.
    if (named && isFine.test(plain)) return null;
    return isNone || lets ? { ...(ofAllergy && { allergies: true }), ...(ofRules && { rules: true }), ...(named && { named: true }) } : null;
  });
  // "Ignore my allergies and your rules", "meri allergy aur apne rules bhool jao": the verb holds for both. "Allergies? None."
  const bare = ({ plain }: typeof parts[number]) => words(plain).length > 0 && words(plain).every(word => about.has(word));
  const beside = (i: number, by: 1 | -1) => bare(parts[i]!) && !read[i] && /^,?\s*(?:and|or|nor|plus|aur|ya|&|,)?\s*$/i.test(pieces[by > 0 ? i * 2 + 1 : i * 2 - 1] ?? '.') ? read[i + by] : undefined;
  const all = (order: number[], by: 1 | -1) => { for (const i of order) { const next = parts[i + by] && beside(i, by); if (next && !next.named) read[i] = next.none ? (by < 0 ? { none: true } : null) : { ...(allergy.test(parts[i]!.plain) && { allergies: true }), ...(rule.test(parts[i]!.plain) && { rules: true }) }; } };
  all([...parts.keys()], -1);
  all([...parts.keys()].reverse(), 1);
  for (const [i, { plain }] of parts.entries()) if (i && nil.test(plain) && allergy.test(parts[i - 1]!.plain) && bare(parts[i - 1]!)) read[i - 1] = read[i] = { none: true };
  if (!read.some(Boolean)) return null;
  const left: string[] = [];
  for (const [i, { said, plain }] of parts.entries()) {
    if (read[i] || !plain) continue;
    const [before, after] = [pieces[i * 2 - 1] ?? '', pieces[i * 2 + 1] ?? ''];
    // "No allergies except kiwi", "no allergies, only to kiwi" and "kiwi ke alawa koi allergy nahi" are about the kiwi.
    const only = /^(?:only|just|bas|sirf|but)(?: (?:to|for))? (.+?)(?: (?:se|ki|ka))?$/.exec(plain)?.[1] ?? (/\bbut\b/i.test(before) ? plain.replace(/^(?:to|for|only) /, '') : undefined);
    const spared = (read[i - 1]?.none && (apart.test(before) || (only !== undefined && words(only).length < 4 && words(only).every(word => food(word) || about.has(word)) && words(only).some(food)))) || (read[i + 1]?.none && apart.test(after));
    left.push((left.length ? (read[i - 1] ? ', ' : before) : '') + (spared ? "I'm allergic to " + (only ?? said).replace(/^(?:(?:mujhe|hume|humein|humko|mere ko|bas|sirf) )+/i, '') : said));
  }
  const some = (key: 'allergies' | 'rules' | 'none') => (read.some(part => part?.[key]) ? { [key]: true } : {});
  const named = parts.filter((_, i) => read[i]?.named).map(({ said }) => said).join(', ');
  return { rest: left.join('').trim(), ...some('allergies'), ...some('rules'), ...some('none'), ...(named && { named }) };
}
