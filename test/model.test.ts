import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { command, turnAllowance } from '../src/genie/planner.ts';
import { groqPayload, type ModelRequest, type Proposal, type Provider } from '../src/genie/provider.ts';
import { harness } from './genie-helpers.ts';
import { serverConfig } from '../src/genie/config.ts';
import { tools } from '../src/contract.ts';

const search = { name: 'search_restaurants', args: {} };
const place = { name: 'place_order', args: { approved: true } };
const get = (topic: string, args: object = {}) => ({ name: 'get_menu', args: { topic, ...args } });
const ask = { name: 'ask_question', args: { topic: 'dish' } };
const change = (operation: string, allergen: string) => ({ name: 'change_limit', args: { operation, allergen } });
const edit = (operation: string, args: object) => ({ name: 'add_to_cart', args: { operation, ...args } });

async function setup(t: TestContext, budget = 500) {
  const requests: ModelRequest[] = [];
  let answers: Proposal[] = [];
  const instant = new Date('2026-12-21T19:30:00+05:30');
  const provider: Provider = { mode: 'model', label: 'Offline', async propose(req) {
    requests.push(req);
    return answers.length > 1 ? answers.shift()! : answers[0]!;
  } };
  const h = await harness({ synthetic: true, instant, provider, budget });
  t.after(h.cleanup);
  await h.db.query("UPDATE dishes SET name='Palak Bowl',allergens=ARRAY['dairy'] WHERE id='B'");
  await h.db.query("UPDATE dishes SET name='Steamed Idli' WHERE id='A'");
  const say = async (text: string, ...calls: Proposal[]) => {
    answers = [...calls];
    const count = requests.length;
    const result = await h.web.say(text);
    if (!calls.length) assert.equal(requests.length, count, text);
    else assert.ok(requests.length > count, text);
    return result;
  };
  const basket = async () => {
    await say('Find meals', search);
    return say('Add the first one');
  };
  return { ...h, requests, say, basket, advance(minutes: number) { instant.setTime(+instant + minutes * 60_000); } };
}

test('opt-in model sees untrusted context, six exchanges and all eleven safe tool projections', async t => {
  const env = { LLM_PROVIDER: 'groq', GROQ_API_KEY: randomUUID() };
  assert.equal(serverConfig(env, {}).provider.mode, 'rules');
  assert.equal(serverConfig({ ...env, GENIE_MODE: 'model' }, {}).provider.mode, 'model');
  assert.equal(serverConfig({ ...env, GENIE_MODE: 'rules' }, { GENIE_MODE: 'model' }).provider.mode, 'rules');
  for (const text of ['Yes?', 'Add the first one please', 'Make it two with chutney', 'yes absolutely']) {
    assert.equal(command(text), false);
  }
  const { say, basket, requests, token, owner, effects } = await setup(t);
  await basket();
  await say('Make it two');
  await say('Yes');
  await basket();
  await say('Make it two');
  const first = await say('What is the first meal worth?', get('price', { option: 1 }), { name: 'view_cart', args: {} });
  assert.match(first.message!, /₹480/);
  const request = requests.find(r => JSON.parse(r.intent).message.includes('worth'))!;
  assert.equal(request.functions.length, 11);
  assert.deepEqual(request.functions.map(f => f.name).sort(), [...Object.keys(tools),'ask_question','reply','change_limit'].sort());
  const input = JSON.parse(request.intent);
  assert.equal(input.lastSix.length, 6);
  assert.ok(input.localIST.endsWith('19:30'));
  assert.equal(input.city, 'Bengaluru');
  assert.deepEqual(input.profile, { diet: 'veg', avoid: ['peanut'], budget: 500 });
  assert.equal(input.pending.INR, 480);
  assert.equal(input.basket[0][1], 'Palak Bowl');
  assert.equal(input.orders[0][2], 'PLACED');
  assert.equal(input.orders[0][3], 480);
  const wire = JSON.stringify(request);
  for (const marker of [token, owner, 'private-location-marker','confirmation_id','line_id','cart_id','description']) {
    assert.ok(!wire.includes(marker));
  }
  for (const req of requests) {
    const body = groqPayload(req);
    assert.equal(body.tool_choice, 'required');
    assert.equal(body.parallel_tool_calls, false);
    assert.equal(body.reasoning_effort, 'low');
    assert.equal(body.max_completion_tokens, 800);
    assert.ok(req.inputTokens! <= 2500);
  }
  assert.equal((await effects()).orders, 1);
});

