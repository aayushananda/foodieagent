import { randomBytes } from 'node:crypto';
import type { Pool } from 'pg';
import type { z } from 'zod';
import { digest, type Bound, type Guard } from '../authority.ts';
import type { tools, ToolName, SearchInput } from '../contract.ts';
import type { Range } from '../wants.ts';
import { transaction } from '../db.ts';
import { lockProfile } from '../identity.ts';
import { normalizeAllergens } from '../profile.ts';
import { allergen } from '../catalog.ts';
import { Problem } from '../errors.ts';
import type { Inquiry } from './look.ts';
import type { Before } from './usual.ts';

export type Result<K extends ToolName> = z.infer<(typeof tools)[K]['outputSchema']>;
export type Match = Result<'search_restaurants'>['matches'][number];
export type Requirement = { name: string; quantity: number };
export type Choice = Match & { items?: Match[] };
export type Pending = { kind: 'approve' | 'extra'; quote: Result<'preview_order'>; challenge?: string }
  | { kind: 'lift'; labels: string[] }
  | { kind: 'save'; labels: string[] }
  /**
   * The order would have broken a limit: it is `over` these. `line` is the one that was to change. With `anyway` only limits from this chat are
   * in the way, and a yes does all of these after all.
   */
  | { kind: 'cheaper'; quantity: number; line?: string; anyway?: Step[]; over?: Over[] } | { kind: 'cancel'; order: string }
  /**
   * Genie waits for the name of a dish: to add it, or to put it in the place of a line on the bill. `among` has the ones it has just named, in
   * that order, and `of` every one that it could be. Without either of them it could be any dish on the table. `across` when these are from the
   * whole city, because the only dish on the bill makes way: then nothing else is lost with its kitchen.
   */
  | { kind: 'clarify'; replace: boolean; quantity?: number; line?: string; across?: true; among?: string[]; of?: string[]; /** The same as buttons, with price and time. */ labels?: string[] }
  /** Genie has asked which of several orders to cancel. Every order is a button with exactly this label. */
  | { kind: 'which'; orders: { id: string; label: string }[] }
  /**
   * Genie has asked which dish on the order a change is about, or how many of it there should be. The answer finishes the change.
   * It could be any `among` these, or else the number of portions is missing. With `all` only a yes is missing for every one of them.
   * `wish` has their words for what comes in its place.
   */
  | { kind: 'change'; what: 'set' | 'more' | 'less' | 'remove' | 'keep' | 'add' | 'swap'; among?: { line: string; label: string }[]; all?: string[];
      line?: string; dish?: string; count?: number; times?: number; wish?: string }
  /** Genie has asked which dish a question is about. */
  | { kind: 'about'; question: Inquiry }
  /** A message that could mean two things, or something else to look at. Every option is a button with exactly this label. */
  | { kind: 'either'; options: Option[] }
  | Offer;
/** Something Genie has offered that is no order: a wider limit for this ask, another dish, or to add the one they like. */
export type Offer = { kind: 'widen'; price?: number; minutes?: number; spice?: true } | { kind: 'instead'; dish: string }
  /** Another kitchen's dish needs an empty order first. */
  | { kind: 'add' | 'switch'; dish: string; quantity?: number };
/** One change to the order: a dish that goes on it, maybe in the place of a line, or another number of portions of a line. */
export type Step = { dish?: Choice; quantity?: number; line?: string; across?: boolean };
/** A limit that they can let go of. An allergy, how they eat and the cap in My limits never make way like this. */
export type Over = 'price' | 'minutes' | 'spice';
export type Option = {
  label: string; search: SearchInput; parts?: Requirement[];
  /** What holds from then on. */
  kept?: Kept; passing?: Numbers;
  /** What they order most, and no search. */
  usual?: true;
  /** Allergens that they can have again when they pick this one. Only ever the ones they named in this chat. */
  allow?: string[];
};
export type Numbers = Pick<SearchInput, 'max_price_inr' | 'under_inr' | 'max_eta_minutes'>;
/**
 * What they have asked for, as far as it holds for the whole order: what it may cost, how long it may take, how they eat, and how
 * spicy it should be. It is in every search and in every change until they say something else, let go of it, or start a new order.
 */
export type Kept = Numbers & Pick<SearchInput, 'veg_only' | 'jain_only'> & {
  eggs?: boolean;
  /** They have asked for something veg, and haven't said that they are vegetarian. Asking for chicken after that ends it. */
  loose?: true;
  spice?: Range;
  /** They have added a dish since they said how spicy it should be, so whatever else is on the order is as they want it. */
  met?: true;
  /** Numbers that they have said with food on the order already. They hold for every single dish, and not for all of them together. */
  one?: Numbers;
};
export type Write = { name: 'add_to_cart' | 'place_order' | 'cancel_order'; args: Record<string, unknown> };
export type State = {
  eggOnly?: boolean; language?: 'english'|'hinglish';
  /** The dish that was talked about last. */
  focus?: string;
  kept?: Kept;
  /** They have said that they have an allergy. */
  allergic?: boolean;
  /** They mean allergies of theirs, and have never named one. Genie has asked, and shows no dish before they have answered. */
  unnamed?: true;
  /** The line on the order that makes way for what they are looking for. */
  swap?: string;
  /** Numbers in the search that compare dishes, such as "cheaper than this one". They are no limits, and end with this search. */
  passing?: Numbers;
  /** The name of the kitchen whose menu is on the table. */
  kitchen?: string;
  /** The table shows what goes with this dish: other dishes of its kitchen. */
  beside?: { name: string; kinds: string[]; order?: true };
  /** Genie has asked what they feel like. Once is enough for one order. */
  wondered?: true;
  /** What the last message was, as far as the screens show something else for it. It `stays` when nothing was done, so the same dishes stay in front of them. */
  turned?: 'fresh' | 'more' | 'orders' | 'stays';
  /** Their last question and what it was about, until the next message. "Really?" asks it again. */
  asked?: { question: Inquiry; text: string; open?: string; focus?: string };
  /** Words of the last search that no menu had an answer for. They have heard so, and the next search does without them. */
  silent?: string[];
  /** What they also asked for in their last message, in their own words. Genie goes on with it as soon as they have answered its question. */
  rest?: string;
  dialogue?: [string,string][];
  approved?: Write; saveLabels?: string[];
  /** What the last message says about Genie being away. The screens have their own words for that. */
  away?: string;
  nextOffset?: number | null;
  filters?: SearchInput; parts?: Requirement[]; pending?: Pending; bound?: Bound; choices?: Choice[]; writing?: Write;
  history?: { role: 'user' | 'genie'; text: string }[]; orders?: string[];
  busy?: boolean; message?: string;
};
export type Session = { owner: string; token: string };
export type Thread = { version: number; state: State; abandoned: boolean };

