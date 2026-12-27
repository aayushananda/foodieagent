/**
 * What someone asks for, read the same way by the tools, by Genie, by the table and by the heading above it. A search is made
 * of plain words, ranges and an order. This file works out what each word means, so that nobody who asks has to know whether
 * it is an allergen, a cuisine, a category, a kitchen or part of a dish's name. The browser uses it too.
 */
import type { SearchInput } from './contract.ts';
import { goesBy, onTheMenu, plainWords } from './names.ts';
import { normalize } from './units.ts';
import type { Diet } from './why.ts';

/** Every number a dish has, by the name it has in the answers. */
export const fields = ['total_inr', 'eta_minutes', 'spice_level', 'dish_rating', 'rating', 'distance_km', 'price_band', 'prep_minutes'] as const;
export type Field = (typeof fields)[number];
export interface Range { at_least?: number; at_most?: number; over?: number; under?: number }
export type Ranges = Partial<Record<Field, Range>>;
/** What a search can look at. The browser doesn't know every number of a kitchen, and a number that isn't there is never held against a dish. */
export type Facts = {
  dish_name: string; restaurant_name: string; cuisine: string; veg_type: 'veg' | 'egg' | 'nonveg'; jain_friendly: boolean; allergens: string[];
} & Partial<Record<Field, number>>;

/** On a dish whose label nobody has filled in. It is never free of anything. */
export const UNLISTED = 'not_listed';
export const spicy = 3;

export type Meaning = { said: string } & (
  /** `part` is food that the label only knows as part of something larger, such as cheese. */
  | { is: 'allergen'; labels: string[]; part?: boolean }
  | { is: 'cuisine'; cuisines: string[] }
  | { is: 'mark'; mark: 'veg' | 'nonveg' | 'meat' | 'jain' | 'eggetarian' | 'vegan' }
  | { is: 'taste'; range: Range }
  | { is: 'size'; size: string }
  /** Part of a dish's name, or the name of a kitchen. Any of these names will do. */
  | { is: 'name'; names: string[] }
  /** Something that no menu says, such as how much protein a dish has. */
  | { is: 'unsaid' });

