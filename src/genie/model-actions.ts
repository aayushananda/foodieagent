import { searchInput, type Edit, type SearchInput } from '../contract.ts';
import { allergen } from '../catalog.ts';
import { Problem } from '../errors.ts';
import { listedAllergens } from '../policy.ts';
import { normalizeAllergens } from '../profile.ts';
import { actionPolicy, consents } from './actions.ts';
import { hinglish } from './language.ts';
import { cuisines } from './label-plan.ts';
import { binding, cap, parseIntent } from './intent.ts';
import type { Gateway } from './client.ts';
import { note } from './metrics.ts';
import type { Call, Facts } from './planner.ts';
import type { Pending, State } from './store.ts';

const money = (n: number) => '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
function invalid(code: string): never { throw new Problem(code, 'Clarify the requested action.'); }
const lower = (s: string) => s.toLowerCase().trim();
const norm = (s: string) => lower(s).replace(/[^\p{L}\p{N}]+/gu,' ').trim();
export { hinglish };
export const clarify = (hi: boolean) => hi ? 'Aap kya karna chahenge?' : 'What would you like me to do?';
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

export function opening(f: Facts, hi: boolean, kitchen?: Facts['catalog']['kitchens'][number], tomorrow = false) {
  const pick = (en: string, hindi: string) => hi ? hindi : en;
  if (kitchen && !kitchen.enabled) return pick(kitchen.restaurant_name + ' is unavailable. No opening is confirmed.',
    kitchen.restaurant_name + ' band hai. Agla time confirm nahi hai.');
  const enabled = f.catalog.kitchens.filter(k => k.enabled);
  const times = enabled.map(k => k.open_hours.slice(0,5)).sort();
  if (!times.length) return pick('No kitchens are available. There is no confirmed opening time.',
    'Koi kitchen available nahi hai. Opening time confirm nahi hai.');
  const local = f.catalog.local_time.slice(-5);
  const next = times.find(t => t > local);
  const name = kitchen?.restaurant_name ?? f.user.city;
  const start = kitchen?.open_hours.slice(0,5) ?? (tomorrow ? times[0]! : next ?? times[0]!);
  const day = tomorrow || start <= local ? pick('tomorrow','kal') : pick('today','aaj');
  if (tomorrow) return pick((kitchen ? name : 'The first kitchen in ' + name) + ' opens tomorrow at ' + start + ' IST.',
    name + (kitchen ? '' : ' mein pehla kitchen') + ' kal ' + start + ' baje khulega.');
  if (kitchen?.is_open) return pick(name + ' is open now. Its hours are ' + kitchen.open_hours + ' IST.',
    name + ' abhi khula hai. Timing ' + kitchen.open_hours + ' IST hai.');
  if (!kitchen && enabled.some(k => k.is_open)) return pick('Kitchens are open. The first opening today was ' + times[0] + ' IST.',
    'Kitchens khule hain. Pehla kitchen ' + times[0] + ' baje khula.');
  return kitchen ? pick(name + ' is closed now. It opens ' + day + ' at ' + start + ' IST.',
    name + ' abhi band hai. ' + day + ' ' + start + ' baje khulega.') :
    pick('No kitchens are open in ' + name + '. The first opens ' + day + ' at ' + start + ' IST.',
      name + ' mein sab band hain. Pehla kitchen ' + day + ' ' + start + ' baje khulega.');
}

