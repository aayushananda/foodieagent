/**
 * One picture per kind of dish. They are meat-free to look at, so each can stand for veg and non-veg versions.
 * Files: <images>/<picture>-s.webp for the table and <picture>-l.webp for the dish page.
 */
export type Picture =
  | 'biryani'
  | 'bread'
  | 'brownie'
  | 'burger'
  | 'curry'
  | 'custard'
  | 'dabeli'
  | 'dal'
  | 'dosa'
  | 'drink'
  | 'greens'
  | 'icecream'
  | 'idli'
  | 'jamun'
  | 'momo'
  | 'noodles'
  | 'paneer'
  | 'pizza'
  | 'puri'
  | 'rasmalai'
  | 'rice'
  | 'roll'
  | 'salad'
  | 'samosa'
  | 'tikka'
  | 'vadapav';

/** Colour of the table on the dish page. */
export const TABLE: Record<Picture, string> = {
  biryani: '#a5bcfe',
  bread: '#7cc7ff',
  brownie: '#6fe0cb',
  burger: '#7cc7ff',
  curry: '#7cc7ff',
  custard: '#6fe0cb',
  dabeli: '#ffc02e',
  dal: '#a5bcfe',
  dosa: '#7cc7ff',
  drink: '#fea547',
  greens: '#ffc02e',
  icecream: '#fea547',
  idli: '#fea547',
  jamun: '#aee571',
  momo: '#aee571',
  noodles: '#6fe0cb',
  paneer: '#ffc02e',
  pizza: '#aee571',
  puri: '#a5bcfe',
  rasmalai: '#fea547',
  rice: '#fea547',
  roll: '#ffc02e',
  salad: '#ffc02e',
  samosa: '#a5bcfe',
  tikka: '#6fe0cb',
  vadapav: '#6fe0cb',
};

/**
 * First match wins, so the order matters. "Paneer Tikka Roll" is a roll, "Dal Fry" is a dal, "Tandoori Roti" is bread,
 * "Moong Dal Halwa" is a sweet, "Paneer Tikka Salad" is a salad and "Mango Shake" is a drink.
 */
