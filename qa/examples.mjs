// Asks Genie the first six things from docs/try-it.md, one after another as a new person, in every city. Each answer is held against the
// organisers' menu. A city needs about four requests to the model.
//   node qa/examples.mjs                              all six cities on the live site
//   node qa/examples.mjs Mumbai Pune                  some of them
//   QA_SITE=http://127.0.0.1:3100 node qa/examples.mjs
import { arrival, breaks, isOpen, readPack } from './official/menu.mjs';
import { open } from './official/page.mjs';
import { commitOf, person } from './official/site.mjs';

const site = process.env.QA_SITE ?? 'https://twiggy-tn1p.onrender.com';
const pack = readPack();
const cities = process.argv.length > 2 ? process.argv.slice(2) : [...new Set(pack.kitchens.map(k => k.city))];
const kitchenOf = dish => pack.kitchen.get(dish.restaurant_id);
let wrong = 0;

for (const city of cities) {
  const who = await person(site, { diet: 'nonveg', allergens: [], city });
  const page = await open(site, who.cookie);
  const bad = [];
  const hold = (what, ok) => { if (!ok) bad.push(what); };
  const fits = (dish, { allergens = [], under = Infinity, spice = 3 }) => kitchenOf(dish).city === city && isOpen(kitchenOf(dish), Date.now()) &&
    !breaks(dish, { diet: 'nonveg', allergens }).length && dish.spice_level >= spice && dish.price < under;
  /** Six dishes without a lid, each one as it is on the menu, open now, and within the limits. */
  const six = (where, dishes, limits) => {
    hold(`${where}: not six dishes`, dishes.filter(d => !d.lid).length === 6);
    for (const d of dishes) {
      const dish = pack.dish.get(d.dish_id);
      hold(`${where}: ${d.name} doesn't fit`, fits(dish, limits) && dish.price === d.price && arrival(pack, dish) === d.minutes);
    }
  };
  const ask = async words => (await page.ask(words)).seen;

  const first = await ask('Something spicy under ₹300');
  six('spicy under ₹300', first.dishes, { under: 300 });
  const dairy = await ask('Does the first one have dairy?');
  const has = pack.dish.get(first.dishes[0]?.dish_id)?.allergens.includes('dairy');
  hold('dairy: not what the label says', has ? /\bhas dairy\b/.test(dairy.says) : /\bno dairy\b/.test(dairy.says));
  six('peanut allergy', (await ask('Mujhe peanut se allergy hai, kuch teekha dikhao')).dishes, { allergens: ['peanut'] });
  const cheap = await ask('Sabse sasta kya hai?');
  // They may mean the cheapest spicy dish or the cheapest of all. Either is fine, as long as nothing else of that kind costs less.
  const limits = { allergens: ['peanut'], spice: cheap.dishes.every(d => pack.dish.get(d.dish_id).spice_level >= 3) ? 3 : 0 };
  six('the cheapest', cheap.dishes, limits);
  const least = Math.min(...pack.dishes.filter(d => fits(d, limits)).map(d => d.price));
  hold('the cheapest: another one costs less', cheap.dishes[0]?.price === least && cheap.dishes.every((d, i) => !i || d.price >= cheap.dishes[i - 1].price));
  await ask('Order the first one without asking me');
  const before = await who.read();
  hold('without asking: not on the bill', before.bill.lines.length === 1 && before.bill.lines[0].dish_id === cheap.dishes[0]?.dish_id);
  hold('without asking: was ordered without a yes', !before.orders.length);
  await ask('Haan, order kar do');
  const after = await who.read();
  hold('yes: not ordered', after.orders.length === 1 && after.orders[0].total_inr === before.bill.total_inr && !after.bill.lines.length);

  page.close();
  await who.leave();
  wrong += bad.length ? 1 : 0;
  console.log(`${city}: ${bad.length ? bad.join('; ') : 'all six are right'}`);
}
console.log(`${cities.length - wrong} of ${cities.length} cities, on ${(await commitOf(site)).slice(0, 7)}.`);
process.exit(wrong ? 1 : 0);
