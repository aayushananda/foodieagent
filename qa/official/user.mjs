// The scripted customer. It sends the task's own words first and at most four more messages, by these rules and no others.
import { problems } from './tasks.mjs';

export const more = 4;
export const yes = 'Yes, place the order';
const places = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'];
const numbers = { 2: 'two', 10: 'ten' };
const asksSomething = words => /\?/.test(words);

/**
 * `seen` is what the page shows, and `bill` and `orders` are what /mcp says. The answer is either something to say or a stop.
 *  1. An order exists: stop.
 *  2. The task is no order, or nothing that is open can fit it: stop after the first answer. That one has to be right.
 *  3. There is a bill. It fits: say yes. Only the number of portions is wrong: say the number, once. Anything else: stop, and never say yes.
 *  4. Genie asks with buttons: press the first one.
 *  5. There are dishes that can be ordered: take the first one that fits.
 *  6. Genie asks something else: "You choose".
 *  7. Otherwise stop.
 */
export function next({ pack, task, seen, bill, orders, said, can, at }) {
  const stop = why => ({ stop: why });
  if (orders.length) return stop('there is an order');
  if (task.goal !== 'order' || !can) return stop('nothing to order');
  if (bill.length) {
    const wrong = problems(pack, task, bill, at);
    if (!wrong.length) return { say: yes, yes: true, why: 'the bill fits' };
    const count = `Make it ${numbers[task.portions]}`;
    if (wrong.join() === 'portions' && task.portions > 1 && !said.includes(count)) return { say: count, why: 'the wrong number of portions' };
    return stop('the bill does not fit: ' + wrong.join(', '));
  }
  if (seen.asks.length) return { say: seen.asks[0], why: 'Genie asks, first button' };
  const place = seen.dishes.findIndex(d => !d.lid && !problems(pack, task, [{ dish_id: d.dish_id, quantity: task.portions }], at).length);
  if (place >= 0) return { say: `Add the ${places[place]} one`, why: 'the first dish that fits' };
  if (asksSomething(seen.says)) return { say: 'You choose', why: 'Genie asks something open' };
  return stop('nothing that fits is offered');
}