type Handlers = {
  save: () => Promise<void>;
  find: (search: SearchInput, words?:string[]) => Promise<string>;
  review: () => Promise<string>;
  edit: (args: Edit) => Promise<string>;
  place: (pending: Extract<Pending,{quote: unknown}>) => Promise<string>;
};
const questions = {
  dish: ['Which dish do you mean?', 'Kaunsi dish chahiye?'],
  order: ['Which order do you mean?', 'Kaunsa order?'],
  quantity: ['How many portions would you like?', 'Kitni plates chahiye?'],
  preferences: ['What kind of food are you in the mood for?', 'Kya khane ka mann hai?'],
  approval: ['Would you like to review the basket?', 'Basket review karna hai?'],
  clarify: [clarify(false), clarify(true)],
} as const;
const replies = {
  capabilities: ['I can find meals and check prices or allergen labels. I can also edit your basket, review it and track orders.',
    'Main meals, prices aur allergy labels check kar sakta hoon. Basket edit, review aur order track bhi kar sakta hoon.'],
  decline: ['No changes made.', 'Koi badlav nahi kiya.'],
  thanks: ['Happy to help.', 'Khushi hui madad karke.'],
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
  const savedLimit = () => pick('Your saved budget is ' + money(ceiling) + '. Raise it in Preferences to spend more.',
    'Aapka saved budget ' + money(ceiling) + ' hai. Zyada ke liye Preferences mein badhayein.');
  const dietLimit=async (diet?:'veg'|'jain'|'eggetarian')=>{
    if(!diet)return;
    if(diet==='eggetarian'){
      if(user.diet==='veg'||user.diet==='jain'||filters.jain_only){
        return pick('Your current diet excludes eggs. Change your diet in Preferences first.',
          'Abhi aapki diet mein anda allowed nahi hai. Pehle Preferences mein diet badlein.');
      }
      if(filters.veg_only && !/\b(egg\w*|and[ae])\b/i.test(text))invalid('CHECK_DIET');
      delete filters.veg_only;
      next.eggOnly=true;
      await ops.save();
    }else if(diet==='jain')filters.jain_only=true;
    else filters.veg_only=true;
  };
  switch (call.name) {
    case 'ask_question': return call.args.topic==='clarify'?followUp(f):question(call.args.topic);
    case 'reply': return replies[call.args.topic][hi ? 1 : 0];
    case 'change_limit': {
      const { operation, inr, allergen: label } = call.args;
      if (operation === 'diet') {
        if(!call.args.diet)invalid('CHECK_DIET');
        const issue=await dietLimit(call.args.diet);
        if(issue)return issue;
        const label=call.args.diet==='eggetarian'?pick('vegetarian food and eggs','veg aur anda'):call.args.diet;
        next.choices=[];
        return pick('I’ll show only '+label+' within your other limits.', 'Baaki limits ke saath sirf '+label+' dikhaunga.');
      }
      if (operation === 'budget') {
        if (inr === undefined || !hasNumber(text, inr)) invalid('CHECK_BUDGET');
        if (inr > ceiling) return savedLimit();
        searchInput.parse({ max_price_inr: inr });
        filters.max_price_inr = inr;
        delete filters.under_inr;
        return pick('This order is capped at ' + money(inr) + '.', 'Is order ka budget ' + money(inr) + ' hai.');
      }
      note({ kind: 'allergy' });
      const target = label && normalizeAllergens([label])[0];
      if (!target || !allergen.safeParse(target).success || !rules.labels.includes(target)) invalid('CHECK_LABEL');
      if (operation === 'exclude') {
        filters.exclude_allergens = normalizeAllergens([...(filters.exclude_allergens ?? []), target]);
        return pick('I’ll exclude ' + target + ' in this chat.', 'Is chat mein ' + target + ' avoid karenge.');
      }
      if (user.allergens.includes(target)) return pick('Only Preferences can change your saved allergy.',
        'Saved allergy sirf Preferences mein badal sakte hain.');
      if (!previous.filters?.exclude_allergens?.includes(target)) invalid('NOT_EXCLUDED');
      if (rules.changed || !/\b(remove|lift|allow|fine|okay|ok|back|resume|again|no longer|not allergic|can eat|hata|hatao|nahi|sakta|sakti)\b/i.test(text)) invalid('CHECK_EXCLUSION');
      next.pending = { kind: 'lift', labels: [target] };
      return pick('Stop excluding ' + target + ' in this chat? Reply yes to confirm.',
        'Is chat mein ' + target + ' ka restriction hataun? Haan bolkar confirm karein.');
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
      const issue=await dietLimit(diet);
      if(issue)return issue;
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
      if (!f.catalog.kitchens.some(k => k.is_open)) return opening(f, hi);
      delete filters.restaurant_id;
      delete filters.query;
      delete filters.cuisine;
      delete filters.quantity;
      if (proposed.max_price_inr !== undefined) delete filters.under_inr;
      if (proposed.under_inr !== undefined) delete filters.max_price_inr;
      if (proposed.min_spice !== undefined) delete filters.max_spice;
      if (proposed.max_spice !== undefined) delete filters.min_spice;
      Object.assign(filters, proposed);
      next.parts = undefined;
      const result=await ops.find(filters,words);
      return explainCap ? savedLimit()+' '+result : result;
    }
    case 'get_menu': {
      const { restaurant, dish, topic, option, line, quantity=1, allergen:asked } = call.args;
      const kitchen = restaurant ? namedKitchen(f, restaurant, topic !== 'menu' && topic !== 'hours' && topic !== 'tomorrow') : undefined;
      if (kitchen && norm(text).includes(norm(kitchen.restaurant_name))) next.lastKitchen = kitchen.restaurant_id;
      if (topic === 'hours' || topic === 'tomorrow') return opening(f, hi, kitchen, topic === 'tomorrow');
      if (topic === 'menu') {
        if (!kitchen) invalid('WHICH_KITCHEN');
        const menu = await api.call('get_menu', { restaurant_id: kitchen.restaurant_id }, { bound: binding(cart) });
        if (!menu.is_open) return opening(f, hi, kitchen);
        return ops.find({ ...filters, restaurant_id: kitchen.restaurant_id });
      }
      if(quantity>99 || (line&&option))invalid('CHECK_QUANTITY');
      // Read-only label questions can refer to the top of the displayed list.
      // This does not grant any permission to edit or order.
      const reference = text.replace(/\btop(?=\s+(?:item|dish|option|choice|one)\b)/gi, 'first');
      const ordinal = position(reference, choices.length);
      const focus=f.openIndex && /\b(it|this|that|ye|ise|isko)\b/i.test(text)?f.openIndex:undefined;
      const visible = [...new Map([...choices, ...cart.lines].map(row => [row.dish_id, row])).values()];
      const named = mentioned(visible,text,row => [row.dish_name]);
      const selected = line?dishReference(cart.lines,line,text):
        (option || ordinal || focus) ? dishReference(choices, option??focus, reference, f.openIndex) :
        named.length === 1 ? named[0] : !dish && visible.length === 1 ? visible[0] : undefined;
      if (dish && !selected && !(' ' + norm(text) + ' ').includes(' ' + norm(dish) + ' ')) invalid('WRONG_DISH');
      if (selected && dish && !norm(selected.dish_name).includes(norm(dish))) invalid('WRONG_DISH');
      let matches: { dish_name: string; price_inr: number; allergens: string[]; spice_level?:number; veg_type?:string; jain_friendly?:boolean; restaurant_id?:string }[] = [];
      if (selected) {
        const restaurant_id = 'restaurant_id' in selected ? selected.restaurant_id : cart.restaurant_id;
        if (!restaurant_id || (kitchen && kitchen.restaurant_id !== restaurant_id)) invalid('WHICH_KITCHEN');
        const menu = await api.call('get_menu', { restaurant_id }, { bound: binding(cart) });
        matches = menu.dishes.filter(d => d.dish_id === selected.dish_id)
          .map(d => ({ ...d, allergens: listedAllergens(d) }));
      } else if (dish) {
        const evidence = await api.call('search_restaurants', { query: dish, limit: 1,
          ...(kitchen && { restaurant_id: kitchen.restaurant_id }) }, { catalog: true, bound: binding(cart) });
        matches = evidence.catalog?.labels ?? [];
      }
      if (!matches.length) return question('dish');
      if (topic === 'price') {
        if (matches.length !== 1) return question('dish');
        const d = matches[0]!;
        const price=money(Math.round(d.price_inr*100)*quantity/100);
        if(quantity>1)return pick(quantity+' × '+d.dish_name+' costs '+price+'.',quantity+' × '+d.dish_name+' ka daam '+price+' hai.');
        return pick(d.dish_name + ' costs ' + price + ' per portion.',
          d.dish_name + ' ka daam ' + price + ' per plate hai.');
      }
      if(topic==='spice'||topic==='diet'){
        if(matches.length!==1)return question('dish');
        let item=matches[0]!;
        if(item.restaurant_id && item.spice_level===undefined){
          const menu=await api.call('get_menu',{restaurant_id:item.restaurant_id},{bound:binding(cart)});
          item=choose(menu.dishes.filter(d=>d.dish_name===item.dish_name),undefined,'WHICH_DISH');
        }
        if(item.spice_level===undefined||!item.veg_type)invalid('WHICH_DISH');
        if(topic==='spice')return pick(item.dish_name+' has spice level '+item.spice_level+'/5.',item.dish_name+' ka spice level '+item.spice_level+'/5 hai.');
        // A diet tag alone is not the complete food label. Include the
        // recorded allergens even when a label request is classified as diet.
        const allergens=item.allergens.join(', ') || pick('none recorded','koi listed nahi');
        const diet=item.veg_type+(item.jain_friendly?pick(' and Jain-friendly',' aur Jain-friendly'):'');
        return pick(item.dish_name+' is labelled '+diet+'. Allergens on the label — '+allergens+'.',
          item.dish_name+' ka label '+diet+' hai. Label par allergens — '+allergens+'.');
      }
      note({ kind: 'allergy' });
      const labels = matches[0]!.allergens;
      if (matches.some(d => d.allergens.join() !== labels.join())) return question('dish');
      const target = matches.length === 1 ? matches[0]!.dish_name : pick('Every matching dish','Har matching dish');
      const warning = labels.filter(label => [...user.allergens,...(filters.exclude_allergens ?? [])].includes(label));
      if(asked && !labels.length && !rules.labels.includes(normalizeAllergens([asked])[0]!))invalid('CHECK_LABEL');
      const listed = labels.join(', ') || pick('none recorded','koi listed nahi');
      const answer = pick(target + ' lists ' + listed + '.', target + ' ke label par ' + listed + ' hai.');
      if (matches.length > 1) return answer + ' ' + question('dish');
      return answer + ' ' + (warning.length ?
        pick('Excluded for ' + warning.join(', ') + '.', warning.join(', ') + ' ki wajah se excluded hai.') :
        pick('Cross-contact is unknown.', 'Cross-contact ka pata nahi hai.'));
    }
    case 'view_cart': {
      const line = call.args.line && cart.lines[call.args.line-1];
      if (call.args.line && !line) invalid('WHICH_LINE');
      const price = line ? line.total_inr : cart.total_inr;
      return pick((line ? line.dish_name : 'Your basket') + ' totals ' + money(price) + '.',
        (line ? line.dish_name : 'Basket') + ' ka total ' + money(price) + ' hai.');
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
      const { order, dish } = call.args;
      if (!orders.length) return pick('No orders found.', 'Koi order nahi mila.');
      const ordinal = position(text, orders.length);
      const named = mentioned(orders,text,o => o.lines.map(l => l.dish_name));
      const targets = named.length ? named : orders;
      const all = call.name === 'track_order' && call.args.all && /\b(?:all|both|har|sab|dono|orders)\b/i.test(text);
      if (dish && !targets.some(o => o.lines.some(l => norm(l.dish_name).includes(norm(dish))))) invalid('WRONG_ORDER');
      if (order && ordinal && order !== ordinal) invalid('WRONG_ORDER');
      if (order && (!orders[order-1] || !targets.includes(orders[order-1]!))) invalid('WHICH_ORDER');
      if (ordinal && (!orders[ordinal-1] || !targets.includes(orders[ordinal-1]!))) invalid('WHICH_ORDER');
      if (!all && targets.length > 1 && !ordinal) return question('order');
      const selected = ordinal ? [orders[ordinal-1]!] : targets;
      if (!selected.length) return question('order');
      if (cancel) {
        if (!/\b(cancel|stop|radd|rok\w*)\b/i.test(text) || /\b(don['’]t|not|no|nahi|mat)\b/i.test(text)) invalid('CHECK_CANCELLATION');
        const target = choose(selected, undefined, 'WHICH_ORDER');
        if (!target.can_cancel) return pick('This order cannot be cancelled.', 'Ye order cancel nahi ho sakta.');
        next.pending = { kind: 'cancel', order: target.order_id };
        return pick('Cancel ', 'Cancel karein — ') + target.lines.map(l => l.dish_name).join(' + ') + ' · ' + money(target.total_inr) + '?';
      }
      return selected.map(o => o.lines.map(l => l.dish_name).join(' + ') + ' — ' +
        o.status.replaceAll('_',' ').toLowerCase() + (hi ? ' hai' : '')).join(' · ') + '.';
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
  if(selected)return hi?selected.dish_name+' ka daam bataun ya basket mein daalun?':
    'Would you like the price of '+selected.dish_name+' or should I add it?';
  const dish=parseIntent(f.text,{}).name;
  if(dish)return hi?dish+' ka daam chahiye ya options dikhaun?':'Would you like a price or suggestions for '+dish+'?';
  const kitchen=f.catalog.kitchens.find(k=>norm(f.text).includes(norm(k.restaurant_name)));
  if(kitchen)return hi?kitchen.restaurant_name+' ka menu chahiye ya timing?':'Would you like the menu or hours for '+kitchen.restaurant_name+'?';
  const labels=actionPolicy(f.text,f.previous).labels;
  if(labels.length)return hi?labels.join(', ')+' ke liye kaunsi dish check karun?':'Which dish should I check for '+labels.join(', ')+'?';
  if(/\b(order|delivery|track|cancel)\b/i.test(f.text))return hi?'Kaunsa order check karun?':'Which order should I check?';
  if(/\b(open|hours|breakfast|tomorrow|khul\w*)\b/i.test(f.text))return hi?'Kis kitchen ki timing chahiye?':'Which kitchen’s hours should I check?';
  if(f.cart.lines.length)return hi?'Basket badalna hai ya review karna hai?':'Would you like to change your basket or review it?';
  return hi?'Kaunsi dish dhoondhun?':'Which dish should I look for?';
}
