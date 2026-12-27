import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answer, change, find, play, type Said } from './play.ts';

// "Jeera chawal large ko mere order mein add kar do" names one dish, once. The model sometimes put that dish aside as a second wish. Then Genie asked
// "which one?" again after it had added the dish, or added it twice: ₹682 for a dish of ₹341.

type Step = Parameters<typeof play>[1][number];
const rice: Step = ['show me something with rice', find({ new: true, with: ['rice'], always: ['jain'] })];
const chawal: Step[] = [['Mujhe Jain khana dikhao.', find({ new: true, with: ['jain'] })], ['Aisa karo mujhe chawal ki koi dish dikha do.', find({ always: ['jain'], new: true, with: ['rice'] })]];
const bill = (...lines: string[]) => (said: Said) => assert.deepEqual(said.bill, lines);
const large = '1 Jeera Rice (Large)';

test('a dish that is named once is added once, however the model takes the message apart', async t => {
  await play(t, [...chawal, ['Jeera chawal large ko mere order mein add kar do.', change({ do: 'add', rest: 'Jeera chawal large' }), /^Kaunsi: Jeera Rice \(Large\) .+\?$/, bill()],
    ['Jeera chawal large Tadka Cafe wali mere order mein add kar do.', change({ do: 'add', dish: 'S2' }), 'Jeera Rice (Large) order mein add ho gaya. Aapka order ₹341 ka hai, 27 minute lagenge. Order karne ke liye haan bolein.', bill(large)],
    ['haan, order kar do', answer({ is: 'yes' }), /^Order ho gaya\. Total ₹341 hai/, ({ orders }) => assert.equal(orders.length, 1)]], { city: 'Bengaluru' });
  for (const [text, plan] of [['add the large jeera rice to my order', { rest: 'the large jeera rice' }], ['add the large jeera rice from Tadka Cafe to my order', { dish: 'S2', rest: 'the large jeera rice from Tadka Cafe' }]] as const) {
    await play(t, [rice, [text, change({ do: 'add', ...plan }), 'Jeera Rice (Large) is on your order. Your order is ₹341 and takes about 27 minutes. Say yes to place it.', bill(large)]], { city: 'Bengaluru' });
  }
});

test('two dishes, two sizes, and a place on the table with a dish are still two wishes', async t => {
  await play(t, [rice, ['one large jeera rice and one combo jeera rice', [change({ do: 'add', dish: 'S2', rest: 'one combo jeera rice' }), change({ do: 'add', dish: 'S3' })], /Jeera Rice \(Combo\)/, bill(large)]], { city: 'Bengaluru' });
  await play(t, [rice, ['add the first one and a jeera rice', [change({ do: 'add', dish: 'S1', rest: 'a jeera rice' }), change({ do: 'add', dish: 'S3' })], /^Jeera Rice is on your order\. .*Which one do you mean/]], { city: 'Bengaluru' });
});
