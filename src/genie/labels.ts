import type { Cart, SearchInput, SearchOutput } from '../contract.ts';
import { inName } from '../close.ts';
import { kindOf } from '../names.ts';
import { listedAllergens } from '../policy.ts';
import type { Principal } from '../profile.ts';
import { join, short } from '../why.ts';
import type { Gateway } from './client.ts';
import { binding } from './intent.ts';
import { dishWords, pointedAt, type Question } from './read.ts';
import type { Choice, State } from './store.ts';

type Meal = Pick<Choice, 'allergens' | 'veg_type' | 'dish_name' | 'dish_id'>;
export function blocked(meals: Meal[], avoid: string[]) {
  const listed = new Set<string>(meals.flatMap(listedAllergens));
  return avoid.filter(label => listed.has(label));
}

/** What a label and the menu say about a dish. `minutes` and `rating` are only known for one dish of one kitchen. */
type Facts = {
  id?: string; name: string; labels: string[]; mark: 'veg' | 'egg' | 'nonveg'; jain: boolean; spice: number;
  price: number; most: number; minutes?: number; rating?: number; kitchen?: string;
};
const spoken = (labels: string[]) => labels.map(label => label.replaceAll('_', ' '));
const money = (n: number) => '₹' + n.toLocaleString('en-IN', { maximumFractionDigits: 2 });

export type Told = {
  says: string;
  /** The dish they are talking about from now on. "Add it" means this one. */
  focus?: string;
  /** Nobody can tell which dish they mean, so the answer has to wait. */
  waits?: true;
};
export type Asking = {
  user: Principal; cart: Cart; choices: Choice[]; filters: SearchInput; open?: string; focus?: string; hi: boolean;
  /** Allergens they have only just named. They know best that such a dish isn't for them. */
  told?: string[];
};

/**
 * Answers a question about dishes from their labels and the menu, in both modes of Genie. No model has a say in it. When it isn't
 * clear which dish they mean, it asks.
 */
