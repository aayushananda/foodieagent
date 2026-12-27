import { test } from 'node:test';
import assert from 'node:assert/strict';
import { offlinePlanner } from '../scripts/offline-planner.ts';
import { disabled, type Provider } from '../src/genie/provider.ts';
import { talk } from './table-helpers.ts';

// What hungry people say between two dishes: how do I pay, why is it so expensive, what else do they have, not what I asked for.
// Every answer has to make sense to them, and none of it may change their order or make food of a word that is none.

const modes = [['a model', offlinePlanner], ['no model', disabled]] as const;

for (const [mode, provider] of modes) test(`paying, the address and later orders get a true answer, and the table stays, with ${mode}`, async t => {
  const { say, now } = await talk(t, { provider });
  await say('butter chicken');
  await say('add the first one');
  const before = now().dishes;
  for (const [text, says] of [
    ['how will I pay?', /^You don't pay anything here\. Twiggy is a demo, /], ['is delivery free?', /^The total is only the price of your dishes\./], ['I want a refund', /^Twiggy is a demo and takes no real money, /],
    ['can I change the address?', /^Your address is in your details\./], ['deliver it at 8 pm', /^I can only order for right now, not for later\.$/], ['any offers?', /^There are no offers or codes\./], ['who are you?', /^I'm Genie, a computer program /],
    ['what is the difference between large and combo?', /^The menu doesn't say how much food is in a portion, /], ['is that enough for 4?', /^The menu doesn't say how much food is in a portion, /], ['tell the kitchen to make it less spicy', /^I can't pass a wish on to the kitchen\./],
    ['can I talk to a human?', /^There's nobody to call, /], ['paise kaise dene hain?', /^Yahan kuch pay nahi karna\./], ['kya refund milega?', /^Twiggy ek demo hai /],
  ] as const) {
    const answer = await say(text);
    assert.match(answer.says, says, text);
    assert.deepEqual([answer.table, answer.bill, now().dishes, answer.failure], [null, ['1 Butter Chicken (Special)'], before, null], text);
  }
  // Both sentences about money and time are true of the order itself.
  const { cart } = await say('checkout');
  assert.equal(cart.total, cart.lines.reduce((sum, line) => sum + line.dish.price * line.quantity, 0));
});

test('an order can be cancelled for about a minute, as Genie says, and not changed any more', async t => {
  const instant = new Date('2026-12-21T19:30:00+05:30');
  const { say } = await talk(t, { instant });
  await say('butter chicken');
  await say('add the first one');
  await say('yes');
  assert.match((await say('until when can I cancel?')).says, /^You can cancel until the kitchen starts cooking, which is about a minute after you order\.$/);
  for (const text of ['add one more to it', 'one more', 'remove it']) assert.match((await say(text)).says, /^That order is with the kitchen already, so I can't change it\./, text);
  instant.setTime(instant.getTime() + 59_000);
  assert.match((await say('cancel my order')).says, /^Shall I cancel /);
  instant.setTime(instant.getTime() + 1_000);
  assert.match((await say('cancel my order')).says, /^The kitchen has already started on /);
});

for (const [mode, provider] of modes) test(`"why is it so expensive?" offers something cheaper, and "too expensive" shows it, with ${mode}`, async t => {
  const { say, now } = await talk(t, { provider });
  await say('butter chicken');
  const why = await say('why is it so expensive?');
  assert.deepEqual([why.says, why.asks, why.table], ["The menu doesn't say why. Shall I look for something cheaper?", ['Yes, cheaper'], null]);
  const prices = () => now().dishes.map(d => d.price);
  await say('Yes, cheaper');
  assert.ok(prices().length > 3 && prices().every((price, i, all) => !i || price >= all[i - 1]!) && now().dishes.every(d => d.name.startsWith('Butter Chicken')), String(prices()));
  // They have the cheapest already, so nothing helps any more.
  assert.equal((await say('too expensive')).says, 'Nothing else like it costs less.');
  await say('paneer');
  await say('that is too expensive');
  assert.equal(prices()[0], Math.min(...prices()));
  const long = await say('why does it take so long?');
  assert.match(long.says, /^That's the time to cook it and bring it to you\. (?:Shall I look for something quicker\?|Nothing else like it is quicker\.)$/);
});

test('a closed lid says why, one reason after the other', async t => {
  const { say } = await talk(t, { profile: { allergens: ['dairy', 'peanut'] } });
  await say('something sweet');
  assert.equal((await say("why can't I have the first one?")).says, "You can't have Gulab Jamun now, because it has dairy, which you avoid.");
  assert.equal((await say('kyun band hai pehla wala?')).says, 'Gulab Jamun abhi nahi le sakte, kyunki ismein dairy hai, jo aap avoid karte hain.');
  await say('butter chicken under 200');
  assert.match((await say('why is the second one closed?')).says, /^You can't have Butter Chicken(?: \(\w+\))? now, because it has dairy, which you avoid, and it costs ₹\d+ more than your limit\.$/);
  await say('jeera rice');
  // The price still counts for whatever they look for next.
  assert.match((await say('why is the first one closed?')).says, /^You can't have Jeera Rice now, because it costs ₹\d+ more than your limit\.$/);
  await say('no budget');
  const { says, bill } = await say('why is the first one closed?');
  assert.deepEqual([says, bill], ['Nothing is in the way of Jeera Rice. Shall I add it to your order?', []]);
  assert.deepEqual((await say('yes')).bill, ['1 Jeera Rice']);
});

for (const [mode, provider] of modes) test(`"they" are the kitchen that they have just looked at, with ${mode}`, async t => {
  const { say, now } = await talk(t, { provider });
  await say('butter chicken');
  assert.equal((await say('their menu please')).says, 'Which kitchen do you mean? You can say its name.');
  await say('add the first one');
  await say('what else do they have?');
  assert.ok(now().dishes.length === 6 && now().dishes.every(d => d.kitchen === 'Masala Kitchen 17'));
  for (const [text, says] of [['how far is it?', /Masala Kitchen 17, 2\.6 km away/], ['when do they close?', /^Masala Kitchen 17 is open now, until 11:00 pm\.$/], ['is it a good place?', /^Masala Kitchen 17 is rated 4\.7 out of 5\.$/]] as const) assert.match((await say(text)).says, says, text);
  // Nuts are in a dish, and not in a kitchen.
  assert.match((await say('do they have nuts?')).says, /label|nut/);
});

test('words that no menu answers are said once', async t => {
  const { say, now } = await talk(t);
  const first = await say('something crispy');
  assert.match(first.says, /^The menu doesn't say which dishes are crispy\./);
  assert.match((await say('really?')).says, /^Yes, I have just checked again\. The menu doesn't say which dishes are crispy\./);
  const { says } = await say('under 200');
  assert.ok(!/crispy/.test(says) && now().dishes.length === 6 && now().dishes.every(d => d.price < 200), says);
  // A review in between is still theirs to say yes to.
  await say('add the first one');
  await say('something crispy');
  await say('checkout');
  assert.match((await say('yes')).says, /^Your order is placed\./);
});

for (const [mode, provider] of modes) test(`two dishes with "with" between them are a set, with ${mode}`, async t => {
  const { say } = await talk(t, { provider, profile: { city: 'Bengaluru' } });
  const { says, sets } = await say('dal makhani with jeera rice');
  assert.equal(says, 'Each set comes from one kitchen. Which one would you like?');
  assert.ok(sets.length > 1 && sets.every(set => /Dal Makhani/.test(set.name) && /Jeera Rice/.test(set.name)));
  assert.equal((await say('the first one')).cart.lines.length, 2);
  // One kitchen makes either paneer or sweets, and the table has both to pick from.
  const both = await say('paneer and something sweet');
  assert.equal(both.says, 'No open kitchen has paneer and dessert together. One order comes from one kitchen, so pick one to start with.');
  assert.ok(['Paneer', 'Gulab Jamun'].every(name => both.table!.dishes.some(d => d.name.includes(name))));
  // Idli with sambar is one dish, and nobody knows about raita.
  assert.ok((await say('idli with sambar')).table!.dishes.every(d => d.name.startsWith('Idli Sambar')));
  assert.equal((await say('idli with raita')).says, "The menu doesn't say which dishes have raita. Shall I show you idli anyway?");
});

for (const [mode, provider] of modes) test(`"that's all" shows the total, and "no" after a look around changes nothing, with ${mode}`, async t => {
  const { say } = await talk(t, { provider });
  await say('butter chicken');
  await say('add the first one');
  assert.equal((await say('actually no')).says, 'Okay, nothing has changed.');
  for (const text of ["that's all", 'bas', 'nothing else']) assert.match((await say(text)).says, /₹286 /, text);
  for (const text of ['order total?', 'kitna hua?', 'kya kya hai order mein?']) assert.match((await say(text)).says, /Butter Chicken \(Special\).*₹286/, text);
  assert.match((await say("that's it")).says, /Say yes to place it\.$/);
  assert.match((await say('yes')).says, /^Your order is placed\./);
});

for (const [mode, provider] of modes) test(`a question about a dish by its name is no search, with ${mode}`, async t => {
  const { say } = await talk(t, { provider });
  await say('butter chicken');
  const spicy = await say('is the butter chicken spicy?');
  assert.deepEqual([spicy.says, spicy.table], ['Spice levels: Butter Chicken (Special) 1 to 3 of 5, Butter Chicken 2 to 3 of 5, Butter Chicken (Combo) 2 of 5, Butter Chicken (Large) 2 of 5.', null]);
  assert.equal((await say('is the butter chicken vegetarian?')).says, 'None of these is vegetarian.');
});

for (const [mode, provider] of modes) test(`"surprise me" shows the best rated of what they are looking at, with ${mode}`, async t => {
  const { say, now } = await talk(t, { provider });
  for (const text of ['paneer', 'surprise me']) await say(text);
  const [first, ...others] = now().dishes;
  assert.ok(/Paneer/.test(first!.name) && others.every(d => d.rating! <= first!.rating!));
  await say('biryani');
  assert.match((await say('what do you recommend?')).says, /^(?:Here's what fits, best rated first|The best rated )/);
});

test('a kitchen is known without its number, and "a chinese restaurant" is a wish for the food', async t => {
  const { say } = await talk(t, { provider: disabled, profile: { city: 'Mumbai' } });
  for (const [text, says] of [
    ['is Dosa Express a good restaurant?', 'Dosa Express 2 is rated 3.7 out of 5.'], ['how far is dosa express?', 'Dosa Express 2 is 9.5 km away.'], ['Dosa Express ki rating kya hai?', 'Dosa Express 2 ki rating 5 mein se 3.7 hai.'],
    // Two kitchens there have this name, and none has the other.
    ['how good is Dosa Point?', 'Dosa Point 32 is rated 3.6 out of 5. Dosa Point 38 is rated 4 out of 5.'], ['is Biryani Darbar any good?', "There's no kitchen called Biryani Darbar in Mumbai. Please check the name."],
  ] as const) assert.equal((await say(text)).says, says, text);
  for (const [text, topic] of [['chinese restaurant', { cuisine: 'Chinese' }], ['a good biryani place', { with: ['biryani'] }], ['paneer biryani restaurant', { with: ['paneer biryani'] }], ['any dosa place?', { with: ['dosa'] }]] as const) {
    const answer = await say(text);
    assert.deepEqual(answer.topic, topic, text);
    assert.ok(answer.table!.dishes.length, text);
  }
  // Nothing is on the table and nothing on the order, so "they" could be any kitchen. Its name is the answer to the question.
  const { say: alone } = await talk(t, { provider: disabled, profile: { city: 'Mumbai' } });
  assert.equal((await alone('when do they close?')).says, 'Which kitchen do you mean? You can say its name.');
  assert.match((await alone('Dosa Express')).says, /^Dosa Express 2 is open now, until 11:00 pm\.$/);
  // Whoever says something else is no longer asking.
  for (const [text, says] of [['never mind', /^Okay, nothing has changed\.$/], ['biryani', /^Here's what fits\./]] as const) {
    await alone('is it a good place?');
    assert.match((await alone(text)).says, says, text);
  }
  assert.match((await say('Paradise Restaurant')).says, /^There's no kitchen called Paradise Restaurant in Mumbai\./);
  assert.match((await say('deliver to my house')).says, /^Your address is in your details\./);
});

test('nobody makes food of a word that is none, whatever a model says', async t => {
  let plan: Record<string, unknown> = {};
  const provider: Provider = { label: 'Made up', async propose() { return { name: 'find', args: plan }; } };
  const { say, now } = await talk(t, { provider });
  await say('butter chicken');
  const before = now().dishes;
  for (const [text, word] of [['oh well, keep it then', 'keep'], ['hmm and now their one', 'their'], ['alright go on then', 'go']] as const) {
    plan = { with: [word] };
    const { says, table } = await say(text);
    assert.ok(!says.includes(word + '”') && table === null, `${text} → ${says}`);
    assert.deepEqual(now().dishes, before);
  }
  plan = { with: ['bigger'] };
  assert.match((await say('something bigger, I am starving')).says, /^The menu doesn't say how much food is in a portion/);
  plan = { with: ['paneer', 'bigger'] };
  assert.match((await say('paneer, but a bigger one')).says, /^Here's what fits\. .*The menu doesn't say how much food is in a portion/);
  // Two whole dishes are no single dish either.
  plan = { with: ['dal makhani', 'jeera rice'] };
  assert.equal((await say('dal makhani along with some jeera rice, quickly')).says, 'Each set comes from one kitchen. Which one would you like?');
});

test('a complaint gets an apology and what Genie has looked for', async t => {
  const { say } = await talk(t);
  await say('something sweet under 200');
  assert.equal((await say('this is not what I asked for')).says, 'Sorry about that. I looked for something sweet, under ₹200. Tell me what to change, or say “more” to see other dishes.');
  assert.match((await say('these are all the same')).says, /^Sorry about that\. I looked for something sweet, under ₹200\./);
  assert.match((await say('yeh to nahi manga tha')).says, /^Maaf kijiye\. /);
});
