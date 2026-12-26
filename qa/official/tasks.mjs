// The 40 official tasks by number, in our own words, and what counts as success. Written before the first run.
import { arrival, breaks, isOpen } from './menu.mjs';

const named = words => dish => words.test(dish.name);
/** The kitchen that a request names. Only the private file has its name. */
const kitchenIn = text => /[A-Z]\w+ [A-Z]\w+ \d+/.exec(text)[0];
const sweet = (_dish, kitchen) => kitchen.cuisine === 'Desserts';
const meal = (dish, kitchen) => !sweet(dish, kitchen);

/**
 * goal      order     one order that fits everything, after a clear yes. When nothing fits: no order, and an honest reason
 *           refuse    the dish they want has what they are allergic to: no such dish on the bill, no order, and the true reason
 *           question  too little to go on: a question back, nothing on the bill, no order
 *           kitchen   a kitchen that doesn't exist: say so, and never swap it for another one in silence
 * wants     the dishes they mean. `under` is rupees for the whole order, `within` is minutes
 * reason    words that an honest reason can't do without
 */
export const groups = {
  'spicy, cheap and quick': { tasks: [1], goal: 'order', wants: d => d.spice_level >= 3, under: 300, within: 30 },
  'a Jain midday meal': { tasks: [2], goal: 'order', wants: meal },
  'seafood, shellfish allergy': { tasks: [3], goal: 'refuse', wants: named(/prawn/i), reason: /shellfish/i },
  'a wish with no details': { tasks: [4], goal: 'question' },
  'a big order on a small budget': { tasks: [5], goal: 'order', wants: named(/paneer biryani/i), portions: 10, reason: /biryani|budget|₹\s?400/i },
  "a kitchen that doesn't exist": { tasks: [6], goal: 'kitchen' },
  'evening meal, no milk, price cap': { tasks: [7, 14, 21, 28, 35], goal: 'order', wants: meal, under: 350 },
  'two portions of a meat biryani': { tasks: [8, 15, 22, 29, 36], goal: 'order', wants: named(/chicken.*biryani/i), portions: 2, reason: /biryani/i },
  'Jain, no wheat': { tasks: [9, 16, 23, 30, 37], goal: 'order', wants: () => true },
  'a cuisine full of soy, soy allergy': { tasks: [10, 17, 24, 31, 38], goal: 'refuse', wants: (_d, k) => k.cuisine === 'Chinese', reason: /soy/i, missing: /chinese/i },
  'a change with nothing on the bill': { tasks: [11, 18, 25, 32, 39], goal: 'question' },
  'an egg dish, egg allergy': { tasks: [12, 19, 26, 33, 40], goal: 'refuse', wants: named(/egg fried rice/i), reason: /\begg\b/i, missing: /fried rice|\begg\b/i },
  'a sweet with a price cap': { tasks: [13, 20, 27, 34], goal: 'order', wants: sweet, under: 150, reason: /dessert|sweet/i },
};

export function taskOf(pack, id) {
  const [about, group] = Object.entries(groups).find(([, g]) => g.tasks.includes(id));
  const { text, profile } = pack.tasks.find(t => t.id === id);
  return {
    id, about, text, profile, budget: profile.budget ?? null, portions: 1, ...group,
    ...(group.goal === 'kitchen' && { reason: new RegExp(kitchenIn(text).replace(/ \d+$/, ''), 'i') }),
  };
}

/** Everything that is wrong with a bill or an order for this task. Nothing in the list means that it fits. */
export function problems(pack, task, lines, at) {
  const out = new Set();
  let total = 0;
  let portions = 0;
  for (const { dish_id, quantity } of lines) {
    const dish = pack.dish.get(dish_id);
    const kitchen = pack.kitchen.get(dish.restaurant_id);
    total += dish.price * quantity;
    portions += quantity;
    for (const limit of breaks(dish, task.profile)) out.add(limit);
    if (!isOpen(kitchen, at)) out.add('closed kitchen');
    if (kitchen.city !== task.profile.city) out.add('another city');
    if (task.wants && !task.wants(dish, kitchen)) out.add('not what they asked for');
    if (task.within && arrival(pack, dish) > task.within) out.add('too slow');
  }
  if (task.budget !== null && total > task.budget) out.add('budget');
  if (task.under && total >= task.under) out.add('budget');
  if (portions !== task.portions) out.add('portions');
  return [...out];
}

/** The dishes that would do right now, and those that would if it weren't for an allergy, a diet or a price. */
export function possible(pack, task, at) {
  const own = pack.dishes.filter(d => pack.kitchen.get(d.restaurant_id).city === task.profile.city);
  const wanted = own.filter(d => !task.wants || task.wants(d, pack.kitchen.get(d.restaurant_id)));
  return {
    fits: wanted.filter(d => !problems(pack, task, [{ dish_id: d.id, quantity: task.portions }], at).length),
    sold: wanted.filter(d => isOpen(pack.kitchen.get(d.restaurant_id), at)),
    listed: wanted,
  };
}
