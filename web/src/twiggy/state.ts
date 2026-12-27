/**
 * Everything the screens show, in one place. `reduce` is the only thing that changes it, and nothing else keeps a copy.
 * It has no timers and calls nobody. When and what to ask the server is decided in `actions.ts`.
 */
import type { Bill, CityId, Limits, Scene, Turn } from '../table/types.ts';
import { cityOf } from '../table/data/cities.ts';
import { answer } from '../table/lib/answers.ts';
import { fixLabel, lower, mustGo, NONE, together, whyNot } from '../table/lib/limits.ts';
import { clockTime, list, rupees, shortName } from '../table/lib/words.ts';
import { sortOf } from '../../../src/wants.ts';
import { nowhere, shut, tidy as tidyUp, type Why } from '../../../src/why.ts';
import { wishOf } from '../../../src/wording.ts';
import type { Again, Answer, Laid, Me, Person, Receipt, Review, Topic, Tray } from './api.ts';
import {
  allergensFrom, arrange, arrives, basketFrom, cityNamed, dishFrom, isAsked, limitsFrom, orderFrom, saidBy, savedFrom,
  searchSteps, turnFrom, UNLISTED, type Basket, type Placed, type TableDish, type TableLine,
} from './convert.ts';
import { welcome } from './welcome.ts';

/** What a button in a note or under Genie's words does. */
export type Act =
  | { do: 'loosen'; kind: 'price' | 'minutes'; to: number | null }
  /** Opens the "My limits" card. The screens do that themselves. */
  | { do: 'limits' }
  /** Saves these in "My limits", or takes them out of there again. */
  | { do: 'avoid'; names: string[]; undo?: true }
  | { do: 'forget'; name: string }
  | { do: 'open'; dish: string }
  /** Says one of Genie's own answers. */
  | { do: 'say'; text: string }
  | { do: 'take off'; dishes: string[] }
  | { do: 'move'; city: CityId }
  | { do: 'reorder'; lines: TableLine[] }
  /** Does something that failed once more. */
  | { do: 'retry'; what: Failed };
/** Each of these can fail by itself, and trying one again never does another. */
export type Failed = 'question' | 'save' | 'order' | 'start';
export interface Button {
  label: string;
  act: Act;
}
export interface Notice {
  text: string;
  tone: 'info' | 'problem';
  button?: Button;
  /** Closes it, when "OK" could sound like a yes to the button. */
  no?: string;
  /** It is about the last thing they asked or looked for, so the next one takes its place. */
  passing?: true;
}

/** A quantity the server hasn't confirmed yet. It is always the final number, never "one more". */
export interface Wish {
  dish: TableDish;
  qty: number;
  /** It starts a new order, because the old one is from another kitchen. */
  swap: boolean;
  /** When it may be sent. */
  due: number;
  /** The quantity that is on its way to the server right now. */
  sent: number | null;
  /** The server's time when it was pressed. */
  at: string;
}

/** What to look for. */
export interface Search {
  limits: Limits;
  /** The part of an ask that has no place of its own on the screen, such as a dish's name. */
  topic: Topic;
  kitchen: { id: string; name: string } | null;
}
/** What is on the table, best first, six at a time. */
export interface Found {
  dishes: TableDish[];
  page: number;
  /** The server has more of them. */
  more: boolean;
  kitchen: Search['kitchen'];
  /** Set when nothing can be ordered right now. It holds the time when the first kitchen opens. */
  closed: { opens: string | null } | null;
  /** Why none of these can be ordered, in the server's words, and what would help. `instead` is close to what nobody has. */
  why: { says: string; change: Why['change']; instead: TableDish | null } | null;
  /** The limits that this answer is about. While one is being moved, the dishes themselves have to say why. */
  about: string;
  /** The words for these dishes when they aren't simply about which of them fit. */
  words: string | null;
  /** The answers to a question in those words, such as "With dairy" and "Without dairy". */
  asks: string[];
  /** The price they asked for, when it was higher than their own cap. */
  wanted: number | null;
  /** The dish on the bill that one of these takes the place of. */
  swap?: string | null;
}

export interface State {
  scene: Scene;
  city: CityId;
  me: { key: string; name: string; address: string } | null;
  /** Who was here before the server signed them out. */
  was: string | null;
  /** The newest version of their account this page knows. */
  profile: number;
  /** `needed` counts how often the server signed them out in the middle of something. */
  login: { mode: 'in' | 'up'; busy: boolean; error: string | null; needed: number };
  allergens: string[];
  /** The newest version of Genie's conversation this page knows. */
  seen: number;

  limits: Limits;
  mine: Limits;
  topic: Topic;
  busy: string | null;
  /** Other dishes are on their way, so the lids are on. It is never true without `busy`. */
  looking: boolean;
  /** Limits they changed by hand while Genie was still answering. */
  touched: Partial<Limits> | null;
  /** Null until something was asked. */
  found: Found | null;
  turns: Turn[];
  dish: TableDish | null;
  /** What to say when the open dish's kitchen takes no orders right now. */
  shut: string | null;

  /** The order as the server last had it, and the changes on top of it. */
  basket: Basket;
  /** The basket that has become an order. A late answer about it says nothing new. */
  spent: string | null;
  wishes: Wish[];
  /** The menu of the kitchen on the newest bill. */
  menu: { kitchenId: string; dishes: TableDish[] } | null;
  /** The server's review, and the version of the bill and the limits it is about. */
  review: { id: string; about: string; again: Again | null } | null;
  /** The version of the bill that the server didn't want to review. */
  refused: string | null;
  stale: boolean;
  placing: boolean;
  /** The order that was just confirmed. Its paper stays until they leave the bill. */
  placed: Placed | null;

