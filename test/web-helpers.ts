import type { TestContext } from 'node:test';
import { createTwiggy } from '../web/src/twiggy/actions.ts';
import type { Laid, Me, Person, Receipt, Talk, Tray } from '../web/src/twiggy/api.ts';
import { dishFrom } from '../web/src/twiggy/convert.ts';
import { besideOf, billOf, dishesOf, phaseOf } from '../web/src/twiggy/state.ts';

export interface Call {
  path: string; method: string; body: any; keepalive: boolean; cancelled: boolean; done: boolean;
  answer: (data: unknown, status?: number) => void;
  /** Starts an event stream. */
  open: () => { send: (name: string, data: object) => void; beat: () => void; end: () => void; drop: () => void };
  fail: () => void;
}

/** A server made of nothing but waiting requests, with a clock that only moves when it is told to. */
export function fakeServer(t: TestContext, reply?: (call: Call) => void) {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: Date.parse('2026-12-21T19:30:00+05:30') });
  t.mock.method(Math, 'random', () => 0);
  const calls: Call[] = [];
  t.mock.method(globalThis, 'fetch', (path: string, init: RequestInit = {}) => new Promise<Response>((resolve, reject) => {
    let cut: () => void = () => {};
    const call: Call = {
      path, method: init.method ?? 'GET', body: init.body ? JSON.parse(String(init.body)) : undefined,
      keepalive: !!init.keepalive, cancelled: false, done: false,
      answer(data, status = 200) {
        call.done = true;
        resolve(new Response(status === 204 ? null : JSON.stringify(data), { status }));
      },
      open() {
        let to!: ReadableStreamDefaultController<Uint8Array>;
        const body = new ReadableStream<Uint8Array>({ start(controller) { to = controller; } });
        const write = (text: string) => to.enqueue(new TextEncoder().encode(text));
        cut = () => to.error(new Error('cut'));
        resolve(new Response(body, { status: 200 }));
        return {
          send: (name, data) => write('event: ' + name + '\ndata: ' + JSON.stringify(data) + '\n\n'),
          beat: () => write(': still here\n\n'), end: () => { call.done = true; to.close(); }, drop: () => { call.done = true; cut(); },
        };
      },
      fail: () => { call.done = true; reject(new TypeError('Failed to fetch')); },
    };
    const leave = () => {
      if (call.done) return;
      call.cancelled = true;
      cut();
      reject(new DOMException('This operation was aborted', 'AbortError'));
    };
    if (init.signal?.aborted) leave();
    init.signal?.addEventListener('abort', leave);
    calls.push(call);
    reply?.(call);
  }));
  /** Lets everything that is ready happen. */
  const settle = async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve)); };
  /** Moves the clock, in steps small enough for one timer to start the next. */
  const pass = async (ms: number, step = 250) => {
    await settle();
    for (let left = ms; left > 0; left -= step) {
      t.mock.timers.tick(Math.min(step, left));
      await settle();
    }
  };
  return { calls, settle, pass, paths: () => calls.map(call => call.path.replace('/api/table/', '')) };
}

type Plate = Laid['dishes'][number];
export const plate = (id: string, more: Partial<Plate> = {}): Plate => ({
  id, name: 'Kadai Paneer (Regular)', kitchen_id: 'R1', kitchen: 'Tadka Cafe 73', cuisine: 'North Indian', price: 272, minutes: 27,
  rating: 4.4, mark: 'veg', spice: 4, jain: false, allergens: ['dairy'], ...more,
});
/** Two kitchens with four dishes each. */
export const menu = [
  plate('paneer'), plate('naan', { name: 'Butter Naan', price: 60, minutes: 20, spice: 0, allergens: ['gluten'] }),
  plate('dal', { name: 'Dal Tadka', price: 180, minutes: 22, spice: 2, allergens: [], jain: true }),
  plate('lassi', { name: 'Sweet Lassi', price: 90, minutes: 18, spice: 0 }),
  ...['jamun','dosa','idli','biryani'].map((id, i) => plate(id, {
    name: { jamun: 'Gulab Jamun', dosa: 'Masala Dosa', idli: 'Idli Sambar', biryani: 'Paneer Biryani' }[id], kitchen_id: 'R2', kitchen: 'Dosa Junction 7',
    cuisine: id === 'jamun' ? 'Desserts' : 'South Indian', price: 100 + i * 60, minutes: 24 + i, spice: i, allergens: id === 'jamun' ? ['dairy','gluten'] : [],
  })),
];

