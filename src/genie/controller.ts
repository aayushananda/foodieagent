import type { Cart, Edit, SearchInput, SearchOutput } from '../contract.ts';
import { allergen } from '../catalog.ts';
import { Problem } from '../errors.ts';
import { kindOf } from '../names.ts';
import type { Principal } from '../profile.ts';
import { join, short, tidy as round } from '../why.ts';
import { Gateway, type Progress, type Hooks } from './client.ts';
import { note } from './metrics.ts';
import { command, decide, redact, turnAllowance, type Facts } from './planner.ts';
import { screen, type Event } from './screen.ts';
import { language } from './language.ts';
import { followUp, execute } from './model-actions.ts';
import { approval, actionPolicy, unverified } from './actions.ts';
import { blocked, focused, tell } from './labels.ts';
import { binding, cap, current, limits, parseIntent } from './intent.ts';
import { proposal, type Provider } from './provider.ts';
import { onlyPoints, pointedAt, questionIn, sureOf, type Sure } from './read.ts';
import { kitchensNamed, sets } from './baskets.ts';
import { active, cancelling, publicOrder, statusOf, track, visible, type Receipt } from './orders.ts';
import { Conversations, stale, type Choice, type Offer, type Session, type State, type Pending, type Write, type Result } from './store.ts';
import { refusal } from './words.ts';

const rupees = (amount: number) => '₹' + Number(amount.toFixed(2)).toLocaleString('en-IN');
const spoken = (labels: string[]) => labels.map(label => label.replaceAll('_', ' '));

function addHistory(state: State, role: 'user' | 'genie', text: string) {
  state.history = [...(state.history ?? []), { role, text }].slice(-16);
}

