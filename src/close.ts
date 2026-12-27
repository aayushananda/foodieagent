import type { SearchOutput } from './contract.ts';
import { plainWords } from './names.ts';
import { oneName } from './wants.ts';

type Match = SearchOutput['matches'][number];
// Words for food that can stand in for each other. Many of them aren't sold here, which is why someone needs another dish.
const families = [
  'biryani pulao pulav rice khichdi risotto tehri', 'noodles pasta ramen maggi spaghetti macaroni hakka udon', 'fish prawn crab seafood sushi sashimi lobster squid tuna salmon',
  'pav roll paratha bhature burger pizza sandwich wrap naan roti kulcha chapati frankie shawarma taco tacos burrito bread toast fries hotdog kathi quesadilla',
  'dosa idli vada upma uttapam appam pongal sambar', 'puri chaat bhel samosa samosas kachori dabeli pakora pakoda pakode bhajiya bhaji nachos',
  'sweet dessert desserts jamun rasmalai custard brownie chikki cake cakes ice cream kulfi jalebi kheer halwa ladoo laddu barfi pastry donut donuts cookie cookies chocolate waffle waffles pancake mithai',
  'manchurian schezwan kung pao momo momos dumpling dumplings chinese hakka chilli noodles', 'salad quinoa sprouts soup bowl oats healthy smoothie',
  'dal chole makhani rajma chana curry sabzi kadhi sambar', 'paneer tofu cheese', 'chicken mutton lamb kebab kebabs kabab tikka tandoori wings keema butter rogan josh korma meat',
  'egg omelette omelet bhurji', 'crab prawn shellfish',
].map(words => new Set(words.split(' ')));
/** Whether people know this as a dish or a kind of dish, sold here or not. */
export const isDish = (words: string) => plainWords(words).split(' ').some(word => families.some(family => family.has(word)));
/** Every word here that is food, with more that people ask for and nobody sells. */
const foods = new Set([...families.flatMap(family => [...family]), ...`mushroom mushrooms corn palak spinach gobi cauliflower matar peas bhindi okra baingan toast tea coffee chai lassi juice water coke cola pepsi milkshake shake smoothies beer wine
  thali hyderabadi dum coastal lemon rava medu millet peanut grilled vegetable veggies papad raita chutney pickle achar platter sushi tiramisu cheesecake macaron croissant bagel falafel hummus kimchi bibimbap pho curries steak bbq barbecue ribs bacon ham pork beef turkey duck
  keema biryanis gravy starters snacks chips popcorn omelettes congee porridge cereal muesli granola yogurt yoghurt fruit fruits mango banana apple salads soups`.split(/\s+/)]);
/** Words that belong to the name of a dish, but don't say enough on their own. */
const kinds = new Set('aloo gulab jeera kadai mysore pani chettinad fry fried masala cream malai shahi afghani achari hari garlic lemon special'.split(' '));
export const isFood = (word: string) => foods.has(word) && !vague.has(word);
/** All of them. Typing mistakes are held against this list. */
export const everyFood = [...foods, ...kinds];
export const inName = (word: string) => isFood(word) || kinds.has(word);
const vague = new Set(['veg', 'masala', 'special', 'regular', 'large', 'combo', 'coastal', 'spicy', 'mild', 'dish', 'food', 'indian', 'south', 'north', 'street', 'fried']);

/** Gulab jamun, kulfi, cake. */
export const isSweet = (words: string) => plainWords(words).split(' ').some(word => families[6]!.has(word));
const drinks = new Set('tea coffee chai lassi juice water coke cola pepsi milkshake milkshakes shake shakes beer wine soda'.split(' '));
/** Something to drink. No kitchen here has any, and no dish is like it. */
export function isDrink(said: string): boolean {
  const words = kindsOfFood(said);
  return words.some(word => drinks.has(word)) && !words.some(word => families.some(family => family.has(word)));
}
/** The words that say which food it is. Whoever wants sweet corn soup or a sweet lassi doesn't want a sweet. */
const kindsOfFood = (said: string) => plainWords(said).replace(oneName, name => name.replace(/^(?:sweet|hot) /, '')).split(' ').filter(word => !vague.has(word));
/** Whoever wants fish would rather have chicken than idli. */
const meats = new Set(`fish prawn prawns crab seafood sushi sashimi lobster squid tuna salmon chicken mutton lamb goat kebab kebabs kabab keema wings
  pork beef turkey duck bacon ham steak ribs meat nonveg`.split(/\s+/));

/** And whoever wants dal has no use for prawns. */
const greens = new Set('paneer tofu soya dal daal chole rajma chana sabzi kadhi aloo gobi palak matar bhindi baingan mushroom'.split(' '));

/**
 * The dish that comes nearest to something nobody has, or none when nothing is like it: no dish is like a coffee. All of these fit
 * every limit. `here` is one kitchen's menu, and there any other dish will do. Nobody who wants biryani means a sweet.
 */
export function closeTo(wanted: string, all: Match[], taste: 'sweet' | 'mild' | 'spicy' | null = null, here = false): Match | undefined {
  if (isDrink(wanted)) return undefined;
  const asked = kindsOfFood(wanted.toLowerCase().replace(/\bnon[ -]?veg\w*/g, 'nonveg'));
  const score = (d: Match) => {
    const words = plainWords(d.dish_name + ' ' + d.cuisine).split(' ').filter(word => !vague.has(word));
    return asked.filter(word => words.includes(word)).length * 3 +
      families.filter(family => asked.some(word => family.has(word)) && words.some(word => family.has(word))).length * 2;
  };
  const [meat, green] = [meats, greens].map(words => asked.some(word => words.has(word)));
  const alike = meat && !green ? all.filter(d => d.veg_type === 'nonveg') : green && !meat ? all.filter(d => d.veg_type === 'veg') : [];
  const scored = (alike.length ? alike : all).map(d => ({ d, score: score(d) + (meat && alike.length ? 1 : 0) })).filter(({ d, score }) => taste === 'sweet' || score || d.cuisine !== 'Desserts');
  const spice = { sweet: 1, mild: 1, spicy: -1 };
  const [nearest] = scored.sort((a, b) => b.score - a.score || (taste ? spice[taste] * (a.d.spice_level - b.d.spice_level) : 0) || b.d.dish_rating - a.d.dish_rating ||
    a.d.eta_minutes - b.d.eta_minutes || a.d.dish_id.localeCompare(b.d.dish_id, 'en'));
  return nearest && (nearest.score || here || (taste && taste !== 'sweet')) ? nearest.d : undefined;
}