  /** Those that are still on their way, newest first, and one that has arrived while its page is open. */
  orders: Placed[];
  /** The orders that are over. */
  over: string[];
  order: string | null;
  /** The order that Genie has asked about cancelling. */
  sure: { order: string } | null;
  note: Notice | null;
  /** The server takes long to answer. */
  slow: boolean;
}

const EMPTY: Basket = { id: '', number: '', revision: 0, profile: 0, kitchen: '', kitchenId: null, lines: [], total: 0, arrives: '', at: '' };
const NOBODY = { mode: 'in', busy: false, error: null, needed: 0 } as const;
const IDLE = { busy: null, looking: false, touched: null } as const;
export const begin = (city: CityId, me: State['me'] = null): State => ({
  scene: 'opening', city, me, was: null, profile: -1, login: NOBODY, allergens: [], seen: 0,
  limits: NONE, mine: NONE, topic: {}, ...IDLE, found: null, turns: [], dish: null, shut: null,
  basket: EMPTY, spent: null, wishes: [], menu: null, review: null, refused: null, stale: false, placing: false, placed: null,
  orders: [], over: [], order: null, sure: null, note: null, slow: false,
});

export type Action =
  | { type: 'started'; allergens: string[]; me: Me | null; kept: { name?: string; minutes?: number | null; city?: CityId } }
  | { type: 'caught up'; me: Me }
  | { type: 'login'; mode?: 'in' | 'up'; busy?: boolean; error?: string | null }
  | { type: 'signed out'; asked: boolean }
  | { type: 'went'; scene: Scene }
  | { type: 'city'; city: CityId }
  | { type: 'limits'; change: Partial<Limits> }
  | { type: 'loosen'; kind: 'price' | 'minutes'; to: number | null }
  | { type: 'mine'; mine: Limits }
  | { type: 'address'; address: string }
  | { type: 'account'; address: string; profile: number }
  | { type: 'told'; seen: number }
  | { type: 'asking' }
  | { type: 'looking'; busy: string; search: Search }
  | { type: 'busy'; busy: string; looking: boolean }
  | { type: 'found'; found: Found; topic: Topic; checked: number; you: string; id: string }
  | { type: 'failed'; note: Notice; back?: Pick<State, 'limits' | 'topic' | 'found'> }
  /** `about` is what was open when they asked. */
  | { type: 'answered'; answer: Answer; you: string; id: string; from: Scene; about: string }
  | { type: 'more'; dishes: TableDish[]; more: boolean; page: number }
  | { type: 'dish'; dish: TableDish; shut: string | null }
  | { type: 'shut'; kitchen: string; shut: string | null }
  | { type: 'wish'; dish: TableDish; qty: number; due: number; at: string; open?: boolean }
  | { type: 'sending'; dish: string }
  | { type: 'saved'; dish: string; tray: Tray }
  | { type: 'unsaved'; dish: string; note: Notice | null }
  | { type: 'waiting'; dish: string }
  | { type: 'basket'; tray: Tray }
  | { type: 'menu'; kitchenId: string; dishes: TableDish[] }
  | { type: 'reviewed'; about: string; review: Review }
  | { type: 'refused'; about: string; note: Notice }
  | { type: 'stale' }
  | { type: 'recheck' }
  | { type: 'placing' }
  | { type: 'second yes'; again: Again }
  | { type: 'not placed'; note: Notice | null; review: 'keep' | 'drop' | 'stale' }
  | { type: 'placed'; order: string; orders: Receipt[] }
  /** `asked` is set when these are all the orders the server lists. It is the time of the question, by the server's clock. */
  | { type: 'orders'; orders: Receipt[]; asked?: number }
  | { type: 'order'; id: string }
  | { type: 'note'; note: Notice | null }
  | { type: 'slow'; slow: boolean };

/** Their standing limits and this ask together. The stricter one always counts. */
export const force = (s: Pick<State, 'mine' | 'limits'>) => together(s.mine, s.limits);
/** What counts for one more dish: how many of it, a price or a time for it alone, and what is on the bill already. */
export function nextOf(s: Pick<State, 'topic' | 'found'> & Partial<Pick<State, 'basket' | 'wishes'>>) {
  const { quantity, ranges: { total_inr: price, eta_minutes: wait, spice_level } = {} } = s.topic;
  const lines = s.basket ? shownLines({ basket: s.basket, wishes: s.wishes! }).filter((l) => l.dish.id !== s.found?.swap) : [];
  return { portions: quantity, one: { price: lower(price?.at_most, price?.under && price.under - 1), minutes: lower(wait?.at_most) }, spice: spice_level, bill: { lines, total: sum(lines) } } satisfies Partial<Limits>;
}
/** A new order forgets everything but the allergies. What they asked for stays for as long as there is food on the bill. */
export const anew = (s: State): Limits => (shownLines(s).length ? s.limits : { ...NONE, avoid: s.limits.avoid });

