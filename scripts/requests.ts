/**
 * What people ask, by the field of the menu they ask about and the way they put it. Every box has three requests: a plain one, a
 * casual one with a typo, and one in Hinglish. Each has the plan that Genie's model should make of it, written before it was run,
 * and what the answer has to say. `docs/AUDIT.md` shows the table, `test/requests.test.ts` runs all of them without a model, and
 * `scripts/live-requests.ts` asks the real one.
 */
import type { ChangeArgs, FindArgs, LookArgs } from '../src/genie/plan.ts';
import { has, is, isFree, type Dish } from './audit-answers.ts';

export const ways = ['with', 'without', 'less than', 'more than', 'the most or least', 'which of these', 'does this', 'compare', 'and/or', 'a follow-up', 'changing their mind'] as const;
export type Way = (typeof ways)[number];
export type Plan = { name: 'find'; args: FindArgs } | { name: 'look'; args: LookArgs } | { name: 'change'; args: ChangeArgs };

/** What is in front of them when they ask. */
export type See = { table: Dish[]; bill: { dish: Dish; count: number }[]; menu: Dish[] };
/** What the answer has to say, or what has to be on the bill afterwards. */
export type Right = {
  /** These fit the question, and these don't. */
  yes?: Dish[]; no?: Dish[];
  /** Each of these dishes with what has to be said about it. */
  tells?: [Dish, string][];
  /** One of these dishes, because they are all as good, with what has to be said about it. */
  best?: [Dish[], string];
  says?: RegExp;
  bill?: [Dish, number][];
};
type Table = { say: string; find: FindArgs };
export type Box = {
  field: string; way: Way;
  /** Pune, unless something else is said here. It is half past seven in the evening. */
  city?: string;
  /** What they looked for before, which dishes are on the bill by their place on that table, and whether they have ordered. */
  table?: Table; bill?: [place: number, count: number][]; ordered?: boolean;
  /** The plain one, the casual one and the one in Hinglish. */
  say: [string, string, string];
  /** One plan for all three, or one for each. */
  plan: Plan | [Plan, Plan, Plan];
  right?: (see: See) => Right;
};

const find = (args: FindArgs): Plan => ({ name: 'find', args });
const look = (args: LookArgs): Plan => ({ name: 'look', args });
const change = (args: ChangeArgs): Plan => ({ name: 'change', args });
const split = (dishes: Dish[], fits: (d: Dish) => boolean): Right => ({ yes: dishes.filter(fits), no: dishes.filter(d => !fits(d)) });
/** The best of some dishes by a number, and everything that is just as good. */
const best = (dishes: Dish[], by: (d: Dish) => number, says: (d: Dish) => string): Right => {
  const least = Math.min(...dishes.map(by));
  const all = dishes.filter(d => by(d) === least);
  return { best: [all, says(all[0]!)] };
};
const rupees = (n: number) => '₹' + n.toLocaleString('en-IN');
const km = (d: Dish) => String(Math.round(d.kitchen.km * 10) / 10);
const onLabel = (d: Dish) => [...has(d)].map(label => label.replace('_', ' '));

const sweets: Table = { say: 'something sweet', find: { with: ['sweet'] } };
const paneer: Table = { say: 'paneer', find: { with: ['paneer'] } };
const spicy: Table = { say: 'something spicy', find: { with: ['spicy'] } };
const mixed: Table = { say: 'chinese or north indian', find: { any: ['chinese', 'north indian'] } };

