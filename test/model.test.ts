import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { certainly } from '../src/genie/exact.ts';
import { serverConfig } from '../src/genie/config.ts';
import { replyTool, tools } from '../src/genie/plan.ts';
import { mostTokens, turnAllowance } from '../src/genie/planner.ts';
import { disabled, groqPayload, type ModelRequest, type Proposal, type Provider } from '../src/genie/provider.ts';
import { Problem } from '../src/errors.ts';
import { harness } from './genie-helpers.ts';

// Whole conversations with a model that says exactly what a test tells it to, right or wrong.

const find = (args: object = {}): Proposal => ({ name: 'find', args: { ...args } });
const look = (args: object = {}): Proposal => ({ name: 'look', args: { ...args } });
const change = (what: string, args: object = {}): Proposal => ({ name: 'change', args: { do: what, ...args } });
const talk = (about = 'other'): Proposal => ({ name: 'talk', args: { about } });
const order = change('order');

async function setup(t: TestContext, budget = 500) {
  const requests: ModelRequest[] = [];
  let answers: (Proposal | Problem)[] = [];
  const instant = new Date('2026-12-21T19:30:00+05:30');
  const provider: Provider = { label: 'Offline', async propose(req) {
    requests.push(req);
    const answer = answers.length > 1 ? answers.shift()! : answers[0]!;
    if (answer instanceof Problem) throw answer;
    return answer;
  } };
  const h = await harness({ synthetic: true, instant, provider, budget });
  t.after(h.cleanup);
  await h.db.query("UPDATE dishes SET name='Palak Bowl',allergens=ARRAY['dairy'] WHERE id='B'");
  await h.db.query("UPDATE dishes SET name='Steamed Idli' WHERE id='A'");
  /** Without a call, no model may be asked. */
  const say = async (text: string, ...calls: (Proposal | Problem)[]) => {
    answers = [...calls];
    const count = requests.length;
    const result = await h.web.say(text);
    if (!calls.length) assert.equal(requests.length, count, `${text}: this needs no model`);
    else assert.ok(requests.length > count, `${text}: this is for the model`);
    return result;
  };
  const basket = async () => {
    await say('Find meals', find());
    return say('Add the first one');
  };
  return { ...h, requests, say, basket, advance(minutes: number) { instant.setTime(+instant + minutes * 60_000); } };
}

test('the model is the normal way, and it reads what the customer sees, without a single handle', async t => {
  const env = { LLM_PROVIDER: 'groq', GROQ_API_KEY: randomUUID() };
  assert.ok(!serverConfig(env, {}).provider.off);
  assert.ok(!serverConfig({ ...env, GENIE_MODE: 'model' }, {}).provider.off);
  assert.equal(serverConfig({ ...env, GENIE_MODE: 'rules' }, { GENIE_MODE: 'model' }).provider, disabled);
  assert.equal(serverConfig({ LLM_PROVIDER: 'groq' }, {}).provider, disabled);
  // None of these is an approval or a command by itself.
  const none = { affirmative: false, clear: false };
  for (const text of ['Yes?', 'Make it two with chutney', 'yes absolutely', 'yes but quickly']) assert.equal(certainly(text, {}, none), null, text);
  // This one says nothing about what they'd like, so Genie asks. That orders nothing either.
  assert.deepEqual(certainly('order something', {}, none), { by: 'hungry' });

  const { say, basket, requests, token, owner, effects } = await setup(t);
  await basket();
  await say('Make it two');
  await say('Yes');
  await basket();
  await say('Make it two');
  const total = await say('So what am I paying all in all, and is my order on time?', look({ at: ['bill'], about: ['total'] }));
  assert.match(total.message!, /^Your order has 2 Palak Bowl from Kitchen\. It comes to ₹480 and takes about 24 minutes\./);
  await say('Find meals', find());
  await say('no soy please');
  await say('Which one would suit a cold evening?', talk());
  const request = requests.find(r => JSON.parse(r.intent).message.startsWith('So what'))!;
  const input = JSON.parse(request.intent);
  // Whatever a model needs to tell "the spicier one" or "the one for ₹240" is there. All of it stands on the menu.
  assert.deepEqual(input.bill, { B1: '2 Palak Bowl, ₹240 each, spice 3, veg, dairy' });
  assert.deepEqual(input.orders, { R1: '2 Palak Bowl, placed' });
  // What is saved in My limits never leaves the server. What they said in the chat does.
  assert.equal(input.kept, undefined);
  assert.ok(input.talk.length >= 2 && input.talk.length <= 4);
  const latest = JSON.parse(requests.at(-1)!.intent);
  assert.deepEqual(latest.table, { S1: 'Palak Bowl, Kitchen, ₹240, 24 min, spice 3, veg, dairy, rated 4', S2: 'Steamed Idli, Kitchen, ₹270, 24 min, spice 3, veg, rated 4' });
  assert.deepEqual(latest.kept, { without: ['soy'] });
  for (const req of requests) {
    for (const marker of [token, owner, 'private-location-marker', 'confirmation_id', 'line_id', 'cart_id', 'dish_id']) assert.ok(!JSON.stringify(req).includes(marker), marker);
    // The provider keeps the part that never changes in its cache. When Genie has asked something, the tool for an answer comes after it.
    assert.equal(req.system, request.system);
    const { wants } = JSON.parse(req.intent);
    assert.deepEqual(req.functions, wants ? [...tools, replyTool] : tools);
    assert.ok(req.inputTokens! <= mostTokens);
    const body = groqPayload(req);
    assert.deepEqual([body.tool_choice, body.parallel_tool_calls, body.reasoning_effort, body.max_completion_tokens], ['required', false, 'medium', 2400]);
  }
  assert.deepEqual(tools.map(tool => tool.name), ['find', 'look', 'change', 'talk', 'ask']);
  assert.equal((await effects()).orders, 1);
});

