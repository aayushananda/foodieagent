import { z } from 'zod';
import { city, rating, spice, vegType } from './catalog.ts';
import { id, inr, restrictions, tokenRequest, tokenResponse } from './profile.ts';
export { tokenRequest, tokenResponse };

const count = z.int().nonnegative();
const quantity = z.int().min(1).max(99);
const minutes = count.describe('Whole minutes from ordering to delivery.');
const currency = z.literal('INR');
const additional = {
  exclude_allergens: restrictions.optional().describe('Extra exclusions in addition to profile restrictions.'),
  veg_only: z.boolean().optional(), jain_only: z.boolean().optional(),
  under_inr: inr.optional().describe('Strict upper bound on the payable total.'),
  max_price_inr: inr.optional().describe('Inclusive upper bound on the payable total.'),
  max_eta_minutes: count.optional().describe('Inclusive delivery time in minutes.'),
};
export const constraints = z.strictObject(additional);
export type Constraints = z.infer<typeof constraints>;
export const searchInput = constraints.extend({
  city: id.optional().describe('Defaults to the profile city.'),
  cuisine: id.optional(), restaurant_id: id.optional(),
  query: id.optional().describe('Part of a dish name, such as "paneer". If no dish goes by it, the name of a restaurant.'),
  min_rating: rating.optional().describe('Minimum restaurant rating.'),
  min_dish_rating: rating.optional(),
  min_spice: spice.optional(), max_spice: spice.optional(),
  quantity: quantity.optional().describe('Portions of a single dish. Defaults to one.'),
  offset: count.optional(), limit: z.int().min(1).max(50).optional(),
});
export type SearchInput = z.infer<typeof searchInput>;
const kitchen = {
  restaurant_id: id, restaurant_name: id, city, cuisine: id, rating, price_band: z.int(),
  open_hours: id, is_open: z.boolean().describe('Open at this instant in Asia/Kolkata.'),
  distance_km: z.number().nonnegative(),
};
const meal = {
  dish_id: id, dish_name: id, dish_rating: rating,
  veg_type: vegType, jain_friendly: z.boolean(), spice_level: spice,
  allergens: z.array(id), price_inr: inr, prep_minutes: count,
};
const item = z.strictObject({ ...meal, quantity, total_inr: inr, eta_minutes: minutes });
const match = item.extend(kitchen);
export const searchOutput = z.strictObject({
  currency, coverage: z.enum(['complete', 'partial', 'limited_evidence']),
  total_matches: count, next_offset: count.nullable(), matches: z.array(match),
  nothing_fits: z.strictObject({
    code: id.describe('The limit in the way. SEVERAL_LIMITS when no single change is enough. NOT_AVAILABLE when no open kitchen has it.'),
    message: z.string().describe('The reason in plain words, for the customer.'),
    limits: z.array(id).describe('The search arguments and profile fields in the way of the closest dish.'),
    conflicting_allergens: z.array(id).optional(),
    enough: z.strictObject({ max_price_inr: inr.optional(), max_eta_minutes: count.optional() }).optional()
      .describe('The smallest single change that lets a dish in. Ask before using it.'),
    opens_at: z.iso.datetime().optional().describe('When the first kitchen that has it opens.'),
    closest: z.array(match.extend({ issues: z.array(id) })).max(3).describe('Dishes that match the request but break a limit. They cannot be ordered.'),
    instead: match.optional().describe('A similar dish that fits every limit, when no open kitchen has the requested one.'),
  }).optional().describe('Only present without matches. Says why.'),
  // Read-only facts remain distinct from orderable matches, even after closing.
  catalog: z.strictObject({
    local_time: z.string(),
    kitchens: z.array(z.strictObject({
      restaurant_id: id, restaurant_name: id, open_hours: id, enabled: z.boolean(), is_open: z.boolean(),
    })),
    labels: z.array(z.strictObject({ dish_name: id, allergens: z.array(id), veg_type: vegType, jain_friendly: z.boolean(), spice_level: spice, price_inr: inr, restaurant_id: id })),
  }).optional(),
});
export type SearchOutput = z.infer<typeof searchOutput>;
const menuOutput = z.strictObject({
  ...kitchen, currency, dishes: z.array(item.extend({ eligible: z.boolean(), issues: z.array(id) })),
});
const cart = z.strictObject({
  cart_id: z.uuid(), revision: count, profile_revision: count,
  currency, restaurant_id: id.nullable(), restaurant_name: id.nullable(),
  lines: z.array(item.extend({ line_id: z.uuid() })),
  total_inr: inr, eta_minutes: minutes.nullable(), distance_km: z.number().nonnegative().nullable(),
  issues: z.array(id), requires_extra_confirmation: z.boolean(),
});
export type Cart = z.infer<typeof cart>;
const preview = cart.extend({
  confirmation_id: z.uuid(), expires_at: z.iso.datetime(), constraints,
});
const edit = z.strictObject({
  operation: z.enum(['add', 'set', 'remove', 'replace']).optional().describe('Defaults to add. Other operations require line_id.'),
  dish_id: id.optional().describe('Required for add or replace.'),
  additional_items: z.array(z.strictObject({ dish_id: id, quantity })).min(1).max(2).optional()
    .describe('Other selections from the same kitchen, committed atomically with an add or replacement.'),
  quantity: quantity.optional().describe('Portions to add or new count, defaults to one. Required for set.'),
  line_id: z.uuid().optional(), switch_restaurant: z.boolean().optional()
    .describe('Only true with permission to discard a different kitchen’s basket.'),
  expected_revision: count.optional(), cart_id: z.uuid().optional(),
  operation_id: id.optional().describe('Unique per owner. Reuse only for an exact retry.'),
});
export type Edit = z.infer<typeof edit>;
export const placeInput = z.strictObject({
  confirmation_id: z.uuid(),
  challenge_id: z.uuid().optional().describe('Only after the user reconfirms a high total.'),
  acknowledged_total_inr: inr.optional().describe('Exact amount reconfirmed by the user.'),
});
export const states = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED'] as const;
const receipt = cart.extend({
  order_id: z.uuid(), placed_at: z.iso.datetime(), status: z.enum(states),
  cancelled_at: z.iso.datetime().nullable(), can_cancel: z.boolean(),
});
const orderId = z.strictObject({ order_id: z.uuid() });
export const tools = {
  search_restaurants: {
    description: 'Search open restaurants by matching dish, including profile restrictions. Results are per meal, sorted by rating, ETA and total. Follow next_offset for more. Without matches, nothing_fits says which limit is in the way.',
    inputSchema: searchInput, outputSchema: searchOutput,
  },
  get_menu: {
    description: 'List the full menu with dish IDs, restrictions and eligibility for one portion. Never order an ineligible item.',
    inputSchema: z.strictObject({ restaurant_id: id }), outputSchema: menuOutput,
  },
  add_to_cart: {
    description: 'Add by dish_id and quantity, or set, remove or replace a line by line_id. Use cart_id and expected_revision to guard edits. Does not place an order.',
    inputSchema: edit, outputSchema: cart,
  },
  view_cart: {
    description: 'Read the current basket, totals, revision and any problems.',
    inputSchema: z.strictObject({}), outputSchema: cart,
  },
  preview_order: {
    description: 'Review the current basket and obtain a five-minute confirmation_id. Show the exact terms and await explicit user approval before placing.',
    inputSchema: constraints, outputSchema: preview,
  },
  place_order: {
    description: 'Place an approved preview by confirmation_id. Above INR 2000, ask the user again after EXTRA_CONFIRMATION_REQUIRED, then repeat with challenge_id and acknowledged_total_inr. Retry exactly to recover a receipt.',
    inputSchema: placeInput, outputSchema: receipt,
  },
  track_order: {
    description: 'Read a receipt and current simulated status for your order.',
    inputSchema: orderId, outputSchema: receipt,
  },
  cancel_order: {
    description: 'Cancel your order only before PREPARING. Repeating cancellation is safe.',
    inputSchema: orderId, outputSchema: receipt,
  },
};
export type ToolName = keyof typeof tools;
export function snapshot() {
  const input = (schema: z.ZodObject) => z.toJSONSchema(schema, { io: 'input' });
  return {
    token: { method: 'POST', path: '/api/eval/token', inputSchema: input(tokenRequest),
      outputSchema: z.toJSONSchema(tokenResponse) },
    mcp: '/mcp',
    tools: Object.entries(tools).map(([name, tool]) => ({
      name, description: tool.description, inputSchema: input(tool.inputSchema),
      outputSchema: z.toJSONSchema(tool.outputSchema),
    })),
  };
}