const table = <T>(rows: [T, string][]) => new Map(rows.flatMap(([value, words]) => words.split(',').map(word => [word.trim(), value] as const)));
/** The labels, and words that say exactly the same. */
const labels = table<string[]>([
  [['dairy'], 'dairy,milk,lactose'], [['egg'], 'egg'], [['gluten'], 'gluten'], [['peanut'], 'peanut,peanuts'], [['shellfish'], 'shellfish'], [['soy'], 'soy'],
  [['tree_nut'], 'tree nut,tree nuts'], [['peanut', 'tree_nut'], 'nut,nuts'],
]);
/** Food that a label only knows as part of one of these. To leave it out, the whole group has to go. */
const parts = table<string[]>([
  [['dairy'], 'cheese,cream,butter,buttery,ghee,curd,yogurt,malai,khoya,mozzarella,buttermilk,lassi'],
  [['gluten'], 'wheat,maida,flour'], [['soy'], 'tofu,soy sauce'], [['shellfish'], 'prawn,crab,lobster'],
  [['tree_nut'], 'almond,almonds,cashew,cashews,walnut,walnuts,pistachio,pistachios,hazelnut,hazelnuts'],
]);
const cuisines = table<string[]>([
  [['South Indian'], 'south indian'], [['North Indian'], 'north indian'], [['Chinese'], 'chinese'], [['Street Food'], 'street food'], [['Healthy'], 'healthy'], [['Seafood'], 'seafood'],
  [['Desserts'], 'dessert,sweet'], [['South Indian', 'North Indian', 'Biryani', 'Street Food'], 'indian'],
]);
const marks = new Set<string>(['veg', 'nonveg', 'meat', 'jain', 'eggetarian', 'vegan'] satisfies Extract<Meaning, { is: 'mark' }>['mark'][]);
const tastes = table<Range>([[{ at_least: spicy }, 'spicy'], [{ at_least: spicy + 1 }, 'very spicy'], [{ under: spicy }, 'mild'], [{ at_most: 0 }, 'no spice']]);
const sizes = new Set(['large', 'combo', 'special', 'regular']);
/** Other words for the same, most of them Hindi. */
const same = new Map(Object.entries({
  'south indian': 'southindian,madrasi,south india', 'north indian': 'northindian,punjabi,mughlai,north india', chinese: 'indo chinese,chinese food', 'street food': 'streetfood,snack,snacks', healthy: 'healthier,health food,healthy food', seafood: 'sea food',
  dessert: 'desserts,desert,deserts,pudding', sweet: 'sweets,sweet dish,sweet dishes,meetha,meethi,mitha,mithai', indian: 'indian food,desi',
  veg: 'vegetarian,veggie,pure veg,shakahari', nonveg: 'non veg,non vegetarian,nonvegetarian', meat: 'meaty,maas,mans', eggetarian: 'eggitarian',
  spicy: 'spice,hot,teekha,teekhi,teekhe,tikha,tikhi,tikhe,masaledar,chatpata,chatpati,mirch,mirchi', 'very spicy': 'extra spicy,fiery',
  mild: 'not spicy,less spicy,light spice,kam teekha,kam teekhi,kam teekhe,kam mirch', 'no spice': 'unspicy,bland',
  large: 'big,bada,badi,bade', combo: 'combos', regular: 'normal,small',
  dairy: 'milk product,milk products,dairy product,dairy products', milk: 'doodh,dudh,milky', 'tree nut': 'dry fruit', 'tree nuts': 'dry fruits', nuts: 'nutty', cheese: 'cheesy', cream: 'creamy', peanut: 'groundnut,moongphali,moongfali,mungfali,singdana', peanuts: 'groundnuts', shellfish: 'shell fish', soy: 'soya,soybean,soybeans,soya bean',
  curd: 'dahi', yogurt: 'yoghurt', khoya: 'mawa', buttermilk: 'chaas', wheat: 'atta,gehu,gehun', almonds: 'badam', cashews: 'cashew nut,cashew nuts,kaju', walnuts: 'akhrot', pistachios: 'pista', rice: 'chawal',
  carbs: 'carb,carbohydrate,carbohydrates', fibre: 'fiber', calories: 'calorie,kcal',
}).flatMap(([word, others]) => others.split(',').map(other => [other, word])));
/** One word for everything that means the same. */
export const oneWord = (said: string) => same.get(said) ?? said;
/** Words for several kinds of dishes, and other names for one. What everybody knows, and no name says. */
const known = table<string[]>([
  [['rice', 'biryani'], 'rice'], [['pav', 'paratha', 'bhature', 'roll', 'dabeli'], 'bread'], [['chaat', 'bhel puri', 'pani puri', 'dabeli'], 'chaat'],
  [['curry', 'crab masala', 'butter masala', 'butter chicken', 'kadai paneer', 'rogan josh', 'dal makhani'], 'curry,gravy'],
  [['aloo'], 'potato,potatoes'], [['chole'], 'chickpea,chickpeas,chana'], [['dal'], 'lentil,lentils'], [['paneer'], 'cottage cheese'], [['khichdi'], 'millet,millets'],
  [['mutton', 'rogan josh'], 'mutton,lamb,goat'],
]);

/** What a word means when it is in one of these tables. Null for everything else, such as the name of a dish. */
export function listed(phrase: string): Meaning | null {
  const said = plainWords(phrase);
  const word = oneWord(said);
  const one = labels.get(word);
  if (one) return { said, is: 'allergen', labels: one };
  const cuisine = cuisines.get(word);
  if (cuisine) return { said, is: 'cuisine', cuisines: cuisine };
  if (marks.has(word)) return { said, is: 'mark', mark: word as 'veg' };
  const range = tastes.get(word);
  if (range) return { said, is: 'taste', range };
  if (sizes.has(word)) return { said, is: 'size', size: word };
  const group = parts.get(word);
  if (group) return { said, is: 'allergen', labels: group, part: true };
  if (amounts.has(word) || manner.has(said)) return { said, is: 'unsaid' };
  const names = known.get(word);
  return names ? { said, is: 'name', names } : null;
}
export const meaningOf = (word: string): Meaning => listed(word) ?? { said: plainWords(word), is: 'name', names: [plainWords(word)] };

