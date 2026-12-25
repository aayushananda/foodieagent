import type { Guard } from './authority.ts';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import type { PoolClient } from 'pg';
import type { Dish, Restaurant } from './catalog.ts';
import type { Cart, Constraints, Edit } from './contract.ts';
import { Problem } from './errors.ts';
import { distanceKm, eta, highValue, mealFacts, nextOpening, policy, type Clock } from './policy.ts';
import type { Principal } from './profile.ts';
import { whyRefused } from './refused.ts';

type Line = { line_id: string; dish_id: string; quantity: number };
type Basket = { cart_id: string; revision: number; lines: Line[] };

export async function readBasket(db: PoolClient, owner: string): Promise<Basket> {
  const { rows: [cart] } = await db.query(
    'SELECT cart_id, cart_revision AS revision FROM principals WHERE id=$1', [owner]);
  const { rows: lines } = await db.query<Line>(
    'SELECT line_id, dish_id, quantity FROM cart_lines WHERE owner=$1 ORDER BY line_id', [owner]);
  return { ...cart, lines };
}

// The owner row is already locked. Lock catalog facts in ID order before reading the clock.
export async function evaluate(db: PoolClient, clock: Clock, user: Principal, basket: Basket,
                               constraints: Constraints = {}) {
  const { rows } = await db.query<{ d: Dish; r: Restaurant }>(`
    SELECT row_to_json(d) AS d, row_to_json(r) AS r FROM dishes d
    JOIN restaurants r ON r.id=d.restaurant_id WHERE d.id=ANY($1)
    ORDER BY r.id, d.id FOR SHARE OF r,d`, [basket.lines.map(line => line.dish_id)]);
  const now = await clock(db);
  const restaurant = rows[0]?.r;
  if (rows.some(row => row.r.id !== restaurant?.id)) {
    throw new Problem('MULTIPLE_RESTAURANTS', 'One order comes from one kitchen, and these dishes come from two. Leave one of them out.');
  }
  const km = restaurant ? distanceKm(restaurant, user) : 0;
  const rules = policy(user, constraints);
  const issues = restaurant ? rules.kitchen(restaurant, now) : [];
  const catalog = new Map(rows.map(row => [row.d.id, row.d]));
  let total = 0;
  let prep = 0;
  const lines = basket.lines.map(line => {
    const dish = catalog.get(line.dish_id);
    if (!dish) throw new Problem('DISH_NOT_FOUND', 'No dish has this ID. Search again to get one that is on the menu.', 404);
    issues.push(...rules.dish(dish));
    total += dish.price_paise * line.quantity;
    prep = Math.max(prep, dish.prep_minutes);
    return { ...mealFacts(dish, line.quantity, km), line_id: line.line_id };
  });
  const minutes = eta(prep, km);
  if (lines.length) issues.push(...rules.basket(total, minutes));
  const cart: Cart = {
    cart_id: basket.cart_id, revision: basket.revision, profile_revision: user.profile_revision,
    currency: 'INR', restaurant_id: restaurant?.id ?? null, restaurant_name: restaurant?.name ?? null,
    lines, total_inr: total / 100, eta_minutes: lines.length ? minutes : null,
    distance_km: lines.length ? km : null, issues: [...new Set(issues)],
    requires_extra_confirmation: highValue(total),
  };
  const conflicts = [...new Set(rows.flatMap(({ d }) => rules.conflicts(d)))];
  const says = () => whyRefused({ cart, user, constraints, kitchen: restaurant, dishes: rows.map(row => row.d), now });
  const opens = () => (restaurant && nextOpening([restaurant], now)?.toISOString()) ?? null;
  return { cart, now, cap: rules.cap, conflicts, says, opens };
}

/** `still` is how things stand when the answer is no. */
export function requireEligible({ cart, cap, conflicts, says, opens }: Awaited<ReturnType<typeof evaluate>>, explain = false, still = 'Nothing was ordered.') {
  if (!cart.lines.length) throw new Problem('EMPTY_CART', 'The order is empty. Add a dish first.');
  const issue = cart.issues[0];
  if (issue) {
    throw new Problem(issue, says() + ' ' + still, 409, {
      ...(explain && conflicts.length && { conflicting_allergens: conflicts }),
      ...(issue === 'RESTAURANT_CLOSED' && { opens_at: opens() }),
      issues: cart.issues, total_inr: cart.total_inr, cap_inr: Number.isFinite(cap) ? cap / 100 : null,
      requires_extra_confirmation: cart.requires_extra_confirmation,
    });
  }
}

/**
 * A new line comes after the ones that are there. Lines are kept and read in the order of their IDs, and people count them in the
 * order they were added: "take the second one off".
 */
function nextLineId(lines: Line[]) {
  const last = Math.max(0, ...lines.map(({ line_id }) => parseInt(line_id.replaceAll('-', '').slice(0, 12), 16)));
  const place = Math.min(last + 1, 0xffffffffffff).toString(16).padStart(12, '0');
  return `${place.slice(0, 8)}-${place.slice(8)}-8${randomUUID().slice(15)}`;
}

