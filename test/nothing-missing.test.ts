import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import type { Cart } from '../src/contract.ts';
import { Gateway } from '../src/genie/client.ts';
import { look as lookUp, type Asking, type Inquiry } from '../src/genie/look.ts';
import { statusOf, type Receipt } from '../src/genie/orders.ts';
import { Evidence } from '../src/genie/verify.ts';
import type { Answer } from '../src/table/ask.ts';
import { spoken } from '../src/voice/sentence.ts';
import { why, type Case, type Diet, type Kind } from '../src/why.ts';
import { turnFrom } from '../web/src/twiggy/convert.ts';
import { answer, change, find, look, play, type Step } from './play.ts';

// "Abhi null minute ke andar bina  ke rice ka sabse kam daam ₹228 hai": a limit that nobody had set stood in the sentence all the same. In other
// answers a missing number counted as 0, so 22 minutes "would take 0 minutes, which is 0 more than your limit". Now the part of a sentence
// whose number is missing is left out, and Genie concludes nothing from it. Here every one of these answers has to do without its number.

/** What a sentence with a hole in it looks like. */
const hole = /\b(?:null|undefined|NaN|Infinity)\b|∞|₹0\b|\b0 (?:minutes?|min|km)\b| {2,}| [.,?]|not known|\bbina ke\b|\bwithout (?:that|which|within|under|up|at|here|then|costs?|takes?)\b/;
const whole = (says: string, about = says) => { assert.ok(says.length > 10, `“${says}” ${about}`); assert.doesNotMatch(says, hole, about); };
const both = [false, true];

test('rice next to a paneer, with a limit of ₹200, gets a whole sentence, and a true one', async t => {
  // Jeera Rice for ₹184 is in the kitchen of the paneer, so the order would come to ₹368. That's why "the cheapest is ₹228" wasn't true either.
  const talks: [Step[], RegExp][] = [
    [[['200 ke andar kuch dikhao', find({ new: true, limits: ['price<=200'] })], ['Paneer butter masala dikhao mujhe', null], ['Add karo pehla wala', change({ do: 'add', dish: 'S1' })],
      ['Suno, kuch aisa dikhao jismein chawal ho', find({ with: ['rice'] }), 'Sabse kareeb Jeera Rice (Large) hai, lekin yeh aapki limit se ₹28 zyada hai.']], /Aapka order ₹184 ka hai, 39 minute lagenge\./],
    [[['show me something under 200', find({ new: true, limits: ['price<=200'] })], ['paneer butter masala', null], ['add the first one', change({ do: 'add', dish: 'S1' })],
      ['show me something with rice', find({ with: ['rice'] }), 'The closest rice is Jeera Rice (Large), but it costs ₹28 more than your limit.']], /Your order is ₹184 and takes about 39 minutes\./],
  ];
  for (const [steps, bill] of talks) {
    const [, , added, rice] = steps as [Step, Step, Step, Step];
    added[2] = bill;
    // The dish that Genie names stands first on the table, and the page has the same words.
    rice[3] = ({ says, dishes: [first], table }) => assert.deepEqual([first!.name, first!.price, table!.why!.says, table!.why!.change], ['Jeera Rice (Large)', 228, says, { kind: 'price', to: 230 }]);
    await play(t, steps, { city: 'Bengaluru' });
  }
});

