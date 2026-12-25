import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { asksFor, countsIn, which, type Row } from '../src/genie/change.ts';
import { sureOf } from '../src/genie/exact.ts';
import { mend } from '../src/genie/spelling.ts';
import { others, requests } from '../scripts/requests.ts';
import { wordings } from './wording-helpers.ts';

// Which change somebody asks for, how many, and which dish they mean. A model that is wrong may not change an order, and this is
// what stops it. Every sentence here was read wrongly once, or stands next to one that was.

const reads = (what: Parameters<typeof asksFor>[1], yes: string[], no: string[]) => {
  assert.deepEqual(yes.filter(say => !asksFor(mend(say), what)), [], `these ask for "${what}"`);
  assert.deepEqual(no.filter(say => asksFor(mend(say), what)), [], `these don't ask for "${what}"`);
};

test('whoever wants to keep a dish keeps it, also when they speak of removing', () => {
  reads('remove', ['isko hata do, nahi chahiye', "remove it, I don't want it", 'nahi chahiye', 'yeh khana nahi chahiye', 'hata do', "I don't want it anymore", 'nikaal do, nahi chahiye mujhe', 'nvm take it out', "I don't need the dosa",
    "I can't eat that, take it off", 'nahi, hata do', "don't want this any more", 'take one off', 'ek nikaal do'],
  ["I don't want to remove it", "I don't want it removed", 'hatana nahi chahiye', 'isko mat hatao', "don't remove it", 'hata mat do', 'should I remove it?', 'kya hata dun', 'remove nahi karna', "no don't take it off", "I don't need to take it off",
    'cancel karna nahi chahiye', 'mujhe nahi hatana', "I don't want you to remove it", 'I do not want you to take it off', "you shouldn't remove it", "you mustn't delete it", "I'd rather not have it removed", 'isko hatana nahi hai']);
  reads('empty', ['sab hata do, kuch nahi chahiye', "remove everything, I don't want anything", 'empty my cart', 'poora order hata do'], ["don't remove everything", 'sab mat hatao', "I don't want to empty my cart"]);
});

test('an order is cancelled when they say so, and a reason is no doubt about it', () => {
  reads('cancel', ['I no longer need my order, please cancel it.', "I'm not hungry any more, cancel my order", 'mujhe order nahi chahiye, cancel kar do', "I don't want it any more, cancel it", 'cancel it, I do not need it any more', "I won't be home, cancel the order",
    'cancel kar do, nahi chahiye ab', 'call off my order', 'call the whole order off'],
  ["I don't want to cancel my order", "I don't need it cancelled", 'order cancel mat karo', "cancel it, no wait, don't", "don't cancel it", 'never cancel my order', "please don't cancel, I need it", 'nahi cancel karna', 'I do not want you to cancel it', 'should I cancel it?']);
});

test('only what belongs on an order is put there', () => {
  reads('add', ['add it', 'pehla wala de do, bas', 'put the first one on my order', 'get the second one', 'add the two dosas'],
    ["don't add it", 'isko add mat karo', 'Put the highest rated ones at the top.', 'put the cheapest first', 'keep the best ones on top', 'show the quickest at the top of the list', 'one of these two, please: dosa or idli']);
  reads('more', ['+1 of that', 'ek aur daal do', 'one more of those', 'ek aur badha do'], ['the two of us', 'make it two']);
});

test('how many they say, and no other number', () => {
  for (const [say, ...counts] of [
    ['take one off', 1], ['ek nikaal do', 1], ['remove two', 2], ['3 dosas pls', 3], ['teen dosa chahiye', 3], ['do dosa please', 2], ['+1 of that', 1], ['2 of the second one', 2], ['give me two of these', 2], ['ek ek dosa sabke liye', 1],
    // "Do" is two in Hindi and nothing of the kind in English, and a limit is no number of portions.
    ['What do people like the most here?'], ['which dishes do people order'], ['how do kitchens rate'], ['add these two'], ['the two of us'], ['in dono mein se'], ['nikaal do'], ['pehla wala de do'],
    ['250 ke neeche jain khana chahiye'], ['inme se 4 ya zyada teekhi kaunsi hai?'], ['The spice level should be no higher than 1.'], ['Does the second one cost 200?'], ['not more than 3 km away'], ['dosa from Masala Kitchen 17'],
  ] as [string, ...number[]][]) assert.deepEqual(countsIn(mend(say)), counts, say);
});

