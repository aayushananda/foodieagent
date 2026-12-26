/** The free server sleeps after 15 quiet minutes, and whoever opens the page then waits for it or sees an error. */
const every = 10 * 60_000;
const hourInIndia = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', hourCycle: 'h23' });
/** From 8 in the morning to midnight, India time. */
const awake = (now: Date) => Number(hourInIndia.format(now)) >= 8;

type Options = { site?: string | undefined; testing?: boolean; now?: () => Date; open?: (url: string) => Promise<unknown> };
/**
 * Opens the server's own public address every ten minutes during the day, so that the host sees a visitor. `/healthz` asks the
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
