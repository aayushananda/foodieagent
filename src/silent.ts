/** What the menu doesn't say. The honest answer is to say so, because a guess about food can hurt somebody. */
import { plainWords } from './names.ts';
import { countOf, isManner, wholeOf } from './wants.ts';

/** Food that is in a dish without anyone saying so. Neither a name nor a label tells. */
const hidden = new Set(('onion,garlic,tomato,mushroom,coriander,dhania,ginger,coconut,sesame,til,mustard,corn,spinach,palak,capsicum,carrot,pea,matar,bean,cabbage,cauliflower,gobi,msg,ajinomoto,vinegar,honey,jaggery,' +
  'vegetable,veggy,sabzi,turmeric,pepper,broccoli,avocado,olive,basil,mint,pudina,cucumber,beetroot,pumpkin,okra,bhindi,eggplant,brinjal,baingan,zucchini,kidney bean,raisin,saffron,kesar,cardamom,elaichi,cinnamon,clove,cumin,' +
  'hing,asafoetida,tamarind,imli,pineapple,mango,banana,apple,berry,beef,pork,gelatin,gelatine,preservative,food colour,food color,colouring,palm oil,corn syrup,yeast,mayonnaise,mayo,ketchup,pyaz,pyaaz,lahsun,lehsun,tamatar').split(','));
const one = (word: string) => word.replace(/ies$/, 'y').replace(/(?<=o|sh|ch)es$/, '').replace(/(?<=[^s])s$/, '');
export const noWord = (said: string, hi = false) => (hi ? `Menu mein yeh nahi likha ki kis dish mein ${said} hai.` : `The menu doesn't say which dishes have ${said}.`);
/** What the menu has no word for, as a sentence. Null for a dish that nobody sells: there is simply none. */
export function unsaid(word: string, hi = false): string | null {
  const said = plainWords(word);
  const many = countOf(said);
  if (many) return hi ? `Menu mein yeh nahi likha ki dish mein kitna ${said} hai.` : `The menu doesn't say ${many} ${said} a dish has.`;
  if (isManner(said)) return hi ? `Menu mein yeh nahi likha ki kaunsi dish ${said} hai.` : `The menu doesn't say which dishes are ${said}.`;
  const whole = wholeOf(said)?.replace('_', ' ');
  if (whole) return hi ? `Menu mein ${said} nahi likha hota, sirf ${whole}.` : `The menu doesn't say which dishes have ${said}. It only lists ${whole}.`;
  return hidden.has(said) || hidden.has(one(said)) ? noWord(said, hi) : null;
}