test('a wrong tool gets one more try, and nothing that a model makes up is ever shown', async t => {
  const { say, requests, effects } = await setup(t);
  const page = await say('Maybe idli today, if they have it', find({ with: ['idli'] }));
  assert.deepEqual(page.choices.map(d => d.name), ['Steamed Idli']);
  const answer = await say('Is that a fair amount?', { name: 'reply', args: { text: 'Made Up Place charges ₹999' } }, look({ at: ['S1'], about: ['price'] }));
  assert.equal(answer.message, 'Steamed Idli costs ₹270.');
  assert.equal(JSON.parse(requests.at(-1)!.intent).error, 'UNKNOWN_ACTION');
  const count = requests.length;
  const refused = await say('Pick a dish please', change('add', { dish: 'S1', dish_id: 'C', count: 1 }));
  assert.equal(requests.length, count + 2);
  assert.match(refused.message!, /^Would you like to know more about Steamed Idli, or shall I add it\?$/);
  // A provider error that isn't about being away is worth one more try as well. The turns share the spare tries, so an easy one comes first.
  await say('Find meals', find());
  const rejected = await say('Is the second dish worth it?', new Problem('INVALID_CALL', 'No valid tool call.'), look({ at: ['S1'], about: ['rating'] }));
  assert.match(rejected.message!, /^Steamed Idli is rated /);
  assert.deepEqual(await effects(), { edits: 0, quotes: 0, orders: 0 });
});

