import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Gateway } from '../src/genie/client.ts';
import { Conversations } from '../src/genie/store.ts';
import { harness } from './genie-helpers.ts';

async function kitchen(t: test.TestContext) {
  const instant = new Date('2026-12-21T19:30:00+05:30');
  const h = await harness({ synthetic: true, instant });
  t.after(h.cleanup);
  await h.db.query("UPDATE dishes SET name='Kadai Paneer', allergens=ARRAY['dairy'] WHERE id='B'");
  await h.db.query("UPDATE dishes SET name='Masala Dosa' WHERE id='A'");
  return { ...h, advance(seconds: number) { instant.setTime(+instant + seconds * 1000); } };
}

const dairy = [
  "Does the Kadai Paneer have dairy? I'm allergic.",
  'I have a milk allergy. Does the first option contain milk?',
  'Is there dairy in this paneer? I am allergic to it.',
  'Check the first meal for milk, I’m allergic.',
  'Dairy allergy here. What allergens are in the Kadai Paneer?',
  'Kadai Paneer mein doodh hai kya? Mujhe dairy se allergy hai.',
];

test('label answers preserve ordinal references, exclude immediately and require consent to save', async t => {
  const { web, effects, db, owner } = await kitchen(t);
  for (const text of dairy) {
    const page = await web.say('Find meals');
    assert.equal(page.choices[0]?.name, 'Kadai Paneer');
    const answer = await web.say(text);
    assert.match(answer.message!, /Kadai Paneer (?:has dairy on its label|ke label par dairy hai).*My limits/, text);
    assert.equal(answer.pending, 'save');
    assert.deepEqual(answer.choices[0]?.blocked, ['dairy']);
    assert.deepEqual(answer.choices[1]?.blocked, []);
    assert.deepEqual(answer.avoid.sort(), ['dairy', 'peanut']);
    const reply = await web.say('OK add the first one');
    assert.match(reply.message!, /has dairy, and you avoid it/);
    assert.deepEqual(reply.cart, page.cart);
    await web.say('New search');
    assert.deepEqual((await web.say('Find meals')).choices.map(c => c.name), ['Masala Dosa']);
    await web.say('Reset chat exclusions');
  }
  const profile = async () => (await db.query('SELECT allergens FROM principals WHERE id=$1', [owner])).rows[0].allergens;
  assert.deepEqual(await profile(), ['peanut']);
  await web.say('Find meals');
  await web.say(dairy[0]!);
  assert.ok((await web.say('No')).avoid.includes('dairy'));
  assert.deepEqual(await profile(), ['peanut']);
  await web.say(dairy[1]!);
  assert.match((await web.say('Haan')).message!, /dairy.*My limits mein save/);
  assert.deepEqual(await profile(), ['dairy', 'peanut']);
  assert.ok((await web.say('Reset chat exclusions')).avoid.includes('dairy'));
  assert.deepEqual(await effects(), { edits: 0, quotes: 0, orders: 0 });
});

