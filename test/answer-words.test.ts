import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { FindArgs, LookArgs } from '../src/genie/plan.ts';
import type { Provider } from '../src/genie/provider.ts';
import { open, six } from './table-helpers.ts';

// Genie's answers, word for word. The facts are checked in other tests. This one is about whether a person would say it like that,
// in English and in Hinglish.

const tables = {
  sweets: ['something sweet', { with: ['sweet'] }], mixed: ['chinese or north indian', { any: ['chinese', 'north indian'] }], hot: ['something spicy', { with: ['spicy'] }],
} satisfies Record<string, [string, FindArgs]>;
type Told = [ask: string, says: string];
const [masala, spice] = ['Masala Kitchen 17', 'Spice Express 89'];
const rows: Record<keyof typeof tables, [plan: LookArgs, english: Told, hinglish: Told][]> = {
  hot: [
    [{ at: ['table'], with: ['paneer'] }, ['Which of these are paneer dishes?', "Chilli Paneer is a paneer dish. The others aren't."], ['inme se paneer wali kaunsi hai?', 'Chilli Paneer paneer wali dish hai. Baaki nahi.']],
  ],
  sweets: [
    // Two dishes with one name.
    [{ at: ['table'], with: ['Chaat Point 23'] }, ['Which of these come from Chaat Point 23?', "Gulab Jamun and 2 Rasmalai are from Chaat Point 23. The others aren't."], ['inme se Chaat Point 23 ki kaunsi hai?', 'Gulab Jamun aur 2 Rasmalai Chaat Point 23 se hain. Baaki nahi.']],
    // A kitchen that they rule out isn't one that they want.
    [{ at: ['table'], without: ['Chaat Point 23'] }, ['Which of these are not from Chaat Point 23?', "Gulab Jamun (Large), Fruit Custard and Chocolate Brownie aren't from Chaat Point 23. The others are."], ['Chaat Point 23 ke alawa inme se kaunsi hain?', 'Gulab Jamun (Large), Fruit Custard aur Chocolate Brownie Chaat Point 23 se nahi hain. Baaki hain.']],
    [{ at: ['S1'], with: ['combo'] }, ['Is the first one a combo?', "No, Gulab Jamun isn't a combo portion. It is a regular portion."], ['kya pehla wala combo hai?', 'Nahi, Gulab Jamun combo portion nahi hai. Yeh regular portion hai.']],
    [{ at: ['S2'], limits: ['price<150'] }, ['Is the second one under 150?', 'No, Rasmalai costs ₹151.'], ['kya doosra wala 150 se kam ka hai?', 'Nahi, Rasmalai ka daam ₹151 hai.']],
    [{ at: ['S1'], limits: ['minutes<=35'] }, ['Will the first one be here in 35 minutes?', 'Yes, Gulab Jamun takes about 29 minutes to reach you.'], ['pehla wala 35 minute mein aa jayega?', 'Haan, Gulab Jamun mein 29 minute lagenge.']],
    [{ at: ['S1'], limits: ['kitchen_rating>=4'] }, ['Is the first one from a kitchen rated 4 or higher?', 'Yes, Gulab Jamun comes from Chaat Point 23, which is rated 4.6 out of 5.'], ['kya pehla wala 4 ya zyada rating wale kitchen ka hai?', 'Haan, Gulab Jamun Chaat Point 23 se hai, jiski rating 5 mein se 4.6 hai.']],
    [{ at: ['table'], limits: ['km<=3'] }, ['Which of these come from within 3 km?', 'None of these is within 3 km. The closest is Gulab Jamun, 6.2 km.'], ['inme se 3 km ke andar wali kaunsi hai?', 'Inme se koi 3 km ke andar nahi hai. Sabse kareeb Gulab Jamun hai, 6.2 km.']],
  ],
  mixed: [
    [{ at: ['S1'], with: ['rice'] }, ['Is the first one a rice dish?', "No, Butter Chicken isn't a rice dish."], ['kya pehla wala rice hai?', 'Nahi, Butter Chicken rice wali dish nahi hai.']],
    [{ at: ['table'], without: ['rice'] }, ['Which of these are not rice dishes?', "Butter Chicken, Chilli Paneer and Veg Manchurian aren't rice dishes. The others are."], ['inme se kaunsi rice wali nahi hai?', 'Butter Chicken, Chilli Paneer aur Veg Manchurian rice wali dish nahi hain. Baaki hain.']],
    [{ at: ['S1'], with: ['veg'], limits: ['price<300'] }, ['Is the first one vegetarian and under 300?', 'Butter Chicken has meat or fish. It costs ₹286, so it is under ₹300.'], ['kya pehla wala veg aur 300 se kam hai?', 'Butter Chicken mein meat ya fish hai. Iska daam ₹286 hai, yaani ₹300 se kam hai.']],
    // A dish is no kitchen. It is from one.
    [{ at: ['table'], sort: 'most kitchen_rating' }, ['Which of these comes from the best kitchen?', 'Butter Chicken is from the best kitchen, Masala Kitchen 17, rated 4.7 out of 5.'], ['inme se sabse achhe kitchen ki kaunsi hai?', 'Sabse achhe kitchen ki Butter Chicken hai, Masala Kitchen 17 se, 5 mein se 4.7.']],
    [{ at: ['S1'], sort: 'most kitchen_rating' }, ['Is the first one from the best kitchen?', 'Yes, Butter Chicken is from the best kitchen of these, 4.7 out of 5.'], ['kya pehla wala sabse achhe kitchen ka hai?', 'Haan, Butter Chicken inme sabse achhe kitchen ki hai, 5 mein se 4.7.']],
    // Two kitchens that they name. The best one in the city is another one, and nobody has asked about it.
    [{ at: [masala, spice], sort: 'most kitchen_rating' }, [`Which kitchen is better, ${masala} or ${spice}?`, `${masala} is rated higher, 4.7 out of 5. ${spice} is rated 4 out of 5.`], [`${masala} aur ${spice} mein kaunsa achha hai?`, `${masala} ki rating zyada hai, 5 mein se 4.7. ${spice} ki rating 5 mein se 4 hai.`]],
    [{ at: [masala, spice], sort: 'least km' }, [`Which is closer, ${masala} or ${spice}?`, `${spice} is nearer, 1.6 km. ${masala} is 2.6 km away.`], [`${masala} aur ${spice} mein kaunsa paas hai?`, `${spice} zyada paas hai, 1.6 km. ${masala} 2.6 km door hai.`]],
    [{ at: [masala, spice], sort: 'least price_band' }, [`Which is cheaper, ${masala} or ${spice}?`, `${masala} is cheaper, in price band 2 (1 is the cheapest). ${spice} is in price band 3.`], [`${masala} aur ${spice} mein kaunsa sasta hai?`, `${masala} zyada sasta hai, price band 2 (1 sabse sasta). ${spice} price band 3 mein hai.`]],
    // A price band is no price.
    [{ at: ['table'], limits: ['price_band=1'] }, ['Which of these come from a kitchen in price band 1?', "Schezwan Fried Rice (price band 1) is from a kitchen in price band 1. The others aren't."], ['inme se price band 1 wali kaunsi hai?', 'Schezwan Fried Rice (price band 1) price band 1 wale kitchen se hai. Baaki nahi.']],
    // Three isn't "4 or more", even if it is spicy.
    [{ at: ['table'], limits: ['spice>=4'] }, ['Which of these are at spice level 4 or more?', "Schezwan Fried Rice (5 out of 5) and Chilli Paneer (5 out of 5) are very spicy. The others aren't."], ['inme se 4 ya zyada teekhi kaunsi hai?', 'Schezwan Fried Rice (5 mein se 5) aur Chilli Paneer (5 mein se 5) bahut spicy hain. Baaki nahi.']],
    [{ at: ['table'], limits: ['cooking<15'] }, ['Which of these are cooked in under 15 minutes?', "Chilli Paneer (10 minutes) is cooked in under 15 minutes. The others aren't."], ['inme se 15 minute se kam mein kaunsi banti hai?', 'Chilli Paneer (10 minute) 15 minute se kam mein tayyar hai. Baaki nahi.']],
  ],
};

for (const [name, questions] of Object.entries(rows) as [keyof typeof tables, typeof rows.hot][]) test(`answers about ${tables[name][0]} read like a person's`, async t => {
  let plan: { name: string; args: Record<string, unknown> };
  const provider: Provider = { label: 'Offline', async propose() { return structuredClone(plan); } };
  const { app } = await open(t, { provider, profile: { city: 'Pune' } });
  const [say, args] = tables[name];
  plan = { name: 'find', args };
  const laid = (await app.ask(say, { fresh: true })).answer;
  const around = { limits: laid.limits, topic: laid.topic, screenDishIds: six(laid.table!).map(d => d.id) };
  const wrong: string[] = [];
  for (const [args, ...both] of questions) for (const [ask, says] of both) {
    plan = { name: 'look', args };
    const { answer } = await app.ask(ask, around);
    if (answer.says !== says) wrong.push(`${ask}\n  want ${says}\n  got  ${answer.says}`);
  }
  assert.equal(wrong.join('\n'), '');
});
