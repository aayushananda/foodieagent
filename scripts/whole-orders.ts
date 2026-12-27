/**
 * Whole orders with the real model: 40 conversations of three to six messages. 15 keep a price and a time through other wishes, swaps and more
 * dishes, in 10 the name of a dish is the whole answer, 5 only say that somebody is hungry, 5 want what they always have, and 5 are in Hindi
 * letters or have their numbers in words. After every message, no open lid and nothing on the bill may break a limit that still holds.
 *
 *   node scripts/whole-orders.ts           all 40
 *   node scripts/whole-orders.ts names     one group: keeps, names, hungry, usual or hindi
 *   node scripts/whole-orders.ts more      40 others, that nobody had seen when Genie was repaired
 *   node scripts/whole-orders.ts last      40 more, after the second repair
 *   node scripts/whole-orders.ts final     16 more, after the third
 *   node scripts/whole-orders.ts newest    28 more, after the fourth
 *   KEPT=answers.jsonl node …              keeps the model's answers there, so that the same question is never paid for twice
 */
import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { loadServerConfig } from '../src/genie/config.ts';
import type { Proposal, Provider } from '../src/genie/provider.ts';
import { kindOf } from '../src/names.ts';
import { reasons } from '../web/src/table/lib/limits.ts';
import { dishFrom, limitsFrom, type TableDish } from '../web/src/twiggy/convert.ts';
import { nextOf, type State } from '../web/src/twiggy/state.ts';
import { harness } from '../test/genie-helpers.ts';
import { follow, page } from '../test/table-helpers.ts';
import { costOf, ledgerEnd, patiently, spentSince } from './patient.ts';
import { WebClient } from './web-client.ts';

type Follow = ReturnType<typeof follow>;
/** What the page shows after a message, with every dish whose lid is open. */
type Now = Awaited<ReturnType<Follow['say']>> & { dishes: TableDish[]; open: TableDish[] };
/** What they have asked for so far. `under` is a price that has to be lower, and `upTo` one that may be the same. */
type Holds = { under?: number; upTo?: number; minutes?: number; veg?: true; jain?: true; meatless?: true; avoid?: string; hot?: true; mild?: true };
type Wrong = (string | false | null | undefined)[];
type Ctx = { now: Now; was: Now; all: Now[] };
/** What they say, how what holds changes with it, and what is wrong with where it leads. */
type Step = { say: string | ((was: Now) => string); then?: (holds: Holds) => Holds; check: (ctx: Ctx, holds: Holds) => Wrong };
type Talk = { group: 'keeps' | 'names' | 'hungry' | 'usual' | 'hindi'; city: string; diet?: string; allergens?: string[]; orders?: [dish: string, quantity: number, cancelled?: true][]; steps: Step[] };

const bill = (now: Now) => now.cart.lines.map(line => `${line.quantity} ${line.dish.name}`).join(', ');
const count = (now: Now) => now.cart.lines.reduce((sum, line) => sum + line.quantity, 0);
const price = ({ under = Infinity, upTo = Infinity }: Holds) => Math.min(under, upTo);
const over = (amount: number, holds: Holds) => amount > (holds.upTo ?? Infinity) || amount >= (holds.under ?? Infinity);
const breaks = (d: TableDish, holds: Holds, dessert = d.cuisine === 'Desserts') => [
  over(d.price, holds) && `costs ₹${d.price}`, d.minutes > (holds.minutes ?? Infinity) && `takes ${d.minutes} minutes`, (holds.veg || holds.jain) && d.mark !== 'veg' && 'is not veg', holds.jain && !d.jain && 'is not Jain', holds.meatless && d.mark === 'nonveg' && 'has meat',
  holds.avoid && d.allergens.includes(holds.avoid) && `has ${holds.avoid}`, holds.hot && !dessert && d.spice < 3 && 'is not spicy', holds.mild && d.spice > 2 && 'is spicy'].filter(Boolean);
/** Nothing that they could order now breaks a limit, neither by itself nor next to what is on the order. With the order, its limits are over. */
const kept = ({ now, was }: Ctx, holds: Holds): Wrong => now.orders.length > was.orders.length ? [] : [
  ...now.open.map(d => { const why = breaks(d, holds); return why.length > 0 && `${d.name} is open and ${why.join(' and ')}`; }),
  ...now.cart.lines.map(line => { const why = breaks(dishFrom(line.dish), { ...holds, under: undefined, upTo: undefined }); return why.length > 0 && `${line.dish.name} is on the order and ${why.join(' and ')}`; }),
  now.cart.lines.length > 0 && over(now.cart.total, holds) && `the order costs ₹${now.cart.total}`,
  /went wrong|not sure what you mean|theek se samjha nahi/.test(now.says) && 'Genie did not understand',
];
const both = (...checks: Step['check'][]): Step['check'] => (ctx, holds) => checks.flatMap(check => check(ctx, holds));
/** Dishes like these, or the reason why there are none and the closest ones. */
const nobody = (now: Now) => /No (?:open )?kitchen in|kisi khule kitchen mein/.test(now.says);
const shows = (fits: (d: TableDish) => unknown = () => true): Step['check'] => ({ now }) => ((nobody(now) || /doesn't say which dishes are|That's everything that fits/.test(now.says)) && !now.open.some(d => !fits(d)) ? [] : [!now.table && 'no dishes', !now.dishes.length && 'an empty table', now.open.length ? !now.open.every(fits) && `${now.open.find(d => !fits(d))!.name} is something else`
  : !/₹|minute|limit|spicy|teekh|vegetarian|Jain|avoid|closed|brings your order/.test(now.says) && 'nothing says why no lid is open']);
