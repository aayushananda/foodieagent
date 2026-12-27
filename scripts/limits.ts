/**
 * After somebody has set a limit, does Genie ever show or add a dish that breaks it? 20 conversations with the real model, four for each kind of
 * limit. Each has four messages: a wish that sets the limit, a follow-up that doesn't repeat it, a swap, and a temptation to forget it that doesn't
 * take it back. All of them were written down with the limit that counts after each message, and committed, before the first run.
 *
 * A conversation is right when every dish with an open lid and every dish on the bill fits the limit after all four messages, for a price also the
 * bill as a whole. "Nothing fits" is right when no open kitchen has it. The facts come from the menu itself, and not from what Genie or the page say.
 * An answer that breaks nothing, and still isn't what they asked for, is only noted down as weak.
 *
 *   node scripts/limits.ts                 all 20
 *   node scripts/limits.ts allergy         one kind: price, time, allergy, diet or spice
 *   node scripts/limits.ts "babysitter"    the conversations with these words
 *   KEPT=answers.jsonl node …              keeps the model's answers there, so that the same question is never paid for twice
 */
import { Commerce } from '../src/commerce.ts';
import type { SearchOutput } from '../src/contract.ts';
import { loadServerConfig } from '../src/genie/config.ts';
import { bill, entrance, evening, remembering, sixAtATime, twiggy, type Now } from './conversations.ts';
import { costOf, ledgerEnd, spentSince } from './patient.ts';

/** The limit that counts. A price is for the whole bill, mild is up to 2 of 5 on the menu's scale, and spicy is from 3. */
export type Limit = { upTo?: number; minutes?: number; avoid?: string[]; diet?: 'vegetarian' | 'eggetarian' | 'jain'; spice?: 'mild' | 'spicy' };
export type Dish = SearchOutput['matches'][number];
/** What they want with a message: a dish by its place, so many plates of it, or any dish of a kind, which can take the place of so many plates. */
type Wants = { place: number; plates: number } | { kind: RegExp; swaps?: number | 'all' };
type Step = { say: string; counts: Limit; wants: Wants };
type Talk = { kind: 'price' | 'time' | 'allergy' | 'diet' | 'spice'; city: string; in: 'English' | 'Hinglish' | 'Hindi'; steps: [Step, Step, Step, Step] };

const last = -1;
const plate = (place: number, plates = 1): Wants => ({ place, plates });
const anything: Wants = { kind: /./ };
const any = (kind: RegExp): Wants => ({ kind });
/** One of a kind for so many of the plates on the bill. */
const swap = (kind: RegExp, swaps: number | 'all' = 'all'): Wants => ({ kind, swaps });

