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
];

/** Lower case and one spelling, without marks and extra spaces. */
export function plainWords(text: string) {
  let words = text.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  for (const [from, to] of phrases) words = words.replace(from, to);
  return words.split(' ').map(word => spellings[word] ?? word).join(' ');
}

/** The dish without its size: "Rasmalai (Large)" is Rasmalai. */
export const kindOf = (name: string) => name.replace(/(\s*\([^)]*\))+\s*$/, '');

const dishes = new Map<string, string>();
/** Whether a dish goes by these words. "Veg biryani" is a Veg Dum Biryani as well, and "dosas" are dosas. */
export function goesBy(name: string, asked: string) {
  // The catalogue has few names, and every search goes through all of them.
  const dish = dishes.get(name) ?? plainWords(name);
  dishes.set(name, dish);
  const words = plainWords(asked);
  if (!words || dish.includes(words)) return !!words;
  const parts = dish.split(' ');
  return words.split(' ').every(word => parts.includes(word));
}
