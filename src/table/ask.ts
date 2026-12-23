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
import { actionPolicy } from '../genie/actions.ts';
import { attempts } from '../genie/allowance.ts';
import type { Hooks } from '../genie/client.ts';
import { Controller } from '../genie/controller.ts';
import { binding, current, parseIntent } from '../genie/intent.ts';
import { disabled, type Provider } from '../genie/provider.ts';
import { stale, type Conversations, type Session, type State } from '../genie/store.ts';
import { lockProfile } from '../identity.ts';
import { id, normalizeAllergens, type Principal } from '../profile.ts';
import { facts, lay } from './lay.ts';
import { active, fromArgs, limits, orders, searchArgs, standing, talk, topic, type Limits, type Topic } from './shapes.ts';

/** Words that someone typed, and what is on their table while they say them. */
export const question = z.strictObject({
  text: z.string().trim().min(1).max(600),
  /** The newest version of the conversation this page knows. */
  seen: z.int().nonnegative(),
  /** Asked from the opening. What was asked before no longer counts, except for the allergies. */
  fresh: z.boolean(),
  limits, topic, kitchen: id.nullable(),
  /** The dishes they can see, in order, so that "the first one" means the same to both. */
  shown: z.array(id).max(6),
});
export type Question = z.infer<typeof question>;
export type Failure = 'off' | 'used-up' | 'paused' | 'silent';
type Send = (name: string, data: object) => void;
type Step = { tool: ToolName; ok: boolean };
type Meant = { fresh: boolean; more: boolean; labels: boolean };

// Puts the table into Genie's conversation. People also change limits, dishes and the bill by hand, and Genie has to
// answer about what they see now. A question that Genie asked before any such change can no longer be answered with "yes".
function onTheTable(state: State, version: number, input: Question, cart: Cart, live: string[], rows: Row[], user: Principal, now: Date) {
  const { limits, topic, kitchen, shown, fresh } = input;
  const known = version === input.seen;
  const told = state.filters?.exclude_allergens ?? [];
  // Another window may have told Genie about an allergy that this one hasn't heard of.
  const avoid = normalizeAllergens(known ? limits.avoid : [...limits.avoid, ...told]);
  const before = fromArgs(state.filters ?? {}, state.parts);
  const asked = (l: Limits) => ({ ...l, diet: l.diet === 'eggetarian' ? 'any' : l.diet, avoid: normalizeAllergens(l.avoid) });
  const same = known && !fresh && current(state, cart) && isDeepStrictEqual(asked(before.limits), asked(limits)) &&
    isDeepStrictEqual(before.topic, topic) && (state.filters?.restaurant_id ?? null) === kitchen;
  // The table can't show two dishes as one choice, so Genie's own list stands until something changes.
  const sets = same && state.choices?.some(choice => choice.items);
  // Genie would look for something that is sweet and spicy. The table has one taste at a time, so the new one replaces the old.
  const { taste } = fromArgs(parseIntent(input.text, { ...state, filters: {}, parts: undefined }).filters).limits;
  const other = taste && limits.taste && taste !== limits.taste;
  const next: State = {
    history: state.history, orders: live, bound: binding(cart), busy: false,
    filters: searchArgs({ ...limits, avoid, ...(other && { taste: null }) }, other ? { ...topic, min_spice: undefined } : topic, kitchen ?? undefined),
    parts: topic.parts,
    choices: sets ? state.choices : shown.flatMap(dish => rows.filter(({ d }) => d.id === dish).map(row => facts(row, user, now, topic.quantity))),
    ...(same && { pending: state.pending, nextOffset: state.nextOffset, unresolvedRestaurant: state.unresolvedRestaurant }),
  };
  return next;
}

