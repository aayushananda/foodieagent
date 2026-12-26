import { isDrink } from './close.ts';
import { kindOf, plainWords } from './names.ts';
import { sweets } from './wants.ts';

// What people have with a dish: bread, rice, a side, a drink or something sweet. A meal of its own comes after all of these.
const courses: ((name: string, cuisine: string) => boolean)[] = [
  name => /\b(?:naan|nan|roti|rotis|chapati|phulka|paratha|parotta|kulcha|bread|toast)\b/.test(name),
  name => /\b(?:rice|pulao|pulav|pilaf)\b/.test(name),
  name => /\b(?:salad|raita|papad|chutney|pickle|achaar|fries|soup|chaat|vada|vadai|samosa|pakora|tikki|roll|puri|manchurian|momos?|kebab)\b/.test(name),
  name => isDrink(name),
  (_name, cuisine) => cuisine === sweets,
];
const courseOf = ({ dish_name, cuisine }: { dish_name: string; cuisine: string }) => {
  const name = plainWords(kindOf(dish_name));
  const at = courses.findIndex(is => is(name, cuisine));
  return at < 0 ? courses.length : at;
};
/** The same dish in another size is the same dish. */
export const sameKind = (a: string, b: string) => plainWords(kindOf(a)) === plainWords(kindOf(b));

/** What goes with a dish first, and the best of every kind before a second one of any. The dishes come in the best order already. */
export function inCourses<T extends { dish_name: string; cuisine: string }>(dishes: T[]): T[] {
  const seen = new Map<string, number>();
  const places = new Map(dishes.map(dish => {
    const kind = plainWords(kindOf(dish.dish_name));
    const nth = seen.get(kind) ?? 0;
    seen.set(kind, nth + 1);
    const course = courseOf(dish);
    return [dish, [Number(course === courses.length), nth, course] as const];
  }));
  return [...dishes].sort((a, b) => { const [p, q] = [places.get(a)!, places.get(b)!]; return p[0] - q[0] || p[1] - q[1] || p[2] - q[2]; });
}
