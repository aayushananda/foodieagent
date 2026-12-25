import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amountsIn, measures, sideOf } from '../src/genie/measure.ts';
import { mend } from '../src/genie/spelling.ts';

// A model mixes up less and more, and it mixes up a kitchen with its dishes. Their own words leave no doubt about either.

test('a number is on the side of it where their words put it', () => {
  // "least" starts there, "most" ends there, and with a "!" the number itself is outside.
  const cases: [string, number, string][] = [
    ["I'd like it to arrive in 45 minutes or later", 45, 'least'], ['in 30 minutes or less', 30, 'most'], ['something sweet over 100 and up to 200', 100, 'least!'], ['something sweet over 100 and up to 200', 200, 'most'],
    ['100 and up', 100, 'least'], ['over 150 or under 100', 150, 'least!'], ['above 3 stars and above 200 rupees', 3, 'least!'],
    ['nothing before 45 min pls', 45, 'least'], ['Something under 200', 200, 'most!'], ['smthing below 200 rs', 200, 'most!'], ['200 se kam mein kuch', 200, 'most!'], ['Something over 400 rupees', 400, 'least!'], ['400 se upar ka kuch', 400, 'least!'],
    ['Something in 25 minutes', 25, 'most'], ['25 minute mein kuch mil jaye', 25, 'most'], ['Something that takes at least 45 minutes', 45, 'least'], ['kam se kam 45 minute baad aaye aisa kuch', 45, 'least'], ['Spice level 1 or less', 1, 'most'],
    ['spice lvl max 1', 1, 'most'], ['mirch level 1 se zyada nahi', 1, 'most'], ['atleast spice 4', 4, 'least'], ['kam se kam 4 level ki mirch', 4, 'least'], ['4.5+ rated stuff pls', 4.5, 'least'], ['4.5 ya usse zyada rating wala kuch', 4.5, 'least'],
    ['4 se zyada rating aur 200 se kam', 4, 'least!'], ['4 se zyada rating aur 200 se kam', 200, 'most!'], ['Something between 150 and 250 rupees', 150, 'null'], ['Something between 150 and 250 rupees', 250, 'null'], ['150 se 250 ke beech kuch', 150, 'null'], ['150 se 250 ke beech kuch', 250, 'null'],
    ['not under 300', 300, 'least'], ['no less than 4 stars', 4, 'least'], ['not more than 300', 300, 'most'], ['300 se kam nahi', 300, 'least'], ['Something from within 3 km', 3, 'most'], ['kitchens in 3km only', 3, 'most'], ['3 km ke andar se kuch', 3, 'most'], ['spice level 4 or more', 4, 'least'],
    ['undr 250 n within 30 min', 250, 'most!'], ['undr 250 n within 30 min', 30, 'most'], ["it shouldn't cost more than 250", 250, 'most'], ['add 2 of them', 2, 'null'], ['30 min tak', 30, 'most'], ['budget 350 kar do', 350, 'most'], ['Find meals under ₹260 in 30 minutes', 30, 'most'], ['Show options for less than 260 in 30 minutes', 260, 'most!'],
    ['40 minutes se pehle nahi', 40, 'least'], ['after 40 minutes', 40, 'least!'], ['price 300 se upar nahi', 300, 'most'], ['rated 4 and above', 4, 'least'], ['nothing over 300', 300, 'most'], ['no dishes below 4 stars', 4, 'least'], ["don't show me anything under 200", 200, 'least'], ['from 200 to 300', 300, 'null'],
  ];
  const wrong = cases.flatMap(([say, n, want]) => {
    const side = sideOf(mend(say), n);
    const got = side ? (side.least ? 'least' : 'most') + (side.strict ? '!' : '') : 'null';
    return got === want ? [] : [`${say}: ${n} is ${got}, and not ${want}`];
  });
  assert.deepEqual(wrong, []);
});

