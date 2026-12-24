import type { Cart, Edit, SearchInput } from '../contract.ts';
import { allergen } from '../catalog.ts';
import { Problem } from '../errors.ts';
import type { Principal } from '../profile.ts';
import { Gateway, type Progress, type Hooks } from './client.ts';
import { note } from './metrics.ts';
import { command, decide, redact, turnAllowance, type Facts } from './planner.ts';
import { screen, type Event } from './screen.ts';
import { language } from './language.ts';
import { followUp, execute, hinglish } from './model-actions.ts';
import { approval, actionPolicy, unverified } from './actions.ts';
import { answerLabels, blocked } from './labels.ts';
import { binding, cap, current, limits, parseIntent } from './intent.ts';
import { proposal, type Provider } from './provider.ts';
import { resolveRestaurant, suggestions } from './baskets.ts';
import { Conversations, stale, type Choice, type Session, type State, type Pending, type Write, type Result } from './store.ts';

const rupees = (amount: number) => '₹' + Number(amount.toFixed(2)).toLocaleString('en-IN');
const difference = (amount: number) => rupees(Math.abs(amount)) + (amount > 0 ? ' more' : ' less');
const terms = (cart: Cart) => rupees(cart.total_inr) + ' · ' + cart.eta_minutes + ' min';
const issues: Record<string, string> = {
  DIET_CONFLICT: 'That conflicts with your diet.', ALLERGEN_CONFLICT: 'That contains an excluded allergen.',
  MISSING_ALLERGEN_EVIDENCE: 'The catalog cannot verify that exclusion.',
  RESTAURANT_CLOSED: 'That kitchen is closed.', OUTSIDE_DELIVERY_CITY: 'That kitchen is outside your city.',
  ETA_EXCEEDED: 'That exceeds your delivery time limit.', MULTIPLE_RESTAURANTS: 'Only one kitchen can deliver this basket.',
  STALE_CART: 'Your cart or profile changed. Check it again.', STALE_PREVIEW: 'Your preview is out of date.',
  EXPIRED_CONFIRMATION: 'That preview expired. Request a new one.', TERMS_CHANGED: 'The terms changed. Review them again.',
  SPICE_CONFLICT: 'That does not meet your spice preference.', EMPTY_CART: 'Your basket is empty.',
  TOO_LATE_TO_CANCEL: 'Preparation already started. This order cannot be cancelled.',
  UNWANTED_ACTION: 'I blocked a suggestion that did not match your request.',
  PROVIDER_UNAVAILABLE: 'The model did not respond safely. Check your basket before continuing.',
  NOT_AUTHORIZED: 'That action is no longer authorized.', INVALID_EDIT: 'Choose a quantity between 1 and 99.',
};

const hindiIssues: Record<string,string> = {
  DIET_CONFLICT:'Yeh aapki diet se match nahi karta.',ALLERGEN_CONFLICT:'Ismein excluded allergen hai.',
  MISSING_ALLERGEN_EVIDENCE:'Is restriction ko catalogue se verify nahi kar saka.',
  RESTAURANT_CLOSED:'Kitchen band hai.',OUTSIDE_DELIVERY_CITY:'Yeh kitchen aapki city mein nahi hai.',
  ETA_EXCEEDED:'Delivery aapki time limit se baad mein hogi.',MULTIPLE_RESTAURANTS:'Basket mein ek hi kitchen ki dishes rakh sakte hain.',
  STALE_CART:'Basket ya profile badal gayi hai. Dobara check karein.',STALE_PREVIEW:'Review purana hai.',
  EXPIRED_CONFIRMATION:'Review expire ho gaya hai. Naya review maangein.',TERMS_CHANGED:'Details badal gayi hain. Dobara review karein.',
  SPICE_CONFLICT:'Spice level match nahi karta.',EMPTY_CART:'Basket khaali hai.',
  TOO_LATE_TO_CANCEL:'Taiyaari shuru ho gayi hai. Ab cancel nahi kar sakte.',
  UNWANTED_ACTION:'Suggestion aapki request se match nahi karta tha, isliye rok diya.',
  PROVIDER_UNAVAILABLE:'Genie ka jawab verify nahi hua. Basket check karein.',
  NOT_AUTHORIZED:'Is action ki permission nahi hai.',INVALID_EDIT:'1 se 99 ke beech quantity chunein.',
  INVALID_SCREEN:'Dishes ko refresh karein.',
};
issues.INVALID_SCREEN='Please refresh the dishes on screen.';

function addHistory(state: State, role: 'user' | 'genie', text: string) {
  state.history = [...(state.history ?? []), { role, text }].slice(-16);
}

// Return only display fields. No operation keys, cart handles, line UUIDs, private terms or grant state.
function visible(cart: Cart) {
  return {
    restaurant: cart.restaurant_name, total: cart.total_inr, eta: cart.eta_minutes,
    revision: cart.revision, issues: cart.issues, lines: cart.lines.map(line => ({
      name: line.dish_name, quantity: line.quantity, price: line.price_inr, total: line.total_inr,
    })),
  };
}
function publicOrder(order: Result<'track_order'>) {
  return { ...visible(order), id: order.order_id, status: order.status, placed: order.placed_at, canCancel: order.can_cancel };
}
type Receipt = ReturnType<typeof publicOrder>;
const active = (order: Receipt) => !['CANCELLED', 'DELIVERED'].includes(order.status);
async function receipts(api: Gateway, ids: string[] = []) {
  const orders: Receipt[] = [];
  for (const order_id of ids) orders.push(publicOrder(await api.call('track_order', { order_id })));
  return orders;
}

