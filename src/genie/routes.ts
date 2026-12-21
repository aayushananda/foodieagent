import type { Express, RequestHandler, Response } from 'express';
import { z } from 'zod';
import { Controller } from './controller.ts';
import type { Session } from './store.ts';
import { Problem } from '../errors.ts';

const input = z.strictObject({ id: z.uuid(), version: z.int().nonnegative(), text: z.string().trim().min(1).max(600) });
function start(res: Response) {
  res.set({ 'Content-Type': 'text/event-stream', 'X-Accel-Buffering': 'no', 'Cache-Control': 'no-store' });
  res.flushHeaders();
  return (name: string, data: object) => {
    if (!res.destroyed) res.write('event: ' + name + '\ndata: ' + JSON.stringify(data) + '\n\n');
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
      const result = await genie.turn(session(res), req.socket.localPort!, res.locals.principal, event,
        (tool, status) => send('tool', { tool, status }), {
          basket: cart => send('basket', cart), reply: text => send('reply', { text }),
        });
      send('state', result);
    } catch (error) {
      send('interrupted', { code: error instanceof Problem ? error.code : 'CHECK_STATE' });
    } finally {
      res.end();
    }
  });
  app.get('/api/genie/progress', auth, async (req, res) => {
    const send = start(res);
    let timer: NodeJS.Timeout | undefined;
    const port = req.socket.localPort!;
    res.once('close', () => clearTimeout(timer));
    // At most one outstanding request. A reconnect reads the durable order again.
    for (let poll = 0; poll < 120 && !res.destroyed; poll++) {
      try {
        const order = await genie.progress(session(res), port);
        if (!order) break;
        send('order', order);
        if (res.destroyed || ['CANCELLED','DELIVERED'].includes(order.status)) break;
      } catch { break; }
      await new Promise<void>(resolve => {
        const done = () => { res.off('close', done); resolve(); };
        timer = setTimeout(done, 5000);
        res.once('close', done);
      });
    }
    res.end();
  });
}
