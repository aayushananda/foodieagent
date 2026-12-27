import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { Commerce } from '../src/commerce.ts';
import type { SearchInput } from '../src/contract.ts';
import type { Provider } from '../src/genie/provider.ts';
import { authenticate } from '../src/identity.ts';
import { everything, planOf } from './plans.ts';
import { open } from './table-helpers.ts';

// "Under 300", "cheaper", "only veg", "but no dairy": after any search, a follow-up changes one thing and leaves the rest alone.
// A model hears each of them right here, and gives the whole new search. Nothing in the code may spoil it, or lose a limit.

type Search = SearchInput;
const searches: [string, Search][] = [
  ['biryani', { with: ['biryani'] }], ['paneer under 400', { with: ['paneer'], under_inr: 400 }], ['spicy chicken', { with: ['chicken'], min_spice: 3 }], ['south indian food', { cuisine: 'South Indian' }], ['dosa or vada pav', { with_any: ['dosa', 'vada pav'] }],
  ['the cheapest chinese dishes', { cuisine: 'Chinese', sort_by: 'total_inr' }], ['something without dairy', { exclude_allergens: ['dairy'] }], ['vegetarian food within 45 minutes', { veg_only: true, max_eta_minutes: 45 }], ['dosa under 40 minutes', { with: ['dosa'], ranges: { eta_minutes: { under: 40 } } }],
  ['jain food', { jain_only: true }], ['chicken rated above 4', { with: ['chicken'], ranges: { dish_rating: { over: 4 } } }], ['large vada pav', { with: ['vada pav', 'large'] }], ['paneer but no salad', { with: ['paneer'], without: ['salad'] }],
  ['fried rice between 150 and 300', { with: ['fried rice'], ranges: { total_inr: { at_least: 150, at_most: 300 } } }], ['mild chinese', { cuisine: 'Chinese', max_spice: 2 }], ['something from Dosa Express', { with: ['Dosa Express'] }], ['best rated biryani', { with: ['biryani'], sort_by: 'dish_rating', sort_order: 'desc' }],
];

/** The search with something added to its lists, or put in the place of what it had. */
const and = (s: Search, more: Search): Search => ({ ...s, ...more, ...(more.with && { with: [...new Set([...s.with ?? [], ...more.with])] }), ...(more.exclude_allergens && { exclude_allergens: [...new Set([...s.exclude_allergens ?? [], ...more.exclude_allergens])] }) });
const by = (sort_by: Search['sort_by'], sort_order: Search['sort_order'] = 'asc') => (s: Search): Search => ({ ...s, sort_by, sort_order });
const adds = (more: Search) => (s: Search) => and(s, more);
const without = (field: 'total_inr' | 'eta_minutes' | 'spice_level' | 'dish_rating') => ({ ranges, ...s }: Search): Search => {
  const { [field]: _gone, ...left } = ranges ?? {};
  const names = { total_inr: ['under_inr', 'max_price_inr'], eta_minutes: ['max_eta_minutes'], spice_level: ['min_spice', 'max_spice'], dish_rating: ['min_dish_rating'] }[field];
  return { ...Object.fromEntries(Object.entries(s).filter(([name]) => !names.includes(name))), ranges: left };
};
const price = (more: Search) => (s: Search) => ({ ...without('total_inr')(s), ...more });
const minutes = (max_eta_minutes: number) => (s: Search) => ({ ...without('eta_minutes')(s), max_eta_minutes });
const spice = (more: Search) => (s: Search) => ({ ...without('spice_level')(s), ...more });
const range = (more: Search['ranges']) => (s: Search): Search => ({ ...s, ranges: { ...s.ranges, ...more } });
const leaves = (word: string) => (s: Search): Search => ({ ...s, without: [...s.without ?? [], word] });

/** What they have asked for about the whole order. "Between 150 and 300" is up to 300 for all of it, and the 150 was about that dish. */
const holds = ({ exclude_allergens, under_inr, max_price_inr, max_eta_minutes, veg_only, jain_only, min_spice, max_spice, ranges: { total_inr = {}, eta_minutes } = {} }: Search): Search =>
  ({ exclude_allergens, under_inr, max_price_inr, max_eta_minutes, veg_only, jain_only, min_spice, max_spice, ranges: { total_inr: { at_most: total_inr.at_most, under: total_inr.under }, eta_minutes } });