function propose(lines: Line[], input: Edit): Line[] {
  const op = input.operation ?? 'add';
  const invalid = () => new Problem('INVALID_EDIT', 'To add a dish, send its dish_id. To set, remove or replace one, send its line_id. A quantity goes from 1 to 99.', 400);
  if (op === 'add') {
    if (!input.dish_id || input.line_id) throw invalid();
    const match = lines.find(line => line.dish_id === input.dish_id);
    if (match) match.quantity += input.quantity ?? 1;
    else lines.push({ line_id: nextLineId(lines), dish_id: input.dish_id, quantity: input.quantity ?? 1 });
  } else {
    if (!input.line_id) throw invalid();
    const line = lines.find(item => item.line_id === input.line_id);
    if (!line) throw new Problem('LINE_NOT_FOUND', "That line isn't in the order any more. Call view_cart to see what is.", 404);
    if (op === 'remove') {
      if (input.quantity || input.dish_id || input.switch_restaurant) throw invalid();
      return lines.filter(item => item !== line);
    }
    if (op === 'set') {
      if (!input.quantity || input.dish_id || input.switch_restaurant) throw invalid();
      line.quantity = input.quantity;
    } else {
      if (!input.dish_id) throw invalid();
      if (lines.some(item => item !== line && item.dish_id === input.dish_id)) {
        throw new Problem('DUPLICATE_LINE', 'That dish is already in the order. Set its quantity instead.');
      }
      line.dish_id = input.dish_id;
      line.quantity = input.quantity ?? line.quantity;
    }
  }
  if (lines.some(line => line.quantity > 99)) throw invalid();
  return lines.sort((a, b) => a.line_id.localeCompare(b.line_id, 'en'));
}

/** Refuses a dish that isn't as spicy or as mild as they asked Genie for. */
export function checkSpice(lines: { dish_id: string; spice_level: number }[], { spice }: Guard) {
  if (spice && lines.some(line => (spice.dishes?.includes(line.dish_id) ?? true) && (line.spice_level < (spice.at_least ?? 0) || line.spice_level > (spice.at_most ?? 5)))) {
    throw new Problem('SPICE_CONFLICT', 'That dish is spicier or milder than they asked for.');
  }
}

export async function editBasket(db: PoolClient, clock: Clock, user: Principal, input: Edit, guard: Guard = {}) {
  if (input.operation_id) {
    const { rows: [saved] } = await db.query(
      'SELECT request,result FROM cart_edits WHERE owner=$1 AND operation_id=$2', [user.id, input.operation_id]);
    if (saved) {
      if (!isDeepStrictEqual(saved.request, input)) {
        throw new Problem('OPERATION_CONFLICT', 'This operation_id was used for another change. Send a new one.');
      }
      return saved.result as Cart;
    }
  }
  const previous = await readBasket(db, user.id);
  if ((input.cart_id && input.cart_id !== previous.cart_id) ||
      (input.expected_revision !== undefined && input.expected_revision !== previous.revision)) {
    throw new Problem('STALE_CART', 'The order has changed in the meantime. Call view_cart, then decide again.');
  }
  let next = previous.lines.map(line => ({ ...line }));
  // Even replacing the last line with a different kitchen requires permission.
  if (input.dish_id && previous.lines[0]) {
    const { rows: [pair] } = await db.query(`
      SELECT current.restaurant_id <> target.restaurant_id AS changes
      FROM dishes current, dishes target WHERE current.id=$1 AND target.id=$2`,
    [previous.lines[0].dish_id, input.dish_id]);
    if (pair?.changes) {
      if (!input.switch_restaurant) throw new Problem('MULTIPLE_RESTAURANTS', 'One order comes from one kitchen, and this dish is from another one. Ask the customer first. If they want to empty the order, send switch_restaurant: true.');
      next = input.operation === 'replace' ? next.filter(line => line.line_id === input.line_id) : [];
    }
  }
  if (input.additional_items && (input.operation === 'set' || input.operation === 'remove')) {
    throw new Problem('INVALID_EDIT', 'additional_items only goes with add or replace.', 400);
  }
  next = propose(next, input);
  for (const item of input.additional_items ?? []) next = propose(next, item);
  const state = await evaluate(db, clock, user, { ...previous, lines: next, revision: previous.revision + 1 }, guard.constraints);
  // Allow removal of unsafe lines after a policy change, even when another line is still held.
  // Lowering a quantity is a smaller removal. The review and the order still check everything.
  const before = previous.lines.find(line => line.line_id === input.line_id);
  const lower = guard.direct && input.operation === 'set' && !!before && input.quantity! < before.quantity;
  if (input.operation !== 'remove' && !lower) {
    requireEligible(state, !!guard.bound || guard.direct, "The order hasn't changed.");
    checkSpice(state.cart.lines, guard);
  }
  const { cart } = state;
  await db.query('DELETE FROM cart_lines WHERE owner=$1', [user.id]);
  await db.query(`
    INSERT INTO cart_lines (owner,line_id,dish_id,quantity)
    SELECT $1, line_id,dish_id,quantity FROM jsonb_to_recordset($2::jsonb)
    AS edits(line_id uuid,dish_id text,quantity int)`, [user.id, JSON.stringify(next)]);
  await db.query('UPDATE principals SET cart_revision=$2 WHERE id=$1', [user.id, cart.revision]);
  await db.query(`
    INSERT INTO cart_edits (owner,cart_id,revision,operation_id,request,result)
    VALUES ($1,$2,$3,$4,$5,$6)`, [user.id, cart.cart_id, cart.revision, input.operation_id, input, cart]);
  return cart;
}
