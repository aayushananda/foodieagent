import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { isDeepStrictEqual } from 'node:util';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { cityDishes, type Row } from '../browse.ts';
import { evaluate, readBasket } from '../cart.ts';
import type { Commerce } from '../commerce.ts';
import type { Cart, ToolName } from '../contract.ts';
import { transaction } from '../db.ts';
import { Problem } from '../errors.ts';
import type { Hooks } from '../genie/client.ts';
import { Controller } from '../genie/controller.ts';
import { held } from '../genie/finding.ts';
import { binding, current } from '../genie/intent.ts';
import { measureTurn, progressSent } from '../genie/metrics.ts';
import { disabled, type Provider } from '../genie/provider.ts';
import { Conversations, stale, type Kept, type Session, type State } from '../genie/store.ts';
import { lockProfile } from '../identity.ts';
import { id, normalizeAllergens, type Principal } from '../profile.ts';
import { facts, lay } from './lay.ts';
import { present, searchArgs, spicy } from '../wants.ts';
import { active, fromState, limits, orders, standing, talk, topic, type Limits, type Topic } from './shapes.ts';

/** Words that someone typed, and what is on their table while they say them. */
export const question = z.strictObject({
  text: z.string().trim().min(1).max(600),
  /** The newest version of the conversation this page knows. */
  seen: z.int().nonnegative(),
  /** Asked from the opening. What was asked before no longer counts, except for the allergies. */
  fresh: z.boolean(),
  limits, topic, kitchen: id.nullable(),
  /** The dishes on the table in screen order, so that "the first one" means the same to both. */
  screenDishIds: z.array(id).max(6),
  /** The dish whose page is open. "It" is that one. */
  openDishId: id.optional(),
});
export type Question = z.infer<typeof question>;
export type Failure = 'off' | 'used-up' | 'paused' | 'silent';
type Send = (name: string, data: object) => void;
type Constraint = NonNullable<State['filters']>['exclude_allergens'];
type Step = {
  tool: ToolName; ok: boolean;
  /** Genie only looked something up, such as a label or the opening hours. That never brings other dishes. */
  lookup?: true;
};
/** Hears when Genie's model starts to think, and what came of it. */
type Thoughts = { began: () => void; failed: (error: unknown) => void };

// The permission for each search says whether Genie only looks something up. It asks for that right before it starts.
class Watched extends Conversations {
  lookup = false;
  override permit(...call: Parameters<Conversations['permit']>) {
    this.lookup = !!call[4].catalog;
    return super.permit(...call);
  }
}

/**
 * What holds for whatever they ask next. The page shows all of it, and they can change it there, so the page is right. Genie knows
 * some of it better, such as "under 300" for a price of 299, and that stays for as long as nobody has moved it.
 */
function byHand(kept: Kept, before: ReturnType<typeof fromState>, { limits: { price, minutes, taste, diet }, topic, fresh }: Pick<Question, 'limits' | 'topic' | 'fresh'>): Pick<State, 'kept' | 'passing'> & { still: boolean } {
  const [was, now] = [before.topic.ranges ?? {}, topic.ranges ?? {}];
  const same = (name: keyof typeof was) => !fresh && isDeepStrictEqual(was[name], now[name]);
  const money = present({ max_price_inr: kept.max_price_inr, under_inr: kept.under_inr });
  const numbers = same('total_inr') && same('eta_minutes');
  return {
    still: numbers,
    kept: present({
      ...(price === null ? {} : !fresh && price === before.limits.price && Object.keys(money).length ? money : { max_price_inr: price }), max_eta_minutes: minutes ?? undefined,
      veg_only: diet === 'vegetarian', jain_only: diet === 'jain', eggs: diet === 'eggetarian', loose: !fresh && diet === before.limits.diet && ['vegetarian', 'jain'].includes(diet) ? kept.loose : undefined,
      ...(taste === before.limits.taste && same('spice_level') ? { spice: kept.spice, met: kept.met } : { spice: taste === 'spicy' ? { at_least: spicy } : now.spice_level }),
      one: numbers ? kept.one : undefined,
    }),
  };
}

