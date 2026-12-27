import { language } from '../genie/language.ts';
import type { Answer } from '../table/ask.ts';
import { join, short, takesAbout } from '../why.ts';

/** Nobody listens to more than this. */
const most = 250;
const plain = (name: string) => short(name).replace(/[()]/g, '');
const split = (text: string) => text.split(/(?<=[.?!][”"]?)\s+(?=[A-Z0-9“₹])/);
/** Genie says these above the dishes. Whoever only listens needs the dishes themselves. */
const above = /^(?:Here's what fits|Each set comes from|That's everything|The \w+(?: \w+)? is .+ from |Yeh sab aapke liye hai|Har set ek hi|Bas itna hi hai|Sabse pehle )/;

/**
 * What Genie says aloud, in English letters. It's the written answer, and a listener can't see the table, so it also says how many
 * dishes fit and names the first three. Every name, price and time comes from the answer itself, which the server has worked out.
 */
export function spoken({ says, asks, dear, table, sets, lead, cart, limits, person }: Answer, screen: string[]): { text: string; hindi: boolean } {
  const hindi = language(says) === 'hinglish';
  const pick = (english: string, hinglish: string) => (hindi ? hinglish : english);
  const money = (n: number) => '₹' + n.toLocaleString('en-IN');
  let lines = split(says);

  const list = () => {
    if (sets.length > 1) {
      // "2 × Vada Pav + 1 × Dabeli (Large)"
      const what = (name: string) => join(name.split(' + ').map(part => plain(part.replace(/^1 × /, '').replace(' ×', ''))), pick('and', 'aur'));
      const three = sets.slice(0, 3).map(({ name, total }, i) => `${pick(['The first', 'The second', 'The third'][i]!, ['Pehla', 'Doosra', 'Teesra'][i]!)}: ${what(name)}, ${money(total)}.`);
      return pick(`${sets.length} sets fit. `, `${sets.length} sets mile hain. `) + three.join(' ');
    }
    if (lead !== 'results' || !table || table.why || table.closed) return;
    const { dishes, fit, topic } = table;
    // Some that only cost or take a little more stand at the end of the table. Those don't fit, so they aren't named.
    const [cap, count] = [Math.min(limits.price ?? Infinity, person.budget ?? Infinity), topic.quantity ?? 1];
    const fits = dishes.filter(d => d.price * count <= cap && d.minutes <= (limits.minutes ?? Infinity));
    const seen = screen.flatMap(id => fits.filter(d => d.id === id));
    const first = (seen.length ? seen : fits).slice(0, 3);
    // "Dosa Junction 51 doesn't have anything sweet." The table then has its whole menu, and none of it is what they asked for.
    if (first.length < 2 || (table.kitchen && !seen.length && / doesn't have .+\.| mein .+ nahi hai\./.test(says))) return;
    const here = says.includes('from this restaurant');
    const three = join(first.map(d => {
      const from = first.filter(other => plain(other.name) === plain(d.name)).length > 1;
      return plain(d.name) + (from ? pick(' from ' + d.kitchen, `, ${d.kitchen} se,`) : '') + pick(' for ', ' ') + money(d.price);
    }), pick('and', 'aur'));
    // "Several dishes cost ₹92, and nothing that fits costs less" has said how many there are.
    const counted = lines.some(line => /^(?:Several|Kai|\d+) dishes /.test(line));
    return (fit && !counted ? pick(`${fit} dishes fit. `, `${fit} dishes mili hain. `) : '') +
      (first.length === 3 ? pick(`${here ? 'From this restaurant, the' : 'The'} first three are ${three}.`, `Pehli teen: ${three}.`) : pick(`${here ? 'From this restaurant, you can have' : 'They are'} ${three}.`, `Yeh hain: ${three}.`));
  };
  const said = list();
  if (said) {
    const at = lines.findIndex(line => above.test(line));
    const question = lines.findIndex(line => line.endsWith('?'));
    if (at >= 0) lines[at] = said;
    else lines.splice(question < 0 ? lines.length : question, 0, said);
    // "Which one would you like?" before another question would only confuse somebody who answers "yes".
    lines = lines.filter((line, i) => !(/^(?:Which one would you like|Kaunsa chahiye)\?$/.test(line) && lines.slice(i + 1).some(later => later.endsWith('?'))));
  }
  if (lead === 'bill' && cart.lines.length && !says.includes(money(cart.total)))
    lines.push(pick(`Your order is ${money(cart.total)}${takesAbout(cart.minutes, hindi)}.`, `Total ${money(cart.total)} hai${takesAbout(cart.minutes, hindi)}.`));
  // "Shall I add it anyway?" has a second button beside it, and the price of the dish itself is only on the screen.
  const [, other] = asks;
  if (other === 'Show cheaper ones' || other === 'Show what fits') {
    const [en, hi] = other === 'Show cheaper ones' ? ['show cheaper ones', 'saste wale'] : ['show what fits', 'jo limit mein hai, woh'];
    lines = lines.map(line => line.replace(/ anyway\?$/, ` anyway, or ${en}?`).replace(/^(Phir bhi [\w ]+)\?$/, `$1, ya ${hi} dikhaun?`));
    const at = lines.findIndex(line => /^(?:That would make|Total) /.test(line));
    if (dear && at >= 0) {
      const costs = says.includes(short(dear.name)) ? pick('It costs', 'Iska daam') : plain(dear.name) + pick(' costs', ' ka daam');
      // With nothing else on the order, the total is the price of the dish.
      const alone = pick(`That would make ${money(dear.price)},`, `Total ${money(dear.price)} hoga,`);
      if (lines[at]!.startsWith(alone) && !/, and take /.test(lines[at]!)) lines[at] = pick(`${costs} ${money(dear.price)},`, `${costs} ${money(dear.price)} hai,`) + lines[at]!.slice(alone.length);
      else lines.splice(at, 0, pick(`${costs} ${money(dear.price)}.`, `${costs} ${money(dear.price)} hai.`));
    }
  }
  // Only where Genie waits for this yes. Whatever they answer goes through the same check as a typed one.
  lines = lines.map(line => (line === 'Say yes to place it.' ? 'Shall I order it?' : line === 'Order karne ke liye haan bolein.' ? 'Order kar dun?' : line));

  let text = '';
  for (const line of lines) {
    if (text && text.length + line.length >= most) { text += pick(' The rest is on the screen.', ' Baaki screen par hai.'); break; }
    text += (text && ' ') + line;
  }
  // "(₹100, 43 minute)" is easier to follow without the brackets.
  text = text.replace(/ \(([^)]*\d[^)]*)\)/g, ', $1,').replace(/,(?=[.?!,])|[()]/g, '');
  return { text: text.replace(/₹(\d+(?:,\d+)*(?:\.\d+)?)/g, pick('$1 rupees', '$1 rupaye')), hindi };
}