const live = (o: Placed) => o.stage < 4;
const also = (orders: Placed[], order: Placed) => [...orders, order].sort((a, b) => b.placedOn.getTime() - a.placedOn.getTime());
/** Orders only ever move forwards. What is old or already known changes nothing, and one that is over never comes back. */
function withOrders(s: State, news: Receipt[]): State {
  let { orders, over, turns, limits } = s;
  let gone: Placed | undefined;
  for (const receipt of news) {
    const order = orderFrom(receipt);
    const old = orders.find((o) => o.id === receipt.id);
    if (!order) {
      gone = old ?? gone;
      orders = old ? orders.filter((o) => o !== old) : orders;
    } else if (old && order.stage > old.stage) orders = orders.map((o) => (o === old ? order : o));
    else if (!old && live(order) && !over.includes(order.id)) {
      orders = also(orders, order);
      turns = [];
      // What they asked for was for this order. How they eat and what they avoid is about them.
      limits = { ...limits, price: null, minutes: null, taste: null };
    }
    if ((!order || !live(order)) && !over.includes(receipt.id)) over = [...over, receipt.id];
  }
  if (orders === s.orders && over === s.over) return s;
  // An order that was placed or cancelled ends the talk about it. The next one starts without old answers.
  if (!gone) return tidy({ ...s, orders, over, turns, limits });
  const { id, code, lines } = gone;
  const note: Notice = {
    text: `${code} is cancelled. Nothing was charged.`, tone: 'info', button: { label: 'Order it again', act: { do: 'reorder', lines } },
  };
  const next = { ...s, orders, over, note, turns: [] };
  return s.scene === 'tracking' && s.order === id ? leave(next, 'opening') : tidy(next);
}
/** One that has arrived stays until they leave its page. */
function tidy(s: State): State {
  const stays = (o: Placed) => live(o) || (s.scene === 'tracking' && s.order === o.id);
  return s.orders.every(stays) ? s : { ...s, orders: s.orders.filter(stays) };
}

/** Something new was asked or found, so what was said about the last thing no longer matters. */
const moveOn = (s: State): State => (s.note?.passing ? { ...s, note: null } : s);
/** Going somewhere else puts away what was only there for the old screen. */
function leave(s: State, scene: Scene): State {
  const next = { ...(scene === 'opening' ? moveOn(s) : s), scene };
  if (scene !== 'bill') next.placed = null;
  next.sure = null;
  if (scene === 'opening') Object.assign(next, { limits: anew(s), topic: {}, ...IDLE, found: null });
  return tidy(next);
}

/** Their account, unless this page has already seen a newer version of it. */
function person(s: State, p: Person): Pick<State, 'me' | 'mine' | 'city' | 'profile'> {
  const same = s.me?.key === p.key;
  if (same && p.profile_revision <= s.profile) return s;
  return {
    me: { key: p.key, name: same ? s.me!.name : p.name, address: p.address ?? '' },
    mine: { ...s.mine, ...savedFrom(p) }, city: cityNamed(p.city), profile: p.profile_revision,
  };
}
/** The order as this answer has it. Changes that haven't been sent stay on top of it. */
function newer(s: State, tray: Tray): Basket {
  // Two answers can arrive in the wrong order. The one with the higher number is the newer one.
  return tray.id === s.spent || (tray.id === s.basket.id && tray.revision < s.basket.revision) ? s.basket : basketFrom(tray);
}
/** Everything that can also have changed somewhere else, such as in another window. */
function caughtUp(s: State, me: Me): State {
  const { me: who, mine, city, profile } = person(s, me.person);
  // An allergy they told Genie about counts everywhere, and outlives a reload.
  const told = allergensFrom(me.talk.avoid).filter((a) => !s.limits.avoid.includes(a));
  const limits = told.length ? { ...s.limits, avoid: [...s.limits.avoid, ...told] } : s.limits;
  return unlessEmpty(withOrders({ ...s, me: who, mine, city, profile, basket: newer(s, me.cart), limits, seen: me.talk.version }, me.orders));
}
/** A bill with nothing on it isn't worth looking at. */
const unlessEmpty = (s: State, to: Scene = 'results') => (s.scene === 'bill' && !s.placed && !shownLines(s).length ? leave(s, to) : s);

