import { test } from 'node:test';
import assert from 'node:assert/strict';
import { consents } from '../src/genie/actions.ts';
import { inOurWords } from '../src/genie/hindi.ts';
import { find, play } from './play.ts';

// "सबसे सस्ता वाला एक ऐड कर दो" got "Yeh main nahi kar sakta", and the same words in English letters worked. "दो सौ के अंदर" lost the ₹200.

test('Hindi letters become the spelling that people type, and numbers in words become digits', () => {
  for (const [typed, read] of [
    ['कुछ मीठा दिखाओ, दो सौ के अंदर', 'kuch meetha dikhao, 200 ke andar'], ['सबसे सस्ता वाला एक ऐड कर दो', 'sabse sasta wala ek add kar do'], ['कड़ाही पनीर', 'kadai paneer'], ['हाँ', 'haan'], ['हां', 'haan'], ['जी हाँ', 'ji haan'], ['₹२५० से कम', '₹250 se kam'],
    ['रोगन जोश', 'rogan josh'], ['पनीर दिखाओ।', 'paneer dikhao. '], ['मूंगफली से एलर्जी है', 'moongphali se allergy hai'], ['तीस मिनट में', '30 minute mein'], ['paneer दिखाओ', 'paneer dikhao'],
    ['do sau', '200'], ['dhai sau ke andar', '250 ke andar'], ['dedh sau se kam', '150 se kam'], ['sava do sau', '225'], ['saadhe teen sau', '350'], ['paune do sau', '175'], ['sau rupaye', '100 rupaye'], ['do sau pachas tak', '250 tak'], ['ek hazaar', '1000'], ['dedh hazaar', '1500'], ['paanch sau', '500'],
    ['under two hundred and fifty', 'under 250'], ['five hundred rupees', '500 rupees'], ['a hundred bucks', '100 bucks'], ['under fifty', 'under 50'], ['twenty five minutes', '25 minutes'], ['bees minute mein', '20 minute mein'], ['aadhe ghante mein', '30 minute mein'], ['saath minute', '60 minute'],
  ] as const) assert.equal(inOurWords(typed), read, typed);
  // None of these is a number, and small ones are read by everybody who counts dishes.
  for (const text of ['add kar do', 'ek aur add kar do', 'dikha do', 'hata do', 'paneer ke saath naan', 'do plate paneer', 'one of each', 'make it two', 'the first two', 'do you have biryani', 'I want to do that']) assert.equal(inOurWords(text), text, text);
  // "Dikha do" has the "do" already, so only the hundred is left.
  assert.equal(inOurWords('kuch dikha do sau ke andar'), 'kuch dikha do 100 ke andar');
});

test('the check for a clear yes knows it in Hindi letters, and what is no yes', () => {
  const quote = { total: 228, dishes: [{ dish_name: 'Kadai Paneer' }] };
  for (const text of ['हाँ', 'हां', 'जी हाँ', 'कर दो', 'हाँ, कर दो', 'हां जी, ऑर्डर कर दो', 'मंगवा दो']) assert.ok(consents(inOurWords(text), quote), text);
  for (const text of ['हाँ लेकिन जल्दी', 'हाँ, अगर जल्दी आए', 'रुको', 'हाँ, रुको', 'मत करो', 'कर दो मत', 'नहीं', 'नहीं, कर दो', 'हाँ, एक और डाल दो', 'हाँ दो सौ में', 'अभी नहीं', 'क्या?']) assert.ok(!consents(inOurWords(text), quote), text);
});

test('a whole order in Hindi letters', async t => {
  const steps = (one: string, two: string, three: string, four: string) => play(t, [
    [one, find({ with: ['sweet'], limits: ['price<200'], new: true }), 'Yeh sab aapke liye hai. Kaunsa chahiye?', ({ limits, dishes, asked }) => {
      assert.deepEqual([limits.price, limits.taste], [200, 'sweet']);
      assert.ok(dishes.every(d => d.price <= 200 && d.cuisine === 'Desserts'));
      assert.match(asked[0]!.message!, /200/, 'the model reads the same number');
    }],
    [two, null, /order mein add ho gaya\. Aapka order ₹\d+ ka hai/, ({ bill, cart }) => { assert.equal(bill.length, 1); assert.ok(cart.total <= 200); }],
    [three, null, /Phir bhi add karun\?$/, ({ limits }) => assert.equal(limits.price, 200)],
    ['रुको', null, 'Theek hai, kuch nahi badla.', ({ orders }) => assert.deepEqual(orders, [])],
    ['ऑर्डर दिखाओ', null],
    ['checkout', null, /(?:haan bolein|Say yes to place it)\.$/], ['हाँ लेकिन जल्दी', { name: 'answer', args: { is: 'yes' } }, undefined, ({ orders }) => assert.deepEqual(orders, [], 'a yes with a "but" is no yes')],
    ['checkout', null, /(?:haan bolein|Say yes to place it)\.$/], [four, null, /^Order ho gaya\./, ({ orders }) => assert.equal(orders.length, 1)],
  ]);
  await steps('कुछ मीठा दिखाओ, दो सौ के अंदर', 'सबसे सस्ता वाला एक ऐड कर दो', 'इसे तीन कर दो', 'हाँ');
  await steps('kuch meetha dikhao, do sau ke andar', 'sabse sasta wala ek add kar do', 'ise teen kar do', 'kar do');
});
