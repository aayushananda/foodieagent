import { onTheMenu } from '../names.ts';

// Sarvam's voice reads Hindi words in Hindi letters and English words in English letters. Genie writes both in English letters.

const devanagari = /[\u0900-\u097f]/;

/** Every Hindi word that Genie uses. All other words are English, or names. */
const table = new Map(`aage आगे|aaj आज|aakhri आख़िरी|aane आने|aap आप|aapka आपका|aapke आपके|aapki आपकी|aapko आपको|aapne आपने|aata आता|aate आते|aati आती|ab अब|abhi अभी|accha अच्छा|achhi अच्छी|agar अगर|aisa ऐसा|akshar अक्षर|aise ऐसे|aisi ऐसी|alag अलग|alawa अलावा|anda अंडा|andar अंदर|ande अंडे|apna अपना|apne अपने|apni अपनी|asli असली|aur और
  baad बाद|baaki बाकी|baar बार|baare बारे|baat बात|bache बचे|badal बदल|badalne बदलने|badha बढ़ा|badhayein बढ़ाएँ|badhiya बढ़िया|badla बदला|badli बदली|badlun बदलूँ|bahut बहुत|bana बना|banana बनाना|banane बनाने|band बंद|banne बनने|banta बनता|banti बनती|barabar बराबर|bas बस|bata बता|batao बताओ|bataye बताए|batata बताता|batate बताते|batayein बताएँ|bataun बताऊँ|beech बीच|bhai भाई|bheja भेजा|bhejne भेजने|bhi भी|bhool भूल|bilkul बिल्कुल|bina बिना|bol बोल|bolein बोलें|bolo बोलो
  chahiye चाहिए|chawal चावल|chala चला|chalega चलेगा|chalegi चलेगी|chuki चुकी|chun चुन|chunein चुनें|daal डाल|daam दाम|dabayein दबाएँ|de दे|dein दें|dekh देख|dekha देखा|dekhein देखें|dekhne देखने|dekhta देखता|dekhte देखते|dekhun देखूँ|dena देना|der देर|deta देता|dhoond ढूँढ|dhoonda ढूँढा|dhoondhun ढूँढूँ|dhoondta ढूँढता|dhoondun ढूँढूँ|dikha दिखा|dikhao दिखाओ|dikhaun दिखाऊँ|dikhaunga दिखाऊँगा|dikhta दिखता|diya दिया|do दो|dobara दोबारा|dono दोनों|doodh दूध|door दूर|doori दूरी|doosra दूसरा|doosre दूसरे|doosri दूसरी|dun दूँ|dunga दूँगा
  ek एक|farak फ़र्क|gadbad गड़बड़|gaya गया|gaye गए|gayi गई|haan हाँ|hai है|hain हैं|halka हल्का|halki हल्की|har हर|hat हट|hata हटा|hi ही|hisaab हिसाब|ho हो|hoga होगा|hogi होगी|hon हों|hoon हूँ|hota होता|hote होते|hoti होती|hua हुआ|hue हुए|hui हुई|idhar इधर|inke इनके|inme इनमें|inmein इनमें|is इस|ise इसे|isi इसी|iska इसका|iske इसके|iski इसकी|isko इसको|isliye इसलिए|isme इसमें|ismein इसमें|isse इससे|itna इतना|itne इतने|itni इतनी
  ja जा|jaata जाता|jab जब|jagah जगह|jaisi जैसी|jaldi जल्दी|jawab जवाब|ji जी|jis जिस|jiski जिसकी|jismein जिसमें|jitni जितनी|jo जो|judta जुड़ता|ka का|kaafi काफ़ी|kab कब|kabhi कभी|kaha कहा|kahan कहाँ|kahi कही|kaho कहो|kahin कहीं|kai कई|kaisa कैसा|kaise कैसे|kaisi कैसी|kal कल|kam कम|kar कर|karein करें|karke करके|karna करना|karne करने|karo करो|karta करता|karte करते|karun करूँ|karunga करूँगा|kareeb करीब|kaun कौन|kaunsa कौनसा|kaunse कौनसे|kaunsi कौनसी|ke के|kehne कहने|keval केवल|khaali खाली|khaane खाने|khana खाना|khane खाने|khata खाता|khate खाते|khud ख़ुद|khushi ख़ुशी|khula खुला|khule खुले|khulega खुलेगा|khulenge खुलेंगे|khulta खुलता|khulte खुलते|ki की|kijiye कीजिए|kisi किसी|kitna कितना|kitne कितने|kitni कितनी|kiya किया|ko को|koi कोई|kuch कुछ|kya क्या|kyunki क्योंकि
  lag लग|lagbhag लगभग|lagega लगेगा|lagegi लगेगी|lagenge लगेंगे|lagayi लगाई|lagta लगता|lagte लगते|lagu लागू|lamba लंबा|layak लायक|le ले|lega लेगा|lein लें|lekin लेकिन|lene लेने|leta लेता|lijiye लीजिए|likha लिखा|likhe लिखे|likhein लिखें|likhi लिखी|liya लिया|liye लिए|maaf माफ़|maanga माँगा|madad मदद|main मैं|maine मैंने|mana मना|mann मन|mat मत|matlab मतलब|mazaa मज़ा|meetha मीठा|mehnga महँगा|mehngi महँगी|mein में|mil मिल|mila मिला|mile मिले|milega मिलेगा|milegi मिलेगी|mili मिली|milta मिलता|milte मिलते|minute मिनट|mirch मिर्च|mujhe मुझे|naam नाम|naashte नाश्ते|nahi नहीं|namaste नमस्ते|naya नया|naye नए|ne ने|neeche नीचे|nikaal निकाल
  paanch पाँच|paas पास|padhta पढ़ता|padta पड़ता|pahuncha पहुँचा|pahunchane पहुँचाने|pahunchega पहुँचेगा|paise पैसे|pakka पक्का|par पर|pata पता|paya पाया|peene पीने|pehla पहला|pehle पहले|pehli पहली|phir फिर|pichhla पिछला|pichhli पिछली|pooch पूछ|poora पूरा|poore पूरे|poori पूरी|purana पुराना|raaste रास्ते|raat रात|raha रहा|rahe रहे|rahi रही|rakh रख|rakhni रखनी|rakhun रखूँ|rakhunga रखूँगा|rehta रहता|rehte रहते|rok रोक|rukawat रुकावट|rupaye रुपये|saamne सामने|saath साथ|sab सब|sabhi सभी|sabka सबका|sabke सबके|sabse सबसे|saka सका|sakta सकता|sakte सकते|samjha समझा|sasta सस्ता|saste सस्ते|sasti सस्ती|se से|seema सीमा|shabdon शब्दों|shuru शुरू|sirf सिर्फ़
  taaza ताज़ा|tab तब|tak तक|tarah तरह|tayyar तैयार|teekha तीखा|teekhi तीखी|teen तीन|teesra तीसरा|tha था|the थे|theek ठीक|thi थी|thoda थोड़ा|thode थोड़े|thodi थोड़ी|toh तो|unme उनमें|unmein उनमें|upar ऊपर|us उस|usi उसी|uska उसका|uske उसके|uski उसकी|usme उसमें|usmein उसमें|usse उससे|utna उतना|utni उतनी|wahan वहाँ|wahi वही|wahin वहीं|waisa वैसा|waise वैसे|waisi वैसी|wajah वजह|wala वाला|wale वाले|wali वाली|wapas वापस|woh वो|ya या|yaani यानी|yahan यहाँ|yahi यही|yahin यहीं|yeh यह|zaroorat ज़रूरत|zyada ज़्यादा`
  .split(/\||\n\s*/).map(pair => pair.split(' ') as [string, string]));
