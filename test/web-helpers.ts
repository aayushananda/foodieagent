import type { TestContext } from 'node:test';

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
