import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { countsIn } from '../src/genie/change.ts';
import { certainly, sureOf, type Sure } from '../src/genie/exact.ts';
import { allergiesIn, termsIn } from '../src/genie/heard.ts';
import type { Inquiry } from '../src/genie/look.ts';
import type { About } from '../src/genie/plan.ts';
import { dishWords, labelsIn, onlyPoints, placesIn, pointedAt, questionIn } from '../src/genie/read.ts';

const dish = (dish_id: string, dish_name: string) => ({ dish_id, dish_name });
const six = [dish('a', 'Gulab Jamun (Regular)'), dish('b', 'Rasmalai'), dish('c', 'Fruit Custard (Large)'), dish('d', 'Peanut Chikki'), dish('e', 'Chocolate Brownie (Combo)'), dish('f', 'Rasmalai (Large)')];
const seen = { choices: six, lines: [dish('z', 'Jeera Rice (Regular)')] };
const ids = (text: string, extra: object = {}) => { const { dishes, by } = pointedAt(text, { ...seen, ...extra }); return `${by}:${dishes.map(d => d.dish_id).join('')}`; };

test('a question about a label is read as one, however it is put', () => {
  const asked: [string, Partial<Inquiry>, string][] = [
    ['Read the label for the first', { about: ['label'], test: null }, 'place:a'],
    ["What's in the second one?", { about: ['label'] }, 'place:b'],
    ['what is in it', { about: ['label'] }, 'it:c'],
    ['Does the gulab jamun have milk?', { about: ['label'], test: { with_any: ['dairy'] } }, 'name:a'],
    ['is there any dairy in the third one', { about: ['label'], test: { with_any: ['dairy'] } }, 'place:c'],
    ['ingredients of the fourth dish', { about: ['label'] }, 'place:d'],
    ['Is the brownie safe for a peanut allergy?', { about: ['label'], test: { with_any: ['peanut'] }, safe: true }, 'name:e'],
    ['Can I eat the first one if I am allergic to nuts?', { about: ['label'], test: { with_any: ['peanut', 'tree_nut'] }, safe: true }, 'place:a'],
    ['show me the allergens for number 2', { about: ['label'] }, 'place:b'],
    ['what is the custard made of', { about: ['label'] }, 'name:c'],
    ['is it gluten free?', { about: ['label'], test: { exclude_allergens: ['gluten'] } }, 'it:c'],
    ['does this contain soy', { about: ['label'], test: { with_any: ['soy'] } }, 'it:c'],
    ['which of these have egg?', { about: ['label'], test: { with_any: ['egg'] } }, 'all:abcdef'],
    ['Is it safe for me?', { about: ['label'], safe: true }, 'it:c'],
    ['isme kya hai', { about: ['label'] }, 'it:c'],
    ['Kya pehle wale mein dairy hai?', { about: ['label'], test: { with_any: ['dairy'] } }, 'place:a'],
    ['doosre wale mein moongphali hai kya', { about: ['label'], test: { with_any: ['peanut'] } }, 'place:b'],
    ['rasmalai mein kya kya daala hai', { about: ['label'] }, 'name:bf'],
    ['isme anda toh nahi hai?', { about: ['label'], test: { with_any: ['egg'] } }, 'it:c'],
    ['teesre ka label batao', { about: ['label'] }, 'place:c'],
    ['main dairy nahi khata, kya pehla wala theek rahega?', { about: ['label'], test: { with_any: ['dairy'] }, safe: true }, 'place:a'],
  ];
  for (const [text, want, which] of asked) {
    const question = questionIn(text);
    assert.ok(question, text);
    assert.deepEqual(Object.fromEntries(Object.keys(want).map(key => [key, question[key as keyof Inquiry]])), want, text);
    assert.equal(ids(text, { open: 'c' }), which, text);
  }
});

