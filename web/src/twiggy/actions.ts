/**
 * What every press does, and when the server hears about it. Everything that waits is here: timers, queues and requests.
 * The state only changes through `reduce`. Nothing here draws, so all of it can be tested without a browser.
 */
import type { CityId, Dish, Limits, Scene } from '../table/types.ts';
import { cityOf } from '../table/data/cities.ts';
import { TOOLS, type Tool } from '../table/data/tools.ts';
import { NONE, whyNot } from '../table/lib/limits.ts';
import { clamp, list } from '../table/lib/words.ts';
import { createApi, Refusal, SignedOut, Silent, Unreachable, type Laid, type Placed, type Profile, type Topic, type Tray } from './api.ts';
import { cityNamed, closedNow, limitsTo, NO_CAP, refusal, savedTo, UNLISTED, type TableDish } from './convert.ts';
import { recall, remember, rememberFor } from './kept.ts';
import { liveOrders } from './orders.ts';
import {
  anew, begin, besideOf, deals, dishesOf, force, foundFrom, goodReview, known, outdated, reduce, sendable, shownLines, unreviewed, waiting,
  type Act, type Action, type Button, type Failed, type Found, type Notice, type Search, type State, type Wish,
} from './state.ts';
import { welcome } from './welcome.ts';

/** Looks at every dish without Genie. The screens say it with these words. */
export const EVERYTHING = 'Show everything';
/** The most of one dish in one order. */
const MOST = 20;
/** The server hears about a drag, or about plus and minus, once it has been quiet for this long. */
const DRAG = 300;
const PRESS = 400;
/** Nobody presses two different buttons this fast. It is one double press, and the dishes have moved in between. */
const TWICE = 350;
const FADE = 7000;
const AWAY = "Twiggy can't be reached right now.";
const NOTHING = `${AWAY} Nothing was ordered.`;
const NEW = { diet: 'nonveg', allergens: [], budget: NO_CAP } as const;

type Timer = ReturnType<typeof setTimeout> | undefined;
/** The next turn of the event loop. By then React has drawn what was sent before. */
const blink = () => new Promise<void>((done) => setTimeout(done, 0));
const ours = (e: unknown) => [Refusal, SignedOut, Silent, Unreachable].some((kind) => e instanceof kind);
/** A mistake in this code must not look like a bad connection. */
function mistake(e: unknown) {
  if (!ours(e)) queueMicrotask(() => { throw e; });
}