export class Table {
  private commerce: Commerce;
  private store: Conversations;
  private provider: Provider;
  private hooks?: Hooks;
  constructor(commerce: Commerce, store: Conversations, provider: Provider, hooks?: Hooks) {
    this.commerce = commerce;
    this.store = store;
    this.provider = provider;
    this.hooks = hooks;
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

  /** Stops Genie, and says what the order and the orders look like now. */
  async stop(session: Session, user: Principal, port: number) {
    const { state } = await this.store.read(session.owner);
    if (state.busy || state.writing) {
      await this.settle(session, user, port, async ({ approved: _yes, saveLabels: _labels, ...rest }) => ({ ...rest, busy: false }));
    }
    const { state: now, version } = await this.store.read(session.owner);
    return this.read(async db => ({ ...await standing(db, this.commerce.clock, session.owner), talk: talk(now, version) }));
  }

  private why(error: unknown): Failure {
    if (this.provider === disabled) return 'off';
    if (!(error instanceof Problem && error.message === 'Pilot allowance unavailable.')) return 'silent';
    try {
      return attempts().some(entry => (entry.retryAt ?? 0) > Date.now()) ? 'paused' : 'used-up';
    } catch {
      return 'used-up';
    }
  }

  async ask(session: Session, user: Principal, port: number, input: Question, send: Send, closed: AbortSignal) {
    const { owner } = session;
    const { clock } = this.commerce;
    const steps: Step[] = [];
    let failure: Failure | undefined;
    let replied = false;
    let before!: Cart;
    let known: string[] = [];
    let meant!: Meant;
    const version = await this.settle(session, user, port, (state, version) => this.read(async db => {
      const shopper = await lockProfile(db, owner);
      before = (await evaluate(db, clock, shopper, await readBasket(db, owner))).cart;
      const now = await clock(db);
      // Genie counts the last order in this list as the latest one.
      const recent = (await orders(db, clock, owner)).reverse();
      const live = recent.filter(active);
      known = recent.map(order => order.id);
      const next = onTheTable(state, version, input, before, (live.length ? live : recent.slice(-1)).map(order => order.id),
        input.shown.length ? await cityDishes(db, shopper.city) : [], shopper, now);
      // Read with Genie's own rules, so that both agree on what was meant.
      const { fresh, more } = parseIntent(input.text, next);
      meant = { fresh, more, labels: actionPolicy(input.text, next).labelQuestion };
      return next;
    }));
    if (closed.aborted) return;

    // If they leave or ask something else, this turn must not go on without them.
    let begun!: () => void;
    const started = new Promise<void>(resolve => { begun = resolve; });
    const retire = () => void started.then(() => this.retire(owner, version + 1)).catch(() => {});
    closed.addEventListener('abort', retire, { once: true });
    const provider: Provider = { ...this.provider, propose: async (request, scenario) => {
      send('step', { tool: null });
      try {
        return await this.provider.propose(request, scenario);
      } catch (error) {
        failure = this.why(error);
        throw error;
      }
    } };
    const genie = new Controller(this.store, provider, this.hooks);
    try {
      await genie.turn(session, port, user, { version, id: randomUUID(), text: input.text }, (tool, status) => {
        begun();
        if (status === 'working') {
          steps.push({ tool, ok: false });
          send('step', { tool });
        } else if (status === 'done') steps.at(-1)!.ok = true;
      }, { basket() {}, reply() { replied = true; } });
    } catch (error) {
      // Once the reply has been saved, only the summary for the old screens can still fail. Nothing here needs it.
      if (!replied) throw error;
    } finally {
      begun();
      closed.removeEventListener('abort', retire);
    }
    const { state, version: now } = await this.store.read(owner);
    if (now !== version + 1) throw stale();
    return this.answer(owner, input, { state, version: now, steps, failure, before, known, meant });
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
    state: State; version: number; steps: Step[]; failure?: Failure; before: Cart; known: string[]; meant: Meant;
  }) {
    const { state, version, steps, before, known, meant } = turn;
    const { clock } = this.commerce;
    const words = state.message ?? '';
    const did = (tool: ToolName) => steps.some(step => step.ok && step.tool === tool);
    return this.read(async db => {
      const now = await standing(db, clock, owner);
      const user = await lockProfile(db, owner);
      const live = now.orders.filter(active);
      const changed = now.cart.id !== before.cart_id || now.cart.revision !== before.revision;
      const kitchen = state.filters?.restaurant_id ?? null;
      const found = !meant.labels && !state.unresolvedRestaurant &&
        (did('search_restaurants') || meant.fresh || (kitchen !== null && kitchen !== input.kitchen));
      // A model that never answered didn't search either. Then only a new allergy counts from what they said.
      const failure = changed || found ? null : turn.failure ??
        (words.startsWith('The model did not respond safely.') ? 'silent' as const : null);
      const asked = failure ? input : { ...fromArgs(state.filters ?? {}, state.parts), kitchen };
      const limits: Limits = { ...asked.limits, avoid: state.filters?.exclude_allergens ?? [],
        // Genie has no word for this one, so it stays the way they set it on the table.
        diet: asked.limits.diet === 'any' && input.limits.diet === 'eggetarian' ? 'eggetarian' : asked.limits.diet };
      const lead = did('place_order') ? 'tracking' as const
        : changed || did('preview_order') || steps.some(step => step.tool === 'place_order') ? 'bill' as const
        : found ? 'results' as const
        : steps.at(-1)?.tool === 'track_order' && live.length ? 'tracking' as const : null;
      const named = live.filter(order => words.includes('#' + order.id.slice(0, 8)));
      const order = state.pending?.kind === 'cancel' ? state.pending.order
        : (now.orders.find(order => !known.includes(order.id)) ?? (named.length === 1 ? named[0] : live[0]))?.id;
      return {
        ...now, talk: talk(state, version), says: words, sets: sets(state), steps, failure, lead,
        order: lead === 'tracking' ? order ?? null : null, limits, topic: asked.topic, kitchen: asked.kitchen,
        table: lead === 'results' ? await this.table(db, user, input, state, limits, asked.topic, meant.more) : null,
      };
    });
  }