test('hours and labels come from tools, and nobody lifts what is saved in My limits by chatting', async t => {
  const { say, advance, db, effects } = await setup(t);
  await db.query("UPDATE restaurants SET name='Evening Point 4', open_hours='08:30-20:00'");
  advance(120);
  const closed = await say('Is Evening Point 4 running?', look({ at: ['Evening Point 4'], about: ['hours'] }));
  assert.match(closed.message!, /^Evening Point 4 is closed right now\. It opens tomorrow at 8:30 am\.$/);
  const opening = await say('Breakfast service kal kab shuru hai?', look({ at: ['kitchens'], about: ['hours'] }));
  assert.match(opening.message!, /kal 8:30 am/);
  const nothing = await say('Anything available near me?', find());
  assert.equal(nothing.message, 'The nearest is Palak Bowl from Evening Point 4, 3 km. Kitchens open at 8:30 am.');
  // Labels are read in code. No model is asked, so none can get them wrong.
  const allergy = await say('Palak Bowl with my milk allergy?');
  assert.ok(allergy.avoid.includes('dairy'));
  assert.match(allergy.message!, /^Palak Bowl has dairy on its label.*leave out dairy/);
  const lift = await say('Milk is okay for me again');
  assert.equal(lift.pending, 'lift');
  assert.ok(lift.avoid.includes('dairy'));
  assert.deepEqual((await say('Yes')).avoid, ['peanut']);
  const saved = await say('You can take peanut off the things I avoid', change('allow', { what: ['peanut'] }));
  assert.match(saved.message!, /My limits/);
  assert.deepEqual((await say('Yes')).avoid, ['peanut']);
  await db.query("INSERT INTO restaurants SELECT 'other','Late Corner 8',city,cuisine,lat,lng,rating,'16:00-23:00',true,price_band FROM restaurants");
  await db.query("UPDATE dishes SET restaurant_id='other' WHERE id='A'");
  assert.equal((await say('Suggest dinner around here', find())).choices[0]?.restaurant, 'Late Corner 8');
  // A question about hours is about the kitchens, whatever a model points at.
  assert.equal((await say('Is the first one open at 10 pm?', look({ at: ['S1'], about: ['hours'] }))).message, 'Yes, Late Corner 8 is open at 10 pm.');
  assert.equal((await say('kaunse kitchen raat 9 baje khule hain?', look({ at: ['table'], about: ['hours'] }))).message, 'Bengaluru mein 9 pm ko Late Corner 8 khula hai.');
  assert.equal((await say('Does Evening Point 4 stay open at midnight?', look({ about: ['hours'] }))).message, "No, Evening Point 4 isn't open at 12 am. It's open from 8:30 am to 8 pm.");
  // Dairy is their word for it, even when they say milk.
  assert.equal((await say("I'm not allergic to milk anymore")).message, "I wasn't leaving out dairy. What would you like to eat?");
  assert.deepEqual(await effects(), { edits: 0, quotes: 0, orders: 0 });
});

test('an allergy holds for old cards, for the bill and for whatever a model answers', async t => {
  const { say, web, basket, effects } = await setup(t);
  await say('Find meals', find());
  const warning = await say('I am allergic to milk');
  // The table is laid again without it.
  assert.deepEqual(warning.choices.map(c => [c.name, c.blocked]), [['Steamed Idli', []]]);
  assert.match(warning.message!, /dairy/);
  // Another window may still show the old one.
  await (await web.request('genie/turn', { text: 'Please add the first dish', version: warning.version, id: randomUUID(), screenDishIds: ['B', 'A'] })).text();
  const refused = await web.read();
  assert.equal(refused.cart.total, 0);
  assert.match(refused.message!, /has dairy, and you avoid it/);
  // A model that forgets it can't bring it back, and neither can one that asks for it.
  for (const call of [find(), find({ with: ['dairy'] }), find({ with: ['palak bowl'], limits: ['any price'] })]) {
    const { choices } = await say('Show me what else there is, whatever you like', call);
    assert.ok(choices.every(dish => !dish.allergens.includes('dairy')), JSON.stringify(call));
  }
  await say('Reset chat exclusions');
  await basket();
  // Now it is on the bill already.
  const late = await say('Check the bowl for me, I have a milk allergy');
  assert.deepEqual(late.blocked, ['dairy']);
  assert.equal(late.quote, undefined);
  assert.equal((await say('Check out please')).quote, undefined);
  assert.equal((await say('I approve this order', order)).order, undefined);
  assert.equal((await say('Yes')).order, undefined);
  assert.equal((await effects()).orders, 0);
});

test('an order needs a clear yes in their own words, a total from just now, and a second yes above ₹2,000', async t => {
  const { say, basket, advance, effects } = await setup(t, 3000);
  await basket();
  for (const text of ['Should I confirm?', 'Yes, unless you are late', 'Yes, add a sauce', 'Yes but I would rather wait', 'Haan lekin ruk jao', 'haan, lekin abhi order mat karo', "yes, don't place it yet"]) {
    const result = await say(text, order);
    assert.equal(result.order, undefined, text);
    await say('Preview');
  }
  // The words say yes, and the model doesn't. Both have to.
  assert.equal((await say('Yes, please proceed', talk())).order, undefined);
  await say('Preview');
  advance(5);
  const expired = await say('Yes, please proceed', order);
  assert.equal(expired.order, undefined);
  assert.match(expired.message!, /only good for five minutes/);
  await say('Make it nine');
  const first = await say('Yes, I approve this order', order);
  assert.equal(first.pending, 'extra');
  assert.equal((await effects()).orders, 0);
  assert.equal((await say('Yes')).order?.total, 2160);
  assert.equal((await effects()).orders, 1);
});