const row = (dish_id: string, dish_name: string, more: Partial<Row>): Row => ({ dish_id, dish_name, allergens: [], veg_type: 'veg', jain_friendly: false, spice_level: 0, total_inr: 100, eta_minutes: 20, ...more });
const bill = [
  row('D1', 'Kadai Paneer (Special)', { allergens: ['dairy'], spice_level: 4, total_inr: 228 }),
  row('D2', 'Jeera Rice', { jain_friendly: true, total_inr: 150 }),
  row('D3', 'Butter Chicken (Combo)', { allergens: ['dairy', 'tree_nut'], veg_type: 'nonveg', spice_level: 1, total_inr: 300 }),
];

test('"I don\'t want the spicy one" is about the spicy one', () => {
  for (const [say, dish] of [
    ["I don't want the spicy one", 'D1'], ['spicy wala nahi chahiye', 'D1'], ['spicy wala hata do', 'D1'], ['remove the spicy one', 'D1'], ['take the spicy one off', 'D1'], ['get rid of the spicy one', 'D1'], ['drop the one without dairy', 'D2'], ['take out the one with nuts', 'D3'], ["I don't need the combo", 'D3'], ['combo nahi chahiye', 'D3'], ["I don't want the one with nuts", 'D3'], ['nuts wala nahi chahiye', 'D3'],
    ['non veg wala nahi chahiye', 'D3'], ['I no longer want the chicken', 'D3'], ['chicken nahi chahiye', 'D3'], ["don't need the jain one", 'D2'], ['take off the one without dairy', 'D2'], ['sabse mehnga wala hata do', 'D3'], ["I don't want the most expensive one", 'D3'],
  ] as const) assert.equal(which(say, bill).one?.dish_id, dish, say);
});

test('a limit goes when it no longer matters to them, and stays when it does', () => {
  const lifts = (say: string) => { const sure = sureOf(mend(say), false); return sure?.does === 'widen' ? (['price', 'minutes', 'taste', 'stars'] as const).filter(what => sure[what]).join() : ''; };
  for (const [what, ...all] of [
    ['price', 'price no bar', 'any price is ok', 'money is no object', 'paise ki koi baat nahi', 'Never mind the price limit.', 'whatever it costs', 'thoda mehnga bhi chalega', 'forget the price', 'no price limit', 'kitne ka bhi ho'],
    ['minutes', 'I have plenty of time now.', 'no rush actualy', 'jaldi nahi hai ab', 'time ki koi tension nahi', "I don't mind if it's late", "it's not urgent", 'late hoga toh chalega', 'any time limit is fine'],
    ['taste', 'mirch jitni bhi ho, koi baat nahi', 'spice dosnt matter', 'kitna bhi teekha ho, chalega', "how spicy it is doesn't matter", 'skip the spice limit', 'no spice limit'],
    ['stars', 'ratings dont matter', 'rating kuch bhi ho', 'drop the rating filter', 'koi bhi rating'],
    // Whoever says "no" without "limit" wants none of it, or has none.
    ['', 'no spice', 'no money', 'no time', "I don't have much time", 'price matters', 'rating is important', 'mirch bilkul nahi', 'without any spice', 'show me dishes without any spice', 'skip the spice', 'der mat karna', 'spice is a problem for me', 'mehnga nahi chalega', 'not too late', 'is late ok?', 'any hot dishes', 'something not too expensive'],
  ] as [string, ...string[]][]) assert.deepEqual(all.filter(say => lifts(say) !== what), [], what || 'nothing');
});

test('whoever names one of the dishes and wants it gets it, and no question about its label', () => {
  for (const say of ['Can I have the second one?', 'The second one sounds great, I\'ll take it.', 'Alright, the second one it is.', 'the second one then', 'could we get the second one please', 'ok, the second one', 'Put the first dish in for me']) assert.equal(sureOf(mend(say), false)?.does, 'choose', say);
  for (const say of ['I like it hot, so bring on the spice.', 'I love my food spicy', 'can I have something else', "not the second one", 'is the second one good?']) assert.notEqual(sureOf(mend(say), false)?.does, 'choose', say);
  assert.equal(sureOf('I like it hot, so bring on the spice.', false), null);
  assert.equal(sureOf('I like it', false)?.does, 'like');
});