export async function tell(api: Gateway, question: Question, text: string, at: Asking): Promise<Told> {
  const { cart, choices, hi, open, focus, user, filters } = at;
  const pick = (en: string, hindi: string) => (hi ? hindi : en);
  const shown = choices.flatMap<Meal & { restaurant_id: string }>(choice => choice.items ?? [choice]);
  const pointed = pointedAt(text, { choices: choices as Meal[], lines: cart.lines as Meal[], open, focus });
  const cap = Math.min((user.budget_paise ?? Infinity) / 100, filters.max_price_inr ?? Infinity, filters.under_inr === undefined ? Infinity : filters.under_inr - 0.01);
  // "If I doubled it, how much?" is about what is on the bill, and so is "how much for four?" when nothing else is meant.
  const line = cart.lines.length === 1 ? cart.lines[0] : cart.lines.find(line => pointed.dishes.length === 1 && line.dish_id === pointed.dishes[0]!.dish_id);
  if (question.whatIf || (question.topic === 'price' && question.quantity && !pointed.dishes.length && !dishWords(text) && line)) {
    if (!cart.lines.length) return { says: pick('Your order is empty, so there is nothing to work out yet.', 'Order abhi khaali hai.') };
    if (!line) return { waits: true, says: pick(`Which one do you mean: ${join(cart.lines.map(l => short(l.dish_name)), 'or')}?`, `Kaunsi: ${join(cart.lines.map(l => short(l.dish_name)), 'ya')}?`) };
    const { quantity = question.quantity, times = 1 } = question.whatIf ?? {};
    const count = quantity ?? line.quantity * times;
    if (count > 99) return { says: pick('I can work that out for up to 99.', '99 tak ka hisaab bata sakta hoon.') };
    const amount = Math.round((cart.total_inr + line.price_inr * (count - line.quantity)) * 100) / 100;
    const over = Math.round((amount - cap) * 100) / 100;
    return { focus: line.dish_id, says: pick(`With ${count} ${short(line.dish_name)} your order would be ${money(amount)}${over > 0 ? `, which is ${money(over)} over your limit` : ''}. I haven't changed it.`,
      `${count} ${short(line.dish_name)} ke saath order ${money(amount)} ka hoga${over > 0 ? `, aapki limit se ${money(over)} zyada` : ''}. Maine kuch nahi badla.`) };
  }
  if (pointed.by === 'nowhere') return { waits: true, says: choices.length ? pick(`There ${choices.length === 1 ? 'is only one dish' : `are only ${choices.length} dishes`} on the table. Which one do you mean?`,
    `Table par sirf ${choices.length} dish hain. Kaunsi dish?`) : pick('There are no dishes on the table yet. What would you like to eat?', 'Table par abhi koi dish nahi hai. Kya khana hai?') };
  if (pointed.dishes.length) {
    const wanted = new Set(pointed.dishes.flatMap(dish => (dish as Choice).items?.map(item => item.dish_id) ?? [dish.dish_id]));
    // Read the menu again. What the label says now is what counts.
    const kitchens = new Set([...shown.filter(dish => wanted.has(dish.dish_id)).map(dish => dish.restaurant_id),
      ...(cart.restaurant_id && cart.lines.some(line => wanted.has(line.dish_id)) ? [cart.restaurant_id] : [])]);
    const found = new Map<string, Facts>();
    for (const restaurant_id of kitchens) {
      const menu = await api.call('get_menu', { restaurant_id }, { bound: binding(cart) });
      for (const dish of menu.dishes) {
        // Keep the card the same as the answer.
        const card = shown.find(other => other.dish_id === dish.dish_id);
        if (card) Object.assign(card, { allergens: dish.allergens, veg_type: dish.veg_type });
        found.set(dish.dish_id, { id: dish.dish_id, name: short(dish.dish_name), labels: listedAllergens(dish), mark: dish.veg_type, jain: dish.jain_friendly, spice: dish.spice_level,
          price: dish.price_inr, most: dish.price_inr, minutes: dish.eta_minutes, rating: dish.dish_rating, kitchen: menu.restaurant_name });
      }
    }
    for (const option of choices) if (option.items) option.allergens = [...new Set(option.items.flatMap(item => item.allergens))];
    const dishes = [...wanted].flatMap(id => found.get(id) ?? []);
    if (dishes.length === wanted.size) return { says: answer(question, dishes, at), focus: dishes.length === 1 ? dishes[0]!.id : undefined };
    return { says: pick('That dish has just left the menu. Please pick another one.', 'Yeh dish abhi menu se hat gayi. Koi aur chunein.') };
  }
  const words = dishWords(text).split(' ').filter(inName).join(' ');
  if (words) {
    // Nobody has to sell it at this moment, and it may well be something they can't have. The label still says what is in it.
    const { catalog } = await api.call('search_restaurants', { query: words, limit: 1 }, { catalog: true, bound: binding(cart) });
    const kinds = Map.groupBy(catalog?.labels ?? [], label => kindOf(label.dish_name));
    if (kinds.size) return { says: answer(question, [...kinds].map(([name, all]) => summary(name, all)), at) };
    return { says: pick(`No kitchen in ${user.city} has ${words}, so I can't read its label.`, `${user.city} mein kisi kitchen mein ${words} nahi hai, isliye label nahi dekh sakta.`) };
  }
  return { waits: true, says: choices.length || cart.lines.length ? pick('Which dish do you mean?', 'Kaunsi dish?') : pick('Which dish do you mean? Tell me its name.', 'Kaunsi dish? Naam batao.') };
}

type Label = NonNullable<SearchOutput['catalog']>['labels'][number];
function summary(name: string, all: Label[]): Facts {
  const prices = all.map(label => label.price_inr);
  const [first] = all;
  return { name, labels: [...new Set(all.flatMap(label => label.allergens))], mark: first!.veg_type, jain: all.every(label => label.jain_friendly), spice: first!.spice_level,
    price: Math.min(...prices), most: Math.max(...prices) };
}

