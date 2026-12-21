import { z } from 'zod';

export const id = z.string().trim().min(1).max(128).regex(/^[^\0]+$/);
export const inr = z.number().min(0).max(21_474_836.47).multipleOf(0.01);
export const diet = z.enum(['veg', 'jain', 'eggetarian', 'nonveg']);
export const labels = z.strictObject({
  diet: z.enum(['veg', 'egg', 'nonveg']).nullable(),
  jain: z.boolean().nullable(),
  contains: z.array(id),
  free_from: z.array(id),
});

export const tokenRequest = z.strictObject({
  diet, allergens: z.array(id).max(64), city: id, budget: inr,
});
export const tokenResponse = z.strictObject({ token: z.string().min(1) });
export const searchInput = z.strictObject({
  city: id.optional().describe('Defaults to the profile city.'),
  cuisine: id.optional(),
  veg_only: z.boolean().optional().describe('Tighten the profile to vegetarian dishes.'),
  under_inr: inr.optional().describe('Strict upper bound on the final price of one meal.'),
  max_price_inr: inr.optional().describe('Inclusive upper bound in INR.'),
  min_rating: z.number().min(0).max(5).optional(),
  max_eta_minutes: z.int().nonnegative().optional().describe('Inclusive delivery time in minutes.'),
});
export const match = z.strictObject({
  restaurant_id: id, restaurant_name: id, city: id, rating: z.number(),
  dish_id: id, dish_name: id, cuisine: id, labels,
  price_inr: inr, total_inr: inr,
  prep_minutes: z.int().nonnegative(), distance_km: z.number().nonnegative(),
  eta_minutes: z.int().nonnegative(),
});
export const searchOutput = z.strictObject({
  source: z.literal('synthetic'),
  currency: z.literal('INR'),
  coverage: z.enum(['complete', 'limited_evidence']),
  matches: z.array(match),
});
export type SearchInput = z.infer<typeof searchInput>;
export type SearchOutput = z.infer<typeof searchOutput>;

export const searchTool = {
  description: 'Find open kitchens and qualifying single meals. Returns every match, sorted by rating, ETA and price. Read only.',
  inputSchema: searchInput, outputSchema: searchOutput,
};
export const pendingInputs = {
  get_menu: z.strictObject({ restaurant_id: id }),
  add_to_cart: z.strictObject({ dish_id: id, quantity: z.int().positive() }),
  view_cart: z.strictObject({}),
  preview_order: z.strictObject({}),
  place_order: z.strictObject({ confirmation_id: id }),
  track_order: z.strictObject({ order_id: id }),
  cancel_order: z.strictObject({ order_id: id }),
};
export const pendingOutput = z.strictObject({
  code: z.literal('NOT_IMPLEMENTED'), tool: z.enum(Object.keys(pendingInputs)), message: z.string(),
});
export const pendingDescription = 'Unavailable at this checkpoint. Returns NOT_IMPLEMENTED without side effects.';

export function snapshot() {
  const input = (schema: z.ZodObject) => z.toJSONSchema(schema, { io: 'input' });
  const tools = { search_restaurants: searchTool, ...Object.fromEntries(
    Object.entries(pendingInputs).map(([name, inputSchema]) => [name, {
      description: pendingDescription, inputSchema, outputSchema: pendingOutput,
    }]),
  ) };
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