// Puts the table into Genie's conversation. People also change limits, dishes and the bill by hand, and Genie has to
// answer about what they see now. A question that Genie asked before any such change can no longer be answered with "yes".
function onTheTable(state: State, version: number, input: Question, cart: Cart, live: string[], rows: Row[], user: Principal, now: Date) {
  const { limits, topic, kitchen, screenDishIds, fresh } = input;
  const known = version === input.seen;
  const told = state.filters?.exclude_allergens ?? [];
  // Another window may have told Genie about an allergy that this one hasn't heard of.
  const avoid = normalizeAllergens(known ? limits.avoid : [...limits.avoid, ...told]);
  const before = fromState(state);
  const asked = (l: Limits) => ({ ...l, avoid: normalizeAllergens(l.avoid) });
  const same = known && !fresh && current(state, cart) && isDeepStrictEqual(asked(before.limits), asked(limits)) &&
    isDeepStrictEqual(before.topic, topic) && (state.filters?.restaurant_id ?? null) === kitchen;
  // The table can't show two dishes as one choice, so Genie's own list stands until something changes.
  const sets = same && state.choices?.some(choice => choice.items);
  const { kept = {}, still } = byHand(state.kept ?? {}, before, input);
  // Whatever holds has a place of its own, and goes back into the search from there.
  const { spice_level: _spice, ...ranges } = topic.ranges ?? {};
  const own = searchArgs({ price: null, minutes: null, diet: 'any', taste: limits.taste === 'sweet' ? 'sweet' : null, avoid }, { ...topic, ranges: Object.keys(ranges).length ? ranges : undefined }, kitchen ?? undefined);
  const next: State = {
    history: state.history, orders: live, bound: binding(cart), busy: false, language: state.language, eggOnly: limits.diet === 'eggetarian', allergic: state.allergic, unnamed: state.unnamed,
    ...(!fresh && { dialogue: state.dialogue, focus: state.focus, asked: state.asked, silent: state.silent,
      // With an order that was placed by hand since, the next one is a new one.
      wondered: live.every(id => state.orders?.includes(id)) ? state.wondered : undefined }), kept, ...(still && { passing: state.passing }),
    kitchen: rows.find(({ r }) => r.id === kitchen)?.r.name ?? (kitchen && kitchen === state.filters?.restaurant_id ? state.kitchen : undefined),
    filters: held(own, kept, avoid, topic.parts), parts: topic.parts,
    choices: sets ? state.choices : screenDishIds.flatMap(dish => rows.filter(({ d }) => d.id === dish).map(row => facts(row, user, now, topic.quantity))),
    // The question goes along with Genie's own words. Without them nobody could tell what a "yes" is to.
    ...(same && { pending: state.pending, message: state.message, nextOffset: state.nextOffset, rest: state.rest, beside: state.beside, swap: state.swap }),
  };
  return next;
}

export class Table {
  private commerce: Commerce;
  private store: Conversations;
  private provider: Provider;
  private hooks?: Hooks;
  private thoughts = new AsyncLocalStorage<Thoughts>();
  /** One object for all questions, because Genie shares its spare attempts between them. */
  private heard: Provider;
  constructor(commerce: Commerce, store: Conversations, provider: Provider, hooks?: Hooks) {
    this.commerce = commerce;
    this.store = store;
    this.provider = provider;
    this.hooks = hooks;
    const { thoughts } = this;
    this.heard = { ...provider, async propose(...request) {
      const turn = thoughts.getStore();
      turn?.began();
      try {
        return await provider.propose(...request);
      } catch (error) {
        turn?.failed(error);
        throw error;
      }
    } };
  }
  private read<T>(work: (db: PoolClient) => Promise<T>) { return transaction(this.commerce.db, work); }

