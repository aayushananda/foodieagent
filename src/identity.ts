import { createHash, randomBytes } from 'node:crypto';
import type { Pool } from 'pg';
import { z } from 'zod';
import { id, tokenRequest } from './contract.ts';
import { normalize, toPaise } from './units.ts';

export const principalSchema = tokenRequest.omit({ budget: true }).extend({
  id, budget_paise: z.int().nonnegative(),
});
export type Principal = z.infer<typeof principalSchema>;

const digest = (token: string) => createHash('sha256').update(token).digest();

export async function issueToken(db: Pool, input: z.infer<typeof tokenRequest>) {
  const token = randomBytes(32).toString('base64url');
  const result = await db.query(`
    INSERT INTO principals (token_digest, diet, allergens, city, budget_paise)
    SELECT $1, $2, $3, city, $4 FROM restaurants
    WHERE lower(city) = lower($5) ORDER BY city LIMIT 1`, [
    digest(token), input.diet, input.allergens.map(normalize), toPaise(input.budget), input.city,
  ]);
  return result.rowCount === 1 ? { token } : null;
}

export async function authenticate(db: Pool, header: string | undefined) {
  const token = /^Bearer +([a-z0-9_-]{43})$/i.exec(header ?? '')?.[1];
  if (!token) return null;
  const { rows } = await db.query(`
    SELECT id, diet, allergens, city, budget_paise
    FROM principals WHERE token_digest = $1`, [digest(token)]);
  return rows[0] ? { token, principal: principalSchema.parse(rows[0]) } : null;
}
