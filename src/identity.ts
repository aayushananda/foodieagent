import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type { z } from 'zod';
import { centers } from './catalog.ts';
import { transaction } from './db.ts';
import { Problem } from './errors.ts';
import {
  loginRequest, normalizeAllergens, principalSchema, publicProfile, resolveCity, signupRequest,
  tokenRequest, updateRequest, type Principal,
} from './profile.ts';
import { toPaise } from './units.ts';

export type { Principal };
export { principalSchema };
export const profileColumns = 'id, diet, allergens, city, budget_paise, address, lat, lng, profile_revision';
const digest = (token: string) => createHash('sha256').update(token).digest();

// Bound scrypt memory even when the client disconnects mid-request.
let active = 0;
async function passwordHash(password: string, salt: Buffer) {
  if (active >= 3) throw new Problem('BUSY', 'Try again later.', 429);
  active++;
  return new Promise<Buffer>((resolve, reject) =>
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (error, key) => error ? reject(error) : resolve(key))).finally(() => { active--; });
}

async function issueSession(db: PoolClient, owner: string) {
  const token = randomBytes(32).toString('base64url');
  await db.query('INSERT INTO sessions (principal_id, token_digest) VALUES ($1,$2)', [owner, digest(token)]);
  return { token };
}

function supportedCity(input: string) {
  const city = resolveCity(input);
  if (!city) throw new Problem('UNSUPPORTED_CITY', 'Choose a supported delivery city.', 400);
  return city;
}

export async function issueToken(db: Pool, input: z.infer<typeof tokenRequest> | z.infer<typeof signupRequest>) {
  const city = supportedCity(input.city);
  const account = 'email' in input ? input : undefined;
  const position = account?.location ?? centers[city];
  const salt = account ? randomBytes(16) : null;
  const hash = account && salt ? await passwordHash(account.password, salt) : null;
  return transaction(db, async client => {
    const { rows } = await client.query(`
      INSERT INTO principals (email,password_salt,password_hash,diet,allergens,city,budget_paise,address,lat,lng)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT (email) DO NOTHING RETURNING id`, [
      account?.email, salt, hash, input.diet, normalizeAllergens(input.allergens), city,
      toPaise(input.budget), account?.address, position.lat, position.lng,
    ]);
    if (!rows.length) throw new Problem('ACCOUNT_EXISTS', 'An account already exists.');
    return issueSession(client, rows[0].id);
  });
}

export async function login(db: Pool, input: z.infer<typeof loginRequest>) {
  const { rows: [account] } = await db.query(
    'SELECT id,password_salt,password_hash FROM principals WHERE email=$1', [input.email]);
  const key = await passwordHash(input.password, account?.password_salt ?? randomBytes(16));
  if (!account || !timingSafeEqual(key, account.password_hash)) {
    throw new Problem('INVALID_LOGIN', 'Invalid email or password.', 401);
  }
  return transaction(db, client => issueSession(client, account.id));
}

export async function authenticate(db: Pool, header: string | undefined) {
  const token = /^Bearer +([a-z0-9_-]{43})$/i.exec(header ?? '')?.[1];
  if (!token) return null;
  const { rows } = await db.query(`
    SELECT ${profileColumns} FROM principals JOIN sessions ON principal_id = principals.id
    WHERE token_digest = $1 AND expires_at > clock_timestamp()`, [digest(token)]);
  return rows[0] ? { token, principal: principalSchema.parse(rows[0]) } : null;
}
export async function logout(db: Pool, token: string) {
  await db.query('DELETE FROM sessions WHERE token_digest=$1', [digest(token)]);
}

export async function lockProfile(db: PoolClient, owner: string): Promise<Principal> {
  const { rows } = await db.query(`SELECT ${profileColumns} FROM principals WHERE id=$1 FOR UPDATE`, [owner]);
  if (!rows.length) throw new Problem('UNAUTHORIZED', 'Sign in again.', 401);
  return principalSchema.parse(rows[0]);
}

export async function updateProfile(db: Pool, owner: string, input: z.infer<typeof updateRequest>) {
  return transaction(db, async client => {
    const previous = await lockProfile(client, owner);
    const city = input.city ? supportedCity(input.city) : previous.city;
    const moved = city !== previous.city;
    const position = input.location ?? (moved || input.address !== undefined ? centers[city] : previous);
    const { rows } = await client.query(`
      UPDATE principals SET diet=$2, allergens=$3, city=$4, budget_paise=$5,
      address=$6, lat=$7, lng=$8, profile_revision=profile_revision+1 WHERE id=$1
      RETURNING ${profileColumns}`, [
      owner, input.diet ?? previous.diet, input.allergens ? normalizeAllergens(input.allergens) : previous.allergens,
      city, input.budget === undefined ? previous.budget_paise : toPaise(input.budget),
      input.address ?? (moved ? null : previous.address), position.lat, position.lng,
    ]);
    return publicProfile(principalSchema.parse(rows[0]));
  });
}
