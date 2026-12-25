import { isDeepStrictEqual } from 'node:util';
import type { PoolClient } from 'pg';
import type { z } from 'zod';
import { evaluate, readBasket, requireEligible } from './cart.ts';
import type { Cart, Constraints, placeInput } from './contract.ts';
import { Problem } from './errors.ts';
import type { Clock } from './policy.ts';
import { publicProfile, type Principal } from './profile.ts';

type Placement = z.infer<typeof placeInput>;
type Quote = {
  genie: boolean;
  confirmation_id: string; terms: Cart; constraints_json: Constraints;
  expires_at: Date; challenge_id: string | null; profile_snapshot: ReturnType<typeof publicProfile> | null;
};
type Order = { order_id: string; terms: Cart; placed_at: Date; cancelled_at: Date | null };

export async function preview(db: PoolClient, clock: Clock, user: Principal, constraints: Constraints, genie = false) {
  const state = await evaluate(db, clock, user, await readBasket(db, user.id), constraints);
  requireEligible(state, genie);
  const { cart, now } = state;
  const expires = new Date(now.getTime() + 300_000);
  const { rows: [quote] } = await db.query(`
    INSERT INTO quotes (owner,cart_id,revision,terms,constraints_json,expires_at,profile_snapshot,genie)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING confirmation_id`,
  [user.id, cart.cart_id, cart.revision, cart, constraints, expires, publicProfile(user), genie]);
  return { ...cart, confirmation_id: quote.confirmation_id, expires_at: expires.toISOString(), constraints };
}

export function receipt(order: Order, now: Date) {
  const elapsed = now.getTime() - order.placed_at.getTime();
  const duration = order.terms.eta_minutes! * 60_000;
  const status = order.cancelled_at ? 'CANCELLED' :
    elapsed >= duration ? 'DELIVERED' :
    elapsed >= duration * 0.75 ? 'OUT_FOR_DELIVERY' :
    elapsed >= 60_000 ? 'PREPARING' :
    elapsed >= 15_000 ? 'ACCEPTED' : 'PLACED';
  return {
    ...order.terms, order_id: order.order_id, status, placed_at: order.placed_at.toISOString(),
    cancelled_at: order.cancelled_at?.toISOString() ?? null,
    can_cancel: status === 'PLACED' || status === 'ACCEPTED',
  };
}

function checkAcknowledgement(quote: Quote, request: Placement) {
  if (quote.terms.requires_extra_confirmation) {
    if (!quote.challenge_id || request.challenge_id !== quote.challenge_id ||
        request.acknowledged_total_inr !== quote.terms.total_inr) {
      throw new Problem('INVALID_ACKNOWLEDGEMENT', 'Ask the customer to say yes to this exact total, then send it as acknowledged_total_inr together with the challenge_id.');
    }
  } else if (request.challenge_id || request.acknowledged_total_inr !== undefined) {
    throw new Problem('UNEXPECTED_ACKNOWLEDGEMENT', 'This order needs no second yes. Send only the confirmation_id.', 400);
  }
}

// Return a Problem only when a newly issued challenge must commit without placing anything.
// Every other error throws and rolls back.
// `avoid` comes with the web app's own button. It holds allergies that came up after the review.
export async function place(db: PoolClient, clock: Clock, user: Principal, input: Placement, genie = false, avoid?: string[]) {
  const keys = [user.id, input.confirmation_id];
  const { rows: [quote] } = await db.query<Quote>(
    'SELECT * FROM quotes WHERE owner=$1 AND confirmation_id=$2 FOR UPDATE', keys);
  if (!quote || quote.genie !== genie) throw new Problem('INVALID_CONFIRMATION', 'There is no such review. Call preview_order, show the customer the total, and wait for a yes.', 404);

  const { rows: [prior] } = await db.query<Order>(
    'SELECT * FROM orders WHERE owner=$1 AND confirmation_id=$2', keys);
  if (prior) {
    checkAcknowledgement(quote, input);
    return receipt(prior, await clock(db));
  }
  const basket = await readBasket(db, user.id);
  if (basket.cart_id !== quote.terms.cart_id || basket.revision !== quote.terms.revision ||
      user.profile_revision !== quote.terms.profile_revision ||
      !isDeepStrictEqual(publicProfile(user), quote.profile_snapshot)) {
    throw new Problem('STALE_PREVIEW', 'The order or the profile has changed since the review. Nothing was ordered. Call preview_order again.');
  }
  const { exclude_allergens = [], ...constraints } = quote.constraints_json;
  const state = await evaluate(db, clock, user, basket, { ...constraints, exclude_allergens: [...exclude_allergens, ...avoid ?? []] });
  if (state.now >= quote.expires_at) throw new Problem('EXPIRED_CONFIRMATION', 'The review ran out after five minutes. Nothing was ordered. Call preview_order again.');
  requireEligible(state, genie || !!avoid);
  const { cart } = state;
  if (!isDeepStrictEqual(cart, quote.terms)) {
    throw new Problem('TERMS_CHANGED', 'A price or the delivery time has changed since the review. Nothing was ordered. Call preview_order again.');
  }
  if (cart.requires_extra_confirmation && (!quote.challenge_id ||
      (!input.challenge_id && input.acknowledged_total_inr === undefined))) {
    const { rows: [challenge] } = await db.query(`
      UPDATE quotes SET challenge_id=coalesce(challenge_id, gen_random_uuid()) WHERE owner=$1 AND confirmation_id=$2
      RETURNING challenge_id`, keys);
    return new Problem('EXTRA_CONFIRMATION_REQUIRED', `This order costs ₹${cart.total_inr.toLocaleString('en-IN')}. Above ₹2,000 the customer has to say yes a second time. Nothing was ordered yet.`, 409, {
      challenge_id: challenge.challenge_id, total_inr: cart.total_inr, expires_at: quote.expires_at.toISOString(),
    });
  }
  checkAcknowledgement(quote, input);

  const { rows: [order] } = await db.query<Order>(`
    INSERT INTO orders (owner, confirmation_id, cart_id, revision, terms, placed_at)
    VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
  [...keys, cart.cart_id, cart.revision, cart, state.now]);
  await db.query('DELETE FROM cart_lines WHERE owner=$1', [user.id]);
  await db.query('UPDATE principals SET cart_id=gen_random_uuid(), cart_revision=cart_revision+1 WHERE id=$1',
    [user.id]);
  return receipt(order!, state.now);
}

export async function orderStatus(db: PoolClient, clock: Clock, owner: string, orderId: string, cancel: boolean) {
  const { rows: [order] } = await db.query<Order>(
    'SELECT * FROM orders WHERE owner=$1 AND order_id=$2 FOR UPDATE', [owner, orderId]);
  if (!order) throw new Problem('ORDER_NOT_FOUND', 'This account has no such order.', 404);
  const now = await clock(db);
  const current = receipt(order, now);
  if (!cancel || order.cancelled_at) return current;
  if (!current.can_cancel) throw new Problem('TOO_LATE_TO_CANCEL', "The kitchen has started cooking, so this order can't be cancelled any more.");
  await db.query('UPDATE orders SET cancelled_at=$3 WHERE owner=$1 AND order_id=$2', [owner, orderId, now]);
  return receipt({ ...order, cancelled_at: now }, now);
}