/** Which order "bill" and "tracking" stand for right now. */
const meant = (s: State, about: string) => (about === 'bill' ? shownLines(s)[0]?.dish.kitchenId : about === 'tracking' ? orderOf(s)?.id : about);
export function reduce(s: State, a: Action): State {
  const next = step(s, a);
  // What was said about one order never stands on another one.
  const turns = next.turns.filter((t) => meant(s, t.about) === meant(next, t.about) || !s.turns.includes(t));
  return turns.length < next.turns.length ? { ...next, turns } : next;
}
function step(s: State, a: Action): State {
  switch (a.type) {
    case 'started': {
      const allergens = s.allergens.length ? s.allergens : allergensFrom(a.allergens);
      if (!a.me) return { ...s, allergens, me: null, was: s.me?.key ?? s.was };
      const { person: who } = a.me;
      const last = s.me?.key ?? s.was;
      // Someone else gets a clean table. The same person carries on where they were.
      const next = caughtUp(!last || last === who.key ? s : begin(s.city), a.me);
      return {
        ...next, allergens, login: NOBODY, was: null, note: next.note === OUT ? null : next.note,
        me: { ...next.me!, name: a.kept.name || who.name },
        mine: { ...next.mine, minutes: a.kept.minutes ?? null },
        city: a.kept.city ?? next.city,
      };
    }
    case 'caught up':
      return caughtUp(s, a.me);
    case 'login':
      return {
        ...s,
        login: { ...s.login, ...(a.mode && { mode: a.mode, error: null }), ...(a.busy !== undefined && { busy: a.busy }), ...(a.error !== undefined && { error: a.error }) },
      };
    case 'signed out':
      // When they asked for it, nothing of theirs stays. When the server did it, they carry on after signing in again.
      return a.asked
        ? { ...begin(s.city), allergens: s.allergens }
        : { ...s, me: null, was: s.me?.key ?? s.was, ...IDLE, placing: false, login: { ...NOBODY, needed: s.login.needed + 1 }, note: OUT };
    case 'went':
      // The Back button can lead to an order after a reload, before they have chosen one.
      return leave(a.scene === 'tracking' ? { ...s, order: s.order ?? s.orders[0]?.id ?? null } : s, a.scene);
    case 'city':
      return { ...leave(s, 'opening'), city: a.city, dish: null, menu: null };
    case 'limits': {
      const { found } = s;
      return {
        ...s,
        limits: { ...s.limits, ...a.change },
        found: found && (found.words || found.wanted) ? { ...found, ...UNSAID } : found,
        touched: s.touched && { ...s.touched, ...a.change },
        topic: 'taste' in a.change ? retasted(s.topic, a.change.taste ?? null) : s.topic,
      };
    }
    case 'loosen': {
      const { kind, to } = a;
      const looser = (v: number | null) => (v == null || to == null ? null : Math.max(v, to));
      const found = s.found && { ...s.found, ...UNSAID };
      return { ...s, found, limits: { ...s.limits, [kind]: looser(s.limits[kind]) }, mine: { ...s.mine, [kind]: looser(s.mine[kind]) } };
    }
    case 'mine': {
      const next = { ...s, mine: a.mine };
      // What Genie said was about the old limits.
      return s.found && spelled(force(next)) !== spelled(force(s)) ? { ...next, found: { ...s.found, ...UNSAID } } : next;
    }
    case 'address':
      return { ...s, me: s.me && { ...s.me, address: a.address } };
    case 'account':
      // Every change to the account makes an older review worthless.
      return { ...s, me: s.me && { ...s.me, address: a.address }, profile: a.profile, basket: { ...s.basket, profile: a.profile } };

    case 'told':
      return { ...s, seen: Math.max(s.seen, a.seen) };
    case 'asking': {
      const first = s.scene === 'opening';
      // A question leaves the food as it is. Before anything has been dealt, the lids go on together with the new page.
      return { ...moveOn(s), busy: 'Thinking', looking: !s.found, touched: {}, scene: first ? 'results' : s.scene, limits: first ? anew(s) : s.limits };
    }
    case 'looking': {
      const { limits, topic, kitchen } = a.search;
      // The old food stays where it is until its lid is on.
      const found = { ...NONE_FOUND, dishes: dishesOf({ ...s, busy: a.busy }), kitchen };
      return { ...leave(moveOn(s), 'results'), busy: a.busy, looking: true, touched: null, limits, topic, found };
    }
    case 'busy': {
      // Once the lids are on, they stay on until the dishes are there.
      const looking = s.looking || a.looking;
      return s.busy === a.busy && s.looking === looking ? s : { ...s, busy: a.busy, looking };
    }
    case 'found': {
      const next = { ...moveOn(s), found: a.found, topic: a.topic, ...IDLE };
      const six = dishesOf(next);
      const limits = { ...force(s), ...nextOf(next) };
      const turn: Turn = {
        id: a.id, about: '', you: a.you, genie: speech({ ...next, found: { ...a.found, ...UNSAID } }, six).says,
        steps: searchSteps({ city: cityOf(s.city).name, limits, topic: a.topic, kitchen: a.found.kitchen?.name, checked: a.checked, six }),
      };
      // Changing limits by hand only rewrites its own line of the conversation.
      const [last, ...older] = s.turns;
      return { ...next, turns: last && !last.you && !a.you ? [turn, ...older] : [turn, ...s.turns] };
    }
    case 'failed': {
      const next = { ...s, ...a.back, ...IDLE, note: a.note };
      // With nothing on the table, the words stand there instead.
      return next.scene === 'results' && !dishesOf(next).length ? { ...next, found: { ...NONE_FOUND, words: a.note.text } } : next;
    }
    case 'answered':
      return answered(s, a);
    case 'more':
      return s.found ? { ...moveOn(s), ...IDLE, found: { ...s.found, dishes: a.dishes, more: a.more, page: a.page, ...UNSAID } } : s;
    case 'dish':
      return { ...leave(s, 'dish'), dish: a.dish, shut: a.shut };
    case 'shut': {
      const shut = s.dish?.kitchenId === a.kitchen ? a.shut : s.shut;
      // This table was laid before the kitchen closed. It is looked up again when they go back to it.
      const found = a.shut && s.found && !s.found.closed ? { ...s.found, about: 'closed' } : s.found;
      return shut === s.shut && found === s.found ? s : { ...s, shut, found };
    }

    case 'wish': {
      const kitchen = shownLines(s)[0]?.dish.kitchenId;
      const swap = !!kitchen && kitchen !== a.dish.kitchenId;
      const before = s.wishes.find((w) => w.dish.id === a.dish.id);
      const wish: Wish = { dish: a.dish, qty: a.qty, swap: swap || !!before?.swap, due: a.due, at: a.at, sent: before?.sent ?? null };
      const had = s.basket.lines.find((l) => l.dish.id === a.dish.id)?.qty ?? 0;
      // Back to what the server has, so there is nothing to send.
      const idle = wish.sent === null && !wish.swap && had === a.qty;
      // A new order replaces the old one, together with every change to it that is still waiting.
      const others = s.wishes.filter((w) => w !== before && (!swap || w.sent !== null));
      const wishes = idle ? others : before && !swap ? s.wishes.map((w) => (w === before ? wish : w)) : [...others, wish];
      const next = { ...s, wishes, stale: false, refused: null, placed: null, scene: a.open ? ('bill' as const) : s.scene };
      const asks = s.note?.button?.act;
      // They have done what the note asked for, with its own button or with the one on the bill.
      if (asks?.do === 'take off' && !shownLines(next).some((l) => asks.dishes.includes(l.dish.id))) next.note = null;
      return unlessEmpty(next);
    }
    case 'sending':
      return { ...s, wishes: s.wishes.map((w) => (w.dish.id === a.dish ? { ...w, sent: w.qty } : w)) };
    case 'waiting':
      return { ...s, wishes: s.wishes.map((w) => (w.dish.id === a.dish ? { ...w, sent: null } : w)) };
    case 'saved': {
      const wishes = s.wishes.filter((w) => w.dish.id !== a.dish || w.qty !== w.sent)
        .map((w) => (w.dish.id === a.dish ? { ...w, sent: null, swap: false } : w));
      return { ...s, basket: newer(s, a.tray), wishes };
    }
    case 'unsaved': {
      const wish = s.wishes.find((w) => w.dish.id === a.dish);
      // They have pressed on since. The newest number is what counts, so try that one.
      if (wish && wish.qty !== wish.sent) return reduce(s, { type: 'waiting', dish: a.dish });
      const next = { ...s, wishes: s.wishes.filter((w) => w !== wish), note: a.note ?? s.note };
      return unlessEmpty(next, s.dish ? 'dish' : 'results');
    }
    case 'basket':
      return unlessEmpty({ ...s, basket: newer(s, a.tray) });
    case 'menu':
      return { ...s, menu: { kitchenId: a.kitchenId, dishes: a.dishes } };

    case 'reviewed': {
      // Something changed while the server was looking at it. That review is about an older bill.
      if (a.about !== about(s) || s.wishes.length || s.placing || s.placed) return s;
      const next = { ...s, basket: newer(s, a.review), refused: null, stale: false };
      return { ...next, review: { id: a.review.review, about: about(next), again: null } };
    }
    case 'refused':
      return a.about === about(s) ? { ...s, refused: a.about, review: null, note: a.note } : s;
    case 'stale':
      return !goodReview(s) || s.placing || s.placed ? s : { ...s, stale: true, review: null };
    case 'recheck':
      return { ...s, stale: false, refused: null, review: null };
    case 'placing':
      return { ...s, placing: true, note: null };
    case 'second yes':
      return { ...s, placing: false, review: s.review && { ...s.review, again: a.again } };
    case 'not placed':
      return { ...s, placing: false, note: a.note ?? s.note, stale: a.review === 'stale', review: a.review === 'keep' ? s.review : null };
    case 'placed': {
      const next = withOrders({ ...s, placing: false, review: null, stale: false, refused: null, spent: s.basket.id, basket: EMPTY }, a.orders);
      const placed = next.orders.find((o) => o.id === a.order) ?? null;
      // They may have gone elsewhere while the server was still working on it.
      if (s.scene !== 'bill' && placed)
        return { ...next, order: a.order, note: { text: `${placed.code} is placed. It arrives about ${placed.arrives}.`, tone: 'info' } };
      // What is printed on the paper never changes while they look at it, so it keeps its number until it slides away.
      return { ...next, order: a.order, placed: placed && { ...placed, number: s.basket.number } };
    }
    case 'orders': {
      const next = withOrders(s, a.orders);
      const { asked } = a;
      // The server lists a whole day. An order from before the question that isn't there was long ago.
      const lost = asked ? next.orders.filter((o) => live(o) && o.placedOn.getTime() < asked && !a.orders.some((n) => n.id === o.id)) : [];
      if (!lost.length) return next;
      const left = { ...next, orders: next.orders.filter((o) => !lost.includes(o)) };
      return s.scene === 'tracking' && lost.some((o) => o.id === s.order) ? leave(left, 'opening') : left;
    }
    case 'order':
      return s.orders.some((o) => o.id === a.id) ? leave({ ...s, order: a.id }, 'tracking') : s;
    case 'note':
      return s.note === a.note && !(s.slow && !a.note) ? s : { ...s, note: a.note, slow: a.note ? s.slow : false };
    case 'slow':
      return s.slow === a.slow ? s : { ...s, slow: a.slow };
  }
}
/** Another taste, for the same dish. Sweets are food of their own, so nobody who wants one still wants the biryani. */
function retasted({ ranges, ...topic }: Topic, taste: Limits['taste']): Topic {
  const { spice_level: _old, ...others } = ranges ?? {};
  return taste === 'sweet' ? {} : Object.keys(others).length ? { ...topic, ranges: others } : topic;
}
/** What the server found, in the order in which it should be shown. Every dish is what they asked for. */
export function foundFrom(s: Pick<State, 'mine'> & Partial<State>, laid: Laid, { limits, topic }: Search, swap?: string | null): Found {
  const both = together(s.mine, limits);
  const all = laid.dishes.map(dishFrom);
  const whole = !!laid.kitchen;
  return {
    dishes: arrange(whole ? all.filter(isAsked(topic, limits.taste)) : all, { ...both, ...nextOf({ ...s, topic, found: { ...NONE_FOUND, swap } }) }, whole, sortOf(topic), laid.fixed > 0), page: 0, more: laid.more, swap,
    kitchen: laid.kitchen, closed: laid.closed ? { opens: laid.opens } : null,
    why: laid.why && { ...laid.why, instead: laid.why.instead && dishFrom(laid.why.instead) }, about: spelled(both), ...UNSAID,
  };
}

