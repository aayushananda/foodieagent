import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readMenu, right, type Person, type Wish } from '../scripts/audit-answers.ts';
import { cityDishes, qualify } from '../src/browse.ts';
import { centers } from '../src/catalog.ts';
import { planOf, type Find } from '../src/genie/plan.ts';
import { open } from './table-helpers.ts';

// The app's search and a second one in scripts/audit-answers.ts, which shares nothing with it, have to agree on every wish. The
// wishes are random, but always the same ones, so a failure can be looked at again.
let seed = 25;
const chance = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
const pick = <T>(list: readonly T[]) => list[Math.floor(chance() * list.length)]!;
const words = ['dairy', 'eggs', 'gluten', 'peanuts', 'shellfish', 'soy', 'tree nuts', 'nuts', 'sweet', 'south indian', 'north indian', 'chinese', 'street food', 'healthy', 'seafood', 'biryani', 'veg', 'meat', 'jain', 'spicy', 'mild',
  'large', 'combo', 'special', 'regular', 'paneer', 'dosa', 'rice', 'chicken', 'salad', 'gulab jamun', 'rasmalai', 'Dosa Point', 'Spice Kitchen 79', 'chaat', 'noodles', 'idli', 'prawns'];
const limits = ['price<300', 'price<=300', 'price>200', 'price 150-250', 'minutes<=20', 'minutes<30', 'minutes>=25', 'spice>=4', 'spice<=1', 'rating>=4.5', 'rating>4', 'kitchen_rating>=4', 'km<3', 'km<=2', 'price_band<=1', 'cooking<15', 'price<=500'];
const sorts = ['least price', 'most price', 'least minutes', 'most rating', 'least spice', 'most spice', 'least km', 'most kitchen_rating'];

test('two searches that share no code find the same dishes for 800 random wishes', async t => {
  const { db } = await open(t);
  const menu = await readMenu(db);
  const cities = Object.keys(centers) as (keyof typeof centers)[];
  const client = await db.connect();
  const rows = new Map<string, Awaited<ReturnType<typeof cityDishes>>>();
  for (const city of cities) rows.set(city, await cityDishes(client, city));
  client.release();
  const faults: string[] = [];
  let found = 0;
  for (let i = 0; i < 800; i++) {
    const wish: Wish = {
      ...(chance() < .7 && { with: [pick(words), ...(chance() < .25 ? [pick(words)] : [])] }), ...(chance() < .2 && { any: [pick(words), pick(words)] }), ...(chance() < .35 && { without: [pick(words)] }),
      ...(chance() < .6 && { limits: [pick(limits)] }), ...(chance() < .3 && { sort: pick(sorts) }), ...(chance() < .1 && { open_at: pick(['01:00', '09:00', '22:30', '12:00']) }), ...(chance() < .1 && { count: pick([2, 3, 5]) }),
    };
    const at = pick(['10:30', '13:00', '20:00', '22:45', '03:00', '18:30', '00:30']);
    const city = pick(cities);
    const person: Person = { city, diet: pick(['nonveg', 'nonveg', 'eggetarian', 'veg', 'jain'] as const), avoid: chance() < .3 ? [pick(['dairy', 'peanut', 'gluten', 'egg', 'soy'])] : [], budget: chance() < .3 ? pick([150, 300, 500]) : null };
    const plan = planOf({ name: 'find', args: structuredClone(wish) }) as Find;
    const user = { id: '0', diet: person.diet, allergens: person.avoid, city, budget_paise: person.budget && person.budget * 100, address: null, ...centers[city], profile_revision: 0 } as unknown as Parameters<typeof qualify>[1];
    const theirs = new Set<string>();
    for (let offset: number | null = 0; offset !== null;) {
      const page: ReturnType<typeof qualify> = qualify(rows.get(city)!, user, { ...plan.search, limit: 100, offset }, new Date(`2026-12-24T${at}:00+05:30`), {});
      for (const { dish_id } of page.matches) theirs.add(dish_id);
      offset = page.next_offset;
    }
    const ours = new Set(right(menu, person, wish, at).map(d => d.id));
    if (ours.size) found++;
    const [extra, missing] = [[...theirs].filter(id => !ours.has(id)), [...ours].filter(id => !theirs.has(id))];
    if (extra.length || missing.length) faults.push(`${JSON.stringify(wish)} for ${JSON.stringify(person)} at ${at}: only the app has ${extra.slice(0, 3)}, only the check has ${missing.slice(0, 3)}`);
  }
  assert.deepEqual(faults.slice(0, 5), [], `${faults.length} differ`);
  assert.ok(found > 250, `only ${found} wishes had an answer`);
});
