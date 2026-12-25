import { test } from 'node:test';
import assert from 'node:assert/strict';
import { answerTo, topicOf, type Topic } from '../src/genie/service.ts';

// Paying, an address, an offer, a refund: people ask about more than food. No menu has the answers, so Genie knows them by heart, and
// it never takes a wish for food for one of these questions.

const asked: Record<Topic, string[]> = {
  pay: ['how will I pay?', 'how do i pay', 'can I pay by card?', 'can i pay with upi', 'do you accept cash?', 'do you take credit cards?', 'cash on delivery?', 'is cod available', 'cod hai kya', 'upi chalega?',
    'payment kaise karna hai', 'paise kaise dene hain?', 'what are the payment options', 'when do I pay?', 'do I have to pay now?', 'is this real?', 'is this a demo?', 'will the food be real?', 'can I tip the driver?'],
  fee: ['is delivery free?', 'how much is delivery?', 'what are the delivery charges?', 'any hidden charges', 'delivery fee kitni hai', 'is there a packing charge?', 'is gst included?', 'free delivery?',
    'delivery ka kitna lagega'],
  refund: ['I want a refund', 'refund chahiye', 'can I get my money back?', 'paise wapas karo', 'give me a refund please'],
  address: ['can I change the address?', 'change my address', 'deliver it to my office', "send this to my mom's house", "what's my address?", 'where will you deliver?', 'mera address badal do', 'address change karna hai',
    'address galat hai', 'I gave the wrong address', 'deliver to a different address'],
  areas: ['which cities do you deliver to?', 'what areas do you cover?', 'where do you deliver?', 'do you deliver in Noida?', 'kin cities mein deliver karte ho'],
  later: ['deliver it at 8 pm', 'schedule it for tomorrow', 'can I order for tomorrow?', 'can I pre-order?', 'kal ke liye order karna hai', 'deliver at 9', 'send it tomorrow evening', 'I want it at 8:30 pm',
    'can you deliver this later?', '8 baje bhejna', 'kal bhej dena', 'order for later', 'place it for tomorrow', 'deliver after 2 hours'],
  offers: ['any offers?', 'do you have a discount code?', 'koi offer hai?', 'any deals today?', 'can I get a discount?', 'apply coupon', 'discount milega?'],
  contact: ["what's the phone number of the kitchen?", 'I want to talk to a human', 'can I speak to someone?', 'call the restaurant', 'customer care number', 'driver ka number do', 'connect me to an agent',
    'kisi insaan se baat karni hai', 'I have a complaint'],
  note: ['tell the kitchen to make it less spicy', 'ask them not to put onions', 'can they make it less spicy?', 'can I leave a note for the chef?', 'please add a note', "don't send cutlery", 'kitchen ko bolna kam mirch daale',
    'special instructions for the kitchen'],
  pickup: ['can I pick it up myself?', 'is takeaway possible', 'can I book a table?'],
  both: ['can I order from two kitchens?', 'can I mix dishes from different restaurants?', 'do kitchens se mangwa sakte hain?'],
  until: ['can I cancel later?', 'until when can I cancel?', 'what if I change my mind?', 'what is your cancellation policy', 'kab tak cancel kar sakte hain', 'how long do I have to cancel?'],
  least: ['is there a minimum order?', 'minimum order kitna hai'],
  size: ['what is the difference between large and combo?', 'is large bigger than regular?', 'is that enough for 4?', 'will this be enough for two people?', 'how big is a portion?', 'how many people does it serve?',
    'does it serve 2?', 'yeh kitne logon ke liye hai?', 'do log ke liye kaafi hai?', 'what does combo mean?', 'what is a combo?', 'and the biggest?', 'which one is the biggest?', 'how much food is in it?', 'portion size?'],
  who: ['who are you?', 'are you a bot?', 'are you human?', "what's your name?", 'aap kaun ho?', 'tum kaun ho', 'tumhara naam kya hai', 'is this chatgpt?'],
  speech: ['can you speak hindi?', 'hindi mein baat karo', 'reply in english', 'in english please', 'hindi'],
  again: ['order the same again', 'repeat my last order', 'reorder please', 'the usual', 'wahi phir se', 'same again'],
};
const food = [
  'something for 4 people under 1000', 'biryani for two', 'something for the office', 'add the first one and how do I pay?', 'how much do I pay for the first one?', 'how much is the first one', 'what can I order at night?',
    'which kitchens are open tomorrow?', 'is it open at 8 pm?', 'the large one', 'a combo please', 'show me combos', "what's in the combo?", 'cancel my order', 'cancel it', 'cancel it please', 'do you deliver to R001',
    'deliver it', 'order it', 'send me something sweet', 'bring me a dosa', 'best dishes', 'the best deal on biryani', 'place it', 'I want it', 'can I pay less than 200?', 'I want to pay under 300', 'something I can eat at 8',
    'which is the cheapest?', 'the regular one', 'add two', 'two more', 'do portion kar do', 'for two people', 'can I have it without nuts?', 'tell me about the first one', "tell me what's good", 'ask genie', 'who makes it?',
    'what is it?', 'what are the options?', 'what is your cheapest dish?', 'show me something from two kitchens', 'is it spicy enough for me?', 'where is my food?', 'when will it come?', 'track my order', 'hi', 'yes', 'no',
    'is this one good?', 'is it vegetarian?', 'remove the first one', 'address me as sir', 'order one more', 'I am allergic to nuts, can I pay by card?', 'english breakfast', 'one regular and one large', 'chole bhature special',
    'special dishes', 'kal kya khaya tha', 'mujhe 8 baje tak chahiye', 'something that comes by 8 pm', 'order for 4 people', 'get it here fast', 'the kitchen with the best rating', 'which kitchen is it from', 'pickle', 'table',
    'the same but cheaper', 'something from the same kitchen', 'the same one without nuts', 'my last order', 'cheque please', 'talk about biryani', 'the kitchen that has paneer', 'a table for two', 'what is good here?',
    'pay attention, no nuts',
];

test('a question about Twiggy itself is heard in many wordings, and a wish for food never is one', () => {
  for (const [topic, texts] of Object.entries(asked)) for (const text of texts) assert.equal(topicOf(text), topic, text);
  for (const text of food) assert.equal(topicOf(text), null, text);
  // Both at once needs somebody who can do both.
  assert.deepEqual([topicOf('show me biryani, and how do I pay?'), topicOf('show me biryani, and how do I pay?', false)], [null, 'pay']);
});

test('every answer has one or two short sentences, in both languages', () => {
  for (const topic of Object.keys(asked) as Topic[]) for (const hi of [false, true]) {
    const says = answerTo(topic, hi);
    assert.ok(says.length > 20 && says.length < 190 && (says.match(/[.?](?= |$)/g) ?? []).length <= 3, says);
  }
});
