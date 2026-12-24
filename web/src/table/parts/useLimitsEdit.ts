import { useState } from 'react';
import type { Diet, LimitsKey, TwiggyApp } from '../types.ts';
import { together } from '../lib/limits.ts';
import { clamp } from '../lib/words.ts';

export type Editing = LimitsKey | 'kitchen' | 'wish' | 'add';
export interface Choice {
  label: string;
  on: boolean;
  pick: () => void;
}
export const DIETS: [string, Diet][] = [
  ['Vegetarian', 'vegetarian'],
  ['Eggs are fine', 'eggetarian'],
  ['Jain', 'jain'],
  ['Anything', 'any'],
];

/** Which limit is being changed on the results page, and how. The standing limits can never be exceeded from here. */
export function useLimitsEdit(app: TwiggyApp, zoom: number, openCard: () => void) {
  const [chosen, open] = useState<Editing>('price');
  const { mine, limits: ask } = app;
  const limits = together(mine, ask);
  const chips =
    (chosen === 'kitchen' && !!app.kitchen) || (chosen === 'wish' && !!app.wish) || chosen === 'taste' || chosen === 'diet' || chosen === 'avoid' || chosen === 'add';
  const slider: 'price' | 'minutes' | null = chips
    ? null
    : chosen === 'minutes' && limits.minutes != null
      ? 'minutes'
      : limits.price != null
        ? 'price'
        : limits.minutes != null
          ? 'minutes'
          : 'price';

  const set = (kind: 'price' | 'minutes', to: number) => {
    const v = kind === 'price' ? clamp(to, 50, 5000) : clamp(to, 10, 120);
    app.setLimit({ [kind]: mine[kind] == null ? v : Math.min(v, mine[kind]) });
  };
  const clear = (kind: 'price' | 'minutes') => (ask[kind] == null && mine[kind] != null ? openCard() : app.setLimit({ [kind]: null }));

  const choices: Choice[] = [];
  if (chosen === 'kitchen' && app.kitchen)
    choices.push(
      { label: `Only ${app.kitchen}`, on: true, pick: () => undefined },
      { label: 'Every kitchen', on: false, pick: () => (app.openKitchen(null), open('price')) },
    );
  if (chosen === 'wish' && app.wish)
    choices.push(
      { label: `Only ${app.wish}`, on: true, pick: () => undefined },
      { label: 'Any dish', on: false, pick: () => (app.anyDish(), open('price')) },
    );
  if (chosen === 'taste')
    choices.push(
      { label: 'Spicy', on: limits.taste === 'spicy', pick: () => app.setLimit({ taste: 'spicy' }) },
      { label: 'Sweet', on: limits.taste === 'sweet', pick: () => app.setLimit({ taste: 'sweet' }) },
      ...(app.mild && !limits.taste ? [{ label: 'Mild', on: true, pick: () => undefined }] : []),
      { label: 'Any taste', on: !limits.taste && !app.mild, pick: () => app.setLimit({ taste: null }) },
    );
  if (chosen === 'diet')
    for (const [label, diet] of DIETS)
      choices.push({
        label,
        on: limits.diet === diet,
        pick: () => (mine.diet !== 'any' && diet !== mine.diet ? openCard() : app.setLimit({ diet })),
      });
  if (chosen === 'avoid')
    for (const a of app.allergens)
      choices.push({
        label: `No ${a}`,
        on: limits.avoid.includes(a),
        pick: () =>
          mine.avoid.includes(a)
            ? openCard()
            : app.setLimit({ avoid: ask.avoid.includes(a) ? ask.avoid.filter((x) => x !== a) : [...ask.avoid, a] }),
      });
  if (chosen === 'add') {
    if (limits.price == null) choices.push({ label: 'Budget', on: false, pick: () => (app.setLimit({ price: 300 }), open('price')) });
    if (limits.minutes == null) choices.push({ label: 'Time', on: false, pick: () => (app.setLimit({ minutes: 30 }), open('minutes')) });
    if (limits.diet === 'any') choices.push({ label: 'What I eat', on: false, pick: () => open('diet') });
    choices.push({ label: 'An allergy', on: false, pick: () => open('avoid') });
  }
  const canAdd = limits.price == null || limits.minutes == null || limits.diet === 'any' || !limits.avoid.length;
  return { on: chosen, open, slider, limits, ask, mine, set, clear, choices, canAdd, zoom };
}
export type LimitsEdit = ReturnType<typeof useLimitsEdit>;