test('whoever looks for something gives no wrong model leave to change their order', () => {
  // "Less than 200", "4 or more stars" and "I'd like the same but sooner" ask for no change. A model that takes them for one is stopped
  // here. What is left are sentences like "3 dosa chahiye", which can mean both.
  const looking = [...requests, ...others, ...wordings].filter(({ plan }) => plan.name !== 'change');
  assert.ok(looking.length > 1500, String(looking.length));
  const most = { more: 0, empty: 0, cancel: 0, less: 9, remove: 10, swap: 5, set: 13, add: 16 } as const;
  for (const [what, limit] of Object.entries(most) as [keyof typeof most, number][]) {
    const found = looking.filter(({ say }) => asksFor(mend(say), what)).map(({ say }) => say);
    assert.ok(found.length <= limit, `${found.length} of them read as "${what}": ${found.join(' | ')}`);
  }
});

test('"want", "like", "get" and "give" take a dish, and don\'t when they say what it should be like', () => {
  reads('add', ['I want the first one', "I'd like the second one", 'give me the first one', "I'll take that one", 'get me the paneer one', 'add the same again', 'I want this one', 'pehla wala chahiye', 'mujhe yahi chahiye', "I'll have the cheapest one", 'I want two of the first one', "I'd like the first one, it looks good",
    'I want that', 'sure, I want the first one', "The second one is cheaper, I'll take that", 'gimme one more', 'order the first one'],
  ["I'd like the same but sooner.", "I'd like the same but cheaper", 'I want these but veg', "I'd like that one but milder", 'get me the same from another kitchen', 'can I get it cheaper', 'I want it faster', "I'll take something cheaper", 'mujhe yahi chahiye par sasta', 'I want those in under 30 minutes',
    "I'd like these cheapest first", 'give me something better rated', "I'd like one more option", 'give me other options', 'I want to see the first one', "I'd like to know more about the second one", 'can you get me the price of the first one', 'I want it to be under 200', 'I want the first one but in large',
    'order them by price', 'give me the ones under 200', 'give me the veg ones', 'I want to compare the first two', 'get rid of the first one', 'take me to the first one', 'take it off', 'Drop it from my order, please.', 'whats in my order', 'Take as long as you need.', 'I want to eat from the best restaurant you have.']);
  reads('more', ['one more', 'ek aur', 'aur ek daal do', '1 more pls', "I'd like another one of those.", 'ek aur chahiye', "I'll need two more of those", 'thoda aur'], ['4 or more stars', '250 se kam aur 30 minute ke andar', 'the rating doesn\'t matter any more', 'sabse zyada rating wali dish', 'zyada mirch wala', 'show me more', 'pehle aur doosre mein antar batao', 'more than 400']);
  reads('less', ['one less', 'ek kam karo', 'I want one fewer', 'reduce it by one', 'take one away'], ['remove the dairy one from the list', 'less than 200', '200 se kam mein kuch', 'less spicy please', 'thoda kam teekha', 'kam se kam 4 rating', "I'd take either dosa or idli.", 'sabse kam daam wali dish']);
  reads('empty', ['remove everything', 'empty my cart', 'clear the whole order', 'sab hata do'], ['clear everything from the screen', 'table se sab hata do', 'Please remove that from my order.', 'Could you remove everything that has dairy in it?', 'remove all the paneer']);
  reads('remove', ["I don't want the spicy one", 'spicy wala nahi chahiye', "I don't need the combo", 'remove the dosa from my list'], ['spicy wala khana nahi chahiye', 'spicy wale nahi chahiye', 'remove the spicy ones from the list', 'take the dosa off the table', "I don't want anything spicy", '45 minute se pehle nahi chahiye', 'meat nahi chahiye', "I don't want food from Masala Kitchen 17.", "I don't want any meat in it.", 'combo nahi chahiye mujhe']);
});

test('whoever asks for a change is heard, in 231 ways', () => {
  let what: Parameters<typeof asksFor>[1] = 'add';
  const missed = readFileSync(new URL('changes.txt', import.meta.url), 'utf8').split('\n').filter(Boolean).filter(line => {
    if (line.startsWith('# ')) { what = line.slice(2) as typeof what; return false; }
    return !asksFor(mend(line), what);
  });
  assert.deepEqual(missed, []);
});
