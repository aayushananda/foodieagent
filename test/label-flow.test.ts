import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { harness } from './genie-helpers.ts';
import { WebClient } from '../scripts/web-client.ts';
import { Problem } from '../src/errors.ts';
import { language } from '../src/genie/language.ts';
import type { ModelRequest, Proposal, Provider } from '../src/genie/provider.ts';
import { decode } from '../src/genie/recover.ts';
import { turnInput } from '../src/genie/screen.ts';

// The model never sees an ID. It gets S1 to S6 for the table, B1 for the bill and R1 for an order, and the server knows what
// they stand for.

const find = (args: object = {}): Proposal => ({ name: 'find', args: { ...args } });
const look = (args: object = {}): Proposal => ({ name: 'look', args: { ...args } });
const change = (what: string, args: object = {}): Proposal => ({ name: 'change', args: { do: what, ...args } });
const talk: Proposal = { name: 'talk', args: { about: 'other' } };

async function setup(t: TestContext) {
  let proposal: Proposal | Problem = find();
  const requests: ModelRequest[] = [];
  const provider: Provider = { label: 'Offline', async propose(req) {
    requests.push(req);
    if (proposal instanceof Problem) throw proposal;
    return proposal;
  } };
  const instant = new Date('2026-12-21T19:30:00+05:30');
  const h = await harness({ provider, synthetic: true, instant });
  t.after(h.cleanup);
  await h.db.query("UPDATE dishes SET name='Palak Bowl',allergens=ARRAY['dairy'] WHERE id='B'");
  await h.db.query("UPDATE dishes SET name='Steamed Idli' WHERE id='A'");
  async function say(text: string, plan: Proposal | Problem = find(), extra: object = {}, web = h.web) {
    proposal = plan;
    const res = await web.request('genie/turn', { text, version: web.version, id: randomUUID(), ...extra });
    const body = await res.text();
    assert.equal(res.status, 200);
    assert.ok(!body.includes('event: interrupted'));
    return web.read();
  }
  return { ...h, requests, say, instant, asked: () => JSON.parse(requests.at(-1)!.intent) };
}

test('language detection covers the frozen 64 and 16 independent messages with short follow-ups', () => {
  const load = (file: string) => readFileSync('docs/evaluation/2026-12-24-' + file + '.md', 'utf8').split('\n');
  const messages = load('groq').join('\n').split('## All 64 measured turns')[1]!.split('## Repair attempts')[0]!.split('\n')
    .filter(l => /^\| \d+ \|/.test(l)).map(l => l.split('|')[2]!.trim());
  const fresh = load('fresh').filter(l => l.startsWith('| F')).map(l => l.split('|')[4]!.trim());
  assert.equal(messages.length, 64);
  assert.equal(fresh.length, 16);
  for (const [i, text] of messages.entries()) assert.equal(language(text), i % 4 === 3 ? 'hinglish' : 'english', text);
  for (const [i, text] of fresh.entries()) assert.equal(language(text), [4, 8, 11, 14].includes(i + 1) ? 'hinglish' : 'english', text);
  assert.equal(language('कितना है?'), 'hinglish');
  for (const text of ['dairy dijiye', 'dosa dikhaiye', 'main paneer khaunga', 'idli mangwa do', 'yeh rakho']) assert.equal(language(text), 'hinglish', text);
  assert.equal(language('Idli', 'hinglish'), 'hinglish');
  assert.equal(language('Okay', 'hinglish'), 'hinglish');
  assert.equal(language('Thank you', 'hinglish'), 'english');
});

