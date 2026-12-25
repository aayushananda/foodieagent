import { randomUUID } from 'node:crypto';
import type { Cart, Edit, SearchInput, SearchOutput } from '../contract.ts';
import { allergen } from '../catalog.ts';
import { Problem } from '../errors.ts';
import { kindOf, onTheMenu, plainWords } from '../names.ts';
import { listedAllergens } from '../policy.ts';
import type { Principal } from '../profile.ts';
import { inside, isKitchen, limitsOf, meaningOf, noMeat, present, sameKitchen, settled, sortOf, UNLISTED, type Field, type Range, type Sort } from '../wants.ts';
import { join, nowhere, short, tidy as round } from '../why.ts';
import { capital, heat, superlative } from '../wording.ts';
import { actionPolicy, approval, consents, unverified } from './actions.ts';
import { sets } from './baskets.ts';
import { amongThese, asksFor, countsIn, leavesIt, namesOf, onlyCount, otherSize, sides, staying, which, withoutKept, type Which } from './change.ts';
import { anyOfThese, asAsked, asTested, backed, doubts, minus, plus } from './check.ts';
import { Gateway, type Progress, type Hooks } from './client.ts';
import { certainly, noFood, onlyWishes, type Certain, type Sure } from './exact.ts';
import { apartFrom, either, inItsPlace, inTheirWords, instead, leftOver, onTop, ownPart, realKitchens, titleOf, together, type Asked, type Either } from './finding.ts';
import { allergiesIn, eats, minutesIn, priceIn, termsIn } from './heard.ts';
import { binding, cap, current, limits, ofOrder } from './intent.ts';
import { kitchensIn } from './kitchens.ts';
import { language } from './language.ts';
import { blocked, focused, look, valueOf, type Inquiry } from './look.ts';
import { note } from './metrics.ts';
import { asMeant, asSearch, settledAlready, wholeOf } from './meant.ts';
import { active, called, cancelling, publicOrder, statusOf, visible, type Receipt } from './orders.ts';
import type { Change, Find, Plan } from './plan.ts';
import { decide, redact, turnAllowance, type Facts } from './planner.ts';
import type { Provider } from './provider.ts';
import { asks, dishWords, hungry, it, placesIn, tidy } from './read.ts';
import { screen, type Event } from './screen.ts';
import { answerTo, topicOf, withTheirName } from './service.ts';
import { mend } from './spelling.ts';
import { Conversations, stale, type Choice, type Offer, type Option, type Session, type State, type Pending, type Write, type Result } from './store.ts';
import { misfits } from './verify.ts';
import { refusal } from './words.ts';

