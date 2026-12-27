import type { Express, RequestHandler, Response } from 'express';
import type { Pool, PoolClient } from 'pg';
import { z } from 'zod';
import { allergen } from '../catalog.ts';
import type { Commerce } from '../commerce.ts';
import { transaction } from '../db.ts';
import { Problem } from '../errors.ts';
import type { Hooks } from '../genie/client.ts';
import type { Provider } from '../genie/provider.ts';
import { Conversations, type Result, type Session } from '../genie/store.ts';
import { authenticate } from '../identity.ts';
import { id, inr, type Principal } from '../profile.ts';
import { stream } from '../stream.ts';
import { question, Table, type Answer } from './ask.ts';
import { lay } from './lay.ts';
import { searchArgs } from '../wants.ts';
import { active, asked, limits, orders, standing, talk, topic, tray, type Limits } from './shapes.ts';

const none: Limits = { price: null, minutes: null, taste: null, diet: 'any', avoid: [] };
/** The newest version of Genie's conversation that the page knows. */
const seen = z.int().nonnegative();
/** `skip` holds what they have had in front of them already, so that more dishes are always other dishes. */
const looking = z.strictObject({ limits, topic, skip: z.array(id).max(600).optional() });
const change = z.strictObject({
  dish: id, quantity: z.int().min(0).max(99),
  /** They have agreed to give up an order from another kitchen. */
  swap: z.boolean(), diet: limits.shape.diet, avoid: limits.shape.avoid, seen,
});
const reviewing = z.strictObject({ limits, seen });
const placing = z.strictObject({ review: z.uuid(), again: z.strictObject({ challenge: z.uuid(), total: inr }).optional(), seen });
const cancelling = z.strictObject({ order: z.uuid() });
const leavingOut = z.strictObject({ avoid: limits.shape.avoid, seen });

// The server saying no is an answer like any other. It isn't a failed request, and a browser shouldn't report it as one.
async function answer<T extends object>(res: Response, work: () => Promise<T>) {
  try {
    res.json(await work());
  } catch (error) {
    if (!(error instanceof Problem && (error.status === 409 || error.status === 404))) throw error;
    const { message: _message, ...refused } = error.body();
    res.json({ refused });
  }
}
const wait = (ms: number, res: Response) => new Promise<void>(resolve => {
  const done = () => { clearTimeout(timer); res.off('close', done); resolve(); };
  const timer = setTimeout(done, ms);
  res.once('close', done);
});

