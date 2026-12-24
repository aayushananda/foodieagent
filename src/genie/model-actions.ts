import { searchInput, type Edit, type SearchInput } from '../contract.ts';
import { allergen } from '../catalog.ts';
import { Problem } from '../errors.ts';
import { normalizeAllergens } from '../profile.ts';
import { actionPolicy, consents } from './actions.ts';
import { hinglish } from './language.ts';
import { cuisines } from './label-plan.ts';
import { cancelling, publicOrder, track } from './orders.ts';
import { dishesIn, dishWords, tasteIn, type Question } from './read.ts';
import { binding, cap, parseIntent } from './intent.ts';
import type { Gateway } from './client.ts';
import { note } from './metrics.ts';
import { short } from '../why.ts';
import type { Call, Facts } from './planner.ts';
import type { Pending, State } from './store.ts';

const money = (n: number) => '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
function invalid(code: string): never { throw new Problem(code, 'Clarify the requested action.'); }
const lower = (s: string) => s.toLowerCase().trim();
const norm = (s: string) => lower(s).replace(/[^\p{L}\p{N}]+/gu,' ').trim();
function choose<T>(rows: T[], index: number | undefined, code: string) {
  const item = index ? rows[index - 1] : rows.length === 1 ? rows[0] : undefined;
  if (!item) invalid(code);
  return item;
}
// A position supplied by the model is not evidence of which option a customer
// meant. Bind changes to an unambiguous name, ordinal, or the only visible item.
function position(text: string, count: number) {
  const indices = new Set<number>();
  const patterns = [/\b(?:first|1st|pehl[aie]|pahl[aie])\b/i, /\b(?:second|2nd|doosr[aie]|dusr[aie])\b/i,
    /\b(?:third|3rd|teesr[aie])\b/i, /\b(?:fourth|4th|chauth[aie])\b/i,
    /\b(?:fifth|5th|paanchv[aie])\b/i, /\b(?:sixth|6th|chhath[aie])\b/i];
  patterns.forEach((p,i) => { if (p.test(text)) indices.add(i + 1); });
  if (/\b(?:last|latest|newest|aakhri)\b/i.test(text)) indices.add(count);
  for (const m of text.matchAll(/(?:\b(?:option|line|choice|order|number|item)\s*#?\s*|#)(\d+)\b/gi)) indices.add(Number(m[1]));
  if (indices.size > 1) invalid('AMBIGUOUS_TARGET');
  return [...indices][0];
}
function refers(text: string, names: string[]) {
  const words = new Set(norm(text).split(' '));
  return names.some(name => norm(name).split(' ').some(w => w.length > 2 && words.has(w)));
}
// Prefer an explicitly named dish over partial word overlap. If two complete
// names occur, both candidates remain and the caller must disambiguate.
function mentioned<T>(rows: T[], text: string, names: (row: T) => string[]) {
  const phrase = ' ' + norm(text) + ' ';
  const exact = rows.filter(row => names(row).some(name => phrase.includes(' ' + norm(name) + ' ')));
  return exact.length ? exact : rows.filter(row => refers(text, names(row)));
}
function dishReference<T extends { dish_name: string }>(rows: T[], index: number | undefined, text: string, focus?:number) {
  const ordinal = position(text, rows.length);
  const named = mentioned(rows,text,row => [row.dish_name]);
  if (ordinal && index && index !== ordinal) invalid('WRONG_DISH');
  if (!ordinal && !named.length && focus && /\b(it|this|that|ye|isko|yeh|ise|issi)\b/i.test(text)){
    if(index && index!==focus)invalid('WRONG_DISH');
    return choose(rows,focus,'WHICH_DISH');
  }
  if (!ordinal && rows.length > 1 && named.length !== 1) invalid('WHICH_DISH');
  const row = choose(rows, ordinal ?? index ?? (named[0] ? rows.indexOf(named[0]) + 1 : undefined), 'WHICH_DISH');
  if (named.length && !named.includes(row)) invalid('WRONG_DISH');
  return row;
}
function checkEdit(text: string, operation: NonNullable<Edit['operation']>) {
  const changes = {
    add: /\b(?:add|put|take|choose|pick|include|want|select|jod\w*|daal\w*|lena|lelo)\b/i,
    replace: /\b(?:swap|switch|change|replace|instead|exchange|badal\w*|jagah)\b/i,
    set: /\b(?:make|change|set|increase|decrease|reduce|double|triple|update|quantity|portions?|plates?|kar do|karo|badal\w*)\b/i,
    remove: /\b(?:remove|delete|drop|empty|clear|take out|hata\w*|nikaal\w*)\b/i,
  };
  const selection=operation==='add' && /^(?:the )?(?:first|second|third|fourth|fifth|sixth|\d(?:st|nd|rd|th))(?: one| dish| option)?[.!]?$/i.test(text.trim());
  if ((!changes[operation].test(text) && !selection) || /[?？]|\b(if|unless|stop|wait|no|not|don['’]t|never|nahi|mat|agar|kya|price|cost|how much|allergic|allergy|restriction|limit|approve|confirm|cancel)\b/i.test(text)) invalid('EDIT_NOT_CLEAR');
}
function hasNumber(text: string, n: number) {
  return !!text.replaceAll(',','').match(/\d+(?:\.\d+)?/g)?.some(value => Number(value) === n);
}

function namedKitchen(f: Facts, requested: string, forDish = false) {
  const same = /^(?:same|there|previous)$/i.test(requested);
  if (same && !f.previous.lastKitchen) return;
  const matches = f.catalog.kitchens.filter(k => same ? k.restaurant_id === f.previous.lastKitchen :
    norm(k.restaurant_name) === norm(requested));
  if (matches.length !== 1) invalid('WHICH_KITCHEN');
  const reference = matches[0]!.restaurant_id === f.previous.lastKitchen &&
    /\b(there|that|same|us|wahi|wahin|usi|udhar)\b/i.test(f.text);
  if (!forDish && !reference && (same || !norm(f.text).includes(norm(requested)))) invalid('UNREFERENCED_KITCHEN');
  return matches[0]!;
}

const clock = (time: string) => { const [h, m] = time.split(':').map(Number) as [number, number]; return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`; };
/** When a kitchen opens, or the first one in the city. */
export function opening(f: Pick<Facts, 'catalog' | 'user'>, hi: boolean, kitchen?: Facts['catalog']['kitchens'][number], tomorrow = false) {
  const pick = (en: string, hindi: string) => hi ? hindi : en;
  if (kitchen && !kitchen.enabled) return pick(`${kitchen.restaurant_name} isn't taking orders, and I don't know when it will.`, `${kitchen.restaurant_name} abhi order nahi le raha, aur kab lega yeh pata nahi.`);
  const enabled = f.catalog.kitchens.filter(k => k.enabled);
  const times = enabled.map(k => k.open_hours.slice(0,5)).sort();
  const { city } = f.user;
  if (!times.length) return pick(`No kitchen in ${city} is taking orders right now.`, `${city} mein abhi koi kitchen order nahi le raha.`);
  const local = f.catalog.local_time.slice(-5);
  const start = kitchen?.open_hours.slice(0,5) ?? (tomorrow ? times[0]! : times.find(t => t > local) ?? times[0]!);
  const day = tomorrow || start <= local ? pick('tomorrow','kal') : pick('today','aaj');
  if (tomorrow) return pick(`${kitchen ? kitchen.restaurant_name : `The first kitchen in ${city}`} opens tomorrow at ${clock(start)}.`, `${kitchen ? kitchen.restaurant_name : `${city} mein pehla kitchen`} kal ${clock(start)} par khulega.`);
  if (kitchen?.is_open) return pick(`${kitchen.restaurant_name} is open now, until ${clock(kitchen.open_hours.slice(6))}.`, `${kitchen.restaurant_name} abhi khula hai, ${clock(kitchen.open_hours.slice(6))} tak.`);
  if (!kitchen) {
    const open = enabled.filter(k => k.is_open).length;
    if (open) return pick(`${open} kitchens in ${city} are open now. What would you like to eat?`, `${city} mein abhi ${open} kitchens khule hain. Kya khana hai?`);
  }
  return kitchen ? pick(`${kitchen.restaurant_name} is closed right now. It opens ${day} at ${clock(start)}.`, `${kitchen.restaurant_name} abhi band hai. ${day} ${clock(start)} par khulega.`)
    : pick(`Every kitchen in ${city} is closed right now. The first one opens ${day} at ${clock(start)}.`, `${city} mein abhi sab kitchens band hain. Pehla ${day} ${clock(start)} par khulega.`);
}

type Handlers = {
  save: () => Promise<void>;
  find: (search: SearchInput, words?:string[]) => Promise<string>;
  review: () => Promise<string>;
  edit: (args: Edit) => Promise<string>;
  place: (pending: Extract<Pending,{quote: unknown}>) => Promise<string>;
  eggs: (only: boolean) => Promise<string> | string;
  /** Answers from the label. `option` is only a hint, for words that name no dish. */
  tell: (question: Question, option?: number) => Promise<string>;
};
const questions = {
  dish: ['Which dish do you mean? You can say its name, or “the second one”.', 'Kaunsi dish? Naam bolein, ya “doosra wala”.'],
  order: ['Which order do you mean?', 'Kaunsa order?'],
  quantity: ['How many would you like?', 'Kitni plates chahiye?'],
  preferences: ['What are you in the mood for? You can name a dish, a price or a time.', 'Kya khane ka mann hai? Dish, daam ya time batayein.'],
  approval: ['Would you like to see the total and order?', 'Total dekh kar order karna hai?'],
} as const;
const replies = {
  capabilities: ['Hi! Tell me what you feel like eating. I can find dishes, read their labels, and order and track them for you.',
    'Namaste! Kya khana hai? Main dishes dhoondta hoon, label padhta hoon, aur order aur track bhi karta hoon.'],
  decline: ['Okay, nothing has changed.', 'Theek hai, kuch nahi badla.'],
  thanks: ['You’re welcome. Enjoy your food.', 'Khushi hui. Khaane ka mazaa lijiye.'],
} as const;

// A model selects a response type, never free-form facts. Prices, names, times
// and statuses are interpolated only from the authenticated tool projections.
export async function execute(call: Call, f: Facts, next: State, api: Gateway, ops: Handlers) {
  const { cart, choices, pending, previous, orders, user, filters, text } = f;
  const hi = f.hi ?? hinglish(text);
  const pick = (en: string, hindi: string) => hi ? hindi : en;
  const question = (key: keyof typeof questions) => questions[key][hi ? 1 : 0];
  const rules = actionPolicy(text, previous);
  const ceiling = (user.budget_paise ?? Infinity) / 100;
  const savedLimit = () => pick(`Your saved cap is ${money(ceiling)}. You can raise it in My limits.`, `Aapka saved cap ${money(ceiling)} hai. My limits mein badha sakte hain.`);
  switch (call.name) {
    case 'ask_question': return call.args.topic==='clarify'?followUp(f):question(call.args.topic);
    case 'reply': return replies[call.args.topic][hi ? 1 : 0];
    case 'change_limit': {
      const { operation, inr, allergen: label } = call.args;
      if (operation === 'diet') {
        const { diet } = call.args;
        if(!diet)invalid('CHECK_DIET');
        if(diet==='eggetarian'){
          if((filters.veg_only||filters.jain_only) && !/\b(egg\w*|and[ae])\b/i.test(text))invalid('CHECK_DIET');
          return ops.eggs(true);
        }
        filters[diet==='jain'?'jain_only':'veg_only']=true;
        return ops.find(filters);
      }
      if (operation === 'budget') {
        if (inr === undefined || !hasNumber(text, inr)) invalid('CHECK_BUDGET');
        if (inr > ceiling) return savedLimit();
        searchInput.parse({ max_price_inr: inr });
        filters.max_price_inr = inr;
        delete filters.under_inr;
        return ops.find(filters);
      }
      note({ kind: 'allergy' });
      const target = label && normalizeAllergens([label])[0];
      if (!target || !allergen.safeParse(target).success || !rules.labels.includes(target)) invalid('CHECK_LABEL');
      const name = target.replaceAll('_', ' ');
      if (operation === 'exclude') {
        filters.exclude_allergens = normalizeAllergens([...(filters.exclude_allergens ?? []), target]);
        const found = await ops.find(filters);
        return rules.declared || found.includes(name) ? found : pick(`I'll leave out ${name}. `, `${name} wali dishes nahi dikhaunga. `) + found;
      }
      if (user.allergens.includes(target)) return pick(`You avoid ${name} in My limits, so I keep it out. You can change that there.`,
        `My limits mein ${name} avoid karna likha hai, isliye nahi dikhaunga. Wahan badal sakte hain.`);
      if (!previous.filters?.exclude_allergens?.includes(target)) invalid('NOT_EXCLUDED');
      if (rules.changed || !/\b(remove|lift|allow|fine|okay|ok|back|resume|again|no longer|not allergic|can eat|hata|hatao|nahi|sakta|sakti)\b/i.test(text)) invalid('CHECK_EXCLUSION');
      next.pending = { kind: 'lift', labels: [target] };
      return pick(`Shall I stop leaving out ${name}?`, `${name} wali dishes bhi dikhaun?`);
    }
    case 'search_restaurants': {
      const { lang, restaurant, words, diet, ...args } = call.args;
      // Counts describe portions. Neither the request's price nor its ETA
      // authorizes multiplying each dish, even if a planner copies a digit.
      if (f.labelled) {
        const count = parseIntent(text,{}).filters.quantity;
        if (count !== undefined) args.quantity=count;
        else if (args.quantity && args.quantity>1) {
          const words = ['','one','two','three','four','five','six','seven','eight','nine','ten'];
          const hindi = ['','ek','do','teen','chaar','paanch','chhe','saat','aath','nau','das'];
          const clean=text.toLowerCase().replace(/(?:₹|rs\.?|inr)\s*\d+(?:[.,]\d+)*/g,'')
            .replace(/\b\d+(?:\.\d+)?\s*(?:min\w*|hours?|rupees?|rs|rupaye|tak|se kam)\b/g,'');
          const units=clean.split(/[^\p{L}\p{N}]+/u);
          const n=args.quantity;
          if (!units.includes(String(n)) && !(words[n] && units.includes(words[n]!)) &&
              !(hindi[n] && clean.includes(hindi[n]+' '))) delete args.quantity;
        }
      }
      const proposed = searchInput.parse(args);
      if(proposed.cuisine){
        proposed.cuisine=cuisines.find(c=>norm(c)===norm(proposed.cuisine!) && (' '+norm(text)+' ').includes(' '+norm(c)+' '));
        if(!proposed.cuisine)delete proposed.cuisine;
      }
      // Sweet, spicy and mild are the customer's own words. A model can leave them out or make them up.
      const taste=tasteIn(text);
      if(taste==='sweet')proposed.cuisine='Desserts';
      else if(taste){
        delete proposed.min_spice; delete proposed.max_spice;
        if(taste==='spicy')proposed.min_spice=3;
        else proposed.max_spice=2;
      }
      if(diet==='eggetarian'){
        if((filters.veg_only||filters.jain_only) && !/\b(egg\w*|and[ae])\b/i.test(text))invalid('CHECK_DIET');
        const issue=await ops.eggs(true);
        if(!next.eggOnly)return issue;
      }else if(diet)filters[diet==='jain'?'jain_only':'veg_only']=true;
      if(f.labelled) {
        const requested=parseIntent(text,{}).filters;
        // Preserve explicit price and ETA from this turn if omitted by the model.
        if(requested.under_inr!==undefined || requested.max_price_inr!==undefined){
          const upper=cap(ceiling,requested);
          if(cap(Infinity,proposed)>upper){
            delete proposed.under_inr; delete proposed.max_price_inr;
            if(requested.under_inr!==undefined)proposed.under_inr=requested.under_inr;
            else proposed.max_price_inr=requested.max_price_inr;
          }
        }
        if(requested.max_eta_minutes!==undefined)proposed.max_eta_minutes=Math.min(requested.max_eta_minutes,proposed.max_eta_minutes??Infinity);
      }
      const explicit = text.match(/\b(?:budget|spending cap|limit)\s*(?:(?:is|of|to|at|equals|hai)\s*)?(?:₹|rs\.?|inr)?\s*([\d,]+(?:\.\d+)?)/i);
      const stated = explicit && Number(explicit[1]!.replaceAll(',',''));
      const explainCap=stated!==null && stated>ceiling;
      if (stated !== null && Math.min(proposed.max_price_inr ?? Infinity, proposed.under_inr ?? Infinity) > stated) {
        if(!f.labelled&&!explainCap)invalid('MISSING_BUDGET');
        proposed.max_price_inr=stated;
      }
      // Intersect caps in paise. A narrower proposal is harmless and a looser
      // one cannot discard a saved or in-chat limit, even across strict bounds.
      if (cap(Infinity, proposed) > cap(ceiling, filters)) {
        delete proposed.max_price_inr;
        delete proposed.under_inr;
      }
      if (proposed.max_eta_minutes !== undefined && filters.max_eta_minutes !== undefined) {
        proposed.max_eta_minutes = Math.min(filters.max_eta_minutes, proposed.max_eta_minutes);
      }
      if (filters.veg_only) proposed.veg_only = true;
      if (filters.jain_only) proposed.jain_only = true;
      const any=/\b(any|all|kisi bhi|sabhi)\s+(?:kitchens?|restaurants?|places?)\b/i.test(text);
      const kitchen = restaurant && !any ? namedKitchen(f, restaurant) : undefined;
      if(any)delete next.lastKitchen;
      if (kitchen) {
        next.lastKitchen = kitchen.restaurant_id;
        if (!kitchen.is_open) return opening(f, hi, kitchen);
        proposed.restaurant_id = kitchen.restaurant_id;
      }
      // A new wish takes the place of the old one. The limits stay.
      for (const key of ['restaurant_id','query','cuisine','quantity','min_spice','max_spice'] as const) delete filters[key];
      if (proposed.max_price_inr !== undefined) delete filters.under_inr;
      if (proposed.under_inr !== undefined) delete filters.max_price_inr;
      Object.assign(filters, proposed);
      const named=dishesIn(text);
      // Two dishes that they want together have to come from one kitchen.
      next.parts = named.dishes.length>1 && !named.either ? named.dishes.slice(0,3) : undefined;
      if (next.parts) delete filters.query;
      // The dish in the customer's own words counts, not a word that a model made of it.
      const own=named.dishes.map(dish=>dish.name);
      const wanted=own.length ? own : [...(words??[]),...(filters.query?[filters.query]:[])].map(word=>dishWords(word)).filter(word=>word && !tasteIn(word));
      if (!next.parts && wanted.length===1 && own.length) filters.query=wanted[0];
      else delete filters.query;
      const result=await ops.find(filters, next.parts || filters.query ? [] : [...new Set(wanted)].slice(0,3));
      if (!explainCap) return result;
      return next.choices?.length ? pick(`Your saved cap is ${money(ceiling)}, so I looked up to that. `, `Aapka saved cap ${money(ceiling)} hai, isliye wahin tak dekha. `)+result
        : result+pick(' You can raise your cap in My limits.', ' Cap aap My limits mein badha sakte hain.');
    }
    case 'get_menu': {
      const { restaurant, topic, option, quantity=1 } = call.args;
      const kitchen = restaurant ? namedKitchen(f, restaurant, topic !== 'menu' && topic !== 'hours' && topic !== 'tomorrow') : undefined;
      if (kitchen && norm(text).includes(norm(kitchen.restaurant_name))) next.lastKitchen = kitchen.restaurant_id;
      if (topic === 'hours' || topic === 'tomorrow') return opening(f, hi, kitchen, topic === 'tomorrow');
      if (topic === 'menu') {
        if (!kitchen) invalid('WHICH_KITCHEN');
        const menu = await api.call('get_menu', { restaurant_id: kitchen.restaurant_id }, { bound: binding(cart) });
        if (!menu.is_open) return opening(f, hi, kitchen);
        return ops.find({ ...filters, restaurant_id: kitchen.restaurant_id });
      }
      if(quantity>99)invalid('CHECK_QUANTITY');
      // Which dish they mean comes from their own words, and the answer from its label. The model only noticed the question.
      return ops.tell({ topic: topic==='labels'?'label':topic, labels: rules.labels, quantity: quantity>1?quantity:undefined }, option);
    }
    case 'view_cart': {
      const line = call.args.line && cart.lines[call.args.line-1];
      if (call.args.line && !line) invalid('WHICH_LINE');
      const price = line ? line.total_inr : cart.total_inr;
      if (!cart.lines.length) return pick('Your order is empty. What would you like to eat?', 'Aapka order khaali hai. Kya khana hai?');
      return pick(`${line ? short(line.dish_name) : 'Your order'} comes to ${money(price)}.`, `${line ? short(line.dish_name) : 'Aapke order'} ka total ${money(price)} hai.`);
    }
    case 'add_to_cart': {
      const { operation, option, quantity, line } = call.args;
      if (/\b(?:labels?|ingredients?|allergens?|contains?|includes)\b/i.test(text)) invalid('EDIT_NOT_CLEAR');
      checkEdit(text, operation);
      if (quantity && quantity > 99) invalid('CHECK_QUANTITY');
      if (operation === 'remove' && (option || quantity)) invalid('INVALID_EDIT');
      if (operation === 'add' && line) invalid('INVALID_EDIT');
      const edit: Edit = { operation };
      if (operation !== 'add') {
        const target = operation === 'replace' && cart.lines.length === 1 ? choose(cart.lines,line,'WHICH_LINE') :
          dishReference(cart.lines, line, text);
        edit.line_id = target.line_id;
      }
      if (operation === 'set' && (!quantity || option)) invalid('CHECK_QUANTITY');
      if (operation === 'add' || operation === 'replace') {
        const selected = dishReference(choices, option, text, f.openIndex);
        if (selected.items) invalid('WHICH_DISH');
        edit.dish_id = selected.dish_id;
        edit.quantity = quantity ?? selected.quantity;
      } else if (operation === 'set') edit.quantity = quantity;
      // A model cannot multiply an order by silently changing a stated count.
      if (edit.quantity) {
        const target = cart.lines.find(l => l.line_id === edit.line_id);
        const unit = text.match(/\b(\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:plates?|portions?|servings?|pieces?)\b/i)?.[1];
        const count = unit && (Number(unit) || ['','one','two','three','four','five','six','seven','eight','nine','ten'].indexOf(lower(unit)));
        if (count && count !== edit.quantity) invalid('CHECK_QUANTITY');
        if (target && operation === 'set' && /\bdouble\b/i.test(text) && edit.quantity !== target.quantity * 2) invalid('CHECK_QUANTITY');
        if (operation === 'add' && !count && edit.quantity !== choices.find(c => c.dish_id === edit.dish_id)?.quantity &&
          !hasNumber(text,edit.quantity) && !/\b(two|three|four|five|six|seven|eight|nine|ten|double|triple|teen|chaar)\b/i.test(text)) invalid('CHECK_QUANTITY');
      }
      return ops.edit(edit);
    }
    case 'preview_order': return ops.review();
    case 'place_order': {
      if (!pending || !('quote' in pending) || !consents(text) || rules.changed) invalid('NEED_CLEAR_APPROVAL');
      return ops.place(pending);
    }
    case 'track_order':
    case 'cancel_order': {
      const cancel = call.name === 'cancel_order';
      note({ kind: cancel ? 'cancel' : 'track' });
      const { order } = call.args;
      const receipts = orders.map(publicOrder);
      const ordinal = position(text, orders.length);
      // The model may point at one order. Its number counts only when the customer's words don't say otherwise.
      if (order && ordinal && order !== ordinal) invalid('WRONG_ORDER');
      if (cancel) {
        if (!/\b(cancel|stop|radd|rok\w*)\b/i.test(text) || /\b(don['’]t|not|no|nahi|mat)\b/i.test(text)) invalid('CHECK_CANCELLATION');
        const { says, order: chosen } = cancelling(receipts, lower(text), hi, cart.lines.length > 0);
        if (chosen) next.pending = { kind: 'cancel', order: chosen };
        return says;
      }
      return track(receipts, lower(text), hi);
    }
  }
}

// Use only names returned by tools when asking about a referent.
export function followUp(f:Facts) {
  const hi=f.hi??false;
  const visible=[...new Map([...f.choices,...f.cart.lines].map(d=>[d.dish_id,d])).values()];
  const named=mentioned(visible,f.text,x=>[x.dish_name]);
  let selected = named.length===1?named[0]:undefined;
  if(!selected && named.length<2){
    try {const i=position(f.text,f.choices.length)??f.openIndex;if(i)selected=f.choices[i-1];}
    catch { /* conflicting references need a choice */ }
  }
  const pick=(en:string,hindi:string)=>hi?hindi:en;
  if(selected)return pick(`Would you like to know more about ${short(selected.dish_name)}, or shall I add it?`,`${short(selected.dish_name)} ke baare mein bataun, ya order mein add karun?`);
  const dish=parseIntent(f.text,{}).name;
  if(dish)return pick(`Shall I show you ${dish}?`,`${dish} dikhaun?`);
  const kitchen=f.catalog.kitchens.find(k=>norm(f.text).includes(norm(k.restaurant_name)));
  if(kitchen)return pick(`Would you like to see what ${kitchen.restaurant_name} has?`,`${kitchen.restaurant_name} ka menu dikhaun?`);
  const labels=actionPolicy(f.text,f.previous).labels;
  if(labels.length)return pick(`Which dish should I check for ${labels.join(' and ').replaceAll('_',' ')}?`,`${labels.join(' aur ').replaceAll('_',' ')} ke liye kaunsi dish dekhun?`);
  if(/\b(order|delivery|track|cancel)\b/i.test(f.text))return pick('Which order do you mean?','Kaunsa order?');
  if(/\b(open|hours|breakfast|tomorrow|khul\w*)\b/i.test(f.text))return opening(f,hi);
  return pick('Which dish should I look for? You can also name a price or a time.','Kaunsi dish dhoondhun? Daam ya time bhi bata sakte hain.');
}