const RULES: [Picture, RegExp][] = [
  ['roll', /\b(rolls?|wraps?|frankie|shawarma|kathi|burritos?|quesadillas?|tacos?)\b/i],
  ['pizza', /\bpizzas?\b/i],
  ['icecream', /\b(ice ?creams?|kulfi|falooda|sundae|gelato|sorbet)\b/i],
  ['curry', /\b(pav bhaji|misal|usal)\b/i],
  ['dal', /\bkadhi\b/i],
  ['vadapav', /\b[vw]ada ?pavs?\b/i],
  ['dabeli', /\bdabelis?\b/i],
  ['burger', /\b(burgers?|sandwich(es)?|sliders?|hot ?dogs?|subs?|fries)\b/i],
  ['biryani', /\b(biryanis?|biriyani|pulao|pulav|pilaf|tehri)\b/i],
  ['noodles', /\b(noodles?|chow ?mein|hakka|pasta|spaghetti|penne|macaroni|maggi|ramen|thukpa|chopsuey|lasagn[ae])\b/i],
  ['momo', /\b(momos?|dumplings?|dim ?sums?|wontons?|gyoza|modak)\b/i],
  ['dosa', /\b(dosas?|dosai|uttapam|uthappam|appam|pesarattu|crepes?|chilla|cheela)\b/i],
  ['idli', /\b(idlis?|idly|medu vada|vada sambar|sambar vada|upma|pongal|puttu|dhokla)\b/i],
  ['puri', /\b(pani ?puri|gol ?gapp[ae]|puchka|chaat|bhel|sev puri|dahi (puri|vada|bhalla)|(?<!soan )papdi|ragda)\b/i],
  [
    'drink',
    /\b(lassi|chaas|buttermilk|chai|tea|coffee|juice|(milk)?shakes?|smoothies?|soda|lemonade|nimbu pani|mojito|cola|coke|water|thandai|sharbat|cooler|cappuccino|latte|hot chocolate|badam milk|rose milk)\b/i,
  ],
  ['rasmalai', /\b(ras ?malai|rasgullas?|rosogolla|sandesh|malai chop|rabri|rabdi|shahi tukda)\b/i],
  ['jamun', /\b(gulab ?jamuns?|jamuns?|jalebis?|imarti|malpua|laddus?|laddoos?|barfi|burfi|halwa|peda|mysore pak|katli|soan papdi|chikkis?)\b/i],
  ['custard', /\b(custard|kheer|payasam|phirni|shrikhand|pudding|trifle|sevai|basundi|fruit (bowl|salad|cream))\b/i],
  [
    'brownie',
    /\b(brownies?|(cheese)?cakes?|pastry|pastries|muffins?|cookies?|donuts?|doughnuts?|tart|pie|mousse|waffles?|pancakes?|tiramisu)\b/i,
  ],
  [
    'samosa',
    /\b(samosas?|pakoras?|pakodas?|bhajiyas?|bhajji|kachoris?|vadas?|bonda|cutlets?|nuggets?|onion rings|tikkis?|falafel|nachos|puffs?)\b/i,
  ],
  [
    'bread',
    /\b(naans?|rotis?|chapatis?|phulkas?|parathas?|parotta|kulchas?|bhatur[ae]s?|pooris?|puris?|thepla|bread|toast|pav|bun|papad)\b/i,
  ],
  ['dal', /\b(dal|daal|dhal|sambar|rasam|rajma|chole|chana|chickpeas?|lentils?|soup|shorba)\b/i],
  ['salad', /\b(salads?|kachumber|raita|sprouts|slaw|(poke|buddha|quinoa|protein) bowl)\b/i],
  [
    'tikka',
    /\b(tikka(?! masala)|tandoori|kebabs?|kababs?|seekh|65|manchurian|chill?i (chicken|paneer|gobi|mushroom|fish|prawns?)|lollipop|wings|satay|roast(ed)?|grill(ed)?|(chicken|fish|prawns?|mutton|paneer|mushroom) fry|fried chicken|popcorn)\b/i,
  ],
  ['rice', /\b(rice|khichdi|bisi bele|risotto|chawal|congee|poha|meals?|thalis?|bowl)\b/i],
  ['greens', /\b(palak|saag|methi|hariyali|sarson|spinach|bhindi|beans|gobi|aloo|sabzi|sabji|mixed veg)\b/i],
  ['paneer', /\b(paneer|tofu|cottage cheese)\b/i],
  [
    'curry',
    /\b(curry|kadai|kadhai|masala|makhani|korma|kurma|butter|gravy|handi|lababdar|koftas?|jalfrezi|do pyaza|rogan josh|vindaloo|chettinad|kolhapuri|mushroom|chicken|mutton|lamb|fish|prawns?|eggs?|omelette|bhurji|keema)\b/i,
  ],
];
const BY_CATEGORY: [Picture, RegExp][] = [
  ['jamun', /dessert|sweet|mithai/i],
  ['drink', /beverage|drink/i],
  ['bread', /bread/i],
  ['biryani', /biryani/i],
  ['rice', /rice/i],
  ['samosa', /snack|street/i],
  ['tikka', /starter|appeti[sz]er/i],
  ['pizza', /pizza|italian/i],
  ['burger', /burger|fast food/i],
  ['noodles', /chinese|asian/i],
  ['idli', /south|breakfast/i],
  ['salad', /salad|healthy/i],
];

/** The picture for a dish. Returns the general curry when nothing matches; count those with matchesPicture(). */
export function pictureFor(name: string, category = ''): Picture {
  return find(name, category) ?? 'curry';
}
export function matchesPicture(name: string, category = ''): boolean {
  return find(name, category) !== null;
}
function find(name: string, category: string): Picture | null {
  for (const [p, r] of RULES) if (r.test(name)) return p;
  for (const [p, r] of BY_CATEGORY) if (r.test(category)) return p;
  return null;
}
