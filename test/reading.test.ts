import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { allergiesIn, termsIn } from '../src/genie/heard.ts';
import { amountsIn } from '../src/genie/measure.ts';
import { questionIn } from '../src/genie/read.ts';
import { mend } from '../src/genie/spelling.ts';

// What the code hears in a sentence before it believes a model. `ways.txt` has about 500 ways to say yes and no to a food, and about
// 600 ways to name a limit, in English and in Hinglish. Every one of them has to be heard, whatever the food and the number are.

const ways = new Map<string, string[]>();
for (const line of readFileSync(new URL('ways.txt', import.meta.url), 'utf8').split('\n').filter(Boolean)) {
  if (line.startsWith('# ')) ways.set(line.slice(2), []); else [...ways.values()].at(-1)!.push(line);
}
const foods = ['dairy', 'chinese', 'rice', 'paneer', 'dosa', 'combo', 'jain'];

test('a no is heard as a no, however they put it', () => {
  const wrong = ways.get('no')!.flatMap(way => foods.filter(food => termsIn(mend(way.replaceAll('{x}', food))).find(term => term.said === food)?.wants !== false).map(food => way.replaceAll('{x}', food)));
  assert.deepEqual(wrong, []);
});

test('whoever tells Genie to leave something out asks no question, and whoever asks about a dish does', () => {
  // A question about a label sets no limit, so a wish that is taken for one would lose their allergy.
  const does = ['not include any dairy', 'not add dairy', 'not give me dairy', 'not put dairy in it', 'not suggest dairy', 'not use dairy', 'avoid all dairy', 'leave out the dairy', 'leave dairy out of it', 'keep it dairy free', 'keep dairy out',
    'skip dairy', 'hold the dairy', 'remove dairy', 'hide anything with dairy', 'filter out dairy', 'stay away from dairy', 'show me food without dairy'];
  const asks = ['{}', 'please {}', '{} please', '{}, ok?', 'kindly {}', 'hey genie, {}', 'and {}', '{} from now on', 'can you {}', 'can you please {}?', 'could you {}?', 'would you {}', 'will you {}?', 'is it possible to {}?', 'would it be possible to {}',
    'are you able to {}?', 'can I ask you to {}?', 'I want you to {}', "I'd like you to {}", 'you must {}'];
  const said = asks.flatMap((ask, i) => does.map(what => mend(ask.replace('{}', i < 8 && what.startsWith('not ') ? 'do ' + what : what))));
  assert.deepEqual(said.filter(text => questionIn(text) || !allergiesIn(text).avoid.includes('dairy')), []);
  const questions = ['does it have no dairy?', 'is the first one without dairy?', "don't these have dairy?", "doesn't it have dairy", "don't they have dairy", "isn't it without dairy", 'do they not contain dairy?', 'do not these have dairy', 'does it not contain dairy', "doesn't the second one contain dairy?", 'do the first two not have dairy?',
    'can I have it with a dairy allergy?', 'can I have this without dairy?', 'is it dairy free', 'does this not include dairy?', "don't you add dairy to it?", 'is it possible that it has dairy?', 'could it contain dairy?', 'will it have dairy?',
    'can you tell me if it has dairy?', 'could you double check that it has no dairy?', 'can you figure out if this contains dairy?', 'could you check the label of the first one for dairy?', 'can you confirm that it has no dairy?', 'would you say it has dairy in it?', 'do not contain dairy?', "doesn't have dairy?"];
  assert.deepEqual(questions.filter(text => !questionIn(mend(text))), []);
});

test('a yes is never heard as a no', () => {
  const wrong = ways.get('yes')!.flatMap(way => foods.filter(food => { const term = termsIn(mend(way.replaceAll('{x}', food))).find(({ said }) => said === food); return !term || term.wants === false; }).map(food => way.replaceAll('{x}', food)));
  assert.deepEqual(wrong, []);
});

test('a limit with a number is on the side where they put it', () => {
  const wrong: string[] = [];
  for (const [name, sentences] of ways) {
    const [field, side] = name.split(' ');
    if (!side || name === 'or not') continue;
    for (const say of sentences) {
      const n = Number(say.match(/\d+/)![0]);
      const found = amountsIn(mend(say)).map(({ field, range }) => `${field} ${JSON.stringify(range)}`).join();
      if (found !== `${field} ${JSON.stringify({ [side]: n })}`) wrong.push(`${say}: ${found || 'nothing'}, and not ${name}`);
    }
  }
  assert.deepEqual(wrong, []);
});

