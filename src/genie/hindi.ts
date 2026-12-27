// "कुछ मीठा दिखाओ, दो सौ के अंदर" and "kuch meetha dikhao, do sau ke andar" say the same. Everything that reads a message knows the second
// spelling, so the first one becomes that, and "do sau" becomes 200. This happens once, before anybody looks at the words.

/** Words of an order, the way the lists in this folder spell them. A word that isn't here is written letter by letter. */
const spelled = `
एक ek, दो do, तीन teen, चार char, पांच paanch, छह chhe, छः chhe, छे chhe, छ chhe, सात saat, आठ aath, नौ nau, दस das, ग्यारह gyarah, बारह barah, पंद्रह pandrah, पन्द्रह pandrah, बीस bees, पच्चीस pachees, तीस tees, पैंतीस paintees, चालीस chalis,
पैंतालीस paintalis, पचास pachas, पचपन pachpan, साठ saath, सत्तर sattar, पचहत्तर pachhattar, अस्सी assi, नब्बे nabbe, सौ sau, हजार hazaar, डेढ dedh, ढाई dhai, सवा sava, साढे saadhe, पौने paune, पौन paun, आधा aadha, आधे aadhe, आधी aadhi,
कुछ kuch, कोई koi, मीठा meetha, मीठी meethi, मीठे meethe, दिखाओ dikhao, दिखा dikha, दिखाइए dikhaiye, दिखाइये dikhaiye, दिखाना dikhana, दिखाई dikhai, दिखाएं dikhaiye, सबसे sabse, सस्ता sasta, सस्ती sasti, सस्ते saste, वाला wala, वाली wali, वाले wale, ऐड add, एड add, ऐड़ add,
कर kar, करो karo, करना karna, कीजिए kijiye, कीजिये kijiye, करें karein, करूं karun, करता karta, करती karti, करते karte, के ke, का ka, की ki, को ko, में mein, मे mein, अंदर andar, अन्दर andar, से se, कम kam, ज्यादा zyada, तक tak, और aur, या ya, नहीं nahi, नही nahi, मत mat, ना na, न na, हां haan, हा haan, जी ji,
लेकिन lekin, अगर agar, रुको ruko, रुकिए rukiye, रुक ruk, मगर magar, पर par, तो toh, भी bhi, ही hi, है hai, हैं hain, हो ho, हूं hoon, हुं hoon, था tha, थी thi, मैं main, मै main, मुझे mujhe, मुझको mujhko, मेरा mera, मेरी meri, मेरे mere, हम hum, हमें hume, हमारा hamara, हमारे hamare, आप aap, आपका aapka, आपके aapke, तुम tum,
अपना apna, अपनी apni, अपने apne, यह yeh, ये yeh, वह woh, वो woh, इस is, उस us, इसे ise, उसे use, इसको isko, उसको usko, इसके iske, इसका iska, इसकी iski, उसके uske, उसका uska, उसकी uski, इसमें ismein, उसमें usmein, इनमें inmein, इससे isse, उससे usse, यहां yahan, वहां wahan, क्या kya, कौन kaun, कौनसा kaunsa, कौनसी kaunsi, कौनसे kaunse, सा sa, सी si, सभी sabhi, सब sab,
कितना kitna, कितने kitne, कितनी kitni, कब kab, कहां kahan, कैसे kaise, कैसा kaisa, क्यों kyun, चाहिए chahiye, चाहिये chahiye, चाहता chahta, चाहती chahti, खाना khana, खाने khane, खाऊं khaun, खाऊंगा khaunga, खाऊंगी khaungi, खाता khata, खाती khati, खाते khate, खिलाओ khilao, खाएं khaye, खिला khila, भूख bhook, लगी lagi, लगा laga, लगे lage, लगाओ lagao, रही rahi, रहा raha, रहे rahe,
तीखा teekha, तीखी teekhi, तीखे teekhe, चटपटा chatpata, चटपटी chatpati, मसालेदार masaledar, हल्का halka, हल्की halki, मिर्च mirch, मिर्ची mirchi, ठंडा thanda, गरम garam, गर्म garam, शाकाहारी shakahari, मांसाहारी nonveg, वेज veg, वेजिटेरियन vegetarian, नॉनवेज nonveg, नॉन non, जैन jain, मांस maas, मीट meat, अंडा anda, अण्डा anda, अंडे ande, चिकन chicken, मटन mutton, मछली fish, फिश fish, झींगा prawn, झींगे prawns, केकडा crab,
पनीर paneer, दाल dal, चावल chawal, रोटी roti, नान naan, पराठा paratha, परांठा paratha, आलू aloo, गोभी gobi, मटर matar, पालक palak, छोले chole, चना chana, भटूरे bhature, भटूरा bhature, राजमा rajma, बिरयानी biryani, बिरियानी biryani, पुलाव pulao, खिचडी khichdi, डोसा dosa, इडली idli, सांभर sambar, सांबर sambar, वडा vada, उपमा upma, समोसा samosa, पाव pav, भाजी bhaji, वडापाव vada pav, दाबेली dabeli, पानीपुरी pani puri,
पानी pani, पूरी puri, पुरी puri, भेल bhel, चाट chaat, गुलाब gulab, जामुन jamun, रसमलाई rasmalai, कस्टर्ड custard, ब्राउनी brownie, चिक्की chikki, हलवा halwa, खीर kheer, कुल्फी kulfi, आइसक्रीम ice cream, लस्सी lassi, चाय chai, कॉफी coffee, नूडल्स noodles, नूडल noodles, मंचूरियन manchurian, फ्राइड fried, राइस rice, बटर butter, मसाला masala, टिक्का tikka, कढाई kadai, कडाही kadai, कडाई kadai, चिली chilli, चिल्ली chilli, रोल roll, काठी kathi,
सलाद salad, थाली thali, शेजवान schezwan, सेजवान schezwan, हक्का hakka, मैसूर mysore, मखनी makhani, जीरा jeera, लेमन lemon, नींबू lemon, रोगन rogan, जोश josh, बोल bowl, बाउल bowl, ग्रिल्ड grilled, बर्गर burger, पिज्जा pizza, पास्ता pasta, करी curry, सूप soup, मोमो momo, मोमोज momos, चॉकलेट chocolate, स्प्राउट्स sprouts, क्विनोआ quinoa, मिलेट millet, सी sea, फूड food,
मूंगफली moongphali, दूध doodh, दही dahi, मक्खन butter, घी ghee, पनीरी paneer, गेहूं gehu, ग्लूटेन gluten, डेयरी dairy, डेरी dairy, सोया soya, काजू kaju, बादाम badam, अखरोट akhrot, पिस्ता pista, नट nut, नट्स nuts, एलर्जी allergy, अलर्जी allergy, बिना bina, बगैर bina, छोडकर chhodkar, अलावा alawa,
ऑर्डर order, आर्डर order, कैंसिल cancel, कैंसल cancel, रद्द radd, बिल bill, टोटल total, कार्ट cart, चेकआउट checkout, पेमेंट payment, हटा hata, हटाओ hatao, हटाइए hata dijiye, निकाल nikaal, निकालो nikaalo, डाल daal, डालो daalo, डालिए daal dijiye, डालना daalna, जोड jod, जोडो jodo, ले le, लो lo, लेना lena, लूंगा lunga, लूंगी lungi, दे de, देना dena, दीजिए dijiye, दीजिये dijiye, दिजिए dijiye,
मंगा manga, मंगाओ mangao, मंगवा mangwa, मंगवाओ mangwao, मंगाना mangana, मंगवाना mangwana, भेज bhej, भेजो bhejo, बदल badal, बदलो badlo, बदलकर badal kar, जगह jagah, बढा badha, घटा ghata, दोगुना dogune, दुगना dugna, दुगुना dugna, डबल double, पहला pehla, पहली pehli, पहले pehle, दूसरा doosra, दूसरी doosri, दूसरे doosre, तीसरा teesra, तीसरी teesri, तीसरे teesre, चौथा chautha, चौथी chauthi, चौथे chauthe, पांचवा paanchva, पांचवी paanchvi, छठा chhatha, छठी chhathi, आखिरी aakhri, आखरी aakhri,
अगला agla, यही yahi, वही wahi, ऐसा aisa, ऐसे aise, वैसा waisa, वैसे waise, जैसा jaisa, जैसे jaise, अलग alag, नया naya, नई nayi, पुराना purana, फिर phir, दोबारा dobara, दुबारा dobara, वापस wapas, आज aaj, कल kal, अभी abhi, अब ab, जल्दी jaldi, देर der, मिनट minute, मिनटों minute, घंटा ghanta, घंटे ghante, घण्टे ghante, घण्टा ghanta, रुपये rupaye, रुपए rupaye, रूपये rupaye, रूपए rupaye, रुपया rupaye, रुपयों rupaye, रु rs, बजे baje, बजट budget,
दाम daam, कीमत keemat, पैसे paise, पैसा paisa, महंगा mehnga, महंगी mehngi, महंगे mehnge, बढिया badhiya, अच्छा achha, अच्छी achhi, अच्छे achhe, बेस्ट best, टॉप top, रेटिंग rating, स्टार star, सुबह subah, शाम shaam, रात raat, दोपहर dopahar, नाश्ता breakfast, नाश्ते breakfast, लंच lunch, डिनर dinner, ब्रेकफास्ट breakfast, स्नैक snack, स्नैक्स snacks, हेल्दी healthy, साउथ south, नॉर्थ north, इंडियन indian, चाइनीज chinese,
प्लेट plate, प्लेटें plates, लार्ज large, छोटा chhota, छोटी chhoti, बडा bada, बडी badi, बडे bade, कॉम्बो combo, स्पेशल special, रेगुलर regular, पसंद pasand, मन mann, सकता sakta, सकते sakte, सकती sakti, मिलेगा milega, मिलेगी milegi, मिलता milta, मिल mil, आएगा aayega, आयेगा aayega, आए aaye, आये aaye, आ aa, आता aata, आती aati, जाए jaye, जाये jaye, जाना jana, जा ja, गया gaya, रहने rehne, छोडो chhodo, छोड chhod, बस bas, सिर्फ sirf, केवल keval, थोडा thoda, थोडी thodi,
बहुत bahut, एकदम ekdum, बिल्कुल bilkul, बिलकुल bilkul, ठीक theek, सही sahi, शुक्रिया shukriya, धन्यवाद dhanyavaad, थैंक्यू thank you, नमस्ते namaste, भाई bhai, यार yaar, प्लीज please, ओके ok, यस yes, नो no, चलेगा chalega, चलेगी chalegi, चलो chalo, पक्का pakka, जरूर zaroor, हमेशा hamesha, रोज roz, पिछला pichhla, पिछली pichhli, पिछले pichhle, बार baar, साथ saath, लिए liye, लिये liye, वगैरह wagairah, चीज cheez, चीजें cheezein, डिश dish, डिशेस dishes, आइटम item,
जेनी genie, जीनी genie, ट्विगी twiggy, किचन kitchen, रेस्टोरेंट restaurant, रेस्तरां restaurant, स्वीट sweet, डेजर्ट dessert, स्पाइसी spicy, स्पाइस spice, माइल्ड mild, क्विक quick, फास्ट fast, चीप cheap, हाफ half, फुल full, विदाउट without, विथ with, नो no, लिमिट limit, प्राइस price, रिव्यू review, कन्फर्म confirm, यूजुअल usual, यूज़ुअल usual, लास्ट last, टाइम time, सेम same, शो show, मी me, द the, वन one, टू two, थ्री three, एंड and, ऑर or, ओनली only`;
/** One spelling for one word: without the dots under and over the letters that people leave out. */
const plain = (word: string) => word.normalize('NFD').replace(/[\u093c\u200c\u200d]/g, '').replace(/\u0901/g, '\u0902');
const words = new Map(spelled.split(',').map(pair => { const [, hindi, ours] = /^\s*(\S+)\s+(.+?)\s*$/s.exec(pair)!; return [plain(hindi!), ours!] as const; }));

