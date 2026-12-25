import { premises } from '../wants.ts';

// Which kitchens a text names. Kitchens here have names such as "Dosa Point 12".

/** Words that stand in front of "kitchen" and are no part of a name: "the best kitchen, 4 stars and up", "the first kitchen opens at 10". */
const everyday = 'any|which|what|this|that|these|those|the|an?|your|my|our|their|other|another|same|different|first|second|last|next|best|top|good|better|great|nearest|closest|near|nearby|rated|from|at|in|of|to|by|for|is|and|or|with|every|each|all|one|some|no|only|open|' +
  'koi|kis|kisi|kaun|kauns[aei]|pehl[aei]|sabse|ach+h?[aei]|us|is|har|sirf|wal[aei]|ka|ke|ki|se|aur|ya';
/** "Kitchen 10:00 am" and "kitchen 3 km away" have a number of something else. */
const counted = '(?!:\\d| ?(?:[ap]m|baje|kms?|stars?|min\\w*|rs|rupees)\\b)';
// Without its number, only a word that kitchens here begin with makes a name. "A good place" and "my house" are none.
const kitchens = new RegExp(`\\b(?!(?:${everyday}) )[a-z]+ (?:${premises}) \\d+\\b${counted}|\\b(?:biryani|chaat|coastal|desi|dosa|dragon|green|grill|masala|royal|spice|sweet|tadka|tiffin|urban) (?:${premises})\\b`, 'gi');
/** The kitchens that a text names. Whatever is in such a name says nothing about the food: "Sweet Kitchen 39". */
export const kitchensIn = (text: string) => [...text.matchAll(kitchens)].map(([name]) => name);