export function createTwiggy() {
  const { city, last } = recall();
  // Someone who was here before sees their own header at once. The server says soon whether they are still signed in.
  let state = begin(city ?? 'blr', last ? { ...last, address: '' } : null);
  const tellers = new Set<() => void>();
  const api = createApi((slow) => send({ type: 'slow', slow }));
  let made = 0;
  const id = () => `t${++made}`;

  function send(action: Action) {
    const old = state;
    state = reduce(old, action);
    if (state === old) return;
    for (const tell of tellers) tell();
    carryOn(old);
  }
  let here = false;
  /** What has to happen next only depends on what there is now, so this runs after every change. */
  function carryOn(old: State) {
    if (!here) return;
    push();
    review();
    if (state.scene !== old.scene || state.me !== old.me) suggesting = null;
    suggest();
    live.follow(waiting(state));
    if (state.note !== old.note) fade();
    if (state.scene !== 'results' || state.busy || !state.me) return;
    if (!state.found) void look(everything());
    // They changed a limit on another page, and come back to what was found before that.
    else if (old.scene !== 'results' && outdated(state)) refine();
  }

  // ---- the server's clock. A visitor's can be wrong.
  let ahead = 0;
  const learn = (tray: Tray) => void (ahead = Date.parse(tray.at) - Date.now());
  const serverTime = () => new Date(Date.now() + ahead).toISOString();

  /** Follows the orders while one is on its way. */
  const live = liveOrders(api, {
    // A minute of doubt, because the two clocks are only compared now and then.
    news: (orders, asked) => send({ type: 'orders', orders, ...(asked && { asked: asked + ahead - 60_000 }) }),
    failed: (error) => (error instanceof SignedOut ? signedOut() : mistake(error)),
  });

  // ---- notes
  let fading: Timer;
  function fade() {
    clearTimeout(fading);
    const { note } = state;
    // A question stays until it is answered.
    if (note?.tone === 'info' && note.button?.act.do !== 'move') fading = setTimeout(() => state.note === note && say(null), FADE);
  }
  const say = (note: Notice | null) => send({ type: 'note', note });
  const retries: Partial<Record<Failed, () => void>> = {};
  const tryAgain = (what: Failed, again: () => void): Button => {
    retries[what] = again;
    return { label: 'Try again', act: { do: 'retry', what } };
  };
  function noteFor(error: unknown): Notice {
    mistake(error);
    if (!(error instanceof Refusal)) return { text: NOTHING, tone: 'problem' };
    const { code, details } = error;
    const lines = shownLines(state);
    const o = { labels: details.conflicting_allergens, kitchen: lines[0]?.dish.kitchen, total: details.total_inr, cap: details.cap_inr, opens: details.opens_at, basket: { lines } };
    const text = refusal(code, o);
    if (code === 'RESTAURANT_CLOSED' && lines[0]) {
      api.outdate();
      send({ type: 'shut', kitchen: lines[0].dish.kitchenId, shut: text });
    }
    return { text, tone: 'problem' };
  }
  /** One press that solves what the server said about the bill. */
  function wayOut(error: unknown): Button | undefined {
    if (!(error instanceof Refusal)) return;
    const { code, details } = error;
    const dishes = shownLines(state).map((l) => l.dish);
    if (code === 'MISSING_ALLERGEN_EVIDENCE' && force(state).avoid.includes(UNLISTED)) return { label: 'That was a mistake', act: { do: 'forget', name: UNLISTED } };
    if (code === 'ETA_EXCEEDED') {
      const to = Math.ceil(Math.max(...dishes.map((d) => d.minutes)) / 5) * 5;
      return { label: `Allow ${to} minutes`, act: { do: 'loosen', kind: 'minutes', to } };
    }
    if (code !== 'ALLERGEN_CONFLICT' && code !== 'DIET_CONFLICT' && code !== 'MISSING_ALLERGEN_EVIDENCE') return;
    const { diet, avoid } = force(state);
    const bad = dishes.filter((d) => whyNot(d, { ...NONE, diet, avoid: [...avoid, ...(details.conflicting_allergens ?? [])] }));
    if (bad.length) return { label: bad.length > 1 ? 'Take them off' : 'Take it off', act: { do: 'take off', dishes: bad.map((d) => d.id) } };
  }

  // ---- who is here
  let loading: Promise<void> = Promise.resolve();
  /** What has to happen once they have signed in again. */
  let resume: (() => void) | null = null;
  /** The city they chose before signing in. It counts more than the one in their account. */
  let picked: CityId | null = null;
  async function load(name = '') {
    const { allergens, me } = await api.start();
    if (!me) {
      remember({ last: undefined });
      return send({ type: 'started', allergens, me, kept: {} });
    }
    const { key, city: home, address } = me.person;
    if ((state.me?.key ?? state.was ?? key) !== key) resume = null;
    if (name) rememberFor(key, { name });
    learn(me.cart);
    const kept = recall().people?.[key] ?? {};
    const other = picked && cityOf(picked).name !== home ? picked : undefined;
    // A bill that is still open belongs to their old city, so they are asked first.
    const moved = me.cart.lines.length ? undefined : other;
    picked = null;
    // The order matters: whatever they wanted waits for this, and starts as soon as they are signed in.
    if (moved) move(moved, cityNamed(home), address ?? '');
    send({ type: 'started', allergens, me, kept: { ...kept, city: moved } });
    remember({ last: { key, name: state.me!.name }, city: state.city });
    if (other && !moved) chooseCity(other);
  }
  /** The server doesn't know them any more. Everything stays as it is, and goes on after they have signed in. */
  function signedOut(then: (() => void) | null = null) {
    resume = then ?? resume;
    api.forget();
    send({ type: 'signed out', asked: false });
  }
  /** Opens the sign-in card again when they go on without having signed in. */
  const ensure = () => void (state.me || signedOut());
  async function submit(values: Record<string, string>) {
    if (state.login.busy) return;
    const { name = '', email = '', password = '', address = '' } = values;
    const up = state.login.mode === 'up';
    if (up && password.length < 12) return send({ type: 'login', error: 'The password needs at least 12 characters.' });
    send({ type: 'login', busy: true, error: null });
    try {
      if (up) {
        // When the answer to an earlier try got lost, the account is theirs already, and the same password opens it.
        await api.signUp({ ...NEW, allergens: [], email, password, address, city: cityOf(state.city).name }).catch(async (error: unknown) => {
          if (!(error instanceof Refusal) || error.code !== 'ACCOUNT_EXISTS') throw error;
          await api.signIn(email, password).catch(() => Promise.reject(error));
        });
      } else await api.signIn(email, password);
      await load(up ? name.trim() : '');
      const then = resume;
      resume = null;
      then?.();
    } catch (error) {
      mistake(error);
      const code = error instanceof Refusal ? error.code : '';
      const text =
        code === 'ACCOUNT_EXISTS' ? 'That email already has an account.'
        : code === 'BUSY' ? 'Too many tries. Wait a minute, then try again.'
        : code && up ? 'Check your email and address, and try again.'
        : code ? "That email and password don't match. Try again."
        : `${AWAY} Try again.`;
      send({ type: 'login', busy: false, error: text });
    }
  }
  async function signOut() {
    if (state.login.busy) return;
    send({ type: 'login', busy: true });
    try {
      await sent();
      await api.signOut();
    } catch (error) {
      if (!(error instanceof SignedOut)) {
        mistake(error);
        send({ type: 'login', busy: false });
        return say({ text: `${AWAY} You are still signed in.`, tone: 'problem' });
      }
    }
    take(false);
    api.forget();
    resume = null;
    remember({ last: undefined });
    send({ type: 'signed out', asked: true });
  }

  // ---- their account. It changes on the screen at once, and goes back if the server says no.
  let saves = 0;
  let saving: Promise<void> = Promise.resolve();
  function save(change: Profile, back: () => void, again: () => void) {
    saves++;
    saving = saving.then(() => loading).then(async () => {
      try {
        // An order from the old city has to be gone before they move.
        if (change.city) await sent();
        const now = await api.save(change);
        send({ type: 'account', address: now.address ?? '', profile: now.profile_revision });
      } catch (error) {
        if (error instanceof SignedOut) return signedOut(() => save(change, back, again));
        mistake(error);
        back();
        say({ text: `${AWAY} That wasn't saved.`, tone: 'problem', button: tryAgain('save', again) });
      } finally {
        saves--;
        carryOn(state);
      }
    });
  }
  /** Saves what is different about their standing limits. */
  function keepMine(old: Limits) {
    const { me, mine } = state;
    if (!me || mine === old) return;
    if (mine.minutes !== old.minutes) rememberFor(me.key, { minutes: mine.minutes });
    const change = savedTo(mine);
    if (JSON.stringify(change) === JSON.stringify(savedTo(old))) return;
    save(change, () => state.mine === mine && send({ type: 'mine', mine: old }), () => saveMine(mine));
  }
  function changeMine(action: Action) {
    const old = state.mine;
    // The server has to know the new limits before anything that needs them. Until then nothing else is sent.
    saves++;
    send(action);
    keepMine(old);
    saves--;
    carryOn(state);
  }
  function saveMine(mine: Limits) {
    if (JSON.stringify(mine) === JSON.stringify(state.mine)) return;
    changeMine({ type: 'mine', mine });
    // Saving what counts on this table already changes nothing about it, so the dishes stay.
    if (!state.found || outdated(state)) settle();
  }
  function loosen(kind: 'price' | 'minutes', to: number | null) {
    changeMine({ type: 'loosen', kind, to });
    settle();
  }
  function saveAddress(text: string) {
    const address = text.trim();
    const old = state.me?.address ?? '';
    if (!state.me || !address || address === old) return;
    send({ type: 'address', address });
    save({ address }, () => state.me?.address === address && send({ type: 'address', address: old }), () => saveAddress(address));
  }
  /** An address belongs to one city. Going back to a city during this visit brings its address back. */
  const addresses = new Map<CityId, string>();
  function chooseCity(city: CityId, sure = false) {
    const { me, city: old } = state;
    const lines = me && city !== old ? shownLines(state) : [];
    if (lines.length && !sure) {
      const text = `Your order is from ${cityOf(old).name}, so it can't come along to ${cityOf(city).name}.`;
      return say({ text, tone: 'info', button: { label: 'Move without it', act: { do: 'move', city } }, no: 'Stay here' });
    }
    for (const { dish } of lines) send({ type: 'wish', dish, qty: 0, due: 0, at: serverTime() });
    take();
    remember({ city });
    send({ type: 'city', city });
    if (!me) picked = city;
    else if (city !== old) move(city, old, me.address);
  }
  function move(city: CityId, old: CityId, before: string) {
    addresses.set(old, before);
    api.forget();
    const address = addresses.get(city) ?? '';
    send({ type: 'address', address });
    save({ city: cityOf(city).name, ...(address && { address }) }, () => {
      if (state.city !== city) return;
      remember({ city: old });
      send({ type: 'city', city: old });
      send({ type: 'address', address: before });
    }, () => chooseCity(city, true));
  }

  // ---- what is on the table. The newest question or search decides, and older answers are thrown away.
  let turn = 0;
  let asking = '';
  /** What they have asked while Genie was still busy. Each of these gets its answer as well, one after the other. */
  let later: string[] = [];
  let dragging: Timer;
  /** The search or the menu that is bringing dishes to the table right now. */
  let dealing: Promise<void> | null = null;
  function deal(work: Promise<void>): Promise<void> {
    const mine: Promise<void> = work.finally(() => {
      if (dealing === mine) dealing = null;
    });
    return (dealing = mine);
  }
  function letGo() {
    clearTimeout(dragging);
    dragging = undefined;
  }
  function take(stop = true): number {
    letGo();
    dealing = null;
    asking = '';
    if (stop) later = [];
    if (stop && api.asking) void catchUp();
    return ++turn;
  }
  /** Stops Genie. It may have changed something already, so the order and the orders are read again. */
  async function catchUp() {
    try {
      const me = await api.stop();
      if (!me) return;
      learn(me.cart);
      send({ type: 'caught up', me });
    } catch (error) {
      // Whatever they do next finds out what is wrong.
      mistake(error);
    }
  }
  /** Reads everything of theirs again, because the server knows something this page doesn't. */
  async function refresh() {
    try {
      const { me } = await api.start();
      if (!me) return signedOut();
      learn(me.cart);
      send({ type: 'caught up', me });
    } catch (error) {
      mistake(error);
    }
  }
  function failed(error: unknown, again: () => void, back?: Pick<State, 'limits' | 'topic' | 'found'>) {
    if (error instanceof SignedOut) return signedOut(again);
    mistake(error);
    const text = error instanceof Refusal ? refusal(error.code) : error instanceof Silent ? "Genie didn't answer." : NOTHING;
    send({ type: 'failed', note: { text, tone: 'problem', passing: true, button: tryAgain('question', again) }, back });
  }

  async function ask(words: string, fresh = state.scene === 'opening') {
    const text = words.trim().slice(0, 600);
    if (!text || text === asking) return;
    if (text === EVERYTHING) return look(everything(), text);
    // The first one still gets its answer, and this one is about what that brings.
    if (asking) return void (text !== later.at(-1) && later.push(text));
    if (dragging) refine();
    asking = text;
    while (dealing) {
      // The question is about the dishes that will be on the table, so they come first.
      await dealing;
      if (asking !== text) return;
    }
    const { scene, dish } = state;
    // What they can see right now, so that "the first one" means the same to both. "It" is the dish whose page is open.
    const table = scene === 'bill' ? besideOf(state) : scene === 'tracking' ? [] : dishesOf(state);
    const open = scene === 'dish' ? dish : null;
    // One that was opened from the bill isn't on the table, so it is the only one they see.
    const seen = open && !table.some((d) => d.id === open.id) ? [open] : table;
    const from: Scene = scene === 'opening' ? 'results' : scene;
    // The answer belongs to this, wherever they are by the time it comes.
    const about = open?.id ?? (scene === 'bill' || scene === 'tracking' ? scene : '');
    const run = take(false);
    asking = text;
    send({ type: 'asking' });
    try {
      await loading;
      await saving;
      await telling;
      await sent();
      if (run !== turn) return;
      if (!state.me) return signedOut(() => void ask(text, fresh));
      const { limits, topic, found } = state;
      const question = {
        text, fresh, seen: state.seen, limits: limitsTo({ ...limits, minutes: force(state).minutes }), topic,
        kitchen: found?.kitchen?.id ?? null, screenDishIds: seen.map((d) => d.id), ...(open && { openDishId: open.id }),
      };
      const answer = await api.ask(question, (tool, lookup) => {
        // A look at a label or at the opening hours is part of the thinking. Only a search or a menu brings other dishes.
        const looking = !lookup && (tool === 'search_restaurants' || tool === 'get_menu');
        if (run === turn) send({ type: 'busy', busy: tool && !lookup ? TOOLS[tool as Tool].busy : 'Thinking', looking });
      });
      if (!answer || run !== turn) return;
      learn(answer.cart);
      const answered: Action = { type: 'answered', answer, you: text, id: id(), from, about };
      if (!state.looking && deals(state, reduce(state, answered))) {
        // Some words bring other dishes without a search, such as "start over". Food still only changes under a lid.
        send({ type: 'busy', busy: 'Thinking', looking: true });
        await blink();
        if (run !== turn) return;
      }
      const touched = !!state.touched && Object.keys(state.touched).length > 0;
      const avoided = !!state.touched?.avoid;
      retries.question = () => void ask(text, fresh);
      send(answered);
      // They changed a limit in the meantime, so the dishes have to follow. What Genie said about something else still stands.
      if (touched) settle(answer.table ? null : state.found?.words);
      if (avoided) tell();
    } catch (error) {
      if (run !== turn) return;
      failed(error, () => void ask(text, fresh));
      if (!(error instanceof SignedOut)) void catchUp();
    } finally {
      if (run === turn) {
        asking = '';
        // Whoever has to sign in first gets the first answer after that.
        const next = state.me && later.shift();
        if (next) void ask(next);
      }
    }
  }

  const everything = (): Search => ({ limits: anew(state.limits), topic: {}, kitchen: null });
  async function find({ limits, topic, kitchen }: Search): Promise<Laid | null> {
    await loading;
    await saving;
    if (!state.me) throw new SignedOut();
    if (kitchen) return api.menu(kitchen.id);
    return api.search({ limits: limitsTo({ ...limits, minutes: force({ mine: state.mine, limits }).minutes }), topic }, state.profile);
  }
  /** Looks for dishes without Genie. The lids go on at once and come off with the new dishes. */
  const look = (search: Search, you = '') => deal(lookFor(search, you));
  async function lookFor(search: Search, you: string) {
    const { limits, topic, found } = state;
    const { kitchen } = search;
    const run = take();
    send({ type: 'looking', busy: kitchen ? `Reading ${kitchen.name}'s menu` : TOOLS.search_restaurants.busy, search });
    try {
      const laid = await find(search);
      await blink();
      if (!laid || run !== turn) return;
      send({ type: 'found', found: foundFrom(state, laid, { ...search, limits: state.limits }), topic: laid.topic, checked: laid.checked, you, id: id() });
    } catch (error) {
      if (run === turn) failed(error, () => void look(search, you), { limits, topic, found });
    }
  }
  /** Limits that were changed by hand have to be quiet for a moment before the server hears about them. */
  function settle(words: string | null = null) {
    letGo();
    if (state.scene === 'results' && !state.touched) dragging = setTimeout(() => refine(words), DRAG);
  }
  const refine = (words: string | null = null) => void deal(lookAgain(words));
  async function lookAgain(words: string | null) {
    const run = take();
    const search: Search = { limits: state.limits, topic: state.topic, kitchen: state.found?.kitchen ?? null };
    try {
      const laid = await find(search);
      if (!laid || run !== turn) return;
      let found = { ...foundFrom(state, laid, search), words };
      const now = dishesOf(state);
      const six = found.dishes.slice(0, 6);
      if (six.length === now.length && six.every((d) => now.some((n) => n.id === d.id))) {
        // They are all on the table already. Their lids have answered, so nothing has to move.
        found = { ...found, dishes: [...now, ...found.dishes.slice(6)] };
      } else if (state.scene === 'results') {
        send({ type: 'busy', busy: 'Checking every limit', looking: true });
        await blink();
        if (run !== turn) return;
      }
      send({ type: 'found', found, topic: laid.topic, checked: laid.checked, you: '', id: id() });
    } catch (error) {
      if (run === turn) failed(error, () => refine(words));
    }
  }
  function setLimit(change: Partial<Limits>) {
    send({ type: 'limits', change });
    if (change.avoid) tell();
    settle();
  }
  /**
   * Genie has to know what they leave out or have again, or a reload would bring the old list back. A question tells it as well.
   * These go one at a time, because each has to know what the one before has changed.
   */
  let telling = Promise.resolve();
  let untold = false;
  function tell() {
    untold = true;
    telling = telling.then(async () => {
      if (!untold || !state.me || api.asking) return;
      untold = false;
      send({ type: 'told', seen: (await api.leaveOut(limitsTo(state.limits).avoid, state.seen)).version });
    }).catch(mistake);
  }
  function openKitchen(name: string | null) {
    const limits = { ...state.limits, taste: null };
    if (name === null) return void look({ limits, topic: {}, kitchen: null });
    const dish = known(state).find((d) => d.kitchen === name);
    if (dish) void look({ limits, topic: {}, kitchen: { id: dish.kitchenId, name } });
  }
  const more = () => {
    if (state.found && !state.busy) void deal(turnOver(state.found));
  };
  async function turnOver(found: Found) {
    const run = take();
    const page = found.page + 1;
    let { dishes, more: left } = found;
    send({ type: 'busy', busy: 'Getting more dishes', looking: true });
    try {
      if ((page + 1) * 6 > dishes.length && left) {
        const { limits, topic } = state;
        const laid = await api.search({ limits: limitsTo({ ...limits, minutes: force(state).minutes }), topic, skip: dishes.map((d) => d.id) }, state.profile);
        if (!laid || run !== turn) return;
        dishes = [...dishes, ...foundFrom(state, laid, { limits, topic, kitchen: null }).dishes];
        left = laid.more;
      }
      await blink();
      if (run === turn) send({ type: 'more', dishes, more: left, page: page * 6 < dishes.length ? page : found.page });
    } catch (error) {
      if (run === turn) failed(error, more);
    }
  }
  /** Back to the first six, once there are no more. */
  const restart = () => {
    if (state.found && !state.busy) void deal(turnBack(state.found));
  };
  async function turnBack({ dishes, more: left }: Found) {
    const run = take();
    send({ type: 'busy', busy: 'Getting the first dishes again', looking: true });
    await blink();
    if (run === turn) send({ type: 'more', dishes, more: left, page: 0 });
  }
  /** Any dish will do again. The limits stay. */
  const wishFor = (topic: Topic) => void look({ limits: state.limits, topic, kitchen: state.found?.kitchen ?? null });

  // ---- one dish
  const thrifty = () => !!(globalThis.navigator as { connection?: { saveData?: boolean } } | undefined)?.connection?.saveData;
  function show(dish: TableDish | undefined) {
    if (!dish) return;
    const { kitchen, kitchenId } = dish;
    // An answer can be minutes old, and the kitchen has opened since.
    const later = (at?: { opens: string | null } | null) => !!at && !(at.opens && Date.parse(at.opens) <= Date.now() + ahead);
    const { found } = state;
    // When every kitchen is closed, this one is too. Its own menu knows when it opens.
    const own = found?.kitchen?.id === kitchenId && found.closed?.opens;
    send({ type: 'dish', dish, shut: later(found?.closed) ? closedNow(kitchen, own || null) : null });
    // The bill suggests more from this kitchen, so its menu had better be there by then.
    if (thrifty()) return;
    api.menu(kitchenId).then((laid) => {
      if (laid) send({ type: 'shut', kitchen: kitchenId, shut: laid.closed && later(laid) ? closedNow(kitchen, laid.opens) : null });
    }, mistake);
  }
  const openDish = (dish: string) => show(known(state).find((d) => d.id === dish));
  function nextDish() {
    const six = dishesOf(state);
    const all = six.length > 1 ? six : welcome(state.city);
    show(all[(all.findIndex((d) => d.id === state.dish?.id) + 1) % all.length]);
  }
  /** The kitchen whose menu is on its way for the bill. One that failed is asked for again the next time they open the bill. */
  let suggesting: string | null = null;
  function suggest() {
    const kitchen = shownLines(state)[0]?.dish.kitchenId;
    if (state.scene !== 'bill' || !state.me || !kitchen || kitchen === suggesting || kitchen === state.menu?.kitchenId || thrifty()) return;
    suggesting = kitchen;
    api.menu(kitchen).then((laid) => {
      if (suggesting === kitchen) suggesting = null;
      if (laid) send({ type: 'menu', kitchenId: kitchen, dishes: foundFrom(state, laid, everything()).dishes });
    }, mistake);
  }

  // ---- the order. Changes go to the server one at a time and in order. Then it looks at the whole bill.
  let pressing: Timer;
  let added = 0;
  const running = new Set<Promise<void>>();
  function push() {
    clearTimeout(pressing);
    if (!state.me || saves || running.size || state.placing) return;
    const waiting = sendable(state);
    if (!waiting.length) return;
    const wait = Math.min(...waiting.map((w) => w.due)) - Date.now();
    if (wait > 0) pressing = setTimeout(push, wait);
    else void change(waiting[0]!);
  }
  function change(wish: Wish) {
    const work: Promise<void> = deliver(wish).finally(() => {
      running.delete(work);
      push();
    });
    running.add(work);
    return work;
  }
  async function deliver({ dish, qty, swap }: Wish) {
    // Everything after this line runs once `running` knows about it.
    await null;
    send({ type: 'sending', dish: dish.id });
    const { diet, avoid } = limitsTo(force(state));
    try {
      const tray = await api.change({ dish: dish.id, quantity: qty, swap, diet, avoid, seen: state.seen });
      learn(tray);
      send({ type: 'saved', dish: dish.id, tray });
    } catch (error) {
      if (error instanceof SignedOut) {
        send({ type: 'waiting', dish: dish.id });
        return signedOut();
      }
      if (error instanceof Refusal) {
        send({ type: 'unsaved', dish: dish.id, note: noteFor(error) });
        return void refresh();
      }
      mistake(error);
      // Nobody knows whether it arrived. The order itself does.
      const tray = await api.cart().catch(() => null);
      const has = tray?.lines.find((l) => l.dish.id === dish.id)?.quantity ?? 0;
      if (tray && has === qty) return send({ type: 'saved', dish: dish.id, tray });
      send({ type: 'unsaved', dish: dish.id, note: noteFor(error) });
      if (tray) send({ type: 'basket', tray });
    }
  }
  /** Sends what is still waiting, and comes back when the server has all of it. */
  async function sent() {
    for (;;) {
      const [now] = running;
      const [next] = now || !state.me ? [] : sendable(state);
      if (!now && !next) return;
      await (now ?? change(next!));
    }
  }
  /** They are leaving. A request that has started is finished by the browser, even when the page is gone. */
  function flush() {
    if (state.me && !state.placing) for (const wish of sendable(state)) void change(wish);
  }
  function add(dish: Dish, qty: number) {
    const now = Date.now();
    if (now - added < TWICE) return;
    if (state.placing) return say({ text: 'One moment. Your order is being placed.', tone: 'info' });
    added = now;
    const had = shownLines(state).find((l) => l.dish.id === dish.id)?.qty ?? 0;
    // Every dish on the screens was made in `convert.ts`, so it knows its kitchen's id.
    send({ type: 'wish', dish: dish as TableDish, qty: Math.min(MOST, had + qty), due: now, at: serverTime(), open: true });
    ensure();
  }
  function setQty(dish: string, qty: number) {
    const line = shownLines(state).find((l) => l.dish.id === dish);
    if (!line || state.placing || state.placed) return;
    send({ type: 'wish', dish: line.dish, qty: clamp(qty, 0, MOST), due: Date.now() + PRESS, at: serverTime() });
    ensure();
  }

  let reviewing: string | null = null;
  let expiry: Timer;
  function review() {
    const about = saves ? null : unreviewed(state);
    if (about === reviewing) return;
    reviewing = about;
    if (about === null) return api.drop('review');
    api.review({ limits: limitsTo(force(state)), seen: state.seen }, about).then(
      (answer) => {
        if (!answer || reviewing !== about) return;
        reviewing = null;
        learn(answer);
        clearTimeout(expiry);
        expiry = setTimeout(() => send({ type: 'stale' }), answer.lasts);
        send({ type: 'reviewed', about, review: answer });
      },
      (error: unknown) => {
        if (reviewing !== about) return;
        reviewing = null;
        if (error instanceof SignedOut) return signedOut();
        send({ type: 'refused', about, note: { ...noteFor(error), button: wayOut(error) } });
        if (error instanceof Refusal) void refresh();
      },
    );
  }
  async function place() {
    if (state.placing || state.placed) return;
    // Signing in is never the yes to an order. They have to press this again.
    if (!state.me) return signedOut();
    const good = goodReview(state);
    if (!good) return state.refused ? send({ type: 'recheck' }) : undefined;
    send({ type: 'placing' });
    try {
      const answer = await api.place(good.id, state.seen, good.again ?? undefined);
      if (answer.again) send({ type: 'second yes', again: answer.again });
      else placed(answer);
    } catch (error) {
      if (error instanceof SignedOut) return signedOut();
      if (!(error instanceof Refusal)) {
        mistake(error);
        return lookForOrder(good.id);
      }
      const no = /ALLERGEN|DIET|BUDGET|ETA|CLOSED|CITY|RESTAURANT/.test(error.code);
      send({ type: 'not placed', note: no ? { ...noteFor(error), button: wayOut(error) } : null, review: no ? 'drop' : 'stale' });
      void refresh();
    }
  }
  function placed({ order, orders }: Placed) {
    send({ type: 'placed', order, orders });
    // The next order has a number of its own. Without it, the pencil would have to start that bill twice.
    api.cart().then((tray) => tray && send({ type: 'basket', tray }), mistake);
  }
  /** The answer to "Place order" got lost. Until the orders have been read, nobody can press it again. */
  async function lookForOrder(review: string) {
    try {
      const orders = (await api.orders()) ?? [];
      const order = orders.find((o) => o.review === review);
      if (order) placed({ order: order.id, orders });
      else send({ type: 'not placed', note: { text: NOTHING, tone: 'problem' }, review: 'keep' });
    } catch (error) {
      if (error instanceof SignedOut) return signedOut();
      mistake(error);
      const button = { ...tryAgain('order', () => void lookForOrder(review)), label: 'Check again' };
      say({ text: "We can't tell yet whether your order was placed.", tone: 'problem', button });
    }
  }

  // ---- orders on their way
  const cancelling = new Set<string>();
  async function cancel(order: string) {
    const { code, kitchen } = state.orders.find((o) => o.id === order) ?? {};
    if (!code || cancelling.has(order)) return;
    cancelling.add(order);
    say({ text: `Cancelling ${code}.`, tone: 'info' });
    try {
      send({ type: 'orders', orders: (await api.cancel(order)).orders });
    } catch (error) {
      if (error instanceof SignedOut) return signedOut(() => void cancel(order));
      mistake(error);
      say({ text: error instanceof Refusal ? refusal(error.code, { kitchen }) : `${AWAY} The order may still be on its way.`, tone: 'problem' });
      const orders = await api.orders().catch(() => null);
      if (orders) send({ type: 'orders', orders });
    } finally {
      cancelling.delete(order);
    }
  }

  // ---- a button in a note, or under Genie's words
  function act(a: Act) {
    if (a.do !== 'open') say(null);
    switch (a.do) {
      case 'loosen': return loosen(a.kind, a.to);
      // The screens open the card.
      case 'limits': return;
      case 'avoid': {
        const { names, undo } = a;
        const others = state.mine.avoid.filter((name) => !names.includes(name));
        saveMine({ ...state.mine, avoid: undo ? others : [...others, ...names] });
        // This is the only thing from the chat that a button puts in their account, so they hear about it, and can take it back.
        if (!undo) say({ text: `Saved in My limits: no ${list(names, 'or')}.`, tone: 'info', button: { label: 'Undo', act: { ...a, undo: true } } });
        return;
      }
      case 'forget': return setLimit({ avoid: state.limits.avoid.filter((name) => name !== a.name) });
      case 'open': return openDish(a.dish);
      case 'say': return void ask(a.text);
      case 'take off': return a.dishes.forEach((dish) => setQty(dish, 0));
      case 'move': return chooseCity(a.city, true);
      case 'reorder': return a.lines.forEach(({ dish, qty }) => send({ type: 'wish', dish, qty, due: Date.now(), at: serverTime(), open: true }));
      case 'retry': return retries[a.what]?.();
    }
  }
  function go(scene: Scene) {
    if (scene === 'opening') take();
    send({ type: 'went', scene });
    if (scene === 'results' && !state.found) ensure();
  }

  /** Runs while the page is open. React starts it twice in development, and only the second start may send anything. */
  function start() {
    const page = globalThis.window as Window | undefined;
    const tab = globalThis.document as Document | undefined;
    const seen = () => (tab?.visibilityState === 'hidden' ? flush() : live.hurry());
    here = true;
    page?.addEventListener('pagehide', flush);
    page?.addEventListener('pageshow', live.hurry);
    page?.addEventListener('online', live.hurry);
    tab?.addEventListener('visibilitychange', seen);
    let first: Timer;
    const open = () => load().catch((error: unknown) => {
      mistake(error);
      say({ text: NOTHING, tone: 'problem', button: tryAgain('start', () => void (loading = open())) });
    });
    loading = new Promise<void>((done) => (first = setTimeout(done, 0))).then(open);
    return () => {
      here = false;
      live.follow(false);
      page?.removeEventListener('pagehide', flush);
      page?.removeEventListener('pageshow', live.hurry);
      page?.removeEventListener('online', live.hurry);
      tab?.removeEventListener('visibilitychange', seen);
      for (const timer of [first, dragging, pressing, expiry, fading]) clearTimeout(timer);
      take(false);
      api.forget();
    };
  }

  return {
    read: () => state,
    subscribe(tell: () => void) {
      tellers.add(tell);
      return () => void tellers.delete(tell);
    },
    start,
    does: {
      go, ask: (words: string) => void ask(words), setLimit, saveMine, loosen, openKitchen, look: wishFor, more, restart, openDish, nextDish, add, setQty, place, cancel, act,
      submit, signOut, saveAddress, chooseCity: (city: CityId) => chooseCity(city),
      recheck() {
        send({ type: 'recheck' });
        ensure();
      },
      dismiss: () => void (resume = null),
      openOrder: (order: string) => send({ type: 'order', id: order }),
      closeNote: () => say(null),
      switchMode: () => send({ type: 'login', mode: state.login.mode === 'in' ? 'up' : 'in' }),
    },
  };
}
export type Twiggy = ReturnType<typeof createTwiggy>;