export class Conversations {
  private db: Pool;
  constructor(db: Pool) { this.db = db; }

  async kitchensFor(ids:string[],city:string) {
    const result = await this.db.query<{restaurant_id:string}>(
      'SELECT d.restaurant_id FROM dishes d JOIN restaurants r ON d.restaurant_id=r.id WHERE d.id=ANY($1) AND r.city=$2',[ids,city]);
    return result.rows;
  }

  /** Everything they have ever ordered and not cancelled, the newest first. */
  async ordersOf(owner: string) {
    const { rows } = await this.db.query<{ terms: Before }>('SELECT terms FROM orders WHERE owner=$1 AND cancelled_at IS NULL ORDER BY placed_at DESC, revision DESC LIMIT 200', [owner]);
    return rows.map(({ terms }) => terms).filter(({ lines, restaurant_id }) => lines.length > 0 && restaurant_id);
  }

  async read(owner: string): Promise<Thread> {
    await this.db.query('INSERT INTO conversations(owner) VALUES ($1) ON CONFLICT DO NOTHING', [owner]);
    const { rows } = await this.db.query<Thread>(`SELECT version,state, updated_at < clock_timestamp() - interval '60 seconds' AS abandoned FROM conversations WHERE owner=$1`, [owner]);
    return rows[0]!;
  }

  async begin(owner: string, version: number, id: string, next: State) {
    return transaction(this.db, async db => {
      const changed = await db.query(`UPDATE conversations SET version=version+1,state=$3,updated_at=clock_timestamp()
        WHERE owner=$1 AND version=$2 AND NOT(state ? 'writing')`, [owner, version, next]);
      if (!changed.rowCount) throw stale();
      const saved = await db.query(`INSERT INTO conversation_events(owner,event_id,version)
        VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`, [owner, id, version+1]);
      if (!saved.rowCount) throw stale();
      return version + 1;
    });
  }

  async save(owner: string, version: number, state: State) {
    const result = await this.db.query(`UPDATE conversations SET state=$3,updated_at=clock_timestamp()
      WHERE owner=$1 AND version=$2`, [owner, version, state]);
    if (!result.rowCount) throw stale();
  }

  // Merge under the owner lock. A stale tab, expired session or a model proposal
  // cannot overwrite the profile or turn a save request into an order.
  async saveAllergens(session: Session, version: number, bound: Bound) {
    return transaction(this.db, async db => {
      const user = await lockProfile(db, session.owner);
      const { rows: [row] } = await db.query(`SELECT state->'saveLabels' AS labels
        FROM conversations c JOIN sessions s ON s.principal_id=c.owner
        WHERE c.owner=$1 AND c.version=$2 AND s.token_digest=$3 AND s.browser
          AND s.expires_at>clock_timestamp() FOR UPDATE OF c FOR SHARE OF s`,
      [session.owner, version, digest(session.token)]);
      if (!row?.labels || user.profile_revision !== bound.profile_revision) throw stale();
      const labels = allergen.array().nonempty().parse(row.labels);
      const merged = normalizeAllergens([...user.allergens, ...labels]);
      await db.query('UPDATE principals SET allergens=$2,profile_revision=profile_revision+1 WHERE id=$1',
        [session.owner, merged]);
      return labels;
    });
  }

  async permit(session: Session, version: number, tool: ToolName, args: object, policy: Guard) {
    const token = 'g_' + randomBytes(32).toString('base64url');
    const result = await this.db.query(`INSERT INTO genie_grants(digest,parent,owner,version,tool,args,policy)
      SELECT $1,token_digest,c.owner,c.version,$5,$6,$7 FROM sessions s JOIN conversations c ON s.principal_id=c.owner
      WHERE s.token_digest=$2 AND s.browser AND s.expires_at>clock_timestamp() AND c.owner=$3 AND c.version=$4`,
    [digest(token), digest(session.token), session.owner, version, tool, args, policy]);
    if (!result.rowCount) throw stale();
    return token;
  }

  async revoke(token: string) {
    await this.db.query('DELETE FROM genie_grants WHERE digest=$1', [digest(token)]);
  }
}
export const stale = () => new Problem('STALE_TURN', 'This conversation changed. Refresh before continuing.');