test('two orders on the way: Genie asks which one, and a wrong number from a model never counts', async t => {
  const { say, advance, effects } = await setup(t);
  await say('Show options', find());
  assert.equal((await say('Put that one in my basket', change('add', { dish: 'S1' }))).cart.total, 0);
  await say('Add the first one');
  const first = (await say('Yes')).order!;
  await say('Find meals', find());
  await say('Add the second one');
  const second = (await say('Yes')).order!;
  const ambiguous = await say('Cancel my delivery', change('cancel', { order: 'R2' }));
  assert.match(ambiguous.message!, /2 orders on the way.*Which one should I cancel\?$/);
  assert.equal(ambiguous.pending, 'which');
  await say('Yes');
  assert.ok((await say('Where are both meals?', look({ at: ['orders'] }))).orders.every(o => o.status === 'PLACED'));
  // They named the dish, so the wrong number doesn't count.
  const named = await say('Cancel the Palak Bowl', change('cancel', { order: 'R2' }));
  assert.match(named.message!, /^Shall I cancel Palak Bowl from Kitchen/);
  assert.equal((await say('No')).pending, undefined);
  assert.equal((await say('Cancel the Palak Bowl', change('cancel', { order: 'R1' }))).pending, 'cancel');
  assert.deepEqual((await say('Yes')).orders.map(o => [o.id, o.status]), [[first.id, 'CANCELLED'], [second.id, 'PLACED']]);
  advance(25);
  const delivered = await say('Has the idli arrived?', look({ at: ['R1'], about: ['status'] }));
  assert.match(delivered.message!, /Steamed Idli.*delivered/);
  assert.equal((await effects()).orders, 2);
});

test('provider attempts share the per-turn maximum and a running average across retries', () => {
  const provider: Provider = { label: 'fake', propose: async () => talk() };
  const claim = turnAllowance(provider);
  claim(); claim();
  assert.throws(claim);
  const second = turnAllowance(provider);
  second();
  assert.throws(second);
  turnAllowance(provider);
  const fourth = turnAllowance(provider);
  fourth(); fourth(); fourth();
  assert.throws(fourth);
});

test('native Groq envelope, 400/no tool repair, 429 telemetry and input cap without provider traffic', async t => {
  const { mkdtemp, rm } = await import('node:fs/promises');
  const { resolve } = await import('node:path');
  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const dir = await mkdtemp('.local/native-model-');
  t.after(() => rm(dir, { recursive: true, force: true }));
  await promisify(execFile)(process.execPath, [resolve('test/model-provider-child.ts')], { cwd: dir, env: {} });
});

test('one name on several dishes: the label speaks for all of them, and only the full name picks one', async t => {
  const { say, db, effects } = await setup(t);
  await db.query("UPDATE dishes SET name='Palak Bowl (Large)',allergens=ARRAY['dairy'] WHERE id='A'");
  const check = await say('Milk allergy here, is palak suitable?');
  assert.match(check.message!, /^Palak Bowl has dairy on its label\..*leave out dairy.*My limits/);
  assert.ok(check.avoid.includes('dairy'));
  assert.equal(check.pending, 'save');
  // Both sizes are on the menu, and the customer named neither.
  assert.equal((await say('Cost for palak please')).message, 'Palak Bowl costs ₹240 to ₹270.');
  const remove = await say('I am not allergic to milk anymore');
  assert.equal(remove.pending, 'lift');
  assert.deepEqual((await say('Haan')).avoid, ['peanut']);
  await db.query("UPDATE dishes SET name='Idli Bowl',allergens='{}' WHERE id='A'");
  await say('Show meals', find());
  assert.equal((await say('How much for the bowl?')).message, 'Palak Bowl: ₹240. Idli Bowl: ₹270.');
  const unclear = await say('Put the bowl in my basket', change('add', { dish: 'S1' }));
  assert.match(unclear.message!, /^Which one do you mean: Palak Bowl or Idli Bowl\?$/);
  assert.equal(unclear.cart.total, 0);
  assert.equal((await say('How much for the idli bowl?')).message, 'Idli Bowl costs ₹270.');
  assert.equal((await effects()).edits, 0);
});

