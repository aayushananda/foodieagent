import type { Limits } from '../types.ts';
import { clamp } from './words.ts';

/** Other words people use for an allergen. The names themselves come from the catalogue. */
const ALSO: Record<string, string> = {
  peanut: 'moongfali|mungfali|groundnuts?',
  dairy: 'milk|lactose|doodh',
  gluten: 'wheat|maida',
  pistachio: 'pista',
  egg: 'anda',
};

export const isHinglish = (text: string) =>
  /\b(mujhe|kuch|chahiye|ke andar|se kam|jaldi|teekha|tikha|meetha|mitha|bina|nahi|wala|wali|dikhao|batao|kya|hai|kahan)\b/i.test(text);

/**
 * Reads limits out of half-typed text in English or Hinglish, without a model. It only moves lids while someone types on the
 * opening. The real limits always come back from Genie, and nothing is ever ordered from this.
 */
export function guess(text: string, allergens: string[]): Partial<Limits> {
  const t = ` ${text.toLowerCase().replace(/,/g, ' ')} `;
  const l: Partial<Limits> = {};
  const wait = /(\d{1,3})\s*(?:min|mins|minute|minutes)\b/.exec(t);
  if (wait) l.minutes = clamp(+wait[1]!, 10, 120);
  const rest = wait ? t.replace(wait[0], ' ') : t;
  const price =
    /(?:₹|rs\.?|under|below|within|upto|up to|less than|max)\s*₹?\s*(\d{2,4})/.exec(rest) ??
    /(\d{2,4})\s*(?:rs|rupees|rupaye|ke andar|se kam|tak|ke neeche)/.exec(rest);
  // "Under 300" leaves out exactly ₹300, and "up to 300" doesn't.
  if (price) l.price = clamp(+price[1]! - (/\b(?:under|below|less than|se kam|ke neeche)\b/.test(price[0]) ? 1 : 0), 50, 5000);
  if (/spicy|teekha|tikha|teekhi|chatpata/.test(t)) l.taste = 'spicy';
  if (/sweet|dessert|meetha|mitha|meethe/.test(t)) l.taste = 'sweet';
  if (/\bveg\b|vegetarian|shakahari/.test(t) && !/non[ -]?veg/.test(t)) l.diet = 'vegetarian';
  if (/\bjain\b/.test(t)) l.diet = 'jain';
  const avoid = allergens.filter((a) => {
    const one = a.toLowerCase().replace(/s$/, '');
    const words = [`${one}s?`, ALSO[one]].filter(Boolean).join('|');
    return new RegExp(
      `(?:no|without|bina|allergic to|avoid)\\s+(?:any\\s+)?(?:${words})\\b|\\b(?:${words})\\s+(?:nahi|mat|allergy|free|se allergy)`,
    ).test(t);
  });
  if (avoid.length) l.avoid = avoid;
  return l;
}
