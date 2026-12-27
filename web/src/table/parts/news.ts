import type { Order } from '../types.ts';
import { shortName } from '../lib/words.ts';

/** What there is to say about an order at each of its stages. */
const linesOf = (o: Order) => {
  const what = o.lines.length === 1 ? shortName(o.lines[0]?.dish.name ?? 'order') : 'order';
  return [
    `Waiting for ${o.kitchen}.`,
    `${o.kitchen} has your order.`,
    `${o.kitchen} is making your ${what}.`,
    'Your tiffin has left the kitchen.',
    'Your tiffin is at the door. Enjoy it.',
  ];
};
/** What is happening to it now. */
export const newsOf = (o: Order) => linesOf(o)[o.stage]!;
/** Everything that has happened since it was placed, the newest last. Every live update adds a line to it. */
export const soFar = (o: Order) => linesOf(o).slice(1, o.stage + 1);
