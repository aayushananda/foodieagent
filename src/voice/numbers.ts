import { language } from '../genie/language.ts';
import { onTheMenu } from '../names.ts';

// Speech to text writes numbers as words. "200 ke andar" is quicker to read, and Genie reads it more surely.

const list = (text: string) => new Map(text.split(/[|\n]/).flatMap(line => {
  const [n, ...names] = line.trim().split(' ');
  return names.map(name => [name, Number(n)] as const);
}));
const small = list(`1 ek one|2 do two|3 teen tin three|4 char chaar four|5 paanch panch paach five|6 chhe chheh chhah chhai six|7 saat seven|8 aath eight|9 nau nine|10 das dus ten|11 gyarah gyaarah eleven
  12 barah baarah twelve|13 terah thirteen|14 chaudah fourteen|15 pandrah pandhrah fifteen|16 solah sixteen|17 satrah seventeen|18 atharah athaarah eighteen|19 unnis unnees nineteen|20 bees bis twenty|21 ikkis ikkees
  22 bais baees|23 teis teyis|24 chaubis chaubees|25 pachis pachees pachchis pachchees|30 tees thirty|35 paintis paintees|40 chalis chaalis chalees chaalees forty|45 paintalis paintalees|50 pachas pachaas fifty|55 pachpan
  60 saath sixty|65 painsath|70 sattar seventy|75 pachhattar pachattar pichhattar|80 assi eighty|85 pachasi pachaasi|90 nabbe nabbey ninety|95 pachanve pachaanve|99 ninyanve ninyaanve
  1.5 dedh derh|2.5 dhai dhaai adhai`);
/** These change the number after them: "saadhe teen" is three and a half. */
const change = list('0.25 sawa sava|0.5 saadhe sadhe|-0.25 paune pauney');
const times = list('100 sau sao hundred|1000 hazaar hazar hajaar thousand');

/** What people count. In front of any other word, "do" is "give", or a part of "add kar do". */
const counted = /^(?:plates?|portions?|pieces?|servings?|orders?|dish(?:es)?|items?|sets?|rup\w+|rs|min\w*|gh?ant\w*|hours?|log\w*|people|persons?|baj\w+)$/;
const verb = /^(?:kar|de|dikha|bata|hata|bhej|laga|nikaa?l|badal|rakh|daa?l|manga|mangwa|jod|chhod|khila|pila|la|samjha|suna|bana)$/;
const dishes = new Set([...onTheMenu].flatMap(name => name.split(' ')));
const question = /\b(?:you|these|those|they|we|have|has|contain|come|include)\b/i;

/** "Do sau ke andar" becomes "200 ke andar", and "add kar do" stays as it is. */
export function digits(text: string): string {
  // Every second part is a word. What stands between two words stays where it is.
  const parts = text.split(/([\p{L}\p{M}\p{N}₹]+)/u);
  const words = parts.flatMap((part, i) => (i % 2 ? [part.toLowerCase()] : []));
  const hindi = language(text) === 'hinglish' || !question.test(text);
  let start = 0;
  /** A comma or a full stop ends a number, so nothing counts after it. */
  const word = (i: number) => (i === start || /^[\s-]+$/.test(parts[2 * i] ?? '') ? words[i] ?? '' : '');
  const things = (i: number) => counted.test(word(i)) || dishes.has(word(i));
  const isTwo = (i: number) => hindi && !verb.test(words[i - 1] ?? '') &&
    (times.has(word(i + 1)) || things(i + 1) || (small.has(word(i + 1)) && things(i + 2)));

  /** A number below a hundred, and how many words it takes: "dhai", "saadhe teen", "pachaas", "twenty five". */
  function below(i: number): [n: number, length: number] | null {
    const by = change.get(word(i));
    if (by) return times.has(word(i + 1)) ? [1 + by, 1] : small.has(word(i + 1)) ? [small.get(word(i + 1))! + by, 2] : null;
    const n = small.get(word(i));
    if (!n || (word(i) === 'do' && !isTwo(i))) return null;
    const unit = word(i + 1) === 'do' ? 0 : small.get(word(i + 1)) ?? 0;
    return n >= 20 && n % 10 === 0 && unit >= 1 && unit < 10 ? [n + unit, 2] : [n, 1];
  }
  /** The whole number that starts here, as it should be written. */
  function whole(): [said: string, length: number] | null {
    let sum = 0, size = Infinity, at = start;
    // "ek hazaar", "do sau", or only "sau"
    for (;;) {
      const [n, length] = below(at) ?? [1, 0];
      const by = times.get(word(at + length));
      if (!by || by >= size) break;
      [sum, size, at] = [sum + n * by, by, at + length + 1];
      if (word(at) === 'and' && below(at + 1)) at++;
    }
    const [n, length] = below(at) ?? [0, 0];
    const more = word(at) !== 'do' && Number.isInteger(n) ? n : 0;
    if (sum) return [String(sum + more), at - start + (more ? length : 0)];
    if (!n) return null;
    const next = below(at + length);
    // "Three fifty" is a price. "Do teen" is as many as they like, and stays.
    if (n < 10 && Number.isInteger(n) && next) return next[0] < 10 ? [parts.slice(2 * start + 1, 2 * (start + length + next[1])).join(''), length + next[1]] : [String(n * 100 + next[0]), length + next[1]];
    const then = word(at + length);
    if (!Number.isInteger(n)) return /^baj/.test(then) ? [`${Math.floor(n)}:${(n % 1) * 60}`, length] : null;
    // "Ek" is often no number, and "saath" is mostly "with".
    return n === 1 || (word(start) === 'saath' && !counted.test(then)) ? null : [String(n), length];
  }

  let said = '';
  while (start < words.length) {
    const [number, length] = whole() ?? [parts[2 * start + 1]!, 1];
    said += parts[2 * start]! + number;
    start += length;
  }
  return said + parts.at(-1)!;
}
