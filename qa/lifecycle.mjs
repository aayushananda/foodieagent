// The two slow parts of the contract, on a real site with its real clock. Uses no model.
//   node qa/lifecycle.mjs expiry      a confirmation is used after more than five minutes (about 5 minutes)
//   node qa/lifecycle.mjs delivery    one order from placed to delivered (as long as the quickest dish needs)
import { setTimeout as sleep } from 'node:timers/promises';
import { arrival, breaks, isOpen, readPack } from './official/menu.mjs';
import { commit, person, site } from './mcp.mjs';

const pack = readPack();
const profile = { diet: 'veg', allergens: ['peanut'], city: 'Bengaluru' };
const at = Date.now();
/** The quickest dish that this person may have, and that stays open long enough. */
const [dish] = pack.dishes.filter(d => {
  const kitchen = pack.kitchen.get(d.restaurant_id);
  return kitchen.city === profile.city && isOpen(kitchen, at) && isOpen(kitchen, at + 6 * 60_000) && !breaks(d, profile).length;
}).sort((a, b) => arrival(pack, a) - arrival(pack, b));
if (!dish) throw new Error('No kitchen is open long enough now. Come back between 10:00 and 22:50 in India.');
const time = ms => new Date(ms).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata' });

const who = await person(profile);
await who.call('add_to_cart', { dish_id: dish.id, quantity: 1 });
const { confirmation_id, expires_at, total_inr, eta_minutes } = await who.call('preview_order');
console.log(`${dish.name}, ₹${total_inr}, ${eta_minutes} minutes, on ${await commit()}.`);

let ok;
if (process.argv[2] === 'expiry') {
  await sleep(Date.parse(expires_at) - Date.now() + 3000);
  const late = await who.call('place_order', { confirmation_id });
  const { lines } = await who.call('view_cart');
  ok = late.refused === 'EXPIRED_CONFIRMATION' && lines.length === 1;
  console.log(`${time(Date.now())}, three seconds after the five minutes: ${late.refused ?? 'was ordered'}. The dish is ${lines.length ? 'still on the bill' : 'gone'}.`);
} else {
  const order = await who.call('place_order', { confirmation_id });
  const placed = Date.parse(order.placed_at);
  const seen = [order.status];
  console.log(`${time(placed)}  ${order.status}`);
  while (seen.at(-1) !== 'DELIVERED' && Date.now() < placed + (eta_minutes + 2) * 60_000) {
    await sleep(3000);
    const { status } = await who.call('track_order', { order_id: order.order_id });
    if (status === seen.at(-1)) continue;
    seen.push(status);
    console.log(`${time(Date.now())}  ${status}, ${Math.round((Date.now() - placed) / 1000)} seconds after it was placed`);
  }
  ok = seen.join() === 'PLACED,ACCEPTED,PREPARING,OUT_FOR_DELIVERY,DELIVERED';
}
console.log(ok ? 'As promised.' : 'NOT as promised.');
await who.leave();
process.exit(ok ? 0 : 1);
