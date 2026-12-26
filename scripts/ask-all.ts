/** Puts the requests of `requests.ts` to the running web API one after another, and holds every answer against the menu. */
import type { Answer } from '../src/table/ask.ts';
import type { Plate } from '../src/table/shapes.ts';
import { isFree, isWish, orderOf, right, type Dish, type Person, type Wish } from './audit-answers.ts';
import type { Box, Request, See } from './requests.ts';

/** The part of the page that this needs: it asks, and it presses the buttons of the bill. */
export type Page = {
  ask: (text: string, more?: object) => Promise<{ answer: Answer; problem: string | null }>;
  order: (dish: string, quantity: number, more?: object) => Promise<unknown>;
  review: () => Promise<{ review: string }>;
  place: (review: string) => Promise<unknown>;
  call: <T>(path: string) => Promise<T>;
};
/** `ms` is how long the reply to the request itself took. */
export type Asked = { request: Request; answer: Answer; see: See; ms: number };

/** What the last question left as it was. The next one about the same table can go on from there. */
const still = new WeakMap<Page, { box: Box; laid: Answer | undefined }>();
/** Lays the table, fills the bill and asks. Nothing is left over from the request before, except for a question that changed nothing. */
export async function ask(page: Page, request: Request, menu: Map<string, Dish>): Promise<Asked> {
  const { box, say } = request;
  const same = still.get(page)?.box === box;
  if (!same) {
    const { lines } = await page.call<{ lines: { dish: Plate }[] }>('cart');
    for (const line of lines) await page.order(line.dish.id, 0);
  }
  const laid = same ? still.get(page)!.laid : box.table && (await page.ask(box.table.say, { fresh: true })).answer;
  const six = laid?.table?.dishes.slice(0, 6) ?? [];
  if (box.table && !six.length) throw new Error(`Nothing on the table after “${box.table.say}”: ${laid?.says}`);
  if (!same) for (const [spot, count] of box.bill ?? []) await page.order(six[spot - 1]!.id, count);
  if (box.ordered) await page.place((await page.review()).review);
  const around = laid ? { limits: laid.limits, topic: laid.topic, kitchen: laid.kitchen, screenDishIds: six.map(d => d.id) } : { fresh: true };
  const from = performance.now();
  const { answer, problem } = await page.ask(say, around);
  const ms = performance.now() - from;
  if (problem) throw new Error(problem);
  if (request.plan.name === 'look' && !box.ordered) still.set(page, { box, laid });
  else still.delete(page);
  const dish = (id: string) => menu.get(id)!;
  return { request, answer, ms, see: { menu: [...menu.values()], table: six.map(d => dish(d.id)), bill: (box.bill ?? []).map(([spot, count]) => ({ dish: dish(six[spot - 1]!.id), count })) } };
}

