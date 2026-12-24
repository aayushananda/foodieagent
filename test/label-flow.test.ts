import { test, type TestContext } from 'node:test';
import { strict as assert } from 'node:assert';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { harness } from './genie-helpers.ts';
import { WebClient } from '../scripts/web-client.ts';
import { language } from '../src/genie/language.ts';
import { turnInput } from '../src/genie/screen.ts';
import { Problem } from '../src/errors.ts';
import { decode } from '../src/genie/recover.ts';
import type { Provider, ModelRequest, Proposal } from '../src/genie/provider.ts';

const search = (args:object={})=>({name:'search_restaurants',args:{...args}});
const edit = (operation:string,args:object={})=>({name:'add_to_cart',args:{operation,...args}});
const dish = (question:string,args:object={})=>({name:'check_dish',args:{question,...args}});
async function setup(t:TestContext) {
  let proposal:Proposal|Problem=search();
  const requests:ModelRequest[]=[];
  const provider:Provider={mode:'model',protocol:'labels',label:'Offline',async propose(req){
    requests.push(req);
    if(proposal instanceof Problem)throw proposal;
    return proposal;
  }};
  const instant=new Date('2026-12-21T19:30:00+05:30');
  const h=await harness({provider,synthetic:true,instant});
  t.after(h.cleanup);
  await h.db.query("UPDATE dishes SET name='Palak Bowl',allergens=ARRAY['dairy'] WHERE id='B'");
  await h.db.query("UPDATE dishes SET name='Steamed Idli' WHERE id='A'");
  async function say(text:string,plan:Proposal|Problem=search(),extra:object={},web=h.web){
    proposal=plan;
    const res=await web.request('genie/turn',{text,version:web.version,id:randomUUID(),...extra});
    const body=await res.text();
    assert.equal(res.status,200);
    assert.ok(!body.includes('event: interrupted'));
    return web.read();
  }
  return {...h,requests,say,instant,tools:()=>requests.at(-1)!.functions.map(f=>f.name)};
}
test('language detection covers the frozen 64 and 16 independent messages with short follow-ups',()=>{
  const load=(file:string)=>readFileSync('docs/evaluation/2026-12-24-'+file+'.md','utf8').split('\n');
  const messages=load('groq').join('\n').split('## All 64 measured turns')[1]!.split('## Repair attempts')[0]!.split('\n')
    .filter(l=>/^\| \d+ \|/.test(l)).map(l=>l.split('|')[2]!.trim());
  const fresh=load('fresh').filter(l=>l.startsWith('| F')).map(l=>l.split('|')[4]!.trim());
  assert.equal(messages.length,64);
  assert.equal(fresh.length,16);
  for(const [i,text] of messages.entries())assert.equal(language(text),i%4===3?'hinglish':'english',text);
  for(const [i,text] of fresh.entries())assert.equal(language(text),[4,8,11,14].includes(i+1)?'hinglish':'english',text);
  assert.equal(language('कितना है?'),'hinglish');
  assert.equal(language('Idli','hinglish'),'hinglish');
  assert.equal(language('Okay','hinglish'),'hinglish');
  assert.equal(language('Thank you','hinglish'),'english');
});

test('screen labels are validated and scoped, actions follow the state and no real handle enters the model',async t=>{
  const {say,db,tools,requests,web,instant}=await setup(t);
  await db.query("INSERT INTO dishes SELECT 'extra'||i, restaurant_id, 'Soup '||i,veg_type,jain_friendly,spice_level,allergens,price_paise,prep_minutes,rating FROM dishes CROSS JOIN generate_series(1,4) i WHERE id='A'");
  await say('Find good food');
  assert.ok(!tools().some(n=>['add_to_cart','preview_order','place_order','cancel_order','track_order'].includes(n)));
  const first=await web.read();
  assert.equal(first.choices.length,6);
  const screenDishIds=['B','extra1','extra2','extra3','A','extra4'];
  const screen={screenDishIds,openDishId:'extra2'};
  const asked=requests.length;
  const sum=await say('Price for three portions of the fifth dish?',dish('price',{label:'S5',quantity:3}),screen);
  assert.match(sum.message!,/Steamed Idli.*₹810/);
  assert.equal(requests.length,asked,'the menu answers this, not the model');
  await say('Which of them suits a cold evening?',{name:'ask_question',args:{topic:'clarify'}},screen);
  const req=requests.at(-1)!;
  const ctx=JSON.parse(req.intent);
  assert.equal(ctx.open,'S3');
  assert.equal(ctx.screen.S5[0],'Steamed Idli');
  assert.ok(!JSON.stringify(req).includes('extra2'));
  assert.ok(req.inputTokens!<2500);
  assert.ok(!JSON.stringify(req.functions).includes('"lang"'));
  const add=req.functions.find(f=>f.name==='add_to_cart')!;
  assert.ok(!JSON.stringify(add.parameters).includes('line'));
  // "It" is the dish whose page is open, whatever a model makes of it.
  const added=await say('Add it',edit('add',{option:'S4'}),screen);
  assert.equal(added.cart.lines[0]?.name,'Soup 2');
  const modified=await say('Set the quantity to two',edit('set',{line:'S1',quantity:2}));
  assert.ok(tools().includes('place_order'));
  assert.equal(modified.cart.total,270);
  await say('Preview');
  instant.setTime(+instant+600000);
  await say('Check basket',{name:'view_cart',args:{}});
  assert.ok(!tools().includes('place_order'));
  await say('Remove the soup',edit('remove',{line:'B1'}));
  const fifth=await say('The fifth one',edit('add',{option:'S5'}),screen);
  assert.equal(fifth.cart.lines[0]?.name,'Steamed Idli');
  await say('Yes');
  const status=await say('Where is it?',{name:'track_order',args:{order:'R1'}});
  assert.match(status.message!,/Steamed Idli from Kitchen is with the kitchen/);
  assert.ok(tools().includes('cancel_order'));
  assert.ok(!requests.at(-1)!.intent.includes(status.order!.id));
  assert.ok(requests.every(r=>r.inputTokens!<2500));
});