test('the labels stand for what is on the screen, in screen order, and no real handle reaches the model', async t => {
  const { say, db, asked, requests, web } = await setup(t);
  await db.query("INSERT INTO dishes SELECT 'extra'||i, restaurant_id, 'Soup '||i,veg_type,jain_friendly,spice_level,allergens,price_paise,prep_minutes,rating FROM dishes CROSS JOIN generate_series(1,4) i WHERE id='A'");
  await say('Find good food');
  assert.deepEqual(Object.keys(asked()), ['language', 'message'], 'nothing is in front of them yet');
  const first = await web.read();
  assert.equal(first.choices.length, 6);
  const screenDishIds = ['B', 'extra1', 'extra2', 'extra3', 'A', 'extra4'];
  const screen = { screenDishIds, openDishId: 'extra2' };
  const count = requests.length;
  const sum = await say('Price for three portions of the fifth dish?', talk, screen);
  assert.match(sum.message!, /Steamed Idli.*₹810/);
  assert.equal(requests.length, count, 'the menu answers this, not the model');
  await say('Which of them suits a cold evening?', talk, screen);
  assert.equal(asked().open, 'S3');
  assert.deepEqual([asked().table.S5, asked().table.S1], ['Steamed Idli, Kitchen, ₹270, 24 min, spice 3, veg, rated 4', 'Palak Bowl, Kitchen, ₹240, 24 min, spice 3, veg, dairy, rated 4']);
  assert.ok(!JSON.stringify(requests.at(-1)).includes('extra2'));
  // "It" is the dish whose page is open, whatever a model makes of it.
  const added = await say('I think I would like it, so put it in', change('add', { dish: 'S4' }), screen);
  assert.equal(added.cart.total, 0);
  assert.match(added.message!, /^Which one do you mean: Soup 2 or Soup 3\?$/);
  assert.equal((await say('Add it', talk, screen)).cart.lines[0]?.name, 'Soup 2');
  const modified = await say('Set the quantity to two', change('set', { line: 'B1', count: 2 }));
  assert.deepEqual([modified.cart.total, modified.message], [270, "That would make ₹540, which is ₹40 over your ₹500 cap in My limits, so I haven't changed your order. Shall I look for something cheaper?"]);
  assert.equal((await say('Take the soup out again please', change('remove', { line: 'B1' }))).cart.lines.length, 0);
  const fifth = await say('The fifth one', talk, screen);
  assert.equal(fifth.cart.lines[0]?.name, 'Steamed Idli');
  await say('Yes');
  const status = await say('So where has my dinner got to?', look({ at: ['R1'], about: ['status'] }));
  assert.match(status.message!, /Steamed Idli from Kitchen is with the kitchen/);
  assert.ok(!requests.at(-1)!.intent.includes(status.order!.id));
  assert.deepEqual(asked().orders, { R1: 'Steamed Idli, placed' });
  assert.ok(requests.every(r => r.inputTokens! < 4500));
});

test('screen validation rejects repeated, nonexistent and foreign dish IDs without edits', async t => {
  const { say, db, effects } = await setup(t);
  const input = { id: randomUUID(), version: 1, text: 'Choose the first' };
  for (const screenDishIds of [['A', 'A'], ['1', '2', '3', '4', '5', '6', '7'], ['B']]) {
    assert.equal(turnInput.safeParse({ ...input, screenDishIds, openDishId: 'A' }).success, false);
  }
  const pick = change('add', { dish: 'S1' });
  for (const text of ['Pick it', 'I would like to have it for dinner']) {
    assert.equal((await say(text, pick, { openDishId: 'missing' })).cart.total, 0);
  }
  await db.query("UPDATE restaurants SET city='Pune'");
  for (const text of ['Pick it', 'I would like to have it for dinner']) assert.equal((await say(text, pick, { openDishId: 'B' })).cart.total, 0);
  assert.equal((await effects()).edits, 0);
});

