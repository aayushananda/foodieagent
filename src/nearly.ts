/** Why nobody has it when only a number or an hour is in the way: how near the nearest one comes, and what they asked for. */
import type { SearchOutput } from './contract.ts';
import type { Field, Range } from './wants.ts';
import type { Where, Wish } from './why.ts';
import { heat, hour } from './wording.ts';

type Match = SearchOutput['matches'][number];
/** The number in the way, and the dish that comes nearest to it. It fits every limit. `within` is set when a dish outside of their limits comes nearer. */
export type Short = { field: Field; range: Range; meal: Match; within?: boolean };

const money = (n: number) => '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
const round = (n: number) => String(Math.round(n * 10) / 10);
const inUnits = (field: Field, n: number, hi: boolean) => {
  switch (field) {
    case 'total_inr': return money(n);
    case 'eta_minutes': case 'prep_minutes': return round(n) + (hi ? ' minute' : ' minutes');
    case 'distance_km': return round(n) + ' km';
    default: return round(n);
  }
};
/** "4.9 or higher", "1 km or less". */
function wanted(field: Field, r: Range, hi: boolean) {
  const say = (n: number) => inUnits(field, n, hi);
  const [low, high] = [r.at_least ?? r.over, r.at_most ?? r.under];
  const mild = field === 'spice_level' && low === undefined && heat(r);
  if (mild) return hi ? { 'not spicy at all': 'bilkul bina mirch ka', 'very mild': 'bahut kam mirch wala' }[mild] ?? 'kam mirch wala' : { 'not spicy at all': 'no spice', 'very mild': 'something very mild' }[mild] ?? 'something mild';
  if (low !== undefined && high !== undefined) return low === high ? say(low) : hi ? `${say(low)} se ${say(high)}` : `${say(low)} to ${say(high)}`;
  if (r.over !== undefined) return hi ? say(r.over) + ' se zyada' : 'more than ' + say(r.over);
  if (r.under !== undefined) return hi ? say(r.under) + ' se kam' : 'less than ' + say(r.under);
  if (low !== undefined) return hi ? say(low) + ' ya zyada' : say(low) + (field === 'rating' || field === 'dish_rating' ? ' or higher' : ' or more');
  return hi ? say(high!) + ' tak' : say(high!) + ' or less';
}
/** `wish` is what they asked for without this number. */
export function nearly({ field, range, meal, within }: Short, wish: Wish, hi = false): string {
  const low = range.at_least ?? range.over;
  /** Everything there is stays below what they asked for. */
  const below = low !== undefined && (range.over !== undefined ? meal[field] <= low : meal[field] < low);
  const value = inUnits(field, meal[field], hi);
  const asked = hi ? `, aur aapko ${wanted(field, range, hi)} chahiye.` : `, and you asked for ${wanted(field, range, hi)}.`;
  const food = !['anything', 'kuch'].includes(wish.any);
  const [one, kitchen] = hi ? [(within ? 'aapki limits mein ' : '') + wish.one, 'khula kitchen' + (food ? ` jismein ${within ? 'aapki limits mein ' : ''}${wish.any} hai` : '')]
    : [`${wish.one} ${within ? 'within your limits ' : ''}that's open now`, 'open kitchen' + (food ? ` that has ${wish.any}${within ? ' within your limits' : ''}` : '')];
  const says = ((): string => {
    if (hi) {
      switch (field) {
        case 'total_inr': return `Abhi ${one} ka sabse zyada daam ${value} hai`;
        case 'eta_minutes': return `Abhi ${one} mein zyada se zyada ${value} lagte hain`;
        case 'prep_minutes': return `Abhi ${one} banne mein ${below ? 'zyada se zyada' : 'kam se kam'} ${value} lagte hain`;
        case 'spice_level': return `Abhi ${one} ka spice level ${below ? 'zyada se zyada' : 'kam se kam'} ${value} hai`;
        case 'dish_rating': return `Abhi ${one} ki sabse ${below ? 'achhi' : 'kam'} rating ${value} hai`;
        case 'rating': return `Sabse ${below ? 'achha' : 'kam rating wala'} ${kitchen}, uski rating ${value} hai`;
        case 'distance_km': return `Sabse ${below ? 'door' : 'paas'} ka ${kitchen}, ${value} door hai`;
        case 'price_band': return `Sabse ${below ? 'mehnga' : 'sasta'} ${kitchen}, price band ${value} mein hai`;
      }
    }
    switch (field) {
      case 'total_inr': return `The most expensive ${one} costs ${value}`;
      case 'eta_minutes': return `The slowest ${one} takes ${value}`;
      case 'prep_minutes': return `The ${below ? 'slowest' : 'quickest'} ${one} takes ${value} to cook`;
      case 'spice_level': return `The ${below ? 'spiciest' : 'mildest'} ${one} has spice level ${value} out of 5`;
      case 'dish_rating': return `The ${below ? 'best' : 'lowest'} rated ${one} has ${value}`;
      case 'rating': return `The ${below ? 'best' : 'lowest rated'} ${kitchen} is rated ${value}`;
      case 'distance_km': return `The ${below ? 'farthest' : 'nearest'} ${kitchen} is ${value} away`;
      case 'price_band': return `The ${below ? 'most expensive' : 'cheapest'} ${kitchen} is in price band ${value}`;
    }
  })();
  return says + asked;
}

/** Nobody who is open now is still, or already, open at that hour. `opens` is when the first one that will be opens. */
export function notThen(time: string, wish: Wish, { city, kitchen }: Where, opens: string | null, hi = false): string {
  const food = !['anything', 'kuch'].includes(wish.any);
  const at = hour(time);
  if (hi) return kitchen ? `${kitchen} ${at} ko band hai.` : opens ? `${city} ke jo kitchens ${at} ko khule rehte hain, woh ${opens} se pehle nahi khulte.` : `${city} mein ${food ? wish.any + ' wala ' : ''}koi kitchen ${at} ko khula nahi hai.`;
  if (kitchen) return `${kitchen} isn't open at ${at}.`;
  return opens ? `The kitchens in ${city} that ${food ? `have ${wish.any} and ` : ''}are open at ${at} don't open before ${opens}.`
    : `No kitchen in ${city}${food ? ` that has ${wish.any}` : ''} is open at ${at}.`;
}