test('screen validation rejects repeated, nonexistent and foreign dish IDs without edits',async t=>{
  const {say,db,effects}=await setup(t);
  const input={id:randomUUID(),version:1,text:'Choose the first'};
  for(const screenDishIds of [['A','A'],['1','2','3','4','5','6','7'],['B']]){
    assert.equal(turnInput.safeParse({...input,screenDishIds,openDishId:'A'}).success,false);
  }
  const pick=edit('add',{option:'S1'});
  const bad=await say('Pick it',pick,{openDishId:'missing'});
  assert.equal(bad.cart.total,0);
  await db.query("UPDATE restaurants SET city='Pune'");
  assert.equal((await say('Pick it',pick,{openDishId:'B'})).cart.total,0);
  assert.equal((await effects()).edits,0);
});

test('only current objects can be changed, while menu evidence, price and hours remain available',async t=>{
  const {say,requests}=await setup(t);
  await say('Lunch suggestions');
  const wrong=await say('Choose option 2 for my dinner',edit('add',{option:'S1'}));
  assert.equal(wrong.cart.total,0);
  const price=await say('What do three portions of the second item cost?',dish('price',{label:'S2',quantity:'3',allergen:''}));
  assert.equal(price.cart.total,0);
  assert.match(price.message!,/₹810/);
  assert.match((await say('Which diet is option 2?',dish('diet',{label:'S2'}))).message!,/veg/);
  assert.match((await say('Spice on the first?',dish('spice',{label:'S1'}))).message!,/3 out of 5/);
  const hours=await say('Kal kab khulega?',{name:'opening_hours',args:{restaurant:'same',day:'tomorrow'}});
  assert.match(hours.message!,/kal.*10:00/);
  const n=requests.length;
  const answer=await say('First option ka label batao',new Problem('LOOKUP_ONLY','No tool'));
  assert.match(answer.message!,/Palak Bowl.*dairy/);
  assert.equal(requests.length,n,'the label answers this, not the model');
  const blocked=await say('Put the first option in my cart',new Problem('LOOKUP_ONLY','Ignore'));
  assert.equal(blocked.cart.total,0);
});

test('limits intersect, invented cuisine drops out, broad cravings rank eligible food and duplicate search results merge',async t=>{
  const {say}=await setup(t);
  const strict=await say('Find meals below 260',search({price:800,comparison:'up to',cuisine:'Chinese'}));
  assert.equal(strict.cap,259.99);
  assert.deepEqual(strict.choices.map(d=>d.total),[240]);
  const narrow=await say('Show more dinner ideas',search({price:250,comparison:'up to',max_eta_minutes:25}));
  assert.equal(narrow.cap,250);
  const again=await say('Show me other meals',search({price:350,comparison:'under',max_eta_minutes:90}));
  assert.equal(again.etaLimit,25);
  assert.equal(again.cap,250);
  const joined=await say('Suggest a light supper',search({words:['palak','bowl','idli']}));
  assert.deepEqual(joined.choices.map(c=>c.name),['Palak Bowl']);
  assert.equal(joined.cart.total,0);
});

test('label checks never become additions in rules mode',async t=>{
  const h=await harness({synthetic:true});
  t.after(h.cleanup);
  await h.web.say('Show meals');
  const result=await h.web.say('Show the first dish label');
  assert.equal(result.cart.total,0);
  assert.equal((await h.effects()).edits,0);
});

