/**
 * Live order updates. One stream follows every order, and it is only open while one of them is on its way. When it drops it is
 * opened again. When it keeps dropping, the orders are asked for every ten seconds until it works again.
 */
import { pause, type Api, type Receipt } from './api.ts';

const SECOND = 1000;
const PAUSES = [1, 2, 4, 8, 15];
/** A stream that lasted this long was a good one, so the pauses start from the beginning again. */
const STEADY = 30 * SECOND;
/** The stream gives a sign of life every 15 seconds. */
const QUIET = 20 * SECOND;
const ENOUGH = 3;
const ASK = 10 * SECOND;

interface To {
  /** `asked` is the time of the question when these are all the orders there are, and not only the ones that changed. */
  news: (orders: Receipt[], asked?: number) => void;
  failed: (error: unknown) => void;
}

export function liveOrders(api: Pick<Api, 'watch' | 'orders' | 'glance'>, to: To) {
  /** Only the newest run may do anything. */
  let run = 0;
  let on = false;
  let stream = new AbortController();
  let nap = new AbortController();
  let asking: AbortController | null = null;
  let heard = 0;

  async function follow() {
    const mine = ++run;
    const over = () => mine !== run;
    const failed = (error: unknown) => over() || to.failed(error);
    const all = async (read: Promise<Receipt[] | null>) => {
      const asked = Date.now();
      await read.then((orders) => over() || !orders || to.news(orders, asked), failed);
    };
    async function ask(stop: AbortSignal) {
      while (!stop.aborted) {
        await all(api.glance(stop));
        await pause(ASK, stop);
      }
    }
    for (let failures = 0, tries = 0; !over(); tries++) {
      const began = (heard = Date.now());
      const { signal } = (stream = new AbortController());
      let open = false;
      await api.watch(signal, () => {
        heard = Date.now();
        if (open) return;
        open = true;
        asking = asking?.abort() ?? null;
        // Something may have happened while nobody was listening.
        if (tries) void all(api.orders());
      }, (orders) => over() || to.news(orders)).catch(failed);
      if (over()) return;
      // It was closed to open a new one at once.
      if (signal.aborted) continue;
      failures = open && Date.now() - began >= STEADY ? 1 : failures + 1;
      if (failures >= ENOUGH && !asking) void ask((asking = new AbortController()).signal);
      nap = new AbortController();
      await pause(PAUSES[Math.min(failures, PAUSES.length) - 1]! * SECOND * (1 + Math.random() / 4), nap.signal);
    }
  }

  return {
    /** Follows the orders, or stops. Saying the same thing again changes nothing. */
    follow(want: boolean) {
      if (want === on) return;
      on = want;
      if (on) return void follow();
      run++;
      stream.abort();
      nap.abort();
      asking = asking?.abort() ?? null;
    },
    /** The page is in sight again, or the network is back. Nothing waits any longer, and a stream that went quiet is opened again. */
    hurry() {
      nap.abort();
      if (Date.now() - heard > QUIET) stream.abort();
    },
  };
}