  // Ends whatever Genie is still doing. A change it has already begun is always allowed to finish first.
  private async settle(session: Session, user: Principal, port: number, next: (state: State, version: number) => Promise<State>) {
    for (let tries = 0; tries < 80; tries++) {
      const { state, version, abandoned } = await this.store.read(session.owner);
      if (!state.writing) {
        try {
          return await this.store.begin(session.owner, version, randomUUID(), await next(state, version));
        } catch (error) {
          if (!(error instanceof Problem && error.code === 'STALE_TURN')) throw error;
        }
      } else if (!state.busy || abandoned) {
        // It was cut off halfway. Genie's own recovery looks for a receipt and never repeats the action.
        await new Controller(this.store, this.provider, this.hooks).snapshot(session, port, user);
      }
      await delay(150);
    }
    throw stale();
  }

  /**
   * They have added or taken away by hand what is left out in this chat. Genie has to know, or a reload would bring the old list
   * back. Nothing is saved in their account. A question that Genie asked before this can no longer be answered with "yes".
   */
  async leaveOut(session: Session, user: Principal, port: number, { avoid, seen }: { avoid: string[]; seen: number }) {
    const version = await this.settle(session, user, port, async ({ approved: _yes, saveLabels: _labels, pending: _asked, ...state }, version) => {
      // Another window may have told Genie about an allergy that this one hasn't heard of.
      const labels = normalizeAllergens(version === seen ? avoid : [...avoid, ...state.filters?.exclude_allergens ?? []]);
      return { ...state, busy: false, filters: present({ ...state.filters, exclude_allergens: labels.length ? labels as Constraint : undefined }) };
    });
    const { state } = await this.store.read(session.owner);
    return talk(state, version);
  }

  /** Stops Genie, and says what the order and the orders look like now. */
  async stop(session: Session, user: Principal, port: number) {
    const { state } = await this.store.read(session.owner);
    if (state.busy || state.writing) {
      await this.settle(session, user, port, async ({ approved: _yes, saveLabels: _labels, ...rest }) => ({ ...rest, busy: false }));
    }
    const { state: now, version } = await this.store.read(session.owner);
    return this.read(async db => ({ ...await standing(db, this.commerce.clock, session.owner), talk: talk(now, version) }));
  }

  private why(error: unknown): Failure | undefined {
    const code = error instanceof Problem ? error.code : 'PROVIDER_UNAVAILABLE';
    if (code === 'GENIE_DAILY') return 'used-up';
    if (code === 'GENIE_BUSY') return 'paused';
    // An answer that makes no sense isn't silence. Genie tries once more, and then asks what they mean.
    return code === 'PROVIDER_UNAVAILABLE' ? 'silent' : undefined;
  }