export const premises = 'cafe|co|corner|darbar|express|house|hub|junction|kitchen|point|restaurant|dhaba|bhavan|bhawan|palace|hut|hotel|canteen|bakery|diner|bistro|eatery';
/** Kitchens have names such as "Dosa Point 12". No dish has a name like that. */
export const isKitchen = (word: string) => new RegExp(`^\\s*(?:[\\p{L}'&]+ ){0,2}(?:${premises})(?: \\d+)?\\s*$`, 'iu').test(word);

/** "Sweet corn" isn't sweet, and a "hot dog" isn't hot. */
export const oneName = /\b(?:sweet (?:corn|potato(?:es)?|lime|(?:and|n|&) sour|chill?i|chutney|lassi)|hot (?:dogs?|chocolate|coffee|tea|milk|pot))\b/;
/** "Spicy veg biryani" is three wishes. The name of a dish stays in one piece: "veg dum biryani" is called that on the menu. */
function apart(phrase: string): string[] {
  const words = phrase.trim().split(/\s+/);
  if (words.length < 2 || listed(phrase) || isKitchen(phrase) || oneName.test(phrase.toLowerCase()) || onTheMenu.has(plainWords(phrase))) return [phrase];
  const loose = (some: string[]) => { const m = some.length ? listed(some.join(' ')) : null; return !!m && ['mark', 'taste', 'size', 'cuisine'].includes(m.is); };
  for (const n of [2, 1]) {
    if (words.length > n && loose(words.slice(0, n))) return [words.slice(0, n).join(' '), ...apart(words.slice(n).join(' '))];
    if (words.length > n && loose(words.slice(-n))) return [...apart(words.slice(0, -n).join(' ')), words.slice(-n).join(' ')];
  }
  return [phrase];
}

const sizeOf = (name: string) => /\((Large|Combo|Special|Regular)\)/i.exec(name)?.[1]?.toLowerCase() ?? 'regular';
const plainKitchen = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
/** "Dosa Point" is every kitchen of that name, and "Dosa Point 12" is one of them. */
export const sameKitchen = (kitchen: string, word: string) => {
  const [name, asked] = [plainKitchen(kitchen), plainKitchen(word)];
  return !!asked && (name === asked || name.replace(/ \d+$/, '') === asked);
};
export const labelled = (d: Pick<Facts, 'allergens' | 'veg_type'>) => (d.veg_type === 'egg' && !d.allergens.includes('egg') ? [...d.allergens, 'egg'] : d.allergens);

/** Whether a word goes for a dish. Next to "without" it is read the careful way: no butter is no dairy at all. */
export function has(d: Facts, m: Meaning, without = false): boolean {
  switch (m.is) {
    // A label that only knows dairy can't tell which dishes have butter in them. Their names can.
    case 'allergen': return m.part && !without ? goesBy(d.dish_name, m.said) : m.labels.some(label => labelled(d).includes(label));
    // The thali of a seafood kitchen is vegetarian, and nobody who asks for seafood means that one.
    case 'cuisine': return m.cuisines.includes(d.cuisine) && (without || !m.cuisines.includes('Seafood') || d.veg_type === 'nonveg');
    case 'mark':
      switch (m.mark) {
        case 'veg': return d.veg_type === 'veg';
        case 'nonveg': return d.veg_type === 'nonveg';
        case 'meat': return d.veg_type === 'nonveg' && (without || d.cuisine !== 'Seafood');
        case 'jain': return d.jain_friendly;
        case 'eggetarian': return d.veg_type !== 'nonveg';
        case 'vegan': return d.veg_type === 'veg' && !labelled(d).some(label => ['dairy', 'egg', UNLISTED].includes(label));
      }
    case 'taste': return inside(d.spice_level, m.range);
    case 'size': return sizeOf(d.dish_name) === m.size;
    case 'name': return m.names.some(name => goesBy(d.dish_name, name)) || sameKitchen(d.restaurant_name, m.said);
    case 'unsaid': return false;
  }
}

