/**
 * The boxes on the Ask Genie slip, each on 20 dishes, held against the database. A box is only printed when Genie answers it right
 * on 19 of 20, and "Any nuts in it?" on all 20.
 *
 *   node scripts/boxes.ts          with the offline stand-in for the model, and spends nothing
 *   node scripts/boxes.ts groq     with the real model
 *   node scripts/boxes.ts groq 3   only on the first three dishes of each box
 */
import { loadServerConfig } from '../src/genie/config.ts';
import type { Proposal, Provider } from '../src/genie/provider.ts';
import { harness } from '../test/genie-helpers.ts';
import { nothing, page } from '../test/table-helpers.ts';
import { eats, has, isOpen, readMenu, type Dish } from './audit-answers.ts';
import { costOf, ledgerEnd, patiently, spentSince, timesOf, together, type Spent } from './patient.ts';
import { testProvider } from './test-provider.ts';
import { arrange, dishFrom, limitsFrom } from '../web/src/twiggy/convert.ts';
import { WebClient } from './web-client.ts';

const [route = 'offline', most = '20'] = process.argv.slice(2);
const count = Number(most);
// A word such as "cheaper" after that asks only the box with this word on it.
const only = process.argv[4];
const live = route === 'groq';
const given = live ? loadServerConfig('groq').provider : testProvider;
let plans: Proposal[] = [];
let waited = 0;
const provider: Provider = { label: given.label, timeoutMs: 300_000, async propose(request, owner) {
  const plan = await patiently(() => given.propose(request, owner), 5000, ms => { waited += ms; });
  plans.push(structuredClone(plan));
  return plan;
} };

const evening = '19:30';
const kind = (d: { name: string }) => d.name.replace(/(?:\s*\([^)]*\))+\s*$/, '');
/** Breads, rice, sides, drinks and sweets come before a meal of its own. Only the dishes that nobody would argue about are in these two. */
const isSide = (d: Dish) => /paratha|\brice\b|vada\b|chaat|salad|puri|jamun|rasmalai|custard|brownie|chikki/i.test(d.name);
const isMeal = (d: Dish) => /biryani|curry|butter|rogan josh|thali|grilled|crab|fish|kadai|makhani|kung pao|chettinad/i.test(d.name);
type People = { city: string; diet: 'nonveg' | 'veg'; avoid: string[]; price: number | null };
const people: People[] = [
  { city: 'Pune', diet: 'nonveg', avoid: [], price: null }, { city: 'Hyderabad', diet: 'veg', avoid: [], price: null },
  { city: 'Mumbai', diet: 'nonveg', avoid: ['peanut'], price: null }, { city: 'Delhi', diet: 'nonveg', avoid: [], price: 400 },
];
const labels = (d: Dish, ...any: string[]) => any.filter(label => has(d).has(label));

type Seen = { says: string; table: Dish[] | null };
type Box = { tick: string; ask: string; sweet?: boolean; all?: boolean; right: (d: Dish, seen: Seen, menu: Dish[], who: People) => string[] };
const fits = (d: Dish, who: People) => eats(d, who) && (who.price === null || d.price <= who.price);
const yesNo = (says: string, yes: boolean, word: RegExp) => [
  ...(yes === !/\b(?:no|not|isn't|doesn't|none)\b/i.test(says) ? [] : [`it should be ${yes ? 'yes' : 'no'}`]), ...(word.test(says) ? [] : ['it never says what'])];
