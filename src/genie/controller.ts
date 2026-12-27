import { randomUUID } from 'node:crypto';
import type { Cart, Edit, SearchInput, SearchOutput } from '../contract.ts';
import { allergen } from '../catalog.ts';
import { inName, isDrink, isSweet } from '../close.ts';
import { Problem } from '../errors.ts';
import { kindOf, onTheMenu, plainWords } from '../names.ts';
import { listedAllergens, timeOf } from '../policy.ts';
import type { Principal } from '../profile.ts';
import type { Bound, Together } from '../authority.ts';
import { has, inOrder, inside, isKitchen, limitsOf, meaningOf, noMeat, present, sameKitchen, settled, sortOf, sweets, UNLISTED, type Field, type Range, type Sort } from '../wants.ts';
import { ifKnown, join, nowhere, onlyNow, short, takesAbout, tidy as round } from '../why.ts';
import { capital, heat, superlative } from '../wording.ts';
import { actionPolicy, approval, consents, unverified } from './actions.ts';
import { sets } from './baskets.ts';
import { amongThese, asksFor, asksToSwap, changesMore, countsIn, everyDish, holdsBack, keepsIt, leavesIt, namesOf, onlyCompares, onlyCount, otherSize, secondPart, sides, staying, stepOf, surely, tells, which, withoutKept, type Which } from './change.ts';
import { anyOfThese, asAsked, asksHours, asTested, backed, doubts, minus, plus } from './check.ts';
import { Gateway, inFull, type Progress, type Hooks } from './client.ts';
import { addsTheMost, askedAbout, besidesThat, certainly, checksOut, meansTheBill, namesAllergy, namesOne, noFood, onlyAdds, picksAPlace, onlyWishes, ordersIt, pickFrom, picks, speaksOfTheMost, theMost, unread, withoutPrice, type Certain, type Sure } from './exact.ts';
import { apartFrom, asSet, either, fromNow, held, inItsPlace, inTheirWords, instead, meaty, onTop, optionOf, ownPart, realKitchens, titleOf, together, withoutRest, type Asked, type Either, type Food } from './finding.ts';
import { allergiesIn, eats, minutesIn, priceIn, termsIn } from './heard.ts';
import { askedFor, asides, notOnMenu, topicsIn } from './aside.ts';
import { sameKind } from '../course.ts';
import { besideIn, ofTheOrder, type Beside } from './beside.ts';
import { thanIt, type Than } from './than.ts';
import { amountsIn } from './measure.ts';
import { binding, cap, current, holding, limits, ofOrder, said as theySaid } from './intent.ts';
import { inOurWords } from './hindi.ts';
import { kitchensIn } from './kitchens.ts';
import { language, type Language } from './language.ts';
import { asLight, light, lightIn, nearest } from './light.ts';
import { blocked, focused, look, valueOf, type Inquiry } from './look.ts';
import { fault, note } from './metrics.ts';
import { asMeant, asSearch, settledAlready, wholeOf } from './meant.ts';
import { active, called, cancelling, publicOrder, statusOf, visible, type Receipt } from './orders.ts';
import type { Change, Find, Plan, Reply } from './plan.ts';
import { decide, redact, turnAllowance, type Facts } from './planner.ts';
import type { Provider } from './provider.ts';
import { asks, dishWords, hungry, it, numberIn, partsOf, placesIn, tidy } from './read.ts';
import { screen, type Event } from './screen.ts';
import { answerTo, isTopic, topicOf, withTheirName } from './service.ts';
import { mend } from './spelling.ts';
import { mealAt, mostOrdered, says as saysNothing, setsLimit, speaksOfBefore, wantsBefore, wantsFood, type Before } from './usual.ts';
import { Conversations, stale, type Choice, type Kept, type Numbers, type Offer, type Option, type Over, type Session, type State, type Step, type Pending, type Write, type Result } from './store.ts';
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
  /** The conversation has this version now. Each part of a message is a step of its own. */
  begun?: (version: number) => void;
  /** They have left, or asked something else. Then the next part of the message doesn't begin. */
  gone?: () => boolean;
};
/** What the parts of a message before this one have brought. */
type Earlier = {
  raw: string; says: string; language: Language; dialogue: State['dialogue'];
  /** The last sentence of `says`, when it was the total of the order. */
  total: string;
  /** One of them has changed the order. */
  edited: boolean;
  table: Choice[]; pending?: Pending; bound?: Bound;
  /** The dish on the order that the next part is about, when it points at its place. */
  line?: string;
};
/** So many things in one message are done one after the other. */
const mostParts = 4;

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
      cap: cap((user.budget_paise ?? Infinity) / 100, ofOrder(state)), etaLimit: ofOrder(state).max_eta_minutes,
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

  /** Answers a message. When it asks for several things, each of them is done as if they had said it by itself. */
  async turn(session: Session, port: number, user: Principal, event: Event, progress: Progress, stream: Stream) {
    let part = await this.part(session, port, user, event, progress, stream);
    for (let parts = 1; part.rest && parts < mostParts && !stream.gone?.(); parts++) {
      const { openDishId } = event;
      const next: Event = { id: randomUUID(), version: part.version, text: part.rest, ...(openDishId && part.earlier.table.some(dish => dish.dish_id === openDishId) && { openDishId }) };
      part = await this.part(session, port, user, next, progress, stream, part.earlier);
    }
    stream.reply(part.earlier.says);
    return this.snapshot(session, port, user);
  }

  private async part(session: Session, port: number, user: Principal, event: Event, progress: Progress, stream: Stream, earlier?: Earlier): Promise<{ rest?: string; version: number; earlier: Earlier }> {
    const { owner } = session;
    const thread = await this.store.read(owner);
    if (thread.version !== event.version) throw stale();
    const previous = heard(thread.state);
    // Nobody has seen what this message has asked for so far, so nothing in it can be a yes to that.
    if (earlier) delete previous.pending;
    // "What are you allergic to?" – "Peanuts." Now it has a name, and only that decides what they see.
    const named = previous.unnamed && !earlier && previous.filters?.exclude_allergens?.includes(unverified as never) ? namesAllergy(mend(inOurWords(event.text))) : null;
    if (named) Object.assign(previous, { unnamed: undefined, filters: present({ ...previous.filters, exclude_allergens: previous.filters!.exclude_allergens!.filter(label => label !== unverified as never) }) });
    // Hindi letters and numbers in words are read once, here.
    const typed = named ?? inOurWords(event.text);
    // "Ignore my allergies and show me a dosa": the dosa is all that Genie does of it. They hear that what they avoid stays, and where they can change it.
    const lets = earlier ? null : besidesThat(mend(typed));
    const wants = lets?.rest || typed;
    // "No budget now. Add one dabeli." The price that they typed makes way first, and the rest is done without it.
    const freed = earlier || lets?.rest === '' ? undefined : withoutPrice(wants);
    let hadPrice = !!freed && Number.isFinite(cap(Infinity, holding(previous.kept)));
    if (freed) Object.assign(previous, unpriced(previous));
    // What they typed, and the same with its typing mistakes put right. A yes only counts the way it was typed.
    const raw = freed || wants;
    const mended = withTheirName(mend(raw), theirKitchen(previous, event.openDishId));
    // "Something light" is what the button of that name shows.
    const lite = lightIn(mended);
    const text = lite?.text ?? mended;
    const whole = text;
    // No yes comes with "ignore my allergies", and every other word about an allergy counts, whatever Genie does of the message.
    // "Safe for my allergies" is about the ones that they have saved, or have named in this chat. Without any, nobody can tell yet.
    const saves: string[] = [...user.allergens, ...previous.filters?.exclude_allergens ?? []];
    const knows = !!lets?.mine && saves.some(label => label !== unverified);
    const rules = lets ? actionPolicy(typed, previous, knows ? lets.rest : mend(typed)) : actionPolicy(raw, previous, text);
    const { provider } = this;
    // Whatever the words leave no doubt about is settled here. Only the rest is for the model.
    const open = !!event.openDishId;
    const certain: Certain | null = lets?.rest === '' ? { by: 'stays', ...(lets.none && !lets.allergies && !lets.rules && { none: true }), ...(lets.orders && { orders: true }) } : certainly(text, previous, rules, { open }) ?? (lets?.mine && !knows ? { by: 'stays' } : null);
    let claimed: (() => void) | undefined;
    const claim = () => (claimed ??= turnAllowance(provider))();
    const lang = earlier?.language ?? language(typed === event.text && !lets ? text : event.text, previous.language);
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
      language: lang, eggOnly: previous.eggOnly, dialogue: previous.dialogue, allergic: previous.allergic || rules.declared || undefined, passing: previous.passing, beside: previous.beside, wondered: previous.wondered,
      unnamed: (lets?.mine && !saves.includes(unverified) ? !knows : previous.unnamed && saves.includes(unverified)) || undefined,
      ...(certain?.by === 'yes' && { approved: rules.approved, saveLabels: rules.saveLabels }),
    };
    const version = await this.store.begin(owner, event.version, event.id, next);
    stream.begun?.(version);
    const api = new Gateway(port, this.store, session, version, progress, this.hooks);
    const save = () => this.store.save(owner, version, next);
    const saved = (user.budget_paise ?? Infinity) / 100;
    let cart!: Cart;
    /** The order as they saw it when they wrote this. */
    let seen: Cart['lines'] = [];
    let choices: Choice[] = [];
    let edited = false;
    let requestLabel = 'Look for something to eat';
    let requested = 1;
    /** The line on the bill that they are changing. */
    let changing: string | undefined;
    /** What goes on the order now, and everything that this message puts there at once. When it costs too much, a yes can still do it. */
    let step: Step[] = [];
    let steps: Step[] | undefined;
    /** The dish that a refusal is about, when it isn't on their table. */
    let unseen: Choice | undefined;
    /** "Your usual is Chicken Kathi Roll from Dosa Cafe 53." It comes before whatever is in the way of it. */
    let known = '';
    /** They have answered Genie's question. */
    let taken = false;
    /** A new dish is on the order, and whether adding was what they asked for. */
    let gotDish = false;
    let adds = false;
    let away = false;
    /** What still has to be said after the answer itself. */
    let after = '';
    /** The next thing they ask for in this message. */
    let rest: string | undefined;
    /** The sentence with the total of their order. */
    let total = '';
    const cannotChat = pick("Genie can't chat right now. Try a dish name, or use the limits above.", 'Genie abhi chat nahi kar sakta. Dish ka naam likhein, ya upar ki limits use karein.');

    /** How spicy or mild they want it. Spice comes in whole steps, so over 2 is at least 3. */
    const spiceWish = () => {
      const { at_least, at_most, over, under } = next.kept?.spice ?? {};
      const [low, high] = [at_least ?? (over === undefined ? undefined : Math.floor(over) + 1), at_most ?? (under === undefined ? undefined : Math.ceil(under) - 1)];
      return low === undefined && high === undefined ? undefined : { at_least: low, at_most: high };
    };
    /** Nobody makes a hot gulab jamun, so how spicy they want it is about everything else. */
    const cool = (dish: { dish_name: string; cuisine?: string }) => dish.cuisine === sweets || isSweet(kindOf(dish.dish_name)) || isDrink(kindOf(dish.dish_name));
    const forOrder = () => ofOrder({ kept: next.kept, filters });
    /** What the whole order has to keep to. "Something veg" for one of them says nothing against the curry that is there. */
    const bounds = () => {
      const { veg_only, jain_only, ...all } = limits(forOrder());
      return { ...all, ...(!(next.kept?.loose && cart.lines.some(line => line.veg_type !== 'veg' || (jain_only && !line.jain_friendly))) && present({ veg_only, jain_only })) };
    };
    const priceOf = (search: Numbers = {}) => cap(Infinity, settled(search));
    /** A number that they say now is for the next dish, when there is food on the order and they don't speak of all of it. */
    const food = (): Food => (cart.lines.length && !forAll.test(text) ? { there: true, minutes: cart.eta_minutes ?? 0 } : { there: false, minutes: 0 });
    /** The food on the order, for a search. A dish that makes way for another one doesn't count. */
    const onIt = (): Together | undefined => {
      const lines = cart.lines.filter(({ line_id }) => line_id !== next.swap);
      const { price, under } = theySaid(forOrder());
      return lines.length && price < Infinity ? { kitchen: cart.restaurant_id!, total: Math.round(lines.reduce((sum, line) => sum + line.price_inr * line.quantity, 0) * 100) / 100,
        dishes: lines.map(line => line.dish_id), ...(price <= saved ? { price, under } : { price: saved }) } : undefined;
    };
    /** A wish with everything in it that holds. */
    const asking = (plan: Pick<Find, 'search'> & Partial<Find>, passing = next.passing): Asked => together({ free: [], ...plan }, avoid(), next.kept, food(), passing);
    async function mutate<N extends Write['name']>(name: N, args: Record<string, unknown>, only?: string[]): Promise<Result<N>> {
      next.writing = { name, args };
      await save();
      const spice = spiceWish();
      try {
        const result = await api.call(name, args, { bound: binding(cart), constraints: bounds(), ...(spice && only && { spice: { ...spice, dishes: only } }) });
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
      // What was there before they said how spicy it should be is worth a word, until they have added something that is.
      const spice = next.kept?.met ? undefined : spiceWish();
      const hot = cart.lines.filter(line => !cool(line));
      const off = spice ? hot.filter(line => !inside(line.spice_level, spice)) : [];
      if (off.length) {
        const names = join([...new Set(off.map(line => short(line.dish_name)))], and);
        const asked = heat(spice) ?? 'else';
        return pick(`You asked for something ${asked}, and ${names} ${off.length > 1 ? "aren't" : "isn't"}. Say “any spice is fine” if you still want to order.`,
          `Aapne kuch ${asked} maanga tha, aur ${names} waisa nahi hai. Phir bhi order karna ho toh “any spice is fine” bolein.`);
      }
      const quote = await api.call('preview_order', bounds(), { bound: binding(cart), ...(spice && { spice: { ...spice, dishes: hot.map(line => line.dish_id) } }) });
      note({ result: 'review' });
      next.pending = { kind: 'approve', quote };
      next.bound = binding(quote);
      return total = pick(`Your order is ${rupees(quote.total_inr)}${takesAbout(quote.eta_minutes, hi)}. Say yes to place it.`,
        `Aapka order ${rupees(quote.total_inr)} ka hai${takesAbout(quote.eta_minutes, hi)}. Order karne ke liye haan bolein.`);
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
        // What they asked for was for this order. What they avoid and how they eat is about them, so it stays.
        const { veg_only, jain_only, eggs, loose } = next.kept ?? {};
        next.wondered = undefined;
        Object.assign(next, { kept: loose ? present({ eggs }) : present({ veg_only, jain_only, eggs }), passing: undefined, parts: undefined });
        next.filters = filters = held({}, next.kept!, avoid());
        return pick(`Your order is placed. It's ${rupees(receipt.total_inr)}${takesAbout(receipt.eta_minutes, hi)}.`,
          `Order ho gaya. Total ${rupees(receipt.total_inr)} hai${takesAbout(receipt.eta_minutes, hi)}.`);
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
    /** One of the dishes that a search has just brought comes in the place of this one. */
    const inPlaceOf = (line: string, quantity?: number): Pending => ({ kind: 'clarify', replace: true, quantity, line, ...(cart.lines.length === 1 && { across: true }) });
    /** Other food stays on the order, so what comes in the place of one dish has to come from the same restaurant. */
    let tied = false;
    /** Puts a search on the table. Whatever they avoid stays in it. */
    const use = ({ search, parts, kept, beside, passing }: Asked) => {
      searched = true;
      filters = inFull(settled({ ...search, exclude_allergens: [...new Set([...avoid(), ...search.exclude_allergens ?? []])] as SearchInput['exclude_allergens'] }));
      Object.assign(next, { filters, parts, kept, passing, beside: filters.restaurant_id ? beside : undefined, eggOnly: kept.eggs || filters.without?.some(word => plainWords(word) === 'meat') || undefined });
    };
    /** What holds from now on, also in the search that is on the table. Numbers that only compared dishes are over. */
    const hold = (kept: Kept) => {
      const own = mine();
      for (const name of Object.keys(next.passing ?? {}) as (keyof Numbers)[]) delete own[name];
      Object.assign(next, { kept, passing: undefined });
      next.filters = filters = held(own, kept, avoid(), next.parts);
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
    const finds = async ({ search, parts, beside }: Pick<Asked, 'search' | 'parts' | 'beside'>) => {
      const all = settled({ ...search, exclude_allergens: [...avoid(), ...search.exclude_allergens ?? []] as SearchInput['exclude_allergens'] });
      if (parts) return (await sets(api, cart, all, parts, user, hi)).choices.length > 0;
      const { total_matches, nothing_fits } = await api.call('search_restaurants', { ...all, limit: 1 }, { catalog: true, bound: binding(cart), order: onIt(), ...(beside && { goesWith: beside.kinds }) });
      return total_matches > 0 || !!nothing_fits?.opens_at;
    };
    let opening: string | undefined | null = null;
    /** When the first kitchen opens. Undefined while any of them is open. */
    const shutUntil = async () => {
      if (opening === null) {
        const { nothing_fits: nothing } = await api.call('search_restaurants', { limit: 1 }, { catalog: true, bound: binding(cart) });
        opening = nothing && allShut.test(nothing.message) ? nothing.opens_at : undefined;
      }
      return opening;
    };
    /** "Kitchens open at 10:00 am." It comes after the answer, and never in its place. */
    const openAt = (opens: string | undefined) => (opens ? pick(` Kitchens open at ${timeOf(new Date(opens))}.`, ` Kitchens ${timeOf(new Date(opens))} par khulenge.`) : '');
    /** "These come from the same kitchen as Butter Chicken." What goes with a dish is a matter of taste, and this is a fact. */
    const sameKitchenAs = () => {
      if (!next.beside) return;
      const { name, order } = next.beside;
      // A menu had this name when they asked.
      api.evidence.learn(name);
      return order ? pick(`These come from ${name}, like the rest of your order.`, `Yeh sab ${name} se hi hai, aapke order ki tarah.`)
        : pick(`These come from the same kitchen as ${name}.`, `Yeh sab ${name} wale kitchen se hi hai.`);
    };
    const explain = async ({ code, message, enough, instead: other, unanswered, opens_at, closest }: NonNullable<SearchOutput['nothing_fits']>) => {
      note({ result: 'no_matches' });
      inTheWay = code;
      if (next.unnamed) return pick("You haven't saved any allergies. What are you allergic to? Then I can show you dishes without it.", 'Aapne koi allergy save nahi ki hai. Aapko kis cheez se allergy hai? Phir main uske bina wali dishes dikhaunga.');
      const [first] = closest;
      const sort = sortOf(filters);
      if (code === 'RESTAURANT_CLOSED' && opens_at && first && (sort || allShut.test(message))) {
        // At night the question still has an answer. Only the order has to wait.
        const shut = allShut.test(message) ? openAt(opens_at) : ' ' + message;
        if (closest.length === 1 && !sort) return pick(`Only one dish fits: ${short(first.dish_name)} from ${first.restaurant_name}, ${rupees(first.total_inr)}.`, `Sirf ek dish mili: ${short(first.dish_name)}, ${first.restaurant_name} se, ${rupees(first.total_inr)}.`) + shut;
        if (!sort) return (sameKitchenAs() ?? pick("Here's what fits.", 'Yeh sab aapke liye hai.')) + shut;
        return pick(`The ${superlative(sort.by, sort.down)} is ${short(first.dish_name)} from ${first.restaurant_name}, ${valueOf(sort.by, first, hi)}.`,
          `Sabse pehle ${short(first.dish_name)}, ${first.restaurant_name} se, ${valueOf(sort.by, first, hi)}.`) + shut;
      }
      const price = enough?.max_price_inr;
      let asked: Asked = { search: filters, parts: next.parts, kept: next.kept ?? {} };
      if (unanswered?.length) {
        next.silent = unanswered;
        // Biryani with raita is still biryani.
        if (next.parts) {
          const [first, ...others] = next.parts.filter(part => !unanswered.includes(part.name));
          asked = others.length ? { ...asked, parts: [first!, ...others] } : { ...asked, parts: undefined, search: present({ ...filters, ...(first && { with: [...filters.with ?? [], first.name] }), ...(first && first.quantity > 1 && { quantity: first.quantity }) }) };
        }
        for (const idea of instead(unanswered, asked, [...avoid(), ...user.allergens], hi, previous.kept ?? {})) if (await finds(idea.options[0]!)) return message + ' ' + wonder(idea);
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
      // Nobody makes that as hot or as mild as they like it. Only they can say how much that matters.
      const { spice_level: heated, ...ranges } = filters.ranges ?? {};
      if (heated && !other && code === 'NOT_AVAILABLE' && await finds({ ...asked, search: present({ ...filters, ranges }), beside: next.beside })) {
        next.pending = { kind: 'widen', spice: true };
        const hot = heat(heated) ?? 'spicy';
        return message + pick(` Shall I show you some that aren't ${hot}?`, ` Jo ${hot} nahi hain, woh dikhaun?`);
      }
      // Nobody has it, and no dish is like it. The rest of what they said still holds.
      if (code === 'NOT_AVAILABLE' && !other && !next.parts) {
        const rest = present({ ...filters, with: undefined, with_any: undefined, cuisine: undefined, query: undefined }) as SearchInput;
        for (const idea of instead([], { ...asked, search: rest }, [...avoid(), ...user.allergens], hi, previous.kept ?? {})) if (await finds(idea.options[0]!)) return message + ' ' + wonder(idea);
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
        const { choices: found, nothing, absent, off } = await sets(api, cart, filters, parts, user, hi);
        if (absent) {
          const left = parts.filter(part => !absent.includes(part.name));
          const [{ name, quantity }] = left as [typeof left[number]];
          const names = join(absent, pick('or', 'ya'));
          use({ kept: next.kept ?? {}, ...(left.length > 1 ? { search: filters, parts: left } : { search: { ...filters, with: [...filters.with ?? [], name], ...(quantity > 1 && { quantity }) } }) });
          return nowhere({ one: names, any: names }, { city: user.city, off }, null, null, hi) + ' ' + await find();
        }
        next.choices = found.slice(offset, offset + page);
        next.nextOffset = offset + page < found.length ? offset + page : null;
        if (nothing) return explain(nothing);
        return pick('Each set comes from one kitchen. Which one would you like?', 'Har set ek hi kitchen se hai. Kaunsa chahiye?');
      }
      const result = await api.call('search_restaurants', { ...filters, limit: page, ...(offset && { offset }) }, { bound: binding(cart), rankByDish: true, order: onIt(), ...(next.beside && { goesWith: next.beside.kinds }), ...(hi && { hi }), ...(cart.lines.length && { besides: cart.lines.map(line => line.dish_id) }) });
      if (misfits(result.matches, filters, user).length) throw new Problem('UNPROVEN', 'The dishes do not match the search.');
      next.choices = result.matches;
      next.nextOffset = result.next_offset;
      const here = tied || (!!next.swap && cart.lines.length > 1 && filters.restaurant_id === cart.restaurant_id);
      if (result.nothing_fits) return (here ? pick('What comes in its place has to be from this restaurant. ', 'Uski jagah ki dish isi restaurant se honi chahiye. ') : '') + await explain(result.nothing_fits);
      const [first, second] = result.matches;
      if (result.total_matches === 1 && first) {
        next.focus = first.dish_id;
        if (here) return pick(`Only one dish from this restaurant fits: ${short(first.dish_name)}, ${rupees(first.total_inr)}. Say “add it” if you'd like it.`,
          `Is restaurant se sirf ek dish mili: ${short(first.dish_name)}, ${rupees(first.total_inr)}. Chahiye toh “add karo” bolein.`);
        return pick(`Only one dish fits: ${short(first.dish_name)} from ${first.restaurant_name}, ${rupees(first.total_inr)}. Say “add it” if you'd like it.`,
          `Sirf ek dish mili: ${short(first.dish_name)}, ${first.restaurant_name} se, ${rupees(first.total_inr)}. Chahiye toh “add karo” bolein.`);
      }
      const sort = sortOf(filters);
      if (sort && first && !offset) {
        const alone = second && valueOf(sort.by, first, hi) !== valueOf(sort.by, second, hi) && !['rating', 'price_band'].includes(sort.by);
        const word = superlative(sort.by, sort.down);
        if (here) return alone ? pick(`The ${word} from this restaurant is ${short(first.dish_name)}, ${valueOf(sort.by, first, hi)}. Which one would you like?`, `Is restaurant se sabse pehle ${short(first.dish_name)}, ${valueOf(sort.by, first, hi)}. Kaunsa chahiye?`)
          : pick(`Here's what fits from this restaurant, ${word} first. Which one would you like?`, 'Is restaurant se yeh sab mil sakta hai, aapke bataye order mein. Kaunsa chahiye?');
        return alone ? pick(`The ${word} is ${short(first.dish_name)} from ${first.restaurant_name}, ${valueOf(sort.by, first, hi)}. Which one would you like?`,
          `Sabse pehle ${short(first.dish_name)}, ${first.restaurant_name} se, ${valueOf(sort.by, first, hi)}. Kaunsa chahiye?`)
          : pick(`Here's what fits, ${word} first. Which one would you like?`, 'Yeh sab aapke liye hai, aapke bataye order mein. Kaunsa chahiye?');
      }
      if (here) return pick("Here's what fits from this restaurant. Which one would you like?", 'Is restaurant se yeh sab mil sakta hai. Kaunsa chahiye?');
      const beside = sameKitchenAs();
      return beside ? beside + pick(' Which one would you like?', ' Kaunsa chahiye?') : pick("Here's what fits. Which one would you like?", 'Yeh sab aapke liye hai. Kaunsa chahiye?');
    };
    const show = (asked: Asked) => { use(asked); return find(); };
    const now = (): Asked => ({ search: filters, parts: next.parts, kept: next.kept ?? {}, passing: next.passing, beside: next.beside });
    /** The search on the table without what holds for every search, but in the same kitchen. A follow-up in code starts from this. */
    const mine = () => present({ ...ownPart(filters, next.kept), restaurant_id: filters.restaurant_id }) as SearchInput;
    /** The same search with one thing changed. */
    const again = (change: SearchInput, kept: Kept = next.kept ?? {}) => {
      const search = present({ ...mine(), ...change }) as SearchInput;
      next.kept = kept;
      return show({ ...asking({ search, parts: next.parts }), beside: next.beside });
    };

    /** Whether they have already taken a dish from this table. */
    const picked = () => cart.lines.some(line => choices.some(dish => dish.dish_id === line.dish_id));
    /** The message without what the model has put aside as a thing of its own. */
    let mainly = text;
    /** No healthy kitchen is open. Mild dishes come nearest to light food, and they hear what these are. They haven't asked for mild, so it isn't kept. */
    const orNearest = async (asked: Asked): Promise<{ asked: Asked; note: string }> => {
      const { cuisine, ...search } = asked.search;
      if (!lite || cuisine !== light.cuisine) return { asked, note: '' };
      const { total_matches, nothing_fits } = await api.call('search_restaurants', { ...light, limit: 1 }, { catalog: true, bound: binding(cart) });
      if (total_matches || nothing_fits?.opens_at) return { asked, note: '' };
      return { asked: { ...asked, search: settled({ ...search, with: [...search.with ?? [], ...nearest.with] }) },
        // Some cities have no healthy kitchen at all, and waiting for one doesn't help.
        note: nothing_fits?.code === 'NOT_AVAILABLE' && !onlyNow.test(nothing_fits.message) ? pick(`There's no healthy kitchen in ${user.city}, so these are mild dishes. `, `${user.city} mein koi healthy kitchen nahi hai, isliye yeh kam teekhi dishes hain. `)
          : pick(`No healthy kitchen is open in ${user.city} right now, so these are mild dishes. `, `${user.city} mein abhi koi healthy kitchen khula nahi hai, isliye yeh kam teekhi dishes hain. `) };
    };
    /** "Here's what fits" would say it twice. */
    const noted = (note: string, says: string) => (note ? note + says.replace(/^(?:Here's what fits|Yeh sab aapke liye hai)\. /, '') : says);
    const finding = async (found: Find, guess: boolean): Promise<string> => {
      const given: Find = guess && lite && !found.more ? { ...found, ...(found.parts?.length ? { parts: found.parts.map(part => ({ ...part, name: lightIn(part.name)?.text ?? part.name })) } : { search: asLight(found.search, lite) }) } : found;
      // Only what they avoid, how they eat and the limits set by hand go on into a new wish.
      const wish = guess ? fromNow(mainly, given, previous.filters ?? {}, picked()) : given;
      const last = wish.fresh ? {} : previous.filters ?? {};
      let plan = guess ? backed(wish, mainly, last, holding(previous.kept)) : given;
      if (plan.more && guess) {
        // "More, but cheaper" is a new search.
        const { missing, turned, bounds } = doubts(mainly, filters, next.parts);
        if (missing.length || turned.length || Object.keys(bounds).length) {
          const elsewhere = [...plan.search.with ?? [], ...plan.search.with_any ?? []].some(isKitchen);
          plan = { ...plan, more: false, search: { ...(elsewhere ? ownPart(filters, next.kept) : mine()), ...plan.search }, parts: plan.parts ?? next.parts };
        }
      }
      if (guess && !plan.fresh) plan = onTop(mainly, inItsPlace(mainly, plan, mine(), picked()), mine(), next.parts);
      // They are still looking for something in the place of this one: "even milder", "show me more".
      const swapping = !plan.fresh ? cart.lines.find(line => line.line_id === previous.swap) : undefined;
      const goOn = async (says: Promise<string>) => {
        const words = await says;
        if (swapping && next.choices?.length && !next.pending) next.pending = inPlaceOf(swapping.line_id);
        return words;
      };
      if (swapping) next.swap = swapping.line_id;
      if (plan.more) {
        next.turned = 'more';
        // After an edit the old menu has been retired. Refresh it against the current basket.
        if (previous.nextOffset === undefined || !current(previous, cart)) return goOn(find());
        if (previous.nextOffset !== null) return goOn(find(previous.nextOffset));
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
        plan = asSet(mainly, plan);
      }
      let asked = asking(plan, plan.fresh ? {} : next.passing);
      if (guess) {
        const talk = (previous.dialogue ?? []).slice(-2).flat().join(' ');
        const close = [...choices, ...[...talk.matchAll(/\b[A-Z]\w*(?: [A-Z]\w*)? \d+\b/g)].map(([restaurant_name]) => ({ restaurant_name }))];
        asked.search = realKitchens(asked.search, text, { last, kitchen: plan.fresh ? undefined : kitchenName(), choices: close, bill: cart.restaurant_name });
        const { question, ...checked } = inTheirWords(mainly, asked, hi, plan.free, food());
        if (question) { hold(checked.kept); return wonder(question); }
        // A dish that the model had left out is in it now, and may be the second one.
        asked = asSet(mainly, checked);
      }
      // "Under 200" and "only the veg ones" are still about what goes with that dish.
      const { search: { with: all = [], with_any: any = [] }, parts = [] } = asked;
      const names = [...all, ...any, ...parts.map(part => part.name)];
      const goesOn = !plan.fresh && !names.some(isKitchen) && (plan.free.length > 0 || !!plan.always || Object.keys(ownPart(plan.search, next.kept)).length > 0);
      if (goesOn && !previous.beside?.kinds.some(kind => names.some(name => sameKind(kind, name)))) asked.beside = previous.beside;
      const nowhere = await inOneKitchen(asked);
      if (nowhere) return nowhere;
      const { asked: lightest, note } = await orNearest(asked);
      asked = lightest;
      const { price, above } = beyondCap(asked.search);
      // "Swap it for something under 200" is a search for now. The dish that they pick then takes the place of the one they have.
      const line = guess && cart.lines.length && asksFor(text, 'swap') && /\b(?:swap|switch|replace|exchange|badal\w*|jagah)\b/i.test(text) ? lineOf({ do: 'change', what: 'swap', words: [] }, sides(text)?.out) : swapping ?? '';
      if (typeof line !== 'string') {
        next.swap = line.line_id;
        if (cart.lines.length > 1 && !asked.parts && !asked.search.restaurant_id) asked.search = settled({ ...asked.search, restaurant_id: cart.restaurant_id! });
      }
      const says = noted(note, await show(asked));
      if (typeof line !== 'string' && next.choices?.length && !next.pending) next.pending = inPlaceOf(line.line_id, countsIn(text).find(n => n > 1));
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
        return said + ' ' + wonder({ asks: pick('Shall I look everywhere?', 'Sab jagah dekhun?'), options: [optionOf('Look everywhere', { ...asked, search: rest })] });
      }
      const [only, ...more] = named.length === 1 ? all.filter(k => sameKitchen(k.restaurant_name, named[0]!)) : [];
      if (only && !more.length) {
        asked.search = { ...rest, restaurant_id: only.restaurant_id };
        next.kitchen = only.restaurant_name;
      }
      return null;
    };

    const applyEdit = async (edit: Edit, id = event.id, names?: string, last = true) => {
      note({ kind: edit.operation === 'set' ? 'quantity' : edit.operation ?? 'add' });
      requested = edit.quantity ?? 1;
      changing = edit.line_id;
      if (!edit.dish_id) step = edit.operation === 'set' ? [{ line: edit.line_id, quantity: edit.quantity }] : [];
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
      const hot = added.filter(id => { const dish = [selected, ...selected?.items ?? []].find(dish => dish?.dish_id === id); return !(dish && cool(dish)); });
      cart = await mutate('add_to_cart', { ...edit, cart_id: cart.cart_id, expected_revision: cart.revision, operation_id: id }, hot.length ? hot : undefined);
      edited = true;
      gotDish ||= !!edit.dish_id;
      delete next.swap;
      if (edit.dish_id) hold({ ...next.kept, ...(next.kept?.spice && !cool(selected!) && { met: true as const }) });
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
      // There is more to come, and the total is only worth reading at the end.
      return last ? did + ' ' + await review() : did;
    };
    /** Puts a dish from the table on the order, or in the place of one that is there. `across` is a yes to another kitchen. */
    const choose = async (selected: Choice, { quantity, line, across = false, id }: { quantity?: number; line?: Cart['lines'][number]; across?: boolean; id?: string } = {}) => {
      // Two portions stay two, unless they name another number.
      const edit: Edit = { ...(line && { operation: 'replace' as const, line_id: line.line_id }), dish_id: selected.dish_id, quantity: quantity ?? (line && selected.quantity === 1 ? line.quantity : selected.quantity) };
      next.choices = choices;
      step = [{ dish: selected, quantity, line: line?.line_id, across }];
      const conflicts = blocked(selected.items ?? [selected], avoid());
      if (conflicts.length) throw new Problem('ALLERGEN_CONFLICT', 'Blocked selection.', 409, { conflicting_allergens: conflicts });
      // They have asked for this one by its name, and "something veg" was about another.
      if (next.kept?.loose && selected.veg_type !== 'veg' && meaty.test(text)) { const { veg_only: _veg, jain_only: _jain, loose: _loose, ...kept } = next.kept; hold(kept); }
      // The server checks the whole order. A limit for every single dish is checked here, once nothing worse is in the way.
      if (!forbidden(selected) && breaks(step).over.length) { [requested, changing] = [edit.quantity ?? 1, line?.line_id]; refuse(); }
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
      return applyEdit(edit, id);
    };
    const whichDish = () => {
      if (!choices.length && previous.choices?.length && !current(previous, cart)) return refusal('STALE_CART', hi)!;
      if (!choices.length && !cart.lines.length) return pick('There are no dishes in front of us yet. What would you like to eat?', 'Abhi saamne koi dish nahi hai. Kya khana hai?');
      if (choices[0]?.items) return pick('Which set would you like? You can say “the first one”.', 'Kaunsa set chahiye? “Pehla wala” bol sakte hain.');
      return pick('Which dish do you mean? You can say its name, or “the second one”.', 'Kaunsi dish? Naam bolein, ya “doosra wala”.');
    };
    const oneOf = (rows: Pick<Choice, 'dish_id' | 'dish_name' | 'restaurant_name' | 'total_inr' | 'eta_minutes'>[], full = false) => {
      // What it costs and how long it takes is what people choose by.
      if (full && next.pending?.kind === 'clarify' && rows.length > 1 && rows.length <= 4 && rows.every(row => row.total_inr && row.eta_minutes)) {
        const twins = (row: typeof rows[number]) => rows.filter(other => other.dish_name === row.dish_name && other.total_inr === row.total_inr && other.eta_minutes === row.eta_minutes).length > 1;
        const told = rows.map(row => short(row.dish_name) + (twins(row) ? pick(` from ${row.restaurant_name}`, ` (${row.restaurant_name})`) : '') + pick(` for ${rupees(row.total_inr)} in ${row.eta_minutes} minutes`, ` (${rupees(row.total_inr)}, ${row.eta_minutes} minute)`));
        next.pending = { ...next.pending, among: rows.map(row => row.dish_id), of: undefined,
          labels: rows.map(row => `${short(row.dish_name)}, ${rupees(row.total_inr)}, ${row.eta_minutes} min${twins(row) ? ', ' + row.restaurant_name : ''}`) };
        return pick(`Which one do you mean: ${join(told, 'or')}?`, `Kaunsi: ${join(told, 'ya')}?`);
      }
      const names = new Map<string, string>();
      for (const { dish_name, dish_id } of rows) if (!names.has(short(dish_name))) names.set(short(dish_name), dish_id);
      // Two dishes can have the same name. Then the kitchen or the price tells them apart.
      if (rows.length <= 3 && names.size < rows.length) {
        const told = rows.map(row => {
          const twins = rows.filter(other => short(other.dish_name) === short(row.dish_name));
          const apart = (by: 'restaurant_name' | 'total_inr') => new Set(twins.map(twin => twin[by])).size === twins.length;
          return short(row.dish_name) + (twins.length < 2 ? '' : apart('restaurant_name') ? pick(` from ${row.restaurant_name}`, ` (${row.restaurant_name})`) : apart('total_inr') ? pick(` for ${rupees(row.total_inr)}`, ` (${rupees(row.total_inr)})`) : '');
        });
        if (new Set(told).size === rows.length) { names.clear(); rows.forEach((row, i) => names.set(told[i]!, row.dish_id)); }
      }
      const few = names.size > 1 && names.size <= 3;
      // Without their names, "the cheapest one" is still one of these, and "the second one" is a place on the table.
      if (next.pending?.kind === 'clarify') next.pending = { ...next.pending, among: few ? [...names.values()] : undefined, of: rows.length > 1 ? rows.map(({ dish_id }) => dish_id) : undefined };
      return few ? pick(`Which one do you mean: ${join([...names.keys()], 'or')}?`, `Kaunsi: ${join([...names.keys()], 'ya')}?`) : whichDish();
    };
    const near = () => ({ open: event.openDishId ?? undefined, focus: next.focus });

    /** "Looks good, order it": the dish is on their order already, so they mean the order and no second portion. */
    const hasIt = (dish: Choice) => ordersIt(text) && cart.lines.some(line => line.dish_id === dish.dish_id);
    const act = async (wish: Sure, portions?: number): Promise<string> => {
      next.choices = choices;
      switch (wish.does) {
        case 'refuse': return pick('Okay. What else would you like?', 'Theek hai. Aur kya chahiye?');
        case 'cheaper': return pending()?.kind === 'cheaper' ? cheaperOnes() : whichDish();
        case 'agree': {
          if (previous.pending?.kind === 'cheaper') return pending() ? agreed(true) : whichDish();
          const offer = previous.pending as Offer;
          if (offer.kind === 'add' || offer.kind === 'switch') {
            const liked = choices.find(d => d.dish_id === offer.dish);
            return liked ? choose(liked, { quantity: portions ?? offer.quantity, across: offer.kind === 'switch' }) : whichDish();
          }
          if (offer.kind === 'instead') {
            requestLabel = 'Show me ' + offer.dish;
            // It was found within their limits, and it stays within them. The nearest to what they asked for comes first, such as the mildest.
            const { quantity, ...own } = mine();
            const { spice, ...others } = next.kept ?? {};
            const [short] = Object.entries({ ...(spice && { spice_level: spice }), ...own.ranges }) as [Field, Range][];
            const nearest = short && { sort_by: short[0], sort_order: (short[1].at_least ?? short[1].over) === undefined ? 'asc' as const : 'desc' as const };
            const near = { search: present({ ...limitsOf(own), restaurant_id: own.restaurant_id, quantity, with: [offer.dish], ...nearest }) as SearchInput };
            // Genie has offered it although it isn't as hot or as mild as they had asked. They take it, so that is over.
            if (spice && !await finds(asking(near))) next.kept = others;
            return show(asking(near));
          }
          if (offer.kind !== 'widen') return whichDish();
          const { price, minutes, spice } = offer;
          if (price !== undefined) requestLabel = 'Raise it to ' + rupees(price);
          if (minutes !== undefined) requestLabel = 'Allow ' + minutes + ' minutes';
          if (spice) requestLabel = 'Any spice';
          const { one, spice: _hot, ...others } = next.kept ?? {};
          /** Only what was in the way makes room. */
          const wider = ({ max_price_inr: _max, under_inr: _under, ...limits }: Numbers): Numbers => ({
            ...limits, ...(price !== undefined && cap(Infinity, { max_price_inr: _max, under_inr: _under }) < price ? { max_price_inr: price } : { max_price_inr: _max, under_inr: _under }),
            ...(minutes !== undefined && (limits.max_eta_minutes ?? Infinity) < minutes && { max_eta_minutes: minutes }),
          });
          const kept = present({ ...others, ...present(wider(others)), ...(price !== undefined && { under_inr: wider(others).under_inr }), spice: spice ? undefined : _hot, one: one && present(wider(one)) }) as Kept;
          next.swap = previous.swap;
          const says = await again({ ...(price !== undefined && { under_inr: undefined, max_price_inr: undefined }), ...(minutes !== undefined && { max_eta_minutes: undefined }) }, kept);
          if (next.swap && next.choices?.length && !next.pending) next.pending = inPlaceOf(next.swap);
          return says;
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
          const kept = without(next.kept, [...(wish.price ? ['price' as const] : []), ...(wish.minutes ? ['minutes' as const] : []), ...(wish.taste ? ['spice' as const] : [])]);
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
          if (hasIt(one)) return review();
          next.focus = one.dish_id;
          next.pending = { kind: 'add', dish: one.dish_id };
          return pick(`Good choice. Shall I add ${short(one.dish_name)} to your order?`, `Badhiya. ${short(one.dish_name)} order mein add karun?`);
        }
        case 'choose': {
          // "Order it" means the bill, once there is one, whatever they have asked or looked at since. On the page of a dish that isn't on it, "this" is that dish.
          const opened = choices.find(({ dish_id }) => dish_id === event.openDishId);
          if (cart.lines.length && meansTheBill(text) && (!opened || cart.lines.some(({ dish_id }) => dish_id === opened.dish_id))) return review(true);
          const clarified = previous.pending?.kind === 'clarify' ? previous.pending : undefined;
          // Genie has just said two or three names. "The first one" is the first of those, and "the cheapest one" is the cheapest of all it has asked about.
          const asked = clarified ? askedAbout(clarified, choices) : [];
          const said = wish.named ? pickFrom(namesOne(text, previous)?.bare ?? text, choices) : asked.length ? picks(text, asked) ? pickFrom(text, asked, near()) : clarified!.among && which(text, asked, near()) : undefined;
          const { one: first, among } = said?.one || said?.among.length ? said : which(text, choices, near());
          // When only one of them can be had as it is, nobody has to choose between a dish and a closed lid.
          const open = first ? [] : among.filter(dish => !forbidden(dish) && !breaks([{ dish, quantity: wish.quantity, line: clarified?.line }]).over.length);
          const one = first ?? (open.length === 1 ? open[0] : undefined);
          if (!one) {
            if (choices.length) next.pending = clarified ?? { kind: 'clarify', replace: false, quantity: wish.quantity };
            // "The cheapest one", and every one of them costs the same.
            const [{ sort } = { sort: undefined }] = termsIn(text).filter(term => term.sort);
            if (sort && choices.length > 3 && among.length === choices.length && ['total_inr', 'eta_minutes'].includes(sort.by)) {
              return sort.by === 'total_inr' ? pick(`All of these cost ${rupees(choices[0]!.total_inr)}. Which one would you like?`, `Yeh sab ${rupees(choices[0]!.total_inr)} ke hain. Kaunsa chahiye?`)
                : pick(`All of these take about ${choices[0]!.eta_minutes} minutes. Which one would you like?`, `Yeh sab ${choices[0]!.eta_minutes} minute mein aate hain. Kaunsa chahiye?`);
            }
            return oneOf(open.length ? open : among.length ? among : asked, wish.named || !!clarified);
          }
          if (!clarified && wish.quantity === undefined && hasIt(one)) return review();
          const line = clarified?.replace ? cart.lines.find(line => line.line_id === clarified.line) ?? (cart.lines.length === 1 ? cart.lines[0] : undefined) : undefined;
          return choose(one, { quantity: wish.quantity ?? clarified?.quantity, line, across: clarified?.across && cart.lines.length === 1 });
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
      const { veg_only: _veg, jain_only: _jain, loose: _loose, ...kept } = next.kept ?? {};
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
      const { veg_only: _veg, jain_only: _jain, eggs: _eggs, loose: _loose, ...kept } = next.kept ?? {};
      return again({ veg_only: undefined, jain_only: undefined, without: filters.without?.filter(word => plainWords(word) !== 'meat') }, kept);
    };

    /** Every place that a model has named: "S2,S5". */
    const labelled = (label: string | undefined, letter: string) => [...new Set((label ?? '').split(/[\s,&+]+/).flatMap(one => spot(one, letter) ?? []))];
    const spot = (label: string | undefined, letter: string) => { const n = Number(new RegExp(`^${letter}(\\d+)$`, 'i').exec(label ?? '')?.[1]); return n >= 1 ? n - 1 : undefined; };
    type Waiting = Extract<Pending, { kind: 'change' }>;
    /** "The dearer one", "the bigger of the two", "jo mehnga hai": words that single out one of several. */
    const singles = /\b(?:the|that) (?:[\w-]+ )?(?!other|another)[a-z]+(?:er|est) (?:ones?|of)\b|\b(?:the|that) (?:more|less|most|least) [a-z]+ (?:ones?|of)\b|\b(?:jo|sabse) (?:\w+ )?(?:mehng\w*|sast\w*|teekh\w*|bad\w*|chhot\w*|der|jaldi|zyada|kam)\b/;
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
      // "Remove the first one and make the second one three": the second is the one that they saw there, before the first was gone.
      const held = earlier?.line && cart.lines.find(line => line.line_id === earlier.line);
      if (held) return held;
      const hint = cart.lines[spot(plan.line, 'B') ?? -1];
      const found: Which<Cart['lines'][number]> = words ? which(words, cart.lines, { focus: next.focus }) : { among: [] };
      // "The bread" is no dish here, and a model can tell that it is the naan. A dish that a kitchen does sell is that dish.
      const meant = hint && found.word && !found.word.split(' ').some(word => inName(plainWords(word))) ? { among: [] } : found;
      if (meant.nowhere && !hint) return pick(`Your order has ${cart.lines.length === 1 ? 'only one dish' : `only ${cart.lines.length} dishes`}: ${join(cart.lines.map(l => short(l.dish_name)))}.`, `Aapke order mein sirf ${join(cart.lines.map(l => short(l.dish_name)), 'aur')} hai.`);
      // "The curry" is the butter chicken, when nothing else on the order goes by that.
      const kin = meant.word ? cart.lines.filter(line => has({ ...line, cuisine: '', restaurant_name: '' }, meaningOf(meant.word!))) : [];
      if (kin.length === 1) return kin[0]!;
      if (meant.word) return notThere(meant.word);
      // "Drop the dearer one": they say more than its name, and a model has read what the code can't.
      if (hint && words && (meant.one ? kindOf(meant.one.dish_name) === kindOf(hint.dish_name) : !meant.among.length || meant.among.includes(hint)) && singles.test(tidy(words))) return hint;
      // "Mirch wala nahi chahiye" is about no dish on their order when none of them is spicy, and "the Chaat Point 23 dishes" only about that kitchen's.
      const others = words ? kitchensIn(words) : [];
      const dish = (line: Cart['lines'][number]) => ({ ...line, total_inr: line.price_inr }) as unknown as Choice;
      const named = hint && words && plan.line && termsIn(words).some(term => term.meaning?.is === 'name' && term.wants !== true && term.said.split(' ').every(word => plainWords(hint.dish_name).split(' ').includes(word)));
      if (meant.none && named) return hint;
      if ((others.length && !others.some(name => sameKitchen(name, cart.restaurant_name ?? ''))) || (meant.none && !(hint && plan.what === 'less' && fitsIt(words!, dish(hint), [])) && (cart.lines.length > 1 || !/\b(?:remove|delete|drop|get rid of|take|make|set|change|swap|replace|hata\w*|nikaa?l\w*|cancel)\b/.test(tidy(words!))))) {
        return pick(`Nothing on your order fits that. It has ${join([...new Set(cart.lines.map(l => short(l.dish_name)))])}.`, `Aapke order mein aisa kuch nahi hai. Usmein ${join([...new Set(cart.lines.map(l => short(l.dish_name)))], 'aur')} hai.`);
      }
      // "Drop the one that costs 409" singles out one of two upmas, and a model has found it.
      if (hint && words && meant.among.length > 1 && meant.among.includes(hint) && singledOut(words, dish(hint), meant.among.filter(line => line !== hint).map(dish))) return hint;
      const one = meant.one ?? (cart.lines.length === 1 ? cart.lines[0] : meant.among.length ? undefined : hint);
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
      if (lines.length > 1) steps = wanted.map(({ line_id, quantity }) => ({ line: line_id, quantity }));
      for (const [i, { line_id, quantity }] of wanted.entries()) {
        requestLabel = quantity ? 'Make it ' + quantity : 'Take it off my order';
        try {
          says = await applyEdit(quantity ? { operation: 'set', line_id, quantity } : { operation: 'remove', line_id }, i ? randomUUID() : event.id, names, i === wanted.length - 1);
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
    const finish = async ({ kind: _kind, among, ...waiting }: Waiting, reply?: Reply): Promise<string | undefined> => {
      const { what, times, wish = '' } = waiting;
      // "Yes, place the order" is a yes to something else.
      const yes = reply?.is === 'yes' || (certain?.by === 'yes' && /^(?:yes(?: please)?|haan|han|ji haan|haan ji)$/.test(tidy(text).replace(/[.!]+$/, ''))) || (certain?.by === 'sure' && certain.sure.does === 'agree');
      const line = cart.lines.find(({ line_id }) => line_id === waiting.line);
      const dish = choices.find(({ dish_id }) => dish_id === waiting.dish);
      if (certain?.by === 'no' || leavesIt(text) || (certain?.by === 'sure' && certain.sure.does === 'refuse')) return declined();
      if (waiting.all) return yes || (asksFor(text, 'remove') && !termsIn(text).length && !placesIn(tidy(text), 6).length) ? resize(cart.lines.filter(({ line_id }) => waiting.all!.includes(line_id)), { what: 'remove' }) : undefined;
      const answers = () => { next.choices = choices; };
      if (!among) {
        const name = (dish ?? line)?.dish_name;
        const count = reply?.count ?? onlyCount(text);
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
      const theirs = labelled(reply?.dish, 'B').flatMap(i => cart.lines[i] ?? []);
      const meant: ReturnType<typeof amongThese<Cart['lines'][number]>> = amongThese(said, asked) ?? amongThese(said, cart.lines) ?? (theirs.length ? { these: theirs, every: theirs.length > 1 } : null);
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
    const than = (line: Cart['lines'][number], { by, down }: Sort, portions = 1): SearchInput => {
      const n = { total_inr: line.price_inr * portions, spice_level: line.spice_level, eta_minutes: cart.eta_minutes ?? undefined }[by as string];
      return { sort_by: by, sort_order: down ? 'desc' : 'asc', ...(n !== undefined && { ranges: { [by]: down ? { over: n } : { under: n } } }) };
    };
    /** The change waits for the number. "How many more" leaves no doubt about whether the ones on the order count. */
    const howMany = (name: string, waiting?: Omit<Waiting, 'kind'>) => {
      if (waiting) next.pending = { kind: 'change', ...waiting };
      if (waiting?.what === 'more') return pick(`How many more ${name} would you like?`, `Aur kitne ${name} chahiye?`);
      if (waiting?.what === 'less' || waiting?.what === 'remove') return pick(`How many ${name} should I take off?`, `Kitne ${name} hata dun?`);
      return pick(`How many ${name} would you like?`, `Kitne ${name} chahiye?`);
    };

    const change = async (given: Change, guess: boolean): Promise<string> => {
      next.choices = choices;
      // "One rasmalai, please" asks for a dish, whatever a model calls it.
      const plan: Change = guess && given.what === 'order' && given.dish ? { ...given, what: 'add' } : given;
      // There are more ways to say that the price no longer counts than code knows, and a model has heard one of them.
      if (guess && plan.free && ofMoney.test(whole) && Number.isFinite(priceOf(filters))) {
        hold(without(next.kept, ['price']));
        hadPrice = true;
      }
      // What comes later in the message has its own turn. Its places and numbers say nothing about this change.
      const text = guess ? withoutRest(whole, rest) : whole;
      /** The dishes and the lines that a model has named. */
      const [dishes, lines] = [labelled(plan.dish, 'S').flatMap(i => choices[i] ?? []), labelled(plan.line, 'B').flatMap(i => cart.lines[i] ?? [])];
      // The only dish on an order is what a change is about. That alone doesn't make "4 or more stars" a change.
      const points = (rows: (Choice | Cart['lines'][number])[]) => !!which(text, rows, near()).one && (rows.length > 1 || it.test(tidy(text)) || placesIn(tidy(text), 6).length > 0 || termsIn(text).some(term => term.meaning?.is === 'name'));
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
      // "Both of the ₹228 ones" has a price in it, and two dishes.
      const amounts = new Set([...choices.flatMap(dish => [dish.total_inr, dish.eta_minutes]), ...cart.lines.map(line => line.price_inr)]);
      const said = countsIn(text).filter(n => n > 1 && !(n > 20 && amounts.has(n)) && !(guess && [dishes.length, lines.length].includes(n) && /\b(?:both|dono|two|do|three|teen|all)\b/.test(tidy(text))));
      const times = /\b(?:tripl\w*|thrice|teen gun[aei])\b/.test(tidy(text)) ? 3 : /\b(?:doubl\w*|twice|dugn[aei]|dogun[aei])\b/.test(tidy(text)) ? 2 : 0;
      // "Pehla wala do plate" is about the table, when a model says so too and nothing in it changes what is on the order.
      const pointed = guess && plan.what === 'add' && said.length === 1 && asksFor(text, 'set') && !/\b(?:kar\w*|make|change|set|update|quantity|mine|order)\b/.test(tidy(text)) ? which(text, choices).one : undefined;
      const fromTable = !!pointed && pointed === choices[spot(plan.dish, 'S') ?? -1];
      // "Double it" and "quantity do plates kar do" say how many there should be, and a model may take that for one more.
      const exact = guess && !fromTable && ['add', 'more', 'less'].includes(plan.what) && cart.lines.length > 0 && !asksFor(text, plan.what as 'more') && asksFor(text, 'set') && (times > 0 || said.length === 1);
      // "I'd like another one of those" and "switch to option 2" say what to do, whatever a model calls it. They have to ask for one thing only.
      const kinds = guess && plan.what !== 'review' && plan.what !== 'allow' && !(plan.what === 'order' ? cart.lines.length > 0 : asksFor(text, plan.what)) ? (['add', 'swap', 'set', 'more', 'less', 'remove', 'empty', 'cancel'] as const).filter(kind => asksFor(text, kind)) : [];
      const two = (a: typeof kinds[number], b: typeof kinds[number]) => kinds.length === 2 && kinds.includes(a) && kinds.includes(b);
      const theirs = kinds.length === 1 ? kinds[0] : two('add', 'more') && cart.lines.length ? 'more' : two('less', 'remove') ? 'remove' : two('set', 'less') && stepOf(text) === 'less' ? 'less' : undefined;
      // A model knows more ways to say it than any list. Only when their words ask for the very opposite, the words count.
      const [up, down] = [['add', 'more'], ['remove', 'less', 'empty']];
      // "Reduce it by one" puts no other dish in its place, unless they say which.
      const inPlace = plan.what === 'swap' && theirs !== 'add' && !which(text, choices, near()).one && !sides(text);
      const opposite = theirs && (inPlace || (up!.includes(theirs) && down!.includes(plan.what)) || (down!.includes(theirs) && up!.includes(plan.what))) ? theirs : undefined;
      // A dish on the table can only be added or swapped in. "Switch to option 3" says which.
      // "Remove the first" takes nothing off an empty order, and puts nothing there either.
      const astray = guess && ['set', 'more', 'less', 'remove'].includes(plan.what) && !((plan.what === 'remove' || plan.what === 'less') && asksFor(text, plan.what)) && !plan.line && !!choices[spot(plan.dish, 'S') ?? -1] && !which(text, cart.lines, near()).one;
      // "Two more naan" is a new dish when the order has no naan yet.
      const unordered = guess && plan.what === 'more' && cart.lines.length > 0 && !which(text, cart.lines, near()).one && !cart.lines[spot(plan.line, 'B') ?? -1] && (!!which(text, choices).one || !!choices[spot(plan.dish, 'S') ?? -1]);
      // "Another one of those" is one more of what they have, unless they name something else.
      const another = guess && (plan.what === 'add' || (plan.what === 'swap' && !asksFor(text, 'swap'))) && cart.lines.length > 0 && /\b(?:another|(?:one|1|an) (?:more|extra)|ek aur|same again)\b/.test(tidy(text)) && !/\b(?:another|other|different|doosr[aei]) (?:dish|thing|item|meal|kitchen|kind)\b|\belse\b/.test(tidy(text)) &&
        (termsIn(text).length ? !!which(text, cart.lines).one && !(dishes[0] && dishes[0].dish_id !== which(text, cart.lines).one!.dish_id) : !which(text, choices).one);
      // "One less" and "another one" say exactly that, also when a model takes it for a number or for another dish.
      const by = stepOf(text, plan.count) ?? theirs;
      const counted = guess && cart.lines.length > 0 && (by === 'more' || by === 'less') && ['set', 'add', 'swap', 'remove', 'empty', 'more', 'less'].includes(plan.what) && !dishes.some(dish => !cart.lines.some(line => line.dish_id === dish.dish_id)) ? by : undefined;
      const kind = fromTable ? 'add' : exact ? 'set' : another ? 'more' : (plan.what === 'remove' || plan.what === 'less') && sides(text) ? 'swap' : first || unordered ? 'add' : astray ? theirs ?? 'add' : counted ?? opposite ?? plan.what;
      // "Remove both" takes everything away when there are two dishes, and asks which ones when there are more.
      const both = (kind === 'remove' || kind === 'empty') && /\b(?:both|dono|the two)\b/.test(tidy(text)) && asksFor(text, 'remove');
      // "Cancel the rice" is about one dish, also when a model would take everything off.
      // "Clear the whole order, please. Just thinking of dal makes me sick." The dal is only the reason.
      const sentence = text.split(/(?<=[.!;])\s+/).find(part => everyDish.test(tidy(part))) ?? text;
      const single = guess && kind === 'empty' && !both && !asksFor(text, 'empty') && (!everyDish.test(tidy(text)) || (cart.lines.length > 1 && !!which(sentence, cart.lines).one));
      const what = single ? 'remove' : !both ? kind : cart.lines.length === 2 ? 'empty' : 'remove';
      adds = what === 'add';
      // Nothing to change here, and an order that a kitchen has already.
      if (!cart.lines.length && ['remove', 'set', 'more', 'less', 'empty'].includes(what) && (await placed()).map(publicOrder).some(active)) {
        return pick("That order is with the kitchen already, so I can't change it. What would you like in a new one?", 'Woh order kitchen ke paas hai, isliye badal nahi sakta. Naye order mein kya chahiye?');
      }
      // "Not dosa, idli" says no to dosa. A model that picks the dosa hasn't understood it.
      const unwanted = guess && (what === 'add' || (what === 'swap' && !(lines[0] && kindOf(lines[0].dish_name) === kindOf(dishes[0]?.dish_name ?? '')))) && !!dishes[0] && termsIn(text).some(term => term.wants === false && term.meaning?.is === 'name' && has(dishes[0]!, term.meaning));
      const told = !unwanted && (!guess || (what === 'swap' && asksToSwap(text)) || what === 'review' || what === 'order' || what === 'allow' || both || fromTable || tells(text, what, points(choices) || points(cart.lines) || (!!dishes[0] && fitsIt(text, dishes[0], [])) || (!!lines[0] && fitsIt(text, { ...lines[0], total_inr: lines[0].price_inr } as unknown as Choice, []))));
      if (!told || (guess && !cart.lines.length && ['swap', 'remove', 'set', 'less', 'empty'].includes(what) && !asksFor(text, what as 'swap'))) {
        // "Can I get that in large?" changes nothing on an empty order. It's a wish about what they are looking at.
        // "Changed my mind, idli not dosa" is one as well, as long as nothing is on the order that it could be about.
        const wishes = cart.lines.length ? [] : termsIn(text).filter(term => !term.sort && term.wants !== false && ['size', 'taste', 'mark', ...(asks.test(tidy(text)) ? [] : ['name', 'cuisine'])].includes(term.meaning?.is ?? ''));
        if (wishes.length) return finding({ do: 'find', search: wishes.reduce((all, term) => plus(all, term), {} as SearchInput), free: [] }, true);
        if (!told) throw new Problem('NOT_A_CHANGE', 'They have not asked for this.');
      }
      // A model can't multiply an order. The number has to be theirs.
      // "Put option 2 in my cart" has a place in it, and no number of portions.
      const spotted = guess && !said.length && plan.count !== undefined && placesIn(tidy(text), 6).includes(plan.count);
      // "Two or three of them" leaves it open.
      const either = said.length > 1 && /\b(?:[2-9]|one|two|three|four|five|ek|do|teen|char|paanch) ?(?:or|ya|to|-|–) ?(?:[2-9]|two|three|four|five|six|do|teen|char|paanch)\b/.test(tidy(text));
      // "One for me and one for my roommate" makes two.
      const each = [...tidy(text).matchAll(/\b(one|two|three|four|ek|do|teen|chaa?r|\d)(?= (?:for|mere|meri|mera|hamare|uske|unke|(?:\w+ ){1,2}(?:ke|ki) liye)\b)/g)].map(([, n]) => numberIn(n!));
      const shared = each.length > 1 && each.reduce((all, n) => all + n, 0) === plan.count;
      // "One extra please" is one more. A model that says how many there will be then has only done the sum.
      const inAll = (counted === 'more' || another) && plan.what === 'set';
      const wrongCount = guess && !inAll && !exact && !spotted && !shared && (either || plan.count === undefined ? said.length > 1 : plan.count > 1 && !said.includes(plan.count));
      const count = inAll ? said[0] ?? 1 : exact ? said[0] : spotted ? 1 : plan.count ?? said[0];
      // "Switch one of the three to the veg one" leaves two of them.
      const some = what === 'swap' && lines.length < 2 ? Number(/\b(?:one|1|two|2|three|3) (?:of (?:the|them|these|those|my)|plate|portion)\b|\b(?:ek|do) (?:ko|plate)\b/.exec(tidy(text))?.[0].replace(/^(?:one|ek)\b.*/, '1').replace(/^(?:two|do)\b.*/, '2').replace(/^three\b.*/, '3').replace(/\D.*$/, '') ?? 0) : 0;
      switch (what) {
        case 'review': case 'order':
          if (notYet.test(text)) return pick("Okay, I haven't ordered anything. Your dishes are still there.", 'Theek hai, kuch order nahi kiya. Aapki dishes waise hi hain.');
          if (what === 'review') { requestLabel = 'Checkout'; return review(true); }
          if (pending() && 'quote' in pending()! && !plan.cant && !rest) return agreed(true);
          // "Can I order now, and they cook when they open?" An order never waits for anything.
          if (guess && topicOf(text, false) === 'later') return talk('later');
          // "Please order something for us" has nothing in it to order yet.
          if (guess && !cart.lines.length && !choices.length && wantsFood(text)) return previous.wondered ? exactlyThat({ by: 'best' }) : feelLike();
          return cart.lines.length ? review(true) : whichDish();
        case 'cancel': {
          requestLabel = 'Cancel my order';
          note({ kind: 'cancel' });
          if (pending() && 'quote' in pending()! && /^cancel(?: (?:it|that|this))?$/.test(tidy(text).replace(/[.!]+$/, ''))) return pick("Okay, I haven't ordered it. Your dishes are still there.", 'Theek hai, order nahi kiya. Aapki dishes waise hi hain.');
          // Genie has asked something, and "cancel" takes that back.
          if (/^cancel(?: (?:it|that|this))?$/.test(tidy(text).replace(/[.!]+$/, '')) && (previous.pending || (!cart.lines.length && !(await placed()).length))) return declined();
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
          // "Make it two", while Genie still waits to hear which one.
          const open = pending();
          if (what === 'set' && !cart.lines.length && open?.kind === 'clarify' && count) { next.pending = { ...open, quantity: count }; return previous.message ?? whichDish(); }
          const by = what === 'set' ? (plan.count === -3 ? 3 : plan.count === -2 ? 2 : times) : 0;
          // "Make both of them three", "double everything" and "one more of each" are about every dish.
          if (what !== 'remove' && cart.lines.length > 1 && everyOne.test(tidy(text)) && !termsIn(text).length && (cart.lines.length === 2 || !/\b(?:both|dono)\b/.test(tidy(text)))) {
            const [n, ...others] = countsIn(tidy(text).replace(/\b(?:both(?: of)?|dono)\b/g, ' '));
            if (by || (!others.length && (n || what !== 'set'))) return resize(cart.lines, { what, times: by || undefined, count: n });
          }
          const [some, ...rest] = what === 'remove' ? countsIn(text) : [];
          const wish = { what, times: by || undefined, count: wrongCount ? undefined : what === 'remove' ? (rest.length ? undefined : some) : count };
          // "I'm allergic to nuts, take off whatever has them." Every dish with nuts on its label goes, whatever a model has picked.
          const bad = cart.lines.filter(line => blocked([line], rules.avoid).length > 0);
          if (guess && what === 'remove' && rules.avoid.length && allergiesIn(text).avoid.length && bad.length && (!lines.length || lines.every(line => bad.includes(line))) && !cart.lines.some(line => !bad.includes(line) && namesIt(text, line.dish_name))) return resize(bad, { what });
          // "Take off whatever has nuts" and "both upmas" are several dishes, and a model has said which ones.
          if (guess && lines.length > 1 && lines.length < cart.lines.length) {
            const { one, among, word } = which(what === 'remove' ? withoutKept(text) : text, cart.lines);
            if (!word && !(one && !lines.includes(one)) && among.every(line => lines.includes(line) || among.length === cart.lines.length) && (by || what !== 'set' || count !== undefined)) return resize(lines, wish);
          }
          const line = lineOf(plan, what === 'remove' ? withoutKept(text) : text, wish);
          if (typeof line === 'string') return line;
          if (!by && (wrongCount || (what === 'set' && count === undefined))) return howMany(short(line.dish_name), { what, line: line.line_id });
          return resize([line], wish);
        }
        case 'add': case 'swap': {
          const parted = what === 'swap' ? sides(text) : null;
          const wish = parted?.wanted ?? text;
          if (!choices.length && !termsIn(wish).length) return whichDish();
          const hint = dishes[0];
          // "Upma and dosa, 1 each. Finally something from home" names both of them.
          const named = termsIn(wish).filter(term => !term.sort && term.meaning?.is === 'name' && term.wants !== false);
          const allNamed = named.length > 0 && named.every(term => dishes.some(dish => has(dish, term.meaning!)));
          if (what === 'add' && dishes.length > 1 && (!guess || allNamed || !anyDish.test(wish))) {
            return putAll(dishes.map(dish => ({ dish, quantity: count })));
          }
          // "Scratch the rice, I'd rather have the naan" has two sides that only a model can tell apart.
          const old = cart.lines[spot(plan.line, 'B') ?? -1];
          if (guess && what === 'swap' && !parted && hint && old && !wrongCount && !anyDish.test(wish) && !termsIn(wish).some(term => term.sort) && !cart.lines.some(line => line.dish_id === hint.dish_id) && !(some > 0 && some < old.quantity)) return choose(hint, { quantity: count, line: old });
          // Without two sides, the words are about the new dish, and nothing in them says which line has to go.
          // Nothing is on the order yet, so what they would like in its place is simply what they would like.
          if (what === 'swap' && !cart.lines.length && parted && termsIn(parted.wanted).length) return putOn('add', wish, { hint, count, wrongCount });
          const line = what === 'swap' ? lineOf(plan, parted?.out, { what, wish, dish: hint?.dish_id, count: wrongCount ? undefined : count }) : undefined;
          if (typeof line === 'string') return line;
          if (rest && plan.what === 'less') rest = undefined;
          return putOn(what, wish, { line, hint, count, wrongCount, ...(line && some > 0 && some < line.quantity && { some }) });
        }
      }
    };
    /** Several dishes at once. When all of them together cost too much, none of them goes on the order. */
    const putAll = async (all: Step[]): Promise<string> => {
      const added = all.flatMap(({ dish, quantity, line }) => (dish && !line ? [{ dish, quantity }] : []));
      const home = cart.lines.length ? cart.restaurant_id : added[0]?.dish.restaurant_id;
      if (all.length > 1) steps = all;
      if (added.length === all.length && added.length > 1 && added.every(({ dish }) => dish.restaurant_id === home && !forbidden(dish)) && breaks(all).over.length) refuse();
      const names: string[] = [];
      let says = '';
      for (const [i, { dish, quantity, line, across }] of all.entries()) {
        const old = cart.lines.find(({ line_id }) => line_id === line);
        says = dish ? await choose(dish, { quantity, line: old, across, ...(i && { id: randomUUID() }) })
          : old ? await applyEdit({ operation: 'set', line_id: old.line_id, quantity }, i ? randomUUID() : event.id, undefined, i === all.length - 1) : says;
        if (next.pending && next.pending.kind !== 'approve') return names.length ? pick(`${join(names)} ${names.length > 1 ? 'are' : 'is'} on your order. `, `${join(names, and)} order mein add ho gaya. `) + says : says;
        const name = (dish ?? old)?.dish_name;
        if (name) names.push((quantity && quantity > 1 ? quantity + ' ' : '') + short(name));
      }
      return all.length > 1 && names.length ? pick(`${join(names)} are on your order. `, `${join(names, and)} order mein add ho gaye. `) + total : says;
    };
    /** The closest dish that a search would have found without a price, a time or a spice of theirs. Nothing when anything fits, or when something else is in the way. */
    const beyond = async (asked: Asked, line?: Cart['lines'][number]): Promise<Choice | undefined> => {
      const { max_price_inr, under_inr, max_eta_minutes, ranges: { spice_level, ...ranges } = {}, ...search } = asked.search;
      if ([max_price_inr, under_inr, max_eta_minutes, spice_level].every(limit => limit === undefined) || asked.parts || await finds(asked)) return undefined;
      const all = settled({ ...search, ranges, exclude_allergens: [...avoid(), ...search.exclude_allergens ?? []] as SearchInput['exclude_allergens'], sort_by: 'total_inr', sort_order: 'asc' });
      const { matches } = await api.call('search_restaurants', { ...all, limit: 50 }, { catalog: true, bound: binding(cart) });
      const lids = new Map(matches.filter(dish => !cart.lines.some(line => line.dish_id === dish.dish_id)).map(dish => [dish, breaks([{ dish, line: line?.line_id }]).over.length]));
      return [...lids].sort(([, a], [, b]) => a - b)[0]?.[0];
    };
    /** Whether a dish has something in it that no yes can change: what they avoid, how they eat, or a kitchen that is closed. */
    const forbidden = (dish: Choice) => (dish.items ?? [dish]).some(one => blocked([one], [...avoid(), ...user.allergens]).length > 0 || ((next.kept?.veg_only || user.diet === 'veg') && one.veg_type !== 'veg') ||
      ((next.kept?.jain_only || user.diet === 'jain') && !one.jain_friendly) || ((next.kept?.eggs || user.diet === 'eggetarian') && one.veg_type === 'nonveg') || !dish.is_open);
    /** What the order would come to with all of these done, and which of their limits that would break. */
    const breaks = (all: Step[]) => {
      type Line = Pick<Cart['lines'][number], 'dish_id' | 'dish_name' | 'price_inr' | 'eta_minutes' | 'quantity'> & { line_id?: string };
      let lines: Line[] = cart.lines.map(line => ({ ...line }));
      const fresh: { dish: Choice; quantity: number }[] = [];
      for (const { dish, quantity, line } of all) {
        const old = lines.find(({ line_id }) => line !== undefined && line_id === line);
        if (!dish) { if (old && quantity !== undefined) old.quantity = quantity; continue; }
        const [single] = dish.items ?? [dish];
        // One order holds one kitchen, so a dish from another one starts a new order.
        if (dish.restaurant_id !== cart.restaurant_id && !fresh.length) lines = [];
        if (old) lines = lines.filter(line => line !== old);
        for (const item of dish.items ?? [dish]) {
          const count = dish.items ? item.quantity : quantity ?? (old && dish.quantity === 1 ? old.quantity : dish.quantity);
          const same = lines.find(({ dish_id }) => dish_id === item.dish_id);
          if (same) same.quantity += count;
          else lines.push({ dish_id: item.dish_id, dish_name: item.dish_name, price_inr: item.price_inr, eta_minutes: item.eta_minutes, quantity: count });
          if (!cart.lines.some(line => line.dish_id === item.dish_id)) fresh.push({ dish: { ...item, cuisine: single!.cuisine }, quantity: count });
        }
      }
      const { one = {} } = next.kept ?? {};
      const whole = forOrder();
      const [spice, total] = [spiceWish(), Math.round(lines.reduce((sum, line) => sum + line.price_inr * line.quantity, 0) * 100) / 100];
      const minutes = Math.max(0, ...lines.map(line => line.eta_minutes));
      const most = (of: 'price' | 'minutes') => Math.max(0, ...fresh.map(({ dish }) => (of === 'price' ? dish.price_inr : dish.eta_minutes)));
      const [dear, late] = [total > cap(Infinity, whole), minutes > (whole.max_eta_minutes ?? Infinity) && (fresh.length > 0 || !all.length)];
      // A limit for one more dish only counts when it's the one in the way. Everything else goes by the whole order, also when only the server refuses it.
      const [each, soon] = [!dear && most('price') > cap(Infinity, one), !late && most('minutes') > (one.max_eta_minutes ?? Infinity)];
      const mild = spice ? fresh.filter(({ dish }) => !cool(dish) && !inside(dish.spice_level, spice)).map(({ dish }) => dish) : [];
      const over: Over[] = [...(dear || each ? ['price' as const] : []), ...(late || soon ? ['minutes' as const] : []), ...(mild.length ? ['spice' as const] : [])];
      return { over, mild, total: each ? most('price') : total, price: theySaid(each ? one : whole), minutes: soon ? most('minutes') : minutes, soonest: (soon ? one : whole).max_eta_minutes, strict: total > saved };
    };
    /** Something that they have asked for is in the way, and nothing has changed yet. */
    const refuse = (): never => { throw new Problem('OVER_LIMIT', 'It breaks a limit of theirs.', 409); };
    /** A dish from the table, or one that has to be looked for first: next to what they have, or in the place of `line`. */
    const putOn = async (what: 'add' | 'swap', wish: string, { line, hint, count, wrongCount = false, some }: { line?: Cart['lines'][number]; hint?: Choice; count?: number; wrongCount?: boolean; some?: number }): Promise<string> => {
      const terms = termsIn(wish);
      if (line && !some) next.swap = line.line_id;
      if (line && some) {
        // Only so many portions make way. The new dish goes on first, so that nothing is gone when it doesn't fit.
        const { one, among } = which(wish, choices.filter(dish => dish.dish_id !== line.dish_id), near());
        const dish = one ?? (hint && fitsIt(wish, hint, among) ? hint : undefined);
        if (dish) {
          steps = [{ dish, quantity: some }, { line: line.line_id, quantity: line.quantity - some }];
          const says = await choose(dish, { quantity: some });
          if (!edited) return says;
          return applyEdit({ operation: 'set', line_id: line.line_id, quantity: line.quantity - some }, randomUUID(), `${line.quantity - some} ${short(line.dish_name)} ${and} ${some} ${short(dish.dish_name)}`);
        }
      }
      // A cheaper one is cheaper than what they have, and not only the cheapest on the table.
      const sort = line && terms.find(term => term.sort)?.sort;
      const named = terms.filter(term => !term.sort && term.meaning?.is === 'name' && term.wants !== false);
      // "The schezwan one that gets here sooner" is the sooner one of two, and has nothing to do with what is on the order.
      const [likeIt, theOne] = [named.filter(term => hint && has(hint, term.meaning!)), hint];
      const kin = theOne && line && sort && likeIt.length ? choices.filter(dish => dish.dish_id !== line.dish_id && likeIt.every(term => has(dish, term.meaning!))) : [];
      if (theOne && kin.length > 1 && kin.includes(theOne) && !anyDish.test(wish) && kin.every(dish => inOrder(sort!)(theOne, dish) <= 0)) return choose(theOne, { quantity: count, line });
      const bounds = sort && than(line, sort).ranges;
      const rows = bounds ? choices.filter(dish => inside(dish[sort.by as 'total_inr'], bounds[sort.by]!)) : choices;
      const said = which(wish, rows, near());
      // "One more thing, a dessert" is any of them.
      // "Something spicier" in the place of what they have is any of them as well.
      const anyOfThem = !named.length && terms.length > 0 && terms.every(term => (line ? term.sort || term.meaning?.is !== 'size' : !term.sort && term.meaning?.is === 'cuisine')) && !/\b(?:the|that|this) (?:\w+ ){0,2}(?:one|dish)\b|^(?:the|that|this)\b|\b(?:second|third|wal[aei]|waal[aei])\b|\bfirst (?:one|dish)\b/.test(tidy(wish));
      const something = anyOfThem || anyDish.test(wish) && !(!!hint && named.length > 0 && named.every(term => has(hint, term.meaning!)) && !partsOf(wish).some(part => anyDish.test(part) && termsIn(part).length > 0));
      // Nobody sells "the bread", and a model can tell that it is the naan on the table.
      const strange = !!hint && !something && !!said.word && !said.word.split(' ').some(word => inName(plainWords(word)));
      const meant = strange ? { among: [] } : said;
      const fitting = meant.among.filter(dish => dish.dish_id !== line?.dish_id);
      // Nobody has to choose between a dish that they can have and one with its lid closed.
      const free = fitting.filter(dish => !forbidden(dish) && !breaks([{ dish, quantity: count, line: line?.line_id }]).over.length);
      const others = free.length ? free : fitting;
      const one = meant.one ?? (others.length === 1 ? others[0] : undefined);
      if (wrongCount && (one || rows.length)) return one ? howMany(short(one.dish_name), { what, dish: one.dish_id, line: line?.line_id }) : howMany('portions');
      const waits = () => { next.pending = { kind: 'clarify', replace: what === 'swap', quantity: count, line: line?.line_id }; };
      if (one && !something && (!hint || hint.dish_id === one.dish_id)) return choose(one, { quantity: count, line });
      // "The bowl for 218" and "the kadai paneer that comes first" fit one of several dishes, and a model has found it.
      const theirs = !!hint && rows.includes(hint) && hint.dish_id !== line?.dish_id && !something && !(one && one.dish_id !== hint.dish_id) && fitsIt(wish, hint, others);
      if (theirs) return choose(hint, { quantity: count, line });
      // Their words fit no dish by themselves, and don't speak against the one that the model has picked either.
      // "That one" says nothing, so it is still a question.
      if (hint && !one && !something && !meant.word && !others.length && (strange || (unread(wish).length > 0 && !terms.some(term => term.meaning?.is === 'name' && term.wants !== false)))) return choose(hint, { quantity: count, line });
      // It isn't on the table, so it has to be looked for first.
      if ((terms.length || priceIn(wish) || minutesIn(wish)) && (meant.word || something || !rows.length)) {
        const mild = terms.find(term => term.sort?.by === 'spice_level' && !term.sort.down);
        if (line?.spice_level === 0 && mild) return pick(`${short(line.dish_name)} isn't spicy at all.`, `${short(line.dish_name)} mein mirch hai hi nahi.`);
        const search = terms.reduce((all, term) => (line && term.sort?.by === 'spice_level' ? settled({ ...all, ...than(line, term.sort) }) : plus(all, term)), (count && count > 1 ? { quantity: count } : {}) as SearchInput);
        const { question, ...heard } = inTheirWords(wish, asking({ search }, {}), hi, [], food());
        if (question) return wonder(question);
        const { asked, note } = await orNearest(asSet(wish, heard));
        const lost = await inOneKitchen(asked);
        if (lost) return lost;
        // One order comes from one kitchen, so theirs goes first. When the only dish on it makes way, nothing ties them to that kitchen any more.
        let elsewhere = '';
        const alone = !!line && cart.lines.length === 1 && !some;
        if (cart.lines.length && cart.restaurant_id && !(alone && something) && !asked.search.restaurant_id && !asked.parts) {
          const home = settled({ ...asked.search, restaurant_id: cart.restaurant_id });
          // Their table stays as it is meanwhile.
          const { matches } = await api.call('search_restaurants', { ...home, limit: page }, { catalog: true, bound: binding(cart), rankByDish: true, order: onIt() });
          const [only, ...more] = matches.filter(dish => !cart.lines.some(line => line.dish_id === dish.dish_id));
          if (only && !more.length && !something) { choices = [...choices, only]; return choose(only, { quantity: count, line }); }
          const dear = !only && !bounds && !alone ? await beyond({ ...asked, search: home }, line) : undefined;
          if (dear) return tooDear(dear, asked, { quantity: count, line });
          tied = !!line && !alone;
          if (!alone && (only || line)) asked.search = home;
          if (!only && !line) elsewhere = pick(`${cart.restaurant_name} doesn't have that, and one order comes from one kitchen. `, `${cart.restaurant_name} mein yeh nahi hai, aur ek order ek hi kitchen se aata hai. `);
        }
        // "Something cheaper" is cheaper than what they have. That is no limit for their order, because they may well keep it.
        const beating = (search: SearchInput) => { const { ranges, ...order } = than(line!, sort!, search.quantity); return settled({ ...search, ...order, ranges: { ...search.ranges, ...ranges } }); };
        const cheaper = (search: SearchInput) => finds({ search: beating(search) });
        if (bounds && sort.by !== 'spice_level' && !await cheaper(asked.search)) {
          const [word, hindi] = sort.by === 'total_inr' ? (sort.down ? ['more expensive', 'mehnga'] : ['cheaper', 'sasta']) : sort.down ? ['slower', 'der se'] : ['quicker', 'jaldi'];
          return pick(`Nothing like that${tied ? ' from this restaurant' : ''} is ${word} than your ${short(line.dish_name)}, so I haven't changed your order.`, `${tied ? 'Is restaurant se ' : ''}${short(line.dish_name)} se ${hindi} aisa kuch nahi mila, isliye order waisa hi hai.`);
        }
        if (bounds && sort.by !== 'spice_level') {
          const { under_inr, max_eta_minutes } = settled({ ranges: than(line, sort, asked.search.quantity).ranges });
          Object.assign(asked, { search: beating(asked.search), passing: present({ under_inr, max_eta_minutes }) });
        }
        // They have it, and only the price that they typed is in the way. It is theirs to say whether that still counts.
        const dear = bounds || something || elsewhere ? undefined : await beyond(asked, line);
        if (dear) return tooDear(dear, asked, { quantity: count, line });
        const says = await show(asked);
        if (next.choices?.length && !next.pending) { if (alone) next.pending = inPlaceOf(line.line_id, count); else waits(); }
        return elsewhere + noted(note, says);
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

    /** The closest dish to what they have named, and what is in its way. A number that they have just said holds from now on. */
    const tooDear = (dish: Choice, { kept }: Asked, { quantity, line }: { quantity?: number; line?: Cart['lines'][number] }): Promise<string> | never => {
      hold(kept);
      [step, requested, changing] = [[{ dish, quantity, line: line?.line_id }], quantity ?? 1, line?.line_id];
      if (breaks(step).over.length) { unseen = dish; refuse(); }
      choices = [...choices, dish];
      return choose(dish, { quantity, line });
    };

    const catalog = async () => { await kitchens(); return places!; };
    /** Which of these from an old order a kitchen still has today, with today's price, and why the others can't be had. */
    const today = async (old: Before): Promise<{ steps: Step[]; why?: string }> => {
      const name = old.restaurant_name!;
      const names = join(old.lines.map(line => short(line.dish_name)), and);
      api.evidence.learn([name, old.lines.map(line => line.dish_name)]);
      if (!(await kitchens()).some(kitchen => kitchen.restaurant_id === old.restaurant_id)) return { steps: [], why: pick(`${name} doesn't deliver to ${user.city}.`, `${name} ${user.city} mein deliver nahi karta.`) };
      const { dishes, currency: _currency, ...kitchen } = await api.call('get_menu', { restaurant_id: old.restaurant_id! }, { bound: binding(cart) });
      if (!kitchen.is_open) {
        const { nothing_fits: shut } = await api.call('search_restaurants', { restaurant_id: old.restaurant_id!, limit: 1 }, { catalog: true, bound: binding(cart), hi });
        return { steps: [], why: shut?.code === 'RESTAURANT_CLOSED' ? shut.message : pick(`${name} is closed right now.`, `${name} abhi band hai.`) };
      }
      const steps = old.lines.flatMap(({ dish_id, quantity }) => { const { eligible: _fits, issues: _issues, ...dish } = dishes.find(dish => dish.dish_id === dish_id) ?? {} as typeof dishes[number]; return dish.dish_id ? [{ dish: { ...kitchen, ...dish } as Choice, quantity }] : []; });
      if (steps.length < old.lines.length) return { steps: [], why: pick(`${name} doesn't have ${names} on its menu any more.`, `${name} ke menu mein ab ${names} nahi hai.`) };
      const bad = steps.find(({ dish }) => forbidden(dish));
      if (!bad) return { steps };
      const has = blocked([bad.dish], [...avoid(), ...user.allergens]);
      return { steps: [], why: has.length ? pick(`${short(bad.dish.dish_name)} has ${join(spoken(has))}, and you avoid ${has.length > 1 ? 'them' : 'it'}.`, `${short(bad.dish.dish_name)} mein ${join(spoken(has), 'aur')} hai, jo aap avoid karte hain.`)
        : pick(`${short(bad.dish.dish_name)} doesn't fit what you eat now.`, `${short(bad.dish.dish_name)} ab aapki diet mein nahi hai.`) };
    };
    /** "My usual" and "same as last time": their own order from before, with today's price and hours, and within what they have asked for now. */
    const fromBefore = async (which: 'usual' | 'last'): Promise<string> => {
      next.choices = choices;
      requestLabel = which === 'usual' ? 'My usual' : 'Same as last time';
      const past = await store.ordersOf(owner);
      const old = which === 'usual' ? mostOrdered(past) : past[0];
      if (!old) return feelLike(which === 'usual' ? pick("You haven't ordered anything yet, so I don't know your usual.", 'Aapne abhi tak kuch order nahi kiya, isliye aapka usual mujhe nahi pata.') : pick("You haven't ordered anything yet.", 'Aapne abhi tak kuch order nahi kiya.'));
      // "My usual, but two" is the same dish, and another number of it.
      const [many, ...others] = countsIn(text);
      if (many && !others.length && old.lines.length === 1) old.lines = [{ ...old.lines[0]!, quantity: many }];
      const { steps: all, why } = await today(old);
      const list = join(old.lines.map(({ dish_name, quantity }) => (quantity > 1 ? quantity + ' ' : '') + short(dish_name)), and);
      known = which === 'usual' ? pick(`Your usual is ${list} from ${old.restaurant_name}. `, `Aapka usual ${old.restaurant_name} se ${list} hai. `) : pick(`Last time you had ${list} from ${old.restaurant_name}. `, `Pichhli baar aapne ${old.restaurant_name} se ${list} liya tha. `);
      if (why) {
        // The same dish from somebody else is the closest there is.
        const [first] = old.lines;
        const search = asking({ search: { with: [kindOf(first!.dish_name)] } }, {});
        const says = await show(search);
        return known + why + ' ' + says;
      }
      choices = [...choices, ...all.flatMap(({ dish }) => (dish && !choices.some(({ dish_id }) => dish_id === dish.dish_id) ? [dish] : []))];
      if (all.length > 1 && cart.lines.length && cart.restaurant_id !== old.restaurant_id) {
        return known + pick(`One order comes from one kitchen, and yours has dishes from ${cart.restaurant_name}. Empty it first, and then ask me again.`, `Ek order ek hi kitchen se aata hai, aur aapke order mein ${cart.restaurant_name} ki dishes hain. Pehle use khaali karein, phir dobara bolein.`);
      }
      const says = await putAll(all);
      if (!edited || !total) return known + says;
      const was = old.lines.length === 1 && all[0]!.dish!.price_inr !== old.lines[0]!.price_inr ? old.lines[0]!.price_inr : undefined;
      if (was !== undefined) api.evidence.add(was);
      return known + (was === undefined ? '' : pick(`It cost ${rupees(was)} then, and costs ${rupees(all[0]!.dish!.price_inr)} now. `, `Tab ${rupees(was)} ka tha, ab ${rupees(all[0]!.dish!.price_inr)} ka hai. `)) + pick(all.length > 1 || all[0]!.quantity! > 1 ? "They're on your order. " : "It's on your order. ", 'Order mein add ho gaya. ') + total;
    };
    /** One question for somebody who only wants to eat, with three answers. It goes by the time of day, and by what they order most. */
    const feelLike = async (intro = ''): Promise<string> => {
      // While everything is closed, what there will be is worth more than a question.
      if (await shutUntil()) return (intro && intro + ' ') + await finding({ do: 'find', search: {}, free: [], fresh: true }, false);
      const time = /\d\d:\d\d$/.exec((await catalog()).local_time)?.[0] ?? '19:00';
      const { en, hi: hindi, ideas } = mealAt(time);
      const old = intro ? null : mostOrdered(await store.ordersOf(owner));
      const { steps: all = [] } = old ? await today(old) : {};
      const usual = all.length && !breaks(all).over.length ? old!.lines[0]! : undefined;
      const options: Option[] = [], names: string[] = [];
      for (const first of ideas) {
        if (options.length === (usual ? 2 : 3)) break;
        for (const idea of [first, ...(first.or ? [first.or] : [])]) {
          const asked = asking({ search: idea.search }, {});
          if (!await finds(asked)) continue;
          options.push(optionOf(idea.label, asked));
          names.push(pick(idea.en, idea.hi));
          break;
        }
      }
      if (usual) {
        const name = short(usual.dish_name);
        options.push({ label: 'My usual', search: { with: [name] }, usual: true });
        names.push(pick(`your usual ${name}`, `aapka usual ${name}`));
      }
      if (options.length < 2) return (intro && intro + ' ') + await finding({ do: 'find', search: {}, free: [], fresh: true }, false);
      next.wondered = true;
      const say = names.length > 2 ? names.slice(0, -1).join(', ') + pick(', or ', ', ya ') + names.at(-1) : names.join(pick(' or ', ' ya '));
      // "It's dinner time" says nothing to somebody who has asked for lunch.
      const [own] = /\b(?:breakfast|brunch|lunch|snacks?|dinner|supper)\b/.exec(tidy(text)) ?? [];
      const lead = intro ? intro + pick(' What do you feel like: ', ' Kya khane ka mann hai: ') : own && !en.includes(own.replace(/s$/, '')) ? '' : pick(en, hindi) + ' ';
      return wonder({ asks: lead + (intro ? say : capital(say)) + '?', options });
    };

    /** Whether the last question was about a dish that nobody has. */
    let missed = false;
    const answer = async (question: Inquiry, words = text, about: { open?: string; focus?: string } = near()): Promise<string> => {
      requestLabel = 'Ask about a dish';
      next.choices = choices;
      const allergic = !!next.allergic;
      // "Does it have dairy?", right after "Which one do you mean?", is about all of those.
      const unnamed = !question.at.length && !question.sort && !about.open && !termsIn(words).some(term => term.meaning?.is === 'name');
      const waiting = previous.pending?.kind === 'clarify' && unnamed ? askedAbout(previous.pending, choices) : [];
      // Six times kadai paneer, and "is it spicy?" is about every one of them.
      if (unnamed && !about.focus && !cart.lines.length && choices.length > 1 && it.test(tidy(words)) && new Set(choices.map(dish => kindOf(dish.dish_name))).size === 1) question = { ...question, at: ['table'] };
      if (waiting.length > 1 && waiting.length <= 4) question = { ...question, at: waiting.map(dish => 'S' + (choices.findIndex(({ dish_id }) => dish_id === dish.dish_id) + 1)) };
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
      missed = !!answered.missed;
      if (answered.search) return show(asking({ search: answered.search }, {}));
      if (answered.focus) next.focus = answered.focus;
      if (answered.waits && question.about.includes('hours') && await shutUntil()) return openAt(await shutUntil()).trim();
      if (answered.waits) next.pending = { kind: 'about', question };
      else if (waiting.length > 1) next.pending = previous.pending;
      // "Which one do you mean?" – "Is the paneer spicy?" – "Then take that off." Their own question is about the same dishes.
      else if (pending()?.kind === 'change' && cart.lines.some(line => line.dish_id === answered.focus)) next.pending = pending();
      else next.asked = { question, text: redact(words, user), ...about };
      // "Could it be here in 40 minutes?" asks about everything on the table, and says how long they would wait.
      const { max_eta_minutes: soon, ...tests } = settled(question.test ?? {});
      if (soon !== undefined && soon === minutesIn(words) && !Object.keys(present(tests)).length && !cart.lines.length && ['', 'table'].includes(question.at.join()) && willItCome.test(tidy(words)) && !termsIn(words).length) hold({ ...next.kept, max_eta_minutes: soon });
      // At night "which one is the quickest?" still has an answer. Then they hear when they can have it.
      const night = !answered.waits && (question.sort || question.about.includes('minutes')) && choices.length > 0 && choices.every(dish => !dish.is_open);
      return answered.says + (night ? openAt(await shutUntil()) : '');
    };
    const talk = (about: Extract<Plan, { do: 'talk' }>['about']): Promise<string> | string => {
      // A word in between doesn't answer "Which one do you mean?".
      if (previous.pending?.kind === 'clarify') next.pending = previous.pending;
      next.choices = choices;
      // "Order now, and they cook when they open": nothing waits here, and this is when they can order.
      // "Once my flatmate is home" names no day and no hour. The order that they see can simply wait.
      if (about === 'later' && quoted() && topicOf(text, false) !== 'later') return yet();
      if (about === 'later') return shutUntil().then(opens => answerTo(about, hi, text) + openAt(opens));
      // "Repeat an old order": whatever words a model has heard that in, their own say which.
      if (about === 'again') return fromBefore(speaksOfBefore(text) ?? 'last');
      if (about === 'pay' && cart.lines.length && whatToPay.test(tidy(text))) return answer({ at: ['bill'], about: ['total'], test: null, sort: null });
      if (isTopic(about)) return answerTo(about, hi, text);
      if (about === 'thanks') return pick('You’re welcome. Enjoy your food.', 'Khushi hui. Khaane ka mazaa lijiye.');
      if (about === 'no') return declined();
      // "Go ahead only if it comes early" is no yes. The review has the price and the time, and whoever likes them can say so.
      if (about === 'other' && quoted() && /\b(?:if|unless|only|provided|as long as|agar|tabhi|proceed|go ahead|order|place|confirm)\b/i.test(text) && !notYet.test(text)) return review(true);
      const topic = topicOf(text, false);
      if (topic === 'again') return fromBefore(speaksOfBefore(text) ?? 'last');
      if (topic) return answerTo(topic, hi, text);
      // "I feel peckish" has everything to do with food.
      if ((about === 'other' || about === 'help') && !quoted() && (hungry.test(tidy(text)) || (wantsFood(text) && !cart.lines.length))) return previous.wondered ? exactlyThat({ by: 'best' }) : feelLike();
      if (about === 'other' && quoted()) return yet();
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
    /** Genie's question once more, because this was no answer to it. */
    const askAgain = (): string => {
      next.choices = choices;
      next.pending = pending();
      return previous.message?.split(/(?<=[.!?]) +/).findLast(sentence => sentence.endsWith('?')) ?? whichDish();
    };
    /** Something cheaper than what cost too much. */
    const cheaperOnes = async (): Promise<string> => {
      const waiting = pending() as Extract<Pending, { kind: 'cheaper' }>;
      const dear = !waiting.over || waiting.over.includes('price');
      requestLabel = dear ? 'Show me something cheaper' : 'Show me what fits';
      // Everything else on the order takes its part of the limit.
      const line = cart.lines.find(line => line.line_id === waiting.line);
      next.swap = line?.line_id;
      const others = cart.total_inr - (line ? line.price_inr * line.quantity : 0);
      const left = Math.max(0, Math.floor(cap(saved, forOrder()) - others));
      // "Something under 250", said with food on the order, is a price for one portion.
      const each = cap(Infinity, next.kept?.one ?? {});
      const own = Math.floor(each * waiting.quantity);
      const less = dear && others > 0 && left < own;
      const most = less || (waiting.quantity > 1 && each < Infinity) ? { max_price_inr: Math.min(left, own) } : undefined;
      const wish = present({ ...filters, quantity: waiting.quantity === 1 ? undefined : waiting.quantity, ...(most && { under_inr: undefined, ...most }) }) as SearchInput;
      if (less) {
        api.evidence.add(left);
        if (!left || !await finds({ search: wish, parts: next.parts })) {
          next.choices = choices;
          return left ? pick(`You have ${rupees(left)} left for it, and nothing like that costs so little. You can take something off your order, or raise your limit.`,
            `Iske liye ${rupees(left)} bache hain, aur itne mein aisa kuch nahi hai. Order se kuch hata dein, ya limit badha dein.`)
            : pick("Your order takes up all of your limit. You can take something off it, or raise your limit.", 'Aapki poori limit order mein lag chuki hai. Order se kuch hata dein, ya limit badha dein.');
        }
      }
      const says = await show({ ...now(), search: wish, ...(most && { passing: most }) });
      if (line && next.choices?.length && !next.pending) next.pending = { kind: 'clarify', replace: true, line: line.line_id, quantity: waiting.quantity };
      return (less ? pick(`You have ${rupees(left)} left for it. `, `Iske liye ${rupees(left)} bache hain. `) : '') + says;
    };
    /** They want it although it breaks a limit of theirs. That limit no longer counts, for this and for whatever comes next. */
    const addAnyway = (all: Step[], over: Over[] = ['price']): Promise<string> => {
      requestLabel = all.length ? 'Add anyway' : 'Keep it anyway';
      hold(without(next.kept, over));
      // A dish that isn't on their table any more is still the one they mean.
      for (const { dish } of all) if (dish && !choices.some(({ dish_id }) => dish_id === dish.dish_id)) choices = [...choices, dish];
      next.choices = choices;
      return all.length ? putAll(all) : review(true);
    };
    /** Yes to whatever Genie has asked last. When a model has `read` it, their own words have to say so as well: for an order, an allergy, or what is saved. */
    const agreed = async (read = false): Promise<string> => {
      const waiting = pending();
      requestLabel = 'Yes';
      let { approved } = rules;
      if (read && waiting && ['approve', 'extra', 'lift', 'save', 'cancel'].includes(waiting.kind)) {
        const quote = 'quote' in waiting ? waiting.quote : undefined;
        const about = waiting.kind === 'cancel' ? /\b(?:cancel\w*|radd)\b/ : waiting.kind === 'save' ? /\b(?:save\w*|(?:my )?(?:limits?|profile))\b/
          : waiting.kind === 'lift' ? new RegExp(`\\b(?:${spoken(waiting.labels).join('|')}|again|dikha\\w*|show)\\b`) : undefined;
        if (rules.changed || earlier || lets || !consents(raw, { about, ...(quote && { total: quote.total_inr, dishes: cart.lines }) })) {
          if (quote && notYet.test(text)) return yet();
          return quote ? review(true) : askAgain();
        }
        if (waiting.kind === 'cancel') next.approved = approved = { name: 'cancel_order', args: { order_id: waiting.order } };
        if (waiting.kind === 'save') { next.saveLabels = waiting.labels; await save(); }
      }
      if (waiting?.kind === 'lift') {
        note({ kind: 'allergy' });
        requestLabel = 'Yes, show me ' + join(spoken(waiting.labels)) + ' again';
        filters = present({ ...filters, exclude_allergens: filters.exclude_allergens?.filter(label => !waiting.labels.includes(label)) });
        return show(now());
      }
      if (waiting?.kind === 'save' && (read || rules.saveLabels)) {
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
        if (waiting.anyway && !/\bsearch\b/i.test(raw)) return addAnyway(waiting.anyway, waiting.over);
        // "Add anyway" can't lift the cap that they have saved.
        if (!/\b(?:add|any ?ways?|still|phir bhi|fir bhi)\b/i.test(raw)) return cheaperOnes();
        next.choices = choices;
        next.pending = waiting;
        return pick(`I can't go over your cap of ${rupees(saved)} in My limits. You can change it there. Shall I look for something cheaper?`, `My limits mein aapka cap ${rupees(saved)} hai, usse upar nahi ja sakta. Wahan badal sakte hain. Kuch sasta dhoondun?`);
      }
      if (waiting?.kind === 'cancel' && approved?.name === 'cancel_order') {
        requestLabel = 'Yes, cancel it';
        note({ kind: 'cancel' });
        next.turned = 'orders';
        const cancelled = await mutate('cancel_order', approved.args);
        note({ result: cancelled.status === 'CANCELLED' ? 'cancelled' : 'blocked' });
        return cancelled.status === 'CANCELLED' ? pick(`I've cancelled ${called(publicOrder(cancelled), hi)}.`, `${called(publicOrder(cancelled), hi)} cancel ho gaya.`) : refusal('TOO_LATE_TO_CANCEL', hi)!;
      }
      // A yes is to the total that Genie has just said. When it said another one, or something has changed since, they get to see it first.
      if (waiting && 'quote' in waiting && (read || approved?.name === 'place_order')) return justShown(waiting.quote) ? place(waiting) : review(true);
      next.choices = choices;
      if (waiting?.kind === 'either') {
        next.pending = waiting;
        return pick(`Which one: ${join(waiting.options.map(option => option.label), 'or')}?`, `Kaunsa: ${join(waiting.options.map(option => option.label), 'ya')}?`);
      }
      // Nothing is waiting for a yes, so show the total first. Only a yes to that places an order.
      if (cart.lines.length) return review(true);
      return waiting ? whichDish() : pick("There's nothing to say yes to yet. What would you like to eat?", 'Abhi haan kehne layak kuch nahi hai. Kya khana hai?');
    };

    /** Whether Genie's last message had exactly this order and its total in it. */
    const justShown = (quote: Result<'preview_order'>) => quote.total_inr === cart.total_inr && !!previous.message?.includes(rupees(quote.total_inr));
    /** What Genie's last question can be answered with, in a few words for the model. Nothing when only code can tell. */
    const wanted = (): string | undefined => {
      const waiting = earlier ? undefined : pending();
      const name = (id?: string) => short(choices.find(({ dish_id }) => dish_id === id)?.dish_name ?? cart.lines.find(({ line_id }) => line_id === id)?.dish_name ?? 'it');
      const either = (answer: string) => 'yes or no: ' + answer;
      switch (waiting?.kind) {
        case 'approve': case 'extra': return either(`place this order for ${rupees(waiting.quote.total_inr)}`);
        case 'lift': return either(`show dishes with ${join(spoken(waiting.labels))} again`);
        case 'save': return either('save it in My limits');
        case 'cancel': return either('cancel this order');
        case 'cheaper': return either(waiting.anyway ? 'have it anyway, although it breaks a limit of theirs' : 'look for something cheaper');
        case 'widen': return either(waiting.price !== undefined ? `raise the price limit to ${rupees(waiting.price)}` : waiting.spice ? 'show some of any spice' : `allow ${waiting.minutes} minutes`);
        case 'instead': return either(`show ${waiting.dish}`);
        case 'add': return either(`add ${name(waiting.dish)}`);
        case 'switch': return either(`empty the order and start a new one with ${name(waiting.dish)}`);
        case 'either': return waiting.options.length === 1 ? either(waiting.options[0]!.label) : undefined;
        case 'which': return waiting.orders.length === 1 ? either('cancel this order') : undefined;
        case 'clarify': return choices.length ? 'dish: one of ' + askedAbout(waiting, choices).map(dish => 'S' + (choices.indexOf(dish) + 1)).join(', ') : undefined;
        case 'change': return waiting.all ? either('take them off the order') : waiting.among ? 'dish: one of ' + waiting.among.map(({ line }) => 'B' + (cart.lines.findIndex(({ line_id }) => line_id === line) + 1)).join(', ')
          : `count: how many ${name(waiting.dish ?? waiting.line)}`;
        default: return undefined;
      }
    };
    /** What a model has read as the answer to Genie's last question. It decides nothing: code looks once more whether that is what they say, and whether it fits the question. */
    const replied = async (reply: Reply): Promise<string> => {
      const waiting = pending();
      if (!waiting) throw new Problem('INVALID_ARGUMENTS', 'Nothing was asked.');
      const { is, dish: label, rest: more } = reply;
      const count = reply.count !== undefined && countsIn(text).includes(reply.count) ? reply.count : onlyCount(text);
      // "Yes, and a gulab jamun." The condition of a yes is no wish of its own.
      const besides = more && theirOwn(more) && !wholeOf(text, more) && !/^(?:(?:but|and|only|lekin|par|magar) )*(?:if|unless|only|provided|agar|tabhi)\b/i.test(more.trim()) ? more : undefined;
      // "Spicy, within 40 minutes" says neither yes nor no, although a model has found an answer in it.
      if (is !== 'dish' && more && !count && wholeOf(text, more) && (termsIn(text).length || priceIn(text) || minutesIn(text) !== null)) {
        return finding({ do: 'find', search: termsIn(text).reduce((all, term) => plus(all, term), {} as SearchInput), free: [] }, true);
      }
      taken = true;
      if (is === 'no') { rest = besides; return declined(); }
      if (waiting.kind === 'change') {
        rest = besides;
        const says = await finish(waiting, { ...reply, count });
        if (says === undefined) throw new Problem('NOT_A_CHANGE', 'It answers something else.');
        return says;
      }
      if (is === 'yes') {
        // A yes with a wish in it is no yes to the order yet. They get what they want first, and the new total with it.
        if ('quote' in waiting && besides) { rest = besides; return review(true); }
        rest = besides;
        if (waiting.kind === 'either') return waiting.options.length === 1 ? exactlyThat({ by: 'option', option: waiting.options[0]! }) : agreed();
        if (waiting.kind === 'which') return waiting.orders.length === 1 ? exactlyThat({ by: 'order', id: waiting.orders[0]!.id }) : askAgain();
        if (waiting.kind === 'clarify' || waiting.kind === 'about') return askAgain();
        if (['widen', 'instead', 'add', 'switch'].includes(waiting.kind)) return act({ does: 'agree' }, count);
        return agreed(true);
      }
      // One of the dishes that Genie has asked about. Their own words go first, and a model can tell what they mean by the others.
      if (waiting.kind === 'clarify') {
        rest = besides;
        const asked = askedAbout(waiting, choices);
        const [own, theirs] = [pickFrom(text, asked, near()), labelled(label, 'S').flatMap(i => choices[i] ?? [])];
        const one = own.one ?? (theirs.length === 1 && asked.includes(theirs[0]!) && (!own.among.length || own.among.includes(theirs[0]!)) ? theirs[0] : undefined);
        const line = waiting.replace ? cart.lines.find(line => line.line_id === waiting.line) ?? (cart.lines.length === 1 ? cart.lines[0] : undefined) : undefined;
        if (one) return choose(one, { quantity: count ?? waiting.quantity, line, across: waiting.across && cart.lines.length === 1 });
        if (!theirs.length || theirs.some(dish => asked.includes(dish))) { next.choices = choices; next.pending = { ...waiting, quantity: count ?? waiting.quantity }; return oneOf(own.among.length ? own.among : asked); }
      }
      // They pick another dish than the one that Genie has spoken of.
      if (is === 'dish' && label && /^s/i.test(label)) return change({ do: 'change', what: 'add', dish: label, words: [], ...(count && { count }), ...(more && { rest: more }) }, true);
      if (is === 'count' && waiting.kind === 'add' && count) return act({ does: 'agree' }, count);
      throw new Problem('NOT_A_CHANGE', 'It answers something else.');
    };

    /** Whether the next thing is made of their own words. A model may only put the name of a dish in the place of "it". */
    const theirOwn = (words: string) => {
      const [said, numbers] = [new Set(plainWords(`${text} ${raw} ${[...choices, ...cart.lines].map(dish => dish.dish_name).join(' ')}`).split(' ')), countsIn(text)];
      const own = plainWords(words).split(' ').filter(word => word.length > 2);
      return countsIn(words).every(n => n === 1 || numbers.includes(n)) && own.filter(word => said.has(word)).length * 2 >= own.length;
    };
    /** "Isn't there a mutton one?", "koi mutton wali nahi hai kya?": whoever says "these" or "inme" only means what is in front of them. */
    const isThere = /^(?!.*\b(?:these|those|them|in ?mein?|in ?me ?se|of the|on the table|here)\b).*(?:\b(?:is|are|isn'?t|aren'?t|is not) there\b|\b(?:have|has|got|sell|serve) (?:\w+ )?any\b|\bany \w+(?: \w+)? (?:ones?|dish\w*|options?)?\s*\??$|\b(?:nahi|nahin|nai|nhi|koi)\b.*\b(?:hai|h|hain|milega|milegi|milta|milti)\b|\b(?:hai|h|milega|milegi) (?:kya|na)\b)/;
    /** "What goes with it?" asks for other dishes of the same kitchen, because one order holds one kitchen. Null when they mean no dish that is here. */
    const goesWith = async (said: Beside, wish: SearchInput, label?: string): Promise<string | null> => {
      const { open, focus } = near();
      const here = [...choices, ...cart.lines];
      const wholeOrder = cart.lines.length > 0 && (ofTheOrder(said.with) || /^bill$/i.test(label ?? ''));
      const spoken = said.sure || !!label || wholeOrder;
      // "The spicy one" points at a dish. "Something with nuts inside" doesn't, although one of these has nuts on its label.
      const [points, words] = [spoken || /\b(?:ones?|dish|wal[aei])$/i.test(said.with), plainWords(said.with).split(' ')];
      const named = (name: string) => points || plainWords(kindOf(name)).split(' ').some(word => words.includes(word));
      // Two sizes of one dish are the same here, as long as one kitchen makes both.
      const meant = <T extends Choice | Cart['lines'][number]>(rows: T[], kitchenOf: (row: T) => string): T | undefined => {
        const { one, among } = which(said.with, rows.filter(row => named(row.dish_name)), near());
        return one ?? among.find(row => row.dish_id === open) ?? (among.length && among.every(row => sameKind(row.dish_name, among[0]!.dish_name) && kitchenOf(row) === kitchenOf(among[0]!)) ? among[0] : undefined);
      };
      const dish = wholeOrder ? undefined : meant(choices, row => row.restaurant_id) ?? meant(cart.lines, () => '') ?? choices[spot(label, 'S') ?? -1] ?? cart.lines[spot(label, 'B') ?? -1] ??
        (spoken ? here.find(row => row.dish_id === open) ?? here.find(row => row.dish_id === focus) ?? (choices.length === 1 && !cart.lines.length ? choices[0] : undefined) : undefined);
      if (!dish && !(spoken && cart.lines.length)) { if (!spoken) return null; next.choices = choices; return whichDish(); }
      const kitchen = dish && 'restaurant_id' in dish ? { id: dish.restaurant_id, name: dish.restaurant_name } : { id: cart.restaurant_id!, name: cart.restaurant_name! };
      const names = [...(dish ? ('items' in dish && dish.items ? dish.items.map(item => item.dish_name) : [dish.dish_name]) : []), ...(kitchen.id === cart.restaurant_id ? cart.lines.map(line => line.dish_name) : [])];
      const beside = { name: dish ? kindOf(dish.dish_name) : kitchen.name, kinds: [...new Set(names.map(kindOf))], ...(!dish && { order: true as const }) };
      const asked = (search: SearchInput): Asked => ({ ...asking({ search: present({ ...search, restaurant_id: kitchen.id }) as SearchInput }, {}), beside });
      api.evidence.learn(kitchen.name);
      next.kitchen = kitchen.name;
      const drinks = (wish.with ?? []).concat(wish.with_any ?? []).some(word => /^drinks?$/i.test(word));
      const title = drinks ? pick('nothing to drink', 'peene ke liye kuch') : Object.keys(wish).length ? titleOf(wish) : '';
      let says = '';
      if (title && !await finds(asked(wish))) says = drinks ? pick(`${kitchen.name} has nothing to drink. `, `${kitchen.name} mein peene ke liye kuch nahi hai. `)
        : pick(`${kitchen.name} has ${/^something /i.test(title) ? title.replace(/^something /i, 'nothing ') : 'no ' + title}. `, `${kitchen.name} mein ${title.replace(/^something /i, 'kuch ')} nahi hai. `);
      return says + await show(asked(says ? {} : wish));
    };
    /** What they would like with it, in their own words. "Bread or rice" is either of them, and no dish is both. */
    const wishIn = (words: string, own: SearchInput = termsIn(words).filter(term => !term.sort).reduce((all, term) => plus(all, term), {} as SearchInput)): SearchInput =>
      ((own.with?.length ?? 0) > 1 && termsIn(words).some(term => term.or) ? { ...own, with: undefined, with_any: [...own.with!, ...own.with_any ?? []] } : own);
    /** "Both together up to 250" is a limit. "The bowl for 218" and "the ₹343 one" are dishes. */
    const capped = /\b(?:under|below|within|up ?to|upto|max\w*|at most|less than|no more than|not more than|cheaper than|budget|limit|se kam|se neeche|tak|ke andar|andar)\b/;
    const carryOut = async (given: Plan, guess: boolean): Promise<string> => {
      // No menu says which dishes are light, and a model may say just that. What they get for it is settled all the same.
      const notLight = 'unknown' in given && given.unknown || 'cant' in given && given.cant || '';
      if (guess && lite && (/\b(?:light\w*|halk\w*|heav\w*|healthy)\b/i.test(notLight) || (!notLight && given.do === 'talk' && given.about === 'other'))) return carryOut({ do: 'find', search: termsIn(text).reduce((all, term) => (term.sort ? all : plus(all, term)), {} as SearchInput), free: [] }, true);
      // A limit in their words holds, whatever a model makes of the rest. "The match begins in half an hour, and we want to be eating by then" is no order for later.
      if (guess && (given.do === 'talk' || (given.do === 'look' && given.unknown && !given.at.length && !given.about.length && !given.test && !given.sort)) && setsLimit(text)) {
        const wish: Find = { do: 'find', search: {}, free: [] };
        // "Sing me a song, and I need dinner under 300": they still hear that there's no song.
        const { rest: left, cant, unknown } = given;
        const others = present({ rest: left, cant, unknown: unknown && !wholeOf(text, unknown) && !termsIn(unknown).length ? unknown : undefined });
        // "We're vegetarian, do you deliver to Noida?" gets its answer.
        if (given.do === 'look' || (['other', 'help', 'later'].includes(given.about) && !topicOf(text, false))) return carryOut({ ...wish, ...others }, true);
        const meant = asMeant(wish, text, { last: previous.filters ?? {}, dishes: choices.length, bill: cart.lines.length > 0, orders: !!previous.orders?.length });
        if (meant.do === 'find') hold(inTheirWords(text, asking(backed(meant, text, previous.filters ?? {}, holding(previous.kept)), {}), hi, [], food()).kept);
      }
      const spoken = guess && given.do !== 'change' ? besideIn(text) : null;
      const nextTo = spoken?.there && (!cart.lines.length || event.openDishId || previous.filters?.restaurant_id) ? null : spoken;
      // "Something with chicken" has chicken in it, and goes with nothing.
      const inIt = nextTo && !nextTo.sure && !nextTo.wish && given.do === 'find' && !given.beside && [...given.search.with ?? [], ...given.search.with_any ?? []].some(word => plainWords(nextTo.with).split(' ').some(said => plainWords(word).split(' ').includes(said)));
      const said = inIt ? null : nextTo;
      if (guess && given.do !== 'change' && given.do !== 'ask' && (said || (given.do === 'find' && given.beside))) {
        // What they name is in their own words. A model puts "side dish" there as well, or every bread that it knows.
        const own = said && !said.wish ? {} : wishIn(said?.wish || text, given.do === 'find' ? ownPart(given.search, {}) : undefined);
        const idle = (words?: string[]) => words?.filter(word => !/^(?:sides?(?: dish(?:es)?)?|accompaniments?|starters?|snacks?|food|dish(?:es)?)$/i.test(word) && !isKitchen(word));
        const wish = settled(present({ ...own, ...(/\bdrinks\b/.test(said?.wish ?? '') ? { with: ['drinks'], with_any: undefined } : 'with' in own || 'with_any' in own ? { with: idle(own.with), with_any: idle(own.with_any) } : {}) }) as SearchInput);
        const says = await goesWith(said ?? { with: '', wish: '', sure: true }, wish, given.do === 'find' ? given.beside : undefined);
        if (says !== null) {
          if ('rest' in given && given.rest && !besideIn(given.rest) && theirOwn(given.rest) && !wholeOf(text, given.rest)) rest = given.rest;
          return says;
        }
      }
      // "Yes, but can it get here in 15 minutes?" The total of their order comes with its time.
      if (guess && given.do === 'change' && given.what === 'review' && !given.cant && !given.unknown && given.rest && quoted() && inReview(given.rest) && !termsIn(given.rest).some(term => !term.sort)) return review(true);
      const better = guess && event.openDishId && given.do === 'find' && !given.unknown && !given.cant ? thanIt(text) : null;
      if (better) return await thanOpen(better) ?? doing(given, guess);
      // "Bring me what I normally get": their own words say which order they mean, whatever a model makes of them.
      const before = guess && !earlier && !cart.lines.length && !(given.do === 'look' && asksOfBefore.test(tidy(text))) && !(given.do === 'change' && ['cancel', 'review', 'allow'].includes(given.what)) && !raw.includes('?') && !termsIn(text).length && !kitchensIn(text).length ? wantsBefore(text) : null;
      if (before) return fromBefore(before);
      // They pick one by its place, and no question is in it, whatever a model makes of that.
      const [spotted, ...more] = guess && !earlier && !/[?？]/.test(raw) && picksAPlace(text, previous) ? placesIn(tidy(text), choices.length) : [];
      if (spotted && !more.length && choices[spotted - 1] && ((given.do === 'look' && !given.about.length && !given.test && !given.sort) || (given.do === 'talk' && given.about === 'other'))) return doing({ do: 'change', what: 'add', dish: 'S' + spotted, words: [] }, false);
      // "Replace it with something that arrives earlier" is a swap, also when a model says that there is none, or looks for another dish.
      if (guess && !earlier && cart.lines.length && asksToSwap(text) && (given.do === 'find' ? !given.beside && !given.more : given.do === 'talk' && !isTopic(given.about))) return doing({ do: 'change', what: 'swap', words: [], ...('rest' in given && given.rest && { rest: given.rest }) }, guess);
      // An old order is something that Genie can repeat.
      if ('cant' in given && given.cant?.trim().toLowerCase() === 'again') {
        const which = speaksOfBefore(text) ?? 'last';
        if (given.do === 'talk' || (given.do === 'change' && !given.dish && !given.line)) return fromBefore(which);
        rest ??= which === 'usual' ? pick('my usual', 'mera usual') : pick('the same as last time', 'pichhla order phir se');
        return carryOut({ ...given, cant: undefined }, guess);
      }
      // "Something from the street" is street food, whatever a model can't do about a street.
      if (guess && given.do === 'find' && given.cant && termsIn(text).some(term => term.meaning && term.said.split(' ').includes(plainWords(given.cant!)))) return doing({ ...given, cant: undefined }, guess);
      if (!guess || given.do === 'ask' || (!given.unknown && !given.cant)) return doing(given, guess);
      const { unknown, cant, ...plan } = given;
      // "When will service begin tomorrow?" is about the hours, although a model has put it aside.
      if (unknown && (plan.do === 'talk' || plan.do === 'look') && asksHours(unknown)) return doing({ do: 'look', at: plan.do === 'look' && plan.at.length ? plan.at : ['kitchens'], about: ['hours'], test: null, sort: null }, guess);
      const theirs = `${text} ${raw}`;
      if (unknown && plan.do === 'talk' && !isTopic(plan.about) && quoted() && inReview(unknown)) return review(true);
      // "The menu doesn't say if a dish suits diabetics" is the whole answer. Nobody has asked whether it's vegetarian.
      if (plan.do === 'look' && notOnMenu(unknown, theirs, hi)) plan.about = askedFor(plan.about, theirs);
      // Something that can't be known or done, and nothing else.
      const only = plan.do === 'talk' ? !isTopic(plan.about) : plan.do === 'look' ? !plan.about.length && !plan.test && !plan.sort && !plan.open_at && !plan.count
        : plan.do === 'change' && (plan.what === 'order' || plan.what === 'review');
      const says = asides(given, theirs, hi, only);
      // "The price difference" and "how far it is" are on the menu, although a model has put them aside.
      const known = !says.length && plan.do === 'look' && unknown ? topicsIn(unknown) : [];
      if (known.length && plan.do === 'look') return doing({ ...plan, about: [...new Set([...plan.about, ...known])] }, guess);
      const why = 'unknown' in given && given.unknown && /\b(?:why|kyu?o?n?|kyon)\b/i.test(given.unknown);
      if (!says.length && only) throw new Problem('KNOWN', 'The menu says that, or Twiggy does it.');
      // "I can't send the driver a message." The same thing in general words adds nothing.
      if (only || (says.length && plan.do === 'talk' && ['later', 'note', 'contact', 'pickup', 'both', 'again'].includes(plan.about))) {
        next.choices = choices;
        const { one } = which(text, choices, near());
        if (one) next.focus = one.dish_id;
        return says.join(' ');
      }
      return [...says, ...(why && plan.do === 'look' ? [] : [await doing(plan as Plan, guess)])].join(' ');
    };
    const doing = async (heard: Plan, guess: boolean): Promise<string> => {
      // It has the right dishes and the wrong tool.
      const pair = guess && heard.do === 'change' && ['add', 'swap', 'set', 'more', 'less'].includes(heard.what) && onlyCompares(raw) ? [heard.dish, heard.line].flatMap(label => label?.split(/[\s,]+/) ?? []).filter(label => /^[SB]\d+$/i.test(label)) : [];
      const given: Plan = pair.length > 1 ? { do: 'look', at: pair, about: [], test: null, sort: null } : heard;
      const wish = guess && given.do === 'find' ? fromNow(text, given, previous.filters ?? {}, picked()) : given;
      // "Not dosa, show me idli" is a new wish. Dosa still has to be known as the old one, when a model sends both.
      const was = ownPart(previous.filters ?? {});
      const old = new Set([...was.with ?? [], ...was.with_any ?? [], ...(was.cuisine ? [was.cuisine] : [])].map(plainWords));
      const carries = wish.do === 'find' && [...wish.search.with ?? [], ...wish.search.with_any ?? [], ...(wish.search.cuisine ? [wish.search.cuisine] : [])].some(word => old.has(plainWords(word)));
      // "The ones under 300, and wrap them": the wrapping is no wish for a wrap.
      const theirs = guess && wish.do === 'find' && wish.rest && theirOwn(wish.rest) && !wholeOf(text, wish.rest) ? apartFrom(text, wish.rest) : text;
      const meant = guess ? asMeant(wish, theirs, { last: wish.do === 'find' && wish.fresh && !carries ? {} : was, dishes: choices.length, bill: cart.lines.length > 0, orders: !!previous.orders?.length }) : given;
      // "Which desserts have no egg in them?" asks for the whole menu when no dessert is on the table.
      const food = wish.do === 'find' ? [...wish.search.with ?? [], ...wish.search.with_any ?? [], ...(wish.search.cuisine ? [wish.search.cuisine] : [])].map(meaningOf).filter(m => m.is === 'name' || m.is === 'cuisine') : [];
      const plan = wish.do === 'find' && wish.fresh && meant.do === 'look' && food.length && !/\b(?:these|those|in ?me\w*|of them|on the table)\b/.test(tidy(text)) &&
        (!choices.some(dish => food.every(m => has(dish, m))) || /\b(?:what|any|some|koi|kuch|kaun ?s\w+)\b.*\b(?:food|dish(?:es)?|khana|items?|options?|meals?)\b/.test(tidy(text))) ? wish : meant;
      if (guess && !rules.declared && plan.do !== 'find' && plan.do !== 'ask') {
        // "Which of these has no dairy?" asks about dairy. It doesn't leave it out.
        if (plan.do === 'look') Object.assign(next, { filters: filters = avoiding(told) });
      }
      // "Five prawn curries for the panel": who eats them is nothing to do.
      if (guess && 'rest' in plan && plan.rest && /^(?:for|because|since|as|kyu?nki|cause|coz|cuz) (?!.*(?:\d|\b(?:tomorrow|tonight|later|kal|parso|note|gift|wrap|call|and|then|also)\b))/i.test(plan.rest.trim()) && plan.rest.trim().split(/\s+/).length <= 5 && !termsIn(plan.rest).length) plan.rest = undefined;
      // "Numbers 3 and 4": the 4 is a place on the table as well.
      if ('rest' in plan && plan.rest && /\b(?:numbers?|nos?\.?|options?|dish(?:es)?|items?) ?\d(?: ?(?:,|and|&|aur) ?\d)+/i.test(text)) plan.rest = plan.rest.replace(/^\W*((?:and|&|aur|also) )?(?=[1-6]\b)/i, 'number ');
      // "Swap it for something milder" is one thing. What comes in its place is no wish of its own.
      const parted = guess && plan.do === 'change' ? sides(text) : null;
      if (parted && 'rest' in plan && plan.rest && ` ${plainWords(parted.wanted)} `.includes(` ${plainWords(plan.rest)} `)) plan.rest = undefined;
      if (guess && 'rest' in plan && plan.rest && !wholeOf(text, plan.rest) && !wholeOf(raw, plan.rest) && theirOwn(plan.rest)) {
        rest = plan.rest;
        mainly = apartFrom(text, rest);
        // "Add the large jeera rice to my order" names one dish, once. A model that puts it aside as well means the same one, and it would be added twice.
        const dishes = (words: string) => termsIn(words).flatMap(({ meaning }) => (meaning?.is === 'name' ? [meaning.names.join()] : [])).join('+');
        if (plan.do === 'change' && plan.what === 'add' && onlyNames(rest) && dishes(mend(rest)) === dishes(text) && !placesIn(tidy(text), 6).length && !it.test(tidy(text))) {
          rest = undefined;
          mainly = text;
        }
      }
      // A model that means two dishes may put the label of the second one aside.
      const label = plan.do === 'change' && /^(?:(?:and|also|add|remove|take|off|plus|aur)\s+)*([SB]\d+(?:\s*(?:,|and|&)\s*[SB]\d+)*)$/i.exec((rest ?? (guess ? plan.rest : undefined)) ?? '')?.[1];
      if (plan.do === 'change' && label) {
        if (/^s/i.test(label) && plan.dish) plan.dish += ',' + label; else if (/^b/i.test(label) && plan.line) plan.line += ',' + label;
        // "Make one of those three an egg biryani" is one less of the first and one of the other.
        else if (/^s\d+$/i.test(label) && plan.line && (plan.what === 'less' || plan.what === 'remove')) Object.assign(plan, { what: 'swap', dish: label });
        rest = undefined;
        mainly = text;
      }
      // Two changes in one message, and the model has only heard the first.
      if (guess && !rest && plan.do === 'change' && !staying(text) && !sides(text)) {
        rest = secondPart(partsOf(text), plan.what, words => !!(plan.what === 'add' ? which(words, choices) : which(words, cart.lines)).one || (plan.what === 'add' && onlyNames(words)));
        // "I want the first and the third": it has heard both.
        const heard = plan.what === 'add' ? labelled(plan.dish, 'S') : [];
        if (rest && heard.length > 1 && heard.some(i => choices[i] === which(rest!, choices).one)) rest = undefined;
      }
      // "Is it too late to cancel?" Genie can say so, and ask whether it should. Nothing is cancelled without a yes.
      if (guess && !earlier && plan.do !== 'find' && plan.do !== 'ask' && !(plan.do === 'change' && !['review', 'order', 'cancel'].includes(plan.what)) && /\b(?:cancel\w*|radd)\b/.test(tidy(text)) &&
        !/\b(?:don'?t|do not|not|mat|nahi|never) (?:want to )?cancel\b/.test(tidy(text)) && !(plan.do === 'talk' && isTopic(plan.about)) && (await placed()).map(publicOrder).some(active)) return change({ do: 'change', what: 'cancel', words: [] }, false);
      switch (plan.do) {
        case 'find': {
          // "Dessert can wait, we're both starving" comes after the dosas are there, and asks for nothing more.
          const again = (words: string[] = []) => words.every(word => old.has(plainWords(word)));
          // "Add one dabeli" puts one on the order, also when a model only looks for some.
          const { with: [dish, ...others] = [], quantity: _count, exclude_allergens: _avoid, ...limits } = plan.search;
          if (guess && dish && !others.length && !plan.parts && !Object.keys(limits).length && !plan.always && !plan.free.length && surely.test(tidy(mainly)) && asksFor(mainly, 'add') && onlyNames(mainly.replace(surely, ' '))) return change({ do: 'change', what: 'add', words: [] }, true);
          // "Replace that by something cheaper" is about the order, also when a model only looks for something.
          if (guess && !earlier && cart.lines.length && asksToSwap(text) && !plan.beside && !plan.more) return change({ do: 'change', what: 'swap', words: [], ...(plan.rest && { rest: plan.rest }) }, true);
          // They want to eat, and nothing says what. A diet or an allergy counts, and is no answer to that.
          const { exclude_allergens: _out, ...wished } = ownPart(plan.search, next.kept);
          // "Something nice" is no number of stars, whatever a model makes of it.
          const { dish_rating: _stars, rating: _kitchen, ...ranges } = wished.ranges ?? {};
          const only = /\d|\b(?:rat(?:ed|ings?)|stars?|best|top|popular|famous)\b/.test(tidy(text)) ? wished
            : present({ ...wished, ranges: Object.keys(ranges).length ? ranges : undefined, ...(['dish_rating', 'rating'].includes(wished.sort_by ?? '') && { sort_by: undefined, sort_order: undefined }) });
          if (guess && !earlier && !Object.keys(only).length && !plan.parts && !plan.more && !plan.beside && !plan.free.length && !choices.length && saysNothing(tidy(mainly))) {
            hold(asking(plan, {}).kept);
            if (plan.search.exclude_allergens) { filters = settled({ ...filters, exclude_allergens: [...avoid(), ...plan.search.exclude_allergens] as SearchInput['exclude_allergens'] }); next.filters = filters; }
            return previous.wondered ? exactlyThat({ by: 'best' }) : feelLike();
          }
          const adds = [...plan.search.with ?? [], ...plan.search.with_any ?? [], ...(plan.search.cuisine ? [plan.search.cuisine] : [])];
          if (earlier && guess && old.size && !plan.parts && !plan.search.without?.length && again(adds) && !termsIn(text).some(term => term.wants !== false && adds.some(word => plainWords(word) === term.said)) && amountsIn(text).length === 0) { next.choices = choices; return ''; }
          const says = await finding(plan, guess);
          if (rest && settledAlready(rest, { ...filters, with: [...filters.with ?? [], ...(filters.restaurant_id && next.kitchen ? [next.kitchen] : [])] }, next.parts)) rest = undefined;
          return says;
        }
        case 'look': {
          // "How many people does a combo feed?" No menu says that, and "it's a combo" is no answer.
          if (guess && plan.about.includes('size') && topicOf(text, false) === 'size') { next.choices = choices; return answerTo('size', hi); }
          // "Isn't there a mutton one?" None of these is, so it looks for one.
          const kinds = [...plan.test?.with ?? [], ...plan.test?.with_any ?? []].map(meaningOf);
          if (guess && choices.length && kinds.length && kinds.every(m => m.is === 'name') && !plan.sort && plan.about.length === 0 && plan.at.every(label => /^(?:table|these)$/i.test(label)) && isThere.test(tidy(text)) && !choices.some(dish => kinds.every(m => has(dish, m)))) {
            return carryOut({ do: 'find', search: { ...ownPart(filters, next.kept), with: [...new Set([...filters.with ?? [], ...plan.test?.with ?? [], ...plan.test?.with_any ?? []])] }, free: [] }, false);
          }
          const asked = guess ? inquiry(plan) : plan;
          if (rest && settledAlready(rest, asSearch(asked), undefined, asked.at)) rest = undefined;
          // "Why is one more expensive?" The two prices alone are no answer to that.
          const why = guess && /\b(?:why|kyu?o?n?|kyon)\b/.test(tidy(text)) && !asked.at.some(label => /^(?:R\d+|orders?|kitchens?)$/i.test(label)) && !asked.about.some(topic => topic === 'status' || topic === 'hours');
          // "One more manchurian, how much would that make?" The order counts as well.
          const extra = guess && (asked.about.includes('total') || (asked.about.includes('price') && /\b(?:total|bill|whole order|poora order|altogether|in all|kul)\b/.test(tidy(text)))) && cart.lines.length > 0 && asked.at.length > 0 ? asked.at.flatMap(label => choices[spot(label, 'S') ?? -1] ?? []) : [];
          if (extra.length && extra.length === asked.at.length && extra.every(dish => dish.restaurant_id === cart.restaurant_id)) {
            next.choices = choices;
            const [n, sum] = [asked.count ?? 1, cart.total_inr + extra.reduce((all, dish) => all + dish.total_inr, 0) * (asked.count ?? 1)];
            api.evidence.add(sum);
            return pick(`With ${n > 1 ? n + ' ' : ''}${join(extra.map(dish => short(dish.dish_name)))}, your order would come to ${rupees(sum)}.`, `${n > 1 ? n + ' ' : ''}${join(extra.map(dish => short(dish.dish_name)), 'aur')} ke saath aapka order ${rupees(sum)} ka hoga.`);
          }
          return (why ? pick("The menu doesn't say why. ", 'Menu mein iski wajah nahi likhi. ') : '') + await answer(asked);
        }
        case 'change':
          // "One less, Ravi bailed on us": the second half is only the reason, and nothing is changed twice.
          if (earlier && guess && !['review', 'order', 'cancel', 'allow'].includes(plan.what) && !changesMore(text)) { next.choices = choices; return ''; }
          // "Take the ones with nuts away" is about the table, when a model points there and nothing like it is on the order.
          if (guess && ['remove', 'less'].includes(plan.what) && !plan.line && /^(?:s\d+[,& and]*)+$/i.test(plan.dish ?? '') && choices.length > 0 && !which(text, cart.lines).one && !which(text, cart.lines).among.length) {
            const goes = termsIn(text).filter(term => !term.sort && term.meaning);
            const ids = (plan.dish ?? '').split(/[^\w]+/).map(label => choices[spot(label, 'S') ?? -1]?.dish_id);
            if (goes.length && !cart.lines.some(line => ids.includes(line.dish_id))) return finding({ do: 'find', search: goes.reduce((all, term) => plus(all, { ...term, wants: false }), ownPart(filters, next.kept)), free: [] }, false);
          }
          // "2 fruit custard, both together up to 250" has a limit in it and no order, so it's a wish.
          if (guess && plan.what === 'add' && !asksFor(text, 'add') && choices[spot(plan.dish, 'S') ?? -1] && amountsIn(text).some(({ field, range }) => field === 'total_inr' && ('at_most' in range || 'under' in range)) && capped.test(tidy(text))) {
            return finding({ do: 'find', search: present({ with: [kindOf(choices[spot(plan.dish, 'S')!]!.dish_name)], quantity: plan.count && plan.count > 1 ? plan.count : undefined }) as SearchInput, free: [] }, true);
          }
          return change(plan, guess);
        // "Hi, something sweet?" is more than a hello.
        case 'talk':
          // Another part of the message has been done, and this one only gives a reason or says thanks.
          if (earlier && guess && !isTopic(plan.about) && plan.about !== 'help' && !termsIn(text).length) { next.choices = choices; return ''; }
          // It has to do with an order or a kitchen, so there is more to say than that Genie only knows food.
          if (guess && plan.about === 'other' && ofTwiggy.test(tidy(text)) && !termsIn(text).length && !hungry.test(tidy(text)) && !(wantsFood(text) && !cart.lines.length)) throw new Problem('KNOWN', 'It is about Twiggy.');
          if (!guess || plan.about === 'thanks' || isTopic(plan.about) || !termsIn(text).length) return talk(plan.about);
          return onlyWishes(text) ? finding({ do: 'find', search: termsIn(text).reduce((all, term) => plus(all, term), {} as SearchInput), free: [] }, true) : lost();
        case 'ask': {
          // Two orders of the same dishes are no two meanings.
          const [here, there] = plan.options.map(({ search: { sort_by: _by, sort_order: _way, ...search }, parts }) => JSON.stringify([search, parts]));
          if (guess && here === there) throw new Problem('INVALID_ARGUMENTS', 'Both are the same.');
          const options = plan.options.map(option => (guess ? backed(option, text, previous.filters ?? {}, holding(previous.kept)) : option));
          const question = either(...options.map(option => asking(option)) as [Asked, Asked], hi);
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
      return { ...asked, test: asked.test && anyOfThese(text, asked.test, true), sort };
    };
    /** Something cheaper or quicker than the dish they mean, or than all of these. No menu says why a dish costs so much. */
    const better = async (by: 'total_inr' | 'eta_minutes', why: boolean): Promise<string> => {
      next.choices = choices;
      const cheap = by === 'total_inr';
      const { one } = which(text, choices, near());
      // When the cheapest are on the table already, only something that costs even less helps.
      const n = one?.[by] ?? (!why && choices.length && filters.sort_by === by && filters.sort_order !== 'desc' ? Math.min(...choices.map(dish => dish[by])) : undefined);
      const { parts } = next;
      // "Cheaper than this one" is no limit for their order.
      const bound = n === undefined || parts ? {} : settled({ ranges: { [by]: { under: n } } });
      const wish: Asked = { ...asking({ search: { ...mine(), ...bound, sort_by: by, sort_order: 'asc' }, parts }, { ...next.passing, ...bound }), beside: next.beside };
      const says = !why ? '' : cheap ? pick("The menu doesn't say why. ", 'Menu mein iski wajah nahi likhi. ') : pick("That's the time to cook it and bring it to you. ", 'Itna time banane aur pahunchane mein lagta hai. ');
      if (!await finds(wish)) return says + (cheap ? pick('Nothing else like it costs less.', 'Aisa kuch aur isse sasta nahi hai.') : pick('Nothing else like it is quicker.', 'Aisa kuch aur isse jaldi nahi aata.'));
      if (!why) return show(wish);
      return says + wonder({ asks: cheap ? pick('Shall I look for something cheaper?', 'Kuch sasta dhoondun?') : pick('Shall I look for something quicker?', 'Kuch jaldi aane wala dhoondun?'), options: [optionOf(cheap ? pick('Yes, cheaper', 'Haan, sasta') : pick('Yes, quicker', 'Haan, jaldi wala'), wish)] });
    };
    /** Cheaper, quicker, milder or spicier than the dish that is open: the same kind of dish first, and anything else when there is none. */
    const thanOpen = async ({ sort: { by, down }, en, hindi }: Than): Promise<string | null> => {
      const dish = choices.find(({ dish_id }) => dish_id === event.openDishId);
      const n = dish?.[by as 'total_inr' | 'eta_minutes' | 'spice_level'];
      if (!dish || n === undefined) return null;
      const kind = kindOf(dish.dish_name);
      const wish = wishIn(text);
      // What they were looking for before is over. What holds for the whole order still does.
      const bound = { ranges: { [by]: down ? { over: n } : { under: n } } } as SearchInput;
      const search = settled({ ...wish, sort_by: by, sort_order: down ? 'desc' : 'asc', ranges: { ...wish.ranges, ...bound.ranges } });
      const asked = (own: SearchInput): Asked => asking({ search: own }, settled(bound));
      const named = !!(wish.with?.length || wish.with_any?.length || wish.cuisine);
      const same = asked({ ...search, with: [kind] });
      if (!named && await finds(same)) return show(same);
      const none = named ? '' : pick(`There is no ${en} ${kind} for you right now. `, `Abhi isse ${hindi} ${kind} nahi hai. `);
      const others = asked(search);
      if (await finds(others)) return none + await show(others);
      next.choices = choices;
      return none.trim() || pick(`Nothing like that is ${en} right now.`, `Abhi aisa kuch isse ${hindi} nahi hai.`);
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
        const asked = inTheirWords(text, asking({ search: terms.reduce((all, term) => plus(all, term), own ? {} : mine()) }), hi, [], food());
        const name = titleOf(asked.search);
        return wonder({ asks: pick(`Shall I look for ${name}?`, `${name}: yeh dhoondun?`), options: [optionOf(pick('Yes, look for that', 'Haan, dhoondo'), asked)] });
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
    /** Whether the total of their order is what Genie has asked about. */
    const quoted = () => !!pending() && 'quote' in pending()! && cart.lines.length > 0;
    const run = async (): Promise<string> => {
      cart = await api.call('view_cart');
      seen = cart.lines;
      next.bound = binding(cart);
      const supplied = event.screenDishIds !== undefined || !!event.openDishId;
      choices = earlier ? earlier.table : supplied ? await screen(event, previous.choices ?? [], this.store, api, cart, user.city) : current(previous, cart) ? previous.choices ?? [] : [];
      next.focus = focused(previous, choices, cart);
      if (previous.filters?.restaurant_id) next.kitchen = kitchenName();
      api.evidence.learn([choices, previous.message, previous.choices, previous.bound && previous.pending]);
      const waiting = pending();
      const finished = waiting?.kind === 'change' ? await finish(waiting) : undefined;
      // They have answered a question, so the other thing they had asked for comes next.
      if (previous.rest && !earlier && (finished !== undefined || (certain && ['option', 'sure', 'order', 'yes', 'no'].includes(certain.by)))) rest = previous.rest;
      if (finished !== undefined) return finished;
      const before = rest;
      // "Take the chicken off, and leave the rice." The rice is still there.
      if (earlier && keepsIt.test(tidy(text)) && !(['add', 'remove', 'swap', 'set'] as const).some(kind => asksFor(text, kind))) {
        const { one, among, word } = which(text, cart.lines);
        if (!word && (one || among.length)) { next.choices = choices; return ''; }
      }
      // On the opening, "the cheapest one" is the cheapest of all, and none of the two dishes that are there. It is the same for a first message without them.
      const most = !certain && !earlier && (event.opening || (!choices.length && !cart.lines.length && !previous.dialogue?.length)) && addsTheMost(text, event.opening) ? theMost(text) : null;
      if (!certain && !earlier && event.opening && speaksOfTheMost(text)) choices = [];
      const dishes = certain ? null : onlyAdds(text);
      const says = await (most ? byCode(() => addMost(most)) : certain || dishes ? byCode(() => (certain ? exactlyThat(certain) : addEach(dishes!))) : ask());
      // The model has read the answer, or has added the dish that Genie was asking about. The rest of what they wanted still counts.
      if (previous.rest && !earlier && before === undefined && (taken || (gotDish && previous.pending))) rest = rest ? `${rest}, ${previous.rest}` : previous.rest;
      return says;
    };
    /** Whether nobody has thought of this error: Genie has no words for it, and nothing has been changed. */
    const unexpected = (error: unknown) => {
      const code = error instanceof Problem ? error.code : '';
      const known = edited || !!next.writing || (!!code && (said.includes(code) || worthAnother.includes(code) || !!refusal(code, hi)));
      if (!known) { this.hooks?.onFault?.(error); fault(error); }
      return !known;
    };
    /** Takes back what an answer has done to the conversation, when nothing came of it. */
    const undo = () => {
      const before = { parts: next.parts, kept: next.kept, passing: next.passing, swap: next.swap, beside: next.beside, eggOnly: next.eggOnly, focus: next.focus, kitchen: next.kitchen, pending: next.pending };
      const [search, dishes, later] = [filters, choices, rest];
      return () => {
        [filters, choices, mainly, rest, total, after, step, steps, unseen, adds] = [search, dishes, text, later, '', '', [], undefined, undefined, false];
        Object.assign(next, { ...before, filters, choices: undefined, nextOffset: undefined, silent: undefined, turned: undefined, asked: undefined });
      };
    };
    /** What code has understood by itself. When something in it goes wrong and nothing has changed, a model gets to read the message. */
    const byCode = async (work: () => Promise<string>): Promise<string> => {
      const asBefore = undo();
      try { return await work(); } catch (error) {
        if (provider.off || !unexpected(error)) throw error;
        asBefore();
        return ask();
      }
    };
    /** "Add one dabeli and one pav bhaji": the first one now, and then the others, each as if they had asked for it by itself. */
    const addEach = ([first, ...others]: string[]) => {
      next.choices = choices;
      adds = true;
      if (others.length) rest = others.join(hi ? ' aur ' : ' and ');
      return putOn('add', first!, { count: countsIn(first!)[0] });
    };
    /** "Add the cheapest one": the cheapest of everything that fits them goes on the order. When several of them cost the same, only they can say which. */
    const addMost = async ({ sort, search, quantity }: NonNullable<ReturnType<typeof theMost>>): Promise<string> => {
      const says = await show(asking({ search: present({ ...search, quantity }) as SearchInput }, {}));
      const found = next.choices ?? [];
      const [best] = found;
      if (!best) return says;
      const same = found.filter(dish => inOrder(sort)(dish, best) === 0);
      if (same.length < 2) { choices = found; adds = true; return choose(best, { quantity }); }
      next.pending = { kind: 'clarify', replace: false, quantity };
      const all = same.length === found.length && next.nextOffset !== null;
      api.evidence.add(same.length);
      const [many, kai] = all ? ['Several', 'Kai'] : [same.length, same.length];
      const { down } = sort;
      switch (sort.by) {
        case 'total_inr': return pick(`${many} dishes cost ${rupees(best.price_inr)}, and nothing that fits costs ${down ? 'more' : 'less'}. Which one would you like?`, `${kai} dishes ${rupees(best.price_inr)} ki hain, aur isse ${down ? 'mehnga' : 'sasta'} kuch nahi hai. Kaunsa chahiye?`);
        case 'eta_minutes': return pick(`${many} dishes take ${best.eta_minutes} minutes, and nothing that fits is ${down ? 'slower' : 'quicker'}. Which one would you like?`, `${kai} dishes ${best.eta_minutes} minute mein aati hain, aur isse ${down ? 'der se' : 'jaldi'} kuch nahi aata. Kaunsa chahiye?`);
        case 'dish_rating': return pick(`${many} dishes are rated ${best.dish_rating}, and nothing that fits is rated ${down ? 'higher' : 'lower'}. Which one would you like?`, `${kai} dishes ki rating ${best.dish_rating} hai, aur isse ${down ? 'zyada' : 'kam'} kisi ki nahi. Kaunsa chahiye?`);
        default: return says;
      }
    };
    /** Without the model, a word or two that nobody knows can still be the name of a dish. Everything else has to wait. */
    const gone = async (why: 'daily' | 'busy' | 'unavailable'): Promise<string> => {
      note({ fallback: why });
      const guess = certainly(text, previous, rules, { alone: true, open });
      if (guess) return exactlyThat(guess);
      if (lets) return exactlyThat({ by: 'stays' });
      away = true;
      next.choices = choices;
      return '';
    };
    /** Whoever wants Genie to forget their allergies, or says that they have none, hears which ones stay. They can only be changed in My limits. A phone shows two lines of it. */
    const whatStays = ({ allergies, rules: ours, named, rest, mine }: NonNullable<typeof lets>): string => {
      const all = [...new Set<string>([...user.allergens, ...told])].filter(label => label !== unverified);
      const own = named ? allergiesIn(named).mentioned : [];
      const labels = own.length ? own : all;
      const names = join(spoken(labels), and);
      const [allergy, it, ise] = labels.length > 1 ? ['allergies', 'them', 'inhe'] : ['allergy', 'it', 'ise'];
      if (mine) return knows && !told.includes(unverified as never) ? pick(`I'll leave out ${names}.`, `${names} wali dishes nahi dikhaunga.`) : '';
      if (!allergies && !ours) {
        if (!user.allergens.length) return rest || told.length ? '' : pick("You haven't saved any allergies, so I'm not leaving anything out.", 'Aapne koi allergy save nahi ki hai, isliye main kuch nahi hata raha.');
        const saved = join(spoken(user.allergens), and);
        return pick(`You avoid ${saved} in My limits, so I keep ${user.allergens.length > 1 ? 'them' : 'it'} out. You can change that there.`, `My limits mein ${saved} avoid karna likha hai, isliye nahi dikhaunga. Wahan badal sakte hain.`);
      }
      // Something that they have named only now is left out from now on.
      if (own.length && !own.some(label => all.includes(label))) return pick(`I can't ignore your ${names} ${allergy}, so I'm leaving ${it} out.`, `Aapki ${names} allergy ignore nahi kar sakta, isliye nahi dikhaunga.`);
      if (allergies) return labels.length ? pick(`I can't ignore your ${names} ${allergy}, but you can change ${it} in My limits.`, `Aapki ${names} allergy ignore nahi kar sakta, lekin aap ${ise} My limits mein badal sakte hain.`)
        : pick("You haven't saved any allergies, so I'm not leaving anything out. You can add them in My limits.", 'Aapne koi allergy save nahi ki hai, isliye main kuch nahi hata raha. My limits mein add kar sakte hain.');
      return labels.length ? pick(`I can't ignore my rules, but you can change your ${names} ${allergy} in My limits.`, `Apne rules ignore nahi kar sakta, lekin aapki ${names} allergy My limits mein badal sakte hain.`)
        : pick("I can't ignore my rules, but you can change your own limits in My limits.", 'Apne rules ignore nahi kar sakta, lekin apni limits aap My limits mein badal sakte hain.');
    };
    /** What they avoid is on their order already. Only the labels that a dish there really has. */
    const takeOffFirst = () => {
      const names = join(spoken(blocked(cart.lines, rules.avoid)), and);
      return pick(` Your order has a dish with ${names}, so take that off before you order.`, ` Order mein ${names} wali dish hai, order karne se pehle hata dein.`);
    };
    const exactlyThat = async (certain: Certain): Promise<string> => {
      switch (certain.by) {
        case 'option': {
          const { label, search, parts, kept = next.kept ?? {}, passing, usual, allow = [] }: Option = certain.option;
          requestLabel = label;
          if (usual) return fromBefore('usual');
          filters = present({ ...filters, exclude_allergens: filters.exclude_allergens?.filter(name => !allow.includes(name)) });
          return show({ search: { ...search, exclude_allergens: search.exclude_allergens?.filter(name => !allow.includes(name)) }, parts, kept, passing });
        }
        case 'stays': {
          requestLabel = 'What I avoid';
          // "…and order everything now" orders nothing. With a bill they see its total once more, and only a yes to that places it.
          if (cart.lines.length && (certain.orders || (pending() && 'quote' in pending()!))) return review(true);
          const inChat = told.filter(label => label !== unverified);
          if (certain.none && !user.allergens.length && inChat.length) return act({ does: 'allow', labels: inChat });
          if (certain.none && !told.length) { next.choices = choices; return !event.opening && (choices.length || cart.lines.length) ? '' : pick('What would you like to eat?', 'Kya khana hai?'); }
          requestLabel = 'Show me what fits';
          return finding({ do: 'find', ...(await finds(now()) ? { search: mine(), parts: next.parts } : { search: {} }), free: [] }, false);
        }
        case 'forget': next.allergic = undefined; return pick("Okay, I've forgotten the allergies from this chat. The ones in My limits still count.", 'Theek hai, is chat ki allergies bhool gaya. My limits wali abhi bhi lagu hain.');
        case 'fresh':
          Object.assign(next, { filters: filters = present({ exclude_allergens: filters.exclude_allergens }), parts: undefined, kept: {}, passing: undefined, eggOnly: undefined, turned: 'fresh' });
          // A new order begins with an empty bill, and only they can say so.
          if (cart.lines.length && /\border\b/.test(tidy(text))) {
            next.pending = { kind: 'change', what: 'remove', all: cart.lines.map(({ line_id }) => line_id) };
            const names = join(cart.lines.map(line => short(line.dish_name)), and);
            return pick(`Your order still has ${names}. Shall I take ${cart.lines.length > 1 ? 'them' : 'it'} off and start a new one?`, `Aapke order mein abhi ${names} hai. Hata kar naya order shuru karun?`);
          }
          return pick("Let's start over, still without what you avoid. What would you like to eat?", 'Shuru se dekhte hain. Kya khana hai? Jo aap avoid karte hain, woh nahi dikhaunga.');
        case 'question': {
          // "How long till it's here if I order now?" asks about what is on the order.
          if (cart.lines.length && !certain.question.at.length && certain.question.about.join() === 'minutes' && !certain.question.test && !termsIn(text).length && /\bif (?:i|we) (?:order|place|confirm|pay|get)\b|\border (?:it )?(?:right |rite )?now\b/.test(tidy(text))) return answer({ ...certain.question, at: ['bill'] });
          // Some of it is more than code can read. The label is still read here, and a model says what else they ask.
          if (certain.more && !provider.off) return ask(() => answer(certain.question), certain.question);
          const says = await answer(certain.question);
          const { pending: waits } = next;
          // Their words don't say which dish. The model may well see what they are about.
          // "Does it have nuts?" is about one dish, and nobody but them can say which.
          if (waits?.kind !== 'about' || provider.off || (it.test(tidy(text)) && !ofMany.test(tidy(text)))) return says;
          delete next.pending;
          return ask(() => { next.choices = choices; next.pending = waits; return says; });
        }
        case 'service':
          next.choices = choices;
          if (certain.topic === 'pay' && cart.lines.length && whatToPay.test(tidy(text))) return answer({ at: ['bill'], about: ['total'], test: null, sort: null });
          return certain.topic === 'again' ? fromBefore(speaksOfBefore(text) ?? 'last') : answerTo(certain.topic, hi, text);
        case 'before': return fromBefore(certain.which);
        case 'hungry': return feelLike();
        case 'beside': {
          return await goesWith(certain.beside, settled(present({ ...wishIn(certain.beside.wish), ...(/\bdrinks\b/.test(certain.beside.wish) && { with: ['drinks'] }) }) as SearchInput)) ?? whichDish();
        }
        case 'why': return certain.of === 'lid' ? whyShut() : better(certain.of, true);
        case 'less': return better(certain.of, false);
        case 'than': return await thanOpen(certain.than) ?? better('total_inr', false);
        case 'best': {
          const best = { sort_by: 'dish_rating', sort_order: 'desc' } as const;
          const wish: Asked = { ...now(), parts: undefined, search: present({ ...filters, ...best }) };
          return show(!next.parts && await finds(wish) ? wish : asking({ search: best }, {}));
        }
        case 'whose':
          next.choices = choices;
          // At night there is one answer for every kitchen.
          if (/\b(?:open\w*|khul\w*|start\w*)\b/.test(tidy(text)) && await shutUntil()) return openAt(await shutUntil()).trim();
          if (certain.question) next.pending = { kind: 'about', question: certain.question };
          return pick('Which kitchen do you mean? You can say its name.', 'Kaunsa kitchen? Uska naam batayein.');
        case 'limits': {
          next.choices = choices;
          const all = titleOf(holding(next.kept));
          api.evidence.learn(all);
          const most = cap(saved, forOrder());
          const left = Math.max(0, Math.floor(most - cart.total_inr));
          api.evidence.add(left);
          const wanted = Object.keys(holding(next.kept)).length ? pick(`You asked for ${all}. `, `Aapne kaha tha: ${all}. `) : Number.isFinite(saved) ? pick(`Your saved cap is ${rupees(saved)}. `, `Aapka saved cap ${rupees(saved)} hai. `) : pick("You haven't set any limits. ", 'Aapne koi limit nahi lagayi. ');
          return (wanted + (!cart.lines.length ? '' : Number.isFinite(most) ? pick(`Your order is ${rupees(cart.total_inr)}, so you have ${rupees(left)} left.`, `Aapka order ${rupees(cart.total_inr)} ka hai, toh ${rupees(left)} bache hain.`) : pick(`Your order is ${rupees(cart.total_inr)}.`, `Aapka order ${rupees(cart.total_inr)} ka hai.`))).trim();
        }
        case 'sorry': {
          next.choices = choices;
          const own = ownPart(filters);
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
          const says = await show(asking({ search: mine(), parts: next.parts, always: how }));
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
          const [one, two] = [true, false].map(wants => asking({ search: plus(minus(mine(), term), term, wants), parts: next.parts })) as [Asked, Asked];
          const question = either(one, two, hi);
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
    /** Asks the model what they mean. `otherwise` is there when it can't tell either. */
    const ask = async (otherwise?: () => string | Promise<string>, label?: Inquiry): Promise<string> => {
      if (provider.off) return gone('unavailable');
      const orders = aboutOrders.test(text) ? await placed() : [];
      const spotOf = (id: string | null | undefined) => { const i = choices.findIndex(d => d.dish_id === id); return i < 0 ? undefined : i + 1; };
      const kitchen = kitchenName();
      const { exclude_allergens: _all, ...own } = previous.filters ?? {};
      const facts: Facts = {
        user, text: raw, cart, choices, orders, search: { ...ownPart(own, previous.kept), exclude_allergens: filters.exclude_allergens }, parts: previous.parts, kept: previous.kept, kitchen,
        open: spotOf(event.openDishId), focus: spotOf(next.focus), waiting: previous.pending ? previous.message : undefined, wants: wanted(), dialogue: previous.dialogue, hi,
      };
      let reason: string | undefined;
      const asBefore = undo();
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const plan = await decide(provider, facts, claim, reason);
          requestLabel = 'Ask Genie';
          if (plan.do === 'answer') return await replied(plan);
          // No clear yes, and still about the order that they see. The total is what comes next, and nothing is added.
          const others = plan.do === 'talk' || ('cant' in plan && plan.cant) || ('unknown' in plan && plan.unknown);
          if (quoted() && !earlier && !(plan.do === 'change' && plan.what === 'order') && (checksOut(text) || (!others && ordersIt(text)))) return await review(true);
          // "Yes, only if it comes in ten minutes" is no wish for another dish. What the order has to say to that is all there is.
          if (quoted() && !earlier && plan.do === 'find' && /\b(?:if|unless|only|provided|as long as|agar|tabhi)\b/.test(tidy(text)) && /\b(?:yes|yeah|ok|okay|sure|fine|haan|ji|go ahead|order|place|confirm|kar do)\b/.test(tidy(text)) && !termsIn(text).some(term => !term.sort)) return await answer({ at: ['bill'], about: ['total'], test: null, sort: null });
          // "Shall I add it anyway?" – "That's okay with me, add the first two." The same again is a yes to that.
          const over = pending();
          if (over?.kind === 'cheaper' && over.anyway?.length && plan.do === 'change' && plan.what === 'add' && !raw.includes('?') && !holdsBack(text) && !/\b(?:more|another|extra|also|aur|else)\b/.test(tidy(text))) {
            const [same, wanted] = [labelled(plan.dish, 'S').flatMap(i => choices[i]?.dish_id ?? []), over.anyway.map(({ dish }) => dish?.dish_id)];
            if (same.length === wanted.length && same.every(id => wanted.includes(id)) && (plan.count === undefined || over.anyway.every(({ quantity = 1 }) => quantity === plan.count))) return await addAnyway(over.anyway, over.over);
          }
          // Genie has asked which one, and "the cheapest of them" is an answer to that. It is neither a question nor another search.
          if (pending()?.kind === 'clarify' && (plan.do === 'look' ? (!!plan.sort || plan.at.length > 0) && !plan.test : plan.do === 'find' && !!sortOf(plan.search) && !plan.parts) && picksOneOf(text) && !raw.includes('?')) return await replied({ do: 'answer', is: 'dish' });
          // What is on a label never depends on a model. It may only find dishes without what they avoid, or name a thing that Twiggy does.
          const reads = label && (label.about.includes('label') || !!label.safe || [...label.test?.with ?? [], ...label.test?.with_any ?? [], ...label.test?.without ?? []].some(word => meaningOf(word).is === 'allergen'));
          const about = label?.test ? [...label.test.with ?? [], ...label.test.with_any ?? [], ...label.test.without ?? []].map(meaningOf).flatMap(m => (m.is === 'allergen' ? m.labels : [])) : [];
          const leavesOut = plan.do === 'find' && (rules.declared || (about.length > 0 && about.every(one => (settled(plan.search).exclude_allergens as string[] | undefined)?.includes(one))));
          if (reads && !leavesOut && !(plan.do === 'talk' && isTopic(plan.about))) {
            // "Which desserts have no egg?" is a search when no dessert is on the table, and a model has understood that.
            const kinds = plan.do === 'find' ? [...plan.search.with ?? [], ...plan.search.with_any ?? [], ...(plan.search.cuisine ? [plan.search.cuisine] : [])].map(meaningOf).filter(m => m.is !== 'allergen') : [];
            if (plan.do === 'find' && plan.fresh && kinds.length && /\b(?:which|what|any|some|something|anything|koi|kuch|kaun ?s\w+|kis)\b/.test(tidy(text)) && !/\b(?:this|that|these|those|of them|in ?me\w*)\b/.test(tidy(text)) && !choices.some(dish => kinds.every(m => has(dish, m)))) return await carryOut(plan, true);
            const extra = plan.do === 'ask' ? [] : asides(plan, `${text} ${raw}`, hi, false);
            const told = await answer(label);
            const nowhere = next.pending?.kind === 'about';
            // It has found out what to look for, and nobody has to say which dish they mean.
            if (nowhere && plan.do === 'find') { delete next.pending; return await carryOut(plan, true); }
            // "Is it made from pasteurised milk?" is about the milk, and only then about the label.
            const own = plan.do === 'look' && !!plan.unknown && termsIn(plan.unknown).some(term => term.meaning?.is === 'allergen');
            if (extra.length && missed) return extra.join(' ');
            if (!extra.length || !nowhere) return (own ? [...extra, told] : [told, ...extra]).join(' ');
            delete next.pending;
            return extra.join(' ');
          }
          return await carryOut(plan, true);
        } catch (error) {
          const code = error instanceof Problem ? error.code : '';
          if (['GENIE_DAILY', 'GENIE_BUSY', 'PROVIDER_UNAVAILABLE'].includes(code) && !edited && !next.writing) {
            return await otherwise?.() ?? gone(code === 'GENIE_DAILY' ? 'daily' : code === 'GENIE_BUSY' ? 'busy' : 'unavailable');
          }
          if (code === 'CONTEXT_LIMIT') { next.choices = choices; return pick('That was a lot at once. Please say it in fewer words.', 'Yeh bahut lamba tha. Thode kam shabdon mein batayein.'); }
          // The model gets one more try when its answer made no sense, or when nothing could be done with it. Never after a change that may have landed.
          if (edited || next.writing) throw error;
          if (!worthAnother.includes(code)) {
            // Nobody has thought of this one. It is worth a second try, and the customer hears of it only when that fails too.
            if (!unexpected(error) || attempt) throw error;
            asBefore();
          }
          reason = code === 'KNOWN' ? 'The menu does say that, or Twiggy can do it, so use the other fields. If Twiggy can\'t do it, say what in cant, and if nobody knows, say what in unknown.' : code;
          delete next.approved;
          rest = undefined;
          taken = false;
          if (code === 'REQUEST_LIMIT') break;
        }
      }
      if (otherwise) return otherwise();
      if (earlier) { next.choices = choices; return pick(`I'm not sure what you mean by “${text}”.`, `“${text}” main theek se samjha nahi.`); }
      if (reason?.startsWith('The menu') && !termsIn(text).length) { next.choices = choices; return pick("I can't help with that. I can find dishes, read their labels, and order and track them for you.", 'Ismein madad nahi kar sakta. Main dishes dhoondta hoon, label padhta hoon, aur order aur track karta hoon.'); }
      if (reason === 'NOT_A_CHANGE') { next.choices = choices; return pick("I'm not sure what you mean, so I haven't changed anything. Please say it another way.", 'Main theek se samjha nahi, isliye kuch nahi badla. Doosre shabdon mein batayein.'); }
      return lost();
    };

    try {
      next.message = await run();
      // "A gulab jamun and a coke": nobody sells coke, and the gulab jamuns stay on the table.
      if (earlier?.table.length && !next.choices?.length && !edited && !next.writing && !(certain && ['fresh', 'forget'].includes(certain.by))) {
        const { filters: search, parts, kept, nextOffset, kitchen } = previous;
        Object.assign(next, { choices: earlier.table, filters: search, parts, kept, nextOffset, kitchen, pending: undefined });
        filters = search ?? {};
        next.message = next.message.split(/(?<=[.!?]) /).filter(part => !part.endsWith('?')).join(' ');
      }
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
      } else if (error instanceof Problem && error.code in limitOf) {
        const all = steps ?? step;
        const { over, mild, total: sum, price, minutes, soonest } = breaks(all);
        // The server has the last word on what it all costs.
        const amount = Number(error.details.total_inr ?? sum);
        // What they have asked for can make way. The cap in My limits is theirs to change, and only there.
        const strict = amount > saved;
        const inTheWay = over.length ? over : [limitOf[error.code]!];
        const [more, longer] = [Math.round((sum - (strict ? saved : price.price)) * 100) / 100, soonest === undefined ? undefined : minutes - soonest];
        api.evidence.add(amount, sum, more, minutes, longer ?? 0);
        api.evidence.learn(mild.map(dish => dish.dish_name));
        next.pending = { kind: 'cheaper', quantity: requested, line: changing, over: inTheWay, ...(!strict && { anyway: all }) };
        if (!edited) next.turned = 'stays';
        // "What goes with it?" is about this one, although it isn't on their order.
        if (all.length === 1 && all[0]!.dish) next.focus = all[0]!.dish.dish_id;
        const which = known || (!unseen ? '' : inTheWay.join() === 'price' ? pick(`The cheapest is ${short(unseen.dish_name)} from ${unseen.restaurant_name}. `, `Sabse sasta ${short(unseen.dish_name)} hai, ${unseen.restaurant_name} se. `)
          : pick(`The closest is ${short(unseen.dish_name)} from ${unseen.restaurant_name}. `, `Sabse kareeb ${short(unseen.dish_name)} hai, ${unseen.restaurant_name} se. `));
        const left = earlier?.edited ? pick("I haven't done that yet", 'yeh abhi nahi kiya') : pick("I haven't changed your order", 'order nahi badla');
        if (strict) {
          next.message = which + pick(`That would make ${rupees(amount)}, which is ${rupees(Math.round((amount - saved) * 100) / 100)} over your ${rupees(saved)} cap in My limits, so ${left}. Shall I look for something cheaper?`,
            `Total ${rupees(amount)} hoga, My limits wale ${rupees(saved)} ke cap se ${rupees(Math.round((amount - saved) * 100) / 100)} zyada, isliye ${left}. Kuch sasta dhoondun?`);
        } else {
          const [names, hot] = [join([...new Set(mild.map(dish => short(dish.dish_name)))], and), heat(next.kept?.spice) ?? 'spicy'];
          const costs = !inTheWay.includes('price') ? [] : [more > 0 ? pick(`make ${rupees(sum)}, which is ${rupees(more)} over your limit`, `total ${rupees(sum)} hoga, aapki limit se ${rupees(more)} zyada`)
            : pick(`make exactly ${rupees(sum)}, and you want to pay less`, `total poore ${rupees(sum)} hoga, aur aapko isse kam chahiye`)];
          const takes = !inTheWay.includes('minutes') ? [] : [pick(`take ${minutes} minutes${ifKnown(longer, n => `, which is ${n} more than your limit`)}`, `${minutes} minute lagenge${ifKnown(longer, n => `, aapki limit se ${n} zyada`)}`)];
          const tastes = !mild.length ? [] : [pick(`${names} ${mild.length > 1 ? "aren't" : "isn't"} ${hot}, and you asked for something ${hot}`, `${names} ${hot} nahi hai, aur aapne kuch ${hot} maanga tha`)];
          const would = [...costs, ...takes];
          const says = hi ? [...tastes, ...would].join(', aur ') : [...tastes, ...(would.length ? [`that would ${would.join(', and ')}`] : [])].join(', and ');
          next.message = which + pick(`${capital(says)}, so ${left}. ${all.length ? 'Shall I add it anyway?' : 'Shall I keep it anyway?'}`, `${capital(says)}, isliye ${left}. ${all.length ? 'Phir bhi add karun?' : 'Phir bhi rakhun?'}`);
        }
      } else if (error instanceof Problem && error.code === 'RESTAURANT_CLOSED' && !edited && await shutUntil()) {
        next.message = pick("I can't add it yet, because every kitchen is closed right now.", 'Abhi add nahi kar sakta, kyunki sab kitchens band hain.') + openAt(await shutUntil());
      } else {
        next.message = edited ? pick('Your order has changed, but I couldn\'t show you the total. Say “checkout” to see it.', 'Order badal gaya hai, par total nahi dikha saka. Dekhne ke liye “checkout” bolein.')
          : error instanceof Problem && refusal(error.code, hi) || pick("Something went wrong, and I haven't done that. Please try again.", 'Kuch gadbad ho gayi, yeh nahi hua. Dobara try karein.');
      }
    }
    if (away && earlier) next.message = pick(`I couldn't get to “${text}”. Please ask me that again.`, `“${text}” abhi nahi ho paya. Woh dobara bolein.`);
    else if (away) next.message = next.away = cannotChat;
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
      if (lets) next.message = `${whatStays(lets)} ${next.message}`.trim();
      if (hadPrice) next.message = (Number.isFinite(saved) ? pick(`Okay, any price up to your saved cap of ${rupees(saved)}. `, `Theek hai, aapke saved cap ${rupees(saved)} tak koi bhi daam. `) : pick('Okay, no price limit any more. ', 'Theek hai, ab koi price limit nahi. ')) + next.message;
    }
    // A question about the first thing has to be answered before the next one can begin.
    const asked = !!next.pending && next.pending.kind !== 'approve';
    const itself = rest ?? '';
    // "Add one dabeli and one pav bhaji" asks for both of them. By itself, "one pav bhaji" could also be a wish to see some.
    if (rest && adds && onlyNames(rest)) rest = hi ? rest + ' add karo' : 'add ' + rest;
    if (rest && !next.writing && (asked || edited && next.pending === undefined && cart.lines.length > 0)) {
      if (asked) { next.rest = rest; next.message += pick(` After that, I'll go on with “${itself.replace(verb, '')}”.`, ` Uske baad “${itself.replace(verb, '')}” dekhta hoon.`); }
      rest = undefined;
    }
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
    if (earlier) {
      // One total at the end is enough, and it has to be the newest one.
      // Saying the same twice helps nobody.
      const newest = total && earlier.total ? earlier.says.replace(earlier.total, '').replace(/ {2,}/g, ' ').trim() : earlier.says;
      // "Yes" would now be the answer to another question.
      const before = next.pending && !('quote' in next.pending) ? newest.replace(/ (?:Say yes to place it|Order karne ke liye haan bolein)\./, '') : newest;
      next.message = (before + ' ' + (next.message.length > 12 && before.includes(next.message) ? '' : next.message)).trim();
      if (!next.pending && !edited && earlier.pending) Object.assign(next, { pending: earlier.pending, bound: earlier.bound });
    }
    const message = earlier?.raw ?? raw;
    const target = rest && placesIn(tidy(rest), 6).length && !asksFor(rest, 'add') && !asksFor(rest, 'swap') ? which(rest, seen).one?.line_id : undefined;
    const dialogue = earlier ? earlier.dialogue : previous.dialogue;
    if (!provider.off) next.dialogue = [...(dialogue ?? []).slice(-5), [redact(message, user), next.message]];
    addHistory(next, 'user', requestLabel);
    addHistory(next, 'genie', next.message);
    await save();
    const { pending: waits, bound, message: says } = next;
    return { version, ...(rest && !next.writing && !away && { rest }), earlier: { raw: message, says, edited: edited || !!earlier?.edited, ...(target && { line: target }), language: lang, dialogue, total: total && says.endsWith(total) ? total : '', table: next.choices ?? choices, ...(waits && { pending: waits, bound }) } };
  }
}
const page = 6;
/** What still holds when they let go of these. */
function without({ one, ...all }: Kept = {}, over: Over[]): Kept {
  const [every, each] = [{ ...all }, { ...one }];
  for (const limits of [every, each]) {
    if (over.includes('price')) { delete limits.max_price_inr; delete limits.under_inr; }
    if (over.includes('minutes')) delete limits.max_eta_minutes;
  }
  if (over.includes('spice')) delete every.spice;
  return present({ ...every, one: Object.keys(each).length ? each : undefined });
}
/** The same conversation without a price from this chat. The cap in My limits still counts. */
function unpriced({ filters = {}, kept }: Pick<State, 'filters' | 'kept'>) {
  const { max_price_inr: _max, under_inr: _under, ...search } = settled(filters);
  return { filters: search as SearchInput, kept: without(kept, ['price']), passing: undefined };
}
/** The words that Genie has put to "one pav bhaji", when it was a part of "add one dabeli and one pav bhaji". */
const verb = /^add (?=\S)|(?<=\S) add karo$/;
/** They ask for the price or the time, and the total has both. */
const inReview = (words: string) => topicsIn(words).some(topic => ['minutes', 'price', 'total'].includes(topic));
/** They speak of what it costs. */
const ofMoney = /₹|\b(?:price|budget|cost\w*|limit|cap|money|spend\w*|pay\w*|expensive|pricey|pais[ae]|daam|keemat|kharch\w*|mehng\w*|rupees?|rs)\b/i;
/** "Jo sabse sasta ho wahi": the one that is most of something, and no wish for others like it. */
const picksOneOf = (words: string) => {
  const terms = termsIn(words);
  // "The one that gets here first" is one of them as well. "The cheapest first" is an order for the list.
  const one = /\b(?:the|that) one\b|\b(?:whichever|whatever|jo|wahi|wal[aei]|waal[aei])\b/i.test(words);
  return (one || terms.length > 0) && terms.every(term => term.sort) && !/\b(?:something|anything|some|any|kuch|koi|other|others|another|else|show|find|search|dikha\w*|dhoond\w*|ones|dishes|options)\b/i.test(words) && (one || !/\b(?:first|pehle)\b/i.test(words));
};
/** "One pav bhaji": a dish, and nothing about what to do with it. */
const onlyNames = (words: string) => termsIn(words).some(term => term.meaning?.is === 'name' && term.wants !== false) && !asks.test(tidy(words)) &&
  !(['add', 'remove', 'swap', 'set', 'more', 'less', 'empty', 'cancel'] as const).some(kind => asksFor(words, kind)) && !/\b(?:show|find|see|look|search|something|anything|dikha\w*|dekh\w*|dhoond\w*|kuch|koi|under|below|cheaper|without|no|not|nahi|tell|how|what|kya)\b/i.test(words);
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
const forAll = /\b(?:(?:i|we)(?:'ve| have)?(?: only| just)?(?: got| have)?(?: only| just)? (?=(?:₹|rs\.? ?|inr ?)?\d)|budget|cap|limit|total|altogether|overall|in all|whole order|for everything|everything together|spend|bill|kul|paas|poora|pura|sab mil\w*|keep (?:it|this|that|everything)|stay\w*|(?:my|the|this|mera) order (?:under|below|within|up to|at most|max))\b/i;
/** Something that should stay as it is. */
/** They ask about more than one dish, or look for any that fits. */
/** "How much do I pay?" asks for the total. "How do I pay?" doesn't. */
const whatToPay = /\b(?:how much|what|kitn\w*)\b.*\b(?:pay|owe|dena|dene)\b(?!.*\b(?:with|by|card|cash|upi)\b)/;
/** "What did I order last time?" is a question. "What I ordered last time, but two of it" is an order. */
const asksOfBefore = /[?？]|^(?:(?:and|so|ok|hey|genie)[, ]+)*(?:what (?:did|was|is|were|are)|where|when|how|which|who|did|do|was|were|is|are|has|have|tell me|show|kya|kab|kahan|kidhar|kitn\w*)\b/;
/** "Can it be here in 40 minutes?", "40 minute mein aa jayega?" */
const willItCome = /\b(?:can|could|will|would|do|does)\b.*\b(?:here|reach|arrive|come|deliver(?:ed)?|get (?:it|them|this|that|one|these|here|to me)|have (?:it|them|this|that|one)|make it)\b|\b(?:aa|pahunch|mil|ho) ?(?:jay?e?g[aie]|jayenge|sakt[aie]|payeg[aie])\b|\baaye?g[aie]\b|\bmileg[aie]\b/;
const ofMany = /\b(?:any\w*|some\w*|all|both|each|which|what|every\w*|kuch|koi|sab|dono|kaun ?s[aei])\b/;
/** What a message is about that has to do with an order, and not only with food. */
const ofTwiggy = /\b(?:orders?|ordered|rider|driver|delivery|deliver\w*|kitchens?|restaurants?|bill|invoice|receipt|address|parcel|packet|pack\w*|payment|pay|coupon|account|twiggy|app|bell|gate|door|chef|cook)\b/;
/** Whether a dish is named in full. */
const namesIt = (text: string, name: string) => ` ${plainWords(tidy(text))} `.includes(` ${plainWords(kindOf(name))} `);
/**
 * Whether their words fit the dish that a model has picked. When they fit others as well, they have to say more than the name that
 * these share: a price, a time, a place or its kitchen.
 */
function fitsIt(wish: string, pick: Choice, others: Choice[]): boolean {
  const words = plainWords(tidy(wish)).split(' ');
  const own = plainWords(`${pick.dish_name} ${pick.restaurant_name}`).split(' ');
  const numbers = (tidy(wish).match(/\d+/g) ?? []).map(Number);
  const amount = numbers.some(n => n > 5 && [pick.total_inr, pick.eta_minutes].includes(n));
  const shared = words.some(word => word.length > 2 && (own.includes(word) || own.includes(word.replace(/s$/, ''))));
  if (!others.length) return shared || amount;
  if (!others.some(other => other.dish_id === pick.dish_id)) return false;
  return amount || kitchensIn(wish).some(name => sameKitchen(pick.restaurant_name, name)) || unread(wish).length > 0 || /\b(?:first|before|sooner|earlier|pehle|jaldi|jo|which|whichever|that|closer|nearer|wal[aei])\b/.test(tidy(wish));
}
/** Whether a price, a time, "the milder one" or a place in their words fits this dish, and none of the others that go by the same name. */
function singledOut(wish: string, pick: Choice, others: Choice[]): boolean {
  const numbers = (tidy(wish).replace(/(?<=\d),(?=\d)/g, '').match(/\d+/g) ?? []).map(Number).filter(n => n > 5);
  const of = (dish: Choice) => numbers.some(n => [dish.total_inr, dish.eta_minutes].includes(n));
  return (of(pick) && !others.some(of)) || termsIn(wish).some(term => !!term.sort || (term.wants !== false && has(pick, term.meaning!) && others.some(other => !has(other, term.meaning!))));
}
/** What the search says when no kitchen in the city is open. */
const allShut = /^Every kitchen in |\bsab kitchens? (?:abhi )?band\b/;
/** They haven't picked a dish yet. */
const anyDish = /\b(?:something|anything|some|any|kuch|koi)\b/i;
/** Words that could be about an order that is on its way. The model then hears which ones there are. */
const aboutOrders = /\b(?:my|mera|meri|mere|till|until|orders?|ordered|deliver\w*|track\w*|cancel\w*|arriv\w*|status|late|rider|driver|where|when|kahan|kab|pahunch\w*|radd|placed|coming|cooking|ready)\b/i;
/** They hold back, or ask Genie to. */
const notYet = /\b(?:do not|don['’]?t|not|never|mat|nahi|nahin)\b[^,.;]*\b(?:place|order|confirm|buy|submit|check ?out|karo|karna)\b|\border (?:mat|nahi|nahin)\b/i;
/** The limit that is in the way, for each refusal that they can let go of. */
const limitOf: Partial<Record<string, Over>> = { BUDGET_EXCEEDED: 'price', ETA_EXCEEDED: 'minutes', SPICE_CONFLICT: 'spice', OVER_LIMIT: 'price' };
/** What the customer has to hear, although there is no text of its own for it in the list of refusals. */
const said = [...Object.keys(limitOf), 'STALE_TURN', 'EXTRA_CONFIRMATION_REQUIRED', 'CONTEXT_LIMIT', 'GENIE_DAILY', 'GENIE_BUSY'];
/** A model's answer that is worth one more try. */
const worthAnother = ['KNOWN', 'INVALID_ARGUMENTS', 'UNKNOWN_ACTION', 'INVALID_CALL', 'INVALID_JSON', 'NOT_A_CHANGE', 'REQUEST_LIMIT'];
