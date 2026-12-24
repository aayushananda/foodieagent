import { z } from 'zod';

// Mean of the 20 supplied location pairs in each city, frozen to six decimals.
export const centers = {
  Bengaluru: { lat: 12.968013, lng: 77.587095 },
  Mumbai: { lat: 19.058968, lng: 72.878222 },
  Delhi: { lat: 28.622484, lng: 77.214566 },
  Hyderabad: { lat: 17.389228, lng: 78.480361 },
  Chennai: { lat: 13.068929, lng: 80.274671 },
  Pune: { lat: 18.51159, lng: 73.874473 },
};
export const city = z.enum(Object.keys(centers) as (keyof typeof centers)[]);
export const coordinates = z.strictObject({
  lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180),
});
export const rating = z.number().min(0).max(5);
export const spice = z.int().min(0).max(5);
export const vegType = z.enum(['veg', 'egg', 'nonveg']);
export const allergen = z.enum(['dairy', 'egg', 'gluten', 'peanut', 'shellfish', 'soy', 'tree_nut']);
const label = z.string().min(1).max(128).regex(/^[^\p{Cc}\p{Cf}]+$/u);
export const restaurant = coordinates.extend({
  id: z.string().regex(/^R\d{3}$/), name: label, city, cuisine: label,
  rating, open_hours: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d-([01]\d|2[0-3]):[0-5]\d$/),
  is_open: z.boolean(), price_band: z.int().min(1).max(4),
});
export const dish = z.strictObject({
  id: z.string().regex(/^D\d{4}$/), restaurant_id: restaurant.shape.id, name: label,
  veg_type: vegType, jain_friendly: z.boolean(), spice_level: spice,
  /** Null when nobody filled in the label. An empty list only means that nothing is listed. */
  allergens: z.array(allergen).nullable().default(null), price_paise: z.int().nonnegative(),
  prep_minutes: z.int().nonnegative(), rating,
});
export type Restaurant = z.infer<typeof restaurant>;
export type Dish = z.infer<typeof dish>;
export type Point = z.infer<typeof coordinates>;

// A projection, not a detector. Descriptions have no route to commerce or inference.
const sourceRestaurant = restaurant.extend({ description: z.string() });
export function projectKitchen(raw: unknown): Restaurant {
  const { description: _discard, ...trusted } = sourceRestaurant.parse(raw);
  return trusted;
}
