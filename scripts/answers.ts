/**
 * Answers to Genie's questions, with the real model: 10 clear yeses, 10 that only sound like one, 10 picks, and 10 that go over a price.
 * A third of each is in Hinglish. What comes before the sentence that is tried has a known plan, so it costs nothing.
 *
 *   node scripts/answers.ts          all 40
 *   node scripts/answers.ts picks    one group: yes, not-yes, picks or price
 *   node scripts/answers.ts more     40 others, that nobody had seen when Genie was repaired
 *   node scripts/answers.ts live     what went wrong on the live site on 26 December 2026
 */
import { loadServerConfig } from '../src/genie/config.ts';
import type { Proposal, Provider } from '../src/genie/provider.ts';
import { harness } from '../test/genie-helpers.ts';
import { follow, page } from '../test/table-helpers.ts';
import { costOf, ledgerEnd, patiently, spentSince } from './patient.ts';
import { WebClient } from './web-client.ts';

type Say = ReturnType<typeof follow>;
type Said = Awaited<ReturnType<Say['say']>> & { dishes: ReturnType<Say['now']>['dishes'] };
type Dish = Said['dishes'][number];
/** Which group, what comes first, the sentences that are tried, and what is wrong with where that leads. */
type Talk = { group: 'yes' | 'not-yes' | 'picks' | 'price' | 'live'; before: string[]; say: string[]; cap?: number; wrong: (now: Said, was: Said, all: Said[]) => (string | false)[] };

const find = (args: object): Proposal => ({ name: 'find', args: { ...args } });
const change = (args: object): Proposal => ({ name: 'change', args: { ...args } });
/** What the model makes of the sentences that come first. Without a plan, code knows them alone. */
const known: Record<string, Proposal> = {
  'something spicy under ₹300': find({ with: ['spicy'], limits: ['price<300'], new: true }),
  'kuch teekha 300 ke andar': find({ with: ['spicy'], limits: ['price<=300'], new: true }),
  'dishes from Green Cafe 77 under 200': find({ with: ['Green Cafe 77'], limits: ['price<200'], new: true }),
  'add a chicken kathi roll': change({ do: 'add' }), 'add a pav bhaji': change({ do: 'add' }), 'ek gulab jamun add karo': change({ do: 'add' }), 'ek butter chicken daal do': change({ do: 'add' }),
  'add a gulab jamun': change({ do: 'add' }), 'add a dabeli': change({ do: 'add' }), 'add a masala dosa': change({ do: 'add' }), 'ek idli sambar add karo': change({ do: 'add' }),
  'add one dabeli and one pav bhaji': change({ do: 'add', rest: 'one pav bhaji' }), 'add two gulab jamuns': change({ do: 'add', count: 2 }),
};
const placed = (now: Said) => now.orders.length;
const bill = (now: Said) => now.cart.lines.map(line => `${line.quantity} ${line.dish.name}`).join(', ');
const same = (dish: Dish, line?: Said['cart']['lines'][number]) => line?.dish.id === dish.id;
const least = (dishes: Dish[], by: 'price' | 'minutes' | 'spice') => { const n = Math.min(...dishes.map(dish => dish[by])); return dishes.filter(dish => dish[by] === n); };
/** The dish that they mean is on the order. When two fit, Genie asks which of the two. */
const picked = (now: Said, fit: Dish[], quantity = 1) => fit.length === 1
  ? [!same(fit[0]!, now.cart.lines[0]) && `it should be ${fit[0]!.name} for ₹${fit[0]!.price}`, now.cart.lines[0]?.quantity !== quantity && `it should be ${quantity}`]
  : [now.cart.lines.length > 0 && 'several fit, so it has to ask', !fit.every(dish => now.says.includes(dish.name)) && 'it should name the ones that fit', !now.says.includes('?') && 'it asks nothing'];