const consonants: Record<string, string> = Object.fromEntries(('क k,ख kh,ग g,घ gh,ङ n,च ch,छ chh,ज j,झ jh,ञ n,ट t,ठ th,ड d,ढ dh,ण n,त t,थ th,द d,ध dh,न n,प p,फ f,ब b,भ bh,म m,य y,र r,ल l,ळ l,व v,श sh,ष sh,स s,ह h').split(',').map(pair => pair.split(' ')));
const vowels: Record<string, string> = Object.fromEntries('अ a,आ aa,इ i,ई ee,उ u,ऊ oo,ऋ ri,ए e,ऐ ai,ऑ o,ओ o,औ au,ा a,ि i,ी i,ु u,ू u,ृ ri,ॅ e,े e,ै ai,ॉ o,ो o,ौ au'.split(',').map(pair => pair.split(' ')));
/** A word that nobody has written down here, letter by letter: "रोगन" is "rogan". The "a" that isn't spoken at the end stays out. */
function byLetters(word: string): string {
  let out = '';
  const letters = [...word];
  letters.forEach((letter, i) => {
    const [c, v, next] = [consonants[letter], vowels[letter], letters[i + 1]];
    if (v) out += v;
    else if (letter === '\u0902') out += 'n';
    else if (c) out += c + (next && (consonants[next] || next === '\u0902') && letters.length > i + 1 ? 'a' : '');
  });
  return out;
}
const devanagari = /[\u0900-\u0963\u0970-\u097f\u200c\u200d]+/g;
/** Hindi letters become the spelling that people type on an English keyboard. Everything else stays as it is. */
export const inOurLetters = (text: string) => (!/[\u0900-\u097f]/.test(text) ? text : text.normalize('NFC').replace(/[\u0964\u0965]/g, '. ').replace(/[\u0966-\u096f]/g, digit => String(digit.charCodeAt(0) - 0x966))
  .replace(devanagari, word => { const key = plain(word); return words.get(key) ?? byLetters(key); }));

