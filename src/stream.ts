import type { Response } from 'express';

/** Starts an event stream. Never compressed or held back, and quiet moments still send a sign of life. */
export function stream(res: Response) {
  res.set({ 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no', 'Cache-Control': 'no-store' });
  // Do not keep the socket idle after the last event.
  res.shouldKeepAlive = false;
  res.flushHeaders();
  const write = (text: string) => {
    if (!res.destroyed && !res.writableEnded) res.write(text);
  };
  const beat = setInterval(() => { if (!res.writableNeedDrain) write(': still here\n\n'); }, 15_000);
  beat.unref();
  const stop = () => clearInterval(beat);
  res.once('close', stop);
  res.once('finish', stop);
  return (name: string, data: object) => write('event: ' + name + '\ndata: ' + JSON.stringify(data) + '\n\n');
}