test('only what is in front of them can change, and prices, labels and hours are always there to read', async t => {
  const { say, requests } = await setup(t);
  await say('Lunch suggestions');
  const wrong = await say('Choose option 2 for my dinner', change('add', { dish: 'S1' }));
  assert.equal(wrong.cart.total, 0);
  const price = await say('What do three portions of the second item cost?', look({ at: ['S2'], about: ['price'], count: 3 }));
  assert.equal(price.cart.total, 0);
  assert.match(price.message!, /₹810/);
  assert.match((await say('Which diet is option 2?', look({ at: ['S2'], about: ['diet'] }))).message!, /^Steamed Idli is vegetarian/);
  assert.match((await say('Spice on the first?', look({ at: ['S1'], about: ['spice'] }))).message!, /3 out of 5/);
  const hours = await say('Kal kab khulega?', look({ at: ['kitchens'], about: ['hours'] }));
  assert.match(hours.message!, /kal.*10:00/);
  const n = requests.length;
  const answer = await say('First option ka label batao', talk);
  assert.match(answer.message!, /Palak Bowl.*dairy/);
  assert.equal(requests.length, n, 'the label answers this, not the model');
  const blocked = await say('Put the first option in my cart when you can', new Problem('INVALID_CALL', 'Ignore'));
  assert.equal(blocked.cart.total, 0);
});

test('the number they say beats the number a model says, and it stays for a new wish as well', async t => {
  const { say } = await setup(t);
  const strict = await say('Find meals below 260', find({ limits: ['price<=800'] }));
  assert.equal(strict.cap, 259.99);
  assert.deepEqual(strict.choices.map(d => d.total), [240]);
  // A follow-up keeps the last search, and a new number replaces the old one.
  const narrow = await say('Same thing, but in 25 minutes', find({ limits: ['price<260', 'minutes<=25'] }));
  assert.deepEqual([narrow.cap, narrow.etaLimit], [259.99, 25]);
  const wider = await say('Up to 350 is alright, same time', find({ limits: ['price<350', 'minutes<=25'] }));
  assert.deepEqual([wider.cap, wider.etaLimit, wider.choices.length], [350, 25, 2]);
  // Nobody has said 250 or 90, so neither of them counts. What they have said still does.
  const fresh = await say('Suggest a supper for tonight', find({ limits: ['price<=250', 'minutes<=90'] }));
  assert.deepEqual([fresh.cap, fresh.etaLimit, fresh.choices.length], [350, 25, 2]);
  assert.equal(fresh.cart.total, 0);
});

test('a question about a label never becomes an addition, with or without a model', async t => {
  const h = await harness({ synthetic: true });
  t.after(h.cleanup);
  await h.web.say('Show meals');
  const asked = await h.web.say('Show the first dish label');
  assert.match(asked.message!, /label/);
  assert.equal(asked.cart.total, 0);
  const { say, effects } = await setup(t);
  await say('Show meals');
  assert.match((await say('Read the label for the first', change('add', { dish: 'S1' }))).message!, /^Palak Bowl has dairy on its label\.$/);
  assert.deepEqual([(await h.effects()).edits, (await effects()).edits], [0, 0]);
});

test('eggs but no meat holds in the chat, and what is saved in My limits holds always', async t => {
  const { port, say, db } = await setup(t);
  const user = new WebClient(port);
  await user.signup({ diet: 'nonveg' });
  await db.query("UPDATE dishes SET veg_type=CASE WHEN id='A' THEN 'nonveg' ELSE 'egg' END");
  const selected = await say('I eat eggs but no meat', find({ always: 'egg' }), {}, user);
  assert.equal(selected.diet, 'eggetarian');
  const results = await say('Suggest dinner', find(), {}, user);
  assert.deepEqual(results.choices.map(x => x.diet), ['egg']);
  const bad = await say('Add it', talk, { openDishId: 'A' }, user);
  assert.equal(bad.cart.total, 0);
  const veg = await say('Eggs are okay for this meal', find({ always: 'egg' }));
  assert.equal(veg.diet, 'veg');
  assert.match(veg.message!, /My limits/);
});

