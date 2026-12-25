/**
 * Every call to the server, one function each. Timeouts, retries, cancelling and caching live here and nowhere else.
 * A read that a newer one has replaced comes back as `null`. That is not an error, so there is nothing to show.
 */
import type { Answer, Question } from '../../../src/table/ask.ts';
import type { Laid } from '../../../src/table/lay.ts';
import type { Limits, Person, Receipt, Standing, Talk, Topic, Tray } from '../../../src/table/shapes.ts';

export type { Answer, Laid, Person, Question, Receipt, Talk, Topic, Tray };
export type Asked = Limits;
export type Me = Standing & { talk: Talk };
export type Review = Tray & { review: string; lasts: number };
export type Placed = { order: string; orders: Receipt[] };
export type Again = { challenge: string; total: number };
export type Change = { dish: string; quantity: number; swap: boolean; diet: Limits['diet']; avoid: string[]; seen: number };
export type Profile = Partial<Pick<Person, 'diet' | 'allergens'> & { city: string; budget: number; address: string }>;
export type SignUp = { email: string; password: string; address: string; city: string; diet: Person['diet']; allergens: string[]; budget: number };

/** The server said no. `code` is for choosing the words, never for showing. */
export class Refusal extends Error {
  code: string;
  details: { conflicting_allergens?: string[]; total_inr?: number; cap_inr?: number | null; opens_at?: string | null };
  constructor({ code, ...details }: { code: string }) {
    super(code);
    this.code = code;
    this.details = details;
  }
}
/** No answer came back, so nobody knows whether the server did anything. */
export class Unreachable extends Error {}
export class SignedOut extends Error {}
/** Genie went quiet for too long. */
export class Silent extends Error {}

const SECOND = 1000;
const READ = 10 * SECOND;
/** A sleeping server can take two minutes to answer the first request. */
const WRITE = 120 * SECOND;
const PAUSES = [500, 1500];
const SLOW = 4 * SECOND;
const QUIET = 30 * SECOND;
/** The streams send a sign of life every 15 seconds. */
const DROPPED = 40 * SECOND;
const KEEP = { search: 60 * SECOND, menu: 300 * SECOND };

export const pause = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    if (signal?.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done);
  });
const headers = { 'Content-Type': 'application/json', 'X-Twiggy-Web': '1' };
const request = (path: string, body?: object, method = body ? 'POST' : 'GET'): [string, RequestInit] => [
  path,
  { method, headers, redirect: 'error', ...(body && { body: JSON.stringify(body) }) },
];
const lost = (status: number) => status === 502 || status === 503 || status === 504;

async function verdict(res: Response): Promise<never> {
  if (lost(res.status)) throw new Unreachable();
  const body = (await res.json().catch(() => null)) as { code?: string } | null;
  if (res.status === 401 && body?.code !== 'INVALID_LOGIN') throw new SignedOut();
  throw new Refusal({ code: body?.code ?? 'UNKNOWN' });
}

/** Reads an event stream until it ends. `heard` runs for every sign of life. */
async function events(res: Response, heard: () => void, each: (name: string, data: unknown) => void) {
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let rest = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    heard();
    const blocks = (rest + value).split('\n\n');
    rest = blocks.pop()!;
    for (const block of blocks) {
      const found = /^event: (.*)\ndata: (.*)$/.exec(block);
      if (found) each(found[1]!, JSON.parse(found[2]!));
    }
  }
}