export const inside = (value: number | undefined, r: Range = {}) => value === undefined ||
  (value >= (r.at_least ?? -Infinity) && value <= (r.at_most ?? Infinity) && value > (r.over ?? -Infinity) && value < (r.under ?? Infinity));
/** Both ranges at once. */
export function tighter(a: Range = {}, b: Range = {}): Range {
  const pick = (key: keyof Range, best: (...n: number[]) => number) => {
    const both = [a[key], b[key]].filter(n => n !== undefined);
    return both.length ? { [key]: best(...both) } : {};
  };
  return { ...pick('at_least', Math.max), ...pick('at_most', Math.min), ...pick('over', Math.max), ...pick('under', Math.min) };
}
export const present = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, value]) => value !== undefined && value !== false && !(Array.isArray(value) && !value.length))) as Partial<T>;

/** These say that someone is hungry, and nothing about a dish. "From any kitchen" is no kitchen of that name. */
const idle = new Set('food,dish,dishes,meal,meals,item,items,something,anything,khana,kuch,lunch,dinner,tasty,yummy,delicious,nice,good,to eat,anywhere,any kitchen,any restaurant,kisi bhi kitchen'.split(','));
/**
 * The same search with everything in its own place. "No dairy" is an allergen to leave out, "vegetarian" is a diet, and the most
 * they want to pay or wait are limits. What is left in the three lists and in the ranges is what they asked for.
 */
export function settled(input: SearchInput): SearchInput {
  const { with: all = [], with_any: any = [], without: none = [], ranges = {}, min_spice, max_spice, min_rating, min_dish_rating, ...rest } = input;
  const out: SearchInput = { ...rest };
  const avoid = [...input.exclude_allergens ?? []];
  const [every, never]: [string[], string[]] = [[], []];
  const own: Ranges = { ...ranges };
  const says = (words: string[]) => words.filter(word => !idle.has(plainWords(word)));
  // "Good" says nothing by itself either, once "good non veg" is two words.
  const each = (words: string[]) => says(says(words).flatMap(apart));
  const add = (field: Field, range: Range) => { own[field] = tighter(own[field], range); };
  if (min_spice !== undefined) add('spice_level', { at_least: min_spice });
  if (max_spice !== undefined) add('spice_level', { at_most: max_spice });
  if (min_rating !== undefined) add('rating', { at_least: min_rating });
  if (min_dish_rating !== undefined) add('dish_rating', { at_least: min_dish_rating });
  // "Any of these" with a single word is the same as that word.
  const either = says(any);
  for (const word of each(either.length === 1 ? [...all, ...either] : all)) {
    const meaning = meaningOf(word);
    if (meaning.is === 'taste') add('spice_level', meaning.range);
    else if (meaning.is === 'cuisine' && meaning.cuisines.length === 1 && meaning.cuisines[0] !== 'Seafood' && !out.cuisine) out.cuisine = meaning.cuisines[0];
    else if (meaning.is !== 'mark') every.push(word);
    else if (meaning.mark === 'veg') out.veg_only = true;
    else if (meaning.mark === 'jain') out.jain_only = true;
    else if (meaning.mark === 'eggetarian') never.push('meat');
    else if (meaning.mark === 'vegan') { out.veg_only = true; avoid.push('dairy', 'egg'); }
    else every.push(word);
  }
  for (const word of says(none)) {
    const meaning = meaningOf(word);
    if (meaning.is === 'allergen') avoid.push(...meaning.labels);
    else if (meaning.is === 'taste') add('spice_level', meaning.range.at_least !== undefined ? { under: spicy } : { at_least: spicy });
    else never.push(meaning.is === 'mark' && meaning.mark === 'nonveg' ? 'meat' : word);
  }
  const { at_most, under, ...price } = own.total_inr ?? {};
  const { at_most: longest, under: before, ...minutes } = own.eta_minutes ?? {};
  const least = (...numbers: (number | undefined)[]) => {
    const known = numbers.filter(n => n !== undefined);
    return known.length ? Math.min(...known) : undefined;
  };
  const left = Object.entries({ ...own, total_inr: price, eta_minutes: minutes }).filter(([, range]) => Object.keys(range).length);
  Object.assign(out, {
    max_price_inr: least(out.max_price_inr, at_most), under_inr: least(out.under_inr, under),
    // Minutes are whole, so less than 30 is up to 29.
    max_eta_minutes: least(out.max_eta_minutes, longest && Math.floor(longest), before && Math.max(0, Math.ceil(before) - 1)),
    exclude_allergens: [...new Set(avoid)], with: [...new Set(every)], with_any: either.length > 1 ? [...new Set(either)] : undefined, without: [...new Set(never)],
    ranges: left.length ? Object.fromEntries(left) : undefined,
  });
  return present(out);
}

