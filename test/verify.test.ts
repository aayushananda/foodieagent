import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Evidence } from '../src/genie/verify.ts';
import { heading } from '../src/wording.ts';
import { onTheMenu } from '../src/names.ts';

test('a name that the customer has typed is theirs, however the answer spells it', () => {
  // The answers write the names of places with capitals, and "kung pao" is one name although "pao" alone is bread.
  for (const typed of [...onTheMenu, 'kung pav', 'schezwan rice', 'hakka noodles', 'chettinad']) {
    const named = heading({ price: null, minutes: null, taste: null, diet: 'any', avoid: [] }, { query: typed }).flat().map(piece => piece.text).join(' ');
    assert.ok(named.length >= typed.length - 1, named);
    assert.deepEqual(new Evidence().unproven(`No open kitchen in Hyderabad has ${named} right now.`, typed + ' Hyderabad'), [], typed);
  }
});

test('a dish, a kitchen, a price, a time or a label that nobody has mentioned is found', () => {
  const evidence = new Evidence();
  evidence.learn({ dish_name: 'Kung Pao Chicken (Large)', restaurant_name: 'Dragon Corner 9', total_inr: 312, eta_minutes: 24, allergens: ['peanut', 'soy'] });
  assert.deepEqual(evidence.unproven('Kung Pao Chicken from Dragon Corner 9 is ₹312 and takes 24 minutes. It has peanut and soy.', ''), []);
  for (const [says, wrong] of [
    ['Pav Bhaji fits.', 'Pav Bhaji'], ['Dragon Corner 8 has it.', 'Dragon Corner 8'], ["It's ₹313.", '₹313'], ['It takes 25 minutes.', '25 minutes'], ['It has dairy.', 'dairy'],
  ] as const) assert.deepEqual(evidence.unproven(says, ''), [wrong]);
});