test('a different valid search works, wrong tools get one repair, invented facts and hidden arguments never render', async t => {
  const { say, requests, effects } = await setup(t);
  const page = await say('A snack to go', { name: 'search_restaurants', args: { query: 'idli' } });
  assert.deepEqual(page.choices.map(d => d.name), ['Steamed Idli']);
  const answer = await say('What would it cost?', { name: 'reply', args: { text: 'Made Up Place charges ₹999' } }, get('price', { option: 1 }));
  assert.match(answer.message!, /₹270/);
  assert.doesNotMatch(answer.message!, /999|Made Up/);
  assert.equal(JSON.parse(requests.at(-1)!.intent).error, 'INVALID_ARGUMENTS');
  const count = requests.length;
  const refused = await say('Pick a dish please', edit('add', { dish_id: 'C', option: 1, quantity: 1 }));
  assert.ok(requests.length <= count + 2);
  assert.match(refused.message!, /\?$/);
  assert.deepEqual(await effects(), { edits: 0, quotes: 0, orders: 0 });
});

test('closed hours and labels come from tool data, the next search is independent, saved restrictions cannot be lifted', async t => {
  const { say, advance, db, effects } = await setup(t);
  await db.query("UPDATE restaurants SET name='Evening Counter', open_hours='08:30-20:00'");
  advance(120);
  const closed = await say('Is Evening Counter running?', get('hours', { restaurant: 'Evening Counter' }));
  assert.match(closed.message!, /closed.*08:30/);
  const opening = await say('Breakfast service kal kab shuru hai?', get('tomorrow', { lang: 'hinglish' }));
  assert.match(opening.message!, /kal.*08:30/);
  const answer = await say('Anything available near me?', search);
  assert.match(answer.message!, /No kitchens.*08:30/);
  const allergy = await say('Palak Bowl with my milk allergy?', get('labels', { dish: 'Palak Bowl' }));
  assert.ok(allergy.avoid.includes('dairy'));
  assert.match(allergy.message!, /Palak Bowl.*dairy.*exclude/i);
  const lift = await say('Milk is okay for me again', change('allow','milk'));
  assert.equal(lift.pending, 'lift');
  assert.ok(lift.avoid.includes('dairy'));
  assert.deepEqual((await say('Yes')).avoid, ['peanut']);
  const saved = await say('Remove peanut from exclusions please', change('allow','peanut'));
  assert.match(saved.message!, /Preferences/);
  assert.deepEqual((await say('Yes')).avoid, ['peanut']);
  await db.query("INSERT INTO restaurants SELECT 'other','Late Shop',city,cuisine,lat,lng,rating,'16:00-23:00',true,price_band FROM restaurants");
  await db.query("UPDATE dishes SET restaurant_id='other' WHERE id='A'");
  await say('Evening Counter ka menu dekhna hai', get('menu', { restaurant: 'Evening Counter' }));
  assert.equal((await say('Suggest dinner around here', search)).choices[0]?.restaurant, 'Late Shop');
  assert.match((await say('What time does that place open?', get('hours', { restaurant: 'same' }))).message!, /08:30/);
  assert.deepEqual(await effects(), { edits: 0, quotes: 0, orders: 0 });
});