export function createApi(slow: (waiting: boolean) => void) {
  const kept = new Map<string, { at: number; value: unknown }>();
  const running = new Map<string, { key: string; stop: AbortController; answer: Promise<unknown> }>();
  let waiting = 0;
  let heard = false;
  let waking: Promise<boolean> | null = null;

  /** Counts requests that take longer than four seconds, so the page can say why. */
  async function patiently<T>(work: Promise<T>): Promise<T> {
    let late = false;
    const timer = setTimeout(() => {
      late = true;
      if (!waiting++) slow(true);
    }, SLOW);
    try {
      return await work;
    } finally {
      clearTimeout(timer);
      if (late && !--waiting) slow(false);
    }
  }

  /** One try. Only an answer from Twiggy itself counts as one. */
  async function once<T>(call: [string, RequestInit], limit: number, signal?: AbortSignal): Promise<T> {
    const stop = new AbortController();
    const leave = () => stop.abort();
    signal?.addEventListener('abort', leave);
    if (signal?.aborted) leave();
    const timer = setTimeout(leave, limit);
    try {
      const res = await fetch(call[0], { ...call[1], signal: stop.signal }).catch(() => {
        throw new Unreachable();
      });
      if (!res.ok) await verdict(res);
      heard = true;
      if (res.status === 204) return undefined as T;
      const body = await res.json().catch(() => {
        throw new Unreachable();
      });
      if (body?.refused) throw new Refusal(body.refused);
      return body;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', leave);
    }
  }

  async function thrice<T>(call: [string, RequestInit], signal?: AbortSignal): Promise<T> {
    for (let tries = 0; ; tries++) {
      try {
        return await once<T>(call, READ, signal);
      } catch (error) {
        const next = PAUSES[tries];
        if (!(error instanceof Unreachable) || next === undefined || signal?.aborted) throw error;
        await pause(next + Math.random() * 250, signal);
      }
    }
  }

  /** Asks every five seconds whether the server is awake yet, for two minutes at most. Everyone who waits shares it. */
  function awake(): Promise<boolean> {
    waking ??= (async () => {
      for (let tries = 0; tries < 24; tries++) {
        try {
          await once(request('/healthz'), 5 * SECOND);
          return true;
        } catch {
          await pause(5 * SECOND);
        }
      }
      return false;
    })().finally(() => {
      waking = null;
    });
    return waking;
  }

  async function read<T>(call: [string, RequestInit], signal?: AbortSignal): Promise<T> {
    try {
      return await thrice<T>(call, signal);
    } catch (error) {
      if (!(error instanceof Unreachable) || signal?.aborted || !(await awake()) || signal?.aborted) throw error;
      return thrice<T>(call, signal);
    }
  }

  /** Runs only the newest request of each kind. The same one again shares the answer that is on its way, or a recent one. */
  function newest<T>(kind: string, key: string, keep: number, work: (signal: AbortSignal) => Promise<T>): Promise<T | null> {
    const before = running.get(kind);
    if (before?.key === key) return before.answer as Promise<T | null>;
    before?.stop.abort();
    running.delete(kind);
    const saved = kept.get(kind + key);
    if (saved && Date.now() - saved.at < keep) return Promise.resolve(saved.value as T);
    const stop = new AbortController();
    const answer = work(stop.signal)
      .then(
        (value) => {
          if (stop.signal.aborted) return null;
          if (keep) {
            for (const [name, old] of kept) if (Date.now() - old.at > KEEP.menu) kept.delete(name);
            kept.set(kind + key, { at: Date.now(), value });
          }
          return value;
        },
        (error: unknown) => {
          if (stop.signal.aborted) return null;
          throw error;
        },
      )
      .finally(() => {
        if (running.get(kind)?.stop === stop) running.delete(kind);
      });
    running.set(kind, { key, stop, answer });
    return answer;
  }
  let made = 0;
  /** Never shared and never kept, because it can be out of date a moment later. */
  const fresh = <T>(kind: string, call: [string, RequestInit]) =>
    newest<T>(kind, String(++made), 0, (signal) => patiently(read<T>(call, signal)));
  /** The browser finishes these even when the page is gone, because people leave right after a press. */
  const write = <T>([path, init]: [string, RequestInit]) => patiently(once<T>([path, { ...init, keepalive: true }], WRITE));

  return {
    start: () => patiently(read<{ allergens: string[]; me: Me | null }>(request('/api/table/start'))),
    /**
     * `skip` has the dishes they have seen already, so that none comes twice. The server adds the limits in their account by
     * itself, so an answer only counts for one version of the account.
     */
    search: (want: { limits: Limits; topic: Topic; skip?: string[] }, profile: number) =>
      newest('search', profile + JSON.stringify(want), KEEP.search, (signal) => patiently(read<Laid>(request('/api/table/search', want), signal))),
    menu: (kitchen: string) =>
      newest('menu', kitchen, KEEP.menu, (signal) => patiently(read<Laid>(request(`/api/table/menu/${encodeURIComponent(kitchen)}`), signal))),

    cart: () => fresh<Tray>('cart', request('/api/table/cart')),
    /** Sends the final quantity of one dish, never "one more". */
    change: (change: Change) => write<Tray>(request('/api/table/cart', change)),
    review: (want: { limits: Limits; seen: number }, revision: string) =>
      newest('review', revision + JSON.stringify(want), 0, (signal) => patiently(read<Review>(request('/api/table/review', want), signal))),
    /** The only write that may be repeated. The server places each review at most once. */
    place: (review: string, seen: number, again?: Again) =>
      patiently(thrice<Placed & { again?: Again }>(request('/api/table/place', { review, seen, ...(again && { again }) }))),
    orders: () => fresh<Receipt[]>('orders', request('/api/table/orders')),
    /** The same in one quiet try, for asking again and again. */
    glance: (signal: AbortSignal) => once<Receipt[]>(request('/api/table/orders'), READ, signal),
    cancel: (order: string) => write<{ orders: Receipt[] }>(request('/api/table/cancel', { order })),
    /** Follows every order until the stream ends. Throws when it drops. `heard` runs when it opens and at every sign of life. */
    async watch(signal: AbortSignal, heard: () => void, news: (orders: Receipt[]) => void) {
      const stop = new AbortController();
      const leave = () => stop.abort();
      signal.addEventListener('abort', leave);
      let timer = setTimeout(leave, DROPPED);
      const alive = () => {
        clearTimeout(timer);
        timer = setTimeout(leave, DROPPED);
        heard();
      };
      try {
        const [path, init] = request('/api/table/orders/live');
        const res = await fetch(path, { ...init, signal: stop.signal });
        if (!res.ok) await verdict(res);
        alive();
        await events(res, alive, (name, data) => name === 'orders' && !signal.aborted && news(data as Receipt[]));
      } catch (error) {
        if (!signal.aborted) throw error instanceof SignedOut ? error : new Unreachable();
      } finally {
        clearTimeout(timer);
        signal.removeEventListener('abort', leave);
      }
    },

    /** Sends words that someone typed. `step` hears about each tool, whether it only looks something up, and `null` while Genie is thinking. */
    ask(question: Question, step: (tool: string | null, lookup: boolean) => void): Promise<Answer | null> {
      return newest('ask', String(++made), 0, async (signal) => {
        if ((!heard || waking) && !(await awake())) throw new Unreachable();
        const stop = new AbortController();
        const leave = () => stop.abort();
        signal.addEventListener('abort', leave);
        if (signal.aborted) leave();
        let silent = false;
        const hush = () => {
          silent = true;
          leave();
        };
        let timer = setTimeout(hush, QUIET);
        let answered!: (answer: Answer) => void;
        const answer = new Promise<Answer>((resolve) => (answered = resolve));
        try {
          const [path, init] = request('/api/table/ask', question);
          // Genie may think for a while. Only a server that says nothing at all is asleep.
          const res = await patiently(fetch(path, { ...init, signal: stop.signal }));
          if (!res.ok) await verdict(res);
          const stream = events(res, () => undefined, (name, data) => {
            clearTimeout(timer);
            timer = setTimeout(hush, QUIET);
            if (name === 'step') {
              const { tool, lookup = false } = data as { tool: string | null; lookup?: boolean };
              step(tool, lookup);
            }
            if (name === 'answer') answered(data as Answer);
            if (name === 'problem') throw new Refusal(data as { code: string });
          });
          // The answer counts as soon as it is here. A stream that ends without one was cut off.
          return await Promise.race([answer, stream.then(() => Promise.reject(new Unreachable()))]);
        } catch (error) {
          if (silent) throw new Silent();
          throw error instanceof Refusal || error instanceof SignedOut ? error : new Unreachable();
        } finally {
          clearTimeout(timer);
          signal.removeEventListener('abort', leave);
        }
      });
    },
    /** What is left out in this chat. The answer has what Genie knows now. */
    leaveOut: (avoid: string[], seen: number) => write<Me['talk']>(request('/api/table/avoid', { avoid, seen })),
    /** Ends what Genie is doing, on both sides, and says what the order and the orders look like now. */
    stop(): Promise<Me | null> {
      running.get('ask')?.stop.abort();
      running.delete('ask');
      return fresh<Me>('stop', request('/api/table/stop', {}));
    },
    get asking() {
      return running.has('ask');
    },

    signIn: (email: string, password: string) => write<unknown>(request('/api/auth/login', { email, password })),
    signUp: (account: SignUp) => write<unknown>(request('/api/auth/signup', account)),
    signOut: () => write<unknown>(request('/api/auth/logout', {})),
    save: (change: Profile) => write<Omit<Person, 'key' | 'name'>>(request('/api/profile', change, 'PATCH')),

    /** Drops one kind of request that nobody waits for any more. */
    drop(kind: 'search' | 'menu' | 'review') {
      running.get(kind)?.stop.abort();
      running.delete(kind);
    },
    /** Someone else, or another city. Nothing that was fetched before may be used again. */
    forget() {
      for (const { stop } of running.values()) stop.abort();
      running.clear();
      kept.clear();
    },
    /** A kitchen has closed, so what was fetched before is wrong now. */
    outdate: () => kept.clear(),
  };
}
export type Api = ReturnType<typeof createApi>;