/** An order as the server describes it. */
export const receipt = (id: string, status: Receipt['status'], more: Partial<Receipt> = {}): Receipt => ({
  id: id.repeat(8) + '-0000-4000-8000-00000000000' + id, city: 'Bengaluru', kitchen_id: 'R1', kitchen: 'Tadka Cafe 73',
  lines: [{ dish: menu[0]!, quantity: 1 }], total: 272, minutes: 27, placed_at: '2026-12-21T14:00:00.000Z', status,
  can_cancel: status === 'PLACED' || status === 'ACCEPTED', review: 'r' + id, ...more,
});

/**
 * The same clock and requests, with a small Twiggy behind them that keeps one basket and its orders. A test can hold back
 * the requests it wants to answer itself.
 */
export function pretend(t: TestContext, more: { person?: Partial<Person>; signedIn?: boolean; orders?: Receipt[] } = {}) {
  const now = () => new Date(Date.now()).toISOString();
  const db = {
    /** The kitchens that are closed, and when each one opens. */
    shut: new Map<string, string | null>(),
    signedIn: more.signedIn ?? true, carts: 1, revision: 0, lines: [] as Tray['lines'], orders: more.orders ?? [], reviews: new Map<string, string>(),
    talk: { version: 0, avoid: [], words: [] } as Talk,
    person: {
      key: 'k1', name: 'Asha', diet: 'nonveg', allergens: [], city: 'Bengaluru', budget: 21_474_836.47, address: '12 Sample Street', profile_revision: 1,
      ...more.person,
    } as Person,
  };
  const version = () => [db.carts, db.revision, db.person.profile_revision].join();
  const tray = (): Tray => ({
    id: 'c' + db.carts, number: 'N' + db.carts, revision: db.revision, profile_revision: db.person.profile_revision,
    kitchen_id: db.lines[0]?.dish.kitchen_id ?? null, kitchen: db.lines[0]?.dish.kitchen ?? null, lines: db.lines, at: now(),
    total: db.lines.reduce((sum, l) => sum + l.dish.price * l.quantity, 0), minutes: db.lines.length ? Math.max(...db.lines.map(l => l.dish.minutes)) : null,
  });
  const me = (): Me => ({ person: db.person, cart: tray(), orders: db.orders, talk: db.talk });
  const laid = (dishes: Plate[], more: Partial<Laid> = {}): Laid =>
    ({ dishes, fixed: dishes.length, kitchen: null, topic: {}, checked: menu.length, fit: dishes.length, more: false, closed: false, opens: null, why: null, ...more });
  const refuse = (code: string, more: object = {}) => ({ refused: { code, ...more } });
  function answer({ path, method, body }: Call): unknown {
    const to = method + ' ' + path.replace(/^\/api\/(table\/)?/, '');
    if (to.startsWith('GET menu/')) {
      const dishes = menu.filter(d => d.kitchen_id === to.slice(9));
      const { kitchen_id: id, kitchen: name } = dishes[0]!;
      return laid(dishes, { fixed: 0, kitchen: { id, name }, closed: db.shut.has(id), opens: db.shut.get(id) ?? null });
    }
    switch (to) {
      case 'GET start': return { allergens: ['dairy','egg','gluten','peanut','tree_nut'], me: db.signedIn ? me() : null };
      // The real one adds the limits in the account to those of this ask as well.
      case 'POST search': return laid(menu.filter(d => d.price <= Math.min(body.limits.price ?? Infinity, db.person.budget ?? Infinity)));
      case 'GET cart': return tray();
      case 'POST stop': return me();
      case 'POST avoid': return (db.talk = { ...db.talk, version: db.talk.version + 1, avoid: body.avoid });
      case 'GET orders': return db.orders;
      case 'POST cart': {
        const dish = menu.find(d => d.id === body.dish)!;
        const has = db.lines.find(l => l.dish.id === body.dish);
        if (db.shut.has(dish.kitchen_id)) return refuse('RESTAURANT_CLOSED', { opens_at: db.shut.get(dish.kitchen_id) });
        if (db.lines.length && db.lines[0]!.dish.kitchen_id !== dish.kitchen_id && !body.swap) return refuse('MULTIPLE_RESTAURANTS');
        if (db.lines[0]?.dish.kitchen_id !== dish.kitchen_id) db.lines = [];
        db.revision++;
        db.lines = (has ? db.lines.map(l => l === has ? { ...l, quantity: body.quantity } : l) : [...db.lines, { dish, quantity: body.quantity }])
          .filter(l => l.quantity > 0);
        return tray();
      }
      case 'POST review': {
        const review = 'review-' + (db.reviews.size + 1);
        db.reviews.set(review, version());
        return { ...tray(), review, lasts: 300_000 };
      }
      case 'POST place': {
        const before = db.orders.find(o => o.review === body.review);
        if (before) return { order: before.id, orders: db.orders };
        if (db.reviews.get(body.review) !== version()) return refuse('STALE_PREVIEW');
        const { lines, total, minutes, kitchen, kitchen_id } = tray();
        const id = `${db.orders.length + 1}`.padStart(8, '0') + '-0000-4000-8000-00000000000' + (db.orders.length + 1);
        db.orders = [{ id, city: db.person.city, kitchen_id: kitchen_id!, kitchen: kitchen!, lines, total, minutes: minutes!, placed_at: now(),
          status: 'PLACED', can_cancel: true, review: body.review }, ...db.orders];
        db.lines = [];
        db.carts++;
        db.revision = 0;
        return { order: id, orders: db.orders };
      }
      case 'POST cancel':
        db.orders = db.orders.map(o => o.id === body.order ? { ...o, status: 'CANCELLED', can_cancel: false } : o);
        return { orders: db.orders };
      case 'PATCH profile': {
        const { budget, ...rest } = body;
        db.person = { ...db.person, ...rest, ...(budget !== undefined && { budget }), profile_revision: db.person.profile_revision + 1 };
        if (body.city && !body.address) db.person.address = null;
        return db.person;
      }
      case 'POST auth/login': case 'POST auth/signup':
        db.signedIn = true;
        return {};
      case 'POST auth/logout':
        db.signedIn = false;
        return {};
    }
    throw new Error('Nobody answers ' + to);
  }
  const held = new Set<string>();
  /** Calls whose path contains one of these words wait until the test answers them. */
  const hold = (...words: string[]) => words.forEach(word => held.add(word));
  const server = fakeServer(t, call => {
    if (call.path.includes('orders/live') || [...held].some(word => (call.method + ' ' + call.path).includes(word))) return;
    call.answer(db.signedIn || /start|auth/.test(call.path) ? answer(call) : { code: 'INVALID_TOKEN' }, db.signedIn || /start|auth/.test(call.path) ? 200 : 401);
  });
  return {
    ...server, db, hold, me, tray, laid,
    release: () => held.clear(),
    /** The answer the small Twiggy would have given to a request that was held back. */
    reply: (call: Call) => call.answer(answer(call)),
    to: (path: string, method?: string) => server.calls.filter(call => call.path === '/api/table/' + path && (!method || call.method === method)),
  };
}
/** Opens the page as someone who is signed in. */
export async function visit(t: TestContext, more: Parameters<typeof pretend>[1] = {}) {
  const kitchen = pretend(t, more);
  const twiggy = createTwiggy();
  const stop = twiggy.start();
  t.after(stop);
  await kitchen.pass(10);
  const look = () => {
    const s = twiggy.read();
    return { ...s, bill: billOf(s, phaseOf(s)), six: dishesOf(s), beside: besideOf(s).map(d => d.id) };
  };
  return { ...kitchen, ...twiggy.does, subscribe: twiggy.subscribe, start: twiggy.start, stop, look, dish: (id: string) => dishFrom(menu.find(d => d.id === id)!) };
}