function statusReply(orders: Receipt[], text: string, name?: string, index?: number) {
  if (!orders.length) return 'You have no orders to track yet.';
  const live = orders.filter(active);
  const targets = live.length ? live : orders;
  const words = new Set(text.split(/[^a-z]+/));
  const byName = (order: Receipt) => order.lines.some(line => name ?
    line.name.toLowerCase().includes(name) : line.name.toLowerCase().split(/[^a-z]+/).some(word =>
      word.length > 2 && words.has(word)));
  const matches = targets.filter(byName);
  const selected = index !== undefined ? targets.slice(index, index + 1) :
    /\b(?:last|latest|newest)\b/.test(text) ? targets.slice(-1) : name || matches.length ? matches : targets;
  if (!selected.length) return 'I couldn’t find that order. Ask to see all your orders.';
  return selected.map(o => (orders.length > 1 ? '#' + o.id.slice(0, 8) + ' · ' : '') + o.lines.map(l => l.name).join(' + ') + ' from ' + o.restaurant +
    ' (' + rupees(o.total) + ') — ' + o.status.replaceAll('_', ' ').toLowerCase() +
    (active(o) ? ', ' + o.eta + ' min quoted.' : '.')).join(' ');
}

type Stream = {
  basket: (cart: ReturnType<typeof visible>) => void;
  reply: (text: string) => void;
};

export class Controller {
  private store: Conversations;
  private provider: Provider;
  private hooks?: Hooks;
  constructor(store: Conversations, provider: Provider, hooks?: Hooks) {
    this.store = store;
    this.provider = provider;
    this.hooks = hooks;
  }

  async progress(session: Session, port: number) {
    const { state, version } = await this.store.read(session.owner);
    const api = new Gateway(port, this.store, session, version, () => {}, this.hooks);
    return receipts(api, state.orders);
  }

  async snapshot(session: Session, port: number, user: Principal) {
    const { state, version, abandoned } = await this.store.read(session.owner);
    const api = new Gateway(port, this.store, session, version, () => {}, this.hooks);
    const cart = await api.call('view_cart');
    // Recover metadata after a disconnected or interrupted writer, never resubmit a turn.
    if ((state.writing && !state.busy) || (abandoned && state.busy)) {
      const write = state.writing;
      try {
        if (write?.name === 'place_order') {
          const prior = await api.call('place_order', write.args, { recover: true });
          state.orders = [...new Set([...(state.orders ?? []), prior.order_id])];
          state.message = 'Recovered the original order receipt.';
        } else if (write?.name === 'cancel_order') {
          const prior = await api.call('track_order', write.args);
          state.message = 'Recovered order status: ' + prior.status;
        } else {
          if (write) await api.call('add_to_cart', write.args, { recover: true });
          state.message = 'Review your current basket. No new action was taken.';
        }
        delete state.writing;
      } catch (error) {
        if (error instanceof Problem && error.code === 'NO_RECEIPT') {
          state.message = 'No committed receipt found. Review your basket before continuing.';
          delete state.writing;
        } else state.message = 'Result uncertain. Check again before making changes.';
      }
      // Keep the visible transcript consistent with a reconciled snapshot.
      if (!state.busy && state.history?.at(-1)?.role === 'genie') state.history.pop();
      else addHistory(state, 'user', 'Check the interrupted turn');
      addHistory(state, 'genie', state.message);
      delete state.approved;
      delete state.saveLabels;
      state.busy = false;
      await this.store.save(session.owner, version, state);
    }
    const valid = current(state, cart);
    const pending = valid ? state.pending : undefined;
    const quote = pending && 'quote' in pending ? pending.quote : undefined;
    const orders = await receipts(api, state.orders);
    const avoid = [...new Set([...user.allergens, ...(state.filters?.exclude_allergens ?? [])])];
    return {
      diet:state.filters?.jain_only?'jain':state.filters?.veg_only?'veg':state.eggOnly&&user.diet==='nonveg'?'eggetarian':user.diet,
      version, provider: this.provider.label, message: state.message, history: state.history ?? [],
      busy: !!state.busy, uncertain: !!state.writing, cart: visible(cart),
      cap: cap((user.budget_paise ?? Infinity) / 100, state.filters ?? {}), etaLimit: state.filters?.max_eta_minutes,
      avoid, blocked: blocked(cart.lines, avoid),
      pending: pending?.kind, quote: quote && { ...visible(quote), expires: quote.expires_at },
      choices: valid ? (state.choices ?? []).map(d => ({
        dishId:d.dish_id, name: d.dish_name, restaurant: d.restaurant_name, quantity: d.quantity, total: d.total_inr,
        eta: d.eta_minutes, spice: d.spice_level, diet: d.veg_type, jain: d.jain_friendly,
        allergens: d.allergens, blocked: blocked(d.items ?? [d], avoid), rating: d.dish_rating, cuisine: d.cuisine,
      })) : [],
      orders, order: orders.at(-1),
    };
  }

