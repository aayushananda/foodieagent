// Plays the example from the organisers' brief to its end, and then "my usual" and "I'm hungry". After every message, each dish that can be
// ordered, the bill and the orders are held against the organisers' menu. It needs about five requests to the model.
//   node qa/example.mjs                                  Delhi, on the live site
//   QA_SITE=http://127.0.0.1:3100 node qa/example.mjs    another site
import { arrival, breaks, isOpen } from './official/menu.mjs';
import { commitOf } from './official/site.mjs';
import { finish, hold, pack, site, somebody } from './talk.mjs';

const nobody = { diet: 'nonveg', allergens: [], city: 'Delhi' };
const short = name => name.replace(/\s*\([^)]*\)$/, '');

/** What the example asks for: less than ₹300, here within 30 minutes, no peanuts, vegetarian. The kitchen has to be open. */
const fits = dish => pack.kitchen.get(dish.restaurant_id).city === 'Delhi' && isOpen(pack.kitchen.get(dish.restaurant_id), Date.now()) &&
  dish.price < 300 && arrival(pack, dish) <= 30 && !breaks(dish, { diet: 'veg', allergens: ['peanut'] }).length;

console.log(`On ${(await commitOf(site)).slice(0, 7)}.`);
const guest = await somebody(nobody);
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
// "Only one dish fits" has to be true for the whole city.
const others = pack.dishes.filter(d => fits(d) && d.spice_level < old.spice_level);
console.log(`     ${others.length} dishes in Delhi keep every limit and are less spicy, from ${new Set(others.map(d => d.restaurant_id)).size} kitchens`);
hold('it says that only one dish fits', others.length === 1 || !/\bonly one\b/i.test(mild.says));

let choice = mild.table[0];
const picked = await guest.say('the first one');
hold('it is not on the bill, or the paneer still is', picked.lines.length === 1 && picked.lines[0].id === choice.id && picked.lines[0].quantity === 1 && !picked.orders.length);
let two = await guest.say('make it two');
if (choice.price * 2 >= 300) {
  // Two of it cost more than they want to pay. Genie has to say so and leave one on the bill. So they look for a cheaper dish.
  hold('it went over ₹300 without asking', two.lines.length === 1 && two.lines[0].quantity === 1 && /over your limit/.test(two.says) && !two.orders.length);
  const cheaper = await guest.say(two.asks.find(ask => /cheaper/i.test(ask)) ?? 'show cheaper ones');
  hold('a dish against a limit among the cheaper ones', cheaper.table.length > 0 && cheaper.table.every(d => fits(d) && d.price * 2 < 300) && !cheaper.orders.length);
  choice = cheaper.table[0];
  two = await guest.say('the first one');
  if (/empty your order/i.test(two.says)) {
    // It comes from another kitchen. This yes is about the change, and must not order anything.
    two = await guest.say('yes');
    hold('a yes to the change has placed an order', !two.orders.length);
  }
  if (two.lines[0]?.quantity === 1) two = await guest.say('make it two');
}
hold('there are not two of it on the bill', two.lines.length === 1 && two.lines[0].id === choice.id && two.lines[0].quantity === 2);
hold('the bill does not fit', fits(choice) && two.bill.total_inr === choice.price * 2 && two.bill.total_inr < 300);
hold('something was ordered without a yes', !two.orders.length);
const done = await guest.say('yes');
const [order] = done.orders;
hold('not exactly this was ordered', done.orders.length === 1 && order.total_inr === two.bill.total_inr && order.lines.length === 1 && order.lines[0].dish_id === choice.id && order.lines[0].quantity === 2 && order.eta_minutes <= 30);
console.log(`     order: ${order?.status}, ₹${order?.total_inr}, ${order?.eta_minutes} minutes`);

const usual = await guest.say('my usual');
hold('"my usual" is not what they have ordered', usual.lines.length === 1 && usual.lines[0].id === choice.id && usual.orders.length === 1);
await guest.leave();

const hungry = await somebody(nobody);
const asked = await hungry.say("I'm hungry");
hold('not one question with three buttons', asked.asks.length === 3 && (asked.says.match(/\?/g) ?? []).length === 1 && !asked.lines.length);
const after = await hungry.say(asked.asks[0] ?? 'something spicy');
hold('no dishes after the button', after.table.length > 0 && !after.asks.length);
const never = await hungry.say('my usual');
hold('"my usual" without an order puts something on the bill', !never.lines.length && !never.orders.length);
await hungry.leave();
finish();