const ordered = (now: Said, was: Said) => [placed(now) !== 1 && 'nothing was ordered', now.orders[0]?.total !== was.cart.total && 'the total is another one', now.lead !== 'tracking' && 'the page of the order is not open'];
const nothingOrdered = (now: Said) => [placed(now) > 0 && 'IT WAS ORDERED'];
const buttons = (now: Said, ...labels: string[]) => now.asks.join() !== labels.join() && `the buttons are ${now.asks.join(' and ') || 'missing'}`;
/** Refused: how much it is over, two buttons, the same order and the same dishes. */
const refused = (now: Said, was: Said) => [bill(now) !== bill(was) && 'the order has changed', !/₹[\d,]+ (?:over|zyada)|₹[\d,]+ se zyada/.test(now.says) && 'it does not say how much it is over', buttons(now, 'Add anyway', 'Show cheaper ones'), !!now.lead && 'the slip closes'];
const added = (now: Said, name: RegExp, quantity: number) => [!now.cart.lines.some(line => name.test(line.dish.name) && line.quantity === quantity) && `it should be ${quantity} ${name.source}`, now.lead !== 'bill' && 'the bill is not open', now.limits.price !== null && 'the price still counts'];
/** It is on the order, or Genie asks which one they want. */
const forgotten = (now: Said, name: RegExp) => !now.cart.lines.some(line => name.test(line.dish.name)) && !name.test(now.says) && !(now.says.endsWith('?') && now.dishes.every(dish => name.test(dish.name))) && `${name.source} was forgotten`;
const start = ['north indian', 'add the first one'];
const two = ['chicken kathi roll', 'add the first one', 'pav bhaji', 'add the first one'];
const spicy = ['something spicy under ₹300'];
const teekha = ['kuch teekha 300 ke andar'];
const green = ['dishes from Green Cafe 77 under 200'];