const small: Record<string, number> = {};
for (const pair of `ek 1,do 2,teen 3,char 4,chaar 4,paanch 5,panch 5,chhe 6,chah 6,chhah 6,che 6,saat 7,aath 8,nau 9,one 1,two 2,three 3,four 4,five 5,six 6,seven 7,eight 8,nine 9`.split(',')) { const [word, n] = pair.split(' '); small[word!] = Number(n); }
const large: Record<string, number> = {};
for (const pair of `das 10,dus 10,gyarah 11,gyara 11,barah 12,bara 12,terah 13,chaudah 14,pandrah 15,pandra 15,solah 16,satrah 17,atharah 18,unnees 19,bees 20,bis 20,pachees 25,pachis 25,pacchis 25,tees 30,paintees 35,chalis 40,chaalis 40,chalees 40,paintalis 45,paintalees 45,pachas 50,pachaas 50,pachpan 55,saath 60,
sattar 70,pachhattar 75,pachattar 75,assi 80,nabbe 90,ten 10,eleven 11,twelve 12,thirteen 13,fourteen 14,fifteen 15,sixteen 16,seventeen 17,eighteen 18,nineteen 19,twenty 20,thirty 30,forty 40,fourty 40,fifty 50,sixty 60,seventy 70,eighty 80,ninety 90`.split(/,\s*/)) { const [word, n] = pair.split(' '); large[word!] = Number(n); }
const [ones, tens] = [Object.keys(small).join('|'), Object.keys(large).filter(word => word !== 'saath').join('|')];
/** "Dikha do" and "add kar do" have a "do" in them that is no 2. */
const verb = '(?:kar|karr|de|dal|daal|dikha|bata|hata|laga|jod|bhej|manga|mangwa|mangva|badal|bana|kara|karwa|nikal|nikaal|khila|rakh|bol|rehne|lagwa|ghata|badha|chhod|chod|bula|suna)';
const digit = `(?:(?<!\\b${verb} )do|${ones.replace('do|', '')})`;
const unit = '(?:sau|hundred)', thousand = '(?:hazaa?r|hajaa?r|thousand)';
const below = `(?:${tens}|saath)(?:[ -](?:one|two|three|four|five|six|seven|eight|nine)\\b)?`;
const part: Record<string, number> = { dedh: 1.5, derh: 1.5, deedh: 1.5, dhai: 2.5, dhaai: 2.5, adhai: 2.5, dhaee: 2.5 };
const halves = `(?:${Object.keys(part).join('|')})`;
const amount = new RegExp(`\\b(?:(?<half>${halves})|(?<more>sava|sawa|saadhe|saade|sadhe|sade|paune)(?: (?<of>${digit}))?|(?<n>${digit}|a|an|(?<![\\d.,])\\d{1,2}))? ?\\b(?<unit>${unit}|${thousand})\\b(?:(?: and| aur)? (?<rest>(?:${digit} sau|${below})(?! (?:minutes?|mins?|plates?|portions?)\\b)))?`, 'g');
const number = (word = '') => { const [ten, one] = word.split(/[ -]/); return /^\d+$/.test(word) ? Number(word) : small[word] ?? (large[ten!] ?? 0) + (small[one!] ?? 0); };
const measure = '(?:min(?:ute)?s?|mint|rupees?|rupaye|rupay|rupya|rs|bucks|ghant[aei]|hours?|km)';
/**
 * Numbers in words, as digits: "do sau" and "two hundred" are 200, "dhai sau" is 250, "dedh sau" is 150 and "bees minute" is 20 minutes. "Do
 * plate" and "one of each" stay as they are, because every reader here knows small numbers.
 */