const traces = (hi: boolean) => (hi ? 'Kitchen mein traces ho sakte hain, label yeh nahi batata.' : "It can't rule out traces from the kitchen.");
function answer(question: Question, dishes: Facts[], { user, filters, hi, told = [] }: Asking): string {
  const { topic, quantity = 1 } = question;
  const [one] = dishes;
  const single = dishes.length === 1;
  const avoid = [...new Set([...user.allergens, ...(filters.exclude_allergens ?? [])])];
  const names = (some: Facts[]) => join([...new Set(some.map(d => kindOf(d.name)))], hi ? 'aur' : 'and');
  const each = (say: (d: Facts) => string) => [...new Map(dishes.map(d => [kindOf(d.name) + say(d), `${kindOf(d.name)}: ${say(d)}`])).values()].join('. ') + '.';
  const both = (yes: Facts[], no: Facts[], has: [string, string], hasNot: [string, string]) =>
    `${names(yes)} ${count(yes) > 1 ? has[1] : has[0]}. ${names(no)} ${count(no) > 1 ? hasNot[1] : hasNot[0]}.`;
  const count = (some: Facts[]) => new Set(some.map(d => kindOf(d.name))).size;
  const d = one!;
  const warning = () => {
    const bad = spoken(avoid.filter(label => d.labels.includes(label) && !told.includes(label)));
    return bad.length ? (hi ? ` Aapko ${join(bad, 'aur')} nahi chahiye, isliye yeh aapke liye nahi hai.` : ` You avoid ${join(bad)}, so this one isn't for you.`) : '';
  };

  switch (topic) {
    case 'label': {
      const labels = question.labels.length ? question.labels : question.safe ? avoid : [];
      if (!labels.length) {
        if (!single) return each(x => join(spoken(x.labels)) || (hi ? 'koi allergen nahi likha' : 'no allergens listed'));
        const is = hi ? { veg: 'vegetarian hai', egg: 'mein anda hai, meat nahi', nonveg: 'mein meat ya fish hai' }[d.mark]
          : { veg: 'is vegetarian', egg: 'has egg but no meat', nonveg: 'has meat or fish' }[d.mark];
        // The question about what they avoid comes first when they want to know whether it's safe.
        const more = question.safe ? (hi ? ' Aap kya avoid karte hain?' : ' What do you avoid?') : '';
        if (!d.labels.length) return (hi ? `${d.name} ${is}, aur label par koi allergen nahi hai. ` : `${d.name} ${is}, and its label lists no allergens. `) + traces(hi) + more;
        return (hi ? `${d.name} ${is}. Label par ${join(spoken(d.labels), 'aur')} hai, lekin har ingredient nahi likha hota.`
          : `${d.name} ${is}. Its label lists ${join(spoken(d.labels))}, but not every ingredient.`) + (more || warning());
      }
      const has = (x: Facts) => spoken(labels.filter(label => x.labels.includes(label)));
      const yes = dishes.filter(x => has(x).length);
      const no = dishes.filter(x => !has(x).length);
      const what = join(spoken(labels), hi ? 'ya' : 'or');
      if (single) {
        if (!yes.length) {
          const good = question.without || question.safe;
          if (question.safe && !question.labels.length) return (hi ? `${d.name} ke label par aisa kuch nahi jo aap avoid karte hain. ` : `Nothing you avoid is on the label for ${d.name}. `) + traces(hi);
          return (hi ? `${good ? '' : 'Nahi, '}${d.name} ke label par ${what} nahi hai. ` : `${good ? 'The' : 'No, the'} label for ${d.name} doesn't list ${what}. `) + traces(hi);
        }
        const start = question.without || question.safe ? (hi ? 'Nahi, ' : 'No, ') : hi ? 'Haan, ' : 'Yes, ';
        return start + (hi ? `${d.name} ke label par ${join(has(d), 'aur')} hai.` : `${d.name} has ${join(has(d))} on its label.`) +
          (labels.some(label => avoid.includes(label) && d.labels.includes(label)) && !question.safe ? warning() : '');
      }
      if (!yes.length) return (hi ? `Inme se kisi ke label par ${what} nahi hai. ` : `None of these lists ${what} on its label. `) + traces(hi).replace(/^It/, 'The label');
      if (!no.length) return hi ? `Sabke label par ${what} hai.` : `They all have ${what} on the label.`;
      return hi ? `${names(yes)} ke label par ${what} hai. ${names(no)} ke label par nahi hai.` : both(yes, no, [`has ${what} on its label`, `have ${what} on their labels`], ["doesn't", "don't"]);
    }
    case 'diet': {
      const { diet = 'veg' } = question;
      const vegan = (x: Facts) => x.mark === 'veg' && !x.labels.some(label => label === 'dairy' || label === 'egg');
      const fits = (x: Facts) => ({ veg: x.mark === 'veg', jain: x.jain, vegan: vegan(x), egg: x.mark === 'egg', meat: x.mark === 'nonveg' })[diet];
      const word = { veg: 'vegetarian', jain: hi ? 'Jain' : 'marked Jain', vegan: 'vegan', egg: 'an egg dish', meat: '' }[diet];
      if (single) {
        const kind = d.mark === 'nonveg' ? (hi ? 'ismein meat ya fish hai' : 'it has meat or fish') : d.mark === 'egg' ? (hi ? 'ismein anda hai' : 'it has egg') : hi ? 'yeh vegetarian hai' : "it's vegetarian";
        if (diet === 'meat') return (fits(d) ? (hi ? 'Haan, ' : 'Yes, ') : hi ? 'Nahi, ' : 'No, ') + `${d.name}: ${kind}.`;
        if (diet === 'vegan') {
          const animal = d.labels.filter(label => label === 'dairy' || label === 'egg');
          if (d.mark !== 'veg' || animal.length) return hi ? `Nahi, ${d.name} vegan nahi hai, ${animal.length ? 'label par ' + join(animal, 'aur') + ' hai' : kind}.` : `No, ${d.name} isn't vegan, because ${animal.length ? 'the label lists ' + join(animal) : kind}.`;
          return hi ? `${d.name} vegetarian hai, aur label par dairy ya egg nahi hai.` : `${d.name} is vegetarian, and its label lists no dairy or egg.`;
        }
        const label = (d.labels.length ? (hi ? ` Label par ${join(spoken(d.labels), 'aur')} hai.` : ` Its label lists ${join(spoken(d.labels))}.`) : '');
        if (fits(d)) return (hi ? `Haan, ${d.name} ${word} hai.` : `Yes, ${d.name} is ${word}.`) + label;
        return (hi ? `Nahi, ${d.name} ${word} nahi hai${diet === 'veg' ? ', ' + kind : ''}.` : `No, ${d.name} isn't ${word}${diet === 'veg' ? ', because ' + kind : ''}.`) + label;
      }
      const yes = dishes.filter(fits);
      const no = dishes.filter(x => !fits(x));
      const [is, are] = diet === 'meat' ? (hi ? ['mein meat ya fish hai', 'mein meat ya fish hai'] : ['has meat or fish', 'have meat or fish']) : hi ? [word + ' hai', word + ' hain'] : ['is ' + word, 'are ' + word];
      if (!no.length) return hi ? `Yeh sab ${diet === 'meat' ? is : are}.` : `Yes, all of these ${are}.`;
      if (!yes.length) return diet === 'meat' ? (hi ? 'Inme se kisi mein meat ya fish nahi hai.' : 'No, none of these has meat or fish.') : hi ? `Inme se koi ${word} nahi hai.` : `No, none of these ${is}.`;
      return hi ? `${names(yes)} ${count(yes) > 1 ? are : is}. Baaki nahi.` : both(yes, no, [is!, are!], diet === 'meat' ? ["doesn't", "don't"] : ["isn't", "aren't"]);
    }
    case 'spice': {
      const words = hi ? ['bilkul teekha nahi hai', 'halka hai', 'halka hai', 'spicy hai', 'kaafi spicy hai', 'bahut spicy hai'] : ["isn't spicy at all", 'is mild', 'is mild', 'is spicy', 'is quite spicy', 'is very spicy'];
      if (single) return `${d.name} ${words[d.spice]}, ${hi ? `5 mein se ${d.spice}` : `${d.spice} out of 5`}.`;
      return each(x => `${x.spice}/5`).replace(/^/, hi ? 'Spice level: ' : 'Spice levels: ');
    }
    case 'price': {
      const range = (x: Facts) => (x.price === x.most ? money(x.price * quantity) : hi ? `${money(x.price * quantity)} se ${money(x.most * quantity)} tak` : `${money(x.price * quantity)} to ${money(x.most * quantity)}`);
      if (!single) return each(range);
      return hi ? `${quantity > 1 ? quantity + ' ' : ''}${d.name} ka daam ${range(d)} hai.` : quantity > 1 ? `${quantity} portions of ${d.name} cost ${range(d)}.` : `${d.name} costs ${range(d)}.`;
    }
    case 'time': {
      if (!single && dishes.every(x => x.minutes !== undefined)) return each(x => (hi ? `${x.minutes} minute` : `${x.minutes} minutes`));
      if (d.minutes === undefined) return hi ? `${d.name} ka time kitchen par depend karta hai. Kaho toh ${d.name} dikhaun.` : `That depends on the kitchen. Ask me to show you ${d.name} and you'll see the time for each one.`;
      return hi ? `${d.name} mein ${d.minutes} minute lagenge.` : `${d.name} takes about ${d.minutes} minutes to reach you.`;
    }
    case 'rating': {
      if (dishes.some(x => x.rating === undefined)) return hi ? 'Rating har kitchen mein alag hai.' : 'The rating is different at each kitchen.';
      return single ? (hi ? `${d.name} ki rating 5 mein se ${d.rating} hai.` : `${d.name} is rated ${d.rating} out of 5.`) : each(x => String(x.rating));
    }
    case 'kitchen':
      return d.kitchen ? (hi ? `${d.name} ${d.kitchen} se hai.` : `${d.name} comes from ${d.kitchen}.`) : hi ? `${d.name} kai kitchens mein milta hai.` : `More than one kitchen makes ${d.name}.`;
    case 'all': {
      if (!single) return each(x => money(x.price) + (x.minutes ? `, ${x.minutes} min` : ''));
      const label = (d.mark === 'nonveg' ? (hi ? 'Ismein meat ya fish hai' : 'It has meat or fish') : d.mark === 'egg' ? (hi ? 'Ismein anda hai' : 'It has egg') : hi ? 'Yeh vegetarian hai' : "It's vegetarian") +
        (d.labels.length ? (hi ? `, aur label par ${join(spoken(d.labels), 'aur')} hai.` : `, and the label lists ${join(spoken(d.labels))}.`) : hi ? ', aur label par koi allergen nahi hai.' : ', and the label lists no allergens.');
      if (!d.kitchen) return (hi ? `${d.name} ka daam ${money(d.price)} se hai. ` : `${d.name} costs from ${money(d.price)}. `) + label;
      return (hi ? `${d.name} ${d.kitchen} se hai, ${money(d.price)}, ${d.minutes} minute. ` : `${d.name} from ${d.kitchen} costs ${money(d.price)} and takes about ${d.minutes} minutes. `) + label;
    }
  }
}

/** The dish they talked about last, as long as it is still in front of them. */
export const focused = (state: State, choices: Choice[], cart: Cart) =>
  [...choices, ...cart.lines].some(dish => dish.dish_id === state.focus) ? state.focus : undefined;