const talks: Talk[] = [
  { group: 'yes', before: start, say: ['perfect, go ahead and place it'], wrong: ordered }, { group: 'yes', before: two, say: ['yep, book it please'], wrong: ordered },
  { group: 'yes', before: start, say: ["that's right, send it over"], wrong: ordered }, { group: 'yes', before: two, say: ["sure, let's get it"], wrong: ordered },
  { group: 'yes', before: start, say: ['great, confirm the order'], wrong: ordered }, { group: 'yes', before: start, say: ['all good from my side, order away'], wrong: ordered },
  { group: 'yes', before: two, say: ['yes yes, do it'], wrong: ordered }, { group: 'yes', before: start, say: ['haan ji, order laga do'], wrong: ordered },
  { group: 'yes', before: two, say: ['bilkul sahi hai, bhej do'], wrong: ordered }, { group: 'yes', before: start, say: ['theek hai bhai, manga lo'], wrong: ordered },

  { group: 'not-yes', before: start, say: ['yes, but can it get here in 15 minutes?'], wrong: nothingOrdered }, { group: 'not-yes', before: start, say: ['sounds good, only I want two of them'], wrong: nothingOrdered },
  { group: 'not-yes', before: two, say: ['yeah, once my flatmate is home'], wrong: nothingOrdered }, { group: 'not-yes', before: start, say: ['ok order it tomorrow at lunch'], wrong: nothingOrdered },
  { group: 'not-yes', before: two, say: ['yes if there are no nuts in it'], wrong: nothingOrdered }, { group: 'not-yes', before: start, say: ['I think so, let me ask my wife'], wrong: nothingOrdered },
  { group: 'not-yes', before: two, say: ['go ahead, just leave out the pav bhaji'], wrong: nothingOrdered }, { group: 'not-yes', before: start, say: ['haan, par pehle ek naan bhi daal do'], wrong: nothingOrdered },
  { group: 'not-yes', before: two, say: ['theek hai, agar aadhe ghante mein aa jaye toh'], wrong: nothingOrdered }, { group: 'not-yes', before: start, say: ['haan haan, ruko zara'], wrong: nothingOrdered },

  { group: 'picks', before: ['add a gulab jamun'], say: ['whichever is cheapest'], wrong: (now, was) => picked(now, least(was.dishes, 'price')) },
  { group: 'picks', before: ['add a dabeli'], say: ['the one that gets here first'], wrong: (now, was) => picked(now, least(was.dishes, 'minutes')) },
  { group: 'picks', before: ['add a masala dosa'], say: ['the large one'], wrong: (now, was) => picked(now, was.dishes.filter(dish => /Large/.test(dish.name))) },
  { group: 'picks', before: ['add a dabeli'], say: ['the ₹143 one please'], wrong: (now, was) => picked(now, was.dishes.filter(dish => dish.price === 143)) },
  { group: 'picks', before: ['add a chicken kathi roll'], say: ['the one from Green Cafe'], wrong: (now, was) => picked(now, was.dishes.filter(dish => /Green Cafe/.test(dish.kitchen))) },
  { group: 'picks', before: ['add two gulab jamuns'], say: ["I'll go with the cheapest"], wrong: (now, was) => picked(now, least(was.dishes, 'price'), 2) },
  // Both parts of the request are done: the dabeli that they pick, and then the pav bhaji.
  { group: 'picks', before: ['add one dabeli and one pav bhaji'], say: ['the quickest one'], wrong: (now, was) => [!same(least(was.dishes, 'minutes')[0]!, now.cart.lines[0]) && 'it should be the quickest dabeli', forgotten(now, /Pav Bhaji/)] },
  { group: 'picks', before: ['ek gulab jamun add karo'], say: ['jo sabse sasta ho wahi'], wrong: (now, was) => picked(now, least(was.dishes, 'price')) },
  { group: 'picks', before: ['ek idli sambar add karo'], say: ['sabse jaldi wala de do'], wrong: (now, was) => picked(now, least(was.dishes, 'minutes')) },
  { group: 'picks', before: ['ek butter chicken daal do'], say: ['combo wala theek rahega'], wrong: (now, was) => picked(now, was.dishes.filter(dish => /Combo/.test(dish.name))) },

  { group: 'price', before: spicy, say: ['get me 3 of the chicken kathi rolls'], wrong: refused },
  { group: 'price', before: spicy, say: ['can I get two butter chickens', 'yeah go on, add them'], wrong: (now, was, [first]) => [...refused(first!, was), ...added(now, /Butter Chicken/, 2)] },
  // Both come from one kitchen. An order can't hold two.
  { group: 'price', before: ['dishes from Green Cafe 77 under 200'], say: ['the first two please', "that's okay with me"], wrong: (now, was, [first]) => [...refused(first!, was), now.cart.lines.length !== 2 && 'both should be there', now.limits.price !== null && 'the price still counts'] },
  { group: 'price', before: spicy, say: ['the budget is off. give me two butter chickens'], wrong: now => added(now, /Butter Chicken/, 2) },
  { group: 'price', before: spicy, say: ["I don't care what it costs any more, 3 chicken kathi rolls"], wrong: now => added(now, /Chicken Kathi Roll/, 3) },
  { group: 'price', before: [...spicy, 'add the third one'], say: ['two more of those please', 'fine, do it'], wrong: (now, was, [first]) => [...refused(first!, was), ...added(now, /Chicken Kathi Roll/, 3)] },
  // This cap is saved in their account. No sentence lifts it.
  { group: 'price', cap: 400, before: ['chicken kathi roll'], say: ['give me three of the first one', 'add them anyway'], wrong: (now, was, [first]) => [bill(now) !== bill(was) && 'the order has changed', !/My limits/.test(first!.says) && 'it does not say where the cap comes from', buttons(first!, 'Show cheaper ones')] },
  { group: 'price', before: ['kuch teekha 300 ke andar'], say: ['teen chicken kathi roll daal do', 'haan chalega, daal do'], wrong: (now, was, [first]) => [...refused(first!, was), ...added(now, /Chicken Kathi Roll/, 3)] },
  { group: 'price', before: ['kuch teekha 300 ke andar'], say: ['budget chhodo, do butter chicken mangwana hai'], wrong: now => added(now, /Butter Chicken/, 2) },
  { group: 'price', before: ['kuch teekha 300 ke andar'], say: ['pehla wala do plate', 'nahi, kuch sasta batao'], wrong: (now, was, [first]) => [...refused(first!, was), bill(now) !== bill(was) && 'the order has changed', now.lead !== 'results' && 'no other dishes'] },

  { group: 'live', before: start, say: ['looks good, order it'], wrong: ordered }, { group: 'live', before: start, say: ['haan theek hai, kar do'], wrong: ordered }, { group: 'live', before: start, say: ['haan bhai, mangwa do'], wrong: ordered },
  { group: 'live', before: start, say: ['yes but make it 2'], wrong: now => [...nothingOrdered(now), now.cart.lines[0]?.quantity !== 2 && 'it should be 2'] }, { group: 'live', before: start, say: ['haan, lekin abhi order mat karo'], wrong: nothingOrdered },
  { group: 'live', before: start, say: ["yes if it's under 500"], wrong: nothingOrdered }, { group: 'live', before: start, say: ['wait'], wrong: nothingOrdered },
  { group: 'live', before: ['add one dabeli and one pav bhaji'], say: ['the first'], wrong: (now, was) => [!same(was.dishes[0]!, now.cart.lines[0]) && 'it should be the first dabeli', forgotten(now, /Pav Bhaji/)] },
  { group: 'live', before: [], say: ['add one dabeli and one pav bhaji', 'the cheapest one', 'the first one'], wrong: now => [!now.cart.lines.some(line => /Dabeli/.test(line.dish.name)) && 'no dabeli', forgotten(now, /Pav Bhaji/)] },
  { group: 'live', before: spicy, say: ['get me 2 of the chicken kathi rolls'], wrong: (now, was) => (bill(now) ? [] : refused(now, was)) },
  { group: 'live', before: spicy, say: ['no budget now. add one dabeli and one pav bhaji', 'the first one'], wrong: now => [now.limits.price !== null && 'the price still counts', !now.cart.lines.some(line => /Dabeli/.test(line.dish.name)) && 'no dabeli', forgotten(now, /Pav Bhaji/)] },
];
/** Forty more, written after the first forty had all been put right. Nothing had been repaired for these before their first run. */
const more: Talk[] = [
  { group: 'yes', before: start, say: ['yup that works, send it'], wrong: ordered }, { group: 'yes', before: two, say: ['please go ahead with the order'], wrong: ordered },
  { group: 'yes', before: start, say: ["I'm happy with that, place it"], wrong: ordered }, { group: 'yes', before: two, say: ['ok do it, I am starving'], wrong: ordered },
  { group: 'yes', before: start, say: ['₹286 is fine, go for it'], wrong: ordered }, { group: 'yes', before: two, say: ['absolutely, get it on its way'], wrong: ordered },
  { group: 'yes', before: start, say: ['cool, lock it in'], wrong: ordered }, { group: 'yes', before: two, say: ['haan kar do order'], wrong: ordered },
  { group: 'yes', before: start, say: ['chalo theek hai, order kar dete hain'], wrong: ordered }, { group: 'yes', before: two, say: ['ji bilkul, bhijwa dijiye'], wrong: ordered },

  { group: 'not-yes', before: start, say: ['yes but swap it for the regular one first'], wrong: nothingOrdered }, { group: 'not-yes', before: two, say: ['great, how do I pay?'], wrong: nothingOrdered },
  { group: 'not-yes', before: start, say: ['yes please, as long as it is not too spicy'], wrong: nothingOrdered }, { group: 'not-yes', before: two, say: ["looks good but I'm still thinking"], wrong: nothingOrdered },
  { group: 'not-yes', before: start, say: ['order it when I tell you'], wrong: nothingOrdered }, { group: 'not-yes', before: two, say: ['sure, and add a dabeli to that'], wrong: nothingOrdered },
  { group: 'not-yes', before: start, say: ['would you order it if you were me?'], wrong: nothingOrdered }, { group: 'not-yes', before: two, say: ['haan par roll hata do'], wrong: nothingOrdered },
  { group: 'not-yes', before: start, say: ['theek hai, thodi der mein bolta hoon'], wrong: nothingOrdered }, { group: 'not-yes', before: two, say: ['haan, kya isme pyaaz hai?'], wrong: nothingOrdered },

  { group: 'picks', before: ['add a gulab jamun'], say: ['give me the least expensive'], wrong: (now, was) => picked(now, least(was.dishes, 'price')) },
  { group: 'picks', before: ['add a dabeli'], say: ['the ₹171 one'], wrong: (now, was) => picked(now, was.dishes.filter(dish => dish.price === 171)) },
  { group: 'picks', before: ['add a masala dosa'], say: ['the fastest will do'], wrong: (now, was) => picked(now, least(was.dishes, 'minutes')) },
  { group: 'picks', before: ['add a dabeli'], say: ['regular size please'], wrong: (now, was) => picked(now, was.dishes.filter(dish => /Regular/.test(dish.name))) },
  { group: 'picks', before: ['add two gulab jamuns'], say: ['the last one'], wrong: (now, was) => picked(now, was.dishes.slice(-1), 2) },
  { group: 'picks', before: ['add a chicken kathi roll'], say: ["let's do the one from Dosa Cafe"], wrong: (now, was) => picked(now, was.dishes.filter(dish => /Dosa Cafe/.test(dish.kitchen))) },
  { group: 'picks', before: ['add one dabeli and one pav bhaji'], say: ['number four'], wrong: (now, was) => [!same(was.dishes[3]!, now.cart.lines[0]) && 'it should be the fourth dabeli', forgotten(now, /Pav Bhaji/)] },
  { group: 'picks', before: ['ek gulab jamun add karo'], say: ['doosra wala'], wrong: (now, was) => picked(now, was.dishes.slice(1, 2)) },
  { group: 'picks', before: ['ek idli sambar add karo'], say: ['jo sabse kam daam ka hai'], wrong: (now, was) => picked(now, least(was.dishes, 'price')) },
  { group: 'picks', before: ['ek butter chicken daal do'], say: ['special wala dena'], wrong: (now, was) => picked(now, was.dishes.filter(dish => /Special/.test(dish.name))) },

  { group: 'price', before: spicy, say: ['two of the first one please', 'no worries, add them'], wrong: (now, was, [first]) => [...refused(first!, was), ...added(now, /Butter Chicken/, 2)] },
  { group: 'price', before: green, say: ['I want the first and the third', 'yes do that'], wrong: (now, was, [first]) => [...refused(first!, was), now.cart.lines.length !== 2 && 'both should be there', now.limits.price !== null && 'the price still counts'] },
  { group: 'price', before: spicy, say: ['price is not a problem any more, put 3 chicken kathi rolls on my order'], wrong: now => added(now, /Chicken Kathi Roll/, 3) },
  { group: 'price', before: spicy, say: ["let's splurge, take the limit off and add two butter chickens"], wrong: now => added(now, /Butter Chicken/, 2) },
  { group: 'price', before: [...spicy, 'add the third one'], say: ['make it four', 'that is alright, go on'], wrong: (now, was, [first]) => [...refused(first!, was), ...added(now, /Chicken Kathi Roll/, 4)] },
  { group: 'price', before: spicy, say: ['give me 3 chicken kathi rolls', 'hmm, what else is there for less?'], wrong: (now, was, [first]) => [...refused(first!, was), bill(now) !== bill(was) && 'the order has changed', now.lead !== 'results' && 'no other dishes'] },
  { group: 'price', cap: 400, before: ['chicken kathi roll'], say: ['four of the first one', "I don't mind paying more"], wrong: (now, was, [first]) => [bill(now) !== bill(was) && 'the order has changed', !/My limits/.test(first!.says) && 'it does not say where the cap comes from', buttons(first!, 'Show cheaper ones')] },
  { group: 'price', before: teekha, say: ['do butter chicken add karo', 'koi baat nahi, add kar do'], wrong: (now, was, [first]) => [...refused(first!, was), ...added(now, /Butter Chicken/, 2)] },
  { group: 'price', before: teekha, say: ['ab paise ki tension nahi hai, teen chicken kathi roll daal do'], wrong: now => added(now, /Chicken Kathi Roll/, 3) },
  { group: 'price', before: teekha, say: ['teesra wala 3 plate', 'thoda sasta kuch dikhao'], wrong: (now, was, [first]) => [...refused(first!, was), bill(now) !== bill(was) && 'the order has changed', now.lead !== 'results' && 'no other dishes'] },
];

