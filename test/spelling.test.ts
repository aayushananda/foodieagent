import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actionPolicy } from '../src/genie/actions.ts';
import { language } from '../src/genie/language.ts';
import { mend } from '../src/genie/spelling.ts';

test('a slip in a word that matters is put right', () => {
  for (const [typed, meant] of [
    ['smth with egg or diary', 'something with egg or dairy'], ['im alergic to penuts n shelfish', 'im allergic to peanuts and shellfish'], ['whch ones r the cheepest', 'which ones are the cheapest'],
    ['spice dosnt matter', 'spice doesnt matter'], ['cancl my order pls', 'cancel my order please'], ['w/o onion', 'without onion'], ['the quikest vegitarian thing', 'the quickest vegetarian thing'],
    ['open at midnite', 'open at midnight'], ['kch tekha dikao', 'kuch teekha dikhao'], ['mje panner nhi chaiye', 'mujhe panner nahi chahiye'], ['spicyyy noodels', 'spicy noodles'], ['undr 200 frm any kitchn', 'under 200 from any kitchen'],
  ]) assert.equal(mend(typed!), meant);
});

test('real words, other dishes and the names of kitchens stay as they are', () => {
  for (const text of ['I have cancer, what can I eat?', 'something light for later', 'a chance to change it', 'Urban Kitchen 119, please', 'food from Royl Kitchen 9', 'magar mujhe paani manga do', 'saste aur sabhi khane', 'poha, thukpa and lasagna',
    'the waiter was better', 'I don’t want it', "that's not mine", 'show me 2 of those for 300']) assert.equal(mend(text), text);
});

test('an allergy with a slip in it still counts, and a yes with one does not', () => {
  const policy = (raw: string, pending?: object) => actionPolicy(raw, { ...(pending && { pending }) } as never, mend(raw));
  assert.deepEqual(policy('im alergic to penuts').avoid, ['peanut']);
  assert.deepEqual(policy('severe alergy to shelfish').avoid, ['shellfish']);
  const quote = { confirmation_id: 'c', total_inr: 200 };
  assert.ok(policy('yes', { kind: 'approve', quote }).approved);
  for (const text of ['yess', 'yws', 'confrm', 'plac it', 'cancl', 'yes pls add one']) assert.equal(policy(text, { kind: 'approve', quote }).approved, undefined, text);
});

test('Genie answers in the language they write in, and keeps to it for a name', () => {
  for (const text of ['Something spicy', 'mild and veg', 'From any kitchen', 'dosa or idli', 'Okay, up to ₹300 then', 'whats the cheapest', 'yes']) assert.equal(language(text, 'hinglish'), 'english', text);
  for (const text of ['kuch teekha', 'ek aur', 'dosa ya idli', 'kisi bhi kitchen se chalega', 'sirf veg', '200 se kam', 'wahi, bina dairy ke']) assert.equal(language(text, 'english'), 'hinglish', text);
  for (const text of ['Masala Kitchen 17', 'Paneer Butter Masala', 'ok', 'biryani']) assert.deepEqual([language(text, 'english'), language(text, 'hinglish')], ['english', 'hinglish'], text);
});