  async ask(session: Session, user: Principal, port: number, input: Question, send: Send, closed: AbortSignal) {
    const { owner } = session;
    const { clock } = this.commerce;
    const steps: Step[] = [];
    let failure: Failure | undefined;
    let replied = false;
    let before!: Cart;
    let known: string[] = [];
    let screen: { screenDishIds?: string[]; openDishId?: string } = {};
    const version = await this.settle(session, user, port, (state, version) => this.read(async db => {
      const shopper = await lockProfile(db, owner);
      before = (await evaluate(db, clock, shopper, await readBasket(db, owner))).cart;
      const now = await clock(db);
      // Genie counts the last order in this list as the latest one.
      const recent = (await orders(db, clock, owner)).reverse();
      const live = recent.filter(active);
      known = recent.map(order => order.id);
      const next = onTheTable(state, version, input, before, (live.length ? live : recent.slice(-1)).map(order => order.id),
        input.screenDishIds.length ? await cityDishes(db, shopper.city) : [], shopper, now);
      // Genie hears what is on the table in screen order, unless it has put sets of dishes there itself.
      const seen = (next.choices ?? []).filter(choice => !choice.items).map(choice => choice.dish_id);
      screen = seen.length === next.choices?.length ? { screenDishIds: seen, ...(input.openDishId && seen.includes(input.openDishId) && { openDishId: input.openDishId }) } : {};
      return next;
    }));
    if (closed.aborted) return;

    // If they leave or ask something else, this turn must not go on without them.
    let begun!: () => void;
    const started = new Promise<void>(resolve => { begun = resolve; });
    // A message that asks for several things takes a step for each of them.
    let own = version + 1;
    const retire = () => void started.then(() => this.retire(owner, own)).catch(() => {});
    closed.addEventListener('abort', retire, { once: true });
    const thoughts: Thoughts = {
      began() { failure = undefined; send('step', { tool: null }); },
      failed: error => { failure = this.why(error); },
    };
    const store = new Watched(this.commerce.db);
    const genie = new Controller(store, this.heard, this.hooks);
    const event = { version, id: randomUUID(), text: input.text, ...screen, ...(input.fresh && { opening: true as const }) };
    try {
      await this.thoughts.run(thoughts, () => measureTurn(() => genie.turn(session, port, user, event, (tool, status) => {
        begun();
        if (!closed.aborted) progressSent();
        if (status === 'working') {
          // Genie reads a menu to check a price or a label. The dishes for the table always come from a search.
          const lookup = tool === 'get_menu' || (tool === 'search_restaurants' && store.lookup);
          steps.push({ tool, ok: false, ...(lookup && { lookup }) });
          send('step', { tool, ...(lookup && { lookup }) });
        } else if (status === 'done') steps.at(-1)!.ok = true;
      }, { basket() {}, reply() { replied = true; }, gone: () => closed.aborted, begun: step => { own = step; if (closed.aborted) retire(); } })));
    } catch (error) {
      // Once the reply has been saved, only the summary for the old screens can still fail. Nothing here needs it.
      if (!replied) throw error;
    } finally {
      begun();
      closed.removeEventListener('abort', retire);
    }
    const { state, version: now } = await this.store.read(owner);
    if (now !== own) throw stale();
    // Without a model, Genie says so by itself whenever words are left that only a model could read.
    if (state.away && this.provider === disabled) failure = 'off';
    return this.answer(owner, input, { state, version: now, steps, failure: state.away ? failure : undefined, before, known });
  }

  private async retire(owner: string, own: number) {
    for (let tries = 0; tries < 80; tries++) {
      const { state, version } = await this.store.read(owner);
      if (version !== own || !state.busy) return;
      if (!state.writing) {
        const { approved: _yes, saveLabels: _labels, ...rest } = state;
        await this.store.begin(owner, own, randomUUID(), { ...rest, busy: false }).catch(() => {});
      } else await delay(150);
    }
  }