const says = (d: Dish) => `${d.name} ₹${d.price}, ${d.minutes} min`;
const no = /\b(?:no|not|none|nothing|isn't|aren't|doesn't|don't|won't|nahi|nahin)\b/i;
/** The part of a sentence that is about one dish, up to the next one. */
const about = (words: string, d: Dish) => words.split(d.kind).slice(1).map(part => part.split(/(?<=[.;])\s+(?=[A-Z])|; /)[0]!);

/** Everything that is wrong with an answer. An empty list is a right one. */
export function wrong({ request: { box, plan, say }, answer, see }: Asked, person: Person, at: string): string[] {
  const words = answer.says;
  // The plan has everything they said. So nothing is left over, and nothing is left to ask about it.
  const left = /You also said|Aapne yeh bhi kaha|\bIs [\d.]+ the (?:most|number)|What is it for\?|kis liye hai\?|limit hai\?|portions chahiye\?/.exec(words)?.[0];
  if (left) return [`it has the whole request, and still says “${left}”`];
  if (words.includes('₹2,14,74,836')) return ['nobody has a cap, and it names one'];
  if (plan.name === 'find' && plan.args.beside) return wrongBeside(plan.args.beside, plan.args as Wish, answer, see);
  if (plan.name === 'find') return wrongDishes(plan.args as Wish, answer, see.menu, person, at);
  if (!box.right) return ['nothing to compare it with'];
  const { yes = [], no: others = [], tells = [], best, says: sentence, bill } = box.right(see);
  const out: string[] = [];
  const parts = words.split(/(?<=[.?!])\s+/);
  const all = /^(?:All of these|Both|Yes, all|Sab)/i.test(words);
  const none = /^(?:None of these|Neither|Inme se ki(?:si|sis)|No\b|Nahi)/i.test(words);
  const said = (d: Dish, negative: boolean) => parts.some(part => part.includes(d.kind) && no.test(part) === negative);
  for (const d of yes) if (!(all && !others.length) && !said(d, false)) out.push(`${says(d)} fits, and the answer doesn't say so`);
  for (const d of others) if (all || (said(d, false) && !yes.some(other => other.kind === d.kind))) out.push(`${says(d)} doesn't fit, and the answer says it does`);
  if (yes.length && none) out.push('some of them fit, and the answer says none does');
  if (!yes.length && others.length && !no.test(words)) out.push('nothing fits, and the answer has no “no” in it');
  for (const [d, value] of tells) if (!about(words, d).some(part => part.includes(value)) && !(words.includes(d.kind) && words.includes(value)) &&
    // "What is the distance to the kitchen that makes the first one?" asks about the kitchen.
    !(tells.length === 1 && /\b(?:kitchen|restaurant)\b/i.test(say) && words.includes(d.kitchen.name) && words.includes(value))) out.push(`${d.kind}: “${value}” is missing`);
  // "They are all the same" names none of them.
  const even = /^(?:They are all the same|Sab barabar)/.test(words) && best?.[0].length === see.table.length;
  if (best && !even && !(best[0].some(d => words.includes(d.kind)) && words.includes(best[1]))) out.push(`it should be ${best[0].map(says).join(' or ')} with “${best[1]}”`);
  if (sentence && !sentence.test(words)) out.push(`the words don't match ${sentence}`);
  if (answer.table) out.push('it brought other dishes');
  const lines = answer.cart.lines.map(line => `${line.quantity} × ${line.dish.id}`).join();
  const wanted = (bill ?? see.bill.filter(() => !box.ordered).map(line => [line.dish, line.count] as const)).map(([d, count]) => `${count} × ${d.id}`).join();
  if (lines !== wanted) out.push(`the bill has ${lines || 'nothing'} and not ${wanted || 'nothing'}`);
  return out;
}

/** What goes with a dish is on the menu of its own kitchen, breads and rice first, and never the same dish again. */
function wrongBeside(beside: string, wish: Wish, answer: Answer, see: See): string[] {
  const own = beside === 'bill' ? see.bill.map(line => line.dish) : [see.table[Number(beside.slice(1)) - 1]!];
  const { kitchen } = own[0]!;
  const others = see.menu.filter(d => d.kitchen.name === kitchen.name && !own.some(dish => dish.kind === d.kind));
  const wants = (d: Dish) => (wish.any ? /\b(?:rice|naan|roti|paratha|kulcha|pav|bread)\b/i.test(d.kind) : !wish.with);
  const fits = others.filter(wants);
  const out: string[] = [];
  if (!answer.table?.dishes.length) return [`it shows nothing, and ${kitchen.name} has ${others.length} other dishes`];
  for (const d of answer.table.dishes) if (d.kitchen !== kitchen.name) out.push(`${d.name} is from ${d.kitchen}, and not from ${kitchen.name}`);
  for (const d of answer.table.dishes) if (own.some(dish => dish.name.startsWith(d.name.replace(/\s*\([^)]*\)$/, '')))) out.push(`${d.name} is the same dish again`);
  // The first six stand on the table.
  const first = answer.table.dishes.slice(0, Math.min(6, fits.length || 6)).map(d => others.find(other => other.id === d.id)!);
  if (fits.length) for (const d of first) if (d && !wants(d)) out.push(`${says(d)} isn't what they asked for`);
  const none = new RegExp(`${kitchen.name} (?:has (?:nothing|no)|mein .*nahi hai)`);
  if ((wish.with || wish.any) && !fits.length && !none.test(answer.says)) out.push(`${kitchen.name} has none of it, and the answer doesn't say so`);
  if (fits.length && none.test(answer.says)) out.push('the answer says that there is none');
  const sides = others.some(d => /\b(?:rice|paratha|naan)\b/i.test(d.kind));
  if (!wish.with && !wish.any && sides && first[0] && !/\b(?:rice|paratha|naan)\b/i.test(first[0].kind)) out.push(`${says(first[0])} comes before the bread and the rice`);
  return out.slice(0, 4);
}

function wrongDishes(wish: Wish, answer: Answer, menu: Dish[], person: Person, at: string): string[] {
  const { table, says: words } = answer;
  if (!table) return ['there is no table'];
  const limits = (wish.limits ?? []).filter(limit => !limit.startsWith('any '));
  const own = { ...wish, limits };
  const fits = right(menu, person, own, at);
  const ids = new Set(fits.map(d => d.id));
  const byId = new Map(menu.map(d => [d.id, d]));
  const shown = table.dishes.map(d => byId.get(d.id)!);
  const page = shown.slice(0, 6);
  const out: string[] = [];
  const open = page.slice(0, Math.min(6, fits.length));
  for (const d of open) if (!ids.has(d.id)) out.push(`${says(d)} doesn't fit`);
  if (open.length < Math.min(6, fits.length)) out.push(`only ${open.length} of ${fits.length} dishes are there`);
  // The page closes the lid of whatever breaks one of the limits it is told. None of these does.
  const { price, minutes, diet, avoid } = answer.limits;
  const shut = open.find(d => (price !== null && d.price > price) || (minutes !== null && d.minutes > minutes) || avoid.some(label => !isFree(d, label)) ||
    (diet === 'jain' && !d.jain) || (diet === 'vegetarian' && d.mark !== 'veg') || (diet === 'eggetarian' && d.mark === 'nonveg'));
  if (shut) out.push(`${says(shut)} fits, and its lid is closed (${JSON.stringify(answer.limits)})`);
  // A dish that breaks a limit may be there with its lid on. A dish that nobody asked for may not.
  for (const d of shown) if (!isWish(d, own)) out.push(`${says(d)} isn't what they asked for`);
  if (own.sort && fits.length) {
    const by = orderOf(own.sort);
    const wanted = fits.slice(0, 6).map(by).join();
    if (open.map(by).join() !== wanted) out.push(`the order is ${open.map(by).join()} and not ${wanted}`);
  }
  if (!fits.length && !table.why?.says) out.push('nothing fits, and nobody says why');
  if (!words) out.push('there are no words');
  return out;
}