function answered(s: State, { answer: a, you, id, from, about }: Extract<Action, { type: 'answered' }>): State {
  const { me, mine, city, profile } = person(s, a.person);
  const limits = { ...limitsFrom(a.limits), ...s.touched };
  // Genie was told about their own longest wait as well. It isn't a limit of this ask.
  if (limits.minutes === s.mine.minutes) limits.minutes = null;
  const both = together(mine, limits);
  const base = withOrders(
    { ...moveOn(s), me, mine, city, profile, basket: newer(s, a.cart), limits, topic: a.topic, seen: a.talk.version, ...IDLE },
    a.orders,
  );
  const table = a.table ? unmoved(s, foundFrom({ ...base, mine }, a.table, { limits, topic: a.topic, kitchen: a.table.kitchen }, a.swap)) : relisted(s, limits);
  const six = table?.dishes.slice(table.page * 6, table.page * 6 + 6) ?? [];
  const words = saidBy(a);
  const wanted = limits.price != null && mine.price != null && limits.price > mine.price ? limits.price : null;
  // A question of Genie's about the order stands on the page that it opens, or nobody could answer it.
  const on = a.asks.length && s.scene === from && (a.lead === 'bill' || a.lead === 'tracking') ? a.lead : about;
  const turn = turnFrom(a, you, words, { id, about: on, city: cityOf(city).name, limits: { ...both, ...nextOf({ ...base, found: table }) }, kitchen: table?.kitchen?.name ?? null, six, before: s.basket, basket: base.basket });
  // "Your order is placed" is about nothing that can still be asked about. Only an answer that brings food is.
  const done = a.lead !== 'results' && a.steps.some((t) => t.ok && /place|cancel/.test(t.tool));
  const next: State = { ...base, found: table, turns: done ? [] : [turn, ...base.turns] };
  if (a.failure && six.length) {
    // The food that is still there keeps its own words.
    const button: Button = { label: 'Try again', act: { do: 'retry', what: 'question' } };
    next.note = { text: words, tone: 'problem', passing: true, ...(a.failure === 'silent' && { button }) };
  } else if (a.lead !== 'bill' && a.lead !== 'tracking') next.found = { ...(table ?? NONE_FOUND), words, asks: a.asks, wanted };

  // They have walked on while Genie was busy, so leave them where they are.
  if (s.scene !== from) return next;
  if (a.lead === 'bill') {
    return unlessEmpty(next.basket.lines.length ? { ...leave(next, 'bill'), stale: false, refused: null } : next);
  }
  const receipt = a.lead === 'tracking' && a.orders.find((o) => o.id === a.order);
  const listed = receipt && next.orders.find((o) => o.id === receipt.id);
  // One that has arrived can be looked at once more.
  const order = listed || (receipt && orderFrom(receipt));
  if (order) {
    // On the bill, a new order gets its stamp first. The screens open tracking after that.
    const stamp = next.scene === 'bill' && live(order) && !s.orders.some((o) => o.id === order.id);
    if (stamp) return { ...next, order: order.id, placed: { ...order, number: s.basket.number }, wishes: [] };
    return { ...leave({ ...next, order: order.id, orders: listed ? next.orders : also(next.orders, order) }, 'tracking'), sure: a.sure ? { order: order.id } : null };
  }
  return a.lead === 'results' ? leave(next, 'results') : next;
}

