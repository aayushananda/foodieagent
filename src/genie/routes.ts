import type { Express, RequestHandler, Response } from 'express';
import { z } from 'zod';
import { measureTurn, progressSent } from './metrics.ts';
import { Controller } from './controller.ts';
import type { Session } from './store.ts';
import { Problem } from '../errors.ts';

const input = z.strictObject({ id: z.uuid(), version: z.int().nonnegative(), text: z.string().trim().min(1).max(600) });
function start(res: Response) {
  res.set({ 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no', 'Cache-Control': 'no-store' });
  res.flushHeaders();
  const heartbeat = setInterval(() => {
    if (!res.destroyed && !res.writableEnded && !res.writableNeedDrain) res.write(': keep-alive\n\n');
  }, 25_000);
  heartbeat.unref();
  const stop = () => clearInterval(heartbeat);
  res.once('close', stop);
  res.once('finish', stop);
  return (name: string, data: object) => {
    if (!res.destroyed && !res.writableEnded) res.write('event: ' + name + '\ndata: ' + JSON.stringify(data) + '\n\n');
  };
}
export function chatRoutes(app: Express, auth: RequestHandler, json: RequestHandler, genie: Controller) {
  const session = (res: Response): Session => ({ owner: res.locals.principal.id, token: res.locals.token });
  app.get('/api/genie', auth, async (req, res) => {
    res.json(await genie.snapshot(session(res), req.socket.localPort!, res.locals.principal));
  });
  app.post('/api/genie/turn', auth, json, async (req, res) => {
    const event = input.parse(req.body);
    const send = start(res);
    try {
      await measureTurn(async () => {
        const result = await genie.turn(session(res), req.socket.localPort!, res.locals.principal, event,
          (tool, status) => {
            if (!res.destroyed && !res.writableEnded) progressSent();
            send('tool', { tool, status });
          }, {
            basket: cart => send('basket', cart), reply: text => send('reply', { text }),
          });
        send('state', result);
      });
    } catch (error) {
      send('interrupted', { code: error instanceof Problem ? error.code : 'CHECK_STATE' });
    } finally {
      res.end();
    }
  });
  const streams = new Set<Response>();
  let stopping = false;
  app.get('/api/genie/progress', auth, async (req, res) => {
    if (stopping || res.destroyed) { res.end(); return; }
    // The stream stays open until completion. Do not keep its socket idle after the final frame.
    res.shouldKeepAlive = false;
    streams.add(res);
    res.once('close', () => streams.delete(res));
    const send = start(res);
    const port = req.socket.localPort!;
    // At most one outstanding request. A reconnect reads the durable order again.
    for (let poll = 0; poll < 120 && !stopping && !res.destroyed; poll++) {
      try {
        const orders = await genie.progress(session(res), port);
        if (stopping || res.destroyed) break;
        for (const order of orders) send('order', order);
        if (orders.every(o => ['CANCELLED','DELIVERED'].includes(o.status))) break;
      } catch { break; }
      await new Promise<void>(resolve => {
        const done = () => { clearTimeout(timer); res.off('close', done); resolve(); };
        const timer = setTimeout(done, 5000);
        res.once('close', done);
      });
    }
    if (!res.writableEnded) res.end();
  });
  return function stopTracking() {
    stopping = true;
    for (const res of streams) res.end();
  };
}