/** What they say, the search it makes of the last one, and the limit that a model lifts for it. */
type FollowUp = [say: string, change: (s: Search) => Search, lifts?: string];
const followUps: FollowUp[] = [
  ...['cheaper', 'show me cheaper ones', 'anything cheaper?', 'sasta dikhao', 'a little cheaper', 'sabse sasta'].map((say): FollowUp => [say, by('total_inr')]),
  ['more expensive ones', by('total_inr', 'desc')], ['the most expensive one', by('total_inr', 'desc')], ['spicier', by('spice_level', 'desc')], ['the spiciest', by('spice_level', 'desc')], ['less spicy', by('spice_level')], ['kam teekha', by('spice_level')], ['faster', by('eta_minutes')],
  ['which is the quickest?', by('eta_minutes')], ['jaldi wala', by('eta_minutes')], ['the best rated ones', by('dish_rating', 'desc')], ['nearest first', by('distance_km')],
  ['under 300', price({ under_inr: 300 })], ['ok, under 300 then', price({ under_inr: 300 })], ['300 se kam', price({ under_inr: 300 })], ['up to 250', price({ max_price_inr: 250 })], ['250 tak', price({ max_price_inr: 250 })], ['make it 350 max', price({ max_price_inr: 350 })], ['any price is fine', price({}), 'any price'], ['no limit on price', price({}), 'any price'], ['mehenga bhi chalega', price({}), 'any price'], ['money is no problem', price({}), 'any price'],
  ['only veg', adds({ veg_only: true })], ['veg ones please', adds({ veg_only: true })], ['sirf veg', adds({ veg_only: true })], ['same but veg', adds({ veg_only: true })], ['I am vegetarian', adds({ veg_only: true })], ['jain', adds({ jain_only: true })],
  ['no nuts', adds({ exclude_allergens: ['peanut', 'tree_nut'] })], ["I'm allergic to nuts", adds({ exclude_allergens: ['peanut', 'tree_nut'] })], ['without gluten', adds({ exclude_allergens: ['gluten'] })], ['same thing without gluten', adds({ exclude_allergens: ['gluten'] })], ['but no dairy', adds({ exclude_allergens: ['dairy'] })], ['bina dairy ke', adds({ exclude_allergens: ['dairy'] })], ['mujhe dairy se allergy hai', adds({ exclude_allergens: ['dairy'] })],
  ['spicy ones', spice({ min_spice: 3 })], ['mild please', spice({ max_spice: 2 })], ['not spicy please', spice({ max_spice: 2 })], ['any spice is fine', spice({}), 'any spice'], ['it can be mild too', spice({}), 'any spice'],
  ['within 40 minutes', minutes(40)], ['30 min mein', minutes(30)], ['in half an hour', minutes(30)], ['no time limit', without('eta_minutes'), 'any minutes'], ['time does not matter', without('eta_minutes'), 'any minutes'], ["I'm in no hurry", without('eta_minutes'), 'any minutes'], ['the rating does not matter', without('dish_rating'), 'any rating'],
  ['rated above 4', s => range({ dish_rating: { over: 4 } })(without('dish_rating')(s))], ['with a rating of 4 or more', s => ({ ...without('dish_rating')(s), min_dish_rating: 4 })], ['within 5 km', range({ distance_km: { at_most: 5 } })], ['open at midnight', s => ({ ...s, open_at: '00:00' })],
  ['combo only', adds({ with: ['combo'] })], ['with paneer', adds({ with: ['paneer'] })], ['only from Dosa Express', adds({ with: ['Dosa Express'] })], ['not from Dosa Express', leaves('Dosa Express')], ['without noodles', leaves('noodles')],
  ['cheaper and without nuts', s => by('total_inr')(and(s, { exclude_allergens: ['peanut', 'tree_nut'] }))], ['under 300 and spicy', s => spice({ min_spice: 3 })(price({ under_inr: 300 })(s))], ['quick and under 300', s => by('eta_minutes')(price({ under_inr: 300 })(s))], ['cheaper but still spicy', s => by('total_inr')(spice({ min_spice: 3 })(s))],
  // A new wish leaves the old words behind. What they pay, how long they wait, how they eat, how spicy they like it and what they leave out stays.
  ['show me idli instead', s => ({ ...holds(s), with: ['idli'] })], ['actually, noodles', s => ({ ...holds(s), with: ['noodles'] })], ['what about dal?', s => ({ ...holds(s), with: ['dal'] })], ['ab kuch chinese dikhao', s => ({ ...holds(s), cuisine: 'Chinese' })],
];