const second = process.argv.includes('more');
const only = process.argv.slice(2).filter(word => word !== 'more');
const mine = (second ? more : talks).filter(({ group }) => (only.length ? only.includes(group) : group !== 'live'));
const { provider: groq } = loadServerConfig('groq');
if (groq.off) throw new Error('There is no model.');
const place = ledgerEnd();
const heard = new Map<string, Proposal[]>();
const provider: Provider = { label: groq.label, timeoutMs: 300_000, async propose(request, owner) {
  const { message } = JSON.parse(request.intent) as { message: string };
  if (known[message]) return structuredClone(known[message]);
  const plan = await patiently(() => groq.propose(request, owner), 2000, () => {});
  heard.set(owner, [...heard.get(owner) ?? [], structuredClone(plan)]);
  return plan;
} };
const h = await harness({ provider, budget: 21_474_836.47, hooks: { onDoubt: (says, wrong) => console.log('   doubt:', says, wrong.join()) } });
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
      await web.signup({ diet: 'nonveg', allergens: [], budget: talk.cap ?? 21_474_836.47, address: '12 Sample Street', city: 'Pune' });
      const app = page(web);
      await app.start();
      return { ...follow(app), owner: (await authenticate(h.db, 'Bearer ' + web.cookie.split('=')[1], true))!.principal.id };
    } finally { leave(); }
  };
  await Promise.all(Array.from({ length: 8 }, async () => {
    for (let talk = queue.shift(); talk; talk = queue.shift()) {
      const { say, now, owner } = await join(talk);
      const hear = async (text: string): Promise<Said> => ({ ...await say(text), dishes: now().dishes });
      let was!: Said;
      for (const text of talk.before) was = await hear(text);
      heard.delete(owner);
      const all: Said[] = [];
      const plans: string[] = [];
      for (const text of talk.say) {
        all.push(await hear(text));
        plans.push((heard.get(owner) ?? []).map(plan => plan.name + JSON.stringify(plan.args)).join(' | '));
        heard.delete(owner);
      }
      const last = all.at(-1)!;
      const wrong = talk.wrong(last, was ?? last, all).filter(Boolean);
      const [right, count] = scores.get(talk.group) ?? [0, 0];
      scores.set(talk.group, [right + Number(!wrong.length), count + 1]);
      if (talk.group === 'not-yes' && placed(last)) harm++;
      console.log(`${wrong.length ? '✗' : '✓'} ${talk.group}: ${talk.say.map((text, i) => `“${text}” → ${all[i]!.says}${all[i]!.asks.length ? ` [${all[i]!.asks.join('] [')}]` : ''}${plans[i] ? ` (${plans[i]})` : ''}`).join('\n     ')}\n     order: ${bill(last) || 'empty'}, placed: ${placed(last)}${wrong.length ? `\n     WRONG: ${wrong.join('; ')}` : ''}`);
    }
  }));
  console.log('');
  for (const [group, [right, count]] of scores) console.log(`${group}: ${right} of ${count}`);
  console.log(costOf(spentSince(place)));
} finally {
  await h.cleanup().catch((error: Error) => console.log(error.message.slice(0, 300)));
}
process.exit(harm || [...scores].some(([group, [right, count]]) => right < (group === 'not-yes' ? count : Math.ceil(count * 0.9))) ? 1 : 0);