/** English words in Genie's Hinglish sentences. A sentence with any other word goes to Genie's model. */
const english = new Set(`add address allergen allergens allergies allergy app avoid baby box butter call cancel cap card cash change chat check checkout city code compare coastal combo contact cuisine dairy deliver delivery demo depend details diet dish dishes egg eggs emoji fine fish food genie gluten halal
  healthy hinglish hello id ingredient ingredients items jain km label labels large level limit limits live meat menu message more my number nuts offer ok online open order orders packing page pans peanut peanuts pay payment place pm am portion portions price rating regular ready reload review right rider rupees safe save saved serious
  set sets shared shellfish size soy special spice spicy star stars status sweet table tax time total track try twiggy use usual veg vegan vegetarian non kitchen kitchens fish restaurant any is english`.split(/\s+/));
/** "Aapke order mein dosa nahi hai." The words of dishes stay as they are, also in small letters. */
for (const name of onTheMenu) for (const part of name.split(' ')) english.add(part);
const word = /[A-Za-z]+(?:['’][A-Za-z]+)?/g;

/** The Hindi words in Hindi letters. Names stay, because none of them is in the table. `sure` is false when some other word is in neither list. */
export function inHindi(text: string): { text: string; sure: boolean } {
  let sure = true;
  const change = (part: string) => part.replace(word, w => {
    const hindi = table.get(w.toLowerCase());
    if (!hindi && !english.has(w.toLowerCase()) && !/^[A-Z]/.test(w)) sure = false;
    return hindi ?? w;
  });
  // An English hint in quotes, such as “any spice is fine”, keeps its own words.
  const all = text.split(/(“[^”]*”)/).map(part => (/^“.*[a-z]/.test(part) && !part.match(word)!.some(w => table.has(w) && w !== 'is') ? part : change(part)));
  return { text: all.join('').replace(/(?<=[\u0900-\u097f])\./g, '।'), sure };
}

/** "Not", "don't" and "but" in both kinds of letters. */
const nots = (text: string) => text.match(/\b(?:mat|nahin?|lekin|na)\b|(?<![\p{L}\p{M}])(?:मत|नहीं|लेकिन|ना|न)(?![\p{L}\p{M}])/giu)?.length ?? 0;
/** The model may only change letters. Every number and name has to be there still, no "not" may get lost, and it can't have become another text. */
export function sameButLetters(before: string, after: string): boolean {
  const numbers = (text: string) => (text.match(/\d[\d,.:]*\d|\d/g) ?? []).join(' ');
  const names = (text: string) => (text.match(/\b[A-Z][a-z]+/g) ?? []).filter(name => !table.has(name.toLowerCase()));
  const size = (text: string) => text.split(/\s+/).length;
  return numbers(before) === numbers(after) && names(before).every(name => before.split(name).length === after.split(name).length) &&
    devanagari.test(after) && Math.abs(size(before) - size(after)) <= 2 + size(before) / 10 && nots(before) <= nots(after);
}