test('the other questions that the menu answers', () => {
  const asked: [string, About | { with: string[] }, string][] = [
    ['is the second one vegetarian?', { with: ['veg'] }, 'place:b'], ['is there a veg dish here?', { with: ['veg'] }, 'all:abcdef'], ['which of these is jain', { with: ['jain'] }, 'all:abcdef'],
    ['does the first have meat?', { with: ['nonveg'] }, 'place:a'], ['kya yeh veg hai?', { with: ['veg'] }, 'it:c'], ['is it vegan', { with: ['vegan'] }, 'it:c'],
    ['how spicy is the first one?', 'spice', 'place:a'], ['kya doosra wala teekha hai', 'spice', 'place:b'], ['is it spicy?', 'spice', 'it:c'],
    ['price of the first one', 'price', 'place:a'], ['how much is the last one?', 'price', 'place:f'], ['pehla wala kitne ka hai', 'price', 'place:a'], ['What does the jeera rice cost?', 'price', 'name:z'],
    ['how long does the second take?', 'minutes', 'place:b'], ['isme kitna time lagega', 'minutes', 'it:c'],
    ['tell me about the first one', 'everything', 'place:a'], ['describe the second one', 'everything', 'place:b'], ['doosre wale ke baare mein batao', 'everything', 'place:b'], ["what's the fifth one?", 'everything', 'place:e'],
    ['which kitchen is the first from?', 'kitchen', 'place:a'], ['is the first one any good?', 'rating', 'place:a'],
  ];
  for (const [text, topic, which] of asked) {
    const question = questionIn(text);
    if (typeof topic === 'string') assert.deepEqual(question?.about, [topic], text);
    else assert.deepEqual([question?.about, question?.test], [[], topic], text);
    assert.equal(ids(text, { open: 'c' }), which, text);
  }
  assert.equal(questionIn('how much are three portions of the first?')!.count, 3);
  assert.equal(questionIn('do plate pehle wale ka daam')!.count, 2);
  for (const [text, whatIf] of [['if I doubled it, how much?', { times: 2 }], ['how much would it be if I made it three?', { count: 3 }], ['agar 2 kar dun toh kitna hoga', { count: 2 }], ['What would three cost?', { count: 3 }]] as const) {
    assert.deepEqual([questionIn(text)?.about, questionIn(text)?.whatIf], [['price'], whatIf], text);
  }
  assert.equal(questionIn('How much for 4?')!.count, 4);
});

test('wishes, limits and orders are no questions about a label', () => {
  for (const text of ['something sweet', 'something without dairy', 'anything dairy free?', 'do you have sweets without nuts?', 'no peanuts', "I'm allergic to peanuts", 'show me veg food', 'kuch meetha bina doodh ke',
    'biryani under 300', 'add the first one', 'the second one', 'pehla wala de do', 'I like the first one', 'yes', 'where is my order?', 'how long until my order arrives?', 'what is in my basket?', "what's my total?",
    'double it', 'make it 3', 'is anything open now?', 'show me something not too spicy', 'any price is fine', 'cancel my order', 'eggs are fine', 'thanks', 'anything spicy?', 'mujhe dairy se allergy hai',
    'peanut chikki', 'egg biryani', 'paneer', 'could I get paneer, only I want it without any gluten?', 'can you find me something without nuts?', 'show me another one', 'what do you recommend?', 'is there anything cheaper?', 'when do you open?']) {
    assert.equal(questionIn(text), null, text);
  }
});

test('which dish they mean, and when nobody can tell', () => {
  assert.equal(ids('the first one', {}), 'place:a');
  assert.equal(ids('the seventh', { choices: six.slice(0, 2) }), 'unknown:');
  assert.equal(ids('the fourth one', { choices: six.slice(0, 2) }), 'nowhere:');
  assert.equal(ids('the first and the third'), 'place:ac');
  assert.equal(ids('the large rasmalai'), 'name:f');
  assert.equal(ids('what is in it'), 'unknown:');
  assert.equal(ids('what is in it', { focus: 'b' }), 'it:b');
  assert.equal(ids('what is in it', { focus: 'b', open: 'd' }), 'it:d');
  assert.equal(ids('what is in the sushi', { focus: 'b' }), 'unknown:');
  assert.equal(dishWords('what is in the sushi'), 'sushi');
  assert.equal(dishWords('Does the dal makhani have milk?'), 'dal makhani');
  assert.equal(dishWords('is there egg in the egg biryani'), 'egg biryani');
  assert.equal(dishWords('kya paneer biriyani mein kaju hai'), 'paneer biryani');
  assert.deepEqual(labelsIn('peanut chikki without milk'), ['dairy']);
  assert.deepEqual(placesIn('option 2 and #4', 6), [2, 4]);
  assert.deepEqual(placesIn('first of all, tell me about the second order', 6), []);
});