test('a saved cap holds whatever anybody says, and a price in the chat is over with the order', async t => {
  const { say, effects } = await setup(t);
  const large = await say('Suggest meals for six, budget is 3,600', find({ count: 6 }));
  assert.match(large.message!, /₹1,440, and your limit is ₹500\. You can raise your cap in My limits\.$/);
  assert.equal(large.cap, 500);
  // The model forgets the price, and it comes back from the words.
  const capped = await say('Lunch with a budget of 260', find());
  assert.equal(capped.cap, 260);
  assert.deepEqual(capped.choices.map(c => c.total), [240]);
  // It was the last wish that had a price. A follow-up keeps it, and a new wish doesn't.
  assert.equal((await say('What about the quickest of that sort', find({ limits: ['price<=260'], sort: 'least minutes' }))).cap, 260);
  await say('I have a milk allergy');
  await say('Dinner for up to 300', find({ limits: ['price<=300'] }));
  const picked = await say('Add the first dish');
  assert.equal(picked.cart.total, 270);
  const done = await say('Yes');
  assert.equal(done.order?.total, 270);
  assert.equal(done.cap, 500);
  assert.deepEqual(done.avoid, ['peanut', 'dairy']);
  assert.equal((await effects()).edits, 1);
});

test('a dish they did not name, a price from before or a count they never said changes nothing', async t => {
  const { say, db, effects } = await setup(t);
  await say('Find meals', find());
  const add = change('add', { dish: 'S1' });
  assert.equal((await say('Choose option 2 for my basket if you please', add)).cart.revision, 0);
  assert.equal((await say('Put option 2 in my basket now, will you', add)).cart.revision, 0);
  const many = await say('Put the first dish in for me and my friend', change('add', { dish: 'S1', count: 2 }));
  assert.equal(many.message, 'How many Palak Bowl would you like?');
  assert.equal(many.cart.revision, 0);
  await db.query("UPDATE dishes SET price_paise=27500 WHERE id='B'");
  const stale = await say('Add the first dish please');
  assert.equal(stale.cart.revision, 0);
  assert.match(stale.message!, /price or the time just changed/i);
  assert.equal(stale.choices.length, 0);
  await say('Find meals', find());
  await db.query("UPDATE dishes SET veg_type='nonveg' WHERE id='A'");
  assert.equal((await say('Put option 1 in the basket', add)).cart.total, 0);
  assert.deepEqual(await effects(), { edits: 0, quotes: 0, orders: 0 });
});

test('when the model is out of reach, nothing is done twice and everything exact still works', async t => {
  const { say, requests, effects } = await setup(t);
  await say('Show choices', find());
  const busy = await say('Please put the second dish in my basket', new Problem('GENIE_BUSY', 'Busy', 429));
  assert.equal(busy.message, "Genie can't chat right now. Try a dish name, or use the limits above.");
  assert.equal(busy.cart.revision, 0);
  assert.equal(busy.choices.length, 2, 'the table stays as it is');
  assert.equal((await say('mera pet bhara nahi, kuch bata na yaar', new Problem('PROVIDER_UNAVAILABLE', 'Away', 503))).message,
    'Genie abhi chat nahi kar sakta. Dish ka naam likhein, ya upar ki limits use karein.');
  // The name of a dish still works, also one that nobody here knows.
  assert.match((await say('thukpa', new Problem('GENIE_DAILY', 'Used up', 429))).message!, /Bengaluru mein kisi kitchen mein “thukpa” naam ki dish nahi hai\./);
  const count = requests.length;
  await say('idli');
  await say('Add the first one');
  await say('Yes');
  assert.equal(requests.length, count);
  assert.deepEqual(await effects(), { edits: 1, quotes: 1, orders: 1 });
});
