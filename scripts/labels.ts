/** Lists the dishes whose label doesn't have what their name says is in them. It changes nothing: `node scripts/labels.ts` */
import { localPool } from '../src/db.ts';
import { readMenu, type Dish } from './audit-answers.ts';

/** What everybody knows is in a dish that has one of these words in its name. */
const inside: [RegExp, string][] = [
  [/paneer|butter|makhani|rasmalai|custard|gulab jamun|lassi|kheer|kulfi/i, 'dairy'], [/\begg\b/i, 'egg'], [/peanut|chikki/i, 'peanut'],
  [/prawn|crab|shrimp|lobster/i, 'shellfish'], [/noodles|paratha|bhature|\bpuri\b|\bpav\b|\broll\b|naan|roti|brownie|rava|dabeli/i, 'gluten'],
  [/schezwan|manchurian|kung pao|chilli paneer|hakka/i, 'soy'], [/cashew|almond|kaju|badam|pista/i, 'tree_nut'], [/\bfish\b/i, 'fish'],
];
export const missing = (d: Dish) => inside.filter(([word, label]) => word.test(d.kind) && !d.label?.includes(label)).map(([, label]) => label);

if (import.meta.main) {
  const db = localPool();
  try {
    const menu = await readMenu(db);
    const known = new Set(menu.flatMap(d => d.label ?? []));
    const odd = Map.groupBy(menu.filter(d => missing(d).length), d => d.kind);
    for (const [kind, dishes] of odd) {
      const labels = missing(dishes[0]!);
      const all = menu.filter(d => d.kind === kind).length;
      console.log(`${kind}: ${dishes.length} of ${all} without ${labels.join(' and ')}${labels.some(label => !known.has(label)) ? ' (no label here knows it)' : ''}, such as ${dishes.slice(0, 3).map(d => d.id).join(', ')}`);
    }
    console.log(`${menu.filter(d => d.label === null).length} dishes have no label at all.`);
  } finally {
    await db.end();
  }
}