/** "No meat" is how they eat, like "no dairy". It rules a dish out, and says nothing about what they asked for. */
const isMeat = (word: string) => oneWord(plainWords(word)) === 'meat';
export const noMeat = ({ without }: Pick<SearchInput, 'without'>) => !!without?.some(isMeat);
/** What still holds when somebody takes another dish than the one they asked for. */
export const limitsOf = ({ exclude_allergens, veg_only, jain_only, under_inr, max_price_inr, max_eta_minutes, open_at, without }: SearchInput): SearchInput =>
  ({ exclude_allergens, veg_only, jain_only, under_inr, max_price_inr, max_eta_minutes, open_at, ...(noMeat({ without }) && { without: ['meat'] }) });
/** Whether a dish is what they asked for. Limits such as a price, a diet or an allergy are for others to check. */
export function wanted(search: Pick<SearchInput, 'cuisine' | 'with' | 'with_any' | 'without' | 'ranges'>): (d: Facts) => boolean {
  const { cuisine, with: all = [], with_any: any = [], without: none = [], ranges = {} } = search;
  // A dish comes from one kitchen, so two kitchens mean either of them.
  const [every, places, either, never] = [all.filter(word => !isKitchen(word)), all.filter(isKitchen), any, none.filter(word => !isMeat(word))].map(words => words.map(meaningOf)) as [Meaning[], Meaning[], Meaning[], Meaning[]];
  const spans = Object.entries(ranges) as [Field, Range][];
  return d => (!cuisine || normalize(d.cuisine) === normalize(cuisine)) && every.every(m => has(d, m)) && [places, either].every(some => !some.length || some.some(m => has(d, m))) &&
    !never.some(m => has(d, m, true)) && spans.every(([field, range]) => inside(d[field], range));
}

const amounts = table([
  ['how much', 'protein,carbs,fat,fats,fibre,sugar,salt,sodium,oil,iron,calcium,cholesterol,nutrition,caffeine,alcohol,energy'],
  ['how many', 'calories,vitamin,vitamins,nutrient,nutrients,pieces'],
]);
/** What a dish can be like, and no menu says. */
const manner = new Set(('fried,deep fried,oily,crispy,crunchy,dry,light,heavy,filling,fresh,organic,halal,kosher,homemade,local,cold,soft,sticky,baked,steamed,roasted,tandoori,fatty,diet,keto,low carb,low calorie,' +
  'high protein,gluten friendly,kid friendly,popular,trending,authentic,traditional').split(','));
