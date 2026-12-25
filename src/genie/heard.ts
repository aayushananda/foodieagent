import { isFood } from '../close.ts';
import { onTheMenu, plainWords } from '../names.ts';
import { orders } from '../phrases.ts';
import { unsaid } from '../silent.ts';
import { isManner, listed, oneName, spicy, type Meaning, type Sort } from '../wants.ts';
import { kitchensIn } from './kitchens.ts';
import { measures } from './measure.ts';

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

const no = new Set(('no not nothing none without avoid avoiding except minus bina skip hate hates dislike dislikes never neither nor exclude excluding dont cant cannot wont doesnt isnt arent ' +
  'allergic allergy allergies intolerant intolerance forget leave scrap').split(' '));
const yes = new Set('with has have having contain contains containing include includes including extra only want wants need like love prefer craving give show find get some try give order sirf bas'.split(' '));
/** These say nothing by themselves. What comes before them still counts. */
const between = new Set('any all the a an much more too very so really of to from kind type made that is are be it me us my mujhe koi kuch koi bhi eat having touch take containing products product items item dishes dish food use used using'.split(' '));
const noAfter = new Set('nahi nahin nai mat na bina alawa chhodkar chhod chod chhodke chhodo chodo rehne jaane jagah badle free allergy allergies allergic intolerant intolerance'.split(' '));
const betweenAfter = new Set('ke ka ki ko wala wali wale waala bhi se mein me main koi kuch hi to toh is are product products items food an a'.split(' '));
const yesAfter = new Set('wala wali wale waala chahiye fine ok okay allowed chalega chalegi theek thik'.split(' '));
const joins = new Set(['and', 'or', 'nor', 'aur', 'ya', '&', ',', 'n']);
/** "Idli mil jaye ya dosa", "special ho ya large" and "a dosa or maybe an idli" are one or the other. */
const light = new Set('ho mil jaye jaaye jae chalega chalegi bhi a an the some maybe perhaps even just koi kuch something anything any'.split(' '));

/** "Fried rice" is short for a dish on the menu. "Fried" by itself is a way to cook, and no menu tells that. */
const halves = [...onTheMenu].flatMap(name => { const words = name.split(' '); return words.length < 3 ? [] : words.slice(1).map((word, i) => [words[i]!, word]).filter(two => two.some(isManner)).map(two => two.join(' ')); });
/** Names that have an allergen in them. "Peanut chikki" is a dish, and nobody who wants one is asking about peanuts. */
const names = new RegExp(`${oneName.source}|\\b(?:${[...[...onTheMenu].filter(name => name.includes(' ')), ...halves].join('|')}|ice cream|egg (?:curry|roll|noodles|bhurji)|butter (?:paneer|masala|naan)|paneer butter|cream roll|malai kofta)\\b`, 'g');

/** "Sweet Kitchen 39" is a name, and says nothing about the food. */
export const withoutKitchens = (text: string) => kitchensIn(text).reduce((left, name) => left.replace(name, ' , '), text);
const notFrom = "\\b(?:not|no|except|without|besides|excluding|avoid|skip|leave|forget|other than|apart from|rather than|instead of|(?:any|every)(?:thing|where)(?: else)? but|(?:any|every|all)(?: other)? (?:kitchens?|restaurants?|places?|outlets?) but|bina|don'?t)\\b[^,.;]*";
const notThere = ' (?:(?:ko|se|ka|ki|ke|wal[aei]|waal[aei]) )*(?:alawa|nahi|nahin|mat|chh?od\\w*|rehne|jagah|badle)\\b';
/** The kitchens they name in full, and whether they want food from there. */
export const kitchenWishes = (text: string) => kitchensIn(text).map(name => ({ name, wants: !new RegExp(`${notFrom}${name}|${name}${notThere}`, 'i').test(text) }));