test('a no turns a limit around when it is about the limit, and only then', () => {
  const wrong = ways.get('or not')!.flatMap(line => {
    const [right, say] = line.split(' | ') as [string, string];
    const found = amountsIn(mend(say)).map(({ range }) => Object.keys(range).join() || 'any').join() || 'nothing';
    return found === right || (right === 'nothing' && found === 'any') ? [] : [`${say}: ${found}, and not ${right}`];
  });
  assert.deepEqual(wrong, []);
});

test('a no that belongs to a food leaves the price and the time alone', () => {
  const sides = {
    under: ['paneer with no {x} under 200', 'no {x} under 200', 'no {x}, under 200', 'dosa no {x} under 200', 'without {x} under 200', '{x} nahi, 200 se kam', 'bina {x} ke 200 se kam', 'no {x} and under 200', "don't want {x}, under 200", 'no {x} less than 200', 'no {x} within 30 minutes', 'no {x} in 30 minutes', 'no {x} up to 200'],
    over: ['paneer with no {x} over 200', 'no {x} above 200', 'something with no {x} more than 200', 'without {x} over 200'],
  };
  const wrong = Object.entries(sides).flatMap(([side, frames]) => frames.flatMap(frame => ['spice', 'dairy', 'onion', 'garlic', 'nuts', 'meat', 'egg', 'rice', 'paneer', 'chilli', 'sugar', 'chinese', 'combo'].flatMap(food => {
    const say = frame.replace('{x}', food);
    const found = amountsIn(mend(say)).map(({ range }) => Object.keys(range).join() || 'any');
    return found.length === 1 && (side === 'under' ? ['under', 'at_most'] : ['over', 'at_least']).includes(found[0]!) ? [] : [`${say}: ${found.join() || 'nothing'}`];
  })));
  assert.deepEqual(wrong, []);
});

test('no spice, a mild one and a hot one are three wishes', () => {
  const spice = (say: string) => termsIn(mend(say)).filter(term => term.meaning?.is === 'taste').map(({ meaning, wants }) => (wants === false ? 'not ' : '') + JSON.stringify((meaning as { range: object }).range)).join();
  for (const [range, ...all] of [
    ['{"at_most":0}', 'no spice', 'without any spice', 'zero spice', 'no spice at all', 'not spicy at all', 'not at all spicy', 'bina mirch ke', 'mirch bilkul nahi', 'bilkul teekha nahi', 'teekha bilkul nahi', 'zara bhi teekha nahi', 'no chilli', 'no mirchi please', 'spice free', 'mirch zero', '0 mirch', 'no chillies', 'spice nahi chahiye', "I don't want any spice", 'completely non spicy'],
    ['{"under":3}', 'not spicy', 'non-spicy food', 'nonspicy', 'mild', 'not much spice', 'not too much spice', 'not a lot of spice', "I don't want too much spice", 'zyada mirch nahi', 'mirch zyada nahi'],
    ['not {"at_least":3}', 'nothing spicy', 'teekha nahi', "I can't eat spicy"],
    ['{"at_least":3}', 'spicy', 'teekha', 'spice chalega', 'kuch teekha dikhao'],
  ] as [string, ...string[]][]) assert.deepEqual(all.filter(say => spice(say) !== range).map(say => `${say}: ${spice(say)}`), [], range);
  // "Chilli paneer" is a dish.
  assert.deepEqual(termsIn('no chilli paneer').map(({ said, wants }) => [said, wants]), [['chilli paneer', false]]);
});

test('"non dairy", "zero dairy" and "dairy-less" are without dairy, and "non veg" is what it always was', () => {
  for (const [say, ...avoid] of [['non dairy dessert', 'dairy'], ['non-dairy', 'dairy'], ['zero dairy', 'dairy'], ['dairy-less', 'dairy'], ['egg less cake', 'egg'], ['eggless cake', 'egg'], ['non-gluten options', 'gluten'], ['nut-less desserts', 'peanut', 'tree_nut']] as [string, ...string[]][]) assert.deepEqual(allergiesIn(mend(say)).avoid, avoid, say);
  for (const say of ['non veg', 'non-veg biryani', 'non vegetarian food']) assert.ok(termsIn(mend(say)).some(term => term.meaning?.is === 'mark' && term.wants !== false), say);
});