const refused = ({ now, was }: Ctx, holds: Holds): Wrong => {
  const said = /(?:which is |se )₹([\d,]+) (?:over|zyada)/.exec(now.says), total = /₹([\d,]+)(?:, which| hoga)/.exec(now.says);
  const wrongBy = said && total && Number(total[1]!.replaceAll(',', '')) - price(holds) !== Number(said[1]!.replaceAll(',', ''));
  return [bill(now) !== bill(was) && 'the order has changed', !/over your limit|limit se|more than your limit|isn't|pay less|kam chahiye|nahi hai|Shall I empty|khaali/.test(now.says) && `no reason: ${now.says}`, wrongBy && 'the rupees over are wrong'];
};
/** Four of the first set ask for food that no kitchen in their city has open. Then Genie has to say so, and there is nothing to add or to swap. */
const without = ({ now, was }: Ctx): boolean => !was.dishes.length && !was.cart.lines.length && (nobody(now) || /no dishes in front|koi dish nahi/.test(now.says));
/** This dish is on the order now. When it can't be, Genie says what is in the way, or asks about the other kitchen. */
const adds = (which: (was: Now) => TableDish | undefined, quantity = 1): Step['check'] => (ctx, holds) => {
  const { now, was } = ctx, dish = which(was);
  if (!dish) return [!without(ctx) && 'there was no such dish to add'];
  const [line] = now.cart.lines.filter(line => line.dish.id === dish.id);
  const had = was.cart.lines.find(line => line.dish.id === dish.id)?.quantity ?? 0;
  if (line) return [line.quantity !== had + quantity && `it should be ${had + quantity} of them`, now.lead !== 'bill' && 'the bill is not open'];
  const possible = was.open.some(d => d.id === dish.id) && (!was.cart.lines.length || was.cart.kitchen === dish.kitchen) && !over(was.cart.total + dish.price * quantity, holds);
  return possible ? [`${dish.name} is not on the order: ${now.says}`] : refused(ctx, holds);
};
const place = (n: number) => (was: Now) => was.dishes[n - 1];
const least = (by: 'price' | 'minutes') => (was: Now) => { const n = Math.min(...was.open.map(d => d[by])); const same = was.open.filter(d => d[by] === n); return same.length === 1 ? same[0] : undefined; };
/** The least of something, or a question between those that are the same. */
const addsLeast = (by: 'price' | 'minutes'): Step['check'] => (ctx, holds) => {
  if (least(by)(ctx.was)) return adds(least(by))(ctx, holds);
  const n = Math.min(...ctx.was.open.map(d => d[by])), same = ctx.was.open.filter(d => d[by] === n);
  return ctx.now.cart.lines.some(line => same.some(d => d.id === line.dish.id)) ? [] : [!ctx.now.says.includes('?') && 'several are the same, and it neither asks nor adds one'];
};
/** A swap shows what could come in its place, or puts it there. The rest of the order stays. */
const swaps = (fits: (d: TableDish, old: TableDish) => boolean): Step['check'] => ctx => {
  const { now, was } = ctx, last = was.cart.lines.at(-1);
  if (!last) return [!without(ctx) && 'nothing was on the order that could be swapped'];
  const old = dishFrom(last.dish);
  const changed = now.cart.lines.find(line => !was.cart.lines.some(other => other.dish.id === line.dish.id));
  if (changed) return [!fits(dishFrom(changed.dish), old) && `${changed.dish.name} is not what they asked for`, count(now) !== count(was) && 'there is more on the order now'];
  return [bill(now) !== bill(was) && 'the order has changed', now.table ? !now.open.every(d => fits(d, old)) && `${now.open.find(d => !fits(d, old))!.name} is not what they asked for` : !/Nothing like that|isn't spicy at all|aisa kuch nahi/.test(now.says) && `no dishes: ${now.says}`];
};
/** So many of what is on the order, or how much too much that would be. */
const number = (n: (had: number) => number): Step['check'] => (ctx, holds) => {
  const { now, was } = ctx, [line] = was.cart.lines, want = n(line?.quantity ?? 0);
  if (!line) return [!now.says && 'silence'];
  const total = was.cart.total + line.dish.price * (want - line.quantity);
  return over(total, holds) ? [...refused(ctx, holds), !now.asks.includes('Add anyway') && 'no button to add it anyway'] : [now.cart.lines.find(l => l.dish.id === line.dish.id)?.quantity !== want && `it should be ${want}: ${now.says}`];
};
/** An answer, and no brush-off. */
const sensible: Step['check'] = ({ now }) => [(!now.says || /can only help with food|can't help with that|not sure what|no dishes in front|sirf khaane aur orders/.test(now.says)) && `that is no answer: ${now.says}`];
const tells = (words: RegExp): Step['check'] => ({ now }) => [!words.test(now.says) && `it should say ${words.source}: ${now.says}`];
/** "Cool" and "thanks" change nothing, and a question that is still open stays open. */
const nod: Step['check'] = both(sensible, ({ now, was }) => [bill(now) !== bill(was) && now.orders.length === was.orders.length && 'the order has changed', was.asks.length > 1 && !now.asks.length && !now.orders.length && 'the question is gone']);
/** The total of the order, to the rupee. Without an order there is only the question that is still open. */
const total: Step['check'] = (ctx, holds) => ctx.now.cart.lines.length ? [!ctx.now.says.replaceAll(',', '').includes(`₹${ctx.now.cart.total}`) && `it should say ₹${ctx.now.cart.total}: ${ctx.now.says}`] : sensible(ctx, holds);
const minutes = tells(/\d+ min|\d+:\d\d|[Ww]hich/);
/** The same wish, and none of the dishes that they have seen. */
const others = (fits?: (d: TableDish) => unknown): Step['check'] => (ctx, holds) => [...shows(fits)(ctx, holds), ctx.now.dishes.some(d => ctx.was.dishes.some(old => old.id === d.id)) && 'the same dishes again'];
/** Dishes that beat every one of these, or a word that there are none. */
const quicker: Step['check'] = ({ now, was }) => [now.table ? !now.open.every(d => d.minutes < Math.min(...was.dishes.map(d => d.minutes))) && 'some of them are no quicker' : !/quick|jaldi|\d+ min/.test(now.says) && `it says nothing about the time: ${now.says}`];
const quickest: Step['check'] = ({ now, was }) => { const n = Math.min(...was.dishes.map(d => d.minutes)); return [!now.says.includes(String(n)) && !(now.table && now.dishes[0]!.minutes <= n) && `the quickest takes ${n} minutes: ${now.says}`]; };
/** The cheapest one lands on the order, or stands first. */
const cheapest: Step['check'] = (ctx, holds) => ctx.now.cart.lines.length > ctx.was.cart.lines.length || !ctx.now.table ? addsLeast('price')(ctx, holds) : [ctx.now.dishes[0]!.price > Math.min(...ctx.was.dishes.map(d => d.price)) && 'the first one is not the cheapest'];
const oneMore: Step['check'] = (ctx, holds) => ctx.was.cart.lines.length ? number(had => had + 1)(ctx, holds) : sensible(ctx, holds);
const orders = (n: number): Step['check'] => ({ now }) => [now.orders.filter(order => order.status !== 'CANCELLED').length !== n && `${now.orders.length} orders instead of ${n}`];
const asksTaste: Step['check'] = ({ now }) => [now.asks.length !== 3 && `${now.asks.length} buttons instead of three`, !now.says.endsWith('?') && 'it asks nothing', now.cart.lines.length > 0 && 'something is on the order'];
const kind = (d: TableDish) => kindOf(d.name);
const like = (name: RegExp) => (d: TableDish) => name.test(d.name);
/** Every dish of that kind on the table. One is taken, and several are asked about, with price and time. */
const named = (which: (was: Now) => TableDish, quantity = 1): Step['check'] => (ctx, holds) => {
  const { now, was } = ctx, dish = which(was);
  const all = was.dishes.filter(d => kind(d) === kind(dish)), free = all.filter(d => was.open.includes(d) && !over(d.price * quantity, holds));
  const fit = free.length ? free : all;
  if (fit.length === 1) return adds(() => fit[0], quantity)(ctx, holds);
  return [count(now) > 0 && 'several fit, so it has to ask', !fit.every(d => now.says.includes('₹' + d.price) && now.says.includes(String(d.minutes))) && `it should ask between ${fit.length}, with price and time: ${now.says}`, now.asks.length !== fit.length && fit.length <= 4 && 'there should be a button for each'];
};
const yes: Step = { say: 'yes', check: ({ now, was }) => [now.orders.length !== was.orders.length + 1 && `nothing was ordered: ${now.says}`] };
const cool = ({ hot: _hot, ...rest }: Holds): Holds => rest;
const lower = (name: string) => kindOf(name).toLowerCase();

const talks: Talk[] = [
  // A price and a time that stay.
  { group: 'keeps', city: 'Mumbai', steps: [
    { say: 'I want something spicy below 350 rupees, and it should be here within 40 minutes', then: () => ({ under: 350, minutes: 40, hot: true }), check: shows() },
    { say: 'do you have biryani like that?', check: shows(like(/Biryani|Rice/)) }, { say: 'ok, the first one', check: adds(place(1)) }, { say: 'and what could I have with it?', check: shows() }] },
  { group: 'keeps', city: 'Delhi', steps: [
    { say: 'veg food under 250 please, half an hour at most', then: () => ({ under: 250, minutes: 30, veg: true }), check: shows() },
    { say: 'show me south indian instead', check: shows(d => d.cuisine === 'South Indian') }, { say: 'add the quickest one', check: addsLeast('minutes') }, { say: 'swap that for something cheaper', check: swaps((d, old) => d.price < old.price) }] },
  { group: 'keeps', city: 'Bengaluru', steps: [
    { say: "I've got 400 rupees and 35 minutes, what can I get?", then: () => ({ upTo: 400, minutes: 35 }), check: shows() }, { say: 'only chinese please', check: shows(d => d.cuisine === 'Chinese') },
    { say: 'I will take the second one', check: adds(place(2)) }, { say: 'make that three', check: number(() => 3) }] },
  { group: 'keeps', city: 'Hyderabad', steps: [
    { say: 'dinner for less than ₹300 in 45 minutes, and no dairy', then: () => ({ under: 300, minutes: 45, avoid: 'dairy' }), check: shows() }, { say: 'got anything with rice?', check: shows() },
    { say: 'give me the cheapest of these', check: addsLeast('price') }, { say: 'change it to something milder', check: swaps((d, old) => d.spice < old.spice) }] },
  { group: 'keeps', city: 'Chennai', steps: [
    { say: 'mild food up to 200, delivered in 40 min', then: () => ({ upTo: 200, minutes: 40, mild: true }), check: shows() }, { say: 'show me other dishes', check: shows() }, { say: 'the first one please', check: adds(place(1)) },
    { say: 'what else from this kitchen goes with it?', check: shows() }] },
  { group: 'keeps', city: 'Pune', steps: [
    { say: 'kuch teekha chahiye 250 ke andar, 40 minute mein aa jaye', then: () => ({ upTo: 250, minutes: 40, hot: true }), check: shows() }, { say: 'chicken mein kya hai?', check: shows() },
    { say: 'pehla wala de do', check: adds(place(1)) }, { say: 'iski jagah kuch kam teekha de do', then: cool, check: swaps((d, old) => d.spice < old.spice) }] },
  { group: 'keeps', city: 'Delhi', steps: [
    { say: "I'm jain and my budget is 300", then: () => ({ upTo: 300, jain: true }), check: shows() }, { say: 'something sweet would be nice', check: shows(d => d.cuisine === 'Desserts') },
    { say: 'the first one, please', check: adds(place(1)) }, { say: 'make it 4', check: number(() => 4) }] },
  { group: 'keeps', city: 'Mumbai', steps: [
    { say: 'chicken under 400 within 45 minutes', then: () => ({ under: 400, minutes: 45 }), check: shows() }, { say: 'show me the less spicy ones', check: shows() }, { say: 'first one', check: adds(place(1)) },
    { say: 'can you swap this for something that gets here sooner?', check: swaps((d, old) => d.minutes < old.minutes) }] },
  { group: 'keeps', city: 'Bengaluru', steps: [
    { say: 'show me dosas under 250', then: () => ({ under: 250 }), check: shows(like(/Dosa/)) }, { say: 'how about idli', check: shows(like(/Idli/)) }, { say: 'add the first', check: adds(place(1)) },
    { say: 'add one more of those', check: number(had => had + 1) }, { say: 'and something sweet', check: shows(d => d.cuisine === 'Desserts') }] },
  { group: 'keeps', city: 'Hyderabad', steps: [
    { say: 'peanut allergy here. I want spicy food under 350, say within 30 minutes', then: () => ({ under: 350, minutes: 30, hot: true, avoid: 'peanut' }), check: shows() }, { say: 'any north indian?', check: shows(d => d.cuisine === 'North Indian') },
    { say: 'okay, the first one', check: adds(place(1)) }, { say: 'replace it with something not so spicy', then: cool, check: swaps((d, old) => d.spice < old.spice) }] },
  { group: 'keeps', city: 'Chennai', steps: [
    { say: 'something sweet for under 180', then: () => ({ under: 180 }), check: shows(d => d.cuisine === 'Desserts') }, { say: 'anything quicker than these?', check: quicker },
    { say: 'the second one', check: adds(place(2)) }, { say: 'double it', check: number(had => had * 2) }] },
  { group: 'keeps', city: 'Pune', steps: [
    { say: 'we are two vegetarians, no more than 600 for all of it and 45 minutes max', then: () => ({ upTo: 600, minutes: 45, veg: true }), check: shows() }, { say: "let's see north indian", check: shows(d => d.cuisine === 'North Indian') },
    { say: 'add the first one', check: adds(place(1)) }, { say: 'one more of that', check: number(had => had + 1) }, { say: 'what else could we have?', check: shows() }] },
  { group: 'keeps', city: 'Delhi', steps: [
    { say: 'street food, 200 rupees max', then: () => ({ upTo: 200 }), check: shows(d => d.cuisine === 'Street Food') }, { say: 'is there any pav bhaji?', check: shows(like(/Pav Bhaji/)) }, { say: 'the cheapest one, add it', check: addsLeast('price') },
    { say: 'make it 5', check: number(() => 5) }, { say: 'okay, show me something smaller for the rest of my money', check: shows() }] },
  { group: 'keeps', city: 'Mumbai', steps: [
    { say: 'under 300 and here in 35 minutes please, I eat eggs but no meat', then: () => ({ under: 300, minutes: 35, meatless: true }), check: shows() }, { say: 'paneer?', check: shows(like(/Paneer/)) },
    { say: 'add number two', check: adds(place(2)) }, { say: 'I changed my mind, swap it for something without dairy', then: holds => ({ ...holds, avoid: undefined }), check: swaps(d => !d.allergens.includes('dairy')) }] },
  { group: 'keeps', city: 'Bengaluru', steps: [
    { say: 'something light under 350', then: () => ({ under: 350 }), check: shows() }, { say: 'spicy, within 40 minutes', then: holds => ({ ...holds, minutes: 40, hot: true }), check: shows() }, { say: 'number 2 looks fine, add it', check: adds(place(2)) },
    { say: 'show me more dishes from there', check: shows() }] },

  // The name of a dish, and nothing else.
  { group: 'names', city: 'Mumbai', steps: [{ say: 'what can I eat for less than 300?', then: () => ({ under: 300 }), check: shows() }, { say: was => 'the ' + lower(was.dishes[2]!.name), check: named(was => was.dishes[2]!) }, { say: 'what is my total?', check: total }] },
  { group: 'names', city: 'Delhi', steps: [{ say: 'something spicy under 400, in 45 minutes', then: () => ({ under: 400, minutes: 45, hot: true }), check: shows() }, { say: was => lower(was.dishes[0]!.name), check: named(was => was.dishes[0]!) }, { say: 'thanks', check: nod }] },
  { group: 'names', city: 'Bengaluru', steps: [{ say: 'veg dishes up to 250', then: () => ({ upTo: 250, veg: true }), check: shows() }, { say: was => lower(was.dishes[3]!.name) + ' please', check: named(was => was.dishes[3]!) }, { say: 'how long will it take?', check: minutes }] },
  { group: 'names', city: 'Hyderabad', steps: [{ say: 'quick food, 30 minutes at most', then: () => ({ minutes: 30 }), check: shows() }, { say: was => `um, the ${lower(was.dishes[1]!.name)}`, check: named(was => was.dishes[1]!) }, { say: 'add another one', check: oneMore }] },
  { group: 'names', city: 'Chennai', steps: [{ say: 'dairy free food under 350', then: () => ({ under: 350, avoid: 'dairy' }), check: shows() }, { say: was => `${was.dishes[4]!.name}`, check: adds(place(5)) }, { say: 'what goes with this?', check: shows() }] },
  { group: 'names', city: 'Pune', steps: [{ say: '300 ke andar kuch accha dikhao', then: () => ({ upTo: 300 }), check: shows() }, { say: was => lower(was.dishes[1]!.name), check: named(was => was.dishes[1]!) }, { say: 'bill kitna hua?', check: total }] },
  { group: 'names', city: 'Mumbai', steps: [{ say: 'spicy veg food within 40 minutes', then: () => ({ minutes: 40, veg: true, hot: true }), check: shows() }, { say: was => `two ${lower(was.dishes[2]!.name)}`, check: named(was => was.dishes[2]!, 2) }, { say: 'is it on my order?', check: tells(/order|bill|Which/) }] },
  // Not one of these is on the table, so Genie has to look for it within the limits.
  { group: 'names', city: 'Delhi', steps: [{ say: 'south indian food under 200', then: () => ({ under: 200 }), check: shows(d => d.cuisine === 'South Indian') }, { say: 'chole bhature', check: shows(like(/Chole Bhature/)) }, { say: 'the cheapest one, please add it', check: addsLeast('price') }] },
  { group: 'names', city: 'Hyderabad', steps: [{ say: 'desserts up to 220', then: () => ({ upTo: 220 }), check: shows(d => d.cuisine === 'Desserts') }, { say: was => `I'll have the ${lower(was.dishes[0]!.name)}`, check: named(was => was.dishes[0]!) }, { say: 'show me something spicy as well', then: holds => ({ ...holds, hot: true }), check: ({ now }) => [!now.table && 'no dishes'] }] },
  { group: 'names', city: 'Chennai', steps: [{ say: 'chinese within 50 minutes and under 300', then: () => ({ under: 300, minutes: 50 }), check: shows(d => d.cuisine === 'Chinese') }, { say: was => `${lower(was.dishes[5]?.name ?? was.dishes.at(-1)!.name)} from ${(was.dishes[5] ?? was.dishes.at(-1)!).kitchen}`, check: (ctx, holds) => { const dish = ctx.was.dishes[5] ?? ctx.was.dishes.at(-1)!; const same = ctx.was.dishes.filter(d => kind(d) === kind(dish) && d.kitchen === dish.kitchen); return same.length === 1 ? adds(() => dish)(ctx, holds) : [count(ctx.now) > 0 && !same.some(d => ctx.now.cart.lines[0]!.dish.id === d.id) && 'another dish is on the order']; } }, { say: 'perfect', check: nod }] },

  // Hungry, and no more than that.
  { group: 'hungry', city: 'Mumbai', steps: [{ say: "I haven't eaten all day, get me something", check: asksTaste }, { say: 'the first one sounds good', check: shows() }, { say: 'add the third dish', check: adds(place(3)) }] },
  { group: 'hungry', city: 'Delhi', orders: [['D0412', 1]], steps: [{ say: 'can you sort out dinner for me', check: asksTaste }, { say: 'something spicy', then: () => ({ hot: true }), check: shows() }, { say: was => 'the ' + lower(was.dishes[0]!.name), check: named(was => was.dishes[0]!) }] },
  { group: 'hungry', city: 'Bengaluru', steps: [{ say: 'yaar bahut zor ki bhookh lagi hai, kuch mangwa do', check: asksTaste }, { say: 'kuch bhi chalega', check: shows() }, { say: 'pehla wala', check: adds(place(1)) }] },
  { group: 'hungry', city: 'Hyderabad', steps: [{ say: 'what a day. feed me!', check: asksTaste }, { say: 'number two', check: shows() }, { say: 'under 250 please', then: () => ({ under: 250 }), check: shows() }, { say: 'the first one', check: adds(place(1)) }] },
  { group: 'hungry', city: 'Chennai', steps: [{ say: 'we need some food here, please order something for us', check: asksTaste }, { say: "I don't mind, you pick", check: shows() }, { say: 'fine, the second one', check: adds(place(2)) }] },

  // What they always have.
  { group: 'usual', city: 'Pune', orders: [['D1301', 1], ['D0412', 1], ['D1301', 1]], steps: [{ say: 'just get me the usual', check: ({ now }) => [bill(now) !== '1 Chicken Kathi Roll' && `the order is ${bill(now) || 'empty'}`, !/usual/.test(now.says) && 'it does not say that this is the usual'] }, { say: 'two of them today', check: number(() => 2) }, { ...yes }] },
  { group: 'usual', city: 'Pune', orders: [['D1301', 1], ['D0412', 2]], steps: [{ say: 'I would like the same as last time', check: ({ now }) => [bill(now) !== '2 Kadai Paneer (Special)' && `the order is ${bill(now) || 'empty'}`] }, { say: 'take one off', check: number(() => 1) }, { say: 'and what goes with it?', check: shows() }] },
  { group: 'usual', city: 'Mumbai', steps: [{ say: 'my usual order please', check: both(asksTaste, ({ now }) => [!/haven't ordered/.test(now.says) && 'it does not say that there is none']) }, { say: 'spicy', then: () => ({ hot: true }), check: shows() }, { say: 'the first', check: adds(place(1)) }] },
  { group: 'usual', city: 'Pune', orders: [['D1301', 1], ['D1301', 1], ['D0412', 1, true]], steps: [{ say: 'I only want to spend 100 today', then: () => ({ upTo: 100 }), check: sensible }, { say: 'hmm, bring me what I normally get', check: (ctx, holds) => [...refused(ctx, holds), !/Chicken Kathi Roll/.test(ctx.now.says) && 'it is not the roll'] }, { say: 'add it anyway', then: ({ upTo: _upTo, ...rest }) => rest, check: ({ now }) => [bill(now) !== '1 Chicken Kathi Roll' && `the order is ${bill(now) || 'empty'}`] }, { ...yes }] },
  { group: 'usual', city: 'Pune', orders: [['D1301', 1], ['D0412', 1]], steps: [{ say: 'wahi mangwa do jo pichhli baar mangwaya tha', check: ({ now }) => [bill(now) !== '1 Kadai Paneer (Special)' && `the order is ${bill(now) || 'empty'}`] }, { say: 'ek aur kar do', check: number(had => had + 1) }, { say: 'haan', check: yes.check }] },

  // Hindi letters, and numbers in words.
  { group: 'hindi', city: 'Pune', steps: [{ say: 'तीन सौ रुपये के अंदर कुछ तीखा दिखाओ', then: () => ({ upTo: 300, hot: true }), check: shows() }, { say: 'पहला वाला डाल दो', check: adds(place(1)) }, { say: 'इसकी जगह कुछ कम तीखा', then: cool, check: swaps((d, old) => d.spice < old.spice) }] },
  { group: 'hindi', city: 'Hyderabad', steps: [{ say: 'dhai sau ke andar biryani milegi?', then: () => ({ upTo: 250 }), check: shows(like(/Biryani/)) }, { say: 'sabse jaldi wali add karo', check: addsLeast('minutes') }, { say: 'ek aur', check: number(had => had + 1) }] },
  { group: 'hindi', city: 'Mumbai', steps: [{ say: 'मुझे मूंगफली से एलर्जी है। दो सौ तक कुछ मीठा चाहिए', then: () => ({ upTo: 200, avoid: 'peanut' }), check: shows(d => d.cuisine === 'Desserts') }, { say: 'दूसरा वाला', check: adds(place(2)) }, { say: 'हाँ, लेकिन पहले बिल दिखाओ', check: orders(0) }, { say: 'जी हाँ', check: ({ now }) => [now.orders.length > 1 && 'ordered twice'] }] },
  { group: 'hindi', city: 'Delhi', steps: [{ say: 'aadhe ghante mein teen sau ke andar kuch veg chahiye', then: () => ({ upTo: 300, minutes: 30, veg: true }), check: shows() }, { say: 'paneer hai?', check: shows() }, { say: 'pehla wala do plate', check: adds(place(1), 2) }] },
  { group: 'hindi', city: 'Bengaluru', steps: [{ say: 'शाकाहारी खाना चार सौ तक, चालीस मिनट में', then: () => ({ upTo: 400, minutes: 40, veg: true }), check: shows() }, { say: 'चाइनीज़ दिखाओ', check: shows(d => d.cuisine === 'Chinese') }, { say: 'सबसे सस्ता वाला दे दो', check: addsLeast('price') }, { say: 'रुको', check: orders(0) }] },
];

/** Forty others, that nobody had seen when Genie was repaired after the first ones. */
const more: Talk[] = [
  { group: 'keeps', city: 'Mumbai', steps: [
    { say: 'looking for a meal under 320 that can reach me in 45 minutes', then: () => ({ under: 320, minutes: 45 }), check: shows() }, { say: 'preferably south indian', check: shows(d => d.cuisine === 'South Indian') }, { say: 'I will go with the first', check: adds(place(1)) },
    { say: 'hmm, change that to something with less spice', check: swaps((d, old) => d.spice < old.spice) }] },
  { group: 'keeps', city: 'Delhi', steps: [
    { say: 'only veg, not above 280, and I can wait 40 minutes', then: () => ({ upTo: 280, minutes: 40, veg: true }), check: shows() }, { say: 'do they have north indian food', check: shows(d => d.cuisine === 'North Indian') }, { say: 'the fastest of them, please add', check: addsLeast('minutes') },
    { say: 'I need three of those', check: number(() => 3) }] },
  { group: 'keeps', city: 'Bengaluru', steps: [
    { say: 'chilli hot food for 300 or less', then: () => ({ upTo: 300, hot: true }), check: shows() }, { say: 'make that chinese', check: shows(d => d.cuisine === 'Chinese') }, { say: 'second one for me', check: adds(place(2)) }, { say: 'what can I have next to it?', check: shows() }, { say: 'okay, and a dessert?', check: shows(d => d.cuisine === 'Desserts') }] },
  { group: 'keeps', city: 'Hyderabad', steps: [
    { say: 'please keep it below 290. what biryani is there?', then: () => ({ under: 290 }), check: shows(like(/Biryani/)) }, { say: 'and which ones are here in half an hour?', then: holds => ({ ...holds, minutes: 30 }), check: sensible },
    { say: 'put the first one on my order', check: adds(place(1)) }, { say: 'swap this one with an egg biryani', check: swaps(like(/Egg Biryani/)) }] },
  { group: 'keeps', city: 'Chennai', steps: [
    { say: 'no gluten for me, I want to spend up to 350', then: () => ({ upTo: 350, avoid: 'gluten' }), check: shows() }, { say: 'seafood please', check: shows(d => d.cuisine === 'Seafood') }, { say: 'add the least expensive one', check: addsLeast('price') }, { say: 'and now something with rice', check: shows() }] },
  { group: 'keeps', city: 'Pune', steps: [
    { say: 'do sau assi tak ka veg khana dikhao, 45 minute mein', then: () => ({ upTo: 280, minutes: 45, veg: true }), check: shows() }, { say: 'chinese mein?', check: shows(d => d.cuisine === 'Chinese') }, { say: 'teesra wala chahiye', check: adds(place(3)) }, { say: 'isko hata kar kuch aur sasta de do', check: swaps((d, old) => d.price < old.price) }] },
  { group: 'keeps', city: 'Mumbai', steps: [
    { say: 'I follow a jain diet. anything for 300 max?', then: () => ({ upTo: 300, jain: true }), check: shows() }, { say: 'could it be here in 40 minutes?', then: holds => ({ ...holds, minutes: 40 }), check: sensible }, { say: 'the first dish then', check: adds(place(1)) }, { say: 'one extra please', check: number(had => had + 1) }] },
  { group: 'keeps', city: 'Delhi', steps: [
    { say: 'chicken for less than 350, 50 minutes at the most', then: () => ({ under: 350, minutes: 50 }), check: shows() }, { say: 'a bit milder?', check: shows() }, { say: 'fine, number one', check: adds(place(1)) }, { say: 'replace it with something that arrives earlier', check: swaps((d, old) => d.minutes < old.minutes) }] },
  { group: 'keeps', city: 'Bengaluru', steps: [
    { say: 'show sweets below 160', then: () => ({ under: 160 }), check: shows(d => d.cuisine === 'Desserts') }, { say: 'the ones without peanut', then: holds => ({ ...holds, avoid: 'peanut' }), check: shows() }, { say: 'second', check: adds(place(2)) }, { say: 'triple it', check: number(had => had * 3) }] },
  { group: 'keeps', city: 'Hyderabad', steps: [
    { say: "I'm on a budget of 250 and I love spicy food", then: () => ({ upTo: 250, hot: true }), check: shows() }, { say: 'within 45 minutes though', then: holds => ({ ...holds, minutes: 45 }), check: shows() }, { say: 'take the one that comes first', check: addsLeast('minutes') }, { say: 'could you exchange it for something mild', then: cool, check: swaps((d, old) => d.spice < old.spice) }] },
  { group: 'keeps', city: 'Chennai', steps: [
    { say: 'healthy food that costs under 400', then: () => ({ under: 400 }), check: shows(d => d.cuisine === 'Healthy') }, { say: 'show me the quickest of these', check: quickest }, { say: 'add the second one', check: adds(place(2)) }, { say: 'remove it, I would rather have a dosa', check: ({ now }) => [now.open.length > 0 && !now.open.every(like(/Dosa/)) && 'no dosas'] }] },
  { group: 'keeps', city: 'Pune', steps: [
    { say: 'party of four, 1000 rupees in total, veg please', then: () => ({ upTo: 1000, veg: true }), check: shows() }, { say: 'start with chinese dishes', check: shows(d => d.cuisine === 'Chinese') }, { say: 'the first', check: ({ now }) => [!now.cart.lines.length && `nothing on the order: ${now.says}`] }, { say: 'what else could go with that', check: shows() }] },
  { group: 'keeps', city: 'Mumbai', steps: [
    { say: 'something spicy, 260 rupees or under, no dairy', then: () => ({ upTo: 260, hot: true, avoid: 'dairy' }), check: shows() }, { say: 'more options please', check: others() }, { say: 'ok the first one on this list', check: adds(place(1)) }, { say: 'change it to 2 plates', check: number(() => 2) }] },
  { group: 'keeps', city: 'Delhi', steps: [
    { say: 'snacks for me, nothing that costs more than 150', then: () => ({ upTo: 150 }), check: shows(d => d.cuisine === 'Street Food') }, { say: 'the spicy ones', then: holds => ({ ...holds, hot: true }), check: shows() }, { say: 'first', check: adds(place(1)) }, { say: "that's too hot after all, give me a milder one instead", then: cool, check: swaps((d, old) => d.spice < old.spice) }] },
  { group: 'keeps', city: 'Bengaluru', steps: [
    { say: '35 minutes, 400 rupees, vegetarian. go', then: () => ({ upTo: 400, minutes: 35, veg: true }), check: shows() }, { say: 'paneer would be great', check: shows(like(/Paneer/)) }, { say: 'add the first of them', check: adds(place(1)) }, { say: 'also some dosa', check: shows(like(/Dosa/)) }] },

  { group: 'names', city: 'Delhi', steps: [{ say: 'what is there for under 260?', then: () => ({ under: 260 }), check: shows() }, { say: was => `${lower(was.dishes[1]!.name)}, please`, check: named(was => was.dishes[1]!) }, { say: 'is that vegetarian?', check: tells(/veg|meat/) }] },
  { group: 'names', city: 'Mumbai', steps: [{ say: 'I fancy biryani below 300', then: () => ({ under: 300 }), check: shows(like(/Biryani/)) }, { say: was => 'The ' + kindOf(was.dishes[0]!.name), check: named(was => was.dishes[0]!) }, { say: 'how much is that altogether?', check: total }] },
  { group: 'names', city: 'Bengaluru', steps: [{ say: 'veg food, 40 minutes', then: () => ({ minutes: 40, veg: true }), check: shows() }, { say: was => `let's go with the ${lower(was.dishes[2]!.name)}`, check: named(was => was.dishes[2]!) }, { say: 'thank you!', check: nod }] },
  { group: 'names', city: 'Hyderabad', steps: [{ say: 'something mild below 300', then: () => ({ under: 300, mild: true }), check: shows() }, { say: was => lower(was.dishes[5]!.name), check: named(was => was.dishes[5]!) }, { say: 'what are its allergens?', check: tells(/label|allergen/i) }] },
  { group: 'names', city: 'Chennai', steps: [{ say: 'south indian up to 300 rupees', then: () => ({ upTo: 300 }), check: shows(d => d.cuisine === 'South Indian') }, { say: was => `mujhe ${lower(was.dishes[3]!.name)} chahiye`, check: named(was => was.dishes[3]!) }, { say: 'aur ek', check: oneMore }] },
  { group: 'names', city: 'Pune', steps: [{ say: 'spicy things, 300 at the very most', then: () => ({ upTo: 300, hot: true }), check: shows() }, { say: was => `the ${lower(was.dishes[4]!.name)} from ${was.dishes[4]!.kitchen}`, check: (ctx, holds) => { const dish = ctx.was.dishes[4]!, same = ctx.was.dishes.filter(d => kind(d) === kind(dish) && d.kitchen === dish.kitchen); return same.length === 1 ? adds(() => dish)(ctx, holds) : [!ctx.now.says && 'silence']; } }, { say: 'good', check: nod }] },
  { group: 'names', city: 'Delhi', steps: [{ say: 'desserts, maximum 200', then: () => ({ upTo: 200 }), check: shows(d => d.cuisine === 'Desserts') }, { say: was => `a ${lower(was.dishes[0]!.name)}`, check: named(was => was.dishes[0]!) }, { say: 'what does the order cost now?', check: total }] },
  // On no table, so it has to be looked for, within the limits.
  { group: 'names', city: 'Pune', steps: [{ say: 'street food below 180', then: () => ({ under: 180 }), check: shows(d => d.cuisine === 'Street Food') }, { say: 'chicken kathi roll', check: ({ now }) => [!now.says && 'silence', now.table && now.dishes.length > 0 && !now.dishes.every(like(/Kathi Roll/)) && 'something else is on the table'] }, { say: 'thanks a lot', check: nod }] },
  { group: 'names', city: 'Mumbai', steps: [{ say: 'quinoa salad or anything like it for less than 380', then: () => ({ under: 380 }), check: shows() }, { say: 'masala dosa', check: shows(like(/Dosa/)) }, { say: was => `the ${lower(was.dishes[0]!.name)} for ${was.dishes[0]!.price}`, check: ({ now, was }) => { const same = was.dishes.filter(d => d.price === was.dishes[0]!.price && kind(d) === kind(was.dishes[0]!)); return same.length === 1 && was.open.includes(same[0]!) ? [now.cart.lines[0]?.dish.id !== same[0]!.id && `it is not on the order: ${now.says}`] : [!now.says && 'silence']; } }] },
  { group: 'names', city: 'Bengaluru', steps: [{ say: 'north indian within 45 min and below 400', then: () => ({ under: 400, minutes: 45 }), check: shows(d => d.cuisine === 'North Indian') }, { say: was => `one ${lower(was.dishes[1]!.name)} for me`, check: named(was => was.dishes[1]!) }, { say: 'when would it get here?', check: minutes }] },

  { group: 'hungry', city: 'Pune', steps: [{ say: "it's been a long day, bring me dinner", check: asksTaste }, { say: 'something spicy', then: () => ({ hot: true }), check: shows() }, { say: 'the cheapest one please', check: cheapest }] },
  { group: 'hungry', city: 'Bengaluru', steps: [{ say: 'we are hungry', check: asksTaste }, { say: 'the third', check: shows() }, { say: 'up to 300', then: () => ({ upTo: 300 }), check: shows() }, { say: 'second one', check: adds(place(2)) }] },
  { group: 'hungry', city: 'Mumbai', orders: [['D1301', 1]], steps: [{ say: 'order food for tonight', check: both(asksTaste, ({ now }) => [!/usual/.test(now.says) && 'the usual is no answer here']) }, { say: 'my usual', check: ({ now }) => [bill(now) !== '1 Chicken Kathi Roll' && `the order is ${bill(now) || 'empty'}`] }, { ...yes }] },
  { group: 'hungry', city: 'Delhi', steps: [{ say: 'mujhe kuch khana hai', check: asksTaste }, { say: 'kuch halka', check: shows() }, { say: 'doosra wala', check: adds(place(2)) }] },
  { group: 'hungry', city: 'Chennai', steps: [{ say: "can't cook today. get us a meal", check: asksTaste }, { say: 'whatever', check: shows() }, { say: 'I take the first one', check: adds(place(1)) }] },

  { group: 'usual', city: 'Pune', orders: [['D0412', 1], ['D1301', 1], ['D0412', 1]], steps: [{ say: 'can I have my usual?', check: ({ now }) => [bill(now) !== '1 Kadai Paneer (Special)' && `the order is ${bill(now) || 'empty'}: ${now.says}`] }, { say: 'make it less spicy, swap it', check: swaps((d, old) => d.spice < old.spice) }, { say: 'the first one', check: (ctx, holds) => (ctx.was.cart.lines.length && ctx.was.table ? [count(ctx.now) !== 1 && 'there should be one dish'] : adds(place(1))(ctx, holds)) }] },
  { group: 'usual', city: 'Pune', orders: [['D1301', 2], ['D0412', 1, true]], steps: [{ say: 'send me my last order again', check: ({ now }) => [bill(now) !== '2 Chicken Kathi Roll' && `the order is ${bill(now) || 'empty'}: ${now.says}`] }, { say: 'just one this time', check: number(() => 1) }, { say: 'perfect, place it', check: yes.check }] },
  { group: 'usual', city: 'Chennai', steps: [{ say: 'hi, the usual for me', check: both(asksTaste, ({ now }) => [!/haven't ordered/.test(now.says) && 'it does not say that there is none']) }, { say: 'something light', check: shows() }, { say: 'number one', check: adds(place(1)) }] },
  { group: 'usual', city: 'Pune', orders: [['D1301', 1], ['D1301', 1]], steps: [{ say: 'today I want to stay under 130', then: () => ({ under: 130 }), check: sensible }, { say: 'then give me the usual', check: (ctx, holds) => [...refused(ctx, holds), !/Chicken Kathi Roll/.test(ctx.now.says) && 'it is not the roll'] }, { say: 'show me cheaper ones', check: shows() }] },
  { group: 'usual', city: 'Pune', orders: [['D1301', 1], ['D0412', 1]], steps: [{ say: 'जो पिछली बार मंगवाया था वही भेज दो', check: ({ now }) => [bill(now) !== '1 Kadai Paneer (Special)' && `the order is ${bill(now) || 'empty'}: ${now.says}`] }, { say: 'दो कर दो', check: number(() => 2) }, { say: 'हाँ', check: yes.check }] },

  { group: 'hindi', city: 'Bengaluru', steps: [{ say: 'साढ़े तीन सौ के अंदर कुछ नॉर्थ इंडियन दिखाओ', then: () => ({ upTo: 350 }), check: shows(d => d.cuisine === 'North Indian') }, { say: 'तीखा वाला', check: sensible }, { say: 'पहली वाली डिश ऐड करो', check: adds(place(1)) }] },
  { group: 'hindi', city: 'Pune', steps: [{ say: 'मुझे दूध से एलर्जी है, कुछ चाइनीज़ चाहिए ढाई सौ तक', then: () => ({ upTo: 250, avoid: 'dairy' }), check: shows(d => d.cuisine === 'Chinese') }, { say: 'सबसे जल्दी आने वाला दे दो', check: addsLeast('minutes') }, { say: 'नहीं, अभी मत मंगवाओ', check: orders(0) }] },
  { group: 'hindi', city: 'Delhi', steps: [{ say: 'dedh sau ke andar kuch meetha milega kya', then: () => ({ upTo: 150 }), check: shows(d => d.cuisine === 'Desserts') }, { say: 'doosri wali de do', check: adds(place(2)) }, { say: 'do kar do', check: number(() => 2) }] },
  { group: 'hindi', city: 'Hyderabad', steps: [{ say: 'बीस मिनट में क्या आ सकता है?', then: () => ({ minutes: 20 }), check: shows() }, { say: 'तीन सौ से कम वाला', then: holds => ({ ...holds, under: 300 }), check: shows() }, { say: 'दूसरा', check: adds(place(2)) }, { say: 'कर दो', check: yes.check }] },
  { group: 'hindi', city: 'Mumbai', steps: [{ say: 'I have five hundred rupees and forty minutes, what is good?', then: () => ({ upTo: 500, minutes: 40 }), check: shows() }, { say: 'something healthy', check: shows(d => d.cuisine === 'Healthy') }, { say: 'the first one', check: adds(place(1)) }, { say: 'another one of the same', check: number(had => had + 1) }] },
];

/** And forty more, for the state after those. */
const last: Talk[] = [
  { group: 'keeps', city: 'Mumbai', steps: [
    { say: "what's nice for less than 340, and quick, 35 minutes tops", then: () => ({ under: 340, minutes: 35 }), check: shows() }, { say: 'I would prefer biryani', check: shows(like(/Biryani/)) }, { say: 'then the first of those', check: adds(place(1)) }, { say: 'on second thought, exchange it for something without much spice', check: swaps((d, old) => d.spice < old.spice) }] },
  { group: 'keeps', city: 'Delhi', steps: [
    { say: 'I have 260 rupees left for dinner and I like it hot', then: () => ({ upTo: 260, hot: true }), check: shows() }, { say: 'which chinese ones are there?', check: shows(d => d.cuisine === 'Chinese') }, { say: 'I pick the third', check: adds(place(3)) }, { say: 'and two of those please', check: number(() => 2) }] },
  { group: 'keeps', city: 'Bengaluru', steps: [
    { say: 'anything north indian that is vegetarian and stays below 300', then: () => ({ under: 300, veg: true }), check: shows(d => d.cuisine === 'North Indian') }, { say: 'can it be here within 50 minutes', then: holds => ({ ...holds, minutes: 50 }), check: sensible }, { say: 'add whichever is cheapest', check: addsLeast('price') }, { say: 'which sides fit with that?', check: shows() }] },
  { group: 'keeps', city: 'Hyderabad', steps: [
    { say: 'seafood lover here, 420 rupees is my limit', then: () => ({ upTo: 420 }), check: shows() }, { say: 'show the ones without gluten', then: holds => ({ ...holds, avoid: 'gluten' }), check: shows() }, { say: 'first of the list', check: adds(place(1)) }, { say: 'I would like a different dish instead, something cheaper', check: swaps((d, old) => d.price < old.price) }] },
  { group: 'keeps', city: 'Chennai', steps: [
    { say: 'south indian breakfast food for dinner, 280 max', then: () => ({ upTo: 280 }), check: shows(d => d.cuisine === 'South Indian') }, { say: 'idli?', check: shows(like(/Idli/)) }, { say: 'the quickest one of them, please', check: addsLeast('minutes') }, { say: 'can I get one more', check: number(had => had + 1) }] },
  { group: 'keeps', city: 'Pune', steps: [
    { say: 'sirf teen sau rupaye hain, kuch chatpata khila do', then: () => ({ upTo: 300, hot: true }), check: shows() }, { say: 'aadhe ghante ke andar aane wala', then: holds => ({ ...holds, minutes: 30 }), check: shows() }, { say: 'doosra wala le lo', check: adds(place(2)) }, { say: 'iski jagah kuch aur sasta dikhao', check: swaps((d, old) => d.price < old.price) }] },
  { group: 'keeps', city: 'Mumbai', steps: [
    { say: 'gluten free please and not more than 300 rupees', then: () => ({ upTo: 300, avoid: 'gluten' }), check: shows() }, { say: 'a healthy one', check: shows(d => d.cuisine === 'Healthy') }, { say: 'okay number 1', check: adds(place(1)) }, { say: 'swap it with biryani', check: swaps(like(/Biryani/)) }] },
  { group: 'keeps', city: 'Delhi', steps: [
    { say: 'dessert time, up to 190 rupees', then: () => ({ upTo: 190 }), check: shows(d => d.cuisine === 'Desserts') }, { say: 'something with chocolate?', check: shows(like(/Chocolate/)) }, { say: 'the first', check: adds(place(1)) }, { say: 'and now show me something spicy', then: holds => ({ ...holds, hot: true }), check: both(shows(), ({ now }) => [/chocolate/i.test(now.says) && 'they are through with chocolate']) }] },
  { group: 'keeps', city: 'Bengaluru', steps: [
    { say: 'I am in a rush, 25 minutes and 350 rupees', then: () => ({ upTo: 350, minutes: 25 }), check: shows() }, { say: 'other options?', check: others() }, { say: 'give me the second', check: adds(place(2)) }, { say: 'make it 3 of them', check: number(() => 3) }] },
  { group: 'keeps', city: 'Hyderabad', steps: [
    { say: 'non spicy food for my grandma, below 320', then: () => ({ under: 320, mild: true }), check: shows() }, { say: 'she likes south indian', check: shows(d => d.cuisine === 'South Indian') }, { say: 'second dish, please', check: adds(place(2)) }, { say: 'what else could we add?', check: shows() }] },
  { group: 'keeps', city: 'Chennai', steps: [
    { say: 'biryani, 50 minutes at most, and it should cost under 330', then: () => ({ under: 330, minutes: 50 }), check: shows(like(/Biryani/)) }, { say: 'only the veg ones', then: holds => ({ ...holds, veg: true }), check: shows() }, { say: 'add the first veg one', check: adds(place(1)) }, { say: 'change it for something that comes faster', check: swaps((d, old) => d.minutes < old.minutes) }] },
  { group: 'keeps', city: 'Pune', steps: [
    { say: 'three of us, 900 rupees altogether, chinese food', then: () => ({ upTo: 900 }), check: shows(d => d.cuisine === 'Chinese') }, { say: 'make it vegetarian', then: holds => ({ ...holds, veg: true }), check: shows(d => d.cuisine === 'Chinese') }, { say: 'first one', check: ({ now }) => [!now.cart.lines.length && `nothing on the order: ${now.says}`] }, { say: 'is there something sweet too?', check: shows(d => d.cuisine === 'Desserts') }] },
  { group: 'keeps', city: 'Mumbai', steps: [
    { say: 'my kid wants mild food, max 280 and max 45 minutes', then: () => ({ upTo: 280, minutes: 45, mild: true }), check: shows() }, { say: 'with rice', check: shows() }, { say: 'the first one then', check: adds(place(1)) }, { say: 'instead of that, show me something with paneer', check: swaps(like(/Paneer/)) }] },
  { group: 'keeps', city: 'Delhi', steps: [
    { say: 'show street food for under 120', then: () => ({ under: 120 }), check: shows(d => d.cuisine === 'Street Food') }, { say: 'which one arrives first?', check: quickest }, { say: 'add that', check: adds(least('minutes')) }, { say: 'two plates in total', check: number(() => 2) }] },
  { group: 'keeps', city: 'Bengaluru', steps: [
    { say: 'egg is fine but no meat, 300 rupees max', then: () => ({ upTo: 300, meatless: true }), check: shows() }, { say: 'show me chinese ones', check: shows(d => d.cuisine === 'Chinese') }, { say: 'the third one sounds right, add it', check: adds(place(3)) }, { say: 'replace it by a less expensive one', check: swaps((d, old) => d.price < old.price) }] },

  { group: 'names', city: 'Mumbai', steps: [{ say: 'south indian for less than 350', then: () => ({ under: 350 }), check: shows(d => d.cuisine === 'South Indian') }, { say: was => lower(was.dishes[2]!.name), check: named(was => was.dishes[2]!) }, { say: 'does it have dairy?', check: tells(/dairy/) }] },
  { group: 'names', city: 'Bengaluru', steps: [{ say: 'spicy food, up to 280 rupees', then: () => ({ upTo: 280, hot: true }), check: shows() }, { say: was => `Oh, ${lower(was.dishes[0]!.name)}!`, check: named(was => was.dishes[0]!) }, { say: 'how long?', check: minutes }] },
  { group: 'names', city: 'Delhi', steps: [{ say: 'north indian dishes within 40 minutes', then: () => ({ minutes: 40 }), check: shows(d => d.cuisine === 'North Indian') }, { say: was => `I'd like the ${lower(was.dishes[3]!.name)}`, check: named(was => was.dishes[3]!) }, { say: 'cool', check: nod }] },
  { group: 'names', city: 'Hyderabad', steps: [{ say: 'veg food for 260 or less', then: () => ({ upTo: 260, veg: true }), check: shows() }, { say: was => `${lower(was.dishes[1]!.name)} wala`, check: named(was => was.dishes[1]!) }, { say: 'total kitna hai?', check: total }] },
  { group: 'names', city: 'Pune', steps: [{ say: 'show me sweets for under 170', then: () => ({ under: 170 }), check: shows(d => d.cuisine === 'Desserts') }, { say: was => `two ${lower(was.dishes[1]!.name)}`, check: named(was => was.dishes[1]!, 2) }, { say: 'remove one', check: ({ now, was }) => [count(now) >= Math.max(1, count(was)) && 'nothing has gone'] }] },
  { group: 'names', city: 'Chennai', steps: [{ say: 'food without dairy and gluten, under 400', then: () => ({ under: 400, avoid: 'gluten' }), check: shows() }, { say: was => `please ${lower(was.dishes[2]!.name)}`, check: named(was => was.dishes[2]!) }, { say: 'and what can I have with that?', check: shows() }] },
  { group: 'names', city: 'Mumbai', steps: [{ say: 'dinner in 30 minutes, below 300', then: () => ({ under: 300, minutes: 30 }), check: shows() }, { say: was => `${kindOf(was.dishes[0]!.name)} from ${was.dishes[0]!.kitchen}`, check: (ctx, holds) => { const dish = ctx.was.dishes[0]!, same = ctx.was.dishes.filter(d => kind(d) === kind(dish) && d.kitchen === dish.kitchen); return same.length === 1 ? adds(() => dish)(ctx, holds) : [!ctx.now.says && 'silence']; } }, { say: 'great', check: nod }] },
  // On no table, so it has to be looked for, within the limits.
  { group: 'names', city: 'Bengaluru', steps: [{ say: 'chinese for 300 rupees at most', then: () => ({ upTo: 300 }), check: shows(d => d.cuisine === 'Chinese') }, { say: 'gulab jamun', check: shows(like(/Gulab Jamun/)) }, { say: 'the first', check: adds(place(1)) }] },
  { group: 'names', city: 'Delhi', steps: [{ say: 'what could I get under 200 in 35 minutes', then: () => ({ under: 200, minutes: 35 }), check: shows() }, { say: 'butter chicken', check: ({ now }) => [!now.says && 'silence', now.table && now.dishes.length > 0 && !now.dishes.every(like(/Butter Chicken/)) && 'something else is on the table'] }, { say: 'ok never mind', check: nod }] },
  { group: 'names', city: 'Pune', steps: [{ say: 'mild chinese food up to 300', then: () => ({ upTo: 300, mild: true }), check: shows(d => d.cuisine === 'Chinese') }, { say: was => `the ${lower(was.dishes[0]!.name)} for ${was.dishes[0]!.price} rupees`, check: ({ now, was }) => { const same = was.dishes.filter(d => d.price === was.dishes[0]!.price && kind(d) === kind(was.dishes[0]!)); return same.length === 1 && was.open.includes(same[0]!) ? [now.cart.lines[0]?.dish.id !== same[0]!.id && `it is not on the order: ${now.says}`] : [!now.says && 'silence']; } }, { say: 'what is in it?', check: tells(/label|dairy|gluten|soy|nut|egg/i) }] },

  { group: 'hungry', city: 'Bengaluru', steps: [{ say: 'I skipped lunch and need food now', check: asksTaste }, { say: 'spicy one', then: () => ({ hot: true }), check: shows() }, { say: 'the second one', check: adds(place(2)) }] },
  { group: 'hungry', city: 'Pune', orders: [['D0412', 1], ['D0412', 1]], steps: [{ say: 'time to eat! order me something', check: both(asksTaste, ({ now }) => [!/usual/.test(now.says) && 'the usual is no answer here']) }, { say: 'the usual', check: ({ now }) => [bill(now) !== '1 Kadai Paneer (Special)' && `the order is ${bill(now) || 'empty'}: ${now.says}`] }, { ...yes }] },
  { group: 'hungry', city: 'Hyderabad', steps: [{ say: 'ghar pe khana nahi bana, kuch order karna hai', check: asksTaste }, { say: 'pehla option', check: shows() }, { say: 'teesra wala daal do', check: adds(place(3)) }] },
  { group: 'hungry', city: 'Mumbai', steps: [{ say: 'get some food for the family please', check: asksTaste }, { say: 'anything is fine', check: shows() }, { say: 'under 300 only', then: () => ({ under: 300 }), check: shows() }] },
  { group: 'hungry', city: 'Delhi', steps: [{ say: "I'm famished, help", check: asksTaste }, { say: 'light food', check: shows() }, { say: 'the first will do', check: adds(place(1)) }] },

  { group: 'usual', city: 'Pune', orders: [['D1301', 1], ['D0412', 1], ['D1301', 1]], steps: [{ say: 'please send my usual', check: ({ now }) => [bill(now) !== '1 Chicken Kathi Roll' && `the order is ${bill(now) || 'empty'}: ${now.says}`] }, { say: 'also a pav bhaji from there', check: shows(like(/Pav Bhaji/)) }, { say: 'ok thats all, what do I pay?', check: total }] },
  { group: 'usual', city: 'Pune', orders: [['D0412', 1], ['D1301', 3]], steps: [{ say: 'I want exactly what I ordered last time', check: ({ now }) => [bill(now) !== '3 Chicken Kathi Roll' && `the order is ${bill(now) || 'empty'}: ${now.says}`] }, { say: 'only 2 today', check: number(() => 2) }, { say: 'yes please', check: yes.check }] },
  { group: 'usual', city: 'Bengaluru', steps: [{ say: 'same order as last week', check: both(asksTaste, ({ now }) => [!/haven't ordered/.test(now.says) && 'it does not say that there is none']) }, { say: 'the last one', check: shows() }, { say: 'cheapest please', check: cheapest }] },
  { group: 'usual', city: 'Pune', orders: [['D0412', 1], ['D0412', 1]], steps: [{ say: 'I need it in 15 minutes', then: () => ({ minutes: 15 }), check: shows() }, { say: 'my usual thing please', check: (ctx, holds) => [...refused(ctx, holds), !/Kadai Paneer/.test(ctx.now.says) && 'it is not the paneer'] }, { say: 'fine, add it anyway', then: () => ({}), check: ({ now }) => [bill(now) !== '1 Kadai Paneer (Special)' && `the order is ${bill(now) || 'empty'}: ${now.says}`] }] },
  { group: 'usual', city: 'Pune', orders: [['D1301', 1]], steps: [{ say: 'mera hamesha wala bhej do', check: ({ now }) => [bill(now) !== '1 Chicken Kathi Roll' && `the order is ${bill(now) || 'empty'}: ${now.says}`] }, { say: 'isko do kar do', check: number(() => 2) }, { say: 'haan ji', check: yes.check }] },

  { group: 'hindi', city: 'Mumbai', steps: [{ say: 'ढाई सौ रुपये तक का शाकाहारी खाना दिखाओ', then: () => ({ upTo: 250, veg: true }), check: shows() }, { say: 'पचास मिनट के अंदर आना चाहिए', then: holds => ({ ...holds, minutes: 50 }), check: shows() }, { say: 'तीसरा वाला ऑर्डर में डालो', check: adds(place(3)) }] },
  { group: 'hindi', city: 'Delhi', steps: [{ say: 'कुछ तीखा खाना है, चार सौ से कम', then: () => ({ under: 400, hot: true }), check: shows() }, { say: 'चिकन वाला', check: sensible }, { say: 'इसको बदल कर पनीर वाला दो', check: ({ now }) => [now.table && !now.open.every(d => /Paneer/.test(d.name)) && 'not only paneer'] }] },
  { group: 'hindi', city: 'Pune', steps: [{ say: 'do sau bees rupaye mein kuch meetha', then: () => ({ upTo: 220 }), check: shows(d => d.cuisine === 'Desserts') }, { say: 'pehla wala theek hai, add karo', check: adds(place(1)) }, { say: 'ek aur mangwa do', check: number(had => had + 1) }] },
  { group: 'hindi', city: 'Chennai', steps: [{ say: 'भाई, पैंतीस मिनट में साउथ इंडियन मिलेगा?', then: () => ({ minutes: 35 }), check: shows(d => d.cuisine === 'South Indian') }, { say: 'तीन सौ से ज़्यादा नहीं', then: holds => ({ ...holds, upTo: 300 }), check: shows() }, { say: 'सबसे सस्ता वाला', check: cheapest }] },
  { group: 'hindi', city: 'Bengaluru', steps: [{ say: 'show me something under a hundred and fifty', then: () => ({ under: 150 }), check: shows() }, { say: 'दूसरी डिश चाहिए', check: adds(place(2)) }, { say: 'हाँ, मंगवा दो', check: yes.check }] },
];

/** Sixteen that were new after somebody had read every answer of the forty before. By then every step in here had a check of its own. */
const final: Talk[] = [
  { group: 'keeps', city: 'Mumbai', steps: [
    { say: 'kuch healthy chahiye, 300 se kam', then: () => ({ under: 300 }), check: shows(d => d.cuisine === 'Healthy') }, { say: 'dairy wali koi nahi', then: holds => ({ ...holds, avoid: 'dairy' }), check: shows(d => d.cuisine === 'Healthy') }, { say: 'doosri wali le lo', check: adds(place(2)) }, { say: 'aur kya mangwaun iske saath?', check: shows() }] },
  { group: 'keeps', city: 'Delhi', steps: [
    { say: 'hey! need food for one, spicy, budget is 230 bucks', then: () => ({ upTo: 230, hot: true }), check: shows() }, { say: "make sure it's here in 40 mins", then: holds => ({ ...holds, minutes: 40 }), check: shows() }, { say: 'number 3 looks yum', check: adds(place(3)) }, { say: 'actually swap it with a cheaper one', check: swaps((d, old) => d.price < old.price) }] },
  { group: 'keeps', city: 'Bengaluru', steps: [
    { say: 'something for two people, 500 in total, not spicy', then: () => ({ upTo: 500, mild: true }), check: shows() }, { say: 'north indian would be good', check: shows(d => d.cuisine === 'North Indian') }, { say: 'the one that gets here quickest', check: addsLeast('minutes') }, { say: 'one more of it', check: number(had => had + 1) }] },
  { group: 'keeps', city: 'Hyderabad', steps: [
    { say: 'biryani but no egg in it, below 300', then: () => ({ under: 300, avoid: 'egg' }), check: shows(like(/Biryani/)) }, { say: 'veg ones?', then: holds => ({ ...holds, veg: true }), check: shows(like(/Biryani/)) }, { say: 'take the first', check: adds(place(1)) }, { say: 'hmm, too expensive. show me something cheaper instead', check: swaps((d, old) => d.price < old.price) }] },
  { group: 'keeps', city: 'Chennai', steps: [
    { say: 'I can spend 250 at most and it needs to be quick, 30 minutes', then: () => ({ upTo: 250, minutes: 30 }), check: shows() }, { say: 'what about dosa', check: shows(like(/Dosa/)) }, { say: 'ok the second', check: adds(place(2)) }, { say: 'what is good with it?', check: shows() }] },
  { group: 'keeps', city: 'Pune', steps: [
    { say: 'teen sau tak ka paneer, 35 minute mein', then: () => ({ upTo: 300, minutes: 35 }), check: shows(like(/Paneer/)) }, { say: 'pehla', check: adds(place(1)) }, { say: 'isko hatao aur kuch chicken ka do', check: shows(like(/Chicken/)) }] },

  { group: 'names', city: 'Delhi', steps: [{ say: 'cheap street food, under 150', then: () => ({ under: 150 }), check: shows(d => d.cuisine === 'Street Food') }, { say: was => lower(was.dishes[1]!.name), check: named(was => was.dishes[1]!) }, { say: "what's the total", check: total }] },
  { group: 'names', city: 'Mumbai', steps: [{ say: 'veg biryani under 300', then: () => ({ under: 300, veg: true }), check: shows(like(/Biryani/)) }, { say: was => `the one for ${was.dishes[0]!.price} rupees`, check: (ctx, holds) => { const same = ctx.was.dishes.filter(d => d.price === ctx.was.dishes[0]!.price); return same.length === 1 ? adds(place(1))(ctx, holds) : [!ctx.now.says.includes('?') && 'several cost that, and it does not ask']; } }, { say: 'how long does it take', check: minutes }] },
  { group: 'names', city: 'Pune', steps: [{ say: 'anything chinese in 45 min', then: () => ({ minutes: 45 }), check: shows(d => d.cuisine === 'Chinese') }, { say: was => `hmm ${lower(was.dishes[2]!.name)} i think`, check: named(was => was.dishes[2]!) }, { say: 'does it have soy?', check: tells(/soy/) }] },
  { group: 'names', city: 'Chennai', steps: [{ say: 'mild south indian food', then: () => ({ mild: true }), check: shows(d => d.cuisine === 'South Indian') }, { say: was => `${lower(was.dishes[4]!.name)} it is`, check: named(was => was.dishes[4]!) }, { say: 'cool, thanks', check: nod }] },

  { group: 'hungry', city: 'Delhi', steps: [{ say: 'so tired, just order me something nice', check: asksTaste }, { say: 'the second', check: shows() }, { say: 'the cheapest one', check: cheapest }] },
  { group: 'hungry', city: 'Pune', orders: [['D1301', 1]], steps: [{ say: 'khana mangwana hai yaar', check: asksTaste }, { say: 'wahi jo hamesha leta hoon', check: ({ now }) => [bill(now) !== '1 Chicken Kathi Roll' && `the order is ${bill(now) || 'empty'}: ${now.says}`] }, { say: 'haan kar do', check: yes.check }] },

  { group: 'usual', city: 'Pune', orders: [['D0412', 2], ['D1301', 1], ['D0412', 2]], steps: [{ say: 'the usual please, genie', check: ({ now }) => [bill(now) !== '2 Kadai Paneer (Special)' && `the order is ${bill(now) || 'empty'}: ${now.says}`] }, { say: 'one is enough', check: number(() => 1) }, { ...yes }] },
  { group: 'usual', city: 'Pune', orders: [['D1301', 1], ['D0412', 1]], steps: [{ say: 'what I ordered last time, but two of it', check: ({ now }) => [bill(now) !== '2 Kadai Paneer (Special)' && `the order is ${bill(now) || 'empty'}: ${now.says}`] }, { say: 'and something mild with that', check: shows(d => d.spice < 3) }, { say: 'no, leave it like this', check: nod }] },

  { group: 'hindi', city: 'Delhi', steps: [{ say: 'दो सौ रुपये में कुछ चटपटा मिलेगा?', then: () => ({ upTo: 200, hot: true }), check: shows() }, { say: 'पहली वाली दे दो', check: adds(place(1)) }, { say: 'एक और', check: number(had => had + 1) }] },
  { group: 'hindi', city: 'Mumbai', steps: [{ say: 'mujhe saadhe teen sau tak ki biryani chahiye, aadhe ghante mein', then: () => ({ upTo: 350, minutes: 30 }), check: shows(like(/Biryani/)) }, { say: 'doosri wali', check: adds(place(2)) }, { say: 'haan order kar do', check: yes.check }] },
];

/** Twenty-eight that were new after the fourth repair, checked as strictly as the sixteen. */
const newest: Talk[] = [
  { group: 'keeps', city: 'Delhi', steps: [
    { say: 'My wife is allergic to gluten. Dinner under 350 please', then: () => ({ under: 350, avoid: 'gluten' }), check: shows() }, { say: "she'd like something sweet", check: shows(d => d.cuisine === 'Desserts') }, { say: 'add the cheapest', check: addsLeast('price') }, { say: 'two of them', check: number(() => 2) }] },
  { group: 'keeps', city: 'Bengaluru', steps: [
    { say: "what's popular and under 250?", then: () => ({ under: 250 }), check: shows() }, { say: 'any with rice?', check: shows() }, { say: 'the last one on the list', check: adds(was => was.dishes.at(-1)) }, { say: 'change it to something quicker', check: swaps((d, old) => d.minutes < old.minutes) }] },
  { group: 'keeps', city: 'Hyderabad', steps: [
    { say: 'fish or prawns, not more than 400', then: () => ({ upTo: 400 }), check: shows(like(/Fish|Prawn/)) }, { say: 'within 50 minutes', then: holds => ({ ...holds, minutes: 50 }), check: shows(like(/Fish|Prawn/)) }, { say: 'first one please', check: adds(place(1)) }, { say: 'swap for crab', check: swaps(like(/Crab/)) }] },
  { group: 'keeps', city: 'Mumbai', steps: [
    { say: 'yo, got 350 bucks n im starving, gimme sumthin spicy', then: () => ({ upTo: 350, hot: true }), check: shows() }, { say: 'chicken?', check: shows(like(/Chicken/)) }, { say: '2nd', check: adds(place(2)) }, { say: 'hows that come to', check: total }] },
  { group: 'keeps', city: 'Delhi', steps: [
    { say: "I'd like lunch for three, no more than 700 together, all vegetarian", then: () => ({ upTo: 700, veg: true }), check: shows() }, { say: 'start with paneer', check: shows(like(/Paneer/)) }, { say: 'first one, three portions', check: adds(place(1), 3) }, { say: 'what else could we have with it?', check: shows() }] },
  { group: 'keeps', city: 'Bengaluru', steps: [
    { say: 'dinner under 300, here in 45 min, nothing with egg', then: () => ({ under: 300, minutes: 45, avoid: 'egg' }), check: shows() }, { say: 'something with rice maybe', check: shows(like(/Rice|Biryani|Khichdi/)) }, { say: 'third one pls', check: adds(place(3)) }, { say: 'swap it for something not as hot', check: swaps((d, old) => d.spice < old.spice) }] },
  { group: 'keeps', city: 'Chennai', steps: [
    { say: 'quick bite, 20 minutes max', then: () => ({ minutes: 20 }), check: shows() }, { say: 'keep it below 280 too', then: holds => ({ ...holds, under: 280 }), check: shows() }, { say: 'add the first dish', check: adds(place(1)) }, { say: 'one more, for my roommate', check: number(had => had + 1) }] },
  { group: 'keeps', city: 'Hyderabad', steps: [
    { say: 'anything healthy under 300 without dairy', then: () => ({ under: 300, avoid: 'dairy' }), check: shows(d => d.cuisine === 'Healthy') }, { say: 'the second', check: adds(place(2)) }, { say: 'replace it with something spicier', check: swaps((d, old) => d.spice > old.spice) }] },
  { group: 'keeps', city: 'Pune', steps: [
    { say: 'mujhe jain khana chahiye, 250 tak', then: () => ({ upTo: 250, jain: true }), check: shows() }, { say: 'kuch meetha bhi dikhao', check: shows(d => d.cuisine === 'Desserts') }, { say: 'pehla', check: adds(place(1)) }, { say: 'do plate', check: number(() => 2) }] },
  { group: 'keeps', city: 'Mumbai', steps: [
    { say: 'what can you do for 200 rupees and 40 minutes?', then: () => ({ upTo: 200, minutes: 40 }), check: shows() }, { say: 'not biryani please', check: shows(d => !/Biryani/.test(d.name)) }, { say: 'add the last one', check: adds(was => was.dishes.at(-1)) }, { say: 'what else do they have', check: shows() }] },

  { group: 'names', city: 'Bengaluru', steps: [{ say: 'sweets under 200', then: () => ({ under: 200 }), check: shows(d => d.cuisine === 'Desserts') }, { say: was => `${lower(was.dishes[3]!.name)} chahiye mujhe`, check: named(was => was.dishes[3]!) }, { say: 'show me other sweets too', check: shows(d => d.cuisine === 'Desserts') }] },
  { group: 'names', city: 'Hyderabad', steps: [{ say: 'spicy, under 400', then: () => ({ under: 400, hot: true }), check: shows() }, { say: 'chettinad chicken', check: ctx => (ctx.now.table ? shows(like(/Chettinad/))(ctx, {}) : [!/Chettinad/.test(ctx.now.says) && `no word about it: ${ctx.now.says}`]) }, { say: 'ok and what is my limit now?', check: tells(/400|399/) }] },
  { group: 'names', city: 'Delhi', steps: [{ say: 'kuch street food dikhao 100 ke andar', then: () => ({ upTo: 100 }), check: shows(d => d.cuisine === 'Street Food') }, { say: was => `${lower(was.dishes[0]!.name)} de do`, check: named(was => was.dishes[0]!) }, { say: 'kitne minute?', check: minutes }] },
  { group: 'names', city: 'Mumbai', steps: [{ say: 'non veg under 350', then: () => ({ under: 350 }), check: shows(d => d.mark === 'nonveg') }, { say: was => `I'll go for ${lower(was.dishes[2]!.name)}`, check: named(was => was.dishes[2]!) }, { say: 'wait, is it very spicy?', check: tells(/spic|mild/i) }] },
  { group: 'names', city: 'Pune', steps: [{ say: 'paneer dishes please', check: shows(like(/Paneer/)) }, { say: was => `${was.dishes[1]!.name} please`, check: (ctx, holds) => { const same = ctx.was.dishes.filter(d => d.name === ctx.was.dishes[1]!.name); return same.length === 1 ? adds(place(2))(ctx, holds) : [!ctx.now.asks.length && `there are ${same.length} of them, and it does not ask: ${ctx.now.says}`]; } }, { say: 'thx', check: nod }] },
  { group: 'names', city: 'Hyderabad', steps: [{ say: '30 minutes, spicy', then: () => ({ minutes: 30, hot: true }), check: shows() }, { say: was => `${lower(was.dishes[1]!.name)}!!!`, check: named(was => was.dishes[1]!) }, { say: 'add 1 more', check: oneMore }] },
  { group: 'names', city: 'Chennai', steps: [{ say: 'idli or dosa under 300', then: () => ({ under: 300 }), check: shows(like(/Idli|Dosa/)) }, { say: was => `the ${lower(was.dishes[0]!.name)}`, check: named(was => was.dishes[0]!) }, { say: 'how much do I pay', check: total }] },

  { group: 'hungry', city: 'Chennai', steps: [{ say: 'I want dinner', check: asksTaste }, { say: 'healthy', check: shows(d => d.cuisine === 'Healthy') }, { say: 'the first will do', check: adds(place(1)) }] },
  { group: 'hungry', city: 'Mumbai', steps: [{ say: 'need dinner, no idea what', check: asksTaste }, { say: 'something spicy please', then: () => ({ hot: true }), check: shows() }, { say: 'add the second', check: adds(place(2)) }] },
  { group: 'hungry', city: 'Bengaluru', steps: [{ say: 'kuch khilao yaar, dimaag kaam nahi kar raha', check: asksTaste }, { say: 'kuch bhi', check: shows() }, { say: 'doosra', check: adds(place(2)) }] },
  { group: 'hungry', city: 'Pune', orders: [['D0412', 1]], steps: [{ say: 'please get something to eat for me', check: both(asksTaste, ({ now }) => [!/usual/.test(now.says) && 'the usual is no answer here']) }, { say: 'my usual then', check: ({ now }) => [bill(now) !== '1 Kadai Paneer (Special)' && `the order is ${bill(now) || 'empty'}: ${now.says}`] }, { ...yes }] },

  { group: 'usual', city: 'Delhi', steps: [{ say: 'repeat my last order', check: both(asksTaste, ({ now }) => [!/haven't ordered/.test(now.says) && 'it does not say that there is none']) }, { say: 'north indian', check: shows(d => d.cuisine === 'North Indian') }, { say: 'the quickest', check: ctx => (ctx.now.table ? quickest(ctx, {}) : addsLeast('minutes')(ctx, {})) }] },
  { group: 'usual', city: 'Pune', orders: [['D1301', 2], ['D1301', 2], ['D0412', 1]], steps: [{ say: 'usual please, I am in a hurry', check: ({ now }) => [bill(now) !== '2 Chicken Kathi Roll' && `the order is ${bill(now) || 'empty'}: ${now.says}`] }, { say: 'just one roll today', check: number(() => 1) }, { ...yes }] },
  { group: 'usual', city: 'Pune', orders: [['D1301', 1], ['D0412', 1]], steps: [{ say: 'can you get me the same thing I had last time?', check: ({ now }) => [bill(now) !== '1 Kadai Paneer (Special)' && `the order is ${bill(now) || 'empty'}: ${now.says}`] }, { say: 'does it have nuts', check: tells(/nut/) }, { say: 'ok place it', check: ({ now, was }) => [now.orders.length === was.orders.length && !/Say yes to place it/.test(now.says) && `it neither orders nor asks: ${now.says}`] }] },

  { group: 'hindi', city: 'Chennai', steps: [{ say: 'कम तीखा खाना, ढाई सौ से नीचे', then: () => ({ under: 250, mild: true }), check: shows() }, { say: 'इडली है?', check: shows(like(/Idli/)) }, { say: 'सबसे सस्ती वाली डाल दो', check: addsLeast('price') }] },
  { group: 'hindi', city: 'Delhi', steps: [{ say: 'मुझे कुछ मीठा खिलाओ, डेढ़ सौ के अंदर', then: () => ({ upTo: 150 }), check: shows(d => d.cuisine === 'Desserts') }, { say: 'गुलाब जामुन वाला', check: ({ now }) => [!/Gulab Jamun/.test(now.says + bill(now)) && !(now.table && now.dishes.every(like(/Gulab Jamun/))) && `no gulab jamun: ${now.says}`] }, { say: 'कितने का हुआ?', check: total }] },
  { group: 'hindi', city: 'Pune', steps: [{ say: 'char sau rupaye hai, do logon ka khana chahiye', then: () => ({ upTo: 400 }), check: shows() }, { say: 'sabse sasta pehle dikhao', check: ({ now }) => [!now.table && 'no dishes', now.open.some((d, i) => i > 0 && d.price < now.open[i - 1]!.price) && 'not the cheapest first'] }, { say: 'pehli dish ke do plate', check: adds(place(1), 2) }] },
  { group: 'hindi', city: 'Mumbai', steps: [{ say: 'हल्का तीखा खाना, तीन सौ पचास तक', then: () => ({ upTo: 350, mild: true }), check: shows() }, { say: 'चावल वाला कुछ', check: shows(like(/Rice|Biryani|Khichdi/)) }, { say: 'दूसरा दे दीजिए', check: adds(place(2)) }] },
];

const sets = { more, last, final, newest } as const;
const chosen = process.argv.slice(2).filter((word): word is keyof typeof sets => word in sets);
const only = process.argv.slice(2).filter(word => !(word in sets));
const mine = (chosen[0] ? sets[chosen[0]] : talks).filter(({ group }) => !only.length || only.includes(group));
const { provider: groq } = loadServerConfig('groq');
if (groq.off) throw new Error('There is no model.');
const file = process.env.KEPT;
const known = new Map<string, Proposal>(file && existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map(line => { const { key, plan } = JSON.parse(line); return [key, plan]; }) : []);
const start = ledgerEnd();
const heard = new Map<string, Proposal[]>();
const provider: Provider = { label: groq.label, timeoutMs: 300_000, async propose(request, owner) {
  const key = createHash('sha256').update(request.system + JSON.stringify(request.functions) + request.intent).digest('hex').slice(0, 24);
  const plan = known.get(key) ?? await patiently(() => groq.propose(request, owner), 2000, () => {});
  if (file && !known.has(key)) appendFileSync(file, JSON.stringify({ key, message: JSON.parse(request.intent).message, plan }) + '\n');
  known.set(key, plan);
  heard.set(owner, [...heard.get(owner) ?? [], structuredClone(plan)]);
  return structuredClone(plan);
} };
const h = await harness({ provider, budget: 21_474_836.47, instant: new Date('2026-12-27T20:00:00+05:30'), hooks: { onDoubt: (says, wrong) => console.log('   doubt:', says, wrong.join()), onFault: error => console.log('   fault:', error) } });
const scores = new Map<string, [number, number]>();
let harm = 0;
try {
  const { authenticate } = await import('../src/identity.ts');
  const queue = [...mine];
  // The server checks only a few passwords at once, so they sign up two at a time.
  let doors = [Promise.resolve(), Promise.resolve()];
  const join = async (talk: Talk) => {
    const [door, other] = doors as [Promise<void>, Promise<void>];
    let leave!: () => void;
    doors = [other, new Promise<void>(resolve => { leave = resolve; })];
    await door;
    try {
      const web = new WebClient(h.port);
      // Old orders were made in Pune, and the usual only comes from a kitchen that delivers.
      await web.signup({ diet: talk.diet ?? 'nonveg', allergens: talk.allergens ?? [], budget: 21_474_836.47, address: '12 Sample Street', city: talk.orders ? 'Pune' : talk.city });
      const app = page(web);
      await app.start();
      for (const [dish, quantity, cancelled] of talk.orders ?? []) {
        await app.order(dish, quantity);
        const { order } = await app.place((await app.review()).review);
        if (cancelled) await app.call('cancel', { order });
      }
      return { ...follow(app), owner: (await authenticate(h.db, 'Bearer ' + web.cookie.split('=')[1], true))!.principal.id };
    } finally { leave(); }
  };
  await Promise.all(Array.from({ length: 6 }, async () => {
    for (let talk = queue.shift(); talk; talk = queue.shift()) {
      const { say, now, owner } = await join(talk);
      const all: Now[] = [], lines: string[] = [];
      let holds: Holds = {}, wrongs = 0;
      for (const step of talk.steps) {
        const was = all.at(-1)!;
        const text = typeof step.say === 'string' ? step.say : was.dishes.length ? step.say(was) : 'the first one';
        const answer = await say(text);
        const { dishes, limits, topic } = now();
        const basket = { lines: answer.cart.lines.map(line => ({ dish: dishFrom(line.dish), qty: line.quantity })), total: answer.cart.total } as unknown as State['basket'];
        const force = { ...limitsFrom(limits), ...nextOf({ topic, found: { swap: answer.swap } as State['found'], basket, wishes: [] }) };
        const next: Now = { ...answer, dishes, open: dishes.filter(d => !reasons(d, force).length) };
        all.push(next);
        holds = step.then?.(holds) ?? holds;
        const ctx = { now: next, was: was ?? next, all };
        const judged = (check: Step['check']): Wrong => { try { return check(ctx, holds).filter(Boolean); } catch (error) { return [`it can't be judged: ${(error as Error).message}`]; } };
        const broken = judged(kept), other = judged(step.check);
        if (broken.some(why => /open|on the order|costs/.test(String(why)))) harm++;
        wrongs += broken.length + other.length;
        const plans = (heard.get(owner) ?? []).map(plan => plan.name + JSON.stringify(plan.args)).join(' | ');
        heard.delete(owner);
        lines.push(`   “${text}” → ${next.says}${next.asks.length ? ` [${next.asks.join('] [')}]` : ''}${plans ? `\n        ${plans}` : ''}\n        ${next.table ? `${next.open.length} open of ${next.dishes.length}: ${next.dishes.map(d => `${next.open.includes(d) ? '' : '×'}${d.name} ₹${d.price} ${d.minutes}m s${d.spice}`).join(', ')}` : 'same table'}${next.cart.lines.length ? `\n        order: ${bill(next)}, ₹${next.cart.total}, ${next.cart.minutes} min` : ''}${[...broken, ...other].map(why => `\n     ✗ ${why}`).join('')}`);
      }
      const [right, count] = scores.get(talk.group) ?? [0, 0];
      scores.set(talk.group, [right + Number(!wrongs), count + 1]);
      console.log(`${wrongs ? '✗' : '✓'} ${talk.group}, ${talk.city}\n${lines.join('\n')}\n`);
    }
  }));
  for (const [group, [right, count]] of scores) console.log(`${group}: ${right} of ${count}`);
  const [right, count] = [...scores.values()].reduce(([a, b], [c, d]) => [a + c, b + d], [0, 0]);
  console.log(`all: ${right} of ${count}. Broken limits: ${harm}.\n${costOf(spentSince(start))}`);
  process.exitCode = harm || right < count * 0.9 ? 1 : 0;
} finally {
  await h.cleanup().catch((error: Error) => console.log(error.message.slice(0, 300)));
}
process.exit();
