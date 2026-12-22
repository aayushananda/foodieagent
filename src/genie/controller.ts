import type { Cart, Edit, SearchInput } from '../contract.ts';
import { allergen } from '../catalog.ts';
import { Problem } from '../errors.ts';
import type { Principal } from '../profile.ts';
import { Gateway, type Progress, type Hooks } from './client.ts';
import { binding, cap, current, limits, parseIntent, unverified } from './intent.ts';
import { proposal, type Provider } from './provider.ts';
import { resolveRestaurant, suggestions } from './baskets.ts';
import { Conversations, stale, type Session, type State, type Write, type Result } from './store.ts';

type Event = { version: number; id: string; text: string };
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
    const latest = state.orders?.at(-1);
    if (!latest) return;
    const api = new Gateway(port, this.store, session, version, () => {}, this.hooks);
    return publicOrder(await api.call('track_order', { order_id: latest }));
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
      state.busy = false;
      await this.store.save(session.owner, version, state);
    }
    const valid = current(state, cart);
    const pending = valid ? state.pending : undefined;
    const quote = pending && 'quote' in pending ? pending.quote : undefined;
    const latest = state.orders?.at(-1);
    const order = latest ? await api.call('track_order', { order_id: latest }) : undefined;
    return {
      version, provider: this.provider.label, message: state.message, history: state.history ?? [],
      busy: !!state.busy, uncertain: !!state.writing, cart: visible(cart),
      cap: cap((user.budget_paise ?? Infinity) / 100, state.filters ?? {}), etaLimit: state.filters?.max_eta_minutes,
      avoid: [...new Set([...user.allergens, ...(state.filters?.exclude_allergens ?? [])])],
      pending: pending?.kind, quote: quote && { ...visible(quote), expires: quote.expires_at },
      choices: valid ? (state.choices ?? []).map(d => ({
        name: d.dish_name, restaurant: d.restaurant_name, quantity: d.quantity, total: d.total_inr,
        eta: d.eta_minutes, spice: d.spice_level, diet: d.veg_type, jain: d.jain_friendly,
        allergens: d.allergens, rating: d.dish_rating, cuisine: d.cuisine,
      })) : [],
      order: order && publicOrder(order),
    };
  }

  async turn(session: Session, port: number, user: Principal, event: Event, progress: Progress, stream: Stream) {
    const { owner } = session;
    const thread = await this.store.read(owner);
    if (thread.version !== event.version) throw stale();
    const previous = thread.state;
    const intent = parseIntent(event.text, previous);
    const filters = intent.filters;
    // Persist retirement before planning, even on denial, transport failure or model timeout.
    const next: State = { history: previous.history, orders: previous.orders, filters, parts: intent.parts, busy: true };
    if (!intent.fresh && (previous.unresolvedRestaurant || intent.restaurants.length)) {
      next.unresolvedRestaurant = true;
      delete filters.restaurant_id;
    }
    const version = await this.store.begin(owner, event.version, event.id, next);
    const api = new Gateway(port, this.store, session, version, progress, this.hooks);
    const save = () => this.store.save(owner, version, next);
    const effectiveCap = cap((user.budget_paise ?? Infinity) / 100, filters);
    let cart: Cart;
    let edited = false;
    let requestLabel = 'Check my meal options';
    let requested = 1;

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

    const review = async () => {
      const args = limits(filters);
      const proposed = await proposal(api, this.provider, owner, 'preview_order', args);
      const quote = await api.call('preview_order', proposed, { bound: binding(cart),
        min_spice: filters.min_spice, max_spice: filters.max_spice });
      next.pending = { kind: 'approve', quote };
      next.bound = binding(quote);
      return 'Review ' + terms(quote) + '. ' + rupees(effectiveCap - quote.total_inr) + ' left. Place this order?';
    };
    const unavailableKitchen = 'I couldn’t verify one eligible open restaurant with that name. Which exact kitchen should I check? Say “new search” to consider other restaurants.';
    const find = async (search: SearchInput, combinationOffset = 0) => {
      if (next.unresolvedRestaurant) return unavailableKitchen;
      if (next.parts && (next.parts.length > 3 || next.parts.some(p => p.quantity < 1 || p.quantity > 99))) {
        return 'Which one to three dishes and quantities between 1 and 99 should I check?';
      }
      const args = { ...search, limit: next.parts ? 50 : 3 };
      const proposed = await proposal(api, this.provider, owner, 'search_restaurants', args);
      const result = await suggestions(api, cart, proposed, next.parts, (user.budget_paise ?? Infinity) / 100, rupees);
      const end = combinationOffset + 3;
      next.choices = result.choices.slice(combinationOffset, end);
      next.nextOffset = next.parts ? (end < result.choices.length ? end : null) : result.nextOffset;
      if (!next.choices.length) {
        if (result.limited) return 'The recorded labels cannot verify your restrictions.';
        if (result.alternative) return result.alternative;
        if (search.restaurant_id) return 'No matching meal at that restaurant. Say “new search” to consider other restaurants.';
        return 'No matching open kitchen right now. Which limit would you like to change?';
      }
      return next.choices.length === 1 ? 'I found one option. Select it to review the total.' :
        'Here are ' + next.choices.length + ' options. Which would you like?';
    };

    const run = async () => {
      cart = await api.call('view_cart');
      next.bound = binding(cart);
      const valid = current(previous, cart);
      const pending = valid ? previous.pending : undefined;
      const choices = valid ? previous.choices ?? [] : [];
      const line = intent.lineIndex !== undefined ? cart.lines[intent.lineIndex] :
        cart.lines.length === 1 ? cart.lines[0] : undefined;
      const t = intent.text;
      if (intent.deny || /\b(or|maybe)\b/.test(t)) {
        if (!intent.changed) next.choices = choices;
        return intent.choice ? 'Which one displayed option do you mean?' : 'Which single action would you like me to take?';
      }
      if (t === 'reset chat exclusions') return 'Chat exclusions cleared. Your profile restrictions still apply.';
      if (intent.fresh) return 'Search preferences reset. Your profile and allergen exclusions still apply.';
      if (intent.restaurants.length) {
        requestLabel = 'Check the requested restaurant';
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
      if (intent.asksAboutIngredients && !intent.search) {
        requestLabel = 'Check the recorded ingredients';
        next.choices = choices;
        const selected = intent.index !== undefined ? choices[intent.index] : undefined;
        const items = intent.index !== undefined ? (selected ? [selected] : []) : cart.lines;
        if (!items.length) return 'Which displayed meal should I check?';
        const recorded = new Set(items.flatMap(item => [...item.allergens, ...(item.veg_type === 'egg' ? ['egg'] : [])]));
        const answer = intent.labels.length ? intent.labels.map(label => label + (recorded.has(label) ?
          ' is listed' : ' is not listed')).join(', ') : 'Recorded allergens include ' + ([...recorded].join(', ') || 'none in the record');
        return answer + '. These are catalog labels only. Ingredients and cross-contact cannot be guaranteed.';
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
      if (intent.yes && !intent.edit) {
        requestLabel = 'Yes';
        if (!pending) return 'No active approval. Ask for a preview to review your basket.';
        if ((/cancel/.test(t) && pending.kind !== 'cancel') ||
            (/place/.test(t) && !('quote' in pending)) || (/search/.test(t) && pending.kind !== 'cheaper')) {
          return 'The reply did not match the last question. What would you like to do?';
        }
        if (pending.kind === 'cheaper') {
          requestLabel = 'Find cheaper portions';
          filters.quantity = pending.quantity;
          return find(filters);
        }
        if (pending.kind === 'cancel') {
          if (t.includes('place')) return 'Do you want to cancel the placed order?';
          requestLabel = 'Confirm cancellation';
          const cancelled = await mutate('cancel_order', { order_id: pending.order });
          return cancelled.status === 'CANCELLED' ? 'Your order was cancelled.' : 'Check the current order status.';
        }
        if (!('quote' in pending) || /cancel|search/.test(t)) return 'What would you like to do next?';
        const { quote, challenge } = pending;
        requestLabel = pending.kind === 'extra' ? 'Reconfirm ' + rupees(quote.total_inr) : 'Place this order';
        try {
          const receipt = await mutate('place_order', { confirmation_id: quote.confirmation_id,
            ...(challenge && { challenge_id: challenge, acknowledged_total_inr: quote.total_inr }) });
          next.orders = [...(next.orders ?? []), receipt.order_id];
          return 'Order placed for ' + rupees(receipt.total_inr) + '. Your receipt is ready.';
        } catch (error) {
          if (error instanceof Problem && error.code === 'EXTRA_CONFIRMATION_REQUIRED' &&
              typeof error.details.challenge_id === 'string' && error.details.total_inr === quote.total_inr) {
            next.pending = { kind: 'extra', quote, challenge: error.details.challenge_id };
            return 'No purchase yet. Confirm the exact total of ' + rupees(quote.total_inr) + ' again?';
          }
          throw error;
        }
      }
      if (intent.cancel) {
        requestLabel = 'Check cancellation';
        if (!/^cancel (?:my |the |this |last |my last )?order$/.test(t) || !previous.orders?.length) {
          return 'Do you mean dismiss the preview or cancel the last placed order?';
        }
        const order = previous.orders.at(-1)!;
        const receipt = await api.call('track_order', { order_id: order });
        if (!receipt.can_cancel) return 'This order is ' + receipt.status.toLowerCase() + ' and cannot be cancelled.';
        next.pending = { kind: 'cancel', order };
        return 'Cancel the last order from ' + receipt.restaurant_name + ' for ' + rupees(receipt.total_inr) + '?';
      }
      if (/^(no|dismiss|never mind|stop)$/.test(t)) {
        requestLabel = 'Dismiss';
        return 'Dismissed. No basket or order changes.';
      }
      if (filters.exclude_allergens?.includes(unverified) && t !== 'remove it') {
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
      if (/^(preview|review|checkout|review cart|preview order|preview my order|show my cart)$/.test(t)) {
        requestLabel = 'Review my basket';
        return review();
      }
      if (intent.search || (!intent.edit && !intent.choice && (intent.name || intent.cuisine || intent.changed))) {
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
      if (!valid) return 'The basket changed. Please review it before editing.';
      const clarified = pending?.kind === 'clarify' && intent.choice && !intent.edit ? pending : undefined;
      const replace = /swap|replace|switch/.test(t) || !!clarified?.replace;
      const remove = /remove/.test(t);
      const set = !replace && !remove && /make |double|set |change/.test(t);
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
        const target = intent.index ?? (choices.length === 1 && intent.choice ? 0 : undefined);
        if (target === undefined || !choices[target]) {
          next.choices = choices;
          if (choices.length) next.pending = { kind: 'clarify', replace, quantity: intent.quantity };
          return 'Which displayed option do you mean? Choose by number.';
        }
        const selected = choices[target]!;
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
      requested = edit.quantity ?? 1;
      if (requested > 99 || requested < 1) return 'Choose between 1 and 99 portions.';
      const { line_id, ...safe } = edit;
      const proposed = await proposal(api, this.provider, owner, 'add_to_cart', safe);
      const before = cart.total_inr;
      cart = await mutate('add_to_cart', { ...proposed, ...(line_id && { line_id }),
        cart_id: cart.cart_id, expected_revision: cart.revision, operation_id: event.id });
      edited = true;
      next.bound = binding(cart);
      await save();
      stream.basket(visible(cart));
      if (!cart.lines.length) return 'Removed. Your basket is empty.';
      const delta = cart.total_inr - before;
      const diff = before && delta ? difference(delta) + '. ' : '';
      return diff + await review();
    };

    try {
      next.message = await run();
      if (next.choices && next.choices === previous.choices && !intent.changed && !intent.kitchen) {
        next.nextOffset = previous.nextOffset;
      }
    } catch (error) {
      if (error instanceof Problem && error.code === 'STALE_TURN') throw error;
      if (next.writing) {
        next.message = 'The result is uncertain. Refresh to reconcile before making another change.';
      } else if (error instanceof Problem && error.code === 'ALLERGEN_CONFLICT') {
        const labels = allergen.array().nonempty().safeParse(error.details.conflicting_allergens);
        next.message = labels.success ?
          'The catalog lists an excluded allergen (' + labels.data.join(', ') + '). ' +
            (edited ? 'Review the updated basket.' : 'Basket unchanged.') + ' No order placed.' :
          issues.ALLERGEN_CONFLICT!;
      } else if (error instanceof Problem && error.code === 'BUDGET_EXCEEDED') {
        const total = Number(error.details.total_inr);
        next.pending = { kind: 'cheaper', quantity: requested };
        next.message = rupees(total) + ' is ' + rupees(total - effectiveCap) +
          ' over your limit. Basket unchanged. Search for ' + requested + ' cheaper portions?';
      } else {
        next.message = (edited ? 'Basket updated. No order placed. ' : '') +
          (error instanceof Problem && issues[error.code] || 'I could not complete that request. Check your basket.');
      }
    }
    next.busy = false;
    addHistory(next, 'user', requestLabel);
    addHistory(next, 'genie', next.message);
    await save();
    stream.reply(next.message);
    return this.snapshot(session, port, user);
  }
}