test('what someone wants to change is read without a model when there is no doubt', () => {
  const sure: [string, Sure | null][] = [
    ['any price is fine', { does: 'widen', price: true, minutes: false }], ['forget the budget', { does: 'widen', price: true, minutes: false }], ["price doesn't matter", { does: 'widen', price: true, minutes: false }],
    ['no budget', { does: 'widen', price: true, minutes: false }], ['budget ki chinta nahi', { does: 'widen', price: true, minutes: false }], ['no hurry', { does: 'widen', price: false, minutes: true }], ['jaldi nahi hai', { does: 'widen', price: false, minutes: true }],
    ['forget the budget, no rush', { does: 'widen', price: true, minutes: true }],
    ['from any kitchen', { does: 'anywhere' }], ['show me other kitchens', { does: 'anywhere' }], ['kisi bhi kitchen se', { does: 'anywhere' }], ['any restaurant is fine', { does: 'anywhere' }],
    ['eggs are fine', { does: 'eggs', only: false }], ['anda chalega', { does: 'eggs', only: false }], ['I eat eggs but no meat', { does: 'eggs', only: true }], ['Eggs are okay for this meal', { does: 'eggs', only: false }],
    ['dairy is fine now', { does: 'allow', labels: ['dairy'] }], ['I can eat peanuts', { does: 'allow', labels: ['peanut'] }], ['allow gluten', { does: 'allow', labels: ['gluten'] }],
    ['the second one', { does: 'choose' }], ['fifth', { does: 'choose' }], ['add the fifth one', { does: 'choose' }], ["I'll take the sixth one please", { does: 'choose' }], ['add it', { does: 'choose' }], ['pehla wala de do', { does: 'choose' }],
    ['add two of the first', { does: 'choose', quantity: 2 }], ['doosra wala add kar do', { does: 'choose' }], ['number 4', { does: 'choose' }], ['isko add kar do', { does: 'choose' }],
    ['I like the first one', { does: 'like' }], ['the second one looks good', { does: 'like' }], ['pehla wala accha lag raha hai', { does: 'like' }],
    // Everything else is for the model, or for the other rules.
    ['show me biryani from any kitchen', null], ['any price is fine, show me paneer', null], ['are any kitchens open?', null], ['no eggs', null], ["I don't eat eggs", null], ['dairy is not fine', null], ['peanuts are not okay', null],
    ['if I add the first one, how much?', null], ['add the first and remove the second', null], ['under 300', null], ['yes', null], ['make it 3', null], ["I don't like the first one", null], ['not the first one', null], ['something sweet', null], ['is the first one fine?', null],
  ];
  assert.deepEqual(sure.flatMap(([text, want]) => (isDeepStrictEqual(sureOf(text, false), want) ? [] : [[text, sureOf(text, false)]])), []);
  for (const text of ['yes', 'ok', 'haan', 'raise it', 'sure, go ahead', 'chalega', 'theek hai']) assert.deepEqual(sureOf(text, true), { does: 'agree' }, text);
  for (const text of ['no', 'nahi', 'no thanks']) assert.deepEqual(sureOf(text, true), { does: 'refuse' }, text);
  assert.equal(sureOf('yes, but not today', true), null);
  // A word for a taste that is part of a name is no taste.
  const tastes = (text: string) => termsIn(text).filter(term => ['taste', 'cuisine'].includes(term.meaning?.is ?? '')).map(term => term.said);
  for (const [text, want] of [['anything sweet', ['sweet']], ['sweet corn soup', []], ['kuch meetha', ['meetha']], ['sweet and sour chicken', []], ['something spicy', ['spicy']], ['not too spicy', ['spicy']], ['kuch teekha', ['teekha']], ['biryani', []], ['a hot dog', []]] as const) assert.deepEqual(tastes(text), want, text);
  assert.ok(onlyPoints('the second one') && onlyPoints('rasmalai') && !onlyPoints('add the second one') && !onlyPoints('yes'));
});

test('an allergy is heard however they put it, and nothing else is taken for one', () => {
  const heard: [string, avoid: string[], unknown?: true][] = [
    ["I'm allergic to nuts, show me something with dairy", ['peanut', 'tree_nut']], ['nuts se allergy hai', ['peanut', 'tree_nut']], ['lactose intolerant hoon', ['dairy']],
    ['I have trouble with wheat, my stomach is allergic', ['gluten']], ['milk makes me sick', ['dairy']], ['eggs upset my stomach', ['egg']], ['doodh suit nahi karta', ['dairy']], ['doodh se problem hoti hai', ['dairy']],
    ["dairy doesn't suit me", ['dairy']], ["I'm sensitive to soy", ['soy']], ['peanuts give me hives', ['peanut']], ["I can't digest milk", ['dairy']], ["can't eat eggs", ['egg']],
    ['milk is no problem', []], ['doodh se koi dikkat nahi', []], ['no problem with eggs', []], ["I'm not allergic to dairy", []], ["I can't have it, is there something with soy", []],
    ["I'm allergic to sesame", [], true], ['I am allergic to kiwi and peanuts', ['peanut'], true],
  ];
  for (const [text, avoid, unknown = false] of heard) {
    const found = allergiesIn(text);
    assert.deepEqual([found.avoid.sort(), found.unknown], [avoid, unknown], text);
  }
});

test('a price is no kitchen, a kitchen is no taste, and a budget is no number of plates', () => {
  const none = { affirmative: false, clear: false };
  for (const text of ['Find meals below 260', 'meals for 2', 'the nearest kitchen', 'paneer tikka 300']) assert.equal(certainly(text, {}, none), null, text);
  for (const [text, name] of [['Sweet Kitchen 39', 'sweet kitchen 39'], ['browse Dosa Point 12', 'dosa point 12'], ["show me Tadka Cafe 73's menu", 'tadka cafe 73'], ['Dosa Point', 'dosa point']] as const) {
    assert.deepEqual(certainly(text, {}, none), { by: 'plan', plan: { do: 'find', search: { with: [name] }, free: [] } }, text);
  }
  assert.deepEqual(termsIn('something from Sweet Kitchen 39'), []);
  assert.deepEqual([countsIn('meals for six, budget is 3,600'), countsIn('two plates under ₹1,200'), countsIn('kar do'), countsIn('do plate')], [[6], [2], [], [2]]);
});
