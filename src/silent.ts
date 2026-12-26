/** What the menu doesn't say. The honest answer is to say so, because a guess about food can hurt somebody. */
import { plainWords } from './names.ts';
import { withoutFillers } from './phrases.ts';
import { countOf, isManner, wholeOf } from './wants.ts';
import { join } from './why.ts';

/** Food that is in a dish without anyone saying so. Neither a name nor a label tells. */
const hidden = new Set(('onion,garlic,tomato,mushroom,coriander,dhania,ginger,coconut,sesame,til,mustard,corn,spinach,palak,capsicum,carrot,pea,matar,bean,cabbage,cauliflower,gobi,msg,ajinomoto,vinegar,honey,jaggery,' +
  'vegetable,veggy,sabzi,turmeric,pepper,broccoli,avocado,olive,basil,mint,pudina,cucumber,beetroot,pumpkin,okra,bhindi,eggplant,brinjal,baingan,zucchini,kidney bean,raisin,saffron,kesar,cardamom,elaichi,cinnamon,clove,cumin,' +
  'hing,asafoetida,tamarind,imli,pineapple,mango,banana,apple,berry,beef,pork,gelatin,gelatine,preservative,food colour,food color,colouring,palm oil,corn syrup,yeast,mayonnaise,mayo,ketchup,pyaz,pyaaz,lahsun,lehsun,tamatar,' +
  'haldi,adrak,nariyal,nimbu,methi,curry leaf,celery,lettuce,parsley,oregano,thyme,bay leaf,bell pepper,wasabi,chutney,pickle,achar,raita,papad').split(','));
const one = (word: string) => word.replace(/leaves$/, 'leaf').replace(/ies$/, 'y').replace(/(?<=o|sh|ch)es$/, '').replace(/(?<=[^s])s$/, '');

const table = (rows: string) => new Map(rows.split(',').map(row => { const [word, says] = row.split('='); return [word!, says ?? word!] as const; }));
/** More of what a dish can be like. Many of these mean something else as well, so Genie doesn't listen for them: "a new order", "a party". */
const like = table('romantic,fancy,festive,homely,home style,homestyle=home style,home cooked,modern,famous,new,juicy,tangy,sour,khatta=sour,khatti=sour,salty,namkeen=salty,bitter,smoky,smokey=smoky,grilled,warm,seasonal,unusual,unique,exotic,premium,fusion,gourmet,' +
  'boneless,rich,refreshing,nutritious,healthy,comforting,satisfying,unhealthy,thick,stuffed,simple,comfort food,junk food,fast food,finger food,diet=diet food,bestseller=bestsellers,bestsellers,best seller=bestsellers,best sellers=bestsellers,best selling=bestsellers,' +
  'starter=starters,starters,appetizer=starters,appetizers=starters,appetiser=starters,appetisers=starters,main course=main courses,main courses,mains=main courses,side dish=side dishes,side dishes,sides=side dishes,' +
  'garam=served hot,garma garam=served hot,thanda=served cold,thandi=served cold,halka=light,halki=light,halka phulka=light,' +
  'family friendly,friendly=family friendly,child friendly,kid friendly=child friendly,kids friendly=child friendly,keto friendly,vegan friendly');
const occasions = table('breakfast,brunch,nashta=breakfast,kids,kid=kids,children=kids,toddlers,babies,elderly=older people,diabetics,diabetic=diabetics,diabetes=diabetics,weight loss,weight gain,muscle gain,fasting,vrat=fasting,upvas=fasting,navratri,iftar,' +
  'party=a party,parties=a party,date=a date,date night=a date,birthday=a birthday,picnic=a picnic,fever=a fever,hangover=a hangover,office=the office,gym=the gym,movie night=a movie night,rainy day=a rainy day,winter,summer,monsoon');
/** Food that people ask for by a name for all of it, and that no kitchen here makes. */
const nowhere = table('drinks,drink=drinks,cold drinks,cold drink=cold drinks,soft drinks,soft drink=soft drinks,beverages=drinks,beverage=drinks,mocktails,cocktails,' +
  'italian,mexican,thai,japanese,korean,vietnamese,lebanese,arabic=Arabic food,arabian=Arabic food,mediterranean,french,spanish,greek,turkish,german,american,european,continental,persian,tibetan,burmese,indonesian,malaysian,ethiopian,african');

