import { z } from 'zod';
import { city, coordinates } from './catalog.ts';
import { normalize, toPaise } from './units.ts';

export const id = z.string().trim().min(1).max(128).regex(/^[^\0]+$/);
export const inr = z.number().min(0).max(21_474_836.47).multipleOf(0.01);
export const diet = z.enum(['veg', 'jain', 'eggetarian', 'nonveg']);
export const restrictions = z.array(id).max(64);
const profile = z.strictObject({
  diet, allergens: restrictions, city: id, budget: inr,
});
export const tokenRequest = profile.extend({
  budget: inr.optional().describe('Omit for no profile price cap. Zero is an explicit cap. Order constraints still apply.'),
});
export const tokenResponse = z.strictObject({ token: z.string().min(1) });
const address = z.string().trim().min(1).max(500).regex(/^[^\0]+$/);
export const loginRequest = z.strictObject({
  email: z.string().trim().max(254).toLowerCase().pipe(z.email()),
  password: z.string().min(12).max(256),
});
export const signupRequest = profile.extend({
  ...loginRequest.shape, address, location: coordinates.optional(),
});
export const updateRequest = profile.extend({ address, location: coordinates }).partial()
  .refine(value => Object.keys(value).length > 0);

// Signing up on the web needs a budget. The highest one that an account can hold stands for no cap at all.
const cap = z.int().nonnegative().nullable().transform(paise => (paise === toPaise(inr.maxValue!) ? null : paise));
export const principalSchema = z.strictObject({
  id: z.uuid(), diet, allergens: z.array(id), city, budget_paise: cap,
  address: address.nullable(), ...coordinates.shape, profile_revision: z.int().nonnegative(),
});
export type Principal = z.infer<typeof principalSchema>;
export function resolveCity(input: string) {
  return city.options.find(name => normalize(name) === normalize(input));
}
export function normalizeAllergens(labels: string[]) {
  const aliases = new Map([
    ['peanuts', 'peanut'], ['groundnut', 'peanut'], ['groundnuts', 'peanut'],
    ['tree_nuts', 'tree_nut'], ['eggs', 'egg'], ['milk', 'dairy'], ['soya', 'soy'],
  ]);
  return [...new Set(labels.flatMap(label => {
    const key = normalize(label).replace(/[\s-]+/g, '_');
    if (key === 'nuts' || key === 'nut') return ['peanut', 'tree_nut'];
    return [aliases.get(key) ?? key];
  }))].sort();
}

// What a customer asks for once can only add to the limits in their profile, never loosen them.
const strictness = { nonveg: 0, eggetarian: 1, veg: 2, jain: 3 };
export type Ask = { diet: Principal['diet']; allergens: string[] };
export function stricter(user: Principal, ask: Ask): Principal {
  return {
    ...user, allergens: normalizeAllergens([...user.allergens, ...ask.allergens]),
    diet: strictness[ask.diet] > strictness[user.diet] ? ask.diet : user.diet,
  };
}

export function publicProfile(user: Principal) {
  return {
    diet: user.diet, allergens: user.allergens, city: user.city, budget: user.budget_paise === null ? null : user.budget_paise / 100,
    address: user.address, location: { lat: user.lat, lng: user.lng },
    profile_revision: user.profile_revision,
  };
}