  private async answer(owner: string, input: Question, turn: {
    state: State; version: number; steps: Step[]; failure?: Failure; before: Cart; known: string[];
  }) {
    const { state, version, steps, before, known } = turn;
    const searched = steps.some(step => step.ok && step.tool === 'search_restaurants' && !step.lookup);
    const { turned, pending } = state;
    const { clock } = this.commerce;
    const words = state.message ?? '';
    const did = (tool: ToolName) => steps.some(step => step.ok && step.tool === tool);
    return this.read(async db => {
      const now = await standing(db, clock, owner);
      const user = await lockProfile(db, owner);
      const live = now.orders.filter(active);
      // The dish on the bill that makes way for one of these.
      const swap = state.swap && (await readBasket(db, owner)).lines.find(line => line.line_id === state.swap)?.dish_id;
      const changed = now.cart.id !== before.cart_id || now.cart.revision !== before.revision;
      const kitchen = state.filters?.restaurant_id ?? null;
      // A question leaves the dishes as they are. Only a search, a fresh start or another kitchen brings new ones.
      // When nothing was done, the same dishes stay as well, even if Genie had to look for the one they asked for.
      const found = turned !== 'stays' && (searched || turned === 'fresh') || (kitchen !== null && kitchen !== input.kitchen);
      const failure = changed ? null : turn.failure ?? null;
      // Without them nothing was understood, so only a new allergy counts from what they said.
      const asked = failure && !found ? input : { ...fromState(state), kitchen };
      const limits: Limits = { ...asked.limits, avoid: state.filters?.exclude_allergens ?? [] };
      // "Add it, and show me sweets": what they asked for last is what they want to see.
      const last = (...tools: ToolName[]) => steps.findLastIndex(step => step.ok && !step.lookup && tools.includes(step.tool));
      const lead = did('place_order') ? 'tracking' as const
        : searched && turned !== 'stays' && last('search_restaurants') > last('add_to_cart', 'preview_order') && last('add_to_cart') >= 0 ? 'results' as const
        : changed || did('preview_order') || steps.some(step => step.tool === 'place_order') ? 'bill' as const
        : found ? 'results' as const
        : turned === 'orders' && live.length ? 'tracking' as const : null;
      const named = live.filter(order => order.lines.every(line => words.includes(line.dish.name)));
      // What Genie asks can be answered with a button.
      const asks = pending?.kind === 'either' ? pending.options.map(option => option.label) : pending?.kind === 'which' ? pending.orders.map(order => order.label)
        : pending?.kind === 'change' ? pending.among?.map(({ label }) => label) ?? [] : pending?.kind === 'clarify' ? pending.labels ?? []
        // What they asked for in this chat can make way, and the cap in My limits can't.
        : pending?.kind === 'cheaper' ? [...(pending.anyway ? [pending.anyway.length ? 'Add anyway' : 'Keep it anyway'] : []), pending.over?.some(limit => limit !== 'price') ? 'Show what fits' : 'Show cheaper ones']
        : pending?.kind === 'widen' && pending.spice ? ['Any spice is fine'] : [];
      // "Shall I add it anyway?" is about this dish. Whoever can't see it has to hear what it costs by itself.
      const [one] = pending?.kind === 'cheaper' && pending.anyway?.length === 1 ? pending.anyway : [];
      const line = one?.line && !one.dish ? (await readBasket(db, owner)).lines.find(({ line_id }) => line_id === one.line)?.dish_id : undefined;
      const dear = one?.dish && !one.dish.items ? { name: one.dish.dish_name, price: one.dish.price_inr } : now.cart.lines.find(({ dish }) => dish.id === line)?.dish;
      const order = pending?.kind === 'cancel' ? pending.order
        : (now.orders.find(order => !known.includes(order.id)) ?? (named.length === 1 ? named[0] : live[0]))?.id;
      return {
        ...now, talk: talk(state, version), says: words, asks, ...(dear && { dear: { name: dear.name, price: dear.price } }), swap: swap || null, sets: sets(state), steps, failure, lead,
        order: lead === 'tracking' ? order ?? null : null, limits, topic: asked.topic, kitchen: asked.kitchen,
        // Genie wants to know whether to cancel this order. Its page then asks the same, with its own two buttons.
        sure: lead === 'tracking' && pending?.kind === 'cancel',
        table: lead === 'results' ? await this.table(db, user, input, state, limits, asked.topic, turned === 'more') : null,
      };
    });
  }

  private async table(db: PoolClient, user: Principal, input: Question, state: State, limits: Limits, topic: Topic, more: boolean) {
    const offered = [...new Set((state.choices ?? []).flatMap(choice => (choice.items ?? [choice]).map(dish => dish.dish_id)))];
    const skip = more ? input.screenDishIds : [];
    return lay(db, this.commerce.clock, user, { limits, topic, kitchen: state.filters?.restaurant_id, first: offered.filter(dish => !skip.includes(dish)), skip,
      hi: state.language === 'hinglish', beside: state.beside?.kinds, swap: state.swap, passing: state.passing });
  }
}

// Two or three dishes offered together, such as "2 × Masala Dosa + 1 × Gulab Jamun".
const sets = (state: State) => (state.choices ?? []).filter(choice => choice.items).map(choice => ({
  name: choice.dish_name, kitchen: choice.restaurant_name, total: choice.total_inr, minutes: choice.eta_minutes,
}));
export type Answer = NonNullable<Awaited<ReturnType<Table['ask']>>>;