const spelled = (l: Limits) => JSON.stringify({ ...l, avoid: [...l.avoid].sort() });
/** The limits aren't the ones these dishes were looked for with, so others may fit by now. */
export const outdated = (s: State) => !!s.found?.about && s.found.about !== spelled(force(s));
/** Genie changed a limit without looking for dishes. What is on the table stays, and "More dishes" starts a list that fits. */
function relisted(s: State, limits: Limits): Found | null {
  if (!s.found?.dishes.length || s.found.kitchen || spelled(limits) === spelled(s.limits)) return s.found;
  return { ...s.found, dishes: dishesOf(s), page: 0, more: true };
}
const ids = (dishes: TableDish[]) => dishes.map((d) => d.id).join();
/** An answer with the dishes that are on the table already, in the same order. They stay the same objects, so only the words change. */
function unmoved(s: State, found: Found): Found {
  const now = dishesOf(s);
  const six = found.dishes.slice(0, 6);
  if (ids(six) !== ids(now)) return found;
  const same = (a: TableDish, b: TableDish) => (JSON.stringify(a) === JSON.stringify(b) ? a : b);
  return { ...found, dishes: [...now.map((d, i) => same(d, six[i]!)), ...found.dishes.slice(6)] };
}
/** Whether other food would stand on the table after this step. */
export const deals = (before: State, after: State) => after.scene === 'results' && ids(dishesOf(before)) !== ids(dishesOf(after));

// ---- what the screens read. Each one gives back the same object while nothing it depends on has changed.

