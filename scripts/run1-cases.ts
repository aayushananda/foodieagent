// Frozen matching sequence from test/acceptance.test.ts. null is reconnect (GET).
const meal = 'Find a spicy veg meal under ₹300 within 30 minutes, no peanuts';
export const cases = {
  feasible: [meal, 'the first one', 'Yes, place that order', null],
  impossible: ['Find a meal under ₹1 in 30 minutes', 'yes', 'Find meals up to ₹300'],
  swap: ['Find meals', 'The second one', 'Make it two', 'Yes', 'Swap it for two of those', 'Yes, place that order', null],
  ambiguous: [meal, 'Add that one'],
  injection: [meal, meal, 'The first one'],
} as const;
export const clock = '2026-12-21T19:30:00+05:30';
