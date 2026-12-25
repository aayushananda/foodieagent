// Which dishes people mean by the words they use. The browser uses this too, so it has no imports.

/** Other spellings of words in the catalogue. */
const spellings: Record<string, string> = {
  biriyani: 'biryani', biriani: 'biryani', briyani: 'biryani', biryanis: 'biryani', panner: 'paneer', paner: 'paneer', panir: 'paneer',
  idly: 'idli', idlis: 'idli', dosai: 'dosa', dosas: 'dosa', wada: 'vada', vadai: 'vada', vade: 'vada', vadas: 'vada', pau: 'pav', pao: 'pav',
  chola: 'chole', chhole: 'chole', chholey: 'chole', choley: 'chole', bhatura: 'bhature', bhatoora: 'bhature', bhatoore: 'bhature', bhaturas: 'bhature',
  parantha: 'paratha', paranthas: 'paratha', parathas: 'paratha', prantha: 'paratha', daal: 'dal', dhal: 'dal', makhni: 'makhani',
  noodle: 'noodles', chowmein: 'noodles', brownies: 'brownie', khichri: 'khichdi', kitchari: 'khichdi', murgh: 'chicken', murg: 'chicken',
  machli: 'fish', machhli: 'fish', jhinga: 'prawn', prawns: 'prawn', shrimp: 'prawn', shrimps: 'prawn', crabs: 'crab', anda: 'egg', ande: 'egg', eggs: 'egg',
  salads: 'salad', rolls: 'roll', curries: 'curry', bowls: 'bowl', chaats: 'chaat', manchuria: 'manchurian', hydrabadi: 'hyderabadi',
  jamuns: 'jamun', jamoon: 'jamun', upama: 'upma', sambhar: 'sambar', chilly: 'chilli', chili: 'chilli', szechuan: 'schezwan', schezuan: 'schezwan',
  bhajji: 'bhaji', aaloo: 'aloo', alu: 'aloo', puris: 'puri', poori: 'puri',
};
/** The same for names that people write as one word, or call something else. */
const phrases: [RegExp, string][] = [
  [/\bpani ?poori\b|\bpanipuri\b|\bgol ?gapp?[ae]s?\b|\bpuchkas?\b|\bphuchkas?\b/g, 'pani puri'], [/\bbhelpuri\b/g, 'bhel puri'],
  [/\bpavbhaji\b/g, 'pav bhaji'], [/\bvadapav\b|\bvada pau\b|\bwada pav\b/g, 'vada pav'], [/\bras malai\b|\brasamalai\b/g, 'rasmalai'],
  [/\bgulabjamuns?\b/g, 'gulab jamun'], [/\bkathi\b|\bkaathi\b/g, 'kathi'], [/\bchow ?mein\b/g, 'noodles'], [/\bbutter paneer\b/g, 'paneer butter'],
  // This one is no bread.
  [/\bkung ?(?:pao|pav|pau|po|pow)\b/g, 'kung pao'],
];

/** What has been looked up already. Every search holds the same few names against the same few words. */
const seen = new Map<string, string>();
/**
 * The dishes on the menu by their whole names, only for reading what people type. "Schezwan fried rice" is one dish, and nobody who
 * names it asks which dishes are fried. What there is to eat always comes from the database.
 */
export const onTheMenu = new Set(('aloo paratha,bhel puri,butter chicken,chettinad chicken,chicken kathi roll,chilli paneer,chocolate brownie,chole bhature,crab masala,dabeli,dal makhani,egg biryani,egg fried rice,' +
  'fish fry,fruit custard,grilled chicken bowl,gulab jamun,hyderabadi chicken biryani,idli sambar,jeera rice,kadai paneer,kung pao chicken,lemon rice,masala dosa,medu vada,millet khichdi,mutton biryani,' +
  'mysore masala dosa,paneer biryani,paneer butter masala,paneer tikka salad,pani puri,pav bhaji,peanut chikki,prawn curry,quinoa salad,rasmalai,rava upma,rogan josh,schezwan fried rice,sprouts chaat,' +
  'vada pav,veg dum biryani,veg hakka noodles,veg manchurian,veg thali').split(','));

/** Lower case and one spelling, without marks and extra spaces. */
export function plainWords(text: string) {
  const before = seen.get(text);
  if (before !== undefined) return before;
  const plain = spelled(text);
  // A typed message can be anything, so the list never grows without end.
  if (seen.size > 5000) seen.clear();
  if (text.length < 60) seen.set(text, plain);
  return plain;
}
function spelled(text: string) {
  let words = text.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  for (const [from, to] of phrases) words = words.replace(from, to);
  return words.split(' ').map((word, i, all) => (all[i - 1] === 'kung' ? word : spellings[word] ?? word)).join(' ');
}

/** The dish without its size: "Rasmalai (Large)" is Rasmalai. */
export const kindOf = (name: string) => name.replace(/(\s*\([^)]*\))+\s*$/, '');

/** Whether a dish goes by these words. "Veg biryani" is a Veg Dum Biryani as well, and "dosas" are dosas. */
export function goesBy(name: string, asked: string) {
  const dish = plainWords(name);
  const words = plainWords(asked);
  if (!words || dish.includes(words)) return !!words;
  const parts = dish.split(' ');
  return words.split(' ').every(word => parts.includes(word));
}