/** Asks one half of the follow-ups, each after one of the searches, and says which answers differ from the exact search. `heard` is what the model gives back. */
async function wrongAfter(t: TestContext, half: number, heard: (change: (s: Search) => Search, before: Search) => Search, left: string[] = []) {
  let search: Search = {};
  let lifted: string | undefined;
  const provider: Provider = { label: 'Offline', propose: async () => structuredClone(planOf(search, lifted)) };
  const { app, ...h } = await open(t, { provider, profile: { city: 'Mumbai' } });
  const { principal } = (await authenticate(h.db, 'Bearer ' + h.web.cookie.split('=')[1]!, true))!;
  const shop = new Commerce(h.db, async () => new Date('2026-12-21T14:00:00Z'));
  const plain = (s: Search): Search => JSON.parse(JSON.stringify(s));
  const wrong: string[] = [];
  // Every follow-up comes after one of the searches, and every search has four or five turns.
  for (const [i, [say, change, lifts]] of followUps.entries()) {
    if (i % 2 !== half || left.includes(say)) continue;
    const [first, before] = searches[(i * 5 + 8) % searches.length]!;
    [search, lifted] = [before, undefined];
    const { answer: { limits, topic, kitchen, table } } = await app.ask(first, { fresh: true });
    const right = await everything(shop, principal.id, plain(change(before)));
    [search, lifted] = [plain(heard(change, before)), lifts];
    const { answer } = await app.ask(say, { limits, topic, kitchen, screenDishIds: table!.dishes.slice(0, 6).map(dish => dish.id) });
    const found = (answer.table?.dishes ?? []).filter(dish => right.has(dish.id)).length;
    if (!answer.table || found !== Math.min(30, right.size)) wrong.push(`${first}, and then ${say}: ${found} of ${right.size}. ${answer.says}`);
  }
  return wrong;
}

for (const half of [0, 1]) test(`a follow-up changes one thing about the last search, and leaves the rest alone (${half + 1} of 2)`, async t => {
  assert.deepEqual(await wrongAfter(t, half, (change, before) => change(before)), []);
});

for (const half of [0, 1]) test(`a model that gives back only the change does not lose the last search (${half + 1} of 2)`, async t => {
  // "Biryani", and then "cheaper": a model that says no more than "cheapest first" used to bring the cheapest dishes of the whole city.
  // "With paneer" is left out, because it names a food of its own.
  assert.deepEqual(await wrongAfter(t, half, change => change({}), ['with paneer']), []);
});

test('whoever leaves the last search behind does not get it back', async t => {
  const spicy = planOf({ min_spice: 3 });
  let plan = planOf({ with: ['biryani'] });
  const { app } = await open(t, { provider: { label: 'Offline', propose: async () => structuredClone(plan) }, profile: { city: 'Mumbai' } });
  for (const [say, topic] of [
    ['forget it, something spicy', {}], ['something spicy', {}], ['actually I want something spicy', {}], ['rehne do, kuch teekha dikhao', {}], ['show me all the spicy food', {}],
    ['kuch aur dikhao, teekha', {}], ['kuch aur teekha dikhao', { with: ['biryani'] }], ['something spicier', { with: ['biryani'] }], ['spicy ones', { with: ['biryani'] }], ['I want it spicy', { with: ['biryani'] }], ['spicy please', { with: ['biryani'] }],
  ] as const) {
    plan = planOf({ with: ['biryani'] });
    const { answer: { limits, topic: before, kitchen, table } } = await app.ask('biryani', { fresh: true });
    plan = spicy;
    const { answer } = await app.ask(say, { limits, topic: before, kitchen, screenDishIds: table!.dishes.slice(0, 6).map(dish => dish.id) });
    // "Spicier" sorts, and the others are a limit. Either way it is about the same dishes, or about all of them.
    const { sort_by: _by, sort_order: _order, ...left } = answer.topic;
    assert.deepEqual(left, topic, `${say}: ${answer.says}`);
    assert.ok(answer.table!.dishes.length, say);
  }
});