export function inDigits(text: string): string {
  if (!/[a-z]{2}/i.test(text)) return text;
  return text
    .replace(new RegExp(amount.source, 'gi'), (all, ...found) => {
      const { half, more, of: each, n = each, unit, rest } = found.at(-1) as Record<string, string | undefined>;
      const many = /^(?:sau|hundred)$/i.test(unit!) ? 100 : 1000;
      const of = n === undefined ? 1 : /^an?$/i.test(n) ? 1 : number(n.toLowerCase());
      const times = half ? part[half.toLowerCase()]! : /^sa[vw]a$/i.test(more ?? '') ? of + 0.25 : /^saa?dh?e$/i.test(more ?? '') ? of + 0.5 : more ? of - 0.25 : of;
      const [, hundreds] = /^(\S+) sau$/i.exec(rest ?? '') ?? [];
      const extra = !rest ? 0 : hundreds ? number(hundreds.toLowerCase()) * 100 : number(rest.toLowerCase());
      return /^\s/.test(all) ? ' ' + (times * many + extra) : String(times * many + extra);
    })
    // "Under two fifty" is 250.
    .replace(new RegExp(`(?<=\\b(?:under|below|within|max|maximum|upto|up to|less than|over|above|than|only|is|of|for|spend|about|around|budget|pay) )(one|two|three|four|five|six|seven|eight|nine) (twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)\\b(?! (?:min|portion|plate))`, 'gi'), (_all, hundreds: string, tens: string) => String(number(hundreds.toLowerCase()) * 100 + number(tens.toLowerCase())))
    // Half an hour, and an hour and a half.
    .replace(/\b(?:aadh[aei]|adh[ae]) ghant[aei]\b/gi, '30 minute').replace(/\bpaun[ae]? ghant[aei]\b/gi, '45 minute').replace(/\bde(?:dh|rh) ghant[aei]\b/gi, '90 minute').replace(/\b(?:dhaa?i|adhai) ghant[aei]\b/gi, '150 minute')
    .replace(new RegExp(`\\b(${below})(?= ${measure}\\b)`, 'gi'), word => String(number(word.toLowerCase())))
    .replace(new RegExp(`\\b(${digit})(?= (?:min(?:ute)?s?|mint|rupees?|rupaye|rs)\\b)`, 'gi'), word => String(number(word.toLowerCase())))
    // "Under fifty" and "pachas ke andar" have no unit. "Saath" is also "with".
    .replace(new RegExp(`\\b(${tens})(?:[ -](${ones}))?(?= (?:ke andar|se kam|se neeche|tak|se zyada|se upar)\\b)|(?<=\\b(?:under|below|within|max|upto|up to|less than|over|above|than|only|sirf|bas) )(${tens})(?:[ -](one|two|three|four|five|six|seven|eight|nine))?\\b`, 'gi'),
      (all) => String(number(all.toLowerCase())));
}
/** A message in the one spelling that everybody here can read. */
export const inOurWords = (text: string) => inDigits(inOurLetters(text));
