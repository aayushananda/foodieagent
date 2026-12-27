import { allergen } from '../catalog.ts';
import { isFood } from '../close.ts';
import type { SearchInput } from '../contract.ts';
import { goesBy, plainWords } from '../names.ts';
import { eachDish, phrased } from '../phrases.ts';
import { listedAllergens } from '../policy.ts';
import type { Principal } from '../profile.ts';
import { noMeat, settled, UNLISTED, wanted } from '../wants.ts';
import { cap } from './intent.ts';
import type { Match } from './store.ts';

// The last look before anybody sees an answer. Every dish has to be what was asked for, and every name, price, time and label in
// the words has to come from a tool. The tools and the sentences are written so that this holds. This is here for the day when
// one of them is wrong.

/** Dishes that don't belong on the table: something else than they asked for, or beyond one of their limits. */
export function misfits(matches: Match[], search: SearchInput, user: Principal): Match[] {
  // Nobody makes one dish that is a dabeli and a pav bhaji. The search brings either of them for that, and so it has to be read the same way here.
  const fits = wanted(settled(eachDish(phrased(search))));
  const most = cap((user.budget_paise ?? Infinity) / 100, search);
  const avoid = new Set<string>([...user.allergens, ...search.exclude_allergens ?? []]);
  const diet = user.diet === 'jain' || search.jain_only ? 'jain' : user.diet === 'veg' || search.veg_only ? 'veg' : noMeat(search) ? 'eggetarian' : user.diet;
  return matches.filter(d => {
    const labels = listedAllergens(d);
    return !fits(d) || (search.query && !goesBy(d.dish_name, search.query)) || (search.restaurant_id && d.restaurant_id !== search.restaurant_id) || !d.is_open || d.city !== user.city ||
      d.total_inr > most || d.eta_minutes > (search.max_eta_minutes ?? Infinity) || labels.some(label => avoid.has(label) || (avoid.size > 0 && label === UNLISTED)) ||
      (diet === 'jain' && !d.jain_friendly) || (diet === 'veg' && d.veg_type !== 'veg') || (diet === 'eggetarian' && d.veg_type === 'nonveg');
  });
}

/** One word, one of these, and a number. The word before it can be the end of a dish. */
const kitchens = /\b[A-Z]\w* (?:Cafe|Co|Corner|Darbar|Express|House|Hub|Junction|Kitchen|Point) \d+\b/g;
/** Everything that the tools have said in this turn. */
export class Evidence {
  private numbers = new Set<number>();
  private text = ' ';
  /** Takes in whatever a tool has returned. */
  learn(data: unknown) {
    if (typeof data === 'number') this.numbers.add(Math.round(data * 100) / 100);
    else if (typeof data === 'string') {
      this.text += plainWords(data) + ' ';
      for (const [digits] of data.matchAll(/\d[\d,]*(?:\.\d+)?/g)) this.numbers.add(Number(digits.replaceAll(',', '')));
    }
    else if (Array.isArray(data)) for (const item of data) this.learn(item);
    else if (data && typeof data === 'object') for (const value of Object.values(data)) this.learn(value);
  }
  /** What a sentence says that no tool has said, and the customer neither. `own` are their words and their limits. */
  unproven(says: string, own: string): string[] {
    const theirs = ' ' + plainWords(own) + ' ';
    const digits = new Set([...own.replace(/(?<=\d),(?=\d)/g, '').matchAll(/\d+(?:\.\d+)?/g)].map(match => Number(match[0])));
    const known = (n: number) => this.numbers.has(n) || digits.has(n);
    const said = (words: string) => { const plain = ' ' + plainWords(words) + ' '; return this.text.includes(plain) || theirs.includes(plain); };
    const wrong: string[] = [];
    for (const [amount, digits] of says.matchAll(/₹\s?([\d,]+(?:\.\d+)?)/g)) if (!known(Number(digits!.replaceAll(',', '')))) wrong.push(amount);
    for (const [time, n] of says.matchAll(/\b(\d+)(?= (?:minutes?|min)\b)/g)) if (!known(Number(n))) wrong.push(time + ' minutes');
    // A hole in the sentence: the number or the name that belongs there is missing. What stands in quotes are the customer's own words.
    for (const [hole] of says.replace(/“[^”]*”/g, ' ').matchAll(/\b(?:null|undefined|NaN)\b/g)) wrong.push(hole);
    for (const [name] of says.matchAll(kitchens)) if (!said(name)) wrong.push(name);
    // Names of dishes are the only food that is written with capitals.
    for (const [name] of says.replace(kitchens, ' ').matchAll(/\b[A-Z][a-z]+(?: [A-Z][a-z]+)*/g)) {
      // All of it is spelled at once, because "pao" is bread on its own, and something else in "Kung Pao".
      const words = plainWords(name).split(' ').filter(isFood);
      if (words.some(word => !this.text.includes(` ${word} `) && !theirs.includes(` ${word} `))) wrong.push(name);
    }
    for (const label of allergen.options) {
      const name = label.replaceAll('_', ' ');
      if (new RegExp(`\\b${name}\\b`).test(says) && !said(name) && !said(label)) wrong.push(name);
    }
    return wrong;
  }
  /** Numbers that Genie has worked out from what the tools said, such as the total for twice as many. */
  add(...numbers: number[]) { for (const n of numbers) this.learn(n); }
}