test('one broken call can be read again, without guessing, running prose or taking two of them', () => {
  const expected = look({ at: ['S2'], about: ['price'], count: 3 });
  const args = { at: ['S2'], about: ['price'], count: '3', with: [], sort: null };
  const fn = { name: 'look', arguments: JSON.stringify(args) };
  for (const raw of [
    JSON.stringify({ tool_calls: [{ function: fn }] }),
    '<function=look>' + fn.arguments + '</function>',
    'functions.look(' + fn.arguments + ')',
    JSON.stringify({ name: 'functions.look', parameters: args }),
  ]) assert.deepEqual(decode(raw), expected, raw);
  for (const raw of ['No dairy, go ahead.', JSON.stringify([fn, fn]), '{wrong}', JSON.stringify({ function: 'unknown' })]) {
    assert.equal(decode(raw), undefined);
  }
});

test('when a model gives up, a dish they named still gets a useful question, and nothing is added', async t => {
  const { say, asked } = await setup(t);
  const none = await say('More about idli', talk);
  assert.match(none.message!, /idli.*\?/i);
  await say('Find a meal');
  await say('Which would suit a cold evening?', talk);
  assert.equal(asked().table.S1, 'Palak Bowl, Kitchen, ₹240, 24 min, spice 3, veg, dairy, rated 4');
  const result = await say('Is the first one worth it?', look({ at: ['S1', 'Kitchen'], about: ['price'] }));
  assert.match(result.message!, /Palak Bowl.*₹240/);
  assert.equal(result.cart.total, 0);
});

test('a count that nobody said is dropped, and one that they said counts', async t => {
  const { say } = await setup(t);
  const meal = await say('Find lunch under 275 within 25 minutes', find({ count: 3, limits: ['price<275', 'minutes<=25'] }));
  assert.deepEqual(meal.choices.map(c => [c.total, c.quantity]), [[240, 1], [270, 1]]);
  // Two of them cost more than 275, and that is what they want to pay for all of it.
  const none = await say('I need two portions of palak for us', find({ count: 2, with: ['palak'] }));
  assert.deepEqual([none.choices, none.message], [[], '2 portions of the only palak that\'s open now cost ₹480, and you want to pay less than ₹275.']);
  const two = await say('Okay, two portions of palak, any price', find({ count: 2, with: ['palak'], limits: ['any price'] }));
  assert.deepEqual(two.choices.map(c => [c.name, c.quantity, c.total]), [['Palak Bowl', 2, 480]]);
  assert.equal(two.cart.total, 0);
});

test('the best rated dish comes first, also when there is more than one page', async t => {
  const { say, db } = await setup(t);
  await db.query("INSERT INTO dishes SELECT 'x'||i,restaurant_id,'Soup '||i,veg_type,jain_friendly,spice_level,allergens,9900,prep_minutes,4.1 FROM dishes CROSS JOIN generate_series(1,8) i WHERE id='A'");
  await db.query("UPDATE dishes SET rating=4.9 WHERE id='A'");
  const page = await say('Pick something nice for dinner');
  assert.equal(page.choices.length, 6);
  assert.equal(page.choices[0]?.name, 'Steamed Idli');
  const either = await say('Soup or idli, whichever is better', find({ any: ['soup', 'idli'], sort: 'most rating' }));
  assert.equal(either.choices[0]?.name, 'Steamed Idli');
  assert.equal(either.cart.total, 0);
});

test('"any kitchen" leaves the menu they were on, even when a model repeats the kitchen', async t => {
  const { say, db } = await setup(t);
  await db.query("INSERT INTO restaurants SELECT 'other','Other Kitchen 5',city,cuisine,lat,lng,rating,open_hours,is_open,price_band FROM restaurants WHERE id='unit'");
  await db.query("UPDATE restaurants SET name='Green Kitchen 4' WHERE id='unit'");
  await db.query("INSERT INTO dishes SELECT 'D','other','Soup',veg_type,jain_friendly,spice_level,allergens,12000,prep_minutes,4.9 FROM dishes WHERE id='A'");
  const menu = await say('Browse Green Kitchen 4', find({ with: ['Green Kitchen 4'] }));
  assert.equal(menu.choices.length, 2);
  const all = await say('Suggestions from any kitchen please', find({ with: ['Green Kitchen 4'] }));
  assert.equal(all.choices.length, 3);
  assert.equal(all.choices[0]?.name, 'Soup');
});