/** "From any kitchen", "anywhere". */
export const anyKitchen = /\b(?:any|all|other|every|another|different|kisi bhi|kisi aur|sabhi|saare|sab|doosre|dusre|koi bhi)\s+(?:kitchens?|restaurants?|places?|outlets?)\b|\banywhere\b|\bkahin se bhi\b|\b(?:doesn'?t|does not|needn'?t|not) (?:really )?(?:have to|need to|got to)? ?be (?:from )?(?:that|this|the same|there)(?: (?:kitchen|restaurant|place))?\b|\b(?:kitchen|restaurant|place) (?:koi|kaun ?sa|jo|kuch) bhi\b|\b(?:whichever|whatever|no matter (?:which|what)|don'?t (?:care|mind) (?:which|what)) (?:kitchen|restaurant|place)\b|\b(?:kitchen|restaurant|place) (?:doesn'?t|does not|isn'?t|is not) (?:matter|important)\b/;

/** "I have trouble with wheat" and "milk makes me sick" say no without the word. "Milk is no problem" says yes. */
const badForMe = (text: string) => text
  .replace(/\b(?:koi |no )?(?:problems?|dikkat|takleef|issues?|trouble)(?: nahi(?:n)?)\b|\bno (?:problems?|issues?|trouble)(?: (?:with|for me))?\b/g, ' chalega ')
  .replace(/\b(?:trouble|problems?|issues?|difficulty|reactions?|react|sensitive|sensitivity) (?:with|to)\b|\bcan(?:'?t|not) (?:digest|handle|tolerate|stand|eat|have|drink|take|touch)\b/g, ' avoid ')
  .replace(/\b(?:makes? me (?:sick|ill|unwell)|gives? me (?:a |an )?(?:rash|hives|cramps|gas|acidity|headaches?|reaction|allergy)|upsets? (?:me|my \w+)|(?:does|do)(?:n'?t| not) (?:suit|agree with) (?:me|my \w+)|(?:se )?(?:problem|dikkat|takleef|reaction) (?:hai|hoti|hota|ho jat[aei])|suit nahi(?:n)?(?: kart[aei])?)\b/g, ' free ');
/** "Egg or no egg" and "with or without egg" leave nothing out. */
const eitherWay = (text: string) => text.replace(/\b(\w+) (?:or|ya) (?:no|not|without|bina) (?:any )?\1\b|\bwith or without (?:any )?\w+\b|\bwith (\w+) or without(?: (?:it|\2))?\b/g, ' , ');
const kindOf = (term: Term) => term.sort ? 'sort' : term.meaning!.is;
/** The words of the menu in a message, in the order in which they were said. */
export function termsIn(raw: string): Term[] {
  const text = badForMe(eitherWay(withoutKitchens(raw).toLowerCase().normalize('NFKC').replace(/[’‘`´]/g, "'"))).replace(notAllergic, ' have ').replace(/n't\b/g, 'nt').replace(/\bnon[ -]?veg/g, 'nonveg');
  const tokens = text.split(/([,;.!?:|]+|\s[-–]\s)/).flatMap((part, i) => (i % 2 ? [','] : plainWords(part).replace(names, name => name.replaceAll(' ', '_')).split(' ').filter(Boolean)));
  const found: (Term & { from: number; to: number })[] = [];
  const scale = measures(raw);
  for (let i = 0; i < tokens.length;) {
    let used = 1;
    for (const n of [3, 2, 1]) {
      const some = tokens.slice(i, i + n);
      if (some.length < n || some.includes(',')) continue;
      const said = some.join(' ').replaceAll('_', ' ');
      // "Costs less" asks for the cheapest first, and "costs less than 200" doesn't.
      const sort = n > 1 && tokens[i + n] === 'than' ? undefined : orders.get(said);
      const meaning = sort ? null : listed(said) ?? (n === 1 && (some[0]!.includes('_') || isFood(said) || unsaid(said)) ? { said, is: 'name' as const, names: [said] } : null);
      if (!sort && !meaning) continue;
      // "No spice" and "less spicy" have said it already.
      const own = n > 1 && /^(?:no|not|less|kam|non)\b/.test(said);
      found.push({ said, meaning, ...(sort && { sort: { ...sort, by: scale[sort.by] ?? sort.by } }), wants: own ? true : direction(tokens, i, i + n), from: i, to: i + n });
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
    term.wants = last.wants;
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
  return found.map(({ from, to: _to, ...term }, i) => {
    const link = i ? tokens.slice(found[i - 1]!.to, from).filter(token => !light.has(token)) : [];
    return { ...term, ...(link.every(token => joins.has(token)) && link.some(token => token === 'or' || token === 'ya') && { or: true as const }) };
  });
}

function direction(tokens: string[], from: number, to: number): boolean | null {
  // "Mirch wala" wants it, and "bina mirch wala" doesn't.
  let welcome: true | null = null;
  for (let i = to, steps = 0; i < tokens.length && steps < 4; i++, steps++) {
    const token = tokens[i]!;
    // "Vada pav free of dairy" is free of what comes next.
    if (token === 'free' && ['of', 'from'].includes(tokens[i + 1]!)) break;
    if (noAfter.has(token)) return false;
    if (yesAfter.has(token)) {
      // "Dairy wali cheez nahi"
      const next = tokens.slice(i + 1, i + 3);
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
const unlabelled = /\b(?:sesame|til|mustard|sarson|celery|lupin\w*|sul(?:ph|f)ites?|mollus[ck]s?|squids?|mussels?|oysters?|clams?|kiwis?)\b/;
/** Food that everybody knows is made of one of these. */
const madeOf: [RegExp, string][] = [[/\b(?:paneer|kulfi|ice cream|rasmalai|custard)\b/, 'dairy'], [/\b(?:bread|roti|naan|chapati|maida)\b/, 'gluten']];
export const allergic = /\b(?:allergic|allerg(?:y|ies)|intolerant|intolerance)\b/;
const notAllergic = /\b(?:(?:not|no longer|never) allergic|no allerg(?:y|ies)|allergy nahi(?:n)?|allergic nahi(?:n)?)\b/;

/** What someone has to stay clear of. `unknown` is set for an allergy that no label here can answer. */
export function allergiesIn(raw: string): { avoid: string[]; mentioned: string[]; declared: boolean; unknown: boolean } {
  const text = raw.toLowerCase().normalize('NFKC').replace(/[’‘`´]/g, "'");
  const declared = allergic.test(text) && !notAllergic.test(text);
  const terms = termsIn(text.replace(notAllergic, ' , ')).filter(term => term.meaning?.is === 'allergen');
  const labels = (some: Term[]) => [...new Set(some.flatMap(term => (term.meaning as Extract<Meaning, { is: 'allergen' }>).labels))];
  const avoid = labels(terms.filter(term => term.wants === false || (declared && term.wants === null)));
  let unknown = false;
  // "Allergic to nuts and sesame": every part of the list needs a label that knows it.
  for (const group of declared ? text.matchAll(/\b(?:allergic|allerg(?:y|ies)|intolerant) (?:to|for|of) ([^.!?;]+)/g) : []) {
    for (const part of group[1]!.split(/\s*(?:,|&|\band\b|\bor\b|\baur\b|\bya\b)\s*/)) {
      const words = part.replace(/^(?:all |any |the |to )+/, '').split(' ').slice(0, 3).join(' ');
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
  return { avoid: [...new Set(avoid)], mentioned: labels(terms), declared, unknown };
}

const amount = '(?:₹|rs\\.?|inr)?\\s*(\\d[\\d,]*(?:\\.\\d{1,2})?)(?![\\d.])(?!\\s*-?\\s*(?:min|hour|hr|people|person|friends|plates?|portions?|servings?|dishes|%|star|km))';
const less = new RegExp(`\\b(?:under|below|less than|cheaper than|lower than)\\s*${amount}`);
const most = new RegExp(`\\b(?:at most|up ?to|max(?:imum)?(?: of| is)?|(?:not|no) more than|budget(?: (?:of|is|was|now|only|hai|ab|to|at))*|(?:my |price )?(?:limit|cap)(?: (?:of|is|to|at))*|between .+ and)\\s*[:=]?\\s*${amount}`);
const near = new RegExp(`\\b(?:within|for|in|around|about|only|sirf)\\s*${amount}`);
/** The most they want to pay. "Under 300" leaves out exactly ₹300, and "up to 300" doesn't. */
export function priceIn(raw: string): { inr: number; strict: boolean } | null {
  const text = raw.toLowerCase();
  const of = (match: RegExpMatchArray | null, strict = false) => (match ? { inr: Number(match[1]!.replaceAll(',', '')), strict } : null);
  const loose = of(text.match(near));
  return of(text.match(less), true) ?? of(text.match(/(?:₹|\brs\.?\s*)?(\d[\d,]*)\s*(?:rupees?|rupaye|rs)?\s*se (?:kam|neeche|sasta|saste|sasti)\b/), true) ?? of(text.match(most)) ??
    of(text.match(/(?:₹|\brs\.?\s*)?\b(\d[\d,]*)\s*(?:rupees?|rupaye|rs)?\s*(?:at (?:the )?most|max(?:imum)?|tops|or (?:less|below|under|lower))\b/)) ??
    of(text.match(/(?:₹|\brs\.?\s*)?(\d[\d,]*)\s*(?:rupees?|rupaye|rs)?\s*(?:ke andar|tak|ke (?:aas ?paas|kareeb|karib))\b/)) ??
    // Without a word such as "rupees", a small number is more likely a count or a time.
    (loose && loose.inr >= 50 ? loose : null) ?? of(text.match(/(?:₹|\brs\.?)\s*(\d[\d,]*(?:\.\d{1,2})?)/)) ?? of(text.match(/\b(\d[\d,]*)\s*(?:rupees?|rupaye|bucks|\/-)/)) ??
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
  if (/\b(?:not|no longer|nahi|nahin)\b[^,.!?]*\b(?:veg|vegetarian|jain|vegan)\b/.test(text)) return null;
  const who = text.match(/\b(?:i am|i'm|im|we are|we're|main|mai|hum|hum log|mein)\s+(?:(?:a|an|all|both|also|just|only|pure|strictly|strict|toh|to|ek|sab|log)\s+)*(pure veg|veg|vegetarians?|veggie|jains?|vegans?|egg[ei]tarians?|shakahari)\b/)?.[1] ??
    (/\bi (?:don't|dont|do not|never|can't) eat (?:any )?(?:meat|non[ -]?veg|chicken)\b|\b(?:main |hum )?(?:meat|non[ -]?veg|maas) nahi(?:n)? kha\w*\b/.test(text) ? (/\begg|\band[ae]\b/.test(text) ? 'eggetarian' : 'veg') : undefined);
  if (!who) return null;
  return who.startsWith('jain') ? 'jain' : who.startsWith('vegan') ? 'vegan' : who.startsWith('egg') ? 'eggetarian' : 'veg';
}

/** Whether a range of spice says the same as a word such as "spicy" or "mild". */
export const hotOrNot = (range: { at_least?: number; at_most?: number; over?: number; under?: number }) =>
  (range.at_least ?? (range.over ?? -1) + 1) >= spicy ? 'hot' : (range.at_most ?? (range.under ?? 9) - 1) < spicy ? 'mild' : 'any';
