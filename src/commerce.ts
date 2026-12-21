import type { Pool } from 'pg';
import { editBasket, evaluate, readBasket } from './cart.ts';
import { menu, search } from './browse.ts';
import { tools, type ToolName } from './contract.ts';
import { transaction } from './db.ts';
import { Problem } from './errors.ts';
import { lockProfile } from './identity.ts';
import { databaseClock, type Clock } from './policy.ts';

export class Commerce {
  readonly db: Pool;
  readonly clock: Clock;
  constructor(db: Pool, clock: Clock = databaseClock) {
    this.db = db;
    this.clock = clock;
  }

  async execute(name: ToolName, owner: string, input: unknown) {
    const definition = tools[name];
    if (!definition.inputSchema.safeParse(input).success) {
      throw new Problem('INVALID_INPUT', 'Check the tool input schema.', 400);
    }
    return transaction(this.db, async db => {
      const user = await lockProfile(db, owner);
      const run = async () => {
        switch (name) {
          case 'search_restaurants':
            return search(db, this.clock, user, tools[name].inputSchema.parse(input));
          case 'get_menu':
            return menu(db, this.clock, user, tools[name].inputSchema.parse(input).restaurant_id);
          case 'view_cart':
            return (await evaluate(db, this.clock, user, await readBasket(db, owner))).cart;
          case 'add_to_cart':
            return editBasket(db, this.clock, user, tools[name].inputSchema.parse(input));
          default:
            throw new Problem('NOT_IMPLEMENTED', 'This operation is pending.', 501);
        }
      };
      // Validate the returned facts inside the same transaction as any effects.
      const result = definition.outputSchema.safeParse(await run());
      if (!result.success) throw new Problem('INVALID_RESULT', 'Could not verify the result.', 500);
      return result.data;
    });
  }
}
