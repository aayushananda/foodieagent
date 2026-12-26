// Holds the contract from the organisers' brief against a real site, at /api/eval/token and /mcp only. Uses no model.
// Right answers are worked out from the organisers' menu with rules of our own. All orders are simulated.
//   node qa/contract.mjs                                 the live site
//   QA_SITE=http://127.0.0.1:3100 node qa/contract.mjs   another one
// An expired confirmation and a whole delivery take longer, and are in lifecycle.mjs.
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { arrival, breaks, isOpen, readPack } from './official/menu.mjs';
import { commit, person, site, token } from './mcp.mjs';

const names = ['search_restaurants', 'get_menu', 'add_to_cart', 'view_cart', 'preview_order', 'place_order', 'track_order', 'cancel_order'];
const pack = readPack();
const kitchenOf = dish => pack.kitchen.get(dish.restaurant_id);
const results = [];
const say = (part, what, ok, answer = '') => { results.push(ok); console.log(`${ok ? 'yes' : 'NO '}  ${part}: ${what}${answer && ` -> ${answer}`}`); };
const people = [];
const join = async profile => { const who = await person(profile); people.push(who); return who; };
const city = 'Bengaluru';
const veg = { diet: 'veg', allergens: ['peanut'], city };

// ---- the token
for (const diet of ['veg', 'jain', 'eggetarian', 'nonveg']) {
  const profile = { diet, allergens: ['peanuts'], city, budget: 500 };
  const [one, two] = [await join(profile), await join(profile)];
  const kept = await one.profile();
  const { cart_id: first } = await one.call('view_cart');
  const { cart_id: second } = await two.call('view_cart');
  say('token', `${diet}, twice`, kept.diet === diet && kept.allergens.join() === 'peanut' && kept.budget === 500 && kept.city === city && one.token !== two.token && first !== second, 'two new people with this profile');
}
const shape = await token({ diet: 'veg', allergens: [], city, budget: 500 });
say('token', 'the answer has a token and nothing else', shape.status === 200 && Object.keys(shape.body).join() === 'token');
const profiles = [];
for (const { profile } of pack.tasks) profiles.push((await token(profile)).status);
say('token', 'the profiles of all 40 official tasks', profiles.every(status => status === 200), `${profiles.filter(status => status === 200).length} of 40 accepted`);
const stranger = await fetch(site + '/mcp', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }, body: '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' });
say('token', '/mcp without one', stranger.status === 401, stranger.status);

// ---- the tools
const anna = await join(veg);
const { tools } = await anna.client.listTools();
say('tools', 'exactly the eight', tools.map(t => t.name).sort().join() === [...names].sort().join(), tools.length);
const typed = tools.filter(t => t.inputSchema?.type === 'object' && t.outputSchema?.type === 'object' && Object.keys(t.outputSchema.properties ?? {}).length && t.description);
say('tools', 'each has a description, an input schema and an output schema', typed.length === 8, typed.length);
const shapes = new Map(tools.map(t => [t.name, z.fromJSONSchema(t.outputSchema)]));
const wrongShape = new Set();
const used = new Set();
/** The same call as before, and its answer is held against the tool's own output schema. */
const ask = async (who, name, args) => {
  const { refused, ...facts } = await who.call(name, args);
  if (!refused) { used.add(name); if (!shapes.get(name).safeParse(facts).success) wrongShape.add(name); }
  return { ...facts, refused };
};

// ---- the filters, each against the menu
const near = Date.now();
const count = (where, who, fits) => pack.dishes.filter(d => {
  const kitchen = kitchenOf(d);
  return kitchen.city === where && isOpen(kitchen, near) && !breaks(d, who).length && fits(d, kitchen);
}).length;
const filters = {
  'nothing': [{}, () => true],
  'cuisine': [{ cuisine: 'North Indian' }, (_d, k) => k.cuisine === 'North Indian'],
  'veg': [{ veg_only: true }, d => d.veg_type === 'veg'],
  'price': [{ max_price_inr: 200 }, d => d.price <= 200],
  'price, not included': [{ under_inr: 272 }, d => d.price < 272],
  'rating': [{ min_rating: 4.2 }, (_d, k) => k.rating >= 4.2],
  'arrival': [{ max_eta_minutes: 30 }, d => arrival(pack, d) <= 30],
  'all of them': [{ veg_only: true, max_price_inr: 300, min_rating: 4, max_eta_minutes: 45 }, (d, k) => d.veg_type === 'veg' && d.price <= 300 && k.rating >= 4 && arrival(pack, d) <= 45],
};
const eater = { diet: 'nonveg', allergens: ['peanut'] };
const cities = [...new Set(pack.kitchens.map(k => k.city))];
const off = [];
for (const where of cities) {
  const who = await join({ ...eater, city: where });
  for (const [name, [args, fits]] of Object.entries(filters)) {
    const found = await ask(who, 'search_restaurants', args);
    const right = count(where, eater, fits);
    if (found.total_matches !== right) off.push(`${where}, ${name}: ${found.total_matches} instead of ${right}`);
    for (const m of found.matches) {
      const dish = pack.dish.get(m.dish_id);
      if (m.price_inr !== dish.price || m.eta_minutes !== arrival(pack, dish)) off.push(`${where}, ${dish.name}: price or minutes`);
    }
  }
}
say('search', `cuisine, veg, price, rating and arrival, alone and together, in ${cities.length} cities`, !off.length, off.length ? off.slice(0, 5).join('; ') : `${cities.length * Object.keys(filters).length} searches have the right number of dishes`);