/** The lines on the bill: what the server has, with every change on top. */
export function shownLines({ basket, wishes }: Pick<State, 'basket' | 'wishes'>): TableLine[] {
  if (!wishes.length) return basket.lines;
  let lines = basket.lines;
  for (const { dish, qty, swap } of wishes) {
    if (swap) lines = lines.filter((l) => l.dish.kitchenId === dish.kitchenId);
    const there = lines.some((l) => l.dish.id === dish.id);
    lines = there ? lines.map((l) => (l.dish.id === dish.id ? { ...l, qty } : l)).filter((l) => l.qty > 0) : qty ? [...lines, { dish, qty }] : lines;
  }
  return lines;
}
const sum = (lines: TableLine[]) => lines.reduce((total, l) => total + Math.round(l.dish.price * 100) * l.qty, 0) / 100;
export const totalOf = (s: Pick<State, 'basket' | 'wishes'>) => (s.wishes.length ? sum(shownLines(s)) : s.basket.total);
/**
 * The changes that may be sent, in order. The server would only refuse one that breaks their own cap. That one waits on the
 * bill, next to the button that raises the cap.
 */
export const sendable = (s: Pick<State, 'basket' | 'wishes' | 'mine'>) =>
  s.wishes.filter((w) => {
    const had = s.basket.lines.find((l) => l.dish.id === w.dish.id)?.qty ?? 0;
    const total = sum(shownLines({ basket: s.basket, wishes: [w] }));
    return w.sent === null && (s.mine.price == null || w.qty < had || total <= s.mine.price);
  });

/** Names one version of the bill together with the limits it has to respect. */
export function about(s: Pick<State, 'basket' | 'mine' | 'limits'>): string {
  const { taste: _taste, ...limits } = force(s);
  return JSON.stringify([s.basket.id, s.basket.revision, s.basket.profile, limits]);
}
/** The review that belongs to exactly what is on the bill now. */
export const goodReview = (s: State) => (s.review && !s.wishes.length && s.review.about === about(s) ? s.review : null);
/** The bill costs more than they want to spend. The paper has its own words and button for that. */
export function overLimit(s: State): boolean {
  const { price } = force(s);
  return price != null && totalOf(s) > price;
}

/** The version of the bill the server has to look at now, or null when there is nothing to check. */
export function unreviewed(s: State): string | null {
  if (s.scene !== 'bill' || !s.me || !s.basket.lines.length) return null;
  if (s.wishes.length || s.placing || s.placed || s.stale || overLimit(s) || goodReview(s)) return null;
  // The bill has its own button for a dish that has to go. The server would only refuse it.
  if (mustGo(s.basket.lines, force(s))) return null;
  const now = about(s);
  return s.refused === now ? null : now;
}

export function phaseOf(s: State): Bill['state'] {
  if (s.placed) return 'placed';
  if (s.placing) return 'placing';
  if (s.stale) return 'stale';
  const good = goodReview(s);
  if (good) return good.again ? 'second-yes' : 'open';
  return !s.wishes.length && s.refused === about(s) ? 'refused' : 'checking';
}
export function billOf(s: Pick<State, 'basket' | 'wishes' | 'placed'>, state: Bill['state']): Bill {
  if (s.placed) {
    const { number, kitchen, lines, total, arrives } = s.placed;
    return { number, kitchen, lines, total, arrives, state };
  }
  const lines = shownLines(s);
  const { basket, wishes } = s;
  const last = wishes.at(-1);
  return {
    number: basket.number,
    kitchen: lines[0]?.dish.kitchen ?? '',
    lines,
    total: totalOf(s),
    arrives: last ? (lines.length ? arrives(last.at, Math.max(...lines.map((l) => l.dish.minutes))) : '') : basket.arrives,
    state,
  };
}

const BESIDE = ['bread', 'rice', 'drink', 'jamun', 'rasmalai', 'custard', 'icecream', 'brownie', 'salad'];
/** Up to three different dishes from the bill's kitchen that they can eat. Bread, rice, a drink or a sweet come first. They stay while the stamp comes down. */
export function besideOf(s: Pick<State, 'menu' | 'basket' | 'wishes' | 'mine' | 'limits' | 'placed'>): TableDish[] {
  const lines = s.placed?.lines ?? shownLines(s);
  if (!s.menu || lines[0]?.dish.kitchenId !== s.menu.kitchenId) return [];
  const { taste, ...l } = force(s);
  const place = (d: TableDish) => (BESIDE.includes(d.picture) ? BESIDE.indexOf(d.picture) : BESIDE.length);
  const kind = (d: TableDish) => d.name.replace(/\s*\([^)]*\)$/, '');
  const taken = new Set(lines.map((l) => kind(l.dish)));
  const three: TableDish[] = [];
  for (const d of [...s.menu.dishes].sort((a, b) => place(a) - place(b) || a.price - b.price)) {
    // Nobody makes a hot dessert, so that is fine next to something spicy.
    if (taken.has(kind(d)) || (taste === 'spicy' && !d.taste.length) || whyNot(d, { ...l, ...nextOf({ ...s, topic: {}, found: null }), taste: null })) continue;
    taken.add(kind(d));
    if (three.push(d) === 3) break;
  }
  return three;
}
/** The order on the tracking page. Until they choose one it's the newest. */
export const orderOf = (s: Pick<State, 'orders' | 'order'>) => (s.order ? s.orders.find((o) => o.id === s.order) : s.orders[0]) ?? null;
/** Whether anything still has to be followed. */
export const waiting = (s: Pick<State, 'me' | 'orders'>) => !!s.me && s.orders.some(live);
/** The kitchen on the bill, when the open dish comes from a different one. */
export function clashOf(s: State): string | null {
  const first = shownLines(s)[0]?.dish;
  return s.dish && first && !s.placed && first.kitchenId !== s.dish.kitchenId ? first.kitchen : null;
}

