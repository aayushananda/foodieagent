export type Language = 'english'|'hinglish';

// Ingredient, city and restaurant names alone are not language signals.
const hindi = /[\u0900-\u097f]|\b(?:mujhe|mera|mere|meri|batao|dikhao|karna|karo|hai|hain|kaunsa|kaunsi|kaun|kya|haan|nahi|nahin|chahiye|bhai|kitn[aei]|kab|kahaan|kahan|wala|wale|wali|waala|kaise|kuch|khaana|khaun|khane|khana|daam|pehl[aie]|pahl[aie]|doosr[aie]|dusr[aie]|teesr[aie]|chauth[aie]|paanchv[aie]|chhath[aie]|paisa|hat[aá]o|hata|nikaal|jodo|jod|doodh|radd|mann|iski|uski|jagah|namaste|khul\w*|aaj|kal|mein|baje|kar do|de do|se kam|theek|abhi|mat karo)\b/i;
const english = /\b(?:yes|no|please|hello|hi|hey|thanks?|stop|cancel|show|add|remove|checkout|more|price|review|tomorrow|today|order|track|confirm|help)\b/i;
export function language(text:string, last:Language='english'):Language {
  if(hindi.test(text))return 'hinglish';
  if(text.trim().split(/\s+/).length<=2 && !english.test(text))return last;
  return 'english';
}
export const hinglish=(text:string)=>language(text)==='hinglish';