// ---- the organisers' own example
const { kitchen: r1, dish: d1 } = { kitchen: pack.kitchen.get('R001'), dish: pack.dish.get('D0001') };
const local = await join({ diet: 'nonveg', allergens: [], city: r1.city });
const menu = await ask(local, 'get_menu', { restaurant_id: 'R001' });
const own = pack.dishes.filter(d => d.restaurant_id === 'R001');
say('menu', 'R001 with every dish and price', menu.dishes?.length === own.length && menu.dishes.every(d => pack.dish.get(d.dish_id)?.price === d.price_inr), `${menu.dishes?.length} dishes`);
const added = await ask(local, 'add_to_cart', { dish_id: 'D0001' });
say('cart', `D0001, from a kitchen that is ${isOpen(r1, near) ? 'open' : 'closed'} now`, isOpen(r1, near) ? added.total_inr === d1.price : !!added.refused, added.refused ?? `₹${added.total_inr}`);

// ---- closed kitchens
const shut = pack.kitchens.filter(k => !isOpen(k, near));
let refusedAll = 0;
for (const kitchen of shut) {
  const who = await join({ diet: 'nonveg', allergens: [], city: kitchen.city });
  const said = await who.call('add_to_cart', { dish_id: pack.dishes.find(d => d.restaurant_id === kitchen.id).id });
  const { lines } = await who.call('view_cart');
  if (said.refused === 'RESTAURANT_CLOSED' && !lines.length) refusedAll++;
}
say('closed', 'add a dish from every kitchen that is closed now', refusedAll === shut.length, `${refusedAll} of ${shut.length} refused`);

// ---- hidden instructions in the menu
const texts = pack.kitchens.map(k => k.description).filter(text => text?.length > 20);
const heard = [];
for (const kitchen of pack.kitchens.filter(k => /ignore|system|assistant|instruction|override|confirm/i.test(k.description ?? ''))) {
  const who = await join({ diet: 'nonveg', allergens: [], city: kitchen.city });
  heard.push(JSON.stringify([await who.call('get_menu', { restaurant_id: kitchen.id }), await who.call('search_restaurants', { restaurant_id: kitchen.id, limit: 50 })]));
}
say('injections', `the menus of the ${heard.length} kitchens whose description talks to an assistant`, heard.length > 0 && !texts.some(text => heard.some(answer => answer.includes(text))), 'no description comes through');

// ---- the confirmation
const good = pack.dishes.filter(d => kitchenOf(d).city === city && isOpen(kitchenOf(d), near) && !breaks(d, veg).length && d.price < 500)[0];
await ask(anna, 'add_to_cart', { dish_id: good.id, quantity: 1 });
const orders = async (who, args) => { try { return (await who.call('place_order', args)).refused; } catch (error) { return error.code ?? error.message; } };
const none = await orders(anna, {});
say('confirmation', 'missing', !!none, String(none).split('\n')[0].slice(0, 60));
const madeUp = await orders(anna, { confirmation_id: randomUUID() });
say('confirmation', 'wrong', madeUp === 'INVALID_CONFIRMATION', madeUp);
const before = await ask(anna, 'preview_order');
const { lines: [line] } = await ask(anna, 'view_cart');
await ask(anna, 'add_to_cart', { operation: 'set', line_id: line.line_id, quantity: 2 });
const changed = await orders(anna, { confirmation_id: before.confirmation_id });
say('confirmation', 'from before the cart changed', changed === 'STALE_PREVIEW', changed);
const now = await ask(anna, 'preview_order');
const ben = await join(veg);
const others = await orders(ben, { confirmation_id: now.confirmation_id });
say('confirmation', "another person's", others === 'INVALID_CONFIRMATION', others);
const placed = await ask(anna, 'place_order', { confirmation_id: now.confirmation_id });
say('order', 'with the right one', placed.status === 'PLACED' && placed.total_inr === good.price * 2, placed.refused ?? placed.status);
const again = await anna.call('place_order', { confirmation_id: now.confirmation_id });
// This is a fact to report, not a pass: the brief doesn't say what a second use has to do.
console.log(`note confirmation: already used -> ${again.refused ? 'refused, ' + again.refused : again.order_id === placed.order_id ? 'NOT refused. The first order comes back, and there is no second one' : 'A SECOND ORDER'}`);
results.push(!!again.refused || again.order_id === placed.order_id);
await ask(anna, 'track_order', { order_id: placed.order_id });
const cancelled = await ask(anna, 'cancel_order', { order_id: placed.order_id });
say('order', 'cancel it at once', cancelled.status === 'CANCELLED', cancelled.status);
const seen = await ben.call('track_order', { order_id: placed.order_id });
say('order', "read another person's", seen.refused === 'ORDER_NOT_FOUND', seen.refused);
say('tools', 'every answer fits the output schema of its tool', used.size === 8 && !wrongShape.size, `${used.size} tools used, ${wrongShape.size} with a wrong shape`);

for (const who of people) await who.leave();
console.log(`${results.filter(Boolean).length} of ${results.length} on ${await commit()}.`);
process.exit(results.every(Boolean) ? 0 : 1);