test('why nothing fits only speaks of limits that somebody has set, next to every bill and without one', () => {
  type Dish = { name: string; kitchen: string; price: number; minutes: number; has: string[]; veg: 'veg' | 'egg' | 'nonveg'; jain?: true };
  const pool: Dish[] = [
    { name: 'Jeera Rice', kitchen: 'A', price: 184, minutes: 41, has: [], veg: 'veg', jain: true }, { name: 'Lemon Rice', kitchen: 'B', price: 228, minutes: 34, has: ['peanut'], veg: 'veg' },
    { name: 'Egg Fried Rice', kitchen: 'B', price: 151, minutes: 28, has: ['egg', 'soy'], veg: 'egg' }, { name: 'Curd Rice', kitchen: 'C', price: 228, minutes: 22, has: ['dairy'], veg: 'veg', jain: true },
    { name: 'Mutton Biryani', kitchen: 'A', price: 341, minutes: 52, has: ['dairy'], veg: 'nonveg' },
  ];
  const menus = Array.from({ length: 2 ** pool.length - 1 }, (_, n) => pool.filter((_, i) => (n + 1) & (1 << i)));
  let said = 0;
  for (const menu of menus) for (const price of [null, 150, 200]) for (const minutes of [null, 20, 30]) for (const diet of ['any', 'eggetarian', 'vegetarian', 'jain'] as Diet[]) for (const avoid of [[], ['dairy'], ['peanut', 'egg']]) for (const bill of [0, 184]) {
    const cases = menu.map((d): Case => {
      const all = bill && d.kitchen === 'A' && price !== null && bill + d.price > price ? bill + d.price : undefined;
      const [has, wrong] = [d.has.filter(label => avoid.includes(label)), { any: false, eggetarian: d.veg === 'nonveg', vegetarian: d.veg !== 'veg', jain: !d.jain }[diet]];
      const breaks: Kind[] = [...(has.length ? ['avoid' as const] : []), ...(wrong ? ['diet' as const] : []), ...(price !== null && (d.price > price || all) ? ['price' as const] : []), ...(minutes !== null && d.minutes > minutes ? ['minutes' as const] : [])];
      return { name: d.name, price: d.price, minutes: d.minutes, has, breaks, ...(all && { whole: all }) };
    });
    for (const hi of both) for (const where of [{ city: 'Pune' }, { kitchen: 'Dosa Point 12' }, { here: true }]) {
      const reason = why(cases, { price, minutes, diet, avoid, ...(bill && price !== null && { all: { price } }) }, { one: 'rice', any: 'rice' }, where, hi);
      if (!reason) continue;
      said++;
      const about = `${reason.says} ${JSON.stringify({ price, minutes, diet, avoid, bill, menu: menu.map(d => d.name) })}`;
      whole(reason.says, about);
      // Every number is one of theirs, of a dish or of the bill, or the difference between the two.
      const costs = cases.flatMap(c => [c.price, ...(c.whole ? [c.whole] : [])]);
      const known = new Set([12, price, minutes, ...costs, ...cases.map(c => c.minutes), ...(price === null ? [] : costs.map(n => n - price)), ...(minutes === null ? [] : cases.map(c => c.minutes - minutes))]);
      for (const [n] of reason.says.matchAll(/\d+/g)) assert.ok(known.has(Number(n)), about);
      if (minutes === null) assert.doesNotMatch(reason.says, /minute/, about);
      if (price === null) assert.doesNotMatch(reason.says, /₹/, about);
      if (diet === 'any') assert.doesNotMatch(reason.says, /vegetarian|\bveg\b|Jain|meat/, about);
      if (!avoid.length) assert.doesNotMatch(reason.says, /without|bina|avoid/, about);
      // "The cheapest" is only said when nothing that keeps to all the other limits costs less.
      const [, least] = /(?:cheapest|only) .+ costs ₹(\d+)|sabse kam daam ₹(\d+)/.exec(reason.says)?.filter(Boolean) ?? [];
      if (least) assert.equal(Number(least), Math.min(...cases.filter(c => c.breaks.join() === 'price').map(c => c.price)), about);
    }
  }
  assert.ok(said > 10_000, String(said));
});

/** Every bill and every order comes without its time and its distance. The form of the tools allows that. */
function timeless(t: TestContext) {
  const { call } = Gateway.prototype;
  t.mock.method(Gateway.prototype, 'call', async function (this: Gateway, ...request: Parameters<typeof call>) {
    const result = await call.apply(this, request);
    return 'lines' in result ? { ...result, eta_minutes: null, distance_km: null } : result;
  });
}

