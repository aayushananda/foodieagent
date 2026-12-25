import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actionPolicy } from '../src/genie/actions.ts';
import { language } from '../src/genie/language.ts';
import { mend } from '../src/genie/spelling.ts';
import { open } from './table-helpers.ts';

test('a slip in a word that matters is put right', () => {
  for (const [typed, meant] of [
    ['smth with egg or diary', 'something with egg or dairy'], ['im alergic to penuts n shelfish', 'im allergic to peanuts and shellfish'], ['whch ones r the cheepest', 'which ones are the cheapest'],
    ['spice dosnt matter', 'spice doesnt matter'], ['cancl my order pls', 'cancel my order please'], ['w/o onion', 'without onion'], ['the quikest vegitarian thing', 'the quickest vegetarian thing'],
    ['open at midnite', 'open at midnight'], ['kch tekha dikao', 'kuch teekha dikhao'], ['mje panner nhi chaiye', 'mujhe panner nahi chahiye'], ['spicyyy noodels', 'spicy noodles'], ['undr 200 frm any kitchn', 'under 200 from any kitchen'],
  ]) assert.equal(mend(typed!), meant);
});

test('real words, other dishes and the names of kitchens stay as they are', () => {
  for (const text of ['I have cancer, what can I eat?', 'something light for later', 'a chance to change it', 'Urban Kitchen 119, please', 'food from Royl Kitchen 9', 'magar mujhe paani manga do', 'saste aur sabhi khane', 'poha, thukpa and lasagna',
    "I'm looking for a table, and I booked one", 'when do they close?', 'itna teekha nahi', 'jitna jaldi ho sake', 'iski keemat bata do', 'the waiter was better', 'I don’t want it', "that's not mine", 'show me 2 of those for 300']) assert.equal(mend(text), text);
});

test('an allergy with a slip in it still counts, and a yes with one does not', () => {
  const policy = (raw: string, pending?: object) => actionPolicy(raw, { ...(pending && { pending }) } as never, mend(raw));
  assert.deepEqual(policy('im alergic to penuts').avoid, ['peanut']);
  assert.deepEqual(policy('severe alergy to shelfish').avoid, ['shellfish']);
  const quote = { confirmation_id: 'c', total_inr: 200 };
  assert.ok(policy('yes', { kind: 'approve', quote }).approved);
  for (const text of ['yess', 'yws', 'confrm', 'plac it', 'cancl', 'yes pls add one']) assert.equal(policy(text, { kind: 'approve', quote }).approved, undefined, text);
  // A yes that names what Genie has asked about. It counts for that and for nothing else.
  for (const text of ['yes, cancel it', 'haan cancel kar do', 'Haan, cancel karo', 'haan, order cancel kar do']) {
    assert.deepEqual([policy(text, { kind: 'cancel', order: 'o' }).approved?.name, policy(text, { kind: 'approve', quote }).approved], ['cancel_order', undefined], text);
  }
  for (const text of ['haan, cancel mat karo', 'haan cancel kar do?', 'cancel kar do', 'haan lekin abhi cancel nahi karna', 'haan canel kar do', 'haan, order kar do cancel mat karo']) assert.equal(policy(text, { kind: 'cancel', order: 'o' }).approved, undefined, text);
});

test('Genie answers in the language they write in, and keeps to it for a name', () => {
  for (const text of ['Something spicy', 'mild and veg', 'From any kitchen', 'dosa or idli', 'Okay, up to ₹300 then', 'whats the cheapest', 'yes']) assert.equal(language(text, 'hinglish'), 'english', text);
  for (const text of ['kuch teekha', 'ek aur', 'dosa ya idli', 'kisi bhi kitchen se chalega', 'sirf veg', '200 se kam', 'wahi, bina dairy ke']) assert.equal(language(text, 'english'), 'hinglish', text);
  for (const text of ['Masala Kitchen 17', 'Paneer Butter Masala', 'ok', 'biryani']) assert.deepEqual([language(text, 'english'), language(text, 'hinglish')], ['english', 'hinglish'], text);
});

test('how somebody eats is a diet, and never a wish for a dish with egg', async t => {
  for (const says of ['I eat eggs but no meat', 'eggs are ok, no meat', "I don't eat meat but I eat eggs", 'no meat but eggs are fine', 'main anda khata hoon par meat nahi', 'anda chalega, non veg nahi']) assert.equal(mend(says), "I'm eggetarian", says);
  for (const says of ['something with egg but no meat', 'egg biryani, no meat', 'I eat eggs']) assert.equal(mend(says), says);
  const { app } = await open(t, { profile: { city: 'Pune' } });
  // The dish they asked for used to get lost behind the diet, and the diet behind a wish for egg.
  const sweet = (await app.ask("gulab jamun, I'm eggetarian", { fresh: true })).answer;
  assert.ok(sweet.table!.dishes.every(d => d.name.startsWith('Gulab Jamun')), sweet.says);
  assert.equal(sweet.limits.diet, 'eggetarian');
  const chinese = (await app.ask('chinese food, I eat eggs but no meat', { fresh: true })).answer;
  assert.deepEqual([chinese.limits.diet, chinese.topic], ['eggetarian', { cuisine: 'Chinese' }]);
  assert.deepEqual([...new Set(chinese.table!.dishes.map(d => d.mark))].sort(), ['egg', 'veg']);
});

