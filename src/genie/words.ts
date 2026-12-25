// What Genie says when something can't be done. One or two short sentences: what happened, and what to do next.
type Said = [english: string, hinglish: string];
const refusals: Record<string, Said> = {
  DIET_CONFLICT: ["That dish doesn't fit your diet, so I haven't added it.", 'Yeh dish aapki diet ke hisaab se nahi hai, isliye add nahi ki.'],
  ALLERGEN_CONFLICT: ["That dish has something you avoid, so I haven't added it.", 'Ismein kuch aisa hai jo aap avoid karte hain, isliye add nahi ki.'],
  MISSING_ALLERGEN_EVIDENCE: ["The labels here don't mention that allergy, so nobody can tell which dishes are safe for you.", 'Yahan ke labels us allergy ke baare mein kuch nahi batate, isliye koi dish safe nahi bata sakta.'],
  RESTAURANT_CLOSED: ['That kitchen is closed right now. Pick a dish from another one.', 'Woh kitchen abhi band hai. Kisi aur kitchen se chunein.'],
  OUTSIDE_DELIVERY_CITY: ["That kitchen isn't in your city, so it can't deliver to you.", 'Woh kitchen aapki city mein nahi hai, isliye deliver nahi kar sakta.'],
  ETA_EXCEEDED: ["That takes longer than your time limit. Pick a quicker dish, or allow more time.", 'Yeh aapki time limit se zyada lega. Koi jaldi wali dish chunein, ya time badhayein.'],
  MULTIPLE_RESTAURANTS: ['One order comes from one kitchen, and this dish is from another one. Empty your order first, or pick a dish from the same kitchen.',
    'Ek order ek hi kitchen se aata hai, aur yeh dish doosre kitchen ki hai. Pehle order khaali karein, ya usi kitchen se chunein.'],
  STALE_CART: ['Your order changed in the meantime. Have a look at it, then tell me again.', 'Is beech aapka order badal gaya. Ek baar dekh kar phir batayein.'],
  STALE_PREVIEW: ['Your order changed since you looked at the total. Say "checkout" to see the new one.', 'Total dekhne ke baad order badal gaya. Naya total dekhne ke liye "checkout" bolein.'],
  EXPIRED_CONFIRMATION: ['That total was only good for five minutes. Say "checkout" to see it again.', 'Woh total sirf paanch minute ke liye tha. Dobara dekhne ke liye "checkout" bolein.'],
  TERMS_CHANGED: ['The price or the time just changed. Have a look, then tell me again.', 'Daam ya time abhi badla hai. Ek baar dekh kar phir batayein.'],
  SPICE_CONFLICT: ["That dish isn't as spicy or as mild as you asked for, so I haven't added it.", 'Yeh dish utni teekhi ya halki nahi hai jitni aapne kahi, isliye add nahi ki.'],
  EMPTY_CART: ['Your order is empty. What would you like to eat?', 'Aapka order khaali hai. Kya khana hai?'],
  TOO_LATE_TO_CANCEL: ["The kitchen has started cooking, so this order can't be cancelled any more.", 'Kitchen ne banana shuru kar diya hai, isliye yeh order ab cancel nahi ho sakta.'],
  UNWANTED_ACTION: ["I didn't get that right, so I haven't changed anything. Please say it another way.", 'Main theek se samjha nahi, isliye kuch nahi badla. Doosre shabdon mein batayein.'],
  PROVIDER_UNAVAILABLE: ["I can't answer right now, and I haven't changed anything. You can still pick dishes yourself.", 'Abhi jawab nahi de sakta, aur kuch nahi badla. Aap khud dishes chun sakte hain.'],
  NOT_AUTHORIZED: ['That took too long, so I haven\'t done it. Please ask again.', 'Isme zyada time lag gaya, isliye nahi kiya. Dobara bolein.'],
  INVALID_EDIT: ['Pick a number from 1 to 99.', '1 se 99 ke beech number batayein.'],
  INVALID_SCREEN: ['The dishes on your table just changed. Have a look, then tell me again.', 'Table par dishes abhi badli hain. Ek baar dekh kar phir batayein.'],
  LINE_NOT_FOUND: ["That dish isn't in your order any more.", 'Woh dish ab aapke order mein nahi hai.'],
  DISH_NOT_FOUND: ['That dish has just left the menu. Please pick another one.', 'Woh dish abhi menu se hat gayi. Koi aur chunein.'],
};
export const refusal = (code: string, hi: boolean) => refusals[code]?.[hi ? 1 : 0];
