import { useState } from 'react';
import type { Diet, LimitsKey, TwiggyApp } from '../types.ts';
import { together } from '../lib/limits.ts';
import { heat, inside } from '../../../../src/wording.ts';
import { capital, clamp, cut, heading } from '../lib/words.ts';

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
  /** One of the limits, or the text of any other piece of the heading. */
  const [chosen, open] = useState<Editing | (string & {})>('price');
  const { mine, limits: ask } = app;
  const limits = together(mine, ask);
  const pieces = heading(limits, app.wish).flat();
  const wish = chosen === 'wish' && pieces.find((p) => p.is === 'wish');
  const extra = pieces.find((p) => p.is === 'extra' && p.text === chosen);
  const mild = limits.taste ? null : heat(app.wish.ranges?.spice_level);
  const chips = (chosen === 'kitchen' && !!app.kitchen) || !!wish || !!extra || chosen === 'taste' || chosen === 'diet' || chosen === 'avoid' || chosen === 'add';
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
  if (wish)
    choices.push(
      { label: cut(`Only ${inside(wish.text)}`), on: true, pick: () => undefined },
      { label: 'Any dish', on: false, pick: () => (app.look(wish.left!), open('price')) },
    );
  if (extra)
    choices.push(
      { label: cut(capital(extra.text)), on: true, pick: () => undefined },
      { label: 'Remove this', on: false, pick: () => (app.look(extra.left!), open('price')) },
    );
  if (chosen === 'taste')
    choices.push(
      { label: 'Spicy', on: limits.taste === 'spicy', pick: () => app.setLimit({ taste: 'spicy' }) },
      { label: 'Sweet', on: limits.taste === 'sweet', pick: () => app.setLimit({ taste: 'sweet' }) },
      ...(mild ? [{ label: capital(mild), on: true, pick: () => undefined }] : []),
      { label: 'Any taste', on: !limits.taste && !mild, pick: () => app.setLimit({ taste: null }) },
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
  const taste = pieces.some((p) => p.is === 'taste');
  if (chosen === 'add') {
    if (limits.price == null) choices.push({ label: 'Budget', on: false, pick: () => (app.setLimit({ price: 300 }), open('price')) });
    if (limits.minutes == null) choices.push({ label: 'Time', on: false, pick: () => (app.setLimit({ minutes: 30 }), open('minutes')) });
    if (limits.diet === 'any') choices.push({ label: 'What I eat', on: false, pick: () => open('diet') });
    choices.push({ label: 'An allergy', on: false, pick: () => open('avoid') });
    if (!taste) choices.push({ label: 'Taste', on: false, pick: () => open('taste') });
  }
  const canAdd = limits.price == null || limits.minutes == null || limits.diet === 'any' || !limits.avoid.length || !taste;
  return { on: chosen, open, slider, limits, ask, mine, set, clear, choices, canAdd, zoom };
}
export type LimitsEdit = ReturnType<typeof useLimitsEdit>;
