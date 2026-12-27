// Plays the example from the organisers' brief to its end, and then "my usual" and "I'm hungry". After every message, each dish that can be
// ordered, the bill and the orders are held against the organisers' menu. It needs about five requests to the model.
//   node qa/example.mjs                                  Delhi, on the live site
//   QA_SITE=http://127.0.0.1:3100 node qa/example.mjs    another site
import { arrival, breaks, isOpen, readPack } from './official/menu.mjs';
import { open } from './official/page.mjs';
import { commitOf, person } from './official/site.mjs';

const site = process.env.QA_SITE ?? 'https://twiggy-tn1p.onrender.com';
const pack = readPack();
const nobody = { diet: 'nonveg', allergens: [], city: 'Delhi' };
const bad = [];
const hold = (what, ok) => { if (!ok) { bad.push(what); console.log(`     WRONG: ${what}`); } };
const short = name => name.replace(/\s*\([^)]*\)$/, '');

/** What the example asks for: less than ₹300, here within 30 minutes, no peanuts, vegetarian. The kitchen has to be open. */
const fits = dish => pack.kitchen.get(dish.restaurant_id).city === 'Delhi' && isOpen(pack.kitchen.get(dish.restaurant_id), Date.now()) &&
  dish.price < 300 && arrival(pack, dish) <= 30 && !breaks(dish, { diet: 'veg', allergens: ['peanut'] }).length;

let requests = 0;
async function somebody() {
  const who = await person(site, nobody);
  const page = await open(site, who.cookie);
  return {
    async say(words) {
      const { seen, model, ms, answered, answer } = await page.ask(words);
      requests += model;
      const data = await who.read();
      const lines = data.bill.lines.map(line => ({ ...pack.dish.get(line.dish_id), quantity: line.quantity }));
      const table = seen.dishes.filter(d => !d.lid).map(d => pack.dish.get(d.dish_id));
      console.log(`\n“${words}”\n  -> ${answer?.says ?? 'no answer'}${seen.asks.length ? ` [${seen.asks.join('] [')}]` : ''} (${(ms / 1000).toFixed(1)} s)`);
      if (seen.dishes.length) console.log(`     ${seen.dishes.map(d => `${d.lid ? `(${d.lid}) ` : ''}${d.name} ₹${d.price} ${d.minutes} min`).join(', ')}`);
      if (lines.length) console.log(`     bill: ${lines.map(l => `${l.quantity} ${l.name}`).join(', ')}, ₹${data.bill.total_inr}`);
      hold('it did not answer', answered);
      return { ...data, lines, table, asks: seen.asks, says: answer?.says ?? '' };
    },
    async leave() { page.close(); await who.leave(); },
  };
}

console.log(`On ${(await commitOf(site)).slice(0, 7)}.`);
const guest = await somebody();
const first = await guest.say("order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian");
hold('a dish against a limit', first.table.length > 0 && first.table.every(fits));
hold('a dish that is not spicy', first.table.every(d => d.spice_level >= 3));
hold('something is on the bill already', !first.lines.length && !first.orders.length);
const paneer = await guest.say('the chilli paneer');
const [old] = paneer.lines;
hold('the chilli paneer is not on the bill', paneer.lines.length === 1 && short(old.name) === 'Chilli Paneer' && fits(old) && old.quantity === 1);
const mild = await guest.say('swap the paneer for something less spicy');
hold('a dish against a limit after the swap', mild.table.length > 0 && mild.table.every(fits));
hold('a dish that is not less spicy', mild.table.every(d => d.spice_level < (old?.spice_level ?? 0)));
hold('something was ordered', !mild.orders.length);
// If there is one, a dish that costs less than ₹150, so that two of it fit as well. Its name should mean only one dish on the table.
const alone = mild.table.filter(d => mild.table.filter(other => short(other.name) === short(d.name)).length === 1);
const choice = alone.find(d => d.price * 2 < 300) ?? alone[0] ?? mild.table[0];
const picked = await guest.say('the ' + short(choice.name).toLowerCase());
hold('it is not on the bill, or the paneer still is', picked.lines.length === 1 && picked.lines[0].id === choice.id && !picked.orders.length);
const cheap = choice.price * 2 < 300;
let two = await guest.say('make it two');
if (!cheap) {
  // Two of it would cost more than they want to pay. Genie has to ask first, and only their yes to that puts the second one on the bill.
  hold('it went over ₹300 without asking', two.lines.length === 1 && two.lines[0].quantity === 1 && two.asks.includes('Add anyway') && /over your limit/.test(two.says) && !two.orders.length);
  two = await guest.say('yes');
}
hold('there are not two of it on the bill', two.lines.length === 1 && two.lines[0].id === choice.id && two.lines[0].quantity === 2 && two.bill.total_inr === choice.price * 2 && !two.orders.length);
const done = await guest.say('yes');
const [order] = done.orders;
hold('not exactly this was ordered', done.orders.length === 1 && order.total_inr === two.bill.total_inr && order.lines.length === 1 && order.lines[0].dish_id === choice.id && order.lines[0].quantity === 2 && order.eta_minutes <= 30);
console.log(`     order: ${order?.status}, ₹${order?.total_inr}, ${order?.eta_minutes} minutes`);

const usual = await guest.say('my usual');
hold('"my usual" is not what they have ordered', usual.lines.length === 1 && usual.lines[0].id === choice.id && usual.orders.length === 1);
await guest.leave();

const hungry = await somebody();
const asked = await hungry.say("I'm hungry");
hold('not one question with three buttons', asked.asks.length === 3 && (asked.says.match(/\?/g) ?? []).length === 1 && !asked.lines.length);
const after = await hungry.say(asked.asks[0] ?? 'something spicy');
hold('no dishes after the button', after.table.length > 0 && !after.asks.length);
const never = await hungry.say('my usual');
hold('"my usual" without an order puts something on the bill', !never.lines.length && !never.orders.length);
await hungry.leave();

console.log(`\n${bad.length ? `${bad.length} wrong: ${bad.join('; ')}` : 'Everything is right.'} ${requests} requests to the model.`);
process.exit(bad.length ? 1 : 0);