test('the best kitchen is no best dish, and cooked in ten minutes is not here in ten minutes', () => {
  const cases: [string, string][] = [
    ['Only show me kitchens with more than 4.5 stars', 'rating'], ['restaurants rated at least 4', 'rating'],
    ['whch one is from the best kitchn', 'rating'], ['inme se sabse achhe kitchen ki kaunsi hai?', 'rating'], ['only kitchens ratd over 4.5', 'rating'], ['4.5 se zyada rating wale kitchen se kuch', 'rating'], ['From a kitchen rated above 4.5', 'rating'], ['Something from the best rated kitchen', 'rating'],
    ['sabse achhe kitchen se kuch', 'rating'], ['masala kitchen 17 vs spice express 89, whos better', ''], ['Which kitchen is better, Masala Kitchen 17 or Spice Express 89?', 'rating'], ['The best rated dish', ''], ['best dish from this kitchen', ''], ['the best biryani in town', ''], ['which kitchen has the best biryani', ''],
    ['smthing cookd in less than 15 min', 'prep'], ['jo 15 minute se kam mein ban jaye', 'prep'], ['inme se sabse jaldi kaunsa banta hai?', 'prep'], ['whch one cooks fastest', 'prep'], ['Which of these takes the least time to cook?', 'prep'], ['Something freshly cooked, within 30 minutes', ''], ['jo 20 minute mein aa jaye', ''],
    ['well rated kitchens only', 'rating'], ['a place with good reviews', 'rating'], ['restaurants with 4 stars or more', 'rating'], ['kaunsa kitchen sabse achha hai', 'rating'], ['best rated food from any kitchen', ''], ['something good from a nearby kitchen', ''], ['how long does it take to prepare', 'prep'], ['jo jaldi taiyar ho jaye', 'prep'], ['4+ star restaurants', 'rating'],
    ['best kitchen near me', 'rating'], ['kitchen jiski rating 4 se zyada ho', 'rating'], ['a good kitchen for biryani', 'rating'],
  ];
  const wrong = cases.flatMap(([say, want]) => {
    const found = measures(mend(say));
    const got = [found.dish_rating, found.eta_minutes && 'prep'].filter(Boolean).join();
    return got === want ? [] : [`${say}: ${got || 'nothing'}, and not ${want || 'nothing'}`];
  });
  assert.deepEqual(wrong, []);
});

test('every number is read with its unit and its side, and a number of something else is left alone', () => {
  const signs = { at_least: '>=', at_most: '<=', over: '>', under: '<' } as const;
  const read = (say: string) => amountsIn(mend(say)).map(({ field, range }) => field + Object.entries(range).map(([end, n]) => signs[end as keyof typeof signs] + n).join('&')).join(' ');
  const cases: [string, string][] = [
    ['under 300', 'total_inr<300'], ['₹300 max', 'total_inr<=300'], ['1,200 rupees se kam', 'total_inr<1200'], ['budget: 300', 'total_inr<=300'], ['mera budget 300 hai', 'total_inr<=300'], ['my new ceiling is 350 rupees', 'total_inr<=350'], ['Set a spending cap of 350', 'total_inr<=350'],
    ['Something between 150 and 250 rupees', 'total_inr>=150 total_inr<=250'], ['150-250 rs', 'total_inr>=150 total_inr<=250'], ['150 se 250 ke beech kuch', 'total_inr>=150 total_inr<=250'], ['over 100 and up to 200', 'total_inr>100 total_inr<=200'], ['2 plates under 200', 'total_inr<200'],
    ['in 45 minutes or later', 'eta_minutes>=45'], ['nothing before 45 min pls', 'eta_minutes>=45'], ['1 ghante mein', 'eta_minutes<=60'], ['between 30 and 45 minutes', 'eta_minutes>=30 eta_minutes<=45'],
    ['smthing cookd in less than 15 min', 'prep_minutes<15'], ['15 minute mein ban jaye', 'prep_minutes<=15'],
    ['4 ya usse zyada rating', 'dish_rating>=4'], ['4.5+ rated stuff', 'dish_rating>=4.5'], ['4 stars', 'dish_rating>=4'], ['kitchens rated over 4.5', 'rating>4.5'], ['4 se zyada rating aur 200 se kam', 'dish_rating>4 total_inr<200'],
    ['spice level 4', 'spice_level>=4&<=4'], ['atleast spice 4', 'spice_level>=4'], ['zyada se zyada 1 level mirch', 'spice_level<=1'], ['price band 1', 'price_band>=1&<=1'], ['price band 2 or less', 'price_band<=2'],
    ['within 3 km', 'distance_km<=3'], ['3 km ke andar', 'distance_km<=3'], ['between 3 and 5 km', 'distance_km>=3 distance_km<=5'], ['undr 250 n within 30 min', 'total_inr<250 eta_minutes<=30'],
    // Dishes, people, places, hours of the day, calories and a kitchen's own number. And nobody can tell what these minutes or stars are of.
    ...['add 2 of them', 'for 4 people', 'option 2', 'the 2nd one', 'open at 9 pm', '9 baje ke baad', 'at 21:30', 'under 500 calories', '300 g paneer', '2k', '12 Sample Street', 'something from Masala Kitchen 17', '200', 'rated 6 or more', 'spice 7', 'cooked in 15 minutes and here in 30', 'best dish from this kitchen with 4 stars', 'is Masala Kitchen 17 rated above 4?'].map((say): [string, string] => [say, '']),
  ];
  assert.deepEqual(cases.flatMap(([say, want]) => (read(say) === want ? [] : [`${say}: ${read(say) || 'nothing'}, and not ${want || 'nothing'}`])), []);
});