type Kind = 'how much' | 'how many' | 'like' | 'inside' | 'part' | 'none' | 'other';
type Gap = { kind: Kind; says: string; whole?: string };
/** Whether Genie hears this word in a message as something that no menu tells. */
export const unsaid = (word: string) => heard(plainWords(word)) !== null;
function heard(said: string): Gap | null {
  const amount = countOf(said) as 'how much' | 'how many' | undefined;
  if (amount) return { kind: amount, says: said };
  if (isManner(said)) return { kind: 'like', says: like.get(said) ?? said };
  const whole = wholeOf(said)?.replace('_', ' ');
  if (whole) return { kind: 'part', says: said, whole };
  return hidden.has(said) || hidden.has(one(said)) ? { kind: 'inside', says: said } : null;
}
function gapOf(word: string, inside: boolean): Gap {
  const said = plainWords(word);
  const known = heard(said);
  if (known) return known;
  // "For kids" and "a romantic dinner"
  const [is, use, food] = [like, occasions, nowhere].map(words => words.get(said) ?? words.get(withoutFillers(said)));
  return is ? { kind: 'like', says: is } : use ? { kind: 'like', says: 'good for ' + use }
    : inside ? { kind: 'inside', says: said }
    : food ? { kind: 'none', says: /s$|food$/.test(food) ? food : food[0]!.toUpperCase() + food.slice(1) + ' food' } : { kind: 'other', says: `“${word.trim()}”` };
}
/** Whether this is what a dish is like or good for, although it can be food as well: "starters" are, and so is "breakfast". */
export const isQuality = (word: string) => gapOf(word, false).kind === 'like';
/** Food from a part of the world that no kitchen here cooks, such as "Italian food". Which food a dish is, the menu does say. */
export function elsewhere(word: string): string | null {
  const gap = gapOf(word, false);
  return gap.kind === 'none' ? gap.says : null;
}

/** Who it is about: every menu in a city, one dish by its name, or the dishes that they are looking at. */
type Who = { city: string } | { dish: string } | 'these';
/** What nobody can tell them, in one or two short sentences. With `inside` they have asked what is in a dish, or what to leave out. */
export function nobodySays(words: string[], who: Who, hi = false, inside: boolean | ((word: string) => boolean) = false): string {
  const gaps = words.map(word => gapOf(word, typeof inside === 'function' ? inside(word) : inside));
  const all = (...kinds: Kind[]) => join([...new Set(gaps.filter(({ kind }) => kinds.includes(kind)).map(({ says }) => says))], hi ? 'ya' : 'or');
  // "Creamy" is what a dish is like, and "cream" is in it.
  for (const gap of gaps) if (gap.kind === 'part' && /y$/.test(gap.says)) Object.assign(gap, { kind: 'like' });
  const [much, many, is, has, none, other] = [all('how much'), all('how many'), all('like'), all('inside', 'part'), all('none'), all('other')];
  const dish = typeof who === 'object' && 'dish' in who ? who.dish : null;
  const city = typeof who === 'object' && 'city' in who ? who.city : null;
  const amount = (how: string, of: string) => (hi ? `${dish ? dish + ' mein' : city ? 'dish mein' : 'inme'} ${how === 'how many' ? 'kitne' : 'kitna'} ${of} hai` : `${how} ${of} ${dish ?? (city ? 'a dish' : 'these')} ${dish || city ? 'has' : 'have'}`);
  const clauses = [
    much && amount('how much', much), many && amount('how many', many),
    is && (hi ? (dish ? `${dish} ${is} hai ya nahi` : `${city ? '' : 'inme se '}kaunsi dish ${is} hai`) : dish ? `whether ${dish} is ${is}` : `which ${city ? 'dishes' : 'of these'} are ${is}`),
    has && (hi ? (dish ? `${dish} mein ${has} hai ya nahi` : `${city ? '' : 'inme se '}kis dish mein ${has} hai`) : dish ? `whether ${dish} has ${has}` : `which ${city ? 'dishes' : 'of these'} have ${has}`),
  ].filter(Boolean) as string[];
  const whole = join([...new Set(gaps.flatMap(gap => gap.whole ?? []))], hi ? 'aur' : 'and');
  return [
    ...(clauses.length ? [hi ? `Menu mein yeh nahi likha ki ${join(clauses, 'aur')}.` : `The menu doesn't say ${join(clauses, 'or')}.`] : []),
    ...(whole ? [hi ? `Wahan sirf ${whole} likha hota hai.` : `It only lists ${whole}.`] : []),
    ...(none ? [city ? (hi ? `${city} mein kisi kitchen mein ${none} nahi hai.` : `No kitchen in ${city} has ${none}.`) : hi ? `Yahan ${none} nahi hai.` : `None of the kitchens here has ${none}.`] : []),
    ...(other ? [hi ? `${city ? city + ' ke kisi menu' : 'Menu'} mein ${other} nahi likha.` : city ? `No menu in ${city} mentions ${other}.` : `The menu doesn't mention ${other}.`] : []),
  ].join(' ');
}