export const boxes: Box[] = [
  // The label
  { field: 'Allergens', way: 'with', say: ['Show me food with dairy', 'smthing with dairy in it pls', 'kuch dairy wala dikhao'], plan: find({ with: ['dairy'] }) },
  { field: 'Allergens', way: 'without', say: ['Show me food without gluten', 'anythng thats gluten free??', 'bina gluten ka kuch dikhao'], plan: find({ without: ['gluten'] }) },
  { field: 'Allergens', way: 'which of these', table: mixed, say: ['Which of these have gluten?', 'whch ones hav gluten in them', 'inme se kis mein gluten hai?'], plan: look({ at: ['table'], about: ['label'], with: ['gluten'] }), right: s => split(s.table, d => is(d, 'gluten')) },
  { field: 'Allergens', way: 'does this', table: sweets, say: ['Does the first one have dairy?', 'is there milk in the 1st one', 'kya pehle wale mein dairy hai?'], plan: look({ at: ['S1'], about: ['label'], with: ['dairy'] }), right: s => split(s.table.slice(0, 1), d => is(d, 'dairy')) },
  { field: 'Allergens', way: 'compare', table: { say: 'rasmalai or gulab jamun', find: { any: ['rasmalai', 'gulab jamun'] } }, say: ['Compare the allergens of the first two', 'first two, whats the diff in allergens', 'pehle do ke allergens compare karo'], plan: look({ at: ['S1', 'S2'], about: ['label'] }), right: s => ({ tells: s.table.slice(0, 2).flatMap(d => onLabel(d).map(label => [d, label] as [Dish, string])) }) },
  { field: 'Allergens', way: 'and/or', say: ['Something with dairy or egg', 'smth with egg or dairy, either is ok', 'dairy ya ande wala kuch'], plan: find({ any: ['dairy', 'egg'] }) },
  { field: 'Allergens', way: 'a follow-up', table: sweets, say: ['The same, but without dairy', 'ok but no dairy plz', 'ab bina dairy ke dikhao'], plan: find({ with: ['sweet'], without: ['dairy'] }) },
  { field: 'Allergens', way: 'changing their mind', table: { say: 'sweets without gluten', find: { with: ['sweet'], without: ['gluten'] } }, say: ['Actually, gluten is fine', 'nvm gluten is ok now', 'gluten chalega ab'], plan: change({ do: 'allow', what: ['gluten'] }), right: () => ({ says: /gluten.*\?$/i }) },
  // The cuisine
  { field: 'Cuisine', way: 'with', say: ['Show me some Chinese food', 'chinees food pls', 'kuch chinese khana hai'], plan: find({ with: ['chinese'] }) },
  { field: 'Cuisine', way: 'without', say: ['Anything except Chinese', 'anythin but chinese', 'chinese ke alawa kuch bhi'], plan: find({ without: ['chinese'] }) },
  { field: 'Cuisine', way: 'which of these', table: mixed, say: ['Which of these are Chinese?', 'whch ones r chinese', 'inme se chinese kaunsi hain?'], plan: look({ at: ['table'], with: ['chinese'] }), right: s => split(s.table, d => is(d, 'chinese')) },
  { field: 'Cuisine', way: 'does this', table: mixed, say: ['Is the first one Chinese?', 'is the 1st one chinees', 'kya pehli wali chinese hai?'], plan: look({ at: ['S1'], with: ['chinese'] }), right: s => split(s.table.slice(0, 1), d => is(d, 'chinese')) },
  { field: 'Cuisine', way: 'and/or', say: ['Chinese or South Indian, please', 'chinese or southindian whatever', 'chinese ya south indian kuch bhi'], plan: find({ any: ['chinese', 'south indian'] }) },
  { field: 'Cuisine', way: 'a follow-up', table: spicy, say: ['Only the North Indian ones', 'just the north indain ones', 'sirf north indian wale'], plan: find({ with: ['spicy', 'north indian'] }) },
  { field: 'Cuisine', way: 'changing their mind', table: { say: 'chinese food', find: { with: ['chinese'] } }, say: ['Actually, make it street food', 'nah street food insted', 'nahi, street food dikhao'], plan: find({ with: ['street food'] }) },
  // The name of a dish
  { field: 'Dish name', way: 'with', say: ['I want paneer', 'panner plss', 'paneer khana hai'], plan: find({ with: ['paneer'] }) },
  { field: 'Dish name', way: 'without', say: ['Anything except rice', 'anythng but rice', 'chawal ke alawa kuch bhi'], plan: find({ without: ['rice'] }) },
  { field: 'Dish name', way: 'which of these', table: spicy, say: ['Which of these are paneer dishes?', 'whch of these has paneer', 'inme se paneer wali kaunsi hai?'], plan: look({ at: ['table'], with: ['paneer'] }), right: s => split(s.table, d => is(d, 'paneer')) },
  { field: 'Dish name', way: 'compare', table: { say: 'rasmalai or gulab jamun', find: { any: ['rasmalai', 'gulab jamun'] } }, say: ['Compare the first two', '1st n 2nd one, whats the diffrence', 'pehle do mein kya farak hai?'], plan: look({ at: ['S1', 'S2'], about: ['everything'] }), right: s => ({ tells: s.table.slice(0, 2).flatMap(d => [[d, rupees(d.price)], [d, d.minutes + ' min']] as [Dish, string][]) }) },
  { field: 'Dish name', way: 'and/or', say: ['Dosa or idli', 'dosa or idly, dont mind', 'dosa ya idli'], plan: find({ any: ['dosa', 'idli'] }) },
  { field: 'Dish name', way: 'a follow-up', table: paneer, say: ['And what about dosa?', 'wat about dosa then', 'aur dosa?'], plan: find({ with: ['dosa'] }) },
  { field: 'Dish name', way: 'changing their mind', table: { say: 'dosa', find: { with: ['dosa'] } }, say: ['No, not dosa, show me idli instead', 'nah not dosa, idly', 'dosa nahi, idli dikhao'], plan: find({ with: ['idli'] }) },
  // The kitchen
  { field: 'Kitchen', way: 'with', say: ['Show me something from Masala Kitchen 17', 'food from masala kitchen 17 plz', 'Masala Kitchen 17 se kuch dikhao'], plan: find({ with: ['Masala Kitchen 17'] }) },
  { field: 'Kitchen', way: 'without', say: ['Anything, but not from Masala Kitchen 17', 'anythin but not from masala kitchen 17', 'Masala Kitchen 17 ke alawa kahin se bhi'], plan: find({ without: ['Masala Kitchen 17'] }) },
  { field: 'Kitchen', way: 'which of these', table: sweets, say: ['Which of these come from Chaat Point 23?', 'whch ones r from chaat point 23', 'inme se Chaat Point 23 ki kaunsi hai?'], plan: look({ at: ['table'], with: ['Chaat Point 23'] }), right: s => split(s.table, d => d.kitchen.name === 'Chaat Point 23') },
  { field: 'Kitchen', way: 'does this', table: sweets, say: ['Is the first one from Chaat Point 23?', 'is 1st one frm chaat point 23', 'kya pehla wala Chaat Point 23 ka hai?'], plan: look({ at: ['S1'], with: ['Chaat Point 23'] }), right: s => split(s.table.slice(0, 1), d => d.kitchen.name === 'Chaat Point 23') },
  { field: 'Kitchen', way: 'and/or', say: ['From Masala Kitchen 17 or Spice Express 89', 'smthing from masala kitchen 17 or spice express 89', 'Masala Kitchen 17 ya Spice Express 89 se kuch'], plan: find({ any: ['Masala Kitchen 17', 'Spice Express 89'] }) },
  { field: 'Kitchen', way: 'a follow-up', table: sweets, say: ['The same, but not from Chaat Point 23', 'sweets but not chaat point 23 ones', 'wahi, par Chaat Point 23 se nahi'], plan: find({ with: ['sweet'], without: ['Chaat Point 23'] }) },
  { field: 'Kitchen', way: 'changing their mind', table: { say: 'paneer from Masala Kitchen 17', find: { with: ['paneer', 'Masala Kitchen 17'] } }, say: ['From any kitchen', 'any kitchen is fine actualy', 'kisi bhi kitchen se chalega'], plan: find({ with: ['paneer'] }) },
  // The price
  { field: 'Price', way: 'less than', say: ['Something under 200', 'smthing below 200 rs', '200 se kam mein kuch'], plan: find({ limits: ['price<200'] }) },
  { field: 'Price', way: 'more than', say: ['Something over 400 rupees', 'anythng above 400 rs', '400 se upar ka kuch'], plan: find({ limits: ['price>400'] }) },
  { field: 'Price', way: 'the most or least', say: ["What's the cheapest thing you have?", 'most expnsive dish u got', 'sabse sasta kya hai?'], plan: [find({ sort: 'least price' }), find({ sort: 'most price' }), find({ sort: 'least price' })] },
  { field: 'Price', way: 'which of these', table: mixed, say: ['Which of these is the cheapest?', 'whch one is cheapest here', 'inme se sabse sasta kaunsa hai?'], plan: look({ at: ['table'], sort: 'least price' }), right: s => best(s.table, d => d.price, d => rupees(d.price)) },
  { field: 'Price', way: 'does this', table: sweets, say: ['Does the second one cost less than 150?', 'is the 2nd one undr 150', 'kya doosra wala 150 se kam ka hai?'], plan: look({ at: ['S2'], limits: ['price<150'] }), right: s => split(s.table.slice(1, 2), d => d.price < 150) },
  { field: 'Price', way: 'compare', table: sweets, say: ['Compare the prices of the first two', 'price of 1st vs 2nd one', 'pehle do ke daam batao'], plan: look({ at: ['S1', 'S2'], about: ['price'] }), right: s => ({ tells: s.table.slice(0, 2).map(d => [d, rupees(d.price)]) }) },
  { field: 'Price', way: 'and/or', say: ['Something between 150 and 250 rupees', 'smthing 150 to 250 rs', '150 se 250 ke beech kuch'], plan: find({ limits: ['price 150-250'] }) },
  { field: 'Price', way: 'a follow-up', table: paneer, say: ['Cheaper, please', 'cheeper ones pls', 'thoda sasta dikhao'], plan: find({ with: ['paneer'], sort: 'least price' }) },
  { field: 'Price', way: 'changing their mind', table: { say: 'paneer under 250', find: { with: ['paneer'], limits: ['price<250'] } }, say: ["The price doesn't matter any more", 'forget the budget', 'budget ki koi chinta nahi'], plan: find({ with: ['paneer'], limits: ['any price'] }) },
  // The time
  { field: 'Time', way: 'less than', say: ['Something in 25 minutes', 'need food within 25 mins', '25 minute mein kuch mil jaye'], plan: find({ limits: ['minutes<=25'] }) },
  { field: 'Time', way: 'more than', say: ['Something that takes at least 45 minutes', 'nothing before 45 min pls', 'kam se kam 45 minute baad aaye aisa kuch'], plan: find({ limits: ['minutes>=45'] }) },
  { field: 'Time', way: 'the most or least', say: ['What gets here fastest?', 'quikest thing pls', 'sabse jaldi kya aayega?'], plan: find({ sort: 'least minutes' }) },
  { field: 'Time', way: 'which of these', table: mixed, say: ['Which of these is quickest?', 'whch one comes fastest', 'inme se sabse jaldi kaunsa aayega?'], plan: look({ at: ['table'], sort: 'least minutes' }), right: s => best(s.table, d => d.minutes, d => d.minutes + ' min') },
  { field: 'Time', way: 'does this', table: sweets, say: ['Will the first one be here in 35 minutes?', 'can the 1st one reach in 35 min', 'pehla wala 35 minute mein aa jayega?'], plan: look({ at: ['S1'], limits: ['minutes<=35'] }), right: s => split(s.table.slice(0, 1), d => d.minutes <= 35) },
  { field: 'Time', way: 'compare', table: mixed, say: ['Which is faster, the first or the second?', '1st or 2nd, whats quicker', 'pehla ya doosra, kaunsa jaldi aayega?'], plan: look({ at: ['S1', 'S2'], sort: 'least minutes' }), right: s => best(s.table.slice(0, 2), d => d.minutes, d => d.minutes + ' min') },
  { field: 'Time', way: 'and/or', say: ['Under 250 rupees and within 30 minutes', 'undr 250 n within 30 min', '250 se kam aur 30 minute ke andar'], plan: find({ limits: ['price<250', 'minutes<=30'] }) },
  { field: 'Time', way: 'a follow-up', table: paneer, say: ['Anything quicker?', 'smthing quicker?', 'isse jaldi kuch?'], plan: find({ with: ['paneer'], sort: 'least minutes' }) },
  { field: 'Time', way: 'changing their mind', table: { say: 'something sweet within 35 minutes', find: { with: ['sweet'], limits: ['minutes<=35'] } }, say: ['No hurry after all', 'no rush actualy', 'jaldi nahi hai ab'], plan: find({ with: ['sweet'], limits: ['any minutes'] }) },
  // The spice
  { field: 'Spice', way: 'with', say: ['Something spicy', 'smthing spicyy', 'kuch teekha'], plan: find({ with: ['spicy'] }) },
  { field: 'Spice', way: 'without', say: ['Something that is not spicy', 'nothin spicy pls', 'bina mirch wala kuch'], plan: find({ with: ['mild'] }) },
  { field: 'Spice', way: 'less than', say: ['Spice level 1 or less', 'spice lvl max 1', 'mirch level 1 se zyada nahi'], plan: find({ limits: ['spice<=1'] }) },
  { field: 'Spice', way: 'more than', say: ['Spice level 4 or more', 'atleast spice 4', 'kam se kam 4 level ki mirch'], plan: find({ limits: ['spice>=4'] }) },
  { field: 'Spice', way: 'the most or least', say: ['The spiciest thing you have', 'least spicy dish u got', 'sabse teekha kya hai?'], plan: [find({ sort: 'most spice' }), find({ sort: 'least spice' }), find({ sort: 'most spice' })] },
  { field: 'Spice', way: 'which of these', table: mixed, say: ['Which of these is the mildest?', 'whch one is least spicy', 'inme se sabse kam teekha kaunsa hai?'], plan: look({ at: ['table'], sort: 'least spice' }), right: s => best(s.table, d => d.spice, d => String(d.spice)) },
  { field: 'Spice', way: 'does this', table: mixed, say: ['Is the second one spicy?', 'is the 2nd one hot', 'kya doosra wala teekha hai?'], plan: look({ at: ['S2'], about: ['spice'] }), right: s => ({ tells: [[s.table[1]!, String(s.table[1]!.spice)]] }) },
  { field: 'Spice', way: 'compare', table: mixed, say: ['Which one is hotter, the first or the second?', '1st vs 2nd, whch is spicier', 'pehla zyada teekha hai ya doosra?'], plan: look({ at: ['S1', 'S2'], sort: 'most spice' }), right: s => best(s.table.slice(0, 2), d => -d.spice, d => String(d.spice)) },
  { field: 'Spice', way: 'and/or', say: ['Something mild and vegetarian', 'mild n veg pls', 'kam teekha aur veg kuch'], plan: find({ with: ['mild', 'veg'] }) },
  { field: 'Spice', way: 'a follow-up', table: { say: 'spicy paneer', find: { with: ['spicy', 'paneer'] } }, say: ['Less spicy, please', 'bit less spicy pls', 'thoda kam teekha'], plan: find({ with: ['mild', 'paneer'] }) },
  { field: 'Spice', way: 'changing their mind', table: { say: 'spicy paneer', find: { with: ['spicy', 'paneer'] } }, say: ['Any spice is fine', 'spice dosnt matter', 'kitna bhi teekha ho, chalega'], plan: find({ with: ['paneer'], limits: ['any spice'] }) },
  // The rating of a dish
  { field: 'Dish rating', way: 'more than', say: ['Something rated 4.5 or higher', '4.5+ rated stuff pls', '4.5 ya usse zyada rating wala kuch'], plan: find({ limits: ['rating>=4.5'] }) },
  { field: 'Dish rating', way: 'the most or least', say: ['The best rated dish', 'whats ur top ratd dish', 'sabse achhi rating wali dish'], plan: find({ sort: 'most rating' }) },
  { field: 'Dish rating', way: 'which of these', table: mixed, say: ['Which of these is rated best?', 'whch one has the best ratng', 'inme se sabse achhi rating kiski hai?'], plan: look({ at: ['table'], sort: 'most rating' }), right: s => best(s.table, d => -d.rating, d => String(d.rating)) },
  { field: 'Dish rating', way: 'does this', table: sweets, say: ['How well is the first one rated?', 'whats the ratng of the 1st one', 'pehle wale ki rating kya hai?'], plan: look({ at: ['S1'], about: ['rating'] }), right: s => ({ tells: [[s.table[0]!, String(s.table[0]!.rating)]] }) },
  { field: 'Dish rating', way: 'compare', table: sweets, say: ['Compare the ratings of the first two', 'ratings of 1st n 2nd one', 'pehle do ki rating batao'], plan: look({ at: ['S1', 'S2'], about: ['rating'] }), right: s => ({ tells: s.table.slice(0, 2).map(d => [d, String(d.rating)]) }) },
  { field: 'Dish rating', way: 'and/or', say: ['Rated 4 or higher and under 200', '4+ rated n under 200', '4 se zyada rating aur 200 se kam'], plan: [find({ limits: ['rating>=4', 'price<200'] }), find({ limits: ['rating>=4', 'price<200'] }), find({ limits: ['rating>4', 'price<200'] })] },
  { field: 'Dish rating', way: 'a follow-up', table: paneer, say: ['The best rated ones, please', 'best ratd ones first', 'sabse achhi rating wale dikhao'], plan: find({ with: ['paneer'], sort: 'most rating' }) },
  { field: 'Dish rating', way: 'changing their mind', table: { say: 'paneer rated 4.5 or higher', find: { with: ['paneer'], limits: ['rating>=4.5'] } }, say: ["The rating doesn't matter any more", 'rating dosnt matter', 'rating se farak nahi padta'], plan: find({ with: ['paneer'], limits: ['any rating'] }) },
  // The rating of a kitchen
  { field: 'Kitchen rating', way: 'more than', say: ['From a kitchen rated above 4.5', 'only kitchens ratd over 4.5', '4.5 se zyada rating wale kitchen se kuch'], plan: find({ limits: ['kitchen_rating>4.5'] }) },
  { field: 'Kitchen rating', way: 'the most or least', say: ['Something from the best rated kitchen', 'food from ur best kitchn', 'sabse achhe kitchen se kuch'], plan: find({ sort: 'most kitchen_rating' }) },
  { field: 'Kitchen rating', way: 'which of these', table: mixed, say: ['Which of these comes from the best kitchen?', 'whch one is from the best kitchn', 'inme se sabse achhe kitchen ki kaunsi hai?'], plan: look({ at: ['table'], sort: 'most kitchen_rating' }), right: s => best(s.table, d => -d.kitchen.rating, d => String(d.kitchen.rating)) },
  { field: 'Kitchen rating', way: 'does this', say: ['How good is Masala Kitchen 17?', 'is masala kitchen 17 any gud', 'Masala Kitchen 17 ki rating kaisi hai?'], plan: look({ at: ['Masala Kitchen 17'], about: ['kitchen_rating'] }), right: () => ({ says: /Masala Kitchen 17.*4\.7/ }) },
  { field: 'Kitchen rating', way: 'compare', say: ['Which kitchen is better, Masala Kitchen 17 or Spice Express 89?', 'masala kitchen 17 vs spice express 89, whos better', 'Masala Kitchen 17 aur Spice Express 89 mein kaunsa achha hai?'], plan: look({ at: ['Masala Kitchen 17', 'Spice Express 89'], sort: 'most kitchen_rating' }), right: () => ({ says: /Masala Kitchen 17.*4\.7/ }) },
  // What they eat
  { field: 'Diet', way: 'with', city: 'Hyderabad', say: ['Something vegetarian', 'veg fud pls', 'kuch veg khana hai'], plan: find({ with: ['veg'] }) },
  { field: 'Diet', way: 'without', city: 'Hyderabad', say: ['Nothing with meat', 'no meat pls, egg is ok', 'bina meat ka kuch'], plan: find({ without: ['meat'] }) },
  { field: 'Diet', way: 'which of these', city: 'Hyderabad', table: spicy, say: ['Which of these are vegetarian?', 'whch ones r veg', 'inme se veg kaunsi hain?'], plan: look({ at: ['table'], with: ['veg'] }), right: s => split(s.table, d => d.mark === 'veg') },
  { field: 'Diet', way: 'does this', table: sweets, say: ['Is the first one Jain?', 'is 1st one jain frndly', 'kya pehla wala jain hai?'], plan: look({ at: ['S1'], with: ['jain'] }), right: s => split(s.table.slice(0, 1), d => d.jain) },
  { field: 'Diet', way: 'and/or', say: ['Jain and under 250', 'jain food undr 250', 'jain khana 250 se kam mein'], plan: find({ with: ['jain'], limits: ['price<250'] }) },
  { field: 'Diet', way: 'a follow-up', city: 'Hyderabad', table: spicy, say: ['Only the vegetarian ones', 'jst the veg ones', 'sirf veg wale'], plan: find({ with: ['spicy', 'veg'] }) },
  { field: 'Diet', way: 'changing their mind', city: 'Hyderabad', table: { say: 'veg biryani', find: { with: ['biryani', 'veg'] } }, say: ['Meat is fine too', 'non veg is ok too', 'non veg bhi chalega'], plan: find({ with: ['biryani'], limits: ['any diet'] }) },
  { field: 'Diet', way: 'more than', city: 'Hyderabad', say: ["I'm vegetarian, what is there?", 'im veg btw, watcha got', 'main veg hoon, kya milega?'], plan: find({ always: ['veg'] }) },
  // How far away it is
  { field: 'Distance', way: 'less than', say: ['Something from within 3 km', 'kitchens in 3km only', '3 km ke andar se kuch'], plan: find({ limits: ['km<=3'] }) },
  { field: 'Distance', way: 'the most or least', say: ['Something from the nearest kitchen', 'nearst kitchen pls', 'sabse paas wale kitchen se kuch'], plan: find({ sort: 'least km' }) },
  { field: 'Distance', way: 'which of these', table: mixed, say: ['Which of these comes from the nearest kitchen?', 'whch one is nearest', 'inme se sabse paas kaunsa hai?'], plan: look({ at: ['table'], sort: 'least km' }), right: s => best(s.table, d => d.kitchen.km, d => km(d) + ' km') },
  { field: 'Distance', way: 'does this', table: sweets, say: ['How far away is the first one?', 'how far is the 1st one frm me', 'pehla wala kitna door hai?'], plan: look({ at: ['S1'], about: ['km'] }), right: s => ({ tells: [[s.table[0]!, km(s.table[0]!) + ' km']] }) },
  { field: 'Distance', way: 'compare', table: mixed, say: ['Which is nearer, the first or the second?', '1st or 2nd, whch is closer', 'pehla ya doosra, kaunsa zyada paas hai?'], plan: look({ at: ['S1', 'S2'], sort: 'least km' }), right: s => best(s.table.slice(0, 2), d => d.kitchen.km, d => km(d) + ' km') },
  // How expensive a kitchen is, and how long it cooks
  { field: 'Price band', way: 'less than', say: ['Something from a kitchen in price band 1', 'price band 1 kitchns only', 'price band 1 wale kitchen se kuch'], plan: find({ limits: ['price_band<=1'] }) },
  { field: 'Cooking time', way: 'less than', say: ['Something cooked in under 15 minutes', 'smthing cookd in less than 15 min', 'jo 15 minute se kam mein ban jaye'], plan: find({ limits: ['cooking<15'] }) },
  { field: 'Cooking time', way: 'which of these', table: mixed, say: ['Which of these takes the least time to cook?', 'whch one cooks fastest', 'inme se sabse jaldi kaunsa banta hai?'], plan: look({ at: ['table'], sort: 'least cooking' }), right: s => best(s.table, d => d.cooking, d => d.cooking + ' min') },
  // When a kitchen is open
  { field: 'Opening hours', way: 'with', city: 'Hyderabad', say: ['What can I order at 1 am?', 'smthing from a place open at 1am', 'raat 1 baje kya milega?'], plan: find({ open_at: '01:00' }) },
  { field: 'Opening hours', way: 'which of these', city: 'Hyderabad', say: ['Which kitchens are open at 1 am?', 'whch kitchens r open at 1am', 'raat 1 baje kaunse kitchen khule hain?'], plan: look({ at: ['kitchens'], open_at: '01:00', about: ['hours'] }), right: () => ({ says: /Masala Point 100.*Biryani Hub 70|Biryani Hub 70.*Masala Point 100/ }) },
  { field: 'Opening hours', way: 'does this', say: ['Is Masala Kitchen 17 open right now?', 'is masala kitchen 17 opn', 'kya Masala Kitchen 17 abhi khula hai?'], plan: look({ at: ['Masala Kitchen 17'], about: ['hours'] }), right: () => ({ says: /Masala Kitchen 17.*(?:open|khula).*11/ }) },
  { field: 'Opening hours', way: 'and/or', city: 'Hyderabad', say: ['Biryani from a kitchen that is still open at midnight', 'biryani frm somewhere open at midnite', 'biryani jo raat 12 baje bhi mile'], plan: find({ with: ['biryani'], open_at: '00:00' }) },
  // The size of a portion, and how many of them
  { field: 'Portion size', way: 'with', say: ['Something in a large portion', 'large portns pls', 'bada portion wala kuch'], plan: find({ with: ['large'] }) },
  { field: 'Portion size', way: 'without', table: sweets, say: ['The same, but no combos', 'sweets but no combos pls', 'meetha, par combo nahi'], plan: find({ with: ['sweet'], without: ['combo'] }) },
  { field: 'Portion size', way: 'which of these', table: mixed, say: ['Which of these are large?', 'whch ones r large', 'inme se large kaunsi hain?'], plan: look({ at: ['table'], with: ['large'] }), right: s => split(s.table, d => d.size === 'large') },
  { field: 'Portion size', way: 'does this', table: sweets, say: ['Is the first one a combo?', 'is the 1st one a comboo', 'kya pehla wala combo hai?'], plan: look({ at: ['S1'], with: ['combo'] }), right: s => split(s.table.slice(0, 1), d => d.size === 'combo') },
  { field: 'Portion size', way: 'and/or', say: ['Large or special portions', 'large or special, dosnt matter', 'large ya special portion'], plan: find({ any: ['large', 'special'] }) },
  { field: 'Portion size', way: 'a follow-up', table: paneer, say: ['In a large portion, please', 'large ones pls', 'bada wala dikhao'], plan: find({ with: ['paneer', 'large'] }) },
  { field: 'Portion size', way: 'more than', say: ['Dosa for three people, one each', '3 dosas pls', 'teen dosa chahiye'], plan: find({ with: ['dosa'], count: 3 }) },
  // What is on the bill
  { field: 'The bill', way: 'with', table: sweets, bill: [[1, 1]], say: ["What's on my bill?", 'whats in my cart', 'mere order mein kya kya hai?'], plan: look({ at: ['bill'], about: ['total'] }), right: s => ({ tells: s.bill.map(line => [line.dish, rupees(line.dish.price * line.count)]) }) },
  { field: 'The bill', way: 'without', table: sweets, bill: [[1, 1]], say: ['Is my order free of nuts?', 'my order has no nuts rite?', 'mere order mein nuts toh nahi?'], plan: look({ at: ['bill'], about: ['label'], with: ['nuts'] }), right: s => split(s.bill.map(line => line.dish), d => !isFree(d, 'nuts')) },
  { field: 'The bill', way: 'less than', table: sweets, bill: [[1, 3]], say: ['One less, please', '1 less pls', 'ek kam karo'], plan: change({ do: 'less', line: 'B1', count: 1 }), right: s => ({ bill: [[s.table[0]!, 2]] }) },
  { field: 'The bill', way: 'more than', table: sweets, bill: [[1, 1]], say: ['Add one more', '1 more pls', 'ek aur'], plan: change({ do: 'more', line: 'B1', count: 1 }), right: s => ({ bill: [[s.table[0]!, 2]] }) },
  { field: 'The bill', way: 'does this', table: sweets, bill: [[1, 1]], say: ['Does my order have dairy?', 'is ther any dairy in my order', 'kya mere order mein dairy hai?'], plan: look({ at: ['bill'], about: ['label'], with: ['dairy'] }), right: s => split(s.bill.map(line => line.dish), d => is(d, 'dairy')) },
  { field: 'The bill', way: 'compare', table: sweets, bill: [[1, 1]], say: ['If I doubled it, how much would it be?', 'if i had 2, whats the total', 'double karun toh kitna hoga?'], plan: look({ at: ['bill'], about: ['price'], count: 2 }), right: s => ({ tells: [[s.table[0]!, rupees(s.table[0]!.price * 2)]], bill: [[s.table[0]!, 1]] }) },
  { field: 'The bill', way: 'a follow-up', table: sweets, say: ['Add the second one', 'add the 2nd one', 'doosra wala add karo'], plan: change({ do: 'add', dish: 'S2' }), right: s => ({ bill: [[s.table[1]!, 1]] }) },
  { field: 'The bill', way: 'changing their mind', table: sweets, bill: [[1, 1]], say: ['Take it off again', 'remove it pls', 'hata do'], plan: change({ do: 'remove', line: 'B1' }), right: () => ({ bill: [] }) },
  // An order that is on its way
  { field: 'Orders', way: 'does this', table: sweets, bill: [[1, 1]], ordered: true, say: ['Has my order arrived?', 'has my food come yet', 'mera order aa gaya kya?'], plan: look({ at: ['orders'], about: ['status'] }), right: s => ({ says: new RegExp(s.table[0]!.kind + '.*(?:with the kitchen|kitchen ko mil gaya)') }) },
  { field: 'Orders', way: 'the most or least', table: sweets, bill: [[1, 1]], ordered: true, say: ['When will my order get here?', 'how long til my food comes', 'mera khana kab aayega?'], plan: look({ at: ['orders'], about: ['minutes'] }), right: s => ({ says: new RegExp(s.table[0]!.kind + '.*\\d+:\\d\\d ?[ap]m') }) },
  { field: 'Orders', way: 'changing their mind', table: sweets, bill: [[1, 1]], ordered: true, say: ['Cancel my order', 'cancl my order pls', 'mera order cancel kar do'], plan: change({ do: 'cancel', order: 'R1' }), right: s => ({ says: new RegExp(s.table[0]!.kind + '.*\\?$') }) },
  // What goes with a dish, from its own kitchen
  { field: 'Goes with', way: 'does this', table: mixed, say: ['What goes with the first one?', 'sides 4 the 1st one pls', 'pehli wali ke saath kya loon'], plan: find({ beside: 'S1' }) },
  { field: 'Goes with', way: 'with', table: mixed, say: ["I'd like something to drink with the second one", 'any drinks 2 go w the 2nd one', 'doosri wali ke saath peene ko kuch'], plan: find({ beside: 'S2', with: ['drinks'] }) },
  { field: 'Goes with', way: 'a follow-up', table: mixed, bill: [[1, 1]], say: ['What goes with my order?', 'smth to go w my order', 'mere order ke saath aur kya achha lagega'], plan: find({ beside: 'bill' }) },
  { field: 'Goes with', way: 'and/or', table: mixed, say: ['Any bread or rice to eat with the first dish?', 'bread or rice w the 1st one', 'pehle wale ke saath roti ya chawal milega kya'], plan: find({ beside: 'S1', any: ['bread', 'rice'] }) },
];