/** What the buttons of the web app call. Each one goes through the same functions as the MCP tools, so every check still applies. */
export function tableRoutes(app: Express, auth: RequestHandler, visitor: RequestHandler, json: RequestHandler,
                            commerce: Commerce, provider: Provider, hooks?: Hooks, answered?: (owner: string, answer: Answer) => void) {
  const { clock } = commerce;
  const pool: Pool = commerce.db;
  const read = <T>(work: (db: PoolClient) => Promise<T>) => transaction(pool, work);
  const store = new Conversations(pool);
  const table = new Table(commerce, store, provider, hooks);
  const user = (res: Response): Principal => res.locals.principal;
  const session = (res: Response): Session => ({ owner: user(res).id, token: res.locals.token });
  // The limits of this ask, for the server to check. If another window has told Genie about an allergy since, that counts too.
  async function within(res: Response, input: { diet: Limits['diet']; avoid: string[]; seen: number }) {
    const { state, version } = await store.read(user(res).id);
    const told = version === input.seen ? [] : state.filters?.exclude_allergens ?? [];
    return { diet: input.diet, avoid: [...new Set([...input.avoid, ...told])] };
  }

  // One request for everything a page needs when it starts. A visitor who isn't signed in gets a normal answer as well.
  app.get('/api/table/start', visitor, async (_req, res) => {
    const allergens = allergen.options;
    if (!res.locals.principal) {
      res.json({ allergens, me: null });
      return;
    }
    const owner = user(res).id;
    const { state, version } = await store.read(owner);
    res.json({ allergens, me: { ...await read(db => standing(db, clock, owner)), talk: talk(state, version) } });
  });

  app.post('/api/table/search', auth, json, async (req, res) => {
    const input = looking.parse(req.body);
    res.json(await read(db => lay(db, clock, user(res), input)));
  });
  app.get('/api/table/menu/:kitchen', auth, async (req, res) => {
    const kitchen = id.parse(req.params.kitchen);
    await answer(res, () => read(db => lay(db, clock, user(res), { limits: none, kitchen })));
  });

  app.get('/api/table/cart', auth, async (_req, res) => {
    res.json((await read(db => standing(db, clock, user(res).id))).cart);
  });
  // Takes the final quantity of a dish, so sending the same change twice does no harm.
  app.post('/api/table/cart', auth, json, async (req, res) => {
    const input = change.parse(req.body);
    const owner = user(res).id;
    const ask = asked(await within(res, input));
    const edit = async (last = false): Promise<Result<'view_cart'>> => {
      const cart = await commerce.execute('view_cart', owner, {}) as Result<'view_cart'>;
      const line = cart.lines.find(line => line.dish_id === input.dish);
      if ((line?.quantity ?? 0) === input.quantity) return cart;
      try {
        return await commerce.execute('add_to_cart', owner, {
          cart_id: cart.cart_id, expected_revision: cart.revision,
          ...(!line ? { dish_id: input.dish, quantity: input.quantity, switch_restaurant: input.swap }
            : input.quantity ? { operation: 'set', line_id: line.line_id, quantity: input.quantity }
            : { operation: 'remove', line_id: line.line_id }),
        }, undefined, ask) as Result<'add_to_cart'>;
      } catch (error) {
        // Something else changed the basket in between. The final quantity is still what they want.
        if (last || !(error instanceof Problem && error.code === 'STALE_CART')) throw error;
        return edit(true);
      }
    };
    await answer(res, async () => {
      const cart = await edit();
      return read(db => tray(db, clock, cart));
    });
  });

  app.post('/api/table/review', auth, json, async (req, res) => {
    const { limits, seen } = reviewing.parse(req.body);
    const { diet, avoid } = await within(res, { ...limits, seen });
    const { exclude_allergens, veg_only, jain_only, max_price_inr, max_eta_minutes } = searchArgs({ ...limits, avoid });
    await answer(res, async () => {
      const quote = await commerce.execute('preview_order', user(res).id,
        JSON.parse(JSON.stringify({ exclude_allergens, veg_only, jain_only, max_price_inr, max_eta_minutes })),
        undefined, asked({ diet, avoid })) as Result<'preview_order'>;
      const cart = await read(db => tray(db, clock, quote));
      return { ...cart, review: quote.confirmation_id, lasts: Date.parse(quote.expires_at) - Date.parse(cart.at) };
    });
  });
  app.post('/api/table/place', auth, json, async (req, res) => {
    const { review, again, seen } = placing.parse(req.body);
    const owner = user(res).id;
    // The review holds this ask's limits already. Only what Genie has been told since is new.
    const since = asked(await within(res, { diet: 'any', avoid: [], seen }));
    await answer(res, async () => {
      try {
        const order = await commerce.execute('place_order', owner, {
          confirmation_id: review, ...(again && { challenge_id: again.challenge, acknowledged_total_inr: again.total }),
        }, undefined, since) as Result<'place_order'>;
        return { order: order.order_id, orders: await read(db => orders(db, clock, owner)) };
      } catch (error) {
        if (!(error instanceof Problem && error.code === 'EXTRA_CONFIRMATION_REQUIRED')) throw error;
        return { again: { challenge: String(error.details.challenge_id), total: Number(error.details.total_inr) } };
      }
    });
  });

  app.get('/api/table/orders', auth, async (_req, res) => {
    res.json(await read(db => orders(db, clock, user(res).id)));
  });
  app.post('/api/table/cancel', auth, json, async (req, res) => {
    const { order } = cancelling.parse(req.body);
    await answer(res, async () => {
      await commerce.execute('cancel_order', user(res).id, { order_id: order });
      return { orders: await read(db => orders(db, clock, user(res).id)) };
    });
  });

  // One stream for all of a customer's orders. It says something only when an order has moved.
  const streams = new Set<Response>();
  let stopping = false;
  app.get('/api/table/orders/live', auth, async (_req, res) => {
    if (stopping || res.destroyed) { res.end(); return; }
    streams.add(res);
    res.once('close', () => streams.delete(res));
    const send = stream(res);
    const last = new Map<string, string>();
    // After a quarter of an hour the page connects again.
    for (let round = 0; round < 300 && !stopping && !res.destroyed; round++) {
      try {
        // Signing out anywhere ends this too.
        if (!await authenticate(pool, 'Bearer ' + res.locals.token, true)) break;
        const now = await read(db => orders(db, clock, user(res).id));
        const news = now.filter(order => last.get(order.id) !== order.status);
        for (const order of news) last.set(order.id, order.status);
        if (news.length) send('orders', news);
        if (!now.some(active)) break;
      } catch { break; }
      await wait(3000, res);
    }
    if (!res.writableEnded) res.end();
  });

  app.post('/api/table/ask', auth, json, async (req, res) => {
    const input = question.parse(req.body);
    const gone = new AbortController();
    res.once('close', () => gone.abort());
    const send = stream(res);
    try {
      const result = await table.ask(session(res), user(res), req.socket.localPort!, input, send, gone.signal);
      if (result) {
        answered?.(user(res).id, result);
        send('answer', result);
      }
    } catch (error) {
      send('problem', { code: error instanceof Problem ? error.code : 'SERVICE_UNAVAILABLE' });
    } finally {
      res.end();
    }
  });
  app.post('/api/table/avoid', auth, json, async (req, res) => {
    const input = leavingOut.parse(req.body);
    res.json(await table.leaveOut(session(res), user(res), req.socket.localPort!, input));
  });
  app.post('/api/table/stop', auth, json, async (req, res) => {
    res.json(await table.stop(session(res), user(res), req.socket.localPort!));
  });

  return function stopStreams() {
    stopping = true;
    for (const res of streams) res.end();
  };
}