export const isManner = (word: string) => manner.has(plainWords(word));
/** "How much" for protein and "how many" for calories. */
export const countOf = (said: string) => amounts.get(oneWord(said));
export const wholeOf = (said: string) => parts.get(oneWord(said))?.[0];

const lowFirst = new Set<Field>(['total_inr', 'eta_minutes', 'distance_km', 'prep_minutes', 'price_band']);
export type Sort = { by: Field; down: boolean };
/** The order they asked for. Without a direction the better end comes first: the lowest price, the best rating. */
export const sortOf = ({ sort_by, sort_order }: Pick<SearchInput, 'sort_by' | 'sort_order'>): Sort | null =>
  sort_by ? { by: sort_by, down: sort_order ? sort_order === 'desc' : !lowFirst.has(sort_by) } : null;
type Numbers = Partial<Record<Field, number>>;
export const inOrder = (sort: Sort | null) => (a: Numbers, b: Numbers) => (sort ? ((a[sort.by] ?? 0) - (b[sort.by] ?? 0)) * (sort.down ? -1 : 1) : 0);

/** The limits that have a control of their own on the screen. */
export interface Limits { price: number | null; minutes: number | null; taste: 'spicy' | 'sweet' | null; diet: Diet; avoid: string[] }
/** Everything else in a search. */
export type Topic = Pick<SearchInput, 'query' | 'cuisine' | 'quantity' | 'with' | 'with_any' | 'without' | 'ranges' | 'open_at' | 'sort_by' | 'sort_order'> & {
  /** Two or three dishes that belong together, such as "a dosa and two idlis". */
  parts?: { name: string; quantity: number }[];
};
export const sweets = 'Desserts';

/** The table's limits as one search. Nobody has to say it when they eat eggs and no meat, because the server knows their diet. */
export const searchArgs = ({ price, minutes, taste, diet, avoid }: Limits, { parts, ...topic }: Topic = {}, kitchen?: string): SearchInput => present({
  ...topic, exclude_allergens: avoid, veg_only: diet === 'vegetarian', jain_only: diet === 'jain', max_price_inr: price ?? undefined, max_eta_minutes: minutes ?? undefined,
  min_spice: taste === 'spicy' ? spicy : undefined, cuisine: taste === 'sweet' ? sweets : topic.cuisine, restaurant_id: kitchen,
  with_any: parts?.map(part => part.name) ?? topic.with_any,
});
/** The other way round: what of a search has a control on the screen, and what is only in the heading. */
export function onScreen(search: SearchInput, eggs = false): { limits: Limits; topic: Topic } {
  const { exclude_allergens = [], veg_only, jain_only, max_price_inr, under_inr, max_eta_minutes, cuisine, ranges: { spice_level, ...ranges } = {}, without = [], query, quantity,
    with: all, with_any, open_at, sort_by, sort_order } = settled(search);
  const hot = spice_level?.at_least === spicy && Object.keys(spice_level).length === 1;
  const sweet = cuisine === sweets && !hot;
  const meat = without.filter(isMeat);
  const caps = [max_price_inr, under_inr === undefined ? undefined : Math.max(0, Math.ceil(under_inr) - 1)].filter(n => n !== undefined);
  return {
    limits: {
      // Prices are in whole rupees, so "under 300" is the same as "up to 299".
      price: caps.length ? Math.min(...caps) : null, minutes: max_eta_minutes ?? null, taste: hot ? 'spicy' : sweet ? 'sweet' : null,
      diet: jain_only ? 'jain' : veg_only ? 'vegetarian' : eggs || meat.length ? 'eggetarian' : 'any', avoid: exclude_allergens,
    },
    topic: present({
      query, quantity, cuisine: sweet ? undefined : cuisine, with: all, with_any, without: without.filter(word => !meat.includes(word)), open_at, sort_by, sort_order,
      ranges: spice_level && !hot ? { ...ranges, spice_level } : Object.keys(ranges).length ? ranges : undefined,
    }),
  };
}