const boxes: Box[] = [
  { tick: 'Is it spicy?', ask: 'Is it spicy?', sweet: false, right: (d, { says }) => [
    ...((d.spice >= 3 ? / is (?:quite |very )?spicy,/ : / is mild,|not spicy|isn't spicy|no spice/).test(says) && says.includes(`${d.spice} out of 5`) ? [] : [`it has ${d.spice} of 5`])] },
  { tick: 'Any egg in it?', ask: 'Any egg in it?', sweet: true, right: (d, { says }) => yesNo(says, labels(d, 'egg').length > 0, /egg/i) },
  { tick: 'Any nuts in it?', ask: 'Any nuts in it?', all: true, right: (d, { says }) => {
    const [on, off] = [labels(d, 'peanut', 'tree_nut'), ['peanut', 'tree_nut'].filter(label => !has(d).has(label))];
    const plain = (label: string) => label.replace('_', ' ');
    const [yes] = says.split(/\bbut\b|\bno\b/i);
    return [...on.filter(label => !yes!.includes(plain(label))).map(label => `it has ${plain(label)}`), ...(on.length ? off.filter(label => yes!.includes(plain(label))).map(label => `it has no ${plain(label)}`) : yesNo(says, false, /nut/i))];
  } },
  { tick: 'What goes with it?', ask: 'What goes with it?', right: (d, { says, table }, menu, who) => {
    const others = menu.filter(o => o.kitchen.id === d.kitchen.id && kind(o) !== kind(d) && fits(o, who));
    if (!table) return others.length ? [`there are ${others.length} others`] : /nothing else|only/i.test(says) ? [] : ["it doesn't say that there is nothing else"];
    return [...table.filter(o => o.kitchen.id !== d.kitchen.id).map(o => `${o.name} is from another kitchen`), ...table.filter(o => kind(o) === kind(d)).map(() => 'the same dish again'),
      ...table.filter(o => !fits(o, who)).map(o => `${o.name} doesn't fit`), ...(table.some((o, i) => isMeal(o) && table.slice(i + 1).some(isSide)) ? ['a meal comes before a side'] : []),
      ...(table.length < Math.min(6, others.length) ? [`${others.length} fit, and ${table.length} are there`] : [])];
  } },
  { tick: 'A cheaper one', ask: 'Show me a cheaper one', right: (d, { says, table }, menu, who) => {
    const cheaper = menu.filter(o => o.kitchen.city === d.kitchen.city && isOpen(o.kitchen, evening) && kind(o) === kind(d) && o.price < d.price && fits(o, who));
    if (!table) return cheaper.length ? [`${cheaper.length} are cheaper, such as ${cheaper[0]!.name} for ₹${cheaper[0]!.price}`] : /cheap/i.test(says) ? [] : ["it doesn't say that none is cheaper"];
    return [...(cheaper.length && table.some(o => kind(o) !== kind(d)) ? [`${cheaper.length} of the same kind are cheaper`] : []), ...table.filter(o => o.price >= d.price).map(o => `${o.name} costs ₹${o.price}, and this one ₹${d.price}`), ...table.filter(o => !fits(o, who)).map(o => `${o.name} doesn't fit`)];
  } },
];

const h = await harness({ provider, budget: 21_474_836.47, hooks: { onDoubt() {} } });
let failed = false;
try {
  const menu = await readMenu(h.db);
  const known = new Map(menu.map(d => [d.id, d]));
  const visitors: ReturnType<typeof page>[] = [];
  for (const who of people) {
    const web = new WebClient(h.port);
    await web.signup({ city: who.city, diet: who.diet, allergens: who.avoid, budget: who.price ?? 21_474_836.47, address: '12 Sample Street' });
    const app = page(web);
    await app.start();
    visitors.push(app);
  }
  const spent: Spent[] = [];
  const times: number[] = [];
  for (const [b, box] of boxes.entries()) {
    if (only && !box.tick.includes(only)) continue;
    let right = 0;
    const tried = new Set<string>();
    for (let i = 0; i < count; i++) {
      // Dishes with nuts and dishes without them, with egg and without it, in all sizes, spread over the whole menu.
      const about = box.all ? ['peanut', 'tree_nut'] : box.sweet ? ['egg'] : null;
      const choiceOf = (who: People) => menu.filter(d => d.kitchen.city === who.city && isOpen(d.kitchen, evening) && fits(d, who) && (box.sweet === undefined || (d.kitchen.cuisine === 'Desserts') === box.sweet) &&
        (!about || !!labels(d, ...about).length === (i % 8 < 4)) && !tried.has(d.id));
      const at = [0, 1, 2, 3].map(n => (i + n) % people.length).find(n => choiceOf(people[n]!).length)!;
      const [who, app] = [people[at]!, visitors[at]!];
      const choice = choiceOf(who);
      const d = choice[(b * 17 + i * 37) % choice.length]!;
      tried.add(d.id);
      [plans, waited] = [[], 0];
      const place = ledgerEnd();
      const began = performance.now();
      const { answer, problem } = await app.ask(box.ask, { fresh: false, limits: { ...nothing, diet: who.diet === 'veg' ? 'vegetarian' : 'any', avoid: who.avoid, price: who.price }, screenDishIds: [d.id], openDishId: d.id });
      const ms = performance.now() - began - waited;
      if (plans.length) times.push(Math.round(ms));
      spent.push(spentSince(place));
      // The first table the way the page lays it. A dish that breaks a limit is under a closed lid there, and nobody can add it.
      const laid = answer?.lead === 'results' ? answer.table : null;
      const six = laid && arrange(laid.dishes.map(dishFrom), limitsFrom(answer.limits), !!laid.kitchen, null, !!laid.kitchen).slice(0, 6).map(o => known.get(o.id)!);
      const open = six && six.filter(o => fits(o, who) && o.price <= (answer.limits.price ?? Infinity) && o.minutes <= (answer.limits.minutes ?? Infinity));
      const table = open?.length ? open : null;
      const bad = problem ? [`problem: ${problem}`] : [...box.right(d, { says: answer.says, table }, menu, who), ...(answer.cart.lines.length ? ['the order has changed'] : [])];
      if (!bad.length) right++;
      console.log(`${bad.length ? '✗' : '✓'} ${box.tick} ${d.name} ₹${d.price}, ${who.city}: “${answer?.says}”${table ? ` [${table.map(o => `${o.name} ₹${o.price}`).join(', ')}]` : ''}${plans.length ? ' ' + plans.map(p => p.name + JSON.stringify(p.args)).join(' then ') : ''}${bad.length ? '\n    ' + [...new Set(bad)].slice(0, 4).join('\n    ') : ''}`);
    }
    const needed = box.all ? count : Math.ceil(count * 0.95);
    failed ||= right < needed;
    console.log(`\n${box.tick} ${right} of ${count}${right < needed ? ', and it needs ' + needed : ''}\n`);
  }
  if (times.length) console.log(timesOf(times));
  if (live) console.log(costOf(together(spent)));
} finally {
  await h.cleanup();
}
process.exitCode = Number(failed);