  private async table(db: PoolClient, user: Principal, input: Question, state: State, limits: Limits, topic: Topic, more: boolean) {
    const words = state.message ?? '';
    const offered = [...new Set((state.choices ?? []).flatMap(choice => (choice.items ?? [choice]).map(dish => dish.dish_id)))];
    // When nothing fits, Genie names the closest dish. It belongs on the table, in front.
    const named = offered.length ? undefined
      : namedIn(words, await cityDishes(db, user.city), user, await this.commerce.clock(db), topic.quantity);
    const skip = more ? input.shown : [];
    const first = named ? [named] : offered.filter(dish => !skip.includes(dish));
    const laid = await lay(db, this.commerce.clock, user, { limits, topic, kitchen: state.filters?.restaurant_id, first, skip });
    return { ...laid, named: named ?? null };
  }
}

/**
 * The dish that Genie names in its words. A kitchen can have several dishes of the same name, so the price and the minutes
 * that Genie gives count as well. A longer name can end in a shorter one, so the longest wins.
 */
function namedIn(words: string, rows: Row[], user: Principal, now: Date, quantity?: number) {
  const about = rows.filter(({ r, d }) => words.includes(`${d.name} from ${r.name} at `)).map(row => facts(row, user, now, quantity));
  const told = (d: (typeof about)[number]) =>
    [` at ₹${d.total_inr.toLocaleString('en-IN')} in `, ` in ${d.eta_minutes} min`].filter(part => words.includes(part)).length;
  return about.sort((a, b) => told(b) - told(a) || b.dish_name.length - a.dish_name.length)[0]?.dish_id;
}

// Two or three dishes offered together, such as "2 × Masala Dosa + 1 × Gulab Jamun".
const sets = (state: State) => (state.choices ?? []).filter(choice => choice.items).map(choice => ({
  name: choice.dish_name, kitchen: choice.restaurant_name, total: choice.total_inr, minutes: choice.eta_minutes,
}));
export type Answer = NonNullable<Awaited<ReturnType<Table['ask']>>>;
