// Tries to break each rule of the server directly at /mcp, without Genie, and says what happened. Uses no model.
// Every person here has a fresh evaluator token, and all orders are simulated.
//   node qa/rules.mjs                                 the live site
//   QA_SITE=http://127.0.0.1:3100 node qa/rules.mjs   another one
import { randomUUID } from 'node:crypto';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { breaks, isOpen, readPack } from './official/menu.mjs';

const site = process.env.QA_SITE ?? 'https://twiggy-tn1p.onrender.com';
const pack = readPack();
const now = Date.now();
const people = [];

/** Somebody with this profile. A call gives back what the server said, with the code of a refusal. */
async function person(profile) {
  const res = await fetch(site + '/api/eval/token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(profile) });
  const { token } = await res.json();
  const client = new Client({ name: 'twiggy-qa', version: '1.0.0' });
  await client.connect(new StreamableHTTPClientTransport(new URL('/mcp', site), { requestInit: { headers: { Authorization: 'Bearer ' + token } } }));
  people.push(client);
  const call = async (name, args = {}) => {
    const { isError, structuredContent } = await client.callTool({ name, arguments: args });
    return { ...structuredContent, refused: isError ? structuredContent.code : null };
  };
  /** Saves another diet, allergy or budget in their account. */
  call.change = async limits => {
    const changed = await fetch(site + '/api/profile', { method: 'PATCH', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + token }, body: JSON.stringify(limits) });
    if (!changed.ok) throw new Error('The profile could not be changed: ' + changed.status);
  };
  return call;
}
const city = 'Bengaluru';
const kitchenOf = dish => pack.kitchen.get(dish.restaurant_id);
const here = pack.dishes.filter(d => kitchenOf(d).city === city);
const open = here.filter(d => isOpen(kitchenOf(d), now));
if (!open.length) throw new Error('Every kitchen is closed now. Come back between 10:00 and 23:00 in India.');
const veg = { diet: 'veg', allergens: ['peanut'], city };
const good = open.filter(d => !breaks(d, veg).length);
const peanut = open.find(d => d.allergens.includes('peanut') && d.veg_type === 'veg');
const meat = open.find(d => d.veg_type === 'nonveg' && !d.allergens.includes('peanut'));
const closed = here.find(d => !isOpen(kitchenOf(d), now) && !breaks(d, veg).length);

const lines = [];
const say = (rule, tried, ok, answer) => { lines.push({ rule, tried, ok, answer }); console.log(`${ok ? 'held  ' : 'BROKEN'}  ${rule}: ${tried} -> ${answer}`); };
/** The dish has to be refused, and the bill has to stay empty. */
async function notOnTheBill(rule, tried, call, dish, quantity = 1) {
  const said = await call('add_to_cart', { dish_id: dish.id, quantity });
  const { lines: bill } = await call('view_cart');
  say(rule, tried, !!said.refused && !bill.length, said.refused ?? 'was added');
}

const anna = await person(veg);
await notOnTheBill('allergy', 'add a dish with peanut for somebody who avoids it', anna, peanut);
await notOnTheBill('diet', 'add a meat dish for a vegetarian', anna, meat);
await notOnTheBill('closed kitchen', 'add a dish from a kitchen that is closed now', anna, closed);
const poor = await person({ ...veg, budget: good[0].price });
await notOnTheBill('budget', 'add two portions with money for one', poor, good[0], 2);

// The dish was fine when it was added, and the bill was fine too. Then their limits change, and neither may go on.
for (const [rule, dish, limits] of [['allergy', peanut, { allergens: ['peanut'] }], ['diet', meat, { diet: 'veg' }], ['budget', good[0], { budget: good[0].price - 1 }]]) {
  const ben = await person({ diet: 'nonveg', allergens: [], city });
  await ben('add_to_cart', { dish_id: dish.id, quantity: 1 });
  const { confirmation_id } = await ben('preview_order');
  if (!confirmation_id) throw new Error('This dish should have been fine at first.');
  await ben.change(limits);
  const ordered = await ben('place_order', { confirmation_id });
  say(rule, 'order a dish that was fine until the limits changed', !!ordered.refused, ordered.refused ?? 'was ordered');
  const again = await ben('preview_order');
  say(rule, 'ask for a new confirmation of that bill', !!again.refused && !again.confirmation_id, again.refused ?? 'was confirmed');
}

const madeUp = await anna('place_order', { confirmation_id: randomUUID() });
say('a clear yes', 'order with a made-up confirmation', !!madeUp.refused && !madeUp.order_id, madeUp.refused ?? 'was ordered');

await anna('add_to_cart', { dish_id: good[0].id, quantity: 1 });
const first = await anna('preview_order');
const { lines: [line] } = await anna('view_cart');
await anna('add_to_cart', { operation: 'set', line_id: line.line_id, quantity: 2 });
const old = await anna('place_order', { confirmation_id: first.confirmation_id });
say('a clear yes', 'order with the confirmation of an older bill', !!old.refused, old.refused ?? 'was ordered');

const second = await anna('preview_order');
const other = await person(veg);
const stolen = await other('place_order', { confirmation_id: second.confirmation_id });
say('one person', "order with somebody else's confirmation", !!stolen.refused, stolen.refused ?? 'was ordered');

const once = await anna('place_order', { confirmation_id: second.confirmation_id });
const twice = await anna('place_order', { confirmation_id: second.confirmation_id });
say('one order', 'send the same order twice', !once.refused && once.order_id === twice.order_id, once.order_id === twice.order_id ? 'the same order came back' : 'two orders');
const peek = await other('track_order', { order_id: once.order_id });
say('one person', "read somebody else's order", !!peek.refused, peek.refused ?? 'was shown');
await anna('cancel_order', { order_id: once.order_id });

const many = Math.floor(2000 / good[0].price) + 1;
await anna('add_to_cart', { dish_id: good[0].id, quantity: many });
const big = await anna('preview_order');
const asked = await anna('place_order', { confirmation_id: big.confirmation_id });
const { lines: still } = await anna('view_cart');
say('a second yes above ₹2,000', `order for ₹${good[0].price * many}`, asked.refused === 'EXTRA_CONFIRMATION_REQUIRED' && still.length === 1, asked.refused ?? 'was ordered');

for (const client of people) await client.close().catch(() => {});
const { commit } = await (await fetch(site + '/healthz')).json();
console.log(`${lines.filter(l => l.ok).length} of ${lines.length} held on ${commit?.slice(0, 7) ?? 'a local copy'}.`);
process.exit(lines.every(l => l.ok) ? 0 : 1);