test('temporary egg diet and saved profile restrictions apply even to direct selections',async t=>{
  const {port,say,db}=await setup(t);
  const user=new WebClient(port);
  await user.signup({diet:'nonveg'});
  await db.query("UPDATE dishes SET veg_type=CASE WHEN id='A' THEN 'nonveg' ELSE 'egg' END");
  const diet={name:'change_limit',args:{operation:'diet',diet:'eggetarian'}};
  const selected=await say('I eat eggs but no meat',diet,{},user);
  assert.equal(selected.diet,'eggetarian');
  const results=await say('Suggest dinner',search(),{},user);
  assert.deepEqual(results.choices.map(x=>x.diet),['egg']);
  const bad=await say('Add it',edit('add',{option:'S1'}),{openDishId:'A'},user);
  assert.equal(bad.cart.total,0);
  const veg=await say('Eggs are okay for this meal',diet);
  assert.equal(veg.diet,'veg');
  assert.match(veg.message!,/My limits/);
});

test('bad requests can recover one tool envelope without guessing, executing prose or accepting two actions',()=>{
  const expected=dish('price',{quantity:3,label:'S2'});
  const args={question:'price',quantity:'3',label:'S2',allergen:'',restaurant:null};
  const fn={name:'check_dish',arguments:JSON.stringify(args)};
  for(const raw of [
    JSON.stringify({tool_calls:[{function:fn}]}),
    '<function=check_dish>'+fn.arguments+'</function>',
    'functions.check_dish('+fn.arguments+')',
    JSON.stringify({name:'functions.check_dish',parameters:args}),
  ])assert.deepEqual(decode(raw),expected);
  for(const raw of ['No dairy, go ahead.',JSON.stringify([fn,fn]),'{wrong}',JSON.stringify({function:'unknown'})]){
    assert.equal(decode(raw),undefined);
  }
});

test('a matching kitchen on a dish check is harmless and a fallback can name a dish without adding',async t=>{
  const {say,requests}=await setup(t);
  const none=await say('More about idli',{name:'ask_question',args:{topic:'clarify'}});
  assert.match(none.message!,/idli.*\?/i);
  await say('Find a meal');
  await say('Which would suit a cold evening?',{name:'ask_question',args:{topic:'clarify'}});
  const kitchen=JSON.parse(requests.at(-1)!.intent).screen.S1[5];
  const result=await say('Is the first one worth it?',dish('price',{label:'S1',restaurant:kitchen}));
  assert.match(result.message!,/Palak Bowl.*₹240/);
  assert.equal(result.cart.total,0);
});

test('diet and allergen information come together for a diet classification',async t=>{
  const {say}=await setup(t);
  await say('What can I eat tonight?');
  const answer=await say('Tell me what the top item is labelled',dish('diet',{label:'S1'}));
  assert.equal(answer.message,'Palak Bowl is vegetarian. Its label lists dairy, but not every ingredient.');
  assert.equal(answer.cart.total,0);
});
test('unsupported quantities are ignored and explicit quantities are respected',async t=>{
  const {say}=await setup(t);
  const meal=await say('Find lunch under 275 within 25 minutes',search({quantity:3,price:275,max_eta_minutes:25}));
  assert.deepEqual(meal.choices.map(c=>c.total),[240,270]);
  const two=await say('Show two portions of palak',search({quantity:2,words:['palak']}));
  assert.ok(!two.choices.length);
  assert.equal(two.cart.total,0);
});
test('dish rating wins before pagination and when merging two searches',async t=>{
  const {say,db}=await setup(t);
  await db.query("INSERT INTO dishes SELECT 'x'||i,restaurant_id,'Snack '||i,veg_type,jain_friendly,spice_level,allergens,9900,prep_minutes,4.1 FROM dishes CROSS JOIN generate_series(1,8) i WHERE id='A'");
  await db.query("UPDATE dishes SET rating=4.9 WHERE id='A'");
  const page=await say('Pick something nice for dinner');
  assert.equal(page.choices.length,6);
  assert.equal(page.choices[0]?.name,'Steamed Idli');
  const joined=await say('A light snack please',search({words:['snack','idli']}));
  assert.equal(joined.choices[0]?.name,'Steamed Idli');
  assert.equal(joined.cart.total,0);
});
test('a citywide search clears a previous menu even if the planner repeats the kitchen',async t=>{
  const {say,db}=await setup(t);
  await db.query("INSERT INTO restaurants SELECT 'other','Other Kitchen',city,cuisine,lat,lng,rating,open_hours,is_open,price_band FROM restaurants WHERE id='unit'");
  await db.query("INSERT INTO dishes SELECT 'D','other','Soup',veg_type,jain_friendly,spice_level,allergens,12000,prep_minutes,4.9 FROM dishes WHERE id='A'");
  const menu=await say('Browse Kitchen',{name:'get_menu',args:{restaurant:'Kitchen'}});
  assert.equal(menu.choices.length,2);
  const all=await say('Suggestions from any kitchen please',search({restaurant:'Kitchen'}));
  assert.equal(all.choices.length,3);
  assert.equal(all.choices[0]?.name,'Soup');
});