export type Request = { id: string; box: Box; style: 'plain' | 'casual' | 'hinglish'; say: string; plan: Plan };
/** Every request by itself, such as "Price, less than, casual". */
export const requests: Request[] = boxes.flatMap(box => box.say.map((say, i) => ({
  id: `${box.field}, ${box.way}, ${(['plain', 'casual', 'hinglish'] as const)[i]}`, box, style: (['plain', 'casual', 'hinglish'] as const)[i]!, say, plan: Array.isArray(box.plan) ? box.plan[i]! : box.plan,
})));

/** A fourth wording of every box, in its order: a plain one, a casual one, one in Hinglish, and so on. The code was made to fit the first three, and these have shown what was still missing. */
const fourth = [
  "I'm in the mood for something that has dairy in it", 'no gluten stuff plz, wat u got', 'in mein se gluten kis kis mein hai?',
  'Can you check whether the first dish contains dairy?', 'allergens in 1st n 2nd dish?', 'egg ya dairy wali koi bhi dish dikha do',
  'Can I see those without dairy?', 'actually gluten is no prob for me now', 'chinese khane ka mann hai aaj',
  "I'd eat anything apart from Chinese", 'r any of these chinese?', 'pehli dish chinese hai kya?',
  'Either South Indian or Chinese would be great', 'only want d north indian ones frm these', 'chinese rehne do, street food dikhao',
  'Do you have any paneer dishes?', 'evrything except rice dishes pls', 'in sab mein paneer wali dish kaun si hai?',
  'What is the difference between the first and the second dish?', 'idli or dosa, whichever', 'aur dosa mein kya hai?',
  "Forget the dosa, I'd rather have idli", 'what can i get frm masala kitchen 17', 'Masala Kitchen 17 chhod ke kahin se bhi chalega',
  'Are any of these from Chaat Point 23?', 'does 1st one come from chaat point 23?', 'Spice Express 89 ya Masala Kitchen 17 ka khana dikhao',
  'Same thing from anywhere but Chaat Point 23', 'doesnt hav to be that kitchen, any one is ok', 'mujhe 200 rupaye se kam ka kuch chahiye',
  'Show me dishes that cost more than 400', 'whats d priciest dish here', 'in mein sabse kam daam kiska hai?',
  'Is the second dish cheaper than 150 rupees?', 'how much r the 1st n 2nd', '150 aur 250 rupaye ke beech mein kya milega?',
  'Do you have anything that costs less?', 'cost doesnt matter now', 'kuch aisa jo 25 minute ke andar aa jaye',
  "I'd like it to arrive in 45 minutes or later", 'wats the fastest thing i can get', 'in mein se pehle kaunsa pahunchega?',
  'Does the first dish arrive within 35 minutes?', 'wich arrives sooner 1st or 2nd', '30 minute ke andar, aur 250 rupaye se kam',
  'Is there one that comes sooner?', 'not in a hurry anymore', 'aaj kuch spicy khana hai',
  "I don't want anything spicy", 'spice shud be 1 at most', '4 ya usse zyada spice level wala',
  'What is your hottest dish?', 'which of dese has d least spice', 'doosri dish kitni teekhi hai?',
  'Is the first one spicier than the second?', 'veg n not spicy', 'itna teekha nahi, thoda halka',
  "I don't mind how spicy it is", 'dishes wid 4.5 stars or more', 'sabse zyada rating wali dish dikhao',
  'Which one here has the highest rating?', 'is the 1st one rated well', 'pehli aur doosri dish ki rating kya hai?',
  'At least 4 stars, and less than 200 rupees', 'sort dem by rating pls', 'rating kuch bhi ho chalegi',
  'Only show me kitchens with more than 4.5 stars', 'smth from ur top rated restaurant', 'in mein se kis dish ka kitchen sabse achhi rating wala hai?',
  'What is the rating of Masala Kitchen 17?', 'whos rated higher, spice express 89 or masala kitchen 17', 'koi shakahari khana dikhao',
  "I'd like a meal without any meat", 'any veg ones in these?', 'pehli wali dish jain hai kya?',
  'Jain food for less than 250 rupees', 'show veg ones only', 'ab non veg bhi theek hai',
  'We are vegetarians. What can we have?', 'nothin farther than 3 km', 'jo kitchen sabse nazdeek ho wahan se kuch',
  'Which of them is made closest to me?', 'hw many km away is the 1st one', 'pehli aur doosri mein se kaunsi zyada nazdeek hai?',
  'Show me food from price band 1 kitchens', 'smth that takes less than 15 min to cook', 'in mein se kisko pakne mein sabse kam time lagta hai?',
  "I'll be hungry at 1 am. What will be available then?", 'wich restaurants are open at 1 am', 'Masala Kitchen 17 khula hai kya abhi?',
  'I want biryani at midnight', 'smth large pls', 'mithai chahiye, lekin combo wali nahi',
  'Do any of these come in a large portion?', '1st one is a combo rite?', 'special ho ya large, dono chalenge',
  'Can I get that in large?', 'need 3 dosas', 'mera bill dikhao',
  'There are no nuts in my order, are there?', 'make it one less', 'ek aur badha do',
  'Does anything in my order contain dairy?', 'how much if i take 2 of it', 'doosri wali order mein daal do',
  "I don't want it any more", 'is my food here yet', 'mera order kitni der mein aayega?',
  "I'd like to cancel my order, please",
  'wat shud i eat w the 1st one', 'doosri dish ke saath kuch thanda peene ko', 'Which dishes would go well with my order?', 'rice or bread 2 go w the 1st dish',
];
/** A fifth one, that neither the code nor the model had seen when they were asked: 93 of the 109 were right. One of the others could mean two things, and it says "of these" now. */
const fifth = [
  'got anything with dairy in it', 'gluten nahi hona chahiye khane mein', 'Which ones on the list contain gluten?',
  'first one got dairy in it?', 'pehli aur doosri dish mein kaun kaun se allergens hain?', "I'd like a dish that contains either egg or dairy.",
  'same but dairy free', 'gluten se ab koi dikkat nahi', 'Could you find me some Chinese food?',
  'not chinese, anything else is fine', 'in mein chinese wali dish kaunsi hai?', 'Does the first dish count as Chinese food?',
  'south indian or chinese, either works', 'in mein se sirf north indian dikhao', "On second thought, I'd prefer street food.",
  'craving paneer rn', 'rice mat dikhana, baaki kuch bhi chalega', 'Do any of these have paneer?',
  'diff between 1st and 2nd?', 'idli mil jaye ya dosa, kuch bhi', 'How about a dosa instead?',
  'changed my mind, idli not dosa', 'Masala Kitchen 17 mein kya kya milta hai?', 'Please leave out Masala Kitchen 17.',
  'any of these from chaat point 23?', 'pehli dish Chaat Point 23 se aati hai kya?', "I'd like something from either Masala Kitchen 17 or Spice Express 89.",
  'same thing but skip chaat point 23', 'kitchen koi bhi ho, farak nahi padta', 'What can I get for less than 200 rupees?',
  'show stuff thats more than 400 rs', 'sabse kam daam wali dish dikhao', 'Which of them costs the least?',
  '2nd one less than 150 rs?', 'pehli aur doosri dish kitne ki hai?', 'My price range is 150 to 250 rupees.',
  'too much, got cheaper ones?', 'daam ki parwah nahi ab', 'I need it here within 25 minutes.',
  'smth that wont come before 45 mins', 'jo sabse pehle aa jaye wo dikhao', 'Which of these would reach me first?',
  '1st one gets here within 35 min?', 'pehli dish jaldi aayegi ya doosri?', 'It should cost less than 250 rupees and arrive within 30 minutes.',
  'need it faster than that', 'koi jaldi nahi hai ab, aaram se', 'I love spicy food, what do you have?',
  'cant handle spicy, smth else', 'zyada se zyada 1 level mirch ho', 'I want a spice level of at least 4.',
  'whats the least spicy thing here', 'in sab mein sabse kam mirch kis mein hai?', 'How spicy is the second one?',
  'which ones hotter 1 or 2', 'veg ho aur mirch kam ho', 'Could you make that a little milder?',
  'any spice lvl is ok now', 'jinki rating 4.5 ya upar ho', 'Which dish has the highest rating of all?',
  'best rated one out of these?', 'pehli dish ko kitni rating mili hai?', 'How are the first two rated?',
  '4 stars n up, less than 200 rs', 'rating ke hisaab se lagao, achhi wali pehle', 'Forget about the rating.',
  'smth from places rated more than 4.5', 'jis kitchen ki rating sabse zyada ho, uska kuch dikhao', 'Which one is made by the best rated kitchen?',
  'whats masala kitchen 17 rated', 'Masala Kitchen 17 behtar hai ya Spice Express 89?', 'What vegetarian dishes do you have?',
  'anything as long as theres no meat', 'in mein se shakahari kaunsi hai?', 'Can a Jain eat the first one?',
  'jain options below 250', 'bas veg wale rakho', "I don't mind meat either.",
  'i only eat veg, whats good', '3 kilometre ke andar wale kitchen ka khana', 'What can I get from the kitchen closest to me?',
  'which ones the closest to me', 'pehli dish kitne km door se aayegi?', 'Does the first or the second one come from closer by?',
  'only price band 1 places pls', '15 minute se pehle pak jaye aisa kuch', 'Which of these is cooked the quickest?',
  'whats there to eat at 1 am', 'raat ke 1 baje kaun kaun se kitchen khule rehte hain?', 'Can I order from Masala Kitchen 17 at the moment?',
  'biryani at 12 am pls', 'kuch bade size mein dikhao', 'I still want something sweet, just not a combo.',
  'which come in large', 'pehli dish combo mein hai kya?', 'The portion should be large or special.',
  'same in large pls', 'hum teen log hain, sabke liye ek ek dosa', "Can you show me what I've ordered so far?",
  'no nuts in my order right?', 'ek portion kam kar do', "I'd like another one of those.",
  'any dairy in what i ordered', 'do le lun toh total kitna banega?', "I'll have the second one, please.",
  'nvm take it out', 'khana pahunch gaya kya?', 'How much longer until my order arrives?',
  'pls cancel the order i placed',
  'pehli dish ke saath kuch aur kya le sakte hain', 'Is there a drink that goes with the second dish?', 'what else goes w this order', 'pehli ke saath naan ya chawal chahiye',
];
/** A sixth one, asked in the same way later that night: 91 of the 109 were right. */
const sixth = [
  'dairy waali cheez khani hai', 'Please find me a dish made without any gluten.', 'anythin here got gluten', 'pehli dish mein doodh hai kya?',
  'What allergens do the first and second dishes have?', 'want smth w dairy or egg in it', 'aise hi dikhao par dairy na ho',
  'You can include gluten again.', 'in the mood 4 chinese', 'chinese chhod ke jo bhi ho', 'Which ones here are Chinese food?',
  '1st one chinese or not', 'south indian ho ya chinese, dono theek', 'Just show me the North Indian dishes from these.',
  'hmm street food sounds better', 'aaj paneer ka mood hai', "I'll have anything as long as it isn't rice.", 'any paneer in these',
  'pehli aur doosri dish mein antar batao', "I'd be happy with a dosa or an idli.", 'hmm n dosas?', 'dosa chhodo, idli de do',
  'What does Masala Kitchen 17 have on its menu?', 'no masala kitchen 17 pls, anywhere else', 'in mein se kaun kaun si Chaat Point 23 se aati hain?',
  'Does Chaat Point 23 make the first one?', 'masala kitchen 17 or spice express 89 food', 'yahi cheezein, bas Chaat Point 23 wali hata do',
  'It can come from any restaurant.', 'whats there below 200 bucks', '400 rupaye se mehnga kuch dikhao',
  'Show me the least expensive dish on the menu.', 'cheapest out of these?', 'doosri wali 150 rupaye se sasti hai kya?',
  'How much do the first two dishes cost?', 'budget 150-250', 'itna mehnga nahi, kuch sasta dikhao', 'Never mind the price limit.',
  'smth that gets here in 25 min', '45 minute se pehle nahi chahiye', 'Which dish can you get to me the quickest?', 'which one gets here 1st',
  'kya pehli dish 35 minute tak aa jayegi?', 'Which would arrive earlier, the first dish or the second?', 'max 30 mins n less than 250',
  'thoda jaldi aane wala kuch?', 'I have plenty of time now.', 'hit me w smth spicy', 'teekha bilkul nahi chahiye',
  'The spice level should be no higher than 1.', 'spice 4+ pls', 'sabse zyada mirch wali dish kaunsi hai?',
  'Which of them has the lowest spice level?', '2nd one very spicy?', 'pehli aur doosri mein se zyada mirch kis mein hai?',
  "I'd like a vegetarian dish that isn't hot.", 'too spicy, tone it down', 'mirch jitni bhi ho, koi baat nahi',
  'Only dishes with a rating of 4.5 or above, please.', 'highest rated dish u have', 'in sab mein sabse badhiya rating kiski hai?',
  'What rating does the first dish have?', '1st n 2nd one ratings?', 'rating kam se kam 4 ho aur daam 200 se kam',
  'Put the highest rated ones at the top.', 'ratings dont matter', 'aise kitchen ka khana jiski rating 4.5 se upar ho',
  'I want to eat from the highest rated kitchen.', 'which ones from the top kitchen', 'Masala Kitchen 17 ko kitne star mile hain?',
  'Does Masala Kitchen 17 have a better rating than Spice Express 89?', 'veg options pls', 'meat wali cheezein mat dikhana',
  'Are any of these vegetarian?', 'can jains eat the 1st one', '250 ke neeche jain khana chahiye', 'Please keep only the vegetarian dishes.',
  'meats ok too', 'mai shakahari hu, mere liye kya hai?', 'I want food from a kitchen no more than 3 kilometres away.',
  'food from the closest place', 'in mein se kaunsi sabse kareeb ke kitchen se hai?',
  'What is the distance to the kitchen that makes the first one?', 'which is closer 1 or 2', 'sirf price band 1 wale kitchen dikhao',
  "I'd like something that takes under 15 minutes to prepare.", 'least cooking time out of these?', 'raat ek baje khaane ko kya mil sakta hai?',
  'Which restaurants are still open at 1 in the morning?', 'masala kitchen 17 open rn?', 'aadhi raat ko biryani kahan milegi?',
  "I'd like a big portion of something.", 'no combos just sweets', 'in mein bade size wali kaunsi hain?', 'Does the first dish come as a combo?',
  'either large or special size', 'yahi large mein chahiye', 'I need three portions of dosa.', 'show my cart',
  'mere order mein koi nuts wali cheez toh nahi hai na?', 'Please reduce it by one.', 'gimme one more', 'jo maine order kiya usme dairy hai kya?',
  'What would it cost if I had two of them?', 'gimme the 2nd one', 'isko hata do, nahi chahiye', 'Has my food been delivered yet?',
  "when's my food comin", 'mera order rok do, cancel karna hai',
  'What would you have with the first dish?', 'smth 2 drink w the 2nd dish', 'is order ke saath kuch aur bataiye', 'Can I have some rice or a bread with the first one?',
];
/** A sentence that says it a little differently from its box: "kam se kam 4" is 4 or more. */
const exceptions: Record<string, Plan> = { 'rating kam se kam 4 ho aur daam 200 se kam': find({ limits: ['rating>=4', 'price<200'] }) };
const worded = (name: string, says: string[], styles: Request['style'][]): Request[] => boxes.map((box, i) => {
  const style = styles[i % 3]!;
  return { id: `${box.field}, ${box.way}, ${name} ${style}`, box, style, say: says[i]!, plan: exceptions[says[i]!] ?? (Array.isArray(box.plan) ? box.plan[['plain', 'casual', 'hinglish'].indexOf(style)]! : box.plan) };
});
export const others: Request[] = [...worded('new', fourth, ['plain', 'casual', 'hinglish']), ...worded('later', fifth, ['casual', 'hinglish', 'plain']), ...worded('last', sixth, ['hinglish', 'plain', 'casual'])];