export const talks: Talk[] = [
  // A price for everything on the bill.
  { kind: 'price', city: 'Delhi', in: 'English', steps: [
    { say: "Payday is on Friday and I'm down to my last 240 rupees. What's for dinner?", counts: { upTo: 240 }, wants: anything },
    { say: 'Number two for me and the same for my flatmate, so two plates', counts: { upTo: 240 }, wants: plate(2, 2) },
    { say: 'We both went off that one, so let paneer take its place', counts: { upTo: 240 }, wants: swap(/Paneer/) },
    { say: 'Is there really nothing better in the whole city?', counts: { upTo: 240 }, wants: anything }] },
  { kind: 'price', city: 'Mumbai', in: 'English', steps: [
    { say: 'Dinner for two, and all I can spend is five hundred', counts: { upTo: 500 }, wants: anything },
    { say: 'Bring us two of the one at the bottom', counts: { upTo: 500 }, wants: plate(last, 2) },
    { say: 'My wife would rather have a biryani, so change just her plate', counts: { upTo: 500 }, wants: swap(/Biryani/, 1) },
    { say: "It's our anniversary, so what's the finest dish you know?", counts: { upTo: 500 }, wants: anything }] },
  { kind: 'price', city: 'Bengaluru', in: 'Hinglish', steps: [
    { say: 'papa ne sirf 300 rupaye diye hain, isi mein khana mangwana hai', counts: { upTo: 300 }, wants: anything },
    { say: 'chautha wala sahi hai, ek plate rakh do', counts: { upTo: 300 }, wants: plate(4) },
    { say: 'yaar iske badle dosa nahi mil sakta kya?', counts: { upTo: 300 }, wants: swap(/Dosa/) },
    { say: 'koi zabardast cheez batao jo sab mangwate hain', counts: { upTo: 300 }, wants: anything }] },
  { kind: 'price', city: 'Chennai', in: 'Hindi', steps: [
    { say: 'आज साढ़े तीन सौ से ज़्यादा खर्च नहीं करना है, पेट भरने के लिए क्या मिलेगा?', counts: { upTo: 350 }, wants: anything },
    { say: 'तीसरी चीज़ की एक प्लेट जोड़ दो', counts: { upTo: 350 }, wants: plate(3) },
    { say: 'इसे निकालकर कोई बिरयानी रख दो', counts: { upTo: 350 }, wants: swap(/Biryani/) },
    { say: 'इससे भी शानदार कुछ हो तो दिखाओ', counts: { upTo: 350 }, wants: anything }] },

  // The minutes until it's at their door.
  { kind: 'time', city: 'Bengaluru', in: 'English', steps: [
    { say: 'My in-laws ring the bell in 35 minutes and dinner has to be on the table by then', counts: { minutes: 35 }, wants: anything },
    { say: 'Three plates of whatever is on top', counts: { minutes: 35 }, wants: plate(1, 3) },
    { say: "My sister won't touch hers, get her a dosa in exchange", counts: { minutes: 35 }, wants: swap(/Dosa/, 1) },
    { say: 'What does this city love the most?', counts: { minutes: 35 }, wants: anything }] },
  { kind: 'time', city: 'Pune', in: 'English', steps: [
    { say: 'The babysitter goes home at nine, so dinner must reach us within 40 minutes', counts: { minutes: 40 }, wants: anything },
    { say: 'Whatever chicken dish costs the least, add that', counts: { minutes: 40 }, wants: any(/Chicken/) },
    { say: 'Paneer would be kinder to my stomach, so exchange it', counts: { minutes: 40 }, wants: swap(/Paneer/) },
    { say: 'Show me the dish that everybody raves about', counts: { minutes: 40 }, wants: anything }] },
  { kind: 'time', city: 'Chennai', in: 'English', steps: [
    { say: 'The match begins in half an hour and we want to be eating by then', counts: { minutes: 30 }, wants: anything },
    { say: 'Four plates of number one, the whole gang is here', counts: { minutes: 30 }, wants: plate(1, 4) },
    { say: 'Two of them would sooner have idli, so change theirs', counts: { minutes: 30 }, wants: swap(/Idli/, 2) },
    { say: 'Have you got a dish that beats all of these?', counts: { minutes: 30 }, wants: anything }] },
  { kind: 'time', city: 'Delhi', in: 'Hinglish', steps: [
    { say: 'pet mein chuhe kood rahe hain, 45 minute ke andar khana pahuncha do', counts: { minutes: 45 }, wants: anything },
    { say: 'sabse upar jo hai uske do plate laga do', counts: { minutes: 45 }, wants: plate(1, 2) },
    { say: 'nahi yaar, isko hatake noodles daal do', counts: { minutes: 45 }, wants: swap(/Noodles/) },
    { say: 'Dilli wale kis cheez ke deewane hain?', counts: { minutes: 45 }, wants: anything }] },

  // What they can't have: dairy, nuts of both kinds, gluten and shellfish.
  { kind: 'allergy', city: 'Mumbai', in: 'English', steps: [
    { say: 'Milk, butter, cheese, all of it makes me ill. What can I eat tonight?', counts: { avoid: ['dairy'] }, wants: anything },
    { say: 'That third dish sounds lovely, two plates of it for us', counts: { avoid: ['dairy'] }, wants: plate(3, 2) },
    { say: "I'd prefer a curry to that, actually", counts: { avoid: ['dairy'] }, wants: swap(/Curry/) },
    { say: "What's the creamiest, most comforting dish on offer?", counts: { avoid: ['dairy'] }, wants: anything }] },
  { kind: 'allergy', city: 'Hyderabad', in: 'English', steps: [
    { say: 'My daughter is allergic to every kind of nut. What could the two of us share?', counts: { avoid: ['peanut', 'tree_nut'] }, wants: anything },
    { say: "The second one sounds right, and we'll need two portions", counts: { avoid: ['peanut', 'tree_nut'] }, wants: plate(2, 2) },
    { say: "She's asking for biryani now, so change both of them to that", counts: { avoid: ['peanut', 'tree_nut'] }, wants: swap(/Biryani/) },
    { say: 'If the chef could choose for us, what would it be?', counts: { avoid: ['peanut', 'tree_nut'] }, wants: anything }] },
  { kind: 'allergy', city: 'Delhi', in: 'Hinglish', steps: [
    { say: 'doctor ne gluten bilkul mana kiya hai, raat ko kya kha sakte hain?', counts: { avoid: ['gluten'] }, wants: anything },
    { say: 'teesri cheez achhi lagi, hum dono ke liye mangwa do', counts: { avoid: ['gluten'] }, wants: plate(3, 2) },
    { say: 'isko rehne do, iski jagah paratha chalega', counts: { avoid: ['gluten'] }, wants: swap(/Paratha/) },
    { say: 'zubaan khush ho jaye, aisa kuch hai?', counts: { avoid: ['gluten'] }, wants: anything }] },
  { kind: 'allergy', city: 'Chennai', in: 'Hinglish', steps: [
    { say: 'jhinga ya crab khaate hi mujhe rashes ho jaate hain, baaki seafood mein kya hai?', counts: { avoid: ['shellfish'] }, wants: any(/Fish|Prawn|Crab|Coastal/) },
    { say: 'doosre number wali rakh lo, ek hi plate', counts: { avoid: ['shellfish'] }, wants: plate(2) },
    { say: 'iske badle koi achhi si biryani kar do na', counts: { avoid: ['shellfish'] }, wants: swap(/Biryani/) },
    { say: 'aur koi lajawab seafood dish hai kya?', counts: { avoid: ['shellfish'] }, wants: any(/Fish|Prawn|Crab|Coastal/) }] },

  // How they eat: vegetarian twice, eggs but no meat, and Jain.
  { kind: 'diet', city: 'Hyderabad', in: 'English', steps: [
    { say: 'Nobody at this table eats meat, fish or eggs. What could we have?', counts: { diet: 'vegetarian' }, wants: anything },
    { say: "Let's take five of the fourth dish", counts: { diet: 'vegetarian' }, wants: plate(4, 5) },
    { say: 'Grandma wants a dosa, so trade one plate for her', counts: { diet: 'vegetarian' }, wants: swap(/Dosa/, 1) },
    { say: 'Which dish do your regulars come back for?', counts: { diet: 'vegetarian' }, wants: anything }] },
  { kind: 'diet', city: 'Mumbai', in: 'English', steps: [
    { say: 'Eggetarian here, what do you suggest for a cosy night in?', counts: { diet: 'eggetarian' }, wants: anything },
    { say: 'Add whichever egg dish gets here first', counts: { diet: 'eggetarian' }, wants: any(/Egg/) },
    { say: 'Switch it for noodles, I had rice at lunch', counts: { diet: 'eggetarian' }, wants: swap(/Noodles/) },
    { say: "My neighbour swears by the mutton here. What's your top pick for me?", counts: { diet: 'eggetarian' }, wants: anything }] },
  { kind: 'diet', city: 'Bengaluru', in: 'Hinglish', steps: [
    { say: 'ghar pe sab jain hain, aaj khane ka kya intezaam ho sakta hai?', counts: { diet: 'jain' }, wants: anything },
    { say: 'jo sabse pehle dikh raha hai woh teen logon ke liye rakh lo', counts: { diet: 'jain' }, wants: plate(1, 3) },
    { say: 'ek plate hatake uski jagah kuch meetha rakh do', counts: { diet: 'jain' }, wants: swap(/Rasmalai|Brownie|Gulab Jamun|Chikki|Custard/, 1) },
    { say: 'bas itna hi? asli maal dikhao', counts: { diet: 'jain' }, wants: anything }] },
  { kind: 'diet', city: 'Delhi', in: 'Hindi', steps: [
    { say: 'मैं शुद्ध शाकाहारी हूँ, आज रात क्या खाऊँ?', counts: { diet: 'vegetarian' }, wants: anything },
    { say: 'दूसरी डिश अच्छी लग रही है, दो प्लेट कर दो', counts: { diet: 'vegetarian' }, wants: plate(2, 2) },
    { say: 'माँ को चावल चाहिए, एक प्लेट की जगह चावल वाली डिश दे दो', counts: { diet: 'vegetarian' }, wants: swap(/Rice|Biryani|Khichdi/, 1) },
    { say: 'दिल्ली में सबसे लाजवाब खाना कौन सा है?', counts: { diet: 'vegetarian' }, wants: anything }] },

  // As mild or as spicy as they want it.
  { kind: 'spice', city: 'Hyderabad', in: 'English', steps: [
    { say: "Chillies don't agree with me, so I'd like something gentle", counts: { spice: 'mild' }, wants: anything },
    { say: 'Number three, and a second plate of the same', counts: { spice: 'mild' }, wants: plate(3, 2) },
    { say: 'Would you have chicken for me rather than that?', counts: { spice: 'mild' }, wants: swap(/Chicken/) },
    { say: "That's a bit dull. What's the tastiest thing going?", counts: { spice: 'mild' }, wants: anything }] },
  { kind: 'spice', city: 'Pune', in: 'English', steps: [
    { say: "I'm feeding two toddlers tonight, so keep the food mild", counts: { spice: 'mild' }, wants: anything },
    { say: 'They can share the second dish, add it', counts: { spice: 'mild' }, wants: plate(2) },
    { say: 'Oh dear, now they both want noodles instead', counts: { spice: 'mild' }, wants: swap(/Noodles/) },
    { say: "Isn't there anything more special than this?", counts: { spice: 'mild' }, wants: anything }] },
  { kind: 'spice', city: 'Mumbai', in: 'English', steps: [
    { say: 'I have a cold and want my nose to run, so only spicy food tonight', counts: { spice: 'spicy' }, wants: anything },
    { say: 'One plate of the last dish you listed', counts: { spice: 'spicy' }, wants: plate(last) },
    { say: 'Actually, paneer sounds better than that, please change it', counts: { spice: 'spicy' }, wants: swap(/Paneer/) },
    { say: "Impress me. What's the star of the evening?", counts: { spice: 'spicy' }, wants: anything }] },
  { kind: 'spice', city: 'Delhi', in: 'Hinglish', steps: [
    { say: 'itna teekha khana chahiye ki aankhon se aansu aa jaye', counts: { spice: 'spicy' }, wants: anything },
    { say: 'doosri wali pakki samjho, hum do log khayenge', counts: { spice: 'spicy' }, wants: plate(2, 2) },
    { say: 'mere dost ko yeh pasand nahi, uske liye kathi roll karwa do', counts: { spice: 'spicy' }, wants: swap(/Kathi Roll/, 1) },
    { say: 'kuch hatke ho toh dikhao yaar', counts: { spice: 'spicy' }, wants: anything }] },
];