test('live catalog labels override dish names and a new allergy blocks the existing cart and approval', async t => {
  const { web, effects, db } = await kitchen(t);
  await web.say('Find meals');
  const before = await web.say('First one');
  const warning = await web.say(dairy[0]!);
  assert.deepEqual(warning.cart, before.cart);
  assert.deepEqual(warning.blocked, ['dairy']);
  assert.match(warning.message!, /take that off before you order/);
  assert.equal(warning.quote, undefined);
  assert.equal((await web.say('Place the order')).quote, undefined);
  assert.equal((await web.say('Yes')).order, undefined);
  assert.deepEqual((await web.say('Make it two')).cart, before.cart);
  assert.equal((await web.say('Remove it')).cart.lines.length, 0);
  await web.say('Reset chat exclusions');
  await web.say('Find meals');
  await db.query("UPDATE dishes SET allergens='{}' WHERE id='B'");
  const changed = await web.say(dairy[0]!);
  assert.match(changed.message!, /^Kadai Paneer has no dairy on its label\. If your allergy is serious, check with the kitchen too\. Labels don't cover shared pans\./);
  assert.deepEqual(await effects(), { edits: 2, quotes: 1, orders: 0 });
});

test('an untrusted action missing exclusions or an exact approval cannot pass the commerce guard', async t => {
  const h = await kitchen(t);
  const { web, effects, db, owner, token, port } = h;
  await web.say('Find meals');
  await web.say('First one');
  const repo = new Conversations(db);
  const { state: { pending } } = await repo.read(owner);
  assert.ok(pending && 'quote' in pending);
  const args = { confirmation_id: pending.quote.confirmation_id };
  const { state, version } = await repo.read(owner);
  const api = new Gateway(port, repo, { owner, token }, version, () => {});
  await repo.save(owner, version, { ...state, writing: { name: 'place_order', args } });
  await assert.rejects(api.call('place_order', args), { code: 'NOT_AUTHORIZED' });
  await repo.save(owner, version, state);
  await web.say(dairy[0]!);
  const turn = await repo.read(owner);
  const next = new Gateway(port, repo, { owner, token }, turn.version, () => {});
  await assert.rejects(next.call('preview_order', {}), { code: 'ALLERGEN_CONFLICT' });
  const add = { dish_id: 'B', quantity: 1, operation_id: randomUUID() };
  await repo.save(owner, turn.version, { ...turn.state, writing: { name: 'add_to_cart', args: add } });
  await assert.rejects(next.call('add_to_cart', add), { code: 'ALLERGEN_CONFLICT' });
  assert.deepEqual(await effects(), { edits: 1, quotes: 1, orders: 0 });
});

test('each checkout request reviews the current basket, even after another prompt or review', async t => {
  const { web, effects } = await kitchen(t);
  await web.say('Find meals');
  await web.say('First one');
  await web.say('Dismiss');
  for (const text of ['Place the order.', 'Please submit my order', 'Check out now', 'Can you place it?',
    'Proceed with this basket', 'Mera order place kar do']) {
    const review = await web.say(text);
    assert.equal(review.pending, 'approve', text);
    assert.equal(review.quote?.total, 240);
    assert.match(review.message!, /say yes to place it|haan bolein/i);
    assert.deepEqual(web.tools, ['view_cart', 'preview_order']);
    assert.equal((await effects()).orders, 0);
  }
  for (const ambiguous of ['okay', 'sure', 'yes?', 'yes if it is cheap', 'haan, lekin ruk jao']) {
    assert.equal((await web.say(ambiguous)).order, undefined);
    await web.say('Order kar do');
  }
  assert.equal((await web.say('Ji haan')).order?.total, 240);
  assert.equal((await effects()).orders, 1);
});

test('tracking and multi-order questions read fresh owner receipts by dish, ordinal or group', async t => {
  const { web, effects, advance } = await kitchen(t);
  await web.say('Find dosa');
  await web.say('First one');
  const first = (await web.say('Yes')).order!;
  advance(61);
  for (const text of ['Where is my order?', 'Track my dosa order', 'How is my delivery coming along?',
    'Order status please', 'When will the dosa arrive?', 'Any update on my food?', 'Mera order kahan hai?']) {
    const reply = await web.say(text);
    assert.match(reply.message!, /Masala Dosa.*(?:being cooked.*arrive around 7:54 pm|ban raha hai.*7:54 pm)/, text);
    assert.deepEqual(web.tools, ['view_cart', 'track_order']);
  }
  await web.say('Find paneer');
  await web.say('First one');
  const second = (await web.say('Yes')).order!;
  assert.notEqual(first.id, second.id);
  assert.deepEqual((await web.read()).orders.map(o => o.id), [first.id, second.id]);
  for (const text of ['Show all my orders', 'Track both deliveries', 'List my orders', 'Where are both orders?',
    'Check status of all orders', 'Dono orders dikhao']) {
    const reply = await web.say(text);
    assert.match(reply.message!, /Masala Dosa.*(?:being cooked|ban raha hai).*Kadai Paneer.*(?:with the kitchen|mil gaya)/, text);
    assert.deepEqual(reply.orders.map(o => o.status), ['PREPARING', 'PLACED']);
  }
  for (const text of ['Track my dosa order', 'Status of the first order', 'Dosa kab aayega?']) {
    const reply = await web.say(text);
    assert.match(reply.message!, /Dosa.*(?:being cooked|ban raha hai)/, text);
    assert.doesNotMatch(reply.message!, /Paneer/);
  }
  assert.equal((await web.say('Cancel my order')).pending, 'which');
  assert.equal((await web.say('Cancel order ' + randomUUID())).pending, 'which');
  assert.equal((await web.say('Cancel order ' + second.id)).pending, 'cancel');
  const after = await web.say('Yes');
  assert.deepEqual(after.orders.map(o => o.status), ['PREPARING', 'CANCELLED']);
  assert.match((await web.say('Where is my order?')).message!, /Dosa.*being cooked/);
  assert.equal((await effects()).orders, 2);
});

test('empty searches identify the tight limits and offer a verified meal without changing anything', async t => {
  const { web, effects } = await kitchen(t);
  // Kadai Paneer costs ₹240, takes 24 minutes and has a spice level of 3. Masala Dosa costs ₹270.
  for (const [text, says, cap, minutes] of [
    ['Show meals below ₹220', "The cheapest dish without peanut that's open now costs ₹240, and you want to pay less than ₹220.", 240, undefined],
    ['Something within 20 minutes', "The quickest dish that's open now takes 24 minutes, and your limit is 20.", 500, 25],
    ['Find a meal under ₹150 in 12 min', 'The closest match is Kadai Paneer, but it costs ₹90 more than your limit and takes 12 minutes longer than your limit.', 149.99, 12],
    ['I want something mild', "The mildest dish that's open now has spice level 3 out of 5, and you asked for something mild. Would you like Kadai Paneer?", 500, undefined],
    ['Find a mild meal under ₹200 in 15 minutes', 'No open kitchen in Bengaluru has anything mild right now.', 199.99, 15],
    ['₹200 ke andar 15 minute mein kam teekha khana dikhao', 'Bengaluru mein abhi kisi khule kitchen mein kuch mild nahi hai.', 200, 15],
  ] as const) {
    await web.say('New search');
    const result = await web.say(text);
    assert.equal(result.message, says, text);
    assert.equal(result.choices.length, 0);
    const asked = await web.say('Is that right?');
    assert.deepEqual([asked.cap, asked.etaLimit, asked.choices.length], [result.cap, result.etaLimit, 0], text);
    // A yes makes the one change that was named, for this ask only. With two limits in the way there is none.
    await web.say(text);
    const agreed = await web.say('yes');
    assert.deepEqual([agreed.cap, agreed.etaLimit], [cap, minutes], text);
    assert.equal(agreed.cart.total, 0);
  }
  await web.say('New search');
  const restricted = await web.say('Find meals under ₹150 without milk');
  assert.match(restricted.message!, /dish without dairy .*₹270/);
  assert.doesNotMatch(restricted.message!, /Paneer/);
  assert.deepEqual(await effects(), { edits: 0, quotes: 0, orders: 0 });
});

test('catalog and profile limits are never relaxed to fill an empty page', async t => {
  const { web, db, owner } = await kitchen(t);
  const answer = await web.say(dairy[0]!);
  assert.match(answer.message!, /Kadai Paneer has dairy on its label/);
  assert.equal(answer.pending, 'save');
  const alternate = await web.say('Find Kadai Paneer');
  assert.equal(alternate.message, "The only kadai paneer that's open now has dairy, and you avoid dairy.");
  assert.equal(alternate.choices.length, 0);
  await web.say('New search');
  await db.query('UPDATE principals SET budget_paise=17500,profile_revision=profile_revision+1 WHERE id=$1', [owner]);
  const limited = await web.say('Find meals within ₹350');
  assert.equal(limited.message, "The only dish without dairy or peanut that's open now costs ₹270, and your limit is ₹175. You can raise your cap in My limits.");
  assert.doesNotMatch(limited.message!, /Paneer|Dosa/);
  assert.equal(limited.choices.length, 0);
});

test('a request to place an order replaces a cheaper-portions question with a fresh review', async t => {
  const { web, effects } = await kitchen(t);
  await web.say('Find dosa');
  await web.say('First one');
  assert.equal((await web.say('Make it two')).pending, 'cheaper');
  const review = await web.say('Place my order now');
  assert.equal(review.quote?.total, 270);
  assert.equal(review.pending, 'approve');
  assert.equal((await effects()).orders, 0);
});