const rupees = (amount: number) => '₹' + Number(amount.toFixed(2)).toLocaleString('en-IN');
const spoken = (labels: string[]) => labels.map(label => label.replaceAll('_', ' '));
/** Every dish on the order: "double everything", "make both of them three". */
const everyOne = /\b(?:each|everything|(?:them|these|those) all|all of (?:it|them|these|those)|all (?:the |my )?(?:dishes|items)|sab(?:hi|ko)?|har ek|both|dono)\b/;
/** "The dairy one", "the one with nuts" and "dairy wala hata do" are one dish on their order. Whoever can't eat it speaks of more than this dish. */
const oneOfThem = /^(?!.*\b(?:can'?t|cannot|never|nahi kha\w*)\b).*\b(?:the (?:[\w-]+ ){0,3}one\b|waa?l[ai] (?:(?:ko|woh?|yeh?|dish|item) )*(?:hata|nikaa?l|remove|delete|drop|cancel))/;
/** "Dairy wala nahi chahiye" is that dish, and may be every dish like it. */
const oneOrAll = /^(?!.*\bnahi kha\w*\b).*\bwaa?l[ai] (?:nahi|nahin|nai|mat)\b/;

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
      cap: cap((user.budget_paise ?? Infinity) / 100, ofOrder(state)), etaLimit: state.filters?.max_eta_minutes,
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
    const previous = heard(thread.state);
    // What they typed, and the same with its typing mistakes put right. A yes only counts the way it was typed.
    const raw = event.text;
    const text = withTheirName(mend(raw), theirKitchen(previous, event.openDishId));
    const rules = actionPolicy(raw, previous, text);
    const { provider } = this;
    // Whatever the words leave no doubt about is settled here. Only the rest is for the model.
    const open = !!event.openDishId;
    const certain = certainly(text, previous, rules, { open });
    const claim = certain || provider.off ? undefined : turnAllowance(provider);
    const lang = language(text, previous.language);
    const hi = lang === 'hinglish';
    const pick = (en: string, hindi: string) => hi ? hindi : en;
    const and = hi ? 'aur' : 'and';
    const told = previous.filters?.exclude_allergens ?? [];
    // A question about dairy is no wish to avoid it. Naming an allergy always is.
    const onlyAsks = !rules.declared && (certain?.by === 'question' || certain?.by === 'sure');
    const avoiding = (labels: string[]) => present({ ...previous.filters, exclude_allergens: labels as SearchInput['exclude_allergens'] });
    let filters: SearchInput = avoiding(onlyAsks ? told : rules.avoid);
    const avoid = () => filters.exclude_allergens as string[] | undefined ?? [];
    // Persist retirement before planning, even on denial, transport failure or model timeout.
    const next: State = {
      history: previous.history, orders: previous.orders, filters, parts: previous.parts, kept: previous.kept, busy: true, focus: previous.focus,
      language: lang, eggOnly: previous.eggOnly, dialogue: previous.dialogue, allergic: previous.allergic || rules.declared || undefined, met: previous.met, each: previous.each,
      ...(certain?.by === 'yes' && { approved: rules.approved, saveLabels: rules.saveLabels }),
    };
    const version = await this.store.begin(owner, event.version, event.id, next);
    const api = new Gateway(port, this.store, session, version, progress, this.hooks);
    const save = () => this.store.save(owner, version, next);
    const saved = (user.budget_paise ?? Infinity) / 100;
    let cart!: Cart;
    let choices: Choice[] = [];
    let edited = false;
    let requestLabel = 'Look for something to eat';
    let requested = 1;
    /** The line on the bill that they are changing. */
    let changing: string | undefined;
    let away = false;
    /** What still has to be said after the answer itself. */
    let after = '';
    const cannotChat = pick("Genie can't chat right now. Try a dish name, or use the limits above.", 'Genie abhi chat nahi kar sakta. Dish ka naam likhein, ya upar ki limits use karein.');

    /** How spicy or mild they want it, until they have added a dish for that wish. Spice comes in whole steps, so over 2 is at least 3. */
    const spiceWish = () => {
      const { at_least, at_most, over, under } = next.met ? {} : filters.ranges?.spice_level ?? {};
      const [low, high] = [at_least ?? (over === undefined ? undefined : Math.floor(over) + 1), at_most ?? (under === undefined ? undefined : Math.ceil(under) - 1)];
      return low === undefined && high === undefined ? undefined : { at_least: low, at_most: high };
    };
    const forOrder = () => ofOrder({ ...next, filters });
    const priceOf = (search: SearchInput = {}) => cap(Infinity, settled(search));
    async function mutate<N extends Write['name']>(name: N, args: Record<string, unknown>, only?: string[]): Promise<Result<N>> {
      next.writing = { name, args };
      await save();
      const spice = spiceWish();
      try {
        const result = await api.call(name, args, { bound: binding(cart), constraints: limits(forOrder()), ...(spice && { spice: { ...spice, ...(only && { dishes: only }) } }) });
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

    let tracked: Result<'track_order'>[] | undefined;
    /** Every order they can still ask about. One look is enough for a whole turn. */
    const placed = async () => {
      if (!tracked) {
        tracked = [];
        for (const order_id of previous.orders ?? []) tracked.push(await api.call('track_order', { order_id }));
      }
      return tracked;
    };
    const review = async (direct = false) => {
      if (direct) note({ kind: 'review' });
      const spice = spiceWish();
      const off = spice ? cart.lines.filter(line => !inside(line.spice_level, spice)) : [];
      if (off.length) {
        const names = join([...new Set(off.map(line => short(line.dish_name)))], and);
        const asked = heat(spice) ?? 'else';
        return pick(`You asked for something ${asked}, and ${names} ${off.length > 1 ? "aren't" : "isn't"}. Say “any spice is fine” if you still want to order.`,
          `Aapne kuch ${asked} maanga tha, aur ${names} waisa nahi hai. Phir bhi order karna ho toh “any spice is fine” bolein.`);
      }
      const quote = await api.call('preview_order', limits(forOrder()), { bound: binding(cart), ...(spice && { spice }) });
      note({ result: 'review' });
      next.pending = { kind: 'approve', quote };
      next.bound = binding(quote);
      return pick(`Your order is ${rupees(quote.total_inr)} and takes about ${quote.eta_minutes} minutes. Say yes to place it.`,
        `Aapka order ${rupees(quote.total_inr)} ka hai, ${quote.eta_minutes} minute lagenge. Order karne ke liye haan bolein.`);
    };
    const place = async (pending: Extract<Pending, { quote: unknown }>) => {
      note({ kind: 'confirm' });
      next.approved = approval(pending);
      const { quote } = pending;
      requestLabel = pending.kind === 'extra' ? 'Yes, ' + rupees(quote.total_inr) + ' is right' : 'Place this order';
      try {
        const ids = (await placed()).map(publicOrder).filter(active).map(o => o.id);
        const receipt = await mutate('place_order', next.approved.args);
        note({ result: 'placed' });
        next.orders = [...ids, receipt.order_id];
        // A price said in this chat was for this order. Allergies stay.
        if (next.kept?.max_price_inr === undefined) { delete filters.max_price_inr; delete filters.under_inr; }
        return pick(`Your order is placed. It's ${rupees(receipt.total_inr)} and takes about ${receipt.eta_minutes} minutes.`,
          `Order ho gaya. Total ${rupees(receipt.total_inr)} hai, ${receipt.eta_minutes} minute lagenge.`);
      } catch (error) {
        if (error instanceof Problem && error.code === 'EXTRA_CONFIRMATION_REQUIRED' &&
            typeof error.details.challenge_id === 'string' && error.details.total_inr === quote.total_inr) {
          note({ result: 'review' });
          next.pending = { kind: 'extra', quote, challenge: error.details.challenge_id };
          api.evidence.add(2000);
          return pick(`I haven't placed it yet, because it's more than ₹2,000. Shall I place the order for ${rupees(quote.total_inr)}?`,
            `Abhi order nahi hua, kyunki yeh ₹2,000 se zyada hai. ${rupees(quote.total_inr)} ka order kar dun?`);
        }
        throw error;
      }
    };

    let searched = false;
    /** Puts a search on the table. Whatever they avoid stays in it. */
    const use = ({ search, parts, kept }: Asked) => {
      searched = true;
      filters = settled({ ...search, exclude_allergens: [...new Set([...avoid(), ...search.exclude_allergens ?? []])] as SearchInput['exclude_allergens'] });
      // With food on the order, a new price is for the dish they are looking for. What they have set by hand still counts for everything.
      const [price, all = Infinity] = [priceOf(filters), previous.kept?.max_price_inr];
      const newPrice = price !== priceOf(previous.filters) || !!priceIn(text);
      const each = Number.isFinite(price) && (newPrice ? cart.lines.length > 0 && price < all && !forAll.test(text) : previous.each);
      if (each && all < Infinity) kept = { ...kept, max_price_inr: all };
      Object.assign(next, { filters, parts, kept, met: undefined, each: each || undefined, eggOnly: kept.eggs || filters.without?.some(word => plainWords(word) === 'meat') || undefined });
    };
    /** Asks what they mean. Every answer is a button as well. */
    const wonder = ({ asks, options }: Either) => {
      // The dishes stay where they are, unless this answer has just brought new ones.
      next.choices ??= choices;
      next.pending = { kind: 'either', options: options.map(option => {
        // Something they can have again when they pick this one. My limits can only be changed there.
        const wants = [...option.search.with ?? [], ...option.search.with_any ?? []].map(meaningOf).flatMap(m => (m.is === 'allergen' ? m.labels : []));
        const allow = avoid().filter(label => wants.includes(label) && !user.allergens.includes(label as never));
        return { ...option, ...(allow.length && { allow }) };
      }) };
      return asks;
    };

    // The search itself says why nothing fits. Genie passes that on word for word, and offers what would help.
    let inTheWay = '';
    /** Whether a search would open a lid. At night it is enough that one opens in the morning. The table stays as it is meanwhile. */
    const finds = async ({ search, parts }: Pick<Asked, 'search' | 'parts'>) => {
      const all = settled({ ...search, exclude_allergens: [...avoid(), ...search.exclude_allergens ?? []] as SearchInput['exclude_allergens'] });
      if (parts) return (await sets(api, cart, all, parts, user, hi)).choices.length > 0;
      const { total_matches, nothing_fits } = await api.call('search_restaurants', { ...all, limit: 1 }, { catalog: true, bound: binding(cart) });
      return total_matches > 0 || !!nothing_fits?.opens_at;
    };
    const explain = async ({ code, message, enough, instead: other, unanswered }: NonNullable<SearchOutput['nothing_fits']>) => {
      note({ result: 'no_matches' });
      inTheWay = code;
      const price = enough?.max_price_inr;
      let asked: Asked = { search: filters, parts: next.parts, kept: next.kept ?? {} };
      if (unanswered?.length) {
        next.silent = unanswered;
        // Biryani with raita is still biryani.
        if (next.parts) {
          const [first, ...others] = next.parts.filter(part => !unanswered.includes(part.name));
          asked = others.length ? { ...asked, parts: [first!, ...others] } : { ...asked, parts: undefined, search: present({ ...filters, ...(first && { with: [...filters.with ?? [], first.name] }), ...(first && first.quantity > 1 && { quantity: first.quantity }) }) };
        }
        for (const idea of instead(unanswered, asked, [...avoid(), ...user.allergens], hi)) if (await finds(idea.options[0]!)) return message + ' ' + wonder(idea);
        return message + pick(' Nothing else fits your limits either. You can change them above.', ' Aapki limits mein aur kuch bhi nahi hai. Limits upar badal sakte hain.');
      }
      // They avoid it in this chat only, and now they ask for it.
      const wants = [...filters.with ?? [], ...filters.with_any ?? []].filter(word => { const m = meaningOf(word); return m.is === 'allergen' && m.labels.some(label => avoid().includes(label) && !user.allergens.includes(label as never)); });
      if (wants.length) {
        const labels = wants.flatMap(word => { const m = meaningOf(word); return m.is === 'allergen' ? m.labels : []; });
        const without = present({ ...filters, with: filters.with?.filter(word => !wants.includes(word)), with_any: filters.with_any?.filter(word => !wants.includes(word)) });
        const both = either({ ...asked, search: present({ ...filters, exclude_allergens: filters.exclude_allergens?.filter(label => !labels.includes(label)) }) }, { ...asked, search: without }, hi);
        const names = join(spoken([...new Set(labels.filter(label => avoid().includes(label)))]), and);
        if (both) return pick(`You asked me to leave out ${names} in this chat. `, `Aapne is chat mein ${names} mana kiya tha. `) + wonder(both);
      }
      // Nobody has it, and no dish is like it. The rest of what they said still holds.
      if (code === 'NOT_AVAILABLE' && !other && !next.parts) {
        const rest = present({ ...filters, with: undefined, with_any: undefined, cuisine: undefined, query: undefined }) as SearchInput;
        for (const idea of instead([], { ...asked, search: rest }, [...avoid(), ...user.allergens], hi)) if (await finds(idea.options[0]!)) return message + ' ' + wonder(idea);
      }
      if (other) next.pending = { kind: 'instead', dish: kindOf(other.dish_name) };
      else if (price !== undefined && price <= saved) next.pending = { kind: 'widen', price: Math.min(saved, round('price', price)) };
      else if (enough?.max_eta_minutes !== undefined) next.pending = { kind: 'widen', minutes: round('minutes', enough.max_eta_minutes) };
      return message;
    };
    /** Looks for what is on the table now. */
    const find = async (offset = 0): Promise<string> => {
      note({ kind: 'search' });
      const { parts } = next;
      if (parts && (parts.length > 3 || parts.some(p => p.quantity < 1 || p.quantity > 99))) {
        return pick('I can look for up to three dishes at once, from 1 to 99 of each. Which ones should I start with?', 'Ek saath teen dishes tak dhoond sakta hoon, har ek 1 se 99 tak. Pehle kaunsi?');
      }
      // The permission for a search reads what they avoid from the saved conversation.
      await save();
      if (parts) {
        const { choices: found, nothing, absent } = await sets(api, cart, filters, parts, user, hi);
        if (absent) {
          const left = parts.filter(part => !absent.includes(part.name));
          const [{ name, quantity }] = left as [typeof left[number]];
          const names = join(absent, pick('or', 'ya'));
          use({ kept: next.kept ?? {}, ...(left.length > 1 ? { search: filters, parts: left } : { search: { ...filters, with: [...filters.with ?? [], name], ...(quantity > 1 && { quantity }) } }) });
          return nowhere({ one: names, any: names }, { city: user.city }, null, null, hi) + ' ' + await find();
        }
        next.choices = found.slice(offset, offset + page);
        next.nextOffset = offset + page < found.length ? offset + page : null;
        if (nothing) return explain(nothing);
        return pick('Each set comes from one kitchen. Which one would you like?', 'Har set ek hi kitchen se hai. Kaunsa chahiye?');
      }
      const result = await api.call('search_restaurants', { ...filters, limit: page, ...(offset && { offset }) }, { bound: binding(cart), rankByDish: true, ...(hi && { hi }), ...(cart.lines.length && { besides: cart.lines.map(line => line.dish_id) }) });
      if (misfits(result.matches, filters, user).length) throw new Problem('UNPROVEN', 'The dishes do not match the search.');
      next.choices = result.matches;
      next.nextOffset = result.next_offset;
      if (result.nothing_fits) return explain(result.nothing_fits);
      const [first, second] = result.matches;
      if (result.total_matches === 1 && first) {
        next.focus = first.dish_id;
        return pick(`Only one dish fits: ${short(first.dish_name)} from ${first.restaurant_name}, ${rupees(first.total_inr)}. Say “add it” if you'd like it.`,
          `Sirf ek dish mili: ${short(first.dish_name)}, ${first.restaurant_name} se, ${rupees(first.total_inr)}. Chahiye toh “add karo” bolein.`);
      }
      const sort = sortOf(filters);
      if (sort && first && !offset) {
        const alone = second && valueOf(sort.by, first, hi) !== valueOf(sort.by, second, hi) && !['rating', 'price_band'].includes(sort.by);
        const word = superlative(sort.by, sort.down);
        return alone ? pick(`The ${word} is ${short(first.dish_name)} from ${first.restaurant_name}, ${valueOf(sort.by, first, hi)}. Which one would you like?`,
          `Sabse pehle ${short(first.dish_name)}, ${first.restaurant_name} se, ${valueOf(sort.by, first, hi)}. Kaunsa chahiye?`)
          : pick(`Here's what fits, ${word} first. Which one would you like?`, 'Yeh sab aapke liye hai, aapke bataye order mein. Kaunsa chahiye?');
      }
      return pick("Here's what fits. Which one would you like?", 'Yeh sab aapke liye hai. Kaunsa chahiye?');
    };
    const show = (asked: Asked) => { use(asked); return find(); };
    const now = (): Asked => ({ search: filters, parts: next.parts, kept: next.kept ?? {} });
    /** The search on the table without what holds for every search, but in the same kitchen. A follow-up in code starts from this. */
    const mine = () => present({ ...ownPart(filters, next.kept), restaurant_id: filters.restaurant_id }) as SearchInput;
    /** The same search with one thing changed. */
    const again = (change: SearchInput, kept: Asked['kept'] = next.kept ?? {}) => show({ ...now(), search: present({ ...filters, ...change }), kept });

    /** The message without what the model has put aside as a thing of its own. */
    let mainly = text;
    const finding = async (given: Find, guess: boolean): Promise<string> => {
      let plan = guess ? backed(given, mainly, previous.filters ?? {}, previous.kept ?? {}) : given;
      if (plan.more && guess) {
        // "More, but cheaper" is a new search.
        const { missing, turned, bounds } = doubts(mainly, filters, next.parts);
        if (missing.length || turned.length || Object.keys(bounds).length) {
          const elsewhere = [...plan.search.with ?? [], ...plan.search.with_any ?? []].some(isKitchen);
          plan = { ...plan, more: false, search: { ...(elsewhere ? ownPart(filters, next.kept) : mine()), ...plan.search }, parts: plan.parts ?? next.parts };
        }
      }
      if (guess) plan = onTop(mainly, inItsPlace(mainly, plan, mine()), mine(), next.parts);
      if (plan.more) {
        next.turned = 'more';
        // After an edit the old menu has been retired. Refresh it against the current basket.
        if (previous.nextOffset === undefined || !current(previous, cart)) return find();
        if (previous.nextOffset !== null) return find(previous.nextOffset);
        next.choices = choices;
        next.nextOffset = null;
        return choices.length ? pick("That's everything that fits. Which one would you like?", 'Bas itna hi hai. Kaunsa chahiye?')
          : pick("That's everything. What else would you like to eat?", 'Bas itna hi hai. Aur kya khana hai?');
      }
      if (guess) {
        // A word such as "their" or "keep" is no food, whatever a model makes of it.
        const food = (words?: string[]) => words?.filter(word => !noFood(word));
        const { with: all = [], with_any: any = [] } = plan.search;
        if ([...all, ...any].some(noFood)) {
          plan = { ...plan, search: present({ ...plan.search, with: food(all), with_any: food(any) }) };
          // Nobody knows how big a dish is.
          const size = [...all, ...any].some(word => /\b(?:big|small|large)/.test(word)) ? answerTo('size', hi) : '';
          if (!Object.keys(ownPart(plan.search, next.kept)).length && !plan.parts && !plan.always && !plan.free.length) { next.choices = choices; return size || lost(); }
          if (size) after += ' ' + size;
        }
        // No dish is two dishes at once. "Dal makhani with jeera rice" is a set.
        const whole = [...new Set((plan.search.with ?? []).map(plainWords))].filter(word => onTheMenu.has(word));
        if (whole.length > 1 && !plan.parts) plan = { ...plan, search: present({ ...plan.search, with: plan.search.with!.filter(word => !whole.includes(plainWords(word))) }), parts: whole.map(name => ({ name, quantity: 1 })) };
      }
      let asked = together(plan, avoid(), next.kept);
      let spare: number | undefined;
      if (guess) {
        const talk = (previous.dialogue ?? []).slice(-2).flat().join(' ');
        const close = [...choices, ...[...talk.matchAll(/\b[A-Z]\w*(?: [A-Z]\w*)? \d+\b/g)].map(([restaurant_name]) => ({ restaurant_name }))];
        asked.search = realKitchens(asked.search, text, { last: previous.filters ?? {}, kitchen: kitchenName(), choices: close, bill: cart.restaurant_name });
        const { question, spare: number, ...checked } = inTheirWords(mainly, asked, hi, plan.free);
        next.kept = asked.kept;
        if (question) return wonder(question);
        asked = checked;
        spare = number;
      }
      const nowhere = await inOneKitchen(asked);
      if (nowhere) return nowhere;
      const { price, above } = beyondCap(asked.search);
      const says = await show(asked);
      // "Swap it for something under 200" is a search for now. The dish that they pick then takes the place of the one they have.
      if (guess && cart.lines.length && next.choices?.length && !next.pending && asksFor(text, 'swap') && /\b(?:swap|switch|replace|exchange|badal\w*|jagah)\b/i.test(text)) {
        const line = lineOf({ do: 'change', what: 'swap', words: [] }, sides(text)?.out);
        if (typeof line !== 'string') next.pending = { kind: 'clarify', replace: true, quantity: countsIn(text).find(n => n > 1), line: line.line_id };
      }
      if (spare !== undefined && !next.pending) after += ' ' + whatFor(spare, asked);
      if (!above) return says;
      return next.choices?.length ? pick(`Your saved cap is ${rupees(saved)}, so I looked up to that. `, `Aapka saved cap ${rupees(saved)} hai, isliye wahin tak dekha. `) + says
        // Only when that helps. Nobody gets a dish that isn't there for a higher price.
        : says + (price && inTheWay === 'BUDGET_EXCEEDED' ? pick(' You can raise your cap in My limits.', ' Cap aap My limits mein badha sakte hain.') : '');
    };
    /** A price above the saved cap never counts, and nobody should wonder why. */
    const beyondCap = (search: SearchInput) => {
      const price = Math.min(search.max_price_inr ?? Infinity, search.under_inr ?? Infinity);
      return { price, above: Number.isFinite(price) && price > saved };
    };
    /** A number that has no place in the search yet. */
    const whatFor = (n: number, asked: Asked) => {
      const { max_price_inr, under_inr } = asked.search;
      if (n >= 50 && max_price_inr === undefined && under_inr === undefined) {
        wonder({ asks: '', options: [{ label: 'Up to ' + rupees(n), search: { ...filters, max_price_inr: n } }] });
        return pick(`Is ${n} the most you want to pay?`, `${n} aapki price limit hai?`);
      }
      if (n >= 1 && n <= 99 && !asked.parts) {
        wonder({ asks: '', options: [{ label: n === 1 ? '1 portion' : n + ' portions', search: { ...filters, quantity: n } }] });
        return pick(`Is ${n} the number of portions?`, `${n} portions chahiye?`);
      }
      return pick(`I didn't use the ${n}. What is it for?`, `${n} kis liye hai?`);
    };

    let places: NonNullable<SearchOutput['catalog']> | undefined;
    const kitchens = async () => (places ??= (await api.call('search_restaurants', { limit: 1 }, { catalog: true, bound: binding(cart) })).catalog!).kitchens;
    const kitchenName = () => choices.find(dish => dish.restaurant_id === previous.filters?.restaurant_id)?.restaurant_name ?? (previous.filters?.restaurant_id ? previous.kitchen : undefined);
    /** "From Dosa Point 12" is one kitchen, and its own table. Says so when no kitchen has that name. */
    const inOneKitchen = async (asked: Asked): Promise<string | null> => {
      const { search } = asked;
      const named = [...search.with ?? [], ...search.with_any ?? []].filter(isKitchen);
      if (!named.length) return null;
      const all = await kitchens();
      const unknown = named.find(word => !all.some(k => sameKitchen(k.restaurant_name, word)));
      const others = (words?: string[]) => words?.filter(word => !named.includes(word));
      const rest = present({ ...search, with: others(search.with), with_any: others(search.with_any) });
      if (unknown) {
        const name = unknown.replace(/\b[a-z]/g, letter => letter.toUpperCase());
        const said = pick(`There's no kitchen called ${name} in ${user.city}.`, `${user.city} mein ${name} naam ka koi kitchen nahi hai.`);
        if (!Object.keys(ownPart(rest, asked.kept)).length && !asked.parts) { next.choices = choices; return said + pick(' What would you like to eat?', ' Kya khana hai?'); }
        return said + ' ' + wonder({ asks: pick('Shall I look everywhere?', 'Sab jagah dekhun?'), options: [{ label: 'Look everywhere', search: rest, ...(asked.parts && { parts: asked.parts }) }] });
      }
      const [only, ...more] = named.length === 1 ? all.filter(k => sameKitchen(k.restaurant_name, named[0]!)) : [];
      if (only && !more.length) {
        asked.search = { ...rest, restaurant_id: only.restaurant_id };
        next.kitchen = only.restaurant_name;
      }
      return null;
    };

    const applyEdit = async (edit: Edit, id = event.id, names?: string) => {
      note({ kind: edit.operation === 'set' ? 'quantity' : edit.operation ?? 'add' });
      requested = edit.quantity ?? 1;
      changing = edit.line_id;
      if (requested > 99 || requested < 1) return pick('Pick a number from 1 to 99.','1 se 99 ke beech number batayein.');
      const selected = edit.dish_id ? choices.find(d => d.dish_id === edit.dish_id) : undefined;
      if (edit.dish_id) {
        if (!selected) throw new Problem('STALE_CART', 'Check the basket.');
        const menu = await api.call('get_menu', { restaurant_id: selected.restaurant_id }, { bound: binding(cart) });
        const currentMeal = menu.dishes.find(d => d.dish_id === (selected.items?.[0] ?? selected).dish_id);
        const { price_inr, dish_name } = selected.items?.[0] ?? selected;
        if (!currentMeal || currentMeal.price_inr !== price_inr || currentMeal.dish_name !== dish_name) {
          delete next.choices;
          throw new Problem('TERMS_CHANGED', 'Refresh the menu.');
        }
      }
      const line = cart.lines.find(l => l.line_id === edit.line_id);
      const before = cart.lines.map(l => l.dish_id);
      const added = [edit.dish_id, ...(edit.additional_items ?? []).map(item => item.dish_id)].filter(dish => dish !== undefined).filter(dish => !before.includes(dish));
      cart = await mutate('add_to_cart', { ...edit, cart_id: cart.cart_id, expected_revision: cart.revision, operation_id: id }, edit.dish_id ? added : undefined);
      edited = true;
      if (edit.dish_id) {
        next.met = true;
        // That price was for this dish. It is no limit for the next one.
        next.filters = filters = forOrder();
        delete next.each;
      }
      delete next.choices;
      next.bound = binding(cart);
      next.focus = edit.dish_id ?? (edit.operation === 'set' ? line?.dish_id : undefined);
      await save();
      stream.basket(visible(cart));
      const name = names ?? (selected?.items ? join(selected.items.map(d => (d.quantity > 1 ? d.quantity + ' ' : '') + short(d.dish_name)), and)
        : (edit.operation !== 'set' && requested > 1 ? requested + ' ' : '') + short((selected ?? line)?.dish_name ?? ''));
      const did = edit.operation === 'remove' ? pick(`I've taken ${name} off your order.`, `${name} order se hata diya.`)
        : edit.operation === 'set' ? pick(`That's ${names ?? `${requested} ${name}`} now.`, `Ab ${names ?? `${requested} ${name}`} hain.`)
        : edit.operation === 'replace' ? pick(`Your order now has ${name} instead.`, `Uski jagah ab ${name} hai.`)
        : requested > 1 || selected?.items ? pick(`${name} are on your order.`, `${name} order mein add ho gaye.`) : pick(`${name} is on your order.`, `${name} order mein add ho gaya.`);
      if (!cart.lines.length) return did + ' ' + pick("It's empty now.", 'Ab order khaali hai.');
      return did + ' ' + await review();
    };
    /** Puts a dish from the table on the order, or in the place of one that is there. `across` is a yes to another kitchen. */
    const choose = async (selected: Choice, { quantity, line, across = false }: { quantity?: number; line?: Cart['lines'][number]; across?: boolean } = {}) => {
      // Two portions stay two, unless they name another number.
      const edit: Edit = { ...(line && { operation: 'replace' as const, line_id: line.line_id }), dish_id: selected.dish_id, quantity: quantity ?? (line && selected.quantity === 1 ? line.quantity : selected.quantity) };
      next.choices = choices;
      const conflicts = blocked(selected.items ?? [selected], avoid());
      if (conflicts.length) throw new Problem('ALLERGEN_CONFLICT', 'Blocked selection.', 409, { conflicting_allergens: conflicts });
      if (next.each && selected.total_inr > priceOf(filters)) {
        changing = line?.line_id;
        throw new Problem('BUDGET_EXCEEDED', 'More than they want to pay for it.', 409, { total_inr: selected.total_inr, own: priceOf(filters) });
      }
      if (line && cart.lines.some(other => other.dish_id === selected.dish_id)) {
        next.pending = { kind: 'clarify', replace: true, line: line.line_id, quantity };
        return pick(`${short(selected.dish_name)} is on your order already. Which other dish would you like?`, `${short(selected.dish_name)} order mein pehle se hai. Uski jagah kaunsi dish?`);
      }
      if (selected.items) {
        if (quantity) return pick('That one is a set of dishes. How many of each would you like?', 'Yeh dishes ka set hai. Har ek kitni chahiye?');
        edit.dish_id = selected.items[0]!.dish_id;
        edit.quantity = selected.items[0]!.quantity;
        edit.additional_items = selected.items.slice(1).map(({ dish_id, quantity }) => ({ dish_id, quantity }));
      }
      const other = !!cart.lines.length && selected.restaurant_id !== cart.restaurant_id && !(line && cart.lines.length === 1 && across);
      if (cart.lines.length && selected.restaurant_id !== cart.restaurant_id) {
        if (!across) {
          next.pending = { kind: 'switch', dish: selected.dish_id, quantity: edit.quantity! };
          return pick(`${short(selected.dish_name)} is from ${selected.restaurant_name}, and one order comes from one kitchen. Shall I empty your order and start a new one with it?`,
            `${short(selected.dish_name)} ${selected.restaurant_name} se hai, aur ek order ek hi kitchen se aata hai. Order khaali karke isse naya shuru karun?`);
        }
        edit.switch_restaurant = true;
        if (other) { delete edit.operation; delete edit.line_id; }
      }
      requestLabel = (line ? 'Swap it for ' : 'Add ') + (selected.items ? '' : edit.quantity! > 1 ? edit.quantity + ' ' : '') + selected.dish_name;
      return applyEdit(edit);
    };
    const whichDish = () => {
      if (!choices.length && previous.choices?.length && !current(previous, cart)) return refusal('STALE_CART', hi)!;
      if (!choices.length && !cart.lines.length) return pick('There are no dishes in front of us yet. What would you like to eat?', 'Abhi saamne koi dish nahi hai. Kya khana hai?');
      if (choices[0]?.items) return pick('Which set would you like? You can say “the first one”.', 'Kaunsa set chahiye? “Pehla wala” bol sakte hain.');
      return pick('Which dish do you mean? You can say its name, or “the second one”.', 'Kaunsi dish? Naam bolein, ya “doosra wala”.');
    };
    const oneOf = (rows: { dish_id: string; dish_name: string }[]) => {
      const names = new Map<string, string>();
      for (const { dish_name, dish_id } of rows) if (!names.has(short(dish_name))) names.set(short(dish_name), dish_id);
      const few = names.size > 1 && names.size <= 3;
      if (next.pending?.kind === 'clarify') next.pending = { ...next.pending, among: few ? [...names.values()] : undefined };
      return few ? pick(`Which one do you mean: ${join([...names.keys()], 'or')}?`, `Kaunsi: ${join([...names.keys()], 'ya')}?`) : whichDish();
    };
    const near = () => ({ open: event.openDishId ?? undefined, focus: next.focus });

    const act = async (wish: Sure): Promise<string> => {
      next.choices = choices;
      switch (wish.does) {
        case 'refuse': return pick('Okay. What else would you like?', 'Theek hai. Aur kya chahiye?');
        case 'agree': {
          const offer = previous.pending as Offer;
          if (offer.kind === 'add' || offer.kind === 'switch') {
            const liked = choices.find(d => d.dish_id === offer.dish);
            return liked ? choose(liked, { quantity: offer.quantity, across: offer.kind === 'switch' }) : whichDish();
          }
          if (offer.kind === 'instead') {
            requestLabel = 'Show me ' + offer.dish;
            // It was found within their limits, and it stays within them. The nearest to what they asked for comes first, such as the mildest.
            const { quantity, ...own } = mine();
            const [short] = Object.entries(own.ranges ?? {}) as [Field, Range][];
            const nearest = short && { sort_by: short[0], sort_order: (short[1].at_least ?? short[1].over) === undefined ? 'asc' as const : 'desc' as const };
            return show(together({ search: present({ ...limitsOf(own), restaurant_id: own.restaurant_id, quantity, with: [offer.dish], ...nearest }) as SearchInput, free: [] }, avoid(), next.kept));
          }
          if (offer.kind !== 'widen') return whichDish();
          const { price, minutes } = offer;
          if (price !== undefined) requestLabel = 'Raise it to ' + rupees(price);
          if (minutes !== undefined) requestLabel = 'Allow ' + minutes + ' minutes';
          const kept = { ...next.kept, ...(price !== undefined && next.kept?.max_price_inr !== undefined && { max_price_inr: next.each ? Math.max(price, next.kept.max_price_inr) : price }), ...(minutes !== undefined && next.kept?.max_eta_minutes !== undefined && { max_eta_minutes: minutes }) };
          return again({ ...(price !== undefined && { under_inr: undefined, max_price_inr: price }), ...(minutes !== undefined && { max_eta_minutes: minutes }) }, kept);
        }
        case 'widen': {
          requestLabel = wish.stars ? 'Any rating' : wish.taste ? 'Any spice' : wish.price ? 'Any price' : 'No hurry';
          if (wish.stars) {
            const { dish_rating: _dish, rating: _kitchen, ...ranges } = filters.ranges ?? {};
            filters = present({ ...filters, ranges: Object.keys(ranges).length ? ranges : undefined, ...(['dish_rating', 'rating'].includes(filters.sort_by ?? '') && { sort_by: undefined, sort_order: undefined }) });
          }
          if (wish.taste) {
            const { spice_level: _spice, ...ranges } = filters.ranges ?? {};
            filters = present({ ...filters, ranges: Object.keys(ranges).length ? ranges : undefined, ...(filters.sort_by === 'spice_level' && { sort_by: undefined, sort_order: undefined }) });
          }
          const kept = { ...next.kept };
          if (wish.price) delete kept.max_price_inr;
          if (wish.minutes) delete kept.max_eta_minutes;
          const result = await again({ ...(wish.price && { max_price_inr: undefined, under_inr: undefined }), ...(wish.minutes && { max_eta_minutes: undefined }) }, kept);
          return wish.price && Number.isFinite(saved) ? pick(`Okay, any price up to your saved cap of ${rupees(saved)}. `, `Theek hai, aapke saved cap ${rupees(saved)} tak koi bhi daam. `) + result : result;
        }
        case 'anywhere': {
          requestLabel = 'From any kitchen';
          const others = (words?: string[]) => words?.filter(word => !isKitchen(word));
          return again({ restaurant_id: undefined, with: others(filters.with), with_any: others(filters.with_any), without: others(filters.without) });
        }
        case 'eggs': return eggs(wish.only);
        case 'allow': {
          note({ kind: 'allergy' });
          const mine = wish.labels.filter(label => user.allergens.includes(label as never));
          const names = (labels: string[]) => join(spoken(labels), and);
          if (mine.length) return pick(`You avoid ${names(mine)} in My limits, so I keep it out. You can change that there.`, `My limits mein ${names(mine)} avoid karna likha hai, isliye nahi dikhaunga. Wahan badal sakte hain.`);
          const out = wish.labels.filter(label => told.includes(label as never));
          if (!out.length) return pick(`I wasn't leaving out ${names(wish.labels)}. What would you like to eat?`, `${capital(names(wish.labels))} par koi rok nahi thi. Kya khana hai?`);
          next.pending = { kind: 'lift', labels: out };
          return pick(`Shall I stop leaving out ${names(out)}?`, `${capital(names(out))} wali dishes bhi dikhaun?`);
        }
        case 'like': {
          const { one } = which(text, choices, near());
          if (!one) return whichDish();
          next.focus = one.dish_id;
          next.pending = { kind: 'add', dish: one.dish_id };
          return pick(`Good choice. Shall I add ${short(one.dish_name)} to your order?`, `Badhiya. ${short(one.dish_name)} order mein add karun?`);
        }
        case 'choose': {
          const clarified = previous.pending?.kind === 'clarify' ? previous.pending : undefined;
          // Genie has just said two or three names. "The first one" is the first of those.
          const said = clarified?.among && which(text, clarified.among.flatMap(id => choices.filter(choice => choice.dish_id === id)), near());
          const { one, among } = said?.one ? said : which(text, choices, near());
          if (!one) {
            if (choices.length) next.pending = clarified ?? { kind: 'clarify', replace: false, quantity: wish.quantity };
            return oneOf(among);
          }
          const line = clarified?.replace ? cart.lines.find(line => line.line_id === clarified.line) ?? (cart.lines.length === 1 ? cart.lines[0] : undefined) : undefined;
          return choose(one, { quantity: wish.quantity ?? clarified?.quantity, line });
        }
      }
    };
    /** Eggs are fine, or only eggs and no meat. */
    const eggs = (only: boolean): Promise<string> | string => {
      note({ kind: 'allergy' });
      next.choices = choices;
      if (user.allergens.includes('egg')) return pick('You avoid egg in My limits, so I keep it out. You can change that there.', 'My limits mein anda avoid karna likha hai. Wahan badal sakte hain.');
      if (user.diet === 'veg' || user.diet === 'jain') return pick(`Your diet in My limits is ${user.diet === 'jain' ? 'Jain' : 'vegetarian'}, so I keep eggs out. You can change that there.`,
        `My limits mein aapki diet ${user.diet === 'jain' ? 'Jain' : 'vegetarian'} hai, isliye anda nahi dikhaunga. Wahan badal sakte hain.`);
      if (told.includes('egg')) {
        next.pending = { kind: 'lift', labels: ['egg'] };
        return pick('Shall I stop leaving out egg?', 'Ande wali dishes bhi dikhaun?');
      }
      if (!filters.veg_only && !filters.jain_only && !only) return pick("Eggs are fine already. Nothing is keeping them off your table.", 'Ande par koi rok nahi hai.');
      requestLabel = 'Eggs are fine, but no meat';
      const { veg_only: _veg, jain_only: _jain, ...kept } = next.kept ?? {};
      return again({ veg_only: undefined, jain_only: undefined }, { ...kept, eggs: true });
    };

    /** Something they can have again. Only what they named in this chat, and only after a yes. */
    const allow = (words: string[]): Promise<string> | string => {
      const meant = words.map(meaningOf);
      const meat = meant.some(m => m.is === 'mark' && (m.mark === 'nonveg' || m.mark === 'meat')) && /\b(?:meat|non[ -]?veg\w*|chicken|mutton|fish)\b/i.test(text);
      const labels = meant.flatMap(m => (m.is === 'allergen' ? m.labels : [])).filter(label => rules.labels.includes(label as never));
      if (rules.changed || (!labels.length && !meat)) throw new Problem('NOT_A_CHANGE', 'Nothing here is allowed again.');
      if (labels.includes('egg') && !told.includes('egg' as never)) return eggs(false);
      if (labels.length) return act({ does: 'allow', labels });
      if (user.diet !== 'nonveg') return pick(`Your diet in My limits is ${user.diet === 'jain' ? 'Jain' : user.diet === 'veg' ? 'vegetarian' : 'eggs but no meat'}, so I keep meat out. You can change that there.`, 'My limits mein aapki diet mein meat nahi hai, isliye nahi dikhaunga. Wahan badal sakte hain.');
      requestLabel = 'Meat is fine again';
      const { veg_only: _veg, jain_only: _jain, eggs: _eggs, ...kept } = next.kept ?? {};
      return again({ veg_only: undefined, jain_only: undefined, without: filters.without?.filter(word => plainWords(word) !== 'meat') }, kept);
    };

    const spot = (label: string | undefined, letter: string) => { const n = Number(new RegExp(`^${letter}(\\d+)$`, 'i').exec(label ?? '')?.[1]); return n >= 1 ? n - 1 : undefined; };
    type Waiting = Extract<Pending, { kind: 'change' }>;
    /** "Which one do you mean?" about dishes on their order. The change waits for the answer. */
    const whichLine = (waiting: Omit<Waiting, 'kind' | 'among'>, lines = cart.lines) => {
      const labels = namesOf(cart.lines);
      const among = cart.lines.flatMap(({ line_id }, i) => (lines.some(line => line.line_id === line_id) ? { line: line_id, label: labels[i]! } : []));
      next.pending = { kind: 'change', ...waiting, among };
      const names = join(among.map(({ label }) => label), hi ? 'ya' : 'or');
      return waiting.what === 'keep' ? pick(`Which one should stay: ${names}?`, `Kaunsi rakhni hai: ${names}?`) : pick(`Which one do you mean: ${names}?`, `Kaunsi: ${names}?`);
    };
    const notThere = (word: string) => pick(`There's no ${word} on your order. It has ${join([...new Set(cart.lines.map(l => short(l.dish_name)))])}.`, `Aapke order mein ${word} nahi hai. Usmein ${join([...new Set(cart.lines.map(l => short(l.dish_name)))], 'aur')} hai.`);
    /** The dish on their order that a change is about, or what to say when that isn't clear. */
    const lineOf = (plan: Change, words?: string, waiting?: Omit<Waiting, 'kind'>): Cart['lines'][number] | string => {
      if (!cart.lines.length) return pick('Your order is empty. What would you like to eat?', 'Aapka order khaali hai. Kya khana hai?');
      const hint = cart.lines[spot(plan.line, 'B') ?? -1];
      const meant: Which<Cart['lines'][number]> = words ? which(words, cart.lines, { focus: next.focus }) : { among: [] };
      if (meant.nowhere) return pick(`Your order has ${cart.lines.length === 1 ? 'only one dish' : `only ${cart.lines.length} dishes`}: ${join(cart.lines.map(l => short(l.dish_name)))}.`, `Aapke order mein sirf ${join(cart.lines.map(l => short(l.dish_name)), 'aur')} hai.`);
      if (meant.word) return notThere(meant.word);
      // "Mirch wala nahi chahiye" is about no dish on their order when none of them is spicy, and "the Chaat Point 23 dishes" only about that kitchen's.
      const others = words ? kitchensIn(words) : [];
      if ((others.length && !others.some(name => sameKitchen(name, cart.restaurant_name ?? ''))) || (meant.none && (cart.lines.length > 1 || !/\b(?:remove|delete|drop|get rid of|take|make|set|change|swap|replace|hata\w*|nikaa?l\w*|cancel)\b/.test(tidy(words!))))) {
        return pick(`Nothing on your order fits that. It has ${join([...new Set(cart.lines.map(l => short(l.dish_name)))])}.`, `Aapke order mein aisa kuch nahi hai. Usmein ${join([...new Set(cart.lines.map(l => short(l.dish_name)))], 'aur')} hai.`);
      }
      const one = meant.one ?? (cart.lines.length === 1 ? cart.lines[0] : undefined);
      // "Take one off" says nothing about which, when there are two.
      const any = !!words && cart.lines.length > 1 && (/\b(?:one|1) of (?:them|these|those|the (?:dishes|items|two))\b|\b(?:in|un|do) ?(?:me|mein|no mein) se (?:ek|koi)\b/.test(tidy(words)) || (/\b(?:one|ek|1)\b/.test(tidy(words)) && asksFor(words, 'remove') && !it.test(tidy(words)))) && !termsIn(words).length && !placesIn(tidy(words), 6).length;
      return !one || any || (hint && hint !== one) ? (waiting ? whichLine(waiting, one || any || meant.among.length < 2 ? cart.lines : meant.among) : '') : one;
    };
    /** Another number of portions of these dishes, or none at all. "Take one off" leaves the other portions where they are. */
    const resize = async (lines: Cart['lines'], { what, count, times }: Pick<Waiting, 'count' | 'times'> & { what: 'set' | 'more' | 'less' | 'remove' }): Promise<string> => {
      let says = '';
      const wanted = lines.map(({ line_id, dish_name, quantity: has }) => ({ line_id, name: short(dish_name),
        quantity: Math.max(0, what === 'remove' ? (count && count < has ? has - count : 0) : times ? has * times : what === 'set' ? count! : has + (what === 'more' ? 1 : -1) * (count ?? 1)) }));
      const names = lines.length > 1 ? join(wanted.map(({ name, quantity }) => (quantity ? quantity + ' ' : '') + name), and) : undefined;
      for (const [i, { line_id, quantity }] of wanted.entries()) {
        requestLabel = quantity ? 'Make it ' + quantity : 'Take it off my order';
        try {
          says = await applyEdit(quantity ? { operation: 'set', line_id, quantity } : { operation: 'remove', line_id }, i ? randomUUID() : event.id, names);
        } catch (error) {
          // "Make both of them ten" is too much for the second one. Then the first stays as it was, too.
          for (const { line_id, quantity } of lines.slice(0, i)) await applyEdit({ operation: 'set', line_id, quantity }, randomUUID());
          throw error;
        }
      }
      return says;
    };
    /** "Remove everything except the rice." Null when that is about the dishes on the table. */
    const keepOnly = async (words: string): Promise<string | null> => {
      const { lines } = cart;
      const [n, ...more] = countsIn(words);
      const bare = onlyCount(words) !== undefined;
      if (bare && lines.length === 1) return resize(lines, { what: 'set', count: Math.min(n!, lines[0]!.quantity) });
      const found = words.split(/\s*(?:[,&]|\b(?:and|aur|plus)\b)\s*/).filter(Boolean).map(part => which(part, lines, { focus: next.focus }));
      const missing = found.find(({ word }) => word)?.word;
      if (missing) return notThere(missing);
      const kept = found.flatMap(({ one, among }) => one ?? among);
      // "Take out everything that isn't vegetarian" can be about the table as well. Nothing goes by a guess.
      const unsure = choices.length > 0 && !/\b(?:order|cart|basket|bill)\b/.test(tidy(text)) && (/\b(?:dishes|ones|options|items|food|meals|kitchens?|wal[ei]|cheezein)\b/.test(words) || termsIn(words).some(term => term.sort || term.meaning!.is !== 'name'));
      if (unsure) {
        const gone = lines.filter(line => !kept.includes(line));
        if (!kept.length || !gone.length) return null;
        next.pending = { kind: 'change', what: 'remove', all: gone.map(({ line_id }) => line_id) };
        const names = join(gone.map(line => short(line.dish_name)), and);
        return pick(`Shall I take ${names} off your order?`, `${names} order se hata dun?`);
      }
      if (bare || !kept.length || found.some(({ one, among }) => !one && !among.length)) return whichLine({ what: 'keep' });
      // "Keep only one of the rice" is about its portions as well.
      const fewer = kept.length === 1 && n && !more.length && n < kept[0]!.quantity ? n : undefined;
      const says = !fewer || kept.length < lines.length ? await keep(kept) : '';
      return fewer ? resize(cart.lines, { what: 'set', count: fewer }) : says;
    };
    const keep = async (kept: Cart['lines']): Promise<string> => {
      const gone = cart.lines.filter(line => !kept.some(({ line_id }) => line_id === line.line_id));
      if (gone.length) return resize(gone, { what: 'remove' });
      const names = [...new Set(cart.lines.map(l => short(l.dish_name)))];
      return pick(`Your order already has nothing but ${join(names)}.`, `Aapke order mein ${join(names, 'aur')} ke alawa kuch nahi hai.`);
    };
    /** The answer to "Which one do you mean?" and "How many would you like?" finishes the change that waits. Undefined when they talk about something else. */
    const finish = async ({ kind: _kind, among, ...waiting }: Waiting): Promise<string | undefined> => {
      const { what, times, wish = '' } = waiting;
      // "Yes, place the order" is a yes to something else.
      const yes = (certain?.by === 'yes' && /^(?:yes(?: please)?|haan|han|ji haan|haan ji)$/.test(tidy(text).replace(/[.!]+$/, ''))) || (certain?.by === 'sure' && certain.sure.does === 'agree');
      const line = cart.lines.find(({ line_id }) => line_id === waiting.line);
      const dish = choices.find(({ dish_id }) => dish_id === waiting.dish);
      if (certain?.by === 'no' || leavesIt(text) || (certain?.by === 'sure' && certain.sure.does === 'refuse')) return declined();
      if (waiting.all) return yes || (asksFor(text, 'remove') && !termsIn(text).length && !placesIn(tidy(text), 6).length) ? resize(cart.lines.filter(({ line_id }) => waiting.all!.includes(line_id)), { what: 'remove' }) : undefined;
      const answers = () => { next.choices = choices; };
      if (!among) {
        const name = (dish ?? line)?.dish_name;
        const count = onlyCount(text);
        if (!name || (count === undefined && !yes)) return undefined;
        answers();
        if (count === undefined) return howMany(short(name), waiting);
        if (what === 'add' || what === 'swap') return dish ? choose(dish, { quantity: count, line }) : undefined;
        return line && what !== 'keep' ? resize([line], { what, count }) : undefined;
      }
      const asked = cart.lines.filter(({ line_id }) => among.some(each => each.line === line_id));
      if (yes) { answers(); return whichLine(waiting, asked); }
      // "Keep the rice" takes the other one off.
      const kept = what === 'remove' ? /^(?:no,? )?(?:(?:just|only|please|bas|sirf) )*(?:keep|leave) (.+)$|^(.+?) (?:ko )?(?:hi )?(?:rakho|rakhna|rehne do)$/.exec(tidy(text).replace(/[.!]+$/, '')) : null;
      const said = kept ? kept[1] ?? kept[2]! : text;
      const meant = amongThese(said, asked) ?? amongThese(said, cart.lines);
      if (!meant) return undefined;
      answers();
      // "I want the rice" can be the one to keep.
      if (what === 'remove' && !kept && /\b(?:want|need|chahiye|chahie)\b/.test(tidy(text)) && !/\b(?:off|out|gone|away|remov\w*|delet\w*|hata\w*|nikaa?l\w*|nahi|nahin)\b/.test(tidy(text))) return whichLine(waiting, asked);
      // "The one without dairy" is their answer, and no limit from now on.
      if (!rules.declared) next.filters = filters = avoiding(told);
      const these = kept ? asked.filter(other => !meant.these.includes(other)) : meant.these;
      if (!these.length) return declined();
      const several = these.length > 1 && (kept ? true : what === 'keep' ? these.length === asked.length && !meant.every : !meant.every || what === 'swap');
      if (several) return whichLine(waiting, these);
      if (what === 'keep') return keep(these);
      if (what === 'swap') return putOn(what, wish, { line: these[0], hint: dish, count: waiting.count });
      const count = waiting.count ?? countsIn(text).find(n => n > 1);
      if (what === 'set' && count === undefined && !times) return these.length === 1 ? howMany(short(these[0]!.dish_name), { what, line: these[0]!.line_id }) : whichLine(waiting, these);
      return resize(these, { what: what as 'set', count, times });
    };
    /** Cheaper, milder or quicker than a dish they have already. */
    const than = (line: Cart['lines'][number], { by, down }: Sort): SearchInput => {
      const n = { total_inr: line.price_inr, spice_level: line.spice_level, eta_minutes: cart.eta_minutes ?? undefined }[by as string];
      return { sort_by: by, sort_order: down ? 'desc' : 'asc', ...(n !== undefined && { ranges: { [by]: down ? { over: n } : { under: n } } }) };
    };
    /** The change waits for the number. "How many more" leaves no doubt about whether the ones on the order count. */
    const howMany = (name: string, waiting?: Omit<Waiting, 'kind'>) => {
      if (waiting) next.pending = { kind: 'change', ...waiting };
      if (waiting?.what === 'more') return pick(`How many more ${name} would you like?`, `Aur kitne ${name} chahiye?`);
      if (waiting?.what === 'less' || waiting?.what === 'remove') return pick(`How many ${name} should I take off?`, `Kitne ${name} hata dun?`);
      return pick(`How many ${name} would you like?`, `Kitne ${name} chahiye?`);
    };

    const change = async (plan: Change, guess: boolean): Promise<string> => {
      next.choices = choices;
      // Another size is another dish. They get to see it before anything lands on their order.
      const size = guess ? otherSize(text) : undefined;
      if (size) {
        const { open, focus } = near();
        const dish = [...choices, ...cart.lines].find(row => row.dish_id === (open ?? focus)) ?? (!choices.length && cart.lines.length === 1 ? cart.lines[0] : undefined);
        return finding({ do: 'find', search: { with: [...(dish ? [kindOf(dish.dish_name)] : []), size] }, free: [] }, true);
      }
      const stay = guess && cart.lines.length && !['review', 'allow'].includes(plan.what) ? staying(text) : null;
      if (stay) {
        const says = await keepOnly(stay);
        if (says === null) throw new Problem('NOT_A_CHANGE', 'They have not asked for this.');
        return says;
      }
      // "Butter chicken hata kar kuch sasta do" takes nothing away without putting something in its place.
      // "One more jeera rice" is the first one, when the order is empty.
      const first = plan.what === 'more' && !cart.lines.length && termsIn(text).some(term => term.meaning?.is === 'name' && term.wants !== false);
      const said = countsIn(text).filter(n => n > 1);
      const times = /\b(?:tripl\w*|thrice|teen gun[aei])\b/.test(tidy(text)) ? 3 : /\b(?:doubl\w*|twice|dugn[aei]|dogun[aei])\b/.test(tidy(text)) ? 2 : 0;
      // "Pehla wala do plate" is about the table, when a model says so too and nothing in it changes what is on the order.
      const pointed = guess && plan.what === 'add' && said.length === 1 && asksFor(text, 'set') && !/\b(?:kar\w*|make|change|set|update|quantity|mine|order)\b/.test(tidy(text)) ? which(text, choices).one : undefined;
      const fromTable = !!pointed && pointed === choices[spot(plan.dish, 'S') ?? -1];
      // "Double it" and "quantity do plates kar do" say how many there should be, and a model may take that for one more.
      const exact = guess && !fromTable && ['add', 'more', 'less'].includes(plan.what) && cart.lines.length > 0 && !asksFor(text, plan.what as 'more') && asksFor(text, 'set') && (times > 0 || said.length === 1);
      // "I'd like another one of those" and "switch to option 2" say what to do, whatever a model calls it. They have to ask for one thing only.
      const kinds = guess && plan.what !== 'review' && plan.what !== 'allow' && !(plan.what === 'order' ? cart.lines.length > 0 : asksFor(text, plan.what)) ? (['add', 'swap', 'set', 'more', 'less', 'remove', 'empty', 'cancel'] as const).filter(kind => asksFor(text, kind)) : [];
      const two = (a: typeof kinds[number], b: typeof kinds[number]) => kinds.length === 2 && kinds.includes(a) && kinds.includes(b);
      const theirs = kinds.length === 1 ? kinds[0] : two('add', 'more') && cart.lines.length ? 'more' : two('less', 'remove') ? 'remove' : undefined;
      // "Another one of those" is one more of what they have, unless they name something else.
      const another = guess && plan.what === 'add' && cart.lines.length > 0 && /\b(?:another|one more|1 more|ek aur|same again)\b/.test(tidy(text)) && !/\b(?:another|other|different|doosr[aei]) (?:dish|thing|item|meal|kitchen|kind)\b|\belse\b/.test(tidy(text)) && !termsIn(text).length && !which(text, choices).one;
      const kind = fromTable ? 'add' : exact ? 'set' : another ? 'more' : plan.what === 'remove' && sides(text) ? 'swap' : first ? 'add' : theirs ?? plan.what;
      // "Remove both" takes everything away when there are two dishes, and asks which ones when there are more.
      const both = (kind === 'remove' || kind === 'empty') && /\b(?:both|dono|the two)\b/.test(tidy(text)) && asksFor(text, 'remove');
      const what = !both ? kind : cart.lines.length === 2 ? 'empty' : 'remove';
      // Nothing to change here, and an order that a kitchen has already.
      if (!cart.lines.length && ['remove', 'set', 'more', 'less', 'empty'].includes(what) && (await placed()).map(publicOrder).some(active)) {
        return pick("That order is with the kitchen already, so I can't change it. What would you like in a new one?", 'Woh order kitchen ke paas hai, isliye badal nahi sakta. Naye order mein kya chahiye?');
      }
      if (guess && what !== 'review' && what !== 'order' && what !== 'allow' && !both && !fromTable && !asksFor(text, what) && !(first && asksFor(text, 'more'))) {
        // "Can I get that in large?" changes nothing on an empty order. It's a wish about what they are looking at.
        // "Changed my mind, idli not dosa" is one as well, as long as nothing is on the order that it could be about.
        const wishes = cart.lines.length ? [] : termsIn(text).filter(term => !term.sort && term.wants !== false && ['size', 'taste', 'mark', ...(asks.test(tidy(text)) ? [] : ['name', 'cuisine'])].includes(term.meaning?.is ?? ''));
        if (wishes.length) return finding({ do: 'find', search: wishes.reduce((all, term) => plus(all, term), {} as SearchInput), free: [] }, true);
        throw new Problem('NOT_A_CHANGE', 'They have not asked for this.');
      }
      // A model can't multiply an order. The number has to be theirs.
      // "Put option 2 in my cart" has a place in it, and no number of portions.
      const spotted = guess && !said.length && plan.count !== undefined && placesIn(tidy(text), 6).includes(plan.count);
      const wrongCount = guess && !exact && !spotted && (said.length > 1 || (plan.count !== undefined && plan.count > 1 && !said.includes(plan.count)));
      const count = exact ? said[0] : spotted ? 1 : plan.count ?? said[0];
      switch (what) {
        case 'review': case 'order':
          if (notYet.test(text)) return pick("Okay, I haven't ordered anything. Your dishes are still there.", 'Theek hai, kuch order nahi kiya. Aapki dishes waise hi hain.');
          if (what === 'review') { requestLabel = 'Checkout'; return review(true); }
          if (pending() && 'quote' in pending()! && consents(raw) && !rules.changed) return place(pending() as Extract<Pending, { quote: unknown }>);
          return cart.lines.length ? review(true) : whichDish();
        case 'cancel': {
          requestLabel = 'Cancel my order';
          note({ kind: 'cancel' });
          if (pending() && 'quote' in pending()! && /^cancel(?: (?:it|that|this))?$/.test(tidy(text).replace(/[.!]+$/, ''))) return pick("Okay, I haven't ordered it. Your dishes are still there.", 'Theek hai, order nahi kiya. Aapki dishes waise hi hain.');
          const { says, order, among } = cancelling((await placed()).map(publicOrder), !guess && plan.order || tidy(text), hi, cart.lines.length > 0);
          // The page of that order can ask the same. "Which one?" and "it's too late" are only words, so they stay where they were asked.
          if (order) Object.assign(next, { pending: { kind: 'cancel', order }, turned: 'orders' });
          if (among) next.pending = { kind: 'which', orders: among };
          return says;
        }
        case 'allow': return allow(plan.words);
        case 'empty': {
          if (!cart.lines.length) return pick('Your order is empty already. What would you like to eat?', 'Aapka order pehle se khaali hai. Kya khana hai?');
          requestLabel = 'Empty my order';
          let says = '';
          for (const [i, { line_id }] of [...cart.lines].entries()) says = await applyEdit({ operation: 'remove', line_id }, i ? randomUUID() : event.id);
          return cart.lines.length ? says : pick("I've taken everything off your order. What would you like to eat?", 'Order khaali kar diya. Kya khana hai?');
        }
        case 'set': case 'more': case 'less': case 'remove': {
          const by = what === 'set' ? (plan.count === -3 ? 3 : plan.count === -2 ? 2 : times) : 0;
          // "Make both of them three", "double everything" and "one more of each" are about every dish.
          if (what !== 'remove' && cart.lines.length > 1 && everyOne.test(tidy(text)) && !termsIn(text).length && (cart.lines.length === 2 || !/\b(?:both|dono)\b/.test(tidy(text)))) {
            const [n, ...others] = countsIn(tidy(text).replace(/\b(?:both(?: of)?|dono)\b/g, ' '));
            if (by || (!others.length && (n || what !== 'set'))) return resize(cart.lines, { what, times: by || undefined, count: n });
          }
          const [some, ...rest] = what === 'remove' ? countsIn(text) : [];
          const wish = { what, times: by || undefined, count: wrongCount ? undefined : what === 'remove' ? (rest.length ? undefined : some) : count };
          const line = lineOf(plan, what === 'remove' ? withoutKept(text) : text, wish);
          if (typeof line === 'string') return line;
          if (!by && (wrongCount || (what === 'set' && count === undefined))) return howMany(short(line.dish_name), { what, line: line.line_id });
          return resize([line], wish);
        }
        case 'add': case 'swap': {
          const parted = what === 'swap' ? sides(mainly) : null;
          const wish = parted?.wanted ?? mainly;
          if (!choices.length && !termsIn(wish).length) return whichDish();
          const hint = choices[spot(plan.dish, 'S') ?? -1];
          // Without two sides, the words are about the new dish, and nothing in them says which line has to go.
          const line = what === 'swap' ? lineOf(plan, parted?.out, { what, wish, dish: hint?.dish_id, count: wrongCount ? undefined : count }) : undefined;
          return typeof line === 'string' ? line : putOn(what, wish, { line, hint, count, wrongCount });
        }
      }
    };
    /** A dish from the table, or one that has to be looked for first: next to what they have, or in the place of `line`. */
    const putOn = async (what: 'add' | 'swap', wish: string, { line, hint, count, wrongCount = false }: { line?: Cart['lines'][number]; hint?: Choice; count?: number; wrongCount?: boolean }): Promise<string> => {
      const terms = termsIn(wish);
      // A cheaper one is cheaper than what they have, and not only the cheapest on the table.
      const sort = line && terms.find(term => term.sort)?.sort;
      const bounds = sort && than(line, sort).ranges;
      const rows = bounds ? choices.filter(dish => inside(dish[sort.by as 'total_inr'], bounds[sort.by]!)) : choices;
      const meant = which(wish, rows, near());
      const others = meant.among.filter(dish => dish.dish_id !== line?.dish_id);
      const one = meant.one ?? (others.length === 1 ? others[0] : undefined);
      if (wrongCount) return one ? howMany(short(one.dish_name), { what, dish: one.dish_id, line: line?.line_id }) : howMany('portions');
      const waits = () => { next.pending = { kind: 'clarify', replace: what === 'swap', quantity: count, line: line?.line_id }; };
      const something = anyDish.test(wish);
      if (one && !something && (!hint || hint.dish_id === one.dish_id)) return choose(one, { quantity: count, line });
      // It isn't on the table, so it has to be looked for first.
      if ((terms.length || priceIn(wish) || minutesIn(wish)) && (meant.word || something || !rows.length)) {
        const mild = terms.find(term => term.sort?.by === 'spice_level' && !term.sort.down);
        if (line?.spice_level === 0 && mild) return pick(`${short(line.dish_name)} isn't spicy at all.`, `${short(line.dish_name)} mein mirch hai hi nahi.`);
        const search = terms.reduce((all, term) => (line && term.sort?.by === 'spice_level' ? settled({ ...all, ...than(line, term.sort) }) : plus(all, term)), {} as SearchInput);
        const { question, spare: _count, ...asked } = inTheirWords(wish, together({ search, free: [] }, avoid(), next.kept), hi);
        if (question) return wonder(question);
        const lost = await inOneKitchen(asked);
        if (lost) return lost;
        // "Something cheaper" is cheaper than what they have. That is no limit for their order, because they may well keep it.
        if (bounds && sort.by !== 'spice_level' && !await finds({ search: settled({ ...asked.search, ...than(line, sort) }) })) {
          const [word, hindi] = sort.by === 'total_inr' ? (sort.down ? ['more expensive', 'mehnga'] : ['cheaper', 'sasta']) : sort.down ? ['slower', 'der se'] : ['quicker', 'jaldi'];
          return pick(`Nothing like that is ${word} than your ${short(line.dish_name)}, so I haven't changed your order.`, `${short(line.dish_name)} se ${hindi} aisa kuch nahi mila, isliye order waisa hi hai.`);
        }
        const says = await show(asked);
        if (next.choices?.length && !next.pending) waits();
        return says;
      }
      if (!one && !others.length && hint) {
        // Only the model has said which one. That is worth a question and no more.
        next.focus = hint.dish_id;
        next.pending = { kind: 'add', dish: hint.dish_id, ...(count && { quantity: count }) };
        return pick(`Shall I add ${short(hint.dish_name)} to your order?`, `${short(hint.dish_name)} order mein add karun?`);
      }
      if (choices.length) waits();
      return oneOf(one && hint ? [one, hint] : others);
    };

    const answer = async (question: Inquiry, words = text, about: { open?: string; focus?: string } = near()): Promise<string> => {
      requestLabel = 'Ask about a dish';
      next.choices = choices;
      const allergic = !!next.allergic;
      const answered = await look(api, question, words, {
        user, cart, choices, filters: { ...forOrder(), exclude_allergens: told as SearchInput['exclude_allergens'] }, ...about, hi, allergic, ...(rules.declared && { told: rules.labels }),
        receipts: async () => {
          requestLabel = 'Where is my order?';
          note({ kind: 'track' });
          next.turned = 'orders';
          const orders = (await placed()).map(publicOrder);
          next.orders = orders.filter((o, i) => active(o) || i === orders.length - 1).map(o => o.id);
          return orders;
        },
      });
      api.evidence.add(...answered.worked ?? []);
      if (answered.search) return show(together({ search: answered.search, free: [] }, avoid(), next.kept));
      if (answered.focus) next.focus = answered.focus;
      if (answered.waits) next.pending = { kind: 'about', question };
      // "Which one do you mean?" – "Is the paneer spicy?" – "Then take that off." Their own question is about the same dishes.
      else if (pending()?.kind === 'change' && cart.lines.some(line => line.dish_id === answered.focus)) next.pending = pending();
      else next.asked = { question, text: redact(words, user), ...about };
      return answered.says;
    };
    const talk = (about: Extract<Plan, { do: 'talk' }>['about']): Promise<string> | string => {
      next.choices = choices;
      if (about === 'thanks') return pick('You’re welcome. Enjoy your food.', 'Khushi hui. Khaane ka mazaa lijiye.');
      if (about === 'no') return declined();
      // "Go ahead only if it comes early" is no yes. The review has the price and the time, and whoever likes them can say so.
      if (about === 'other' && pending() && 'quote' in pending()! && cart.lines.length && /\b(?:if|unless|only|provided|as long as|agar|tabhi|proceed|go ahead|order|place|confirm)\b/i.test(text) && !notYet.test(text)) return review(true);
      const topic = topicOf(text, false);
      if (topic) return answerTo(topic, hi);
      // "I feel peckish" has everything to do with food.
      if (about === 'other' && hungry.test(tidy(text))) return finding({ do: 'find', search: {}, free: [] }, true);
      if (about === 'other') return pick('I can only help with food and your orders. What would you like to eat?', 'Main sirf khaane aur orders mein madad kar sakta hoon. Kya khana hai?');
      return pick('Hi! Tell me what you feel like eating. I can find dishes, read their labels, and order and track them for you.',
        'Namaste! Kya khana hai? Main dishes dhoondta hoon, label padhta hoon, aur order aur track bhi karta hoon.');
    };
    const declined = () => {
      next.choices = choices;
      if (pending()?.kind === 'save') return pick("Okay, I'll leave it out in this chat only. My limits stay as they are.", 'Theek hai, sirf is chat mein nahi dikhaunga. My limits waise hi hain.');
      requestLabel = 'No';
      return pick('Okay, nothing has changed.', 'Theek hai, kuch nahi badla.');
    };
    /** Yes to whatever Genie has asked last. */
    const agreed = async (): Promise<string> => {
      const waiting = pending();
      requestLabel = 'Yes';
      if (waiting?.kind === 'lift') {
        note({ kind: 'allergy' });
        requestLabel = 'Yes, show me ' + join(spoken(waiting.labels)) + ' again';
        filters = present({ ...filters, exclude_allergens: filters.exclude_allergens?.filter(label => !waiting.labels.includes(label)) });
        return show(now());
      }
      if (waiting?.kind === 'save' && rules.saveLabels) {
        requestLabel = 'Save it in My limits';
        note({ kind: 'allergy' });
        const labels = await store.saveAllergens(session, version, previous.bound!);
        cart = await api.call('view_cart');
        next.bound = binding(cart);
        next.choices = choices;
        return pick(`Saved in My limits: no ${join(spoken(labels), 'or')}.`, `Theek hai, ${join(spoken(labels), 'aur')} My limits mein save hai. Aage se nahi dikhaunga.`);
      }
      note({ kind: 'confirm' });
      if (waiting?.kind === 'cheaper') {
        requestLabel = 'Show me something cheaper';
        // Everything else on the order takes its part of the limit.
        const line = cart.lines.find(line => line.line_id === waiting.line);
        const others = cart.total_inr - (line ? line.price_inr * line.quantity : 0);
        const left = Math.max(0, Math.round((cap(saved, forOrder()) - others) * 100) / 100);
        // "Something under 250" is a price for one portion, when there was food on the order.
        const own = priceOf(filters) * (next.each ? waiting.quantity : 1);
        const less = others > 0 && left < own;
        const wish = present({ ...filters, quantity: waiting.quantity, ...((less || next.each) && { under_inr: undefined, max_price_inr: Math.min(left, own) }) });
        if (less) {
          api.evidence.add(left);
          if (!left || !await finds({ search: wish, parts: next.parts })) {
            next.choices = choices;
            return left ? pick(`You have ${rupees(left)} left for it, and nothing like that costs so little. You can take something off your order, or raise your limit.`,
              `Iske liye ${rupees(left)} bache hain, aur itne mein aisa kuch nahi hai. Order se kuch hata dein, ya limit badha dein.`)
              : pick("Your order takes up all of your limit. You can take something off it, or raise your limit.", 'Aapki poori limit order mein lag chuki hai. Order se kuch hata dein, ya limit badha dein.');
          }
        }
        const says = await show({ ...now(), search: wish });
        if (line && next.choices?.length && !next.pending) next.pending = { kind: 'clarify', replace: true, line: line.line_id, quantity: waiting.quantity };
        return (less ? pick(`You have ${rupees(left)} left for it. `, `Iske liye ${rupees(left)} bache hain. `) : '') + says;
      }
      if (waiting?.kind === 'cancel' && rules.approved?.name === 'cancel_order') {
        requestLabel = 'Yes, cancel it';
        note({ kind: 'cancel' });
        next.turned = 'orders';
        const cancelled = await mutate('cancel_order', rules.approved.args);
        note({ result: cancelled.status === 'CANCELLED' ? 'cancelled' : 'blocked' });
        return cancelled.status === 'CANCELLED' ? pick(`I've cancelled ${called(publicOrder(cancelled), hi)}.`, `${called(publicOrder(cancelled), hi)} cancel ho gaya.`) : refusal('TOO_LATE_TO_CANCEL', hi)!;
      }
      if (waiting && 'quote' in waiting && rules.approved?.name === 'place_order') return place(waiting);
      next.choices = choices;
      if (waiting?.kind === 'either') {
        next.pending = waiting;
        return pick(`Which one: ${join(waiting.options.map(option => option.label), 'or')}?`, `Kaunsa: ${join(waiting.options.map(option => option.label), 'ya')}?`);
      }
      // Nothing is waiting for a yes, so show the total first. Only a yes to that places an order.
      if (cart.lines.length) return review(true);
      return waiting ? whichDish() : pick("There's nothing to say yes to yet. What would you like to eat?", 'Abhi haan kehne layak kuch nahi hai. Kya khana hai?');
    };

    const carryOut = async (given: Plan, guess: boolean): Promise<string> => {
      const plan = guess ? asMeant(given, text, { last: ownPart(previous.filters ?? {}, previous.kept), dishes: choices.length, bill: cart.lines.length > 0, orders: !!previous.orders?.length }) : given;
      if (guess && !rules.declared && plan.do !== 'find' && plan.do !== 'ask') {
        // "Which of these has no dairy?" asks about dairy. It doesn't leave it out.
        if (plan.do === 'look') Object.assign(next, { filters: filters = avoiding(told) });
      }
      if (guess && plan.do !== 'talk' && plan.do !== 'ask') {
        const rest = 'rest' in plan && plan.rest || '';
        next.rest = rest && !wholeOf(text, rest) ? rest : leftOver(text, plan.do, plan.do === 'find' ? [...plan.search.with ?? [], ...plan.search.with_any ?? [], ...plan.parts?.map(part => part.name) ?? []] : []);
        mainly = apartFrom(text, next.rest);
      }
      switch (plan.do) {
        case 'find': {
          const says = await finding(plan, guess);
          if (next.rest && settledAlready(next.rest, { ...filters, with: [...filters.with ?? [], ...(filters.restaurant_id && next.kitchen ? [next.kitchen] : [])] }, next.parts)) delete next.rest;
          return says;
        }
        case 'look': {
          const asked = guess ? inquiry(plan) : plan;
          if (next.rest && settledAlready(next.rest, asSearch(asked), undefined, asked.at)) delete next.rest;
          return answer(asked);
        }
        case 'change': return change(plan, guess);
        // "Hi, something sweet?" is more than a hello.
        case 'talk':
          if (!guess || plan.about === 'thanks' || !termsIn(text).length) return talk(plan.about);
          return onlyWishes(text) ? finding({ do: 'find', search: termsIn(text).reduce((all, term) => plus(all, term), {} as SearchInput), free: [] }, true) : lost();
        case 'ask': {
          const options = plan.options.map(option => (guess ? backed(option, text, previous.filters ?? {}, previous.kept ?? {}) : option));
          const question = either(...options.map(option => together(option, avoid(), next.kept)) as [Asked, Asked], hi);
          return question ? wonder(question) : finding(plan.options[0], guess);
        }
      }
    };
    /** Whatever a model has left out of a question. Looking changes nothing, so their own words can simply be added. */
    const inquiry = (plan: Extract<Plan, { do: 'look' }>): Inquiry => {
      const terms = termsIn(text);
      // The earliest kitchen is the first one to open, and not the quickest one to deliver.
      const sort = plan.sort ?? (plan.about.includes('hours') ? null : terms.find(term => term.sort)?.sort ?? null);
      const asked = asAsked(text, asTested(text, plan));
      return { ...asked, test: asked.test && anyOfThese(text, asked.test), sort };
    };
    /** Something cheaper or quicker than the dish they mean, or than all of these. No menu says why a dish costs so much. */
    const better = async (by: 'total_inr' | 'eta_minutes', why: boolean): Promise<string> => {
      next.choices = choices;
      const cheap = by === 'total_inr';
      const { one } = which(text, choices, near());
      // When the cheapest are on the table already, only something that costs even less helps.
      const n = one?.[by] ?? (!why && choices.length && filters.sort_by === by && filters.sort_order !== 'desc' ? Math.min(...choices.map(dish => dish[by])) : undefined);
      const { parts } = next;
      const wish: Asked = { ...now(), search: settled({ ...filters, sort_by: by, sort_order: 'asc', ...(n !== undefined && !parts && { ranges: { ...filters.ranges, [by]: { under: n } } }) }) };
      const says = !why ? '' : cheap ? pick("The menu doesn't say why. ", 'Menu mein iski wajah nahi likhi. ') : pick("That's the time to cook it and bring it to you. ", 'Itna time banane aur pahunchane mein lagta hai. ');
      if (!await finds(wish)) return says + (cheap ? pick('Nothing else like it costs less.', 'Aisa kuch aur isse sasta nahi hai.') : pick('Nothing else like it is quicker.', 'Aisa kuch aur isse jaldi nahi aata.'));
      if (!why) return show(wish);
      return says + wonder({ asks: cheap ? pick('Shall I look for something cheaper?', 'Kuch sasta dhoondun?') : pick('Shall I look for something quicker?', 'Kuch jaldi aane wala dhoondun?'), options: [{ label: cheap ? pick('Yes, cheaper', 'Haan, sasta') : pick('Yes, quicker', 'Haan, jaldi wala'), search: wish.search, ...(parts && { parts }) }] });
    };
    /** Why the lid of a dish is closed, one reason after the other. */
    const whyShut = (): string => {
      next.choices = choices;
      const { one } = which(text, choices, near());
      if (!one) return whichDish();
      next.focus = one.dish_id;
      const labels = listedAllergens(one);
      const all = [...new Set<string>([...user.allergens, ...avoid()])];
      const has = labels.filter(label => all.includes(label));
      const { under_inr: under = Infinity } = filters;
      const less = under <= Math.min(saved, filters.max_price_inr ?? Infinity);
      const most = less ? under : cap(saved, filters);
      const jain = user.diet === 'jain' || filters.jain_only, veg = user.diet === 'veg' || filters.veg_only;
      const [over, late] = [Math.round((one.total_inr - most) * 100) / 100, one.eta_minutes - (filters.max_eta_minutes ?? Infinity)];
      if (over > 0) api.evidence.add(over);
      if (late > 0) api.evidence.add(late);
      const because = [
        ...(has.length ? [pick(`it has ${join(spoken(has))}, which you avoid`, `ismein ${join(spoken(has), 'aur')} hai, jo aap avoid karte hain`)] : []),
        ...(all.length && labels.includes(UNLISTED) ? [pick('nobody has filled in its allergens, and you avoid some', 'iske allergens nahi likhe hain, aur aap kuch avoid karte hain')] : []),
        ...(jain && !one.jain_friendly ? [pick("it isn't Jain", 'yeh Jain nahi hai')] : veg && one.veg_type !== 'veg' ? [pick("it isn't vegetarian", 'yeh vegetarian nahi hai')]
          : (user.diet === 'eggetarian' || noMeat(filters)) && one.veg_type === 'nonveg' ? [pick('it has meat or fish', 'ismein meat ya fish hai')] : []),
        ...(over > 0 ? [pick(`it costs ${rupees(over)} more than your limit`, `yeh aapki limit se ${rupees(over)} zyada ka hai`)]
          : less && over === 0 ? [pick(`it costs exactly ${rupees(under)}, and you want to pay less`, `yeh poore ${rupees(under)} ka hai, aur aapko isse kam chahiye`)] : []),
        ...(late > 0 ? [pick(`it takes ${late} minutes longer than your limit`, `ismein aapki limit se ${late} minutes zyada lagte hain`)] : []),
        ...(one.is_open ? [] : [pick(`${one.restaurant_name} is closed right now`, `${one.restaurant_name} abhi band hai`)]),
      ];
      const name = short(one.dish_name);
      if (because.length) return pick(`You can't have ${name} now, because ${because.join(', and ')}.`, `${name} abhi nahi le sakte, kyunki ${because.join(', aur ')}.`);
      next.pending = { kind: 'add', dish: one.dish_id };
      return pick(`Nothing is in the way of ${name}. Shall I add it to your order?`, `${name} lene mein koi rukawat nahi hai. Order mein add karun?`);
    };
    /** Nobody could tell what they meant. A question about what they did say helps more than an apology. */
    const lost = (): string => {
      next.choices = choices;
      note({ result: 'blocked' });
      const { one } = which(text, choices, near());
      if (one && !anyDish.test(text)) return pick(`Would you like to know more about ${short(one.dish_name)}, or shall I add it?`, `${short(one.dish_name)} ke baare mein bataun, ya order mein add karun?`);
      const terms = termsIn(text);
      if (terms.length || priceIn(text) || minutesIn(text)) {
        // A dish is a wish of its own. Anything else changes the last one.
        const own = terms.some(term => term.wants !== false && (term.meaning?.is === 'name' || term.meaning?.is === 'cuisine'));
        const { search } = inTheirWords(text, together({ search: terms.reduce((all, term) => plus(all, term), own ? {} : mine()), free: [] }, avoid(), next.kept), hi);
        const name = titleOf(search);
        return wonder({ asks: pick(`Shall I look for ${name}?`, `${name}: yeh dhoondun?`), options: [{ label: pick('Yes, look for that', 'Haan, dhoondo'), search }] });
      }
      if (pending() && 'quote' in pending()!) return yet();
      return pick('Which dish should I look for? You can also name a price or a time.', 'Kaunsi dish dhoondhun? Daam ya time bhi bata sakte hain.');
    };

    /** Something like a yes to a review, and not a yes. The review is over, so the next one shows the total again. */
    const yet = () => {
      next.choices = choices;
      return pick("I haven't ordered anything yet. When you're ready, say “checkout”, and I'll show you the total again.", 'Abhi kuch order nahi kiya. Jab ready hon, “checkout” bolein, main total phir se dikhaunga.');
    };
    const { store } = this;
    const pending = () => (current(previous, cart) ? previous.pending : undefined);
    const run = async (): Promise<string> => {
      cart = await api.call('view_cart');
      next.bound = binding(cart);
      const supplied = event.screenDishIds !== undefined || !!event.openDishId;
      choices = supplied ? await screen(event, previous.choices ?? [], this.store, api, cart, user.city) : current(previous, cart) ? previous.choices ?? [] : [];
      next.focus = focused(previous, choices, cart);
      if (previous.filters?.restaurant_id) next.kitchen = kitchenName();
      api.evidence.learn([choices, previous.message, previous.choices, previous.bound && previous.pending]);
      const waiting = pending();
      const finished = waiting?.kind === 'change' ? await finish(waiting) : undefined;
      if (finished !== undefined) return finished;
      return certain ? exactlyThat(certain) : ask();
    };
    /** Without the model, a word or two that nobody knows can still be the name of a dish. Everything else has to wait. */
    const gone = async (why: 'daily' | 'busy' | 'unavailable'): Promise<string> => {
      note({ fallback: why });
      const guess = certainly(text, previous, rules, { alone: true, open });
      if (guess) return exactlyThat(guess);
      away = true;
      next.choices = choices;
      return '';
    };
    /** What they avoid is on their order already. Only the labels that a dish there really has. */
    const takeOffFirst = () => {
      const names = join(spoken(blocked(cart.lines, rules.avoid)), and);
      return pick(` Your order has a dish with ${names}, so take that off before you order.`, ` Order mein ${names} wali dish hai, order karne se pehle hata dein.`);
    };
    const exactlyThat = async (certain: Certain): Promise<string> => {
      switch (certain.by) {
        case 'option': {
          const { label, search, parts, allow = [] }: Option = certain.option;
          requestLabel = label;
          filters = present({ ...filters, exclude_allergens: filters.exclude_allergens?.filter(name => !allow.includes(name)) });
          return show({ search: { ...search, exclude_allergens: search.exclude_allergens?.filter(name => !allow.includes(name)) }, parts, kept: next.kept ?? {} });
        }
        case 'forget': next.allergic = undefined; return pick("Okay, I've forgotten the allergies from this chat. The ones in My limits still count.", 'Theek hai, is chat ki allergies bhool gaya. My limits wali abhi bhi lagu hain.');
        case 'fresh':
          Object.assign(next, { filters: filters = present({ exclude_allergens: filters.exclude_allergens }), parts: undefined, kept: {}, eggOnly: undefined, turned: 'fresh' });
          return pick("Let's start over, still without what you avoid. What would you like to eat?", 'Shuru se dekhte hain. Kya khana hai? Jo aap avoid karte hain, woh nahi dikhaunga.');
        case 'question': return answer(certain.question);
        case 'service': next.choices = choices; return answerTo(certain.topic, hi);
        case 'why': return certain.of === 'lid' ? whyShut() : better(certain.of, true);
        case 'less': return better(certain.of, false);
        case 'best': {
          const best = { sort_by: 'dish_rating', sort_order: 'desc' } as const;
          const wish: Asked = { ...now(), parts: undefined, search: present({ ...filters, ...best }) };
          return show(!next.parts && await finds(wish) ? wish : together({ search: best, free: [] }, avoid(), next.kept));
        }
        case 'whose':
          next.choices = choices;
          if (certain.question) next.pending = { kind: 'about', question: certain.question };
          return pick('Which kitchen do you mean? You can say its name.', 'Kaunsa kitchen? Uska naam batayein.');
        case 'sorry': {
          next.choices = choices;
          const own = ownPart(filters, next.kept);
          const looked = next.parts ? join(next.parts.map(part => part.name), and) : Object.keys(own).length ? titleOf(own) : '';
          // "Under ₹200" may well be a limit of ₹199.
          api.evidence.learn(looked);
          return pick('Sorry about that. ', 'Maaf kijiye. ') + (looked ? pick(`I looked for ${looked}. Tell me what to change, or say “more” to see other dishes.`, `Maine yeh dhoonda: ${looked}. Kya badlun? Ya aur dishes ke liye “aur dikhao” bolein.`)
            : pick('Which dish should I look for? You can also name a price or a time.', 'Kaunsi dish dhoondhun? Daam ya time bhi bata sakte hain.'));
        }
        case 'sure': return act(certain.sure);
        case 'yes': return agreed();
        case 'yet': return yet();
        case 'no': return declined();
        case 'allergy': {
          if (blocked(cart.lines, rules.avoid).length) {
            // "I don't want the one with dairy" means that dish on the order. It's no wish to leave dairy out from now on, unless it can be read as one.
            const one = oneOfThem.test(tidy(text));
            if (!rules.declared && (one || oneOrAll.test(tidy(text))) && asksFor(text, 'remove')) {
              if (one) next.filters = filters = avoiding(told);
              const says = await carryOut({ do: 'change', what: 'remove', words: [] }, false);
              return one ? says : says + pick(" I'll leave out others like it in this chat.", ' Aisi baaki dishes bhi is chat mein nahi dikhaunga.');
            }
            // The dish has to go first, and the bill has the button for that. So they stay where they are.
            next.choices = choices;
            return pick("I'll leave that out in this chat.", 'Theek hai, yeh is chat mein nahi dikhaunga.') + (rules.declared ? '' : takeOffFirst());
          }
          const left = (words?: string[]) => words?.filter(word => { const m = meaningOf(word); return !(m.is === 'allergen' && m.labels.some(label => rules.avoid.includes(label as never))); });
          return again({ with: left(filters.with), with_any: left(filters.with_any) });
        }
        case 'diet': {
          const how = eats(text)!;
          requestLabel = 'What I eat';
          const says = await show(together({ search: mine(), parts: next.parts, free: [], always: how }, avoid(), next.kept));
          const only = { veg: pick('only vegetarian dishes', 'sirf vegetarian dishes'), jain: pick('only Jain dishes', 'sirf Jain dishes'), eggetarian: pick('eggs, but no meat', 'anda chalega, meat nahi'), vegan: pick('nothing with meat, eggs or dairy', 'meat, anda aur dairy nahi') }[how];
          return pick(`Okay, ${only} from now on. `, `Theek hai, ab se ${only}. `) + says;
        }
        // The answer was just worked out from the menu. Work it out again, and say so.
        case 'doubt': {
          const { asked } = previous;
          if (asked) return pick('I have just checked again. ', 'Abhi dobara check kiya. ') + await answer(asked.question, asked.text, asked);
          if (pending() && 'quote' in pending()!) return pick('Yes, I have just checked. ', 'Haan, abhi check kiya. ') + await review();
          // Words that no menu answers are asked again as well.
          if (thread.state.silent) filters = present({ ...thread.state.filters, exclude_allergens: filters.exclude_allergens });
          if (!Object.keys(mine()).length) return lost();
          const says = await find();
          return pick('Yes, I have just checked again. ', 'Haan, abhi dobara check kiya. ') + says;
        }
        case 'word': {
          const { term } = certain;
          const labels = term.meaning?.is === 'allergen' ? term.meaning.labels : [];
          if (labels.some(label => avoid().includes(label) || user.allergens.includes(label as never))) return act({ does: 'allow', labels });
          const [asked, without] = [now(), minus(filters, term)];
          const question = either({ ...asked, search: plus(without, term, true) }, { ...asked, search: plus(without, term, false) }, hi);
          return question ? wonder(question) : lost();
        }
        case 'kitchen': {
          // "The second kitchen" counts every kitchen once, from the first dish on.
          const names = [...new Set(choices.map(dish => dish.restaurant_name))];
          const name = names[certain.place - 1];
          // The same wish, from this kitchen only.
          if (name) return carryOut({ do: 'find', search: { ...ownPart(filters, next.kept), with: [...(filters.with ?? []).filter(word => !isKitchen(word)), name] }, free: [] }, false);
          next.choices = choices;
          return names.length ? pick(`There ${names.length === 1 ? 'is only one kitchen' : `are only ${names.length} kitchens`} on your table: ${join(names)}.`, `Table par sirf ${join(names, 'aur')} ${names.length === 1 ? 'hai' : 'hain'}.`) : whichDish();
        }
        case 'order': return carryOut({ do: 'change', what: 'cancel', words: [], order: certain.id }, false);
        case 'plan': return carryOut(certain.plan, false);
        case 'name': {
          const { catalog } = await api.call('search_restaurants', { query: certain.name, limit: 1 }, { catalog: true, bound: binding(cart) });
          if (catalog?.labels.length) return carryOut({ do: 'find', search: { with: [certain.name] }, free: [] }, false);
          next.choices = choices;
          return pick(`Genie can't chat right now, and no kitchen in ${user.city} has a dish called “${certain.name}”. Try another dish name, or use the limits above.`,
            `Genie abhi chat nahi kar sakta, aur ${user.city} mein kisi kitchen mein “${certain.name}” naam ki dish nahi hai. Koi aur dish ka naam likhein, ya upar ki limits use karein.`);
        }
      }
    };
    const ask = async (): Promise<string> => {
      if (!claim) return gone('unavailable');
      const orders = aboutOrders.test(text) ? await placed() : [];
      const spotOf = (id: string | null | undefined) => { const i = choices.findIndex(d => d.dish_id === id); return i < 0 ? undefined : i + 1; };
      const kitchen = kitchenName();
      const { exclude_allergens: _all, ...own } = previous.filters ?? {};
      const facts: Facts = {
        user, text: raw, cart, choices, orders, search: { ...ownPart(own, previous.kept), exclude_allergens: filters.exclude_allergens }, parts: previous.parts, kept: previous.kept, kitchen,
        open: spotOf(event.openDishId), focus: spotOf(next.focus), waiting: previous.pending ? previous.message : undefined, dialogue: previous.dialogue,
      };
      let reason: string | undefined;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const plan = await decide(provider, facts, claim, reason);
          requestLabel = 'Ask Genie';
          return await carryOut(plan, true);
        } catch (error) {
          const code = error instanceof Problem ? error.code : '';
          if (['GENIE_DAILY', 'GENIE_BUSY', 'PROVIDER_UNAVAILABLE'].includes(code) && !edited && !next.writing) {
            return gone(code === 'GENIE_DAILY' ? 'daily' : code === 'GENIE_BUSY' ? 'busy' : 'unavailable');
          }
          if (code === 'CONTEXT_LIMIT') { next.choices = choices; return pick('That was a lot at once. Please say it in fewer words.', 'Yeh bahut lamba tha. Thode kam shabdon mein batayein.'); }
          // The model gets one more try when its answer made no sense. Never after a change that may have landed.
          if (edited || next.writing || !worthAnother.includes(code)) throw error;
          reason = code;
          delete next.approved;
          delete next.rest;
          if (code === 'REQUEST_LIMIT') break;
        }
      }
      if (reason === 'NOT_A_CHANGE') { next.choices = choices; return pick("I'm not sure what you mean, so I haven't changed anything. Please say it another way.", 'Main theek se samjha nahi, isliye kuch nahi badla. Doosre shabdon mein batayein.'); }
      return lost();
    };

    try {
      next.message = await run();
      if (next.choices && next.choices === choices && next.nextOffset === undefined && !rules.changed) next.nextOffset = previous.nextOffset;
    } catch (error) {
      if (error instanceof Problem && error.code === 'STALE_TURN') throw error;
      note({ result: next.writing ? 'uncertain' : 'blocked' });
      if (next.writing) {
        next.message = pick("I can't tell yet whether that worked. Reload the page to check before you try again.", 'Abhi pata nahi chala ki yeh hua ya nahi. Dobara karne se pehle page reload karke dekhein.');
      } else if (error instanceof Problem && error.code === 'ALLERGEN_CONFLICT') {
        const labels = allergen.array().nonempty().safeParse(error.details.conflicting_allergens);
        const has = labels.success ? spoken(labels.data) : [];
        api.evidence.learn(has);
        next.message = !has.length ? refusal('ALLERGEN_CONFLICT', hi)!
          : edited ? pick(`Your order has ${join(has)}, and you avoid ${has.length > 1 ? 'them' : 'it'}. Take that dish off before you order.`, `Aapke order mein ${join(has, 'aur')} hai, jo aap avoid karte hain. Order karne se pehle woh dish hata dein.`)
          : pick(`That has ${join(has)}, and you avoid ${has.length > 1 ? 'them' : 'it'}. I haven't changed your order.`, `Ismein ${join(has, 'aur')} hai, jo aap avoid karte hain. Order nahi badla.`);
      } else if (error instanceof Problem && error.code === 'BUDGET_EXCEEDED') {
        const amount = Number(error.details.total_inr);
        const over = Math.round((amount - (typeof error.details.own === 'number' ? error.details.own : cap(saved, forOrder()))) * 100) / 100;
        api.evidence.add(amount, over);
        next.pending = { kind: 'cheaper', quantity: requested, line: changing };
        next.message = pick(`That would make ${rupees(amount)}, which is ${rupees(over)} over your limit, so I haven't changed your order. Shall I look for something cheaper?`,
          `Total ${rupees(amount)} hoga, aapki limit se ${rupees(over)} zyada, isliye order nahi badla. Kuch sasta dhoondun?`);
      } else {
        next.message = edited ? pick('Your order has changed, but I couldn\'t show you the total. Say “checkout” to see it.', 'Order badal gaya hai, par total nahi dikha saka. Dekhne ke liye “checkout” bolein.')
          : error instanceof Problem && refusal(error.code, hi) || pick("Something went wrong, and I haven't done that. Please try again.", 'Kuch gadbad ho gayi, yeh nahi hua. Dobara try karein.');
      }
    }
    if (away) next.message = next.away = cannotChat;
    else {
      // Every name, price, time and label in the words has to come from a tool, from the customer or from their limits.
      const own = [raw, text, JSON.stringify(filters), JSON.stringify(previous.filters ?? {}), Number.isFinite(saved) ? saved : '', user.allergens.join(' '), user.city, JSON.stringify(next.pending ?? {}),
        // Whoever says milk has said dairy.
        allergiesIn(text).mentioned.join(' ')].join(' ');
      const wrong = api.evidence.unproven(next.message, own);
      if (wrong.length) {
        this.hooks?.onDoubt?.(next.message, wrong);
        next.message = edited ? pick('Your order has changed. Say “checkout” to see the total.', 'Order badal gaya hai. Total dekhne ke liye “checkout” bolein.')
          : pick("I'm not sure about that, so I'd rather ask. Which dish do you mean?", 'Iska pakka pata nahi, isliye pooch raha hoon. Kaunsi dish?');
      }
      next.message += after;
    }
    if (next.rest && !next.writing) next.message += pick(` You also said “${next.rest}”. I haven't done that yet.`, ` Aapne yeh bhi kaha: “${next.rest}”. Woh abhi nahi kiya.`);
    if (rules.declared && !next.writing) {
      const labels = rules.avoid.filter(a => a !== unverified && rules.labels.includes(a) && !user.allergens.includes(a));
      if (labels.length) {
        const names = join(spoken(labels), and);
        const waiting = next.pending || /[?？]\s*$/.test(next.message);
        if (cart && blocked(cart.lines, rules.avoid).length) {
          next.message += takeOffFirst();
        } else if (!waiting) {
          // Only for this chat, unless they say yes.
          next.pending = { kind: 'save', labels };
          next.message += pick(` I'll leave out ${names} in this chat. Shall I save that in My limits too?`, ` Is chat mein ${names} wali dishes nahi dikhaunga. Ise My limits mein bhi save karun?`);
        } else if (!labels.every(label => next.message!.includes(label.replaceAll('_', ' ')))) {
          next.message = pick(`I'll leave out ${names}. `, `${names} wali dishes nahi dikhaunga. `) + next.message;
        }
      }
    }
    // The heading still has the words that no menu answers, until there is another search.
    const { silent, filters: shown } = thread.state;
    if (silent && !searched && next.turned !== 'fresh') Object.assign(next, { silent, filters: present({ ...next.filters, with: shown?.with, with_any: shown?.with_any, without: shown?.without }) });
    delete next.approved;
    delete next.saveLabels;
    next.busy = false;
    if (!provider.off) next.dialogue = [...(previous.dialogue ?? []).slice(-5), [redact(raw, user), next.message]];
    addHistory(next, 'user', requestLabel);
    addHistory(next, 'genie', next.message);
    await save();
    stream.reply(next.message);
    return this.snapshot(session, port, user);
  }
}
const page = 6;
/** The conversation without words that no menu had an answer for. They have heard that already. */
function heard(state: State): State {
  const { silent, ...rest } = state;
  if (!silent?.length || !rest.filters) return rest;
  const gone = new Set(silent.map(word => plainWords(word)));
  const left = (words?: string[]) => words?.filter(word => !gone.has(plainWords(word)));
  return { ...rest, filters: present({ ...rest.filters, with: left(rest.filters.with), with_any: left(rest.filters.with_any), without: left(rest.filters.without) }) };
}
/** The kitchen that "they" are: whose menu is on the table, the only one in Genie's last answer, or the one that makes the dish they talked about. */
function theirKitchen({ dialogue = [], filters, kitchen, choices = [], focus }: State, open?: string | null): string | undefined {
  const [named, ...others] = [...new Set(kitchensIn(dialogue.at(-1)?.[1] ?? ''))];
  const dish = choices.find(({ dish_id }) => dish_id === (open ?? focus))?.restaurant_name;
  if (open) return dish;
  if (filters?.restaurant_id && kitchen) return kitchen;
  if (named && !others.length) return named;
  return dish ?? (new Set(choices.map(choice => choice.restaurant_name)).size === 1 ? choices[0]!.restaurant_name : undefined);
}
/** A price for everything together, and not for one more dish. */
const forAll = /\b(?:budget|cap|limit|total|altogether|overall|in all|whole order|for everything|everything together|spend|bill|kul|paas|poora|pura|sab mil\w*|keep (?:it|this|that|everything)|stay\w*|(?:my|the|this|mera) order (?:under|below|within|up to|at most|max))\b/i;
/** They haven't picked a dish yet. */
const anyDish = /\b(?:something|anything|some|any|kuch|koi)\b/i;
/** Words that could be about an order that is on its way. The model then hears which ones there are. */
const aboutOrders = /\b(?:orders?|ordered|deliver\w*|track\w*|cancel\w*|arriv\w*|status|late|rider|driver|where|when|kahan|kab|pahunch\w*|radd|placed|coming|cooking|ready)\b/i;
/** They hold back, or ask Genie to. */
const notYet = /\b(?:do not|don['’]?t|not|never|mat|nahi|nahin)\b[^,.;]*\b(?:place|order|confirm|buy|submit|check ?out|karo|karna)\b|\border (?:mat|nahi|nahin)\b/i;
/** A model's answer that is worth one more try. Everything else is told to the customer. */
const worthAnother = ['INVALID_ARGUMENTS', 'UNKNOWN_ACTION', 'INVALID_CALL', 'INVALID_JSON', 'NOT_A_CHANGE', 'REQUEST_LIMIT'];
