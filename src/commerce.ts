import { consumeGrant } from './authority.ts';
import type { z } from 'zod';
import type { Pool } from 'pg';
import { editBasket, evaluate, readBasket, requireEligible } from './cart.ts';
import { menu, search } from './browse.ts';
import { tools, type ToolName } from './contract.ts';
import { transaction } from './db.ts';
import { Problem } from './errors.ts';
import { normalizeAllergens, stricter, type Ask } from './profile.ts';
import { lockProfile } from './identity.ts';
import { orderStatus, place, preview } from './orders.ts';
import { databaseClock, type Clock } from './policy.ts';

export class Commerce {
  readonly db: Pool;
  readonly clock: Clock;
  constructor(db: Pool, clock: Clock = databaseClock) {
    this.db = db;
    this.clock = clock;
  }

  // `ask` comes from the web app's own buttons and holds the limits for this ask only.
  async execute(name: ToolName, owner: string, input: unknown, grant?: string, ask?: Ask) {
    const definition = tools[name];
    const parse = <T>(schema: z.ZodType<T>) => {
      const parsed = schema.safeParse(input);
      if (!parsed.success) throw new Problem('INVALID_INPUT', 'Check the tool input schema.', 400);
      return parsed.data;
    };
    const outcome = await transaction(this.db, async db => {
      const profile = await lockProfile(db, owner);
      const guard = grant ? await consumeGrant(db, owner, grant, name, input) : {};
      // A Genie turn may narrow a nonveg profile to veg + egg. It cannot
      // override a vegetarian/Jain profile or the saved allergen policy.
      const base = guard.eggOnly && profile.diet === 'nonveg' ? { ...profile, diet: 'eggetarian' as const } : profile;
      const user = guard.exclusions?.length ? { ...base,
        allergens: normalizeAllergens([...profile.allergens, ...guard.exclusions]),
      } : ask ? stricter(base, ask) : base;
      const run = async () => {
        switch (name) {
          case 'search_restaurants':
            return search(db, this.clock, user, parse(tools[name].inputSchema), guard);
          case 'get_menu':
            return menu(db, this.clock, user, parse(tools[name].inputSchema).restaurant_id);
          case 'view_cart':
            parse(tools[name].inputSchema);
            return (await evaluate(db, this.clock, profile, await readBasket(db, owner))).cart;
          case 'add_to_cart':
            return editBasket(db, this.clock, user, parse(tools[name].inputSchema), ask ? { direct: true } : guard);
          case 'preview_order': {
            const constraints = parse(tools[name].inputSchema);
            // The quote keeps the customer's real profile, so this ask is checked on its own first.
            if (ask) requireEligible(await evaluate(db, this.clock, user, await readBasket(db, owner), constraints), true);
            const quote = await preview(db, this.clock, ask ? profile : user, constraints, !!grant);
            if (quote.lines.some(line => line.spice_level < (guard.min_spice ?? 0) ||
                line.spice_level > (guard.max_spice ?? 5))) {
              throw new Problem('SPICE_CONFLICT', 'Spice level outside request.');
            }
            return quote;
          }
          case 'place_order':
            return place(db, this.clock, ask ? profile : user, parse(tools[name].inputSchema), !!grant, ask?.allergens);
          case 'track_order':
          case 'cancel_order':
            return orderStatus(db, this.clock, owner, parse(tools[name].inputSchema).order_id,
              name === 'cancel_order');
        }
      };
      // Validate the returned facts inside the same transaction as any effects.
      const value = await run();
      if (value instanceof Problem) return value;
      const result = definition.outputSchema.safeParse(value);
      if (!result.success) throw new Problem('INVALID_RESULT', 'Could not verify the result.', 500);
      return result.data;
    });
    if (outcome instanceof Problem) throw outcome;
    return outcome;
  }
}
