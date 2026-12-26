export type Language = 'english' | 'hinglish';

/** Words that are only Hindi. "Main", "do" and "the" are English as well, and the names of dishes and kitchens say nothing. */
const hindi = new Set(`mujhe mera mere meri hume hamara hamare aap aapka aapke apna apne tum mai hoon hun batao bata bataiye batana dikhao dikha dikhana karna karo karke karun kardo kar hai hain hoga hogi hota hoti kaunsa kaunsi kaunse kaun kya kyun kyunki haan nahi nahin chahiye chahta chahti bhai yaar bhaiya
  kitna kitne kitni kab kahan kahaan wala wale wali waala kaise kaisa kaisi kuch khaana khana khane khaun khata khati khaya daam pehla pehle pehli pahla pahle doosra doosre doosri dusra dusre dusri teesra teesre teesri chautha chauthe chauthi paanchva paanchvi chhatha chhathi aakhri paisa paise rupaye
  hatao hata nikaal nikaalo nikalo jodo jod daalo daal doodh radd mann iska iski iske uska uski uske isko usko inka unka jagah namaste khula khule khulta khulega aaj kal mein baje theek thik abhi ab mat sirf bas bina alawa sabse sasta sasti saste mehnga mehngi teekha teekhi teekhe tikha tikhi mirch meetha meethi jaldi accha acha achha achhi acchi
  aur koi kisi bhi chalega chalegi lekin magar phir isse usse inme inmein unme unmein sab kam zyada jyada thoda thodi yeh woh ise lena dena lelo dedo mangwao mangao raha rahi rahe aayega aaya gaya gayi pahunchega ek teen chaar char paanch wahi wahin yahi kahin door paas se ka ke ki ko ho lagega lagegi milega milegi mil sakta sakte sakti saath seedha
  dijiye dikhaiye lijiye kariye karein karenge karunga karungi khaunga khaungi khayenge khilao mangwa mangwana mangana bhejo bhejna rakho rakhna rakhiye rehne rahega rahegi badhiya zaroor pasand itna itne itni utna waisa waise aisa aisi aise`.split(/\s+/));
const english = new Set(`a an the is are was does did have has can could would should will what whats which who how when where why show find get give add put take remove delete change swap make cancel track place checkout something anything nothing everything some any all other another with without under over below above within between
  than less more most least cheap cheaper cheapest expensive quick quicker quickest fast faster fastest slow best better please hello hi hey yes no thanks thank stop price review tomorrow today order confirm help i im my it its this that these those one two three first second third last and or but not from for in on of only
  up to then at by if so me you your we us go let say see tell know about here there now again just only also very much many lot any nice good great fine
  need want like love looking feel hungry food dish dishes eat vegetarian any instead actually doesnt dont`.split(/\s+/));

/** Hindi words that people also put into an English sentence, and "door", which is far away in Hindi. One of these by itself says nothing. */
const both = new Set(['door', 'bhai', 'bhaiya', 'yaar', 'acha', 'accha', 'achha', 'theek', 'bas', 'mat', 'ho']);

/** Whether there is any Hindi in it. "Contact rider" has none, and "rider ko call" has. */
export const hasHindi = (text: string) => text.toLowerCase().split(/[^\p{L}]+/u).some(word => hindi.has(word)) || /[\u0900-\u097f]/.test(text);
/** The language to answer in. A dish or a kitchen by itself is no sign of either, so the last one stays. */
export function language(text: string, last: Language = 'english'): Language {
  if (/[\u0900-\u097f]|\S\s+ya\s+\S/i.test(text)) return 'hinglish';
  const words = text.toLowerCase().normalize('NFKC').replace(/(?<=\p{L})['’](?=\p{L})/gu, '').split(/[^\p{L}]+/u);
  const [own, plain] = [words.filter(word => hindi.has(word)), words.some(word => english.has(word))];
  if (own.length && !(plain && own.every(word => both.has(word)))) return 'hinglish';
  return plain ? 'english' : last;
}
export const hinglish = (text: string) => language(text) === 'hinglish';