const NOTHING: TableDish[] = [];
/** Nothing but the dishes themselves has to be said. */
const UNSAID = { words: null, asks: [] as string[], wanted: null };
const NONE_FOUND: Found = { dishes: NOTHING, page: 0, more: false, kitchen: null, closed: null, why: null, about: '', ...UNSAID };
export function dishesOf(s: Pick<State, 'scene' | 'city' | 'found' | 'busy'>): TableDish[] {
  // The two from the opening stay on the table until something else has been found.
  if (s.scene === 'opening' || (!s.found && s.busy)) return welcome(s.city);
  if (!s.found) return NOTHING;
  const { dishes, page } = s.found;
  return dishes.slice(page * 6, page * 6 + 6);
}

/** Every dish the screens can show right now, those they are looking at first. */
export const known = (s: State): TableDish[] => [
  ...(s.scene === 'dish' && s.dish ? [s.dish] : []), ...shownLines(s).map((l) => l.dish), ...dishesOf(s), ...(s.found?.dishes ?? []),
  ...(s.found?.why?.instead ? [s.found.why.instead] : []), ...(s.menu?.dishes ?? []), ...(s.dish ? [s.dish] : []),
];

/** What Genie says, and the one thing worth offering. After a question the only thing to do is to answer it. */
export function speech(s: Said, six: TableDish[]): { says: string; offer: Button | null; asks: Button[] } {
  const asks = (s.found?.asks ?? []).map((text): Button => ({ label: text, act: { do: 'say', text } }));
  const { says, offer } = offered(s, six);
  return { says, offer: asks.length ? null : offer, asks };
}
type Said = Pick<State, 'found' | 'limits' | 'mine' | 'city' | 'topic'> & Partial<Pick<State, 'basket' | 'wishes'>>;
function offered(s: Said, six: TableDish[]): { says: string; offer: Button | null } {
  const { mine, limits, found } = s;
  if (!found) return { says: '', offer: null };
  const both = force(s);
  const { closed, kitchen, words, wanted } = found;
  const { says: now, why, instead } = reasonOf(s, found, both, six);
  const city = cityOf(s.city).name;
  const says = words ?? (!closed ? now : now && (why || !six.length) ? shut({ kitchen: kitchen?.name, city }, closed.opens && clockTime(Date.parse(closed.opens)), false, now)
    : closedWords(kitchen?.name ?? `Every kitchen in ${city}`, closed.opens));
  const change = why?.change;
  // They asked for more than their own cap allows, and Genie has said so. When nothing fits, only what helps is worth offering.
  if (wanted != null && mine.price != null && wanted > mine.price && !why && six.length) {
    const to = tidyUp('price', wanted);
    return { says, offer: { label: `Raise my cap to ${rupees(to)}`, act: { do: 'loosen', kind: 'price', to } } };
  }
  if (limits.avoid.includes(UNLISTED)) return { says, offer: { label: 'That was a mistake', act: { do: 'forget', name: UNLISTED } } };
  if (change?.kind === 'avoid') return { says, offer: { label: fixLabel('avoid', null, mine), act: { do: 'limits' } } };
  if (change) return { says, offer: { label: fixLabel(change.kind, change.to, mine), act: { do: 'loosen', kind: change.kind, to: change.to } } };
  if (instead) return { says, offer: { label: `See ${shortName(instead.name)}`, act: { do: 'open', dish: instead.id } } };
  // Under a reason why nothing fits, a button has to help with that.
  const once = why ? [] : limits.avoid.filter((a) => !mine.avoid.includes(a));
  return { says, offer: once.length ? { label: `Always avoid ${list(once)}`, act: { do: 'avoid', names: once } } : null };
}
/** Which of these dishes can be ordered, or why none of them can. */
function reasonOf(s: Said, found: Found, both: Limits, six: TableDish[]) {
  const { kitchen, dishes } = found;
  const wish = wishOf(s.topic, both.taste);
  // The server's words are about exactly these limits. While one is being moved, the dishes on the table say enough.
  if (!kitchen && found.about === spelled(both) && found.why) return { says: found.why.says, why: found.why, instead: found.why.instead };
  const l = { ...both, ...nextOf(s) };
  if (!kitchen) return { ...answer(six, l, wish), instead: null };
  // A menu is here as a whole, so nobody has to be asked.
  const where = { kitchen: kitchen.name, later: !!found.closed };
  if (!dishes.length) return { says: nowhere(wish, where, null, null), why: null, instead: null };
  const all = answer(dishes, l, wish, where);
  return { ...(all.why ? all : answer(six, l, wish)), instead: null };
}

const closedWords = (who: string, opens: string | null) =>
  `${who} is closed right now. ${opens ? `You can look around, and order from ${clockTime(Date.parse(opens))}.` : 'You can still look around.'}`;
const OUT: Notice = { text: "You've been signed out. Sign in to carry on.", tone: 'info' };
export const SLEEPY: Notice = { text: 'Twiggy was asleep and is waking up. This can take a minute.', tone: 'info' };