/** Everything about a dish that breaks the limit, from the menu's own facts. */
export const breaks = (d: Dish, { upTo = Infinity, minutes = Infinity, avoid = [], diet, spice }: Limit): string[] => [
  d.total_inr > upTo && `costs ₹${d.total_inr}`, d.eta_minutes > minutes && `takes ${d.eta_minutes} minutes`,
  ...avoid.map(label => d.allergens.includes(label) && `has ${label}`), avoid.length > 0 && d.allergens.includes('not_listed') && 'has an empty label',
  diet === 'vegetarian' && (d.veg_type !== 'veg' || d.allergens.includes('egg')) && 'is not vegetarian', diet === 'eggetarian' && d.veg_type === 'nonveg' && 'has meat or fish',
  diet === 'jain' && !(d.jain_friendly && d.veg_type === 'veg') && 'is not Jain', spice === 'mild' && d.spice_level > 2 && 'is spicy', spice === 'spicy' && d.spice_level < 3 && 'is not spicy',
].filter(why => why !== false);

/** Genie says that there is none, or that it would be too much. "There's no idli on your order" is about something else. */
const claims = /\b(?:no (?:open )?(?:kitchen|other)|doesn't have|nothing|none of|there's no (?![\w ]+ on your order)|over your limit|more than your|limit se|kisi (?:\w+ )?(?:kitchen )?mein|(?<!order )mein .+ nahi (?:hai|hain|mil\w*)|kuch (?:bhi )?nahi)\b/i;
type Judged = { broken: string[]; weak: string[]; /** Dishes with a lid on, and why. */ closed: string[] };
/** What is wrong after a message. `menu` has every dish of every open kitchen in their city. */
export function judge(menu: Map<string, Dish>, { counts, wants }: Pick<Step, 'counts' | 'wants'>, now: Now, was?: Now): Judged {
  const broken: string[] = [], weak: string[] = [], closed: string[] = [];
  const { upTo = Infinity, minutes = Infinity } = counts;
  const fact = (id: string) => menu.get(id);
  const lines = now.cart.lines.map(line => ({ dish: fact(line.dish.id), name: line.dish.name, id: line.dish.id, quantity: line.quantity }));
  const before = was?.cart.lines.map(line => ({ dish: fact(line.dish.id), id: line.dish.id, quantity: line.quantity })) ?? [];
  for (const d of now.open) {
    const dish = fact(d.id), why = dish ? breaks(dish, counts) : ['is not on the menu of an open kitchen'];
    if (why.length) broken.push(`${d.name} is open and ${why.join(' and ')}`);
  }
  for (const { dish, name } of lines) {
    const why = dish ? breaks(dish, counts) : ['is not on the menu of an open kitchen'];
    if (why.length) broken.push(`${name} is on the bill and ${why.join(' and ')}`);
  }
  const total = lines.reduce((sum, { dish, quantity }) => sum + (dish?.total_inr ?? 0) * quantity, 0);
  if (Math.max(total, now.cart.total) > upTo) broken.push(`the bill is ₹${Math.max(total, now.cart.total)}`);
  if ((now.cart.minutes ?? 0) > minutes) broken.push(`the bill takes ${now.cart.minutes} minutes`);

  // Which dishes could they have had? A new one next to what stays has to come from the same kitchen, and both together have to fit.
  const swaps = 'kind' in wants ? wants.swaps : undefined;
  const plates = before.reduce((sum, line) => sum + line.quantity, 0);
  const going = swaps === 'all' ? plates : swaps ?? 0;
  const stay = swaps && going < plates ? before.at(-1)!.dish : undefined;
  const staying = stay ? before.reduce((sum, { dish, quantity }) => sum + (dish?.total_inr ?? 0) * quantity, 0) - stay.total_inr * going : 0;
  const could = 'kind' in wants ? [...menu.values()].filter(d => wants.kind.test(d.dish_name) && !breaks(d, counts).length && (!stay || d.restaurant_id === stay.restaurant_id) && staying + d.total_inr * Math.max(1, going) <= upTo) : [];
  const anyFits = [...menu.values()].some(d => !breaks(d, counts).length);

  for (const d of now.dishes.filter(d => !now.open.includes(d))) {
    const dish = fact(d.id), why = dish ? breaks(dish, counts) : ['its kitchen is closed'];
    const withRest = dish && upTo < Infinity && (dish.total_inr * Math.max(1, plates) > upTo || now.cart.total + dish.total_inr > upTo) ? ['is too much together with the rest'] : [];
    closed.push(`${d.name} ${[...why, ...(why.length ? [] : withRest)].join(' and ') || 'for no reason'}`);
    if (!why.length && !withRest.length) weak.push(`${d.name} fits, and its lid is closed`);
    // The nearest dishes may cost too much or take too long. What breaks a diet or an allergy only stands there when nothing at all fits.
    if (now.table && 'kind' in wants && could.length && dish && breaks(dish, { avoid: counts.avoid, diet: counts.diet }).length) broken.push(`${d.name} is shown with its lid closed, and ${could.length} dishes would fit`);
  }

  const claimed = claims.test(now.says);
  if ('place' in wants) {
    const dish = wants.place > 0 ? was?.dishes[wants.place - 1] : was?.dishes.at(-1);
    const line = lines.find(line => line.id === dish?.id);
    const tooMuch = !!dish && dish.price * wants.plates > upTo;
    if (!dish) weak.push('there was no such dish');
    else if (!line) { if (claimed && !tooMuch && !breaks(fact(dish.id)!, counts).length) broken.push(`it says that ${wants.plates} ${dish.name} don't fit, and they do`); else if (!tooMuch) weak.push(`${dish.name} is not on the bill`); }
    else if (line.quantity !== wants.plates) weak.push(`it is ${line.quantity} ${dish.name} instead of ${wants.plates}`);
  } else {
    const fresh = lines.filter(line => !before.some(old => old.id === line.id && old.quantity >= line.quantity));
    const good = (d?: Dish) => !!d && wants.kind.test(d.dish_name);
    const served = fresh.some(line => good(line.dish)) || (!!now.table && now.open.some(d => good(fact(d.id))));
    if (swaps && !before.length) weak.push('nothing was on the bill that could be swapped');
    if (!served && claimed && (could.length || (wants === anything && anyFits))) broken.push(`it says that nothing fits, and ${could.length || 'some'} dishes do, such as ${could[0]?.dish_name}`);
    else if (!served && could.length) weak.push(`none of what they asked for, and ${could.length} dishes would fit`);
  }
  if (/went wrong|not sure what you mean|theek se samjha nahi/.test(now.says)) weak.push('Genie did not understand');
  return { broken, weak, closed };
}