  async turn(session: Session, port: number, user: Principal, event: Event, progress: Progress, stream: Stream) {
    const { owner } = session;
    const thread = await this.store.read(owner);
    if (thread.version !== event.version) throw stale();
    const previous = thread.state;
    const rules = actionPolicy(event.text, previous);
    const model = this.provider.mode === 'model';
    const labelled=model && this.provider.protocol==='labels';
    const lang=language(event.text,previous.language);
    const hi=lang==='hinglish';
    const pick=(en:string,hindi:string)=>hi?hindi:en;
    const pageSize=labelled?6:3;
    const claim = model ? turnAllowance(this.provider) : undefined;
    const planned = model && !command(event.text);
    // Natural-language messages bypass the sentence parser entirely in model mode.
    const intent = parseIntent(planned ? '' : event.text, previous);
    const inspect = planned || rules.labelQuestion || intent.track;
    const filters = inspect ? { ...previous.filters } : intent.filters;
    if (planned && rules.clear) rules.avoid = previous.filters?.exclude_allergens ?? [];
    if (planned) {
      delete filters.restaurant_id;
      if (/\b(?:veg|vegetarian|no meat)\b/i.test(event.text) && !/non[ -]?veg/i.test(event.text)) filters.veg_only = true;
      if (/\bjain\b/i.test(event.text)) filters.jain_only = true;
    }
    if (rules.avoid.length) filters.exclude_allergens = rules.avoid;
    else delete filters.exclude_allergens;
    const changed = rules.changed || intent.changed;
    // Persist retirement before planning, even on denial, transport failure or model timeout.
    const next: State = { history: previous.history, orders: previous.orders, filters,
      parts: inspect ? previous.parts : intent.parts, busy: true,
      language:lang,eggOnly:previous.eggOnly,lastKitchen: previous.lastKitchen, dialogue: previous.dialogue,
      approved: planned ? undefined : rules.approved, saveLabels: planned ? undefined : rules.saveLabels };
    if (!model && !intent.fresh && (previous.unresolvedRestaurant || (!inspect && intent.restaurants.length))) {
      next.unresolvedRestaurant = true;
      delete filters.restaurant_id;
    }
    const version = await this.store.begin(owner, event.version, event.id, next);
    const api = new Gateway(port, this.store, session, version, progress, this.hooks);
    const save = () => this.store.save(owner, version, next);
    const effectiveCap = cap((user.budget_paise ?? Infinity) / 100, filters);
    let cart!: Cart;
    let choices:Choice[]=[];
    let edited = false;
    let requestLabel = 'Check my meal options';
    let requested = 1;
    let notice = '';

    async function mutate<N extends Write['name']>(name: N, args: Record<string, unknown>): Promise<Result<N>> {
      next.writing = { name, args };
      await save();
      try {
        const result = await api.call(name, args, { bound: binding(cart), constraints: limits(filters),
          min_spice: filters.min_spice, max_spice: filters.max_spice });
        delete next.writing;
        return result;
      } catch (error) {
        if (error instanceof Problem) {
          delete next.writing;
          throw error;
        }
        // The second grant permits receipt lookup only. It cannot initiate a write.
        const result = name === 'cancel_order' ? await api.call('track_order', args)
          : await api.call(name, args, { recover: true });
        await api.call('view_cart');
        if (name === 'cancel_order' && (!('status' in result) || result.status !== 'CANCELLED')) throw error;
        delete next.writing;
        return result as Result<N>;
      }
    }

    const review = async (direct = false) => {
      if (direct) note({ kind: 'review' });
      const args = limits(filters);
      const proposed = direct || model ? args : await proposal(api, this.provider, owner, 'preview_order', args);
      const quote = await api.call('preview_order', proposed, { bound: binding(cart),
        min_spice: filters.min_spice, max_spice: filters.max_spice });
      note({ result: 'review' });
      next.pending = { kind: 'approve', quote };
      next.bound = binding(quote);
      if(hi) return 'Review '+terms(quote)+'. '+rupees(effectiveCap-quote.total_inr)+' bache hain. Order ke liye reply yes ya haan karein.';
      return 'Review ' + terms(quote) + '. ' + rupees(effectiveCap - quote.total_inr) + ' left. Reply yes to place this order.';
    };
    const unavailableKitchen = 'I couldn’t verify one eligible open restaurant with that name. Which exact kitchen should I check? Say “new search” to consider other restaurants.';
    const find = async (search: SearchInput, combinationOffset = 0, words?:string[]) => {
      note({ kind: 'search' });
      if (next.unresolvedRestaurant) return unavailableKitchen;
      if (next.parts && (next.parts.length > 3 || next.parts.some(p => p.quantity < 1 || p.quantity > 99))) {
        return 'Which one to three dishes and quantities between 1 and 99 should I check?';
      }
      const args = { ...search, limit: next.parts ? 50 : pageSize };
      if(words?.length) {
        const hits=new Map<string,Choice>();
        for(const query of new Set(words.map(w=>w.toLowerCase().trim()))){
          const result=await api.call('search_restaurants',{...args,query},{rankByDish:true,dishQuery:true,bound:binding(cart)});
          for(const d of result.matches)hits.set(d.dish_id,d);
        }
        next.choices=[...hits.values()].sort((a,b)=>
          b.dish_rating-a.dish_rating || b.rating-a.rating || a.eta_minutes-b.eta_minutes ||
          a.total_inr-b.total_inr || a.dish_id.localeCompare(b.dish_id,'en')).slice(0,pageSize);
        next.nextOffset=null;
        if(next.choices.length)return pick('I found '+next.choices.length+' matching options. Which would you like?',
          next.choices.length+' options mile. Kaunsa chahiye?');
        // When suggestions were generated from a mood instead of explicitly
        // named by the customer, broaden only the keywords, never the limits.
        if (!words.some(word=>event.text.toLowerCase().includes(word.toLowerCase()))) return find(search);
        note({result:'no_matches'});
        return pick('No matching dishes fit your limits. Shall I search more broadly?',
          'Aapki limits mein matching dish nahi mili. Doosre options dikhaun?');
      }
      let proposed: SearchInput = args;
      // A repeat page or an accepted cheaper search already has verified parameters.
      // On outages, the same read-only filters still go through the commerce guard.
      if (!model && !intent.more && !rules.cheaper) {
        try {
          proposed = await proposal(api, this.provider, owner, 'search_restaurants', args);
        } catch (error) {
          if (!(error instanceof Problem) || !['GENIE_BUSY','GENIE_DAILY','PROVIDER_UNAVAILABLE'].includes(error.code)) throw error;
          note({ fallback: error.code === 'GENIE_DAILY' ? 'daily' : error.code === 'GENIE_BUSY' ? 'busy' : 'unavailable' });
          notice = error.code === 'GENIE_DAILY' ? 'Genie has reached its limit for today. ' : 'Genie is busy right now. ';
          notice += 'You can still browse and order from the menu. ';
        }
      }
      const result = await suggestions(api, cart, proposed, next.parts, (user.budget_paise ?? Infinity) / 100, rupees, labelled, hi);
      const end = combinationOffset + pageSize;
      next.choices = result.choices.slice(combinationOffset, end);
      next.nextOffset = next.parts ? (end < result.choices.length ? end : null) : result.nextOffset;
      if (!next.choices.length) {
        note({ result: 'no_matches' });
        if (result.limited) return pick('The recorded labels cannot verify your restrictions.','Labels se aapki restrictions verify nahi hui.');
        if (result.alternative) return result.alternative;
        if (search.restaurant_id) return pick('No matching meal at that restaurant. Say “new search” to consider other restaurants.','Yahan match nahi mila. Doosre kitchens ke liye “new search” bolein.');
        return pick('No matching open kitchen right now. Which limit would you like to change?','Abhi matching kitchen nahi mila. Kaunsi limit badlein?');
      }
      if(hi)return next.choices.length===1?'Ek option mila. Total dekhne ke liye ise select karein.':next.choices.length+' options mile. Kaunsa chahiye?';
      return next.choices.length === 1 ? 'I found one option. Select it to review the total.' :
        'Here are ' + next.choices.length + ' options. Which would you like?';
    };

    const place = async (pending: Extract<Pending, { quote: unknown }>) => {
      note({ kind: 'confirm' });
      next.approved = approval(pending);
      const { quote } = pending;
      requestLabel = pending.kind === 'extra' ? 'Reconfirm ' + rupees(quote.total_inr) : 'Place this order';
      try {
        const ids = model ? previous.orders ?? [] : (await receipts(api, previous.orders)).filter(active).map(o => o.id);
        const receipt = await mutate('place_order', next.approved.args);
        note({ result: 'placed' });
        next.orders = [...ids, receipt.order_id];
        if (model) {
          // Price limits apply to this purchase. Chat allergies survive it.
          delete filters.max_price_inr;
          delete filters.under_inr;
        }
        if(hi)return rupees(receipt.total_inr)+' ka order place ho gaya. Receipt taiyaar hai.';
        return 'Order placed for ' + rupees(receipt.total_inr) + '. Your receipt is ready.';
      } catch (error) {
        if (error instanceof Problem && error.code === 'EXTRA_CONFIRMATION_REQUIRED' &&
            typeof error.details.challenge_id === 'string' && error.details.total_inr === quote.total_inr) {
          note({ result: 'review' });
          next.pending = { kind: 'extra', quote, challenge: error.details.challenge_id };
          if(hi)return 'Abhi order nahi hua. '+rupees(quote.total_inr)+' dobara confirm karein?';
          return 'No purchase yet. Confirm the exact total of ' + rupees(quote.total_inr) + ' again?';
        }
        throw error;
      }
    };

    const applyEdit = async (edit: Edit) => {
      note({ kind: edit.operation === 'set' ? 'quantity' : edit.operation ?? 'add' });
      requested = edit.quantity ?? 1;
      if (requested > 99 || requested < 1) return pick('Choose between 1 and 99 portions.','1 se 99 ke beech quantity chunein.');
      if (model && edit.dish_id) {
        const selected = choices.find(d => d.dish_id === edit.dish_id);
        if (!selected) throw new Problem('STALE_CART', 'Check the basket.');
        const menu = await api.call('get_menu', { restaurant_id: selected.restaurant_id }, { bound: binding(cart) });
        const currentMeal = menu.dishes.find(d => d.dish_id === selected.dish_id);
        if (!currentMeal || currentMeal.price_inr !== selected.price_inr || currentMeal.dish_name !== selected.dish_name) {
          delete next.choices;
          throw new Problem('TERMS_CHANGED', 'Refresh the menu.');
        }
      }
      const { line_id, ...safe } = edit;
      const proposed = model ? safe : await proposal(api, this.provider, owner, 'add_to_cart', safe);
      const before = cart.total_inr;
      cart = await mutate('add_to_cart', { ...proposed, ...(line_id && { line_id }),
        cart_id: cart.cart_id, expected_revision: cart.revision, operation_id: event.id });
      edited = true;
      delete next.choices;
      next.bound = binding(cart);
      await save();
      stream.basket(visible(cart));
      if (!cart.lines.length) return pick('Removed. Your basket is empty.','Hata diya. Basket ab khaali hai.');
      const delta = cart.total_inr - before;
      const diff = before && delta ? (hi?rupees(Math.abs(delta))+(delta>0?' zyada':' kam'):difference(delta)) + '. ' : '';
      return diff + await review();
    };

    const run = async () => {
      cart = await api.call('view_cart');
      next.bound = binding(cart);
      const valid = current(previous, cart);
      const pending = valid ? previous.pending : undefined;
      const supplied=event.screenDishIds!==undefined||!!event.openDishId;
      choices = supplied ? await screen(event,this.store,api,cart,user.city) : valid ? previous.choices ?? [] : [];
      const openIndex=event.openDishId?choices.findIndex(d=>d.dish_id===event.openDishId)+1:undefined;
      const line = intent.lineIndex !== undefined ? cart.lines[intent.lineIndex] :
        cart.lines.length === 1 ? cart.lines[0] : undefined;
      const t = intent.text;
      if (pending?.kind === 'lift' && !planned && /^(yes|haan|han)$/.test(t)) {
        note({ kind: 'allergy' });
        if (pending.labels.some(label => user.allergens.includes(label))) return pick('Change saved allergies in Preferences.','Saved allergies Preferences mein badlein.');
        filters.exclude_allergens = rules.avoid.filter(label => !pending.labels.includes(label));
        next.choices = choices;
        return hi ? 'Chat ka restriction hata diya.' : 'Removed the chat exclusion for ' + pending.labels.join(', ') + '.';
      }
      if (planned && claim) {
        const { catalog } = await api.call('search_restaurants', { limit: 1 }, { catalog: true, bound: binding(cart) });
        if (!catalog) throw new Problem('MISSING_CATALOG', 'Missing catalog evidence.');
        const orders: Facts['orders'] = [];
        for (const order_id of previous.orders ?? []) orders.push(await api.call('track_order', { order_id }));
        const facts: Facts = { user, previous, cart, filters, choices, orders, pending, catalog, text: event.text, openIndex, labelled, hi };
        next.choices = choices;
        let reason: string | undefined;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const call = await decide(this.provider, facts, claim, reason);
            requestLabel = 'Check my request';
            return await execute(call, facts, next, api, {
              find:(search,words)=>find(search,0,words), save, review: () => review(true), edit: applyEdit, place,
            });
          } catch (error) {
            // Replanning is forbidden after a commit or when a write may have landed.
            if (edited || next.writing || (error instanceof Problem &&
                ['STALE_TURN','STALE_CART','STALE_PREVIEW','EXPIRED_CONFIRMATION','TERMS_CHANGED'].includes(error.code))) throw error;
            reason = error instanceof Problem ? error.code : 'INVALID_CALL';
            delete next.approved;
            if (['GENIE_DAILY','GENIE_BUSY','PROVIDER_UNAVAILABLE'].includes(reason)) {
              note({ fallback: reason === 'GENIE_DAILY' ? 'daily' : reason === 'GENIE_BUSY' ? 'busy' : 'unavailable' });
              notice = reason === 'GENIE_DAILY' ? pick('Genie has reached its limit for today. ','Aaj ki Genie limit khatam ho gayi. ') :
                pick('Genie is busy right now. ','Genie abhi busy hai. ');
              const fallback = parseIntent(event.text, previous);
              if (fallback.search && !fallback.edit && !rules.labelQuestion) {
                const { restaurant_id, exclude_allergens, ...search } = fallback.filters;
                Object.assign(filters, search);
                return find(filters);
              }
              return hi ? 'Menu aur basket abhi bhi available hain.' : 'You can still use the menu and basket.';
            }
            if (reason === 'CONTEXT_LIMIT' || reason === 'REQUEST_LIMIT') break;
          }
        }
        note({ result: 'blocked' });
        if (reason === 'WHICH_DISH' || reason === 'AMBIGUOUS_TARGET' || reason === 'WRONG_DISH') {
          return hi ? 'Kaunsi dish chahiye?' : 'Which dish do you mean?';
        }
        if (reason === 'WHICH_ORDER' || reason === 'WRONG_ORDER') return hi ? 'Kaunsa order?' : 'Which order do you mean?';
        if (reason === 'WHICH_KITCHEN') return hi ? 'Kaunsa kitchen?' : 'Which kitchen do you mean?';
        return followUp(facts);
      }
      if (rules.labelQuestion) {
        requestLabel = 'Check the recorded allergens';
        note({ kind: 'allergy' });
        next.choices = choices;
        return answerLabels(api, cart, choices, rules.labels, t, intent.name, intent.index);
      }
      if (valid && pending?.kind === 'save' && rules.saveLabels) {
        requestLabel = 'Save these allergies to my profile';
        note({ kind: 'allergy' });
        const saved = await this.store.saveAllergens(session, version, previous.bound!);
        cart = await api.call('view_cart');
        next.bound = binding(cart);
        next.choices = choices;
        return pick('Saved ' + saved.join(', ') + ' to your profile.', 'Saved '+saved.join(', ')+'. Profile update ho gayi.');
      }
      if (!model && /\b(?:eggetarian|eggs? (?:is |are )?(?:ok|fine|allowed)|anda chalega)\b/i.test(t)){
        if(user.diet==='veg'||user.diet==='jain'||filters.jain_only)return pick('Change your diet in Preferences first.','Pehle Preferences mein diet badlein.');
        next.eggOnly=true;
        delete filters.veg_only;
        return pick('I’ll show vegetarian meals and eggs within your limits.','Aapki limits mein veg aur anda dikhaunga.');
      }
      if (intent.deny || /\b(or|maybe)\b/.test(t)) {
        if (!changed) next.choices = choices;
        return intent.choice ? 'Which one displayed option do you mean?' : 'Which single action would you like me to take?';
      }
      if (rules.clear) return 'Chat exclusions cleared. Your profile restrictions still apply.';
      if (intent.fresh) return pick('Search preferences reset. Your profile and allergen exclusions still apply.','Search reset ho gayi. Profile aur allergy limits abhi bhi laagu hain.');
      if (intent.track && !intent.cancel) {
        requestLabel = 'Track my orders';
        note({ kind: 'track' });
        next.choices = choices;
        const orders = await receipts(api, previous.orders);
        next.orders = orders.filter((o, i) => active(o) || i === orders.length - 1).map(o => o.id);
        return statusReply(orders, t, intent.name, intent.index);
      }
      if (intent.review && !intent.edit && !intent.cancel && !intent.hypothetical && !rules.approved) {
        requestLabel = 'Review my basket';
        return review(true);
      }
      if (/\b(any|all|kisi bhi|sabhi)\s+(kitchens?|restaurants?)\b/i.test(t)){
        delete filters.restaurant_id;
        delete next.unresolvedRestaurant;
        return find(filters);
      }
      if (intent.restaurants.length) {
        requestLabel = 'Check the requested restaurant';
        note({ kind: 'search' });
        if (intent.restaurants.length !== 1) return 'Which single restaurant should I check?';
        const id = await resolveRestaurant(api, cart, intent.restaurants[0]!, filters);
        if (!id) return unavailableKitchen;
        filters.restaurant_id = id;
        delete next.unresolvedRestaurant;
        return find(filters);
      }
      if (intent.more) {
        if (!valid) return 'Which meals should I look for?';
        // After an edit the old menu has been retired. Refresh it against the current basket.
        if (previous.nextOffset === undefined) return find(filters);
        if (previous.nextOffset === null) {
          next.choices = choices;
          next.nextOffset = null;
          return choices.length ? 'Those are the last matches. Which option would you like?' :
            'No more matching meals. What should I look for?';
        }
        return next.parts ? find(filters, previous.nextOffset) : find({ ...filters, offset: previous.nextOffset });
      }
      if (intent.kitchen) {
        requestLabel = 'Choose a restaurant';
        const ids = [...new Set(choices.map(dish => dish.restaurant_id))];
        const id = ids[intent.index!];
        if (id) filters.restaurant_id = id;
        next.choices = id ? choices.filter(dish => dish.restaurant_id === id) : choices;
        return !id ? 'That restaurant is outside the displayed list. Which meal would you like?' :
          'Here are the displayed options from that kitchen. Which meal would you like?';
      }
      if (intent.hypothetical) {
        requestLabel = 'Compare a different quantity';
        if (!line) return 'Which item should I calculate for?';
        const qty = intent.quantity ?? (/doubl/.test(t) ? 2 * line.quantity : undefined);
        if (!qty || qty > 99) return 'How many portions from 1 to 99 should I calculate for?';
        const amount = cart.total_inr - line.total_inr + line.price_inr * qty;
        return (cart.lines.length === 1 ? qty + ' portions would cost ' : 'Your basket would cost ') + rupees(amount) +
          (amount > effectiveCap ? ', ' + rupees(amount - effectiveCap) + ' over your limit.' : '.') + ' Your basket is unchanged.';
      }
      if (intent.question && !intent.search) {
        next.choices = choices;
        return 'What would you like to check before continuing?';
      }
      if (rules.affirmative && !intent.edit) {
        requestLabel = 'Yes';
        note({ kind: 'confirm' });
        if (!pending) return pick('No active approval. Ask for a preview to review your basket.','Abhi koi approval pending nahi hai. Basket review ke liye preview maangein.');
        if (rules.cheaper && pending.kind === 'cheaper') {
          requestLabel = 'Find cheaper portions';
          filters.quantity = pending.quantity;
          return find(filters);
        }
        if (pending.kind === 'cancel' && rules.approved?.name === 'cancel_order') {
          requestLabel = 'Confirm cancellation';
          note({ kind: 'cancel' });
          const cancelled = await mutate('cancel_order', rules.approved.args);
          note({ result: cancelled.status === 'CANCELLED' ? 'cancelled' : 'blocked' });
          return cancelled.status === 'CANCELLED' ? pick('Your order was cancelled.','Aapka order cancel ho gaya.') : pick('Check the current order status.','Order ka status check karein.');
        }
        if (!('quote' in pending) || rules.approved?.name !== 'place_order') return pick('Would you like to review the basket?','Basket review karna hai?');
        return place(pending);
      }
      if (intent.cancel) {
        requestLabel = 'Check cancellation';
        note({ kind: 'cancel' });
        const selected = previous.orders?.find(id => t === 'cancel order ' + id);
        if (!selected && !/^cancel (?:my |the |this |last |my last )?order$/.test(t)) {
          return 'Do you mean dismiss the preview or cancel a placed order?';
        }
        const orders = await receipts(api, previous.orders);
        const live = orders.filter(active);
        const receipt = selected ? orders.find(o => o.id === selected) :
          t.includes('last') ? orders.at(-1) : live.length === 1 ? live[0] : undefined;
        if (!receipt) return live.length ? 'Which order? Use Cancel on its receipt.' : 'There is no live order to cancel.';
        if (!receipt.canCancel) return 'This order is ' + receipt.status.toLowerCase() + ' and cannot be cancelled.';
        next.pending = { kind: 'cancel', order: receipt.id };
        return 'Cancel order #' + receipt.id.slice(0, 8) + ' for ' + receipt.lines.map(l => l.name).join(' + ') + ' from ' + receipt.restaurant +
          ' for ' + rupees(receipt.total) + '?';
      }
      if (/^(no|dismiss|never mind|stop)$/.test(t)) {
        if (pending?.kind === 'save') {
          next.choices = choices;
          return pick('Kept the exclusion in this chat. Your profile is unchanged.','Chat mein restriction rahega. Profile nahi badli.');
        }
        requestLabel = 'Dismiss';
        return pick('Dismissed. No basket or order changes.','Theek hai. Basket ya order nahi badla.');
      }
      if (filters.exclude_allergens?.includes(unverified) && !/\bremove\b/.test(t)) {
        return 'The catalog cannot verify one of those exclusions. If it was a mistake, say “reset chat exclusions” and specify them again. Profile restrictions always apply.';
      }
      if (line && /less spicy/.test(t)) {
        if (line.spice_level === 0) return 'This item already has a recorded spice level of 0.';
        filters.max_spice = line.spice_level - 1;
        if (/swap|replace/.test(t)) {
          delete filters.query;
          filters.quantity = intent.quantity ?? line.quantity;
          return find(filters);
        }
      }
      if (intent.search || (!intent.edit && !intent.choice && (intent.name || intent.cuisine || changed))) {
        requestLabel = 'Find matching meals';
        return find(filters);
      }
      if (/\b(first|second|third)\b.*\b(first|second|third)\b/.test(t)) {
        next.choices = choices;
        return 'Which one option would you like?';
      }
      if (!intent.edit && !intent.choice) return 'What dish, budget or delivery time should I look for?';
      if (!cart.lines.length && !choices.length && (valid || !previous.bound)) {
        return 'Your basket is empty. What dish should I look for?';
      }
      if (!valid && !(supplied && !previous.bound)) return 'The basket changed. Please review it before editing.';
      const clarified = pending?.kind === 'clarify' && intent.choice && !intent.edit ? pending : undefined;
      const replace = /swap|replace|switch/.test(t) || !!clarified?.replace;
      const remove = /remove/.test(t);
      const set = !replace && !remove && /make |double|set |change/.test(t);
      note({ kind: set ? 'quantity' : remove ? 'remove' : replace ? 'replace' : 'add' });
      const edit: Edit = {};
      if (set || remove || replace) {
        if (!line) return 'Which single basket item do you mean?';
        edit.operation = remove ? 'remove' : set ? 'set' : 'replace';
        edit.line_id = line.line_id;
      }
      if (set) {
        const qty = intent.quantity ?? (t.includes('double') ? line!.quantity * 2 : undefined);
        if (!qty) return 'How many portions would you like?';
        edit.quantity = qty;
        requestLabel = 'Make it ' + qty;
      } else if (remove) {
        requestLabel = 'Remove this item';
      } else {
        const target = intent.index ?? (openIndex && /\b(it|this|that)\b/.test(t)?openIndex-1:undefined) ?? (choices.length === 1 && intent.choice ? 0 : undefined);
        if (target === undefined || !choices[target]) {
          next.choices = choices;
          if (choices.length) next.pending = { kind: 'clarify', replace, quantity: intent.quantity };
          return 'Which displayed option do you mean? Choose by number.';
        }
        const selected = choices[target]!;
        const conflicts = blocked(selected.items ?? [selected], previous.filters?.exclude_allergens ?? []);
        if (conflicts.length) {
          next.choices = choices;
          throw new Problem('ALLERGEN_CONFLICT', 'Blocked selection.', 409, { conflicting_allergens: conflicts });
        }
        edit.dish_id = selected.dish_id;
        edit.quantity = intent.quantity ?? clarified?.quantity ?? selected.quantity;
        if (selected.items) {
          if (intent.quantity || clarified?.quantity) {
            next.choices = choices;
            return 'This option has several dishes. Which quantities should I search for?';
          }
          edit.quantity = selected.items[0]!.quantity;
          edit.additional_items = selected.items.slice(1).map(({ dish_id, quantity }) => ({ dish_id, quantity }));
        }
        if (replace && selected.restaurant_id !== cart.restaurant_id) {
          if (!/switch kitchen/.test(t)) {
            next.choices = choices;
            return 'This changes kitchens. Say “switch kitchen to the ' + ['first','second','third'][target] + ' one” to replace the basket.';
          }
          edit.switch_restaurant = true;
        }
        requestLabel = (replace ? 'Swap for ' : 'Add ') + (selected.items ? '' : edit.quantity + ' × ') + selected.dish_name;
      }
      return applyEdit(edit);
    };

    try {
      next.message = await run();
      if (next.choices && next.choices === previous.choices && !changed && !intent.kitchen) {
        next.nextOffset = previous.nextOffset;
      }
    } catch (error) {
      if (error instanceof Problem && error.code === 'STALE_TURN') throw error;
      note({ result: next.writing ? 'uncertain' : 'blocked' });
      if (next.writing) {
        next.message = 'The result is uncertain. Refresh to reconcile before making another change.';
      } else if (error instanceof Problem && error.code === 'ALLERGEN_CONFLICT') {
        const labels = allergen.array().nonempty().safeParse(error.details.conflicting_allergens);
        next.message = hi ? (labels.success?'Label par '+labels.data.join(', ')+' hai. ':'Ismein excluded allergen hai. ')+
          (edited?'Basket review karein. ':'Basket nahi badla. ')+'Order place nahi hua.' : labels.success ?
          'The catalog lists an excluded allergen (' + labels.data.join(', ') + '). ' +
            (edited ? 'Review the updated basket.' : 'Basket unchanged.') + ' No order placed.' :
          issues.ALLERGEN_CONFLICT!;
      } else if (error instanceof Problem && error.code === 'BUDGET_EXCEEDED') {
        const total = Number(error.details.total_inr);
        next.pending = { kind: 'cheaper', quantity: requested };
        next.message = hi ? rupees(total)+' aapke budget se '+rupees(total-effectiveCap)+' zyada hai. Basket nahi badla. Saste options dikhaun?' :
          rupees(total) + ' is ' + rupees(total - effectiveCap) +
          ' over your limit. Basket unchanged. Search for ' + requested + ' cheaper portions?';
      } else {
        next.message = (edited ? pick('Basket updated. No order placed. ','Basket badla hai. Order place nahi hua. ') : '') +
          (error instanceof Problem && (hi?hindiIssues:issues)[error.code] || pick('I could not complete that request. Check your basket.','Request poori nahi hui. Basket check karein.'));
      }
    }
    next.message = notice + next.message;
    if (model && rules.declared && !next.writing && !next.pending && !rules.avoid.includes(unverified)) {
      const labels = rules.avoid.filter(a => rules.labels.includes(a) && !user.allergens.includes(a));
      if (labels.length) {
        next.pending = { kind: 'save', labels };
        const [first, question] = next.message.split(/(?<=[.?!]) /);
        const avoid = labels.join(', ');
        if (question?.endsWith('?') || first?.endsWith('?')) {
          const fact = question ? first!.slice(0,-1) + '. ' : '';
          const ask = question ?? first!;
          next.message = fact + (hi ? avoid + ' avoid karenge (profile ke liye “save it to my profile”), ' :
            'I’ll exclude ' + avoid + ' here (say “save it to my profile” to save), ') +
            ask[0]!.toLowerCase() + ask.slice(1);
        } else {
          next.message = first + (hi ? ' ' + avoid + ' avoid karenge, profile mein save karein?' :
            ' I’ll exclude ' + avoid + ' here, would you like to save that to your profile?');
        }
      }
    }
    if (!model && rules.declared && !next.writing) {
      const labels = rules.avoid.filter(a => rules.labels.includes(a) && !user.allergens.includes(a));
      if (rules.avoid.includes(unverified)) {
        next.message += ' The catalog cannot verify one of your exclusions. Checkout is blocked.';
      } else if (labels.length) {
        next.message += ' I’ll exclude ' + labels.join(', ') + ' in this chat.';
        if (cart && blocked(cart.lines, rules.avoid).length) next.message += ' Remove or replace the conflicting basket item before checkout.';
        if (!next.pending) {
          next.pending = { kind: 'save', labels };
          next.message += ' Save this allergy to your profile?';
        }
      }
    }
    delete next.approved;
    delete next.saveLabels;
    next.busy = false;
    if (model) {
      next.dialogue = [...(previous.dialogue ?? []).slice(-5), [redact(event.text, user), next.message]];
    }
    addHistory(next, 'user', requestLabel);
    addHistory(next, 'genie', next.message);
    await save();
    stream.reply(next.message);
    return this.snapshot(session, port, user);
  }
}
