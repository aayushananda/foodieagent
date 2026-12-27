import { z } from 'zod';
import type { Cart } from '../contract.ts';
import { id } from '../profile.ts';
import { Problem } from '../errors.ts';
import type { Gateway } from './client.ts';
import { binding } from './intent.ts';
import type { Choice, Conversations } from './store.ts';

export const turnInput = z.strictObject({
  id:z.uuid(),version:z.int().nonnegative(),text:z.string().trim().min(1).max(600),
  screenDishIds:z.array(id).max(6).refine(ids=>new Set(ids).size===ids.length).optional(),
  openDishId:id.nullable().optional(),
}).refine(e=>!e.openDishId||!e.screenDishIds?.length||e.screenDishIds.includes(e.openDishId));
/** `opening` when the two dishes of the opening page are all there is to see. */
export type Event = z.infer<typeof turnInput> & { opening?: true };

// Accept only ordered IDs. Resolve their kitchen in this city and re-read the
// menu over the authorized MCP connection. No client price or label is trusted.
// `known` holds what the server itself has just read for the same table.
export async function screen(event:Event,known:Choice[],store:Conversations,api:Gateway,cart:Cart,city:string) {
  const ids=event.screenDishIds?.length?event.screenDishIds:event.openDishId?[event.openDishId]:[];
  if(ids.length===known.length&&known.every((dish,i)=>!dish.items&&dish.dish_id===ids[i]))return known;
  const found=new Map<string,Choice>();
  const invalid=()=>new Problem('INVALID_SCREEN','Refresh the displayed dishes.');
  if(ids.length){
    const mapping=await store.kitchensFor(ids,city);
    if(mapping.length!==ids.length)throw invalid();
    for(const restaurant_id of new Set(mapping.map(row=>row.restaurant_id))){
      const {dishes,currency,...kitchen}=await api.call('get_menu',{restaurant_id},{bound:binding(cart)});
      if(kitchen.city!==city)throw invalid();
      for(const {eligible,issues,...dish} of dishes) {
        if(ids.includes(dish.dish_id))found.set(dish.dish_id,{...kitchen,...dish});
      }
    }
  }
  return ids.map(id=>{const item=found.get(id);if(!item)throw invalid();return item;});
}