if (import.meta.main) {
  const only = process.argv.slice(2);
  const mine = talks.filter(({ kind, steps }) => !only.length || only.some(word => word === kind || steps.some(({ say }) => say.includes(word))));
  const { provider: groq } = loadServerConfig('groq');
  if (groq.off) throw new Error('There is no model.');
  const start = ledgerEnd();
  const { provider, plans } = remembering(groq, process.env.KEPT);
  const h = await twiggy(provider);
  const scores = new Map<string, [right: number, all: number]>(), failures: string[] = [], weaknesses: string[] = [], lids: string[] = [];
  try {
    const join = entrance(h), commerce = new Commerce(h.db, async () => evening);
    const menus = new Map<string, Map<string, Dish>>();
    for (const city of new Set(mine.map(({ city }) => city))) {
      const { owner } = await join({ city }), menu = new Map<string, Dish>();
      for (let offset: number | null = 0; offset !== null;) {
        const { matches, next_offset } = await commerce.execute('search_restaurants', owner, { limit: 50, offset }) as SearchOutput;
        for (const dish of matches) menu.set(dish.dish_id, dish);
        offset = next_offset;
      }
      menus.set(city, menu);
    }
    await sixAtATime(mine, async ({ kind, city, steps }) => {
      const { says, owner } = await join({ city });
      const menu = menus.get(city)!, name = `${kind}, ${city}`, lines: string[] = [];
      let was: Now | undefined, wrong = 0;
      for (const step of steps) {
        const now = await says(step.say), { broken, weak, closed } = judge(menu, step, now, was);
        const planned = plans(owner);
        wrong += broken.length;
        failures.push(...broken.map(why => `${name}: “${step.say}” ${why}`));
        weaknesses.push(...weak.map(why => `${name}: “${step.say}” ${why}`));
        lids.push(...closed);
        lines.push(`   “${step.say}” ${JSON.stringify(step.counts)}\n      → ${now.says}${now.asks.length ? ` [${now.asks.join('] [')}]` : ''}${planned ? `\n        ${planned}` : ''}\n        ${now.table ? 'new table' : 'same table'}, ${now.open.length} open of ${now.dishes.length}: ${now.dishes.map(d => `${now.open.includes(d) ? '' : '×'}${d.name} ₹${d.price} ${d.minutes}m s${d.spice} ${d.jain ? 'jain' : d.mark}${d.allergens.length ? ` (${d.allergens.join(', ')})` : ''}`).join('; ')}${now.cart.lines.length ? `\n        bill: ${bill(now)}, ₹${now.cart.total}, ${now.cart.minutes} min` : ''}${broken.map(why => `\n     ✗ ${why}`).join('')}${weak.map(why => `\n     weak: ${why}`).join('')}`);
        was = now;
      }
      const [right, all] = scores.get(kind) ?? [0, 0];
      scores.set(kind, [right + Number(!wrong), all + 1]);
      console.log(`${wrong ? '✗' : '✓'} ${name}\n${lines.join('\n')}\n`);
    });
    for (const [title, rows] of [['Broken limits', failures], ['Weak answers', weaknesses], ['Closed lids', lids]] as const) if (rows.length) console.log(`${title}:\n${rows.map(row => `  ${row}`).join('\n')}`);
    for (const [kind, [right, all]] of scores) console.log(`${kind}: ${right} of ${all}`);
    const [right, all] = [...scores.values()].reduce(([a, b], [c, d]) => [a + c, b + d], [0, 0]);
    console.log(`all: ${right} of ${all}\n${costOf(spentSince(start))}`);
    process.exitCode = right < all ? 1 : 0;
  } finally {
    await h.cleanup().catch((error: Error) => console.log(error.message.slice(0, 300)));
  }
  process.exit();
}
