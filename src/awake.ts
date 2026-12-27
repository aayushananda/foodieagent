/** The free server sleeps after 15 quiet minutes, and whoever opens the page then waits for it or sees an error. */
const every = 10 * 60_000;
const inIndia = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' });
/**
 * Whether the server should be awake now. All of this is India time. Until 31 December 2026 it never sleeps. In January it sleeps from 3 to 6
 * in the morning, because another service shares the 750 free hours of a month. After that it is awake from 8 to midnight, as it was before.
 * `.github/workflows/wake.yml` has the same hours, and a test compares the two.
 */
export function awake(now: Date): boolean {
  const { year, month, day, hour } = Object.fromEntries(inIndia.formatToParts(now).map(({ type, value }) => [type, value])) as Record<'year' | 'month' | 'day' | 'hour', string>;
  const [date, h] = [`${year}-${month}-${day}`, Number(hour)];
  if (date <= '2026-12-31') return true;
  if (date <= '2027-01-31') return h < 3 || h >= 6;
  return h >= 8;
}

type Options = { site?: string | undefined; testing?: boolean; now?: () => Date; open?: (url: string) => Promise<unknown> };
/**
 * Opens the server's own public address every ten minutes while it should be awake, so that the host sees a visitor. `/healthz` asks the
 * database nothing. Only the host sets `RENDER_EXTERNAL_URL`, so nothing happens on anybody's computer. Returns what stops it.
 */
export function stayAwake({
  site = process.env.RENDER_EXTERNAL_URL, testing = process.env.NODE_TEST_CONTEXT !== undefined, now = () => new Date(),
  open = async url => { await (await fetch(url, { signal: AbortSignal.timeout(20_000) })).body?.cancel(); },
}: Options = {}): () => void {
  if (!site || testing) return () => {};
  const url = new URL('/healthz', site).href;
  const timer = setInterval(() => {
    // One visit that fails does no harm, and the next one follows.
    if (awake(now())) void open(url).catch(() => {});
  }, every);
  timer.unref();
  return () => clearInterval(timer);
}
