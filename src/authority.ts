import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import type { PoolClient } from 'pg';
import type { Constraints, ToolName } from './contract.ts';
import { Problem } from './errors.ts';

export const digest = (token: string) => createHash('sha256').update(token).digest();
export type Bound = { cart_id: string; revision: number; profile_revision: number };
export type Together = {
  kitchen: string; total: number; dishes: string[];
  /** The most that the whole order may cost, or `under` what. */
  price: number; under?: boolean;
};
export type Guard = {
  eggOnly?: boolean; exclusions?: string[]; catalog?: boolean;
  rankByDish?: boolean;
  /** The query is the name of a kitchen, because no dish goes by it. */
  kitchens?: boolean;
  /** Dishes on the bill. Nobody needs one of these in the place of what they asked for. */
  besides?: string[];
  /** They ask what goes with these. What people have with a dish comes first, and none of these comes again. */
  goesWith?: string[];
  /** The food on the order. A dish from the same kitchen comes next to it, and then all of it together has to keep to the price. */
  order?: Together;
  /** Say in Hinglish why nothing fits. */
  hi?: boolean;
  bound?: Bound; constraints?: Constraints; recover?: boolean;
  /** As spicy or as mild as they asked for. It holds for the whole order, or for these dishes only when they are adding some to it. */
  spice?: { at_least?: number; at_most?: number; dishes?: string[] };
  // The web app's own buttons. Name the allergens in a refusal, and let a quantity go down at any time.
  direct?: boolean;
};

// Check again under the commerce owner lock. An issued permission is specific to
// one tool and exact arguments and dies on logout, consumption or a newer turn.
export async function consumeGrant(db: PoolClient, owner: string, grant: string,
                                   tool: ToolName, args: unknown): Promise<Guard> {
  const key = Buffer.from(grant, 'hex');
  const { rows: [row] } = await db.query(`
    SELECT g.policy, c.state->'writing' AS writing, c.state->'approved' AS approved, c.state->'eggOnly' AS egg_only,
      c.state #> '{filters,exclude_allergens}' AS exclusions, p.cart_id, p.cart_revision, p.profile_revision
    FROM genie_grants g JOIN sessions s ON g.parent=s.token_digest AND s.principal_id=g.owner
    JOIN conversations c ON c.owner=g.owner AND c.version=g.version
    JOIN principals p ON p.id=g.owner
    WHERE g.digest=$1 AND g.owner=$2 AND g.tool=$3 AND g.args=$4::jsonb
      AND s.browser AND s.expires_at>clock_timestamp() AND g.expires_at>clock_timestamp()
    FOR UPDATE OF g,c FOR SHARE OF s`, [key, owner, tool, args]);
  if (!row) throw new Problem('NOT_AUTHORIZED', 'This turn is no longer authorized.', 403);
  // Always obtain active chat exclusions from the locked conversation. An omitted
  // or weaker planner constraint must not erase the user's restriction.
  const policy: Guard = { ...row.policy, eggOnly: row.egg_only === true, exclusions: row.exclusions ?? [] };
  if (['place_order', 'cancel_order', 'add_to_cart'].includes(tool) &&
      (row.writing?.name !== tool || !isDeepStrictEqual(row.writing.args, args))) {
    throw new Problem('NOT_AUTHORIZED', 'No matching action for this turn.', 403);
  }
  if (!policy.recover && (tool === 'place_order' || tool === 'cancel_order') &&
      (row.approved?.name !== tool || !isDeepStrictEqual(row.approved.args, args))) {
    throw new Problem('NOT_AUTHORIZED', 'No explicit approval for this action.', 403);
  }
  const bound = policy.bound;
  if (bound && (bound.cart_id !== row.cart_id || bound.revision !== row.cart_revision ||
      bound.profile_revision !== row.profile_revision)) {
    throw new Problem('STALE_CART', 'The basket or profile changed. Review it again.');
  }
  if (policy.recover) {
    // Never turn an uncertain result into a new mutation.
    const request = args as { operation_id?: string; confirmation_id?: string };
    const found = tool === 'add_to_cart'
      ? await db.query('SELECT 1 FROM cart_edits WHERE owner=$1 AND operation_id=$2', [owner, request.operation_id])
      : await db.query('SELECT 1 FROM orders WHERE owner=$1 AND confirmation_id=$2', [owner, request.confirmation_id]);
    if (!found.rowCount) throw new Problem('NO_RECEIPT', 'No committed receipt was found.');
  }
  await db.query('DELETE FROM genie_grants WHERE digest=$1', [key]);
  return policy;
}