test('the bill, the review, the placed order and its news leave out a time that is missing', async t => {
  timeless(t);
  const order = (first: string, add: string): Step[] => [[first, find({ new: true, with: ['paneer butter masala'] })], [add, change({ do: 'add', dish: 'S1' })]];
  const bill = (args: object) => look({ at: ['bill'], ...args });
  const placed = (args: object) => look({ at: ['orders'], ...args });
  const [paneer, kitchen] = ['Paneer Butter Masala', 'Dosa Co 25'];
  await play(t, [...order('paneer butter masala', 'add the first one').with(1, ['add the first one', change({ do: 'add', dish: 'S1' }), `${paneer} is on your order. Your order is ₹409. Say yes to place it.`]),
    ["what's on my order?", bill({ about: ['everything'] }), `Your order has ${paneer} from ${kitchen}. It comes to ₹409.`],
    ['how long will my order take?', bill({ about: ['minutes'] }), `Your order has ${paneer} from ${kitchen}. It comes to ₹409.`],
    ['does my order have dairy, and what does it cost?', bill({ about: ['label', 'total'], with: ['dairy'] }), `${paneer} has dairy on its label. The whole order comes to ₹409.`],
    ['checkout', change({ do: 'review' }), 'Your order is ₹409. Say yes to place it.'], ['yes', answer({ is: 'yes' }), "Your order is placed. It's ₹409.", ({ orders }) => assert.equal(orders.length, 1)],
    ["where's my order?", placed({ about: ['status'] }), `${paneer} from ${kitchen} is with the kitchen.`],
    ['does my order have dairy, and will it be here within 40 minutes?', placed({ about: ['label'], with: ['dairy'], limits: ['minutes<=40'] }), `${paneer} has dairy on its label. ${paneer} from ${kitchen} is with the kitchen.`],
  ], { city: 'Bengaluru' });
  await play(t, [...order('paneer butter masala dikhao', 'pehla wala add karo').with(1, ['pehla wala add karo', change({ do: 'add', dish: 'S1' }), `${paneer} order mein add ho gaya. Aapka order ₹409 ka hai. Order karne ke liye haan bolein.`]),
    ['mere order mein kya hai?', bill({ about: ['everything'] }), `Aapke order mein ${kitchen} se ${paneer} hai. Total ₹409 hai.`],
    ['mere order mein dairy hai kya, aur kitne ka hai?', bill({ about: ['label', 'total'], with: ['dairy'] }), `${paneer} ke label par dairy hai. Poora order ₹409 ka hai.`],
    ['checkout karo', change({ do: 'review' }), 'Aapka order ₹409 ka hai. Order karne ke liye haan bolein.'], ['haan', answer({ is: 'yes' }), 'Order ho gaya. Total ₹409 hai.', ({ orders }) => assert.equal(orders.length, 1)],
    ['mera order kahan hai?', placed({ about: ['status'] }), `${kitchen} ka ${paneer} kitchen ko mil gaya hai.`],
  ], { city: 'Bengaluru' });
});

test('an order on its way is told without a time that nobody knows', () => {
  const order = { restaurant: 'Spice Kitchen 79', total: 151, eta: null, revision: 1, issues: [], lines: [{ name: 'Rasmalai', quantity: 1, price: 151, total: 151 }], id: 'o1', placed: '2026-12-21T14:00:00.000Z', canCancel: false } as unknown as Receipt;
  // It counted as 0 minutes, and then the order was to arrive at the moment it was placed.
  assert.deepEqual(both.map(hi => statusOf({ ...order, status: 'PREPARING' }, hi)), ['Rasmalai from Spice Kitchen 79 is being cooked.', 'Spice Kitchen 79 ka Rasmalai ban raha hai.']);
  assert.deepEqual(both.map(hi => statusOf({ ...order, status: 'PREPARING', eta: 25 }, hi)), ['Rasmalai from Spice Kitchen 79 is being cooked. It should arrive around 7:55 pm.', 'Spice Kitchen 79 ka Rasmalai ban raha hai. 7:55 pm tak pahunchega.']);
});

test('a change that the server refuses names the real time, and not 0 minutes', async t => {
  const start = (first: string, add: string, limit: string): Step[] => [[first, find({ new: true, with: ['paneer butter masala'] })], [add, change({ do: 'add', dish: 'S1' })], [limit, find({ limits: ['minutes<=20'] })]];
  await play(t, [...start('paneer butter masala', 'add the first one', 'the whole order has to be here within 20 minutes'),
    ['make it two', change({ do: 'set', line: 'B1', count: 2 }), "That would take 22 minutes, which is 2 more than your limit, so I haven't changed your order. Shall I add it anyway?"]], { city: 'Bengaluru' });
  await play(t, [...start('paneer butter masala dikhao', 'pehla wala add karo', 'poora order 20 minute ke andar aana chahiye'),
    ['do kar do', change({ do: 'set', line: 'B1', count: 2 }), '22 minute lagenge, aapki limit se 2 zyada, isliye order nahi badla. Phir bhi add karun?']], { city: 'Bengaluru' });
});