async function receipts(api: Gateway, ids: string[] = []) {
  const orders: Receipt[] = [];
  for (const order_id of ids) orders.push(publicOrder(await api.call('track_order', { order_id })));
  return orders;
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
          state.message = 'Your order was placed after all. You can follow it here.';
        } else if (write?.name === 'cancel_order') {
          const prior = await api.call('track_order', write.args);
          state.message = statusOf(publicOrder(prior), state.language === 'hinglish');
        } else {
          if (write) await api.call('add_to_cart', write.args, { recover: true });
          state.message = 'I was interrupted. This is your order as it stands.';
        }
        delete state.writing;
      } catch (error) {
        if (error instanceof Problem && error.code === 'NO_RECEIPT') {
          state.message = "That didn't go through, so nothing has changed. Please try again.";
          delete state.writing;
        } else state.message = "I can't tell yet whether that worked. Reload the page to check before you try again.";
      }
      // Keep the visible transcript consistent with a reconciled snapshot.
      if (!state.busy && state.history?.at(-1)?.role === 'genie') state.history.pop();
      else addHistory(state, 'user', 'What happened?');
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
    const { text } = event;
    const rules = actionPolicy(text, previous);
    const model = this.provider.mode === 'model';
    const labelled=model && this.provider.protocol==='labels';
    const lang=language(text,previous.language);
    const hi=lang==='hinglish';
    const pick=(en:string,hindi:string)=>hi?hindi:en;
    const pageSize=labelled?6:3;
    // Whatever the words leave no doubt about is settled here, in both modes. A question about a label never reaches a model.
    const offer = previous.pending && ['widen','instead','add'].includes(previous.pending.kind) ? previous.pending as Offer : undefined;
    const asking = questionIn(text) ?? (previous.pending?.kind === 'about' && onlyPoints(text) ? previous.pending.question : null);
    const sure = asking ? null : sureOf(text, !!offer);
    const certain = !!asking || !!sure;
    const claim = model ? turnAllowance(this.provider) : undefined;
    const planned = model && !certain && !command(text);
    // Natural-language messages bypass the sentence parser entirely in model mode.
    const intent = parseIntent(planned || certain ? '' : text, previous);
    const inspect = planned || certain || intent.track;
    const filters = inspect ? { ...previous.filters } : intent.filters;
    // A question about dairy is no wish to avoid it. Naming an allergy always is.
    if ((planned && rules.clear) || (certain && !rules.declared)) {
      rules.avoid = previous.filters?.exclude_allergens ?? [];
      rules.changed = false;
    }
    if (planned) {
      delete filters.restaurant_id;
      if (/\b(?:veg|vegetarian|no meat)\b/i.test(text) && !/non[ -]?veg/i.test(text)) filters.veg_only = true;
      if (/\bjain\b/i.test(text)) filters.jain_only = true;
    }
    if (rules.avoid.length) filters.exclude_allergens = rules.avoid;
    else delete filters.exclude_allergens;
    const changed = rules.changed || intent.changed;
    // Persist retirement before planning, even on denial, transport failure or model timeout.
    const next: State = { history: previous.history, orders: previous.orders, filters,
      parts: inspect ? previous.parts : intent.parts, any: inspect ? previous.any : intent.any, busy: true, focus: previous.focus,
      language:lang,eggOnly:previous.eggOnly,lastKitchen: previous.lastKitchen, dialogue: previous.dialogue,
      approved: planned || certain ? undefined : rules.approved, saveLabels: planned || certain ? undefined : rules.saveLabels };
    const version = await this.store.begin(owner, event.version, event.id, next);
    const api = new Gateway(port, this.store, session, version, progress, this.hooks);
    const save = () => this.store.save(owner, version, next);
    const saved = (user.budget_paise ?? Infinity) / 100;
    const effectiveCap = () => cap(saved, filters);
    let cart!: Cart;
    let choices:Choice[]=[];
    let edited = false;
    let requestLabel = 'Look for something to eat';
    let requested = 1;
    let notice = '';

    const away = (code: string) => (code === 'GENIE_DAILY' ? pick('Genie has reached its limit for today.', 'Aaj ki Genie limit khatam ho gayi.') : pick('Genie is busy right now.', 'Genie abhi busy hai.')) +
      pick(' You can still pick dishes and order them yourself.', ' Aap khud dishes chun kar order kar sakte hain.');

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

    const total = (quote: Pick<Cart, 'total_inr' | 'eta_minutes'>) => pick(
      `Your order is ${rupees(quote.total_inr)} and takes about ${quote.eta_minutes} minutes. Say yes to place it.`,
      `Aapka order ${rupees(quote.total_inr)} ka hai, ${quote.eta_minutes} minute lagenge. Order karne ke liye haan bolein.`);
    const review = async (direct = false) => {
      if (direct) note({ kind: 'review' });
      const args = limits(filters);
      const proposed = direct || model ? args : await proposal(api, this.provider, owner, 'preview_order', args);
      const quote = await api.call('preview_order', proposed, { bound: binding(cart),
        min_spice: filters.min_spice, max_spice: filters.max_spice });
      note({ result: 'review' });
      next.pending = { kind: 'approve', quote };
      next.bound = binding(quote);
      return total(quote);
    };

    // The search itself says why nothing fits. Genie passes that on word for word, and remembers what it offered.
    const explain = ({ message, enough, instead }: NonNullable<SearchOutput['nothing_fits']>) => {
      note({ result: 'no_matches' });
      const price = enough?.max_price_inr;
      if (instead) next.pending = { kind: 'instead', dish: kindOf(instead.dish_name) };
      else if (price !== undefined && price <= saved) next.pending = { kind: 'widen', price: Math.min(saved, round('price', price)) };
      else if (enough?.max_eta_minutes !== undefined) next.pending = { kind: 'widen', minutes: round('minutes', enough.max_eta_minutes) };
      return message;
    };
    /** `words` are any of the dishes they would like. Without them, the search is about whatever it was about before. */
    const find = async (search: SearchInput, offset = 0, words?: string[]): Promise<string> => {
      note({ kind: 'search' });
      if (words) next.any = words.length ? words : undefined;
      const { parts, any } = next;
      if (parts && (parts.length > 3 || parts.some(p => p.quantity < 1 || p.quantity > 99))) {
        return pick('I can look for up to three dishes at once, from 1 to 99 of each. Which ones should I start with?', 'Ek saath teen dishes tak dhoond sakta hoon, har ek 1 se 99 tak. Pehle kaunsi?');
      }
      if (parts) {
        const { choices: found, nothing } = await sets(api, cart, search, parts, user, hi);
        next.choices = found.slice(offset, offset + pageSize);
        next.nextOffset = offset + pageSize < found.length ? offset + pageSize : null;
        if (nothing) return explain(nothing);
        return pick('These come from one kitchen each. Which set would you like?', 'Har set ek hi kitchen se hai. Kaunsa chahiye?');
      }
      const { query, ...rest } = search;
      const args: SearchInput = { ...(any ? rest : search), limit: pageSize, ...(offset && { offset }) };
      let proposed = args;
      // A repeat page or an accepted cheaper search already has verified parameters.
      // On outages, the same read-only filters still go through the commerce guard.
      if (!model && !intent.more && !rules.cheaper) {
        try {
          proposed = await proposal(api, this.provider, owner, 'search_restaurants', args);
        } catch (error) {
          if (!(error instanceof Problem) || !['GENIE_BUSY','GENIE_DAILY','PROVIDER_UNAVAILABLE'].includes(error.code)) throw error;
          note({ fallback: error.code === 'GENIE_DAILY' ? 'daily' : error.code === 'GENIE_BUSY' ? 'busy' : 'unavailable' });
          notice = away(error.code);
        }
      }
      const result = await api.call('search_restaurants', proposed, { bound: binding(cart), rankByDish: labelled || !!any, ...(any && { names: any }), ...(hi && { hi }) });
      next.choices = result.matches;
      next.nextOffset = result.next_offset;
      if (result.nothing_fits) {
        // These words were a model's guess at a mood. The customer never asked for them.
        if (any && !any.some(word => text.toLowerCase().includes(word.toLowerCase()))) return find(rest, 0, []);
        return explain(result.nothing_fits);
      }
      const [only] = result.matches;
      if (result.total_matches === 1 && only) {
        next.focus = only.dish_id;
        return pick(`Only one dish fits: ${short(only.dish_name)} from ${only.restaurant_name}, ${rupees(only.total_inr)}. Say “add it” if you'd like it.`,
          `Sirf ek dish mili: ${short(only.dish_name)}, ${only.restaurant_name} se, ${rupees(only.total_inr)}. Chahiye toh “add karo” bolein.`);
      }
      return pick("Here's what fits. Which one would you like?", 'Yeh sab aapke liye hai. Kaunsa chahiye?');
    };

    const place = async (pending: Extract<Pending, { quote: unknown }>) => {
      note({ kind: 'confirm' });
      next.approved = approval(pending);
      const { quote } = pending;
      requestLabel = pending.kind === 'extra' ? 'Yes, ' + rupees(quote.total_inr) + ' is right' : 'Place this order';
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
        return pick(`Your order is placed. It's ${rupees(receipt.total_inr)} and takes about ${receipt.eta_minutes} minutes.`,
          `Order ho gaya. Total ${rupees(receipt.total_inr)} hai, ${receipt.eta_minutes} minute lagenge.`);
      } catch (error) {
        if (error instanceof Problem && error.code === 'EXTRA_CONFIRMATION_REQUIRED' &&
            typeof error.details.challenge_id === 'string' && error.details.total_inr === quote.total_inr) {
          note({ result: 'review' });
          next.pending = { kind: 'extra', quote, challenge: error.details.challenge_id };
          return pick(`I haven't placed it yet, because it's more than ₹2,000. Shall I place the order for ${rupees(quote.total_inr)}?`,
            `Abhi order nahi hua, kyunki yeh ₹2,000 se zyada hai. ${rupees(quote.total_inr)} ka order kar dun?`);
        }
        throw error;
      }
    };

    const applyEdit = async (edit: Edit) => {
      note({ kind: edit.operation === 'set' ? 'quantity' : edit.operation ?? 'add' });
      requested = edit.quantity ?? 1;
      if (requested > 99 || requested < 1) return pick('Pick a number from 1 to 99.','1 se 99 ke beech number batayein.');
      const selected = edit.dish_id ? choices.find(d => d.dish_id === edit.dish_id) : undefined;
      if (model && edit.dish_id) {
        if (!selected) throw new Problem('STALE_CART', 'Check the basket.');
        const menu = await api.call('get_menu', { restaurant_id: selected.restaurant_id }, { bound: binding(cart) });
        const currentMeal = menu.dishes.find(d => d.dish_id === selected.dish_id);
        if (!currentMeal || currentMeal.price_inr !== selected.price_inr || currentMeal.dish_name !== selected.dish_name) {
          delete next.choices;
          throw new Problem('TERMS_CHANGED', 'Refresh the menu.');
        }
      }
      const line = cart.lines.find(l => l.line_id === edit.line_id);
      const { line_id, ...safe } = edit;
      const proposed = model ? safe : await proposal(api, this.provider, owner, 'add_to_cart', safe);
      cart = await mutate('add_to_cart', { ...proposed, ...(line_id && { line_id }),
        cart_id: cart.cart_id, expected_revision: cart.revision, operation_id: event.id });
      edited = true;
      delete next.choices;
      next.bound = binding(cart);
      next.focus = edit.dish_id ?? (edit.operation === 'set' ? line?.dish_id : undefined);
      await save();
      stream.basket(visible(cart));
      const name = (selected?.items ? join(selected.items.map(d => (d.quantity > 1 ? d.quantity + ' ' : '') + short(d.dish_name)), hi ? 'aur' : 'and')
        : (edit.operation !== 'set' && requested > 1 ? requested + ' ' : '') + short((selected ?? line)?.dish_name ?? ''));
      const did = edit.operation === 'remove' ? pick(`I've taken ${name} off your order.`, `${name} order se hata diya.`)
        : edit.operation === 'set' ? pick(`That's ${requested} ${name} now.`, `Ab ${requested} ${name} hain.`)
        : edit.operation === 'replace' ? pick(`Your order now has ${name} instead.`, `Uski jagah ab ${name} hai.`)
        : pick(`${name} is on your order.`, `${name} order mein add ho gaya.`);
      if (!cart.lines.length) return did + ' ' + pick("It's empty now.", 'Ab order khaali hai.');
      return did + ' ' + await review();
    };
    /** Puts a dish from the table on the order, or in the place of one that is there. */
    const choose = async (selected: Choice, { quantity, line, across = false }: { quantity?: number; line?: Cart['lines'][number]; across?: boolean } = {}) => {
      const edit: Edit = { ...(line && { operation: 'replace' as const, line_id: line.line_id }), dish_id: selected.dish_id, quantity: quantity ?? selected.quantity };
      next.choices = choices;
      const conflicts = blocked(selected.items ?? [selected], previous.filters?.exclude_allergens ?? []);
      if (conflicts.length) throw new Problem('ALLERGEN_CONFLICT', 'Blocked selection.', 409, { conflicting_allergens: conflicts });
      if (selected.items) {
        if (quantity) return pick('That one is a set of dishes. How many of each would you like?', 'Yeh dishes ka set hai. Har ek kitni chahiye?');
        edit.quantity = selected.items[0]!.quantity;
        edit.additional_items = selected.items.slice(1).map(({ dish_id, quantity }) => ({ dish_id, quantity }));
      }
      if (line && selected.restaurant_id !== cart.restaurant_id) {
        if (!across) {
          return pick(`${short(selected.dish_name)} is from another kitchen, and one order comes from one kitchen. Say “switch kitchen to the ${places[choices.indexOf(selected)]} one” to start a new order with it.`,
            `${short(selected.dish_name)} doosre kitchen ki hai, aur ek order ek hi kitchen se aata hai. Naya order shuru karne ke liye “switch kitchen to the ${places[choices.indexOf(selected)]} one” bolein.`);
        }
        edit.switch_restaurant = true;
      }
      requestLabel = (line ? 'Swap it for ' : 'Add ') + (selected.items ? '' : edit.quantity! > 1 ? edit.quantity + ' ' : '') + selected.dish_name;
      return applyEdit(edit);
    };
    const whichDish = () => {
      if (!choices.length && previous.choices?.length && !current(previous, cart)) return refusal('STALE_CART', hi)!;
      if (!choices.length && !cart.lines.length) return pick('There are no dishes in front of us yet. What would you like to eat?', 'Abhi saamne koi dish nahi hai. Kya khana hai?');
      return pick('Which dish do you mean? You can say its name, or “the second one”.', 'Kaunsi dish? Naam bolein, ya “doosra wala”.');
    };
    /** The one dish they mean, or null when that isn't clear. */
    const meant = (lines: Cart['lines'] = cart.lines) => {
      const { dishes } = pointedAt<Choice | Cart['lines'][number]>(text, { choices, lines, open: event.openDishId ?? undefined, focus: next.focus });
      const [one] = dishes;
      return dishes.length === 1 || (one && dishes.every(d => d.dish_id === one.dish_id)) ? one! : null;
    };

    const act = async (wish: Sure): Promise<string> => {
      next.choices = choices;
      switch (wish.does) {
        case 'refuse': return pick('Okay. What else would you like?', 'Theek hai. Aur kya chahiye?');
        case 'agree': {
          if (offer!.kind === 'add') {
            const liked = choices.find(d => d.dish_id === offer!.dish);
            return liked ? choose(liked) : whichDish();
          }
          if (offer!.kind === 'instead') {
            requestLabel = 'Show me ' + offer!.dish;
            next.parts = undefined;
            for (const key of ['cuisine', 'min_spice', 'max_spice', 'restaurant_id', 'min_rating', 'min_dish_rating'] as const) delete filters[key];
            filters.query = offer!.dish;
            return find(filters, 0, []);
          }
          const { price, minutes } = offer!;
          if (price !== undefined) {
            requestLabel = 'Raise it to ' + rupees(price);
            delete filters.under_inr;
            filters.max_price_inr = price;
          }
          if (minutes !== undefined) {
            requestLabel = 'Allow ' + minutes + ' minutes';
            filters.max_eta_minutes = minutes;
          }
          return find(filters);
        }
        case 'widen': {
          requestLabel = wish.price ? 'Any price' : 'No hurry';
          if (wish.price) { delete filters.max_price_inr; delete filters.under_inr; }
          if (wish.minutes) delete filters.max_eta_minutes;
          const result = await find(filters);
          return wish.price && Number.isFinite(saved) ? pick(`Okay, any price up to your saved cap of ${rupees(saved)}. `, `Theek hai, aapke saved cap ${rupees(saved)} tak koi bhi daam. `) + result : result;
        }
        case 'anywhere':
          requestLabel = 'From any kitchen';
          delete filters.restaurant_id;
          delete next.lastKitchen;
          return find(filters);
        case 'eggs': return eggs(wish.only);
        case 'allow': {
          note({ kind: 'allergy' });
          const mine = wish.labels.filter(label => user.allergens.includes(label));
          const names = (labels: string[]) => join(spoken(labels), hi ? 'aur' : 'and');
          if (mine.length) return pick(`You avoid ${names(mine)} in My limits, so I keep it out. You can change that there.`, `My limits mein ${names(mine)} avoid karna likha hai, isliye nahi dikhaunga. Wahan badal sakte hain.`);
          const told = wish.labels.filter(label => previous.filters?.exclude_allergens?.includes(label));
          if (!told.length) return pick(`I wasn't leaving out ${names(wish.labels)}. What would you like to eat?`, `${names(wish.labels)} par koi rok nahi thi. Kya khana hai?`);
          next.pending = { kind: 'lift', labels: told };
          return pick(`Shall I stop leaving out ${names(told)}?`, `${names(told)} wali dishes bhi dikhaun?`);
        }
        case 'like': {
          const liked = meant([]);
          if (!liked) return whichDish();
          next.focus = liked.dish_id;
          next.pending = { kind: 'add', dish: liked.dish_id };
          return pick(`Good choice. Shall I add ${short(liked.dish_name)} to your order?`, `Badhiya. ${short(liked.dish_name)} order mein add karun?`);
        }
        case 'choose': {
          const selected = meant([]);
          const clarified = previous.pending?.kind === 'clarify' ? previous.pending : undefined;
          const dish = selected && choices.find(d => d.dish_id === selected.dish_id);
          if (!dish) {
            if (choices.length) next.pending = clarified ?? { kind: 'clarify', replace: false, quantity: wish.quantity };
            return whichDish();
          }
          return choose(dish, { quantity: wish.quantity ?? clarified?.quantity, line: clarified?.replace && cart.lines.length === 1 ? cart.lines[0] : undefined });
        }
      }
    };
    const eggs = (only: boolean): Promise<string> | string => {
      note({ kind: 'allergy' });
      next.choices = choices;
      if (user.allergens.includes('egg')) return pick('You avoid egg in My limits, so I keep it out. You can change that there.', 'My limits mein anda avoid karna likha hai. Wahan badal sakte hain.');
      if (user.diet === 'veg' || user.diet === 'jain') return pick(`Your diet in My limits is ${user.diet === 'jain' ? 'Jain' : 'vegetarian'}, so I keep eggs out. You can change that there.`,
        `My limits mein aapki diet ${user.diet === 'jain' ? 'Jain' : 'vegetarian'} hai, isliye anda nahi dikhaunga. Wahan badal sakte hain.`);
      if (previous.filters?.exclude_allergens?.includes('egg')) {
        next.pending = { kind: 'lift', labels: ['egg'] };
        return pick('Shall I stop leaving out egg?', 'Ande wali dishes bhi dikhaun?');
      }
      if (!filters.veg_only && !filters.jain_only && !only) return pick("Eggs are fine already. Nothing is keeping them off your table.", 'Ande par koi rok nahi hai.');
      delete filters.veg_only;
      delete filters.jain_only;
      next.eggOnly = true;
      requestLabel = 'Eggs are fine, but no meat';
      return find(filters);
    };

    const run = async (): Promise<string> => {
      cart = await api.call('view_cart');
      next.bound = binding(cart);
      const valid = current(previous, cart);
      const pending = valid ? previous.pending : undefined;
      const supplied=event.screenDishIds!==undefined||!!event.openDishId;
      choices = supplied ? await screen(event,previous.choices ?? [],this.store,api,cart,user.city) : valid ? previous.choices ?? [] : [];
      next.focus = focused(previous, choices, cart);
      const openIndex=event.openDishId?choices.findIndex(d=>d.dish_id===event.openDishId)+1:undefined;
      const line = intent.lineIndex !== undefined ? cart.lines[intent.lineIndex] :
        cart.lines.length === 1 ? cart.lines[0] : undefined;
      const t = intent.text;
      if (pending?.kind === 'lift' && !planned && rules.affirmative) {
        note({ kind: 'allergy' });
        filters.exclude_allergens = rules.avoid.filter(label => !pending.labels.includes(label));
        if (!filters.exclude_allergens.length) delete filters.exclude_allergens;
        requestLabel = 'Yes, show me ' + join(spoken(pending.labels)) + ' again';
        return find(filters);
      }
      if (asking) {
        requestLabel = 'Ask about a dish';
        note({ kind: 'allergy' });
        next.choices = choices;
        const told = await tell(api, asking, text, { user, cart, choices, filters, open: event.openDishId ?? undefined, focus: next.focus, hi, ...(rules.declared && { told: rules.labels }) });
        if (told.focus) next.focus = told.focus;
        if (told.waits) next.pending = { kind: 'about', question: asking };
        return told.says;
      }
      if (sure) return act(sure);
      if (planned && claim) {
        const { catalog } = await api.call('search_restaurants', { limit: 1 }, { catalog: true, bound: binding(cart) });
        if (!catalog) throw new Problem('MISSING_CATALOG', 'Missing catalog evidence.');
        const orders: Facts['orders'] = [];
        for (const order_id of previous.orders ?? []) orders.push(await api.call('track_order', { order_id }));
        const facts: Facts = { user, previous, cart, filters, choices, orders, pending, catalog, text, openIndex, labelled, hi };
        next.choices = choices;
        let reason: string | undefined;
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const call = await decide(this.provider, facts, claim, reason);
            requestLabel = 'Ask Genie';
            return await execute(call, facts, next, api, {
              find:(search,words)=>find(search,0,words ?? []), save, review: () => review(true), edit: applyEdit, place, eggs,
              tell: async (question, option) => {
                const told = await tell(api, question, text, { user, cart, choices, filters, open: event.openDishId ?? undefined, focus: next.focus ?? (option ? choices[option - 1]?.dish_id : undefined), hi, ...(rules.declared && { told: rules.labels }) });
                if (told.focus) next.focus = told.focus;
                if (told.waits) next.pending = { kind: 'about', question };
                return told.says;
              },
            });
          } catch (error) {
            // Replanning is forbidden after a commit or when a write may have landed.
            if (edited || next.writing || (error instanceof Problem &&
                ['STALE_TURN','STALE_CART','STALE_PREVIEW','EXPIRED_CONFIRMATION','TERMS_CHANGED'].includes(error.code))) throw error;
            reason = error instanceof Problem ? error.code : 'INVALID_CALL';
            delete next.approved;
            if (['GENIE_DAILY','GENIE_BUSY','PROVIDER_UNAVAILABLE'].includes(reason)) {
              note({ fallback: reason === 'GENIE_DAILY' ? 'daily' : reason === 'GENIE_BUSY' ? 'busy' : 'unavailable' });
              notice = away(reason);
              const fallback = parseIntent(text, previous);
              if (fallback.search && !fallback.edit && !rules.labelQuestion) {
                const { restaurant_id, exclude_allergens, ...search } = fallback.filters;
                for (const key of Object.keys(filters) as (keyof SearchInput)[]) if (key !== 'exclude_allergens') delete filters[key];
                Object.assign(filters, search);
                next.parts = fallback.parts;
                return find(filters, 0, fallback.any ?? []);
              }
              return '';
            }
            if (reason === 'CONTEXT_LIMIT' || reason === 'REQUEST_LIMIT') break;
          }
        }
        note({ result: 'blocked' });
        if (reason === 'WHICH_DISH' || reason === 'AMBIGUOUS_TARGET' || reason === 'WRONG_DISH') {
          next.pending = { kind: 'clarify', replace: false };
          return whichDish();
        }
        if (reason === 'WHICH_ORDER' || reason === 'WRONG_ORDER') return pick('Which order do you mean?', 'Kaunsa order?');
        if (reason === 'WHICH_KITCHEN') return pick('Which kitchen do you mean?', 'Kaunsa kitchen?');
        return followUp(facts);
      }
      if (valid && pending?.kind === 'save' && rules.saveLabels) {
        requestLabel = 'Save it in My limits';
        note({ kind: 'allergy' });
        const labels = await this.store.saveAllergens(session, version, previous.bound!);
        cart = await api.call('view_cart');
        next.bound = binding(cart);
        next.choices = choices;
        return pick(`Done. ${join(spoken(labels))} is saved in My limits now.`, `Ho gaya. ${join(spoken(labels), 'aur')} My limits mein save hai.`);
      }
      if (intent.deny || /\b(or|maybe)\b/.test(t) && !intent.search) {
        if (!changed) next.choices = choices;
        return pick("I haven't changed anything. What would you like me to do instead?", 'Maine kuch nahi badla. Toh kya karun?');
      }
      if (rules.clear) return pick("Okay, I've forgotten the allergies from this chat. The ones in My limits still count.", 'Theek hai, is chat ki allergies bhool gaya. My limits wali abhi bhi lagu hain.');
      if (intent.fresh) return pick("Let's start over. What would you like to eat? I still leave out what you avoid.", 'Shuru se dekhte hain. Kya khana hai? Jo aap avoid karte hain, woh nahi dikhaunga.');
      if (intent.track && !intent.cancel) {
        requestLabel = 'Where is my order?';
        note({ kind: 'track' });
        next.choices = choices;
        const orders = await receipts(api, previous.orders);
        next.orders = orders.filter((o, i) => active(o) || i === orders.length - 1).map(o => o.id);
        return track(orders, t, hi);
      }
      if (intent.review && !intent.edit && !intent.cancel && !intent.hypothetical && !rules.approved) {
        requestLabel = 'Checkout';
        return review(true);
      }
      if (intent.anywhere) {
        delete filters.restaurant_id;
        return find(filters);
      }
      if (intent.restaurants.length) {
        requestLabel = 'Look at a kitchen';
        note({ kind: 'search' });
        if (intent.restaurants.length !== 1) return pick('I can look at one kitchen at a time. Which one first?', 'Ek baar mein ek hi kitchen dekh sakta hoon. Pehle kaunsa?');
        const found = await kitchensNamed(api, cart, intent.restaurants[0]!);
        next.choices = choices;
        if (found.length > 1) return pick(`There are ${found.length} with that name: ${join(found.map(k => k.restaurant_name), 'or')}. Which one?`, `Is naam ke ${found.length} hain: ${join(found.map(k => k.restaurant_name), 'ya')}. Kaunsa?`);
        const [kitchen] = found;
        if (!kitchen) return pick(`There's no kitchen by that name in ${user.city}. Say “any kitchen” and I'll look everywhere.`, `${user.city} mein is naam ka koi kitchen nahi hai. “Koi bhi kitchen” bolein toh sab jagah dekhunga.`);
        filters.restaurant_id = kitchen.restaurant_id;
        return find(filters);
      }
      if (intent.more) {
        if (!valid) return pick('What would you like to see?', 'Kya dekhna hai?');
        // After an edit the old menu has been retired. Refresh it against the current basket.
        if (previous.nextOffset === undefined) return find(filters);
        if (previous.nextOffset === null) {
          next.choices = choices;
          next.nextOffset = null;
          return choices.length ? pick("That's everything that fits. Which one would you like?", 'Bas itna hi hai. Kaunsa chahiye?') :
            pick("That's everything. What else would you like to eat?", 'Bas itna hi hai. Aur kya khana hai?');
        }
        return find(filters, previous.nextOffset);
      }
      if (intent.kitchen) {
        requestLabel = 'Look at a kitchen';
        const ids = [...new Set(choices.map(dish => dish.restaurant_id))];
        const id = ids[intent.index!];
        next.choices = choices;
        if (!id) return pick("I can't see that kitchen on the table. Which dish would you like?", 'Table par woh kitchen nahi dikh raha. Kaunsi dish chahiye?');
        filters.restaurant_id = id;
        return find(filters);
      }
      if (intent.question && !intent.search) {
        next.choices = choices;
        return pick("I'm not sure what you mean. I can find dishes, read their labels, and tell you about prices and your orders.", 'Main samjha nahi. Main dishes dhoond sakta hoon, label padh sakta hoon, aur daam ya order ke baare mein bata sakta hoon.');
      }
      if (rules.affirmative && !intent.edit) {
        requestLabel = 'Yes';
        note({ kind: 'confirm' });
        if (!pending) {
          next.choices = choices;
          // Nothing is waiting for a yes, so show the total first. Only a yes to that places an order.
          if (cart.lines.length) return review(true);
          return pick("There's nothing to say yes to yet. What would you like to eat?", 'Abhi haan kehne layak kuch nahi hai. Kya khana hai?');
        }
        if (rules.cheaper && pending.kind === 'cheaper') {
          requestLabel = 'Show me something cheaper';
          filters.quantity = pending.quantity;
          return find(filters);
        }
        if (pending.kind === 'cancel' && rules.approved?.name === 'cancel_order') {
          requestLabel = 'Yes, cancel it';
          note({ kind: 'cancel' });
          const cancelled = await mutate('cancel_order', rules.approved.args);
          note({ result: cancelled.status === 'CANCELLED' ? 'cancelled' : 'blocked' });
          return cancelled.status === 'CANCELLED' ? pick('Your order is cancelled.','Aapka order cancel ho gaya.') : refusal('TOO_LATE_TO_CANCEL', hi)!;
        }
        if (!('quote' in pending) || rules.approved?.name !== 'place_order') return cart.lines.length ? review(true) : whichDish();
        return place(pending);
      }
      if (intent.cancel && pending && 'quote' in pending && /^cancel(?: (?:it|that|this))?$/.test(t)) {
        next.choices = choices;
        return pick("Okay, I haven't ordered it. Your dishes are still there.", 'Theek hai, order nahi kiya. Aapki dishes waise hi hain.');
      }
      if (intent.cancel) {
        requestLabel = 'Cancel my order';
        note({ kind: 'cancel' });
        next.choices = choices;
        const { says, order } = cancelling(await receipts(api, previous.orders), t, hi, cart.lines.length > 0);
        if (order) next.pending = { kind: 'cancel', order };
        return says;
      }
      if (/^(no|nope|nahi|nahin|dismiss|never ?mind|stop|no thanks?|no thank you|nahi chahiye|rehne do)$/.test(t)) {
        next.choices = choices;
        if (pending?.kind === 'save') return pick("Okay, I'll leave it out in this chat only. My limits stay as they are.", 'Theek hai, sirf is chat mein nahi dikhaunga. My limits waise hi hain.');
        requestLabel = 'No';
        return pick('Okay, nothing has changed.','Theek hai, kuch nahi badla.');
      }
      if (line && /less spicy/.test(t)) {
        if (line.spice_level === 0) return pick(`${short(line.dish_name)} isn't spicy at all already.`, `${short(line.dish_name)} mein mirch hai hi nahi.`);
        filters.max_spice = line.spice_level - 1;
        if (/swap|replace/.test(t)) {
          delete filters.query;
          filters.quantity = intent.quantity ?? line.quantity;
          return find(filters);
        }
      }
      if (rules.declared && !intent.search && !intent.edit && !intent.choice && !intent.name && !intent.cuisine && blocked(cart.lines, rules.avoid).length) {
        // A dish on the bill has to go first, and the bill has the button for that. So they stay where they are.
        next.choices = choices;
        return pick("I'll leave that out in this chat.", 'Theek hai, yeh is chat mein nahi dikhaunga.');
      }
      if (intent.search || (!intent.edit && !intent.choice && (intent.name || intent.cuisine || intent.any || changed))) return find(filters);
      if (!intent.edit && !intent.choice) {
        // A word or two that could be a dish. The search knows whether anyone has it.
        if (intent.guess) {
          for (const key of ['cuisine', 'quantity', 'min_spice', 'max_spice'] as const) delete filters[key];
          next.parts = undefined;
          return find({ ...filters, query: intent.guess }, 0, []);
        }
        next.choices = choices;
        return pick('Tell me a dish, a price or a time, and I’ll look for it. For example, “paneer under ₹300”.', 'Dish, daam ya time batayein, main dhoondta hoon. Jaise “paneer ₹300 tak”.');
      }
      if (!cart.lines.length && !choices.length && (valid || !previous.bound)) return whichDish();
      if (!valid && !(supplied && !previous.bound)) return refusal('STALE_CART', hi)!;
      const replace = /swap|replace|switch/.test(t);
      const remove = /remove|take out|delete|hata/.test(t);
      const set = !replace && !remove && /make |double|set |change/.test(t);
      note({ kind: set ? 'quantity' : remove ? 'remove' : replace ? 'replace' : 'add' });
      if (set || remove || replace) {
        const named = cart.lines.length > 1 && (set || remove) ? cart.lines.filter(l => t.includes(kindOf(l.dish_name).toLowerCase())) : [];
        const target = named.length === 1 ? named[0] : line;
        next.choices = choices;
        if (!target) return cart.lines.length ? pick(`Which one do you mean: ${join(cart.lines.map(l => short(l.dish_name)), 'or')}?`, `Kaunsi: ${join(cart.lines.map(l => short(l.dish_name)), 'ya')}?`)
          : pick('Your order is empty. What would you like to eat?', 'Aapka order khaali hai. Kya khana hai?');
        if (set) {
          const quantity = intent.quantity ?? (t.includes('double') ? target.quantity * 2 : undefined);
          if (!quantity) return pick(`How many ${short(target.dish_name)} would you like?`, `Kitne ${short(target.dish_name)} chahiye?`);
          requestLabel = 'Make it ' + quantity;
          return applyEdit({ operation: 'set', line_id: target.line_id, quantity });
        }
        if (remove) {
          requestLabel = 'Take it off my order';
          return applyEdit({ operation: 'remove', line_id: target.line_id });
        }
      }
      const spot = pointedAt<Choice>(text, { choices, lines: [], open: event.openDishId ?? undefined, focus: next.focus }).dishes;
      if (spot.length !== 1) {
        next.choices = choices;
        if (choices.length) next.pending = { kind: 'clarify', replace, quantity: intent.quantity };
        return whichDish();
      }
      return choose(spot[0]!, { quantity: intent.quantity, line: replace ? line : undefined, across: /switch kitchen/.test(t) });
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
        next.message = pick("I can't tell yet whether that worked. Reload the page to check before you try again.", 'Abhi pata nahi chala ki yeh hua ya nahi. Dobara karne se pehle page reload karke dekhein.');
      } else if (error instanceof Problem && error.code === 'ALLERGEN_CONFLICT') {
        const labels = allergen.array().nonempty().safeParse(error.details.conflicting_allergens);
        const has = labels.success ? spoken(labels.data) : [];
        next.message = !has.length ? refusal('ALLERGEN_CONFLICT', hi)!
          : edited ? pick(`Your order has ${join(has)}, and you avoid ${has.length > 1 ? 'them' : 'it'}. Take that dish off before you order.`, `Aapke order mein ${join(has, 'aur')} hai, jo aap avoid karte hain. Order karne se pehle woh dish hata dein.`)
          : pick(`That has ${join(has)}, and you avoid ${has.length > 1 ? 'them' : 'it'}. I haven't changed your order.`, `Ismein ${join(has, 'aur')} hai, jo aap avoid karte hain. Order nahi badla.`);
      } else if (error instanceof Problem && error.code === 'BUDGET_EXCEEDED') {
        const amount = Number(error.details.total_inr);
        const over = rupees(amount - effectiveCap());
        next.pending = { kind: 'cheaper', quantity: requested };
        next.message = pick(`That would make ${rupees(amount)}, which is ${over} over your limit. I haven't changed your order. Shall I look for something cheaper?`,
          `Total ${rupees(amount)} hoga, aapki limit se ${over} zyada. Order nahi badla. Kuch sasta dhoondun?`);
      } else if (!edited && error instanceof Problem && ['GENIE_BUSY', 'GENIE_DAILY', 'PROVIDER_UNAVAILABLE'].includes(error.code)) {
        notice = error.code === 'PROVIDER_UNAVAILABLE' ? refusal(error.code, hi)! : away(error.code);
        next.message = '';
      } else {
        next.message = edited ? pick('Your order has changed, but I couldn\'t show you the total. Say “checkout” to see it.', 'Order badal gaya hai, par total nahi dikha saka. Dekhne ke liye “checkout” bolein.')
          : error instanceof Problem && refusal(error.code, hi) || pick("Something went wrong, and I haven't done that. Please try again.", 'Kuch gadbad ho gayi, yeh nahi hua. Dobara try karein.');
      }
    }
    if (notice) next.away = notice;
    next.message = [notice, next.message].filter(Boolean).join(' ');
    if (rules.declared && !next.writing) {
      const labels = rules.avoid.filter(a => a !== unverified && rules.labels.includes(a) && !user.allergens.includes(a));
      if (labels.length) {
        const names = join(spoken(labels), hi ? 'aur' : 'and');
        const waiting = next.pending || /[?？]\s*$/.test(next.message);
        if (cart && blocked(cart.lines, rules.avoid).length) {
          next.message += pick(` Your order has a dish with ${names}, so take that off before you order.`, ` Order mein ${names} wali dish hai, order karne se pehle hata dein.`);
        } else if (!waiting) {
          // Only for this chat, unless they say yes.
          next.pending = { kind: 'save', labels };
          next.message += pick(` I'll leave out ${names} in this chat. Shall I save that in My limits too?`, ` Is chat mein ${names} wali dishes nahi dikhaunga. Ise My limits mein bhi save karun?`);
        } else if (!labels.every(label => next.message!.includes(label.replaceAll('_', ' ')))) {
          next.message = pick(`I'll leave out ${names}. `, `${names} wali dishes nahi dikhaunga. `) + next.message;
        }
      }
    }
    delete next.approved;
    delete next.saveLabels;
    next.busy = false;
    if (model) {
      next.dialogue = [...(previous.dialogue ?? []).slice(-5), [redact(text, user), next.message]];
    }
    addHistory(next, 'user', requestLabel);
    addHistory(next, 'genie', next.message);
    await save();
    stream.reply(next.message);
    return this.snapshot(session, port, user);
  }
}
const places = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'];