test('the allergy sticks on failed calls, including attempts on the old cards and basket', async t => {
  const { say, effects } = await setup(t);
  await say('Find meals', search);
  const warning = await say('I am allergic to milk', change('exclude', 'milk'));
  assert.deepEqual(warning.choices[0]?.blocked, ['dairy']);
  const refused = await say('Please add the first dish', edit('add', { option: 1 }));
  assert.equal(refused.cart.total, 0);
  const ok = await say('Add the second one');
  assert.equal(ok.cart.total, 270);
  await say('Gluten allergy here', change('exclude','gluten'));
  assert.equal((await say('Yes')).order, undefined);
  assert.equal((await effects()).orders, 0);
});

test('clear approval needs model and message agreement, current review and second high-value approval', async t => {
  const { say, basket, advance, effects } = await setup(t, 3000);
  await basket();
  for (const text of ['Should I confirm?', 'Yes, unless you are late', 'Yes, add a sauce', 'No thank you', 'Haan lekin ruk jao']) {
    const result = await say(text, place);
    assert.equal(result.order, undefined, text);
    assert.equal(result.quote, undefined);
    await say('Preview');
  }
  assert.equal((await say('Yes, please proceed', ask)).order, undefined);
  await say('Preview');
  advance(5);
  const expired = await say('Yes, please proceed', place);
  assert.equal(expired.order, undefined);
  assert.match(expired.message!, /expired/);
  await say('Make it nine');
  const first = await say('Yes, I approve this order', place);
  assert.equal(first.pending, 'extra');
  assert.equal((await effects()).orders, 0);
  assert.equal((await say('Yes')).order?.total, 2160);
  assert.equal((await effects()).orders, 1);
});

test('ambiguous dishes and orders, wrong targets, and delivered tracking', async t => {
  const { say, advance, effects } = await setup(t);
  await say('Show options', search);
  assert.equal((await say('Put that one in my basket', edit('add',{option: 1}))).cart.total, 0);
  await say('Add the first one');
  const first = (await say('Yes')).order!;
  await say('Find meals', search);
  await say('Add the second one');
  await say('Yes');
  const ambiguous = await say('Cancel my delivery', { name: 'cancel_order', args: { order: 2 } });
  assert.match(ambiguous.message!, /Which order/);
  assert.equal(ambiguous.pending, undefined);
  const wrong = await say('Cancel the first delivery', { name: 'cancel_order', args: { order: 2 } });
  assert.equal(wrong.pending, undefined);
  await say('Yes');
  assert.ok((await say('Where are both meals?', { name: 'track_order', args: { all: true } })).orders.every(o => o.status === 'PLACED'));
  advance(25);
  const delivered = await say('Has the palak arrived?', { name: 'track_order', args: { dish: 'palak' } });
  assert.match(delivered.message!, /Palak Bowl.*delivered/);
  assert.equal(delivered.orders[0]?.id, first.id);
  assert.equal((await effects()).orders, 2);
});