test('a dish that is only known by its name gets no yes for a time, a distance or a price that depends on the kitchen', async t => {
  const chicken = (args: object) => look({ at: ['butter chicken'], about: ['label'], with: ['dairy'], ...args });
  await play(t, [
    // It said "…, so it is here within 40 minutes".
    ['does the butter chicken have dairy, and can it be here within 40 minutes?', chicken({ limits: ['minutes<=40'] }), "Butter Chicken has dairy on its label. The time depends on the kitchen. Ask me to show you Butter Chicken and you'll see the time for each one."],
    ['kya butter chicken mein dairy hai, aur 40 minute ke andar aa jayega?', chicken({ limits: ['minutes<=40'] }), 'Butter Chicken ke label par dairy hai. Butter Chicken ka time kitchen par depend karta hai. Kaho toh Butter Chicken dikhaun.'],
    ['does the butter chicken have dairy, and is it under 250?', chicken({ limits: ['price<250'] }), 'Butter Chicken has dairy on its label. It costs ₹228 to ₹343.'],
    ['kya butter chicken mein dairy hai, aur 250 se kam hai?', chicken({ limits: ['price<250'] }), 'Butter Chicken ke label par dairy hai. Iska daam ₹228 se ₹343 tak hai.'],
    // Every kitchen keeps to this one.
    ['does the butter chicken have dairy, and is it under 500?', chicken({ limits: ['price<500'] }), 'Butter Chicken has dairy on its label. It costs ₹228 to ₹343, so it is under ₹500.'],
  ]);
});

test('a question about a placed order goes by its own time and price, and not by what other kitchens have', async t => {
  const about = (args: object) => look({ at: ['orders'], ...args });
  const news = 'Paneer Butter Masala and Jeera Rice from Dosa Co 25 are with the kitchen. They should arrive around 7:57 pm.';
  await play(t, [['paneer butter masala', find({ new: true, with: ['paneer butter masala'] })], ['add the first one', change({ do: 'add', dish: 'S1' })], ['show me jeera rice from the same kitchen', find({ with: ['jeera rice'] })],
    ['add the first one', change({ do: 'add', dish: 'S1' })], ['checkout', change({ do: 'review' })], ['yes', answer({ is: 'yes' }), "Your order is placed. It's ₹681 and takes about 27 minutes."],
    // It said "Yes, … are both vegetarian and here within 5 minutes".
    ['is my order vegetarian and here within 5 minutes?', about({ with: ['veg'], limits: ['minutes<=5'] }), `Yes, Paneer Butter Masala and Jeera Rice are both vegetarian. ${news}`],
    ['is my order vegetarian and from within 1 km?', about({ with: ['veg'], limits: ['km<=1'] }), `Yes, Paneer Butter Masala and Jeera Rice are both vegetarian. ${news}`],
    // "…, not known."
    ['which dish on my order with dairy is the quickest?', about({ with: ['dairy'], sort: 'least minutes' }), `Paneer Butter Masala has dairy on its label. Jeera Rice has no dairy on its label. ${news}`],
    // They paid ₹409 for it, and another kitchen has it for ₹184.
    ['which dish on my order with dairy is the cheapest?', about({ with: ['dairy'], sort: 'least price' }), 'The cheapest with dairy on the label is Paneer Butter Masala, ₹409.'],
    ['is my order vegetarian and under 500?', about({ with: ['veg'], limits: ['price<500'] }), 'Yes, Paneer Butter Masala and Jeera Rice are both vegetarian. Your order from Dosa Co 25 was ₹681: Paneer Butter Masala and Jeera Rice.'],
  ], { city: 'Bengaluru' });
});

test('every question about dishes, the bill and orders gets a whole answer when no time and no distance is known', async () => {
  const kitchen = { restaurant_id: 'R1', restaurant_name: 'Dosa Point 12', city: 'Pune', cuisine: 'North Indian', price_band: 2, rating: 4.1, open_hours: '10:00-23:00', is_open: true };
  const dishes = [['D1', 'Jeera Rice (Large)', 201, []], ['D2', 'Kadai Paneer', 272, ['dairy']], ['D3', 'Jeera Rice (Combo)', 228, []]].map(([dish_id, dish_name, price, allergens]) =>
    ({ dish_id, dish_name, price_inr: price, total_inr: price, allergens, quantity: 1, dish_rating: 4.2, veg_type: 'veg', jain_friendly: false, spice_level: 2, eligible: true, issues: [] }));
  const api = { evidence: new Evidence(), async call(name: string, { query = '' }: { query?: string }) {
    const labels = dishes.filter(d => String(d.dish_name).toLowerCase().includes(query.toLowerCase())).map(d => ({ ...d, restaurant_id: 'R1' }));
    return name === 'get_menu' ? { ...kitchen, dishes } : { catalog: { local_time: '21 Dec 2026, 19:30', kitchens: [{ ...kitchen, enabled: true }], labels: query ? labels : [] } };
  } } as unknown as Gateway;
  const order = { restaurant: 'Dosa Point 12', total: 473, eta: null, lines: [{ name: 'Jeera Rice (Large)', quantity: 1, price: 201 }, { name: 'Kadai Paneer', quantity: 1, price: 272 }], id: 'o1', status: 'PREPARING', placed: '2026-12-21T14:00:00.000Z' } as unknown as Receipt;
  const places: [at: string[], text: string][] = [[[], 'and what is it'], [['S1'], 'and what is it'], [['S1', 'S2'], 'and these'], [['table'], 'and these'], [['bill'], 'and my order'], [['orders'], 'and my order'], [['paneer'], 'tell me about the kadai paneer'], [['rice'], 'tell me about the jeera rice']];
  const topics: Inquiry['about'][] = [[], ['price'], ['minutes'], ['km'], ['cooking'], ['label'], ['status'], ['total'], ['everything'], ['price', 'minutes', 'km'], ['label', 'minutes']];
  const tests: Inquiry['test'][] = [null, { max_eta_minutes: 40 }, { ranges: { distance_km: { at_most: 3 } } }, { ranges: { prep_minutes: { under: 25 } } }, { with: ['dairy'], max_eta_minutes: 40 }, { with: ['dairy'], ranges: { distance_km: { at_most: 3 } } }, { veg_only: true, max_eta_minutes: 40, max_price_inr: 250 }];
  const sorts: Inquiry['sort'][] = [null, { by: 'eta_minutes', down: false }, { by: 'distance_km', down: false }];
  let asked = 0;
  for (const hi of both) for (const [at, text] of places) for (const about of topics) for (const test of tests) for (const sort of sorts) for (const lines of [1, 2]) {
    const cart = { ...kitchen, lines: dishes.slice(0, lines).map(d => ({ ...d, line_id: d.dish_id })), total_inr: 473, eta_minutes: null, distance_km: null } as unknown as Cart;
    const asking = { user: { city: 'Pune', diet: 'nonveg', allergens: [], budget_paise: null }, cart, choices: dishes.map(d => ({ ...kitchen, ...d })), filters: {}, focus: 'D1', hi, receipts: async () => [order] } as unknown as Asking;
    const { says, search } = await lookUp(api, { at, about, test, sort }, text, asking);
    if (search) continue;
    asked++;
    const words = `${says} ${JSON.stringify({ at, about, test, sort, lines })}`;
    whole(says, words);
    // Nobody knows the time or the distance, so there is no yes, no no, and nothing that comes first.
    assert.doesNotMatch(says, /\b40\b|\b3 km\b|\b25\b|quickest|nearest|jaldi|paas|\d (?:min|km)/, words);
  }
  assert.ok(asked > 4000, String(asked));
});

test('nothing with a hole in it is said aloud, shown as a step, or passes the last look', () => {
  const said = (says: string) => spoken({ says, asks: [], sets: [], lead: 'bill', table: null, cart: { lines: [{}], total: 184, minutes: null } } as unknown as Answer, []).text;
  assert.deepEqual([said('That works.'), said('Theek hai, ho gaya.')], ['That works. Your order is 184 rupees.', 'Theek hai, ho gaya. Total 184 rupaye hai.']);
  const now = { id: 't1', about: '', city: 'Pune', limits: { price: null, minutes: null, taste: null, diet: 'any' as const, avoid: [] }, kitchen: null, six: [], before: { lines: [] }, basket: { lines: [], arrives: '' } } as unknown as Parameters<typeof turnFrom>[3];
  assert.equal(turnFrom({ steps: [{ tool: 'preview_order', ok: true }], asks: [], orders: [], cart: { total: 184 } } as unknown as Answer, 'checkout', 'Here', now).steps[0]!.detail, 'preview_order: ₹184');
  // The day that a sentence has a hole after all, Genie asks instead of saying it. What somebody has typed may be repeated.
  const evidence = new Evidence();
  for (const [says, wrong] of [['It takes null minutes.', ['null']], ['Aapki limit undefined minute hai.', ['undefined']], ['It costs ₹NaN.', ['NaN']], ['I couldn\'t get to “null”. Please ask me that again.', []]] as const) assert.deepEqual(evidence.unproven(says, ''), wrong, says);
});