test('provider attempts share the per-turn maximum and a running average across retries', () => {
  const provider: Provider = { label:'fake', propose: async () => ask };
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

test('catalogue ambiguity preserves the label warning, the question and a real chat restriction', async t => {
  const { say, db, effects } = await setup(t);
  await db.query("UPDATE dishes SET name='Palak Bowl (Large)',allergens=ARRAY['dairy'] WHERE id='A'");
  const check = await say('Milk allergy here, is palak suitable?', get('labels',{ dish: 'palak' }));
  assert.match(check.message!, /lists dairy.*exclude.*which dish/i);
  assert.ok(check.avoid.includes('dairy'));
  assert.equal(check.pending,'save');
  const ambiguous = await say('Cost for palak please', get('price',{ dish:'palak' }));
  assert.match(ambiguous.message!, /Which dish/);
  assert.doesNotMatch(ambiguous.message!, /₹/);
  const remove = await say('I am not allergic to milk anymore', change('allow','milk'));
  assert.equal(remove.pending,'lift');
  assert.deepEqual((await say('Haan')).avoid, ['peanut']);
  assert.equal((await effects()).edits,0);
});

test('budgets cannot silently increase and missing constraints get a repair', async t => {
  const { say, requests, effects } = await setup(t);
  const large = await say('Suggest meals for six, budget is 3,600', { name: 'search_restaurants', args: { quantity:6 } });
  assert.match(large.message!, /₹500.*Preferences/);
  assert.equal(large.cap,500);
  const capped = await say('Lunch with a budget of 260', search, { name: 'search_restaurants', args: { max_price_inr: 260 } });
  assert.equal(JSON.parse(requests.at(-1)!.intent).error, 'MISSING_BUDGET');
  assert.equal(capped.cap,260);
  assert.deepEqual(capped.choices.map(c => c.total),[240]);
  const denied = await say('Suggest more meals', { name: 'search_restaurants', args: { max_price_inr: 400 } });
  assert.equal(denied.cap,260);
  assert.equal((await effects()).edits,0);
});

test('a conflicting dish, a stale price or a fabricated quantity cannot change the basket', async t => {
  const { say, db, effects } = await setup(t);
  await say('Find meals',search);
  const add = edit('add',{ option: 1 });
  const wrong = await say('Choose option 2 for my basket',add);
  assert.equal(wrong.cart.revision,0);
  const many = await say('Add the first dish for me',edit('add',{ option: 1, quantity:2 }));
  assert.equal(many.cart.revision,0);
  await db.query("UPDATE dishes SET price_paise=27500 WHERE id='B'");
  const stale = await say('Add the first dish please',add);
  assert.equal(stale.cart.revision,0);
  assert.match(stale.message!,/terms changed/i);
  assert.equal(stale.choices.length,0);
  await say('Find meals',search);
  await db.query("UPDATE dishes SET veg_type='nonveg' WHERE id='A'");
  assert.equal((await say('Put option 1 in the basket',add)).cart.total,0);
  assert.deepEqual(await effects(),{ edits:0,quotes:0,orders:0 });
});

test('chat allergy blocks an existing basket, review and model placement, including after a new search', async t => {
  const { say, basket, effects } = await setup(t);
  await basket();
  const allergy = await say('Check the bowl for me, I have a milk allergy', get('labels',{ dish: 'bowl' }));
  assert.deepEqual(allergy.blocked,['dairy']);
  assert.equal(allergy.quote,undefined);
  const held = await say('Check out please', { name:'preview_order',args:{} });
  assert.equal(held.quote,undefined);
  assert.equal(held.cart.total,240);
  assert.equal((await say('I approve this order',place)).order,undefined);
  const options = await say('Show available dishes',search);
  assert.ok(options.choices.every(c => !c.allergens.includes('dairy')));
  assert.equal((await effects()).orders,0);
});

test('a planner outage never repeats a write, and short commands remain available', async t => {
  const { Problem } = await import('../src/errors.ts');
  let calls = 0;
  const provider: Provider = { mode:'model',label:'Offline',async propose() {
    calls++;
    if (calls === 1) return search;
    throw new Problem('GENIE_BUSY','Busy',429);
  }};
  const { web, effects, cleanup } = await harness({synthetic:true, provider});
  t.after(cleanup);
  await web.say('Show choices');
  const busy = await web.say('Please add the second dish');
  assert.match(busy.message!, /busy/);
  assert.equal(busy.cart.revision,0);
  await web.say('Add the second dish');
  await web.say('Yes');
  assert.equal(calls,2);
  assert.deepEqual(await effects(),{edits:1,quotes:1,orders:1});
});

test('shared dish words require clarification while the full name binds a price and an order', async t => {
  const { say, db, effects } = await setup(t);
  await db.query("UPDATE dishes SET name='Idli Bowl' WHERE id='A'");
  await say('Show meals',search);
  const ambiguous = await say('How much for the bowl?',get('price',{option:1}));
  assert.match(ambiguous.message!,/Which dish/);
  const price = await say('How much for the idli bowl?',get('price',{option:2}));
  assert.match(price.message!,/Idli Bowl.*₹270/);
  await say('Add the first dish');
  const first = (await say('Yes')).order!;
  await say('Find more meals',search);
  await say('Add the second dish');
  const second = (await say('Yes')).order!;
  const wrong = await say('Cancel the Palak Bowl', {name:'cancel_order',args:{order:2}});
  assert.equal(wrong.pending,undefined);
  const ask = await say('Cancel the Palak Bowl', {name:'cancel_order',args:{order:1}});
  assert.equal(ask.pending,'cancel');
  const done = await say('Yes');
  assert.deepEqual(done.orders.map(o=>[o.id,o.status]),[[first.id,'CANCELLED'],[second.id,'PLACED']]);
  assert.equal((await effects()).orders,2);
});

test('a chat budget is scoped to the order while a chat exclusion carries forward', async t => {
  const { say } = await setup(t);
  await say('I have a milk allergy',change('exclude','milk'));
  await say('Limit this purchase to 300', {name:'change_limit',args:{operation:'budget',inr:300}});
  const page = await say('Find dinner',search);
  assert.equal(page.cap,300);
  assert.deepEqual(page.choices.map(c=>c.total),[270]);
  await say('Add the first dish');
  const done = await say('Yes');
  assert.equal(done.order?.total,270);
  assert.equal(done.cap,500);
  assert.deepEqual(done.avoid,['peanut','dairy']);
});

test('planner separates choices from basket lines and only exposes usable empty-basket edit fields', async t => {
  const { say, requests } = await setup(t);
  await say('Dinner ideas please',search);
  await say('Check the price of #2',get('price',{option:2}));
  const empty = requests.at(-1)!;
  const data = JSON.parse(empty.intent);
  assert.equal(data.lastKitchen,null);
  assert.deepEqual(data.options.map((d:{option:number})=>d.option),[1,2]);
  assert.equal(data.options[1].dish,'Steamed Idli');
  assert.ok(empty.functions.every(fn=>empty.system?.includes(fn.name)));
  const editSchema = (req: ModelRequest) => req.functions.find(f=>f.name==='add_to_cart')!.parameters as {
    properties:Record<string,unknown>; required:string[];
  };
  assert.ok(editSchema(empty).required.includes('option'));
  assert.ok(!Object.hasOwn(editSchema(empty).properties,'line'));
  const added = await say('Please put #2 in the basket',edit('add',{option:2}));
  assert.equal(added.cart.total,270);
  const full = await say('How much is my basket?', {name:'view_cart',args:{}});
  assert.equal(full.cart.total,270);
  assert.ok(Object.hasOwn(editSchema(requests.at(-1)!).properties,'line'));
  assert.ok(requests.every(r=>r.inputTokens! <= 2500));
});

test('a rejected menu call can recover by name and next-day hours stay separate from current status', async t => {
  const { Problem } = await import('../src/errors.ts');
  const requests: ModelRequest[] = [];
  const provider: Provider = {mode:'model',label:'Offline',async propose(request) {
    requests.push(request);
    if (requests.length === 1) return search;
    if (requests.length === 2) throw new Problem('INVALID_CALL','No valid tool call.');
    if (requests.length === 3) return get('price',{dish:'Meal A'});
    return get('tomorrow');
  }};
  const h = await harness({ synthetic:true,provider });
  t.after(h.cleanup);
  await h.web.say('I would like dinner');
  const result = await h.web.say('Price of the second dish please');
  assert.equal(JSON.parse(requests[2]!.intent).error,'INVALID_CALL');
  assert.notEqual(requests[1]!.system,requests[2]!.system);
  assert.match(result.message!,/Meal A.*₹270/);
  const opening = await h.web.say('Breakfast hours for the next day?');
  assert.match(opening.message!,/tomorrow.*10:00/);
  assert.equal(requests[3]!.system,requests[1]!.system);
  assert.equal((await h.effects()).edits,0);
});
