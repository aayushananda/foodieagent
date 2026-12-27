import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { Field, Note, TwiggyApp } from './table/types.ts';
import { guess } from './table/lib/guess.ts';
import { createTwiggy } from './twiggy/actions.ts';
import { besideOf, billOf, clashOf, dishesOf, orderOf, phaseOf, SLEEPY, speech, type Button } from './twiggy/state.ts';

const EMAIL: Field = { name: 'email', label: 'Email', type: 'email', autoComplete: 'email' };
const FIELDS: Record<'in' | 'up', Field[]> = {
  in: [EMAIL, { name: 'password', label: 'Password', type: 'password', autoComplete: 'current-password' }],
  up: [
    { name: 'name', label: 'Your name', type: 'text', autoComplete: 'name' },
    EMAIL,
    { name: 'password', label: 'Password', type: 'password', autoComplete: 'new-password' },
    { name: 'address', label: 'Bring it to', type: 'text', autoComplete: 'street-address' },
  ],
};

/** The real server behind the table. It joins the state and the actions, and gives the screens the one object they read. */
export function useTwiggy(): TwiggyApp {
  const [twiggy] = useState(createTwiggy);
  useEffect(() => {
    // Voice comes after the page, so nobody waits for it.
    setTimeout(() => import('./table/voice/voice.ts').then((it) => it.voice(twiggy)), 3000);
    return twiggy.start();
  }, [twiggy]);
  const s = useSyncExternalStore(twiggy.subscribe, twiggy.read);
  const { act, more, restart, submit, switchMode, dismiss, ...does } = twiggy.does;

  // Each of these stays the same object until something it is made from has changed, so the screens only redraw what moved.
  const { mine, limits, topic, found, basket, wishes, placed, menu, city } = s;
  const opening = s.scene === 'opening';
  const waiting = !found && !!s.busy;
  const dishes = useMemo(() => dishesOf(s), [opening, waiting, city, found]);
  const said = useMemo(() => {
    const { says, offer, asks } = speech(s, dishes);
    const button = ({ label, act: what }: Button) => ({ label, run: () => act(what), ...(what.do === 'limits' && { opens: 'limits' as const }) });
    return { says, offer: offer && button(offer), asks: asks.map(button) };
  }, [dishes, found, limits, topic, mine, city, act]);
  const left = !!found && (found.more || found.dishes.length > (found.page + 1) * 6);
  const phase = phaseOf(s);
  const bill = useMemo(() => billOf(s, phase), [phase, basket, wishes, placed]);
  const goesWith = useMemo(() => besideOf(s), [menu, basket, wishes, placed, mine.diet, mine.avoid, limits.diet, limits.avoid]);
  const person = useMemo(() => s.me && { name: s.me.name, place: 'Home', address: s.me.address }, [s.me]);
  const { login } = s;
  const account = useMemo(() => ({ ...login, fields: FIELDS[login.mode], submit, switchMode, dismiss }), [login, submit, switchMode, dismiss]);
  const notice = s.note ?? (s.slow ? SLEEPY : null);
  const note = useMemo((): Note | null => {
    if (!notice) return null;
    const { text, tone, button, no } = notice;
    return { text, tone, ...(no && { no }), ...(button && { action: { label: button.label, run: () => act(button.act) } }) };
  }, [notice, act]);

  return {
    ...does,
    scene: s.scene, person, account, city, dishes, limits, mine, bill, goesWith, note,
    allergens: s.allergens,
    genie: { busy: s.busy, looking: s.looking, ...said, turns: s.turns },
    guess: (text) => guess(text, s.allergens),
    kitchen: found?.kitchen?.name ?? null,
    wish: topic,
    more: left ? more : null,
    restart: found?.page && !left ? restart : null,
    dish: s.dish,
    clash: clashOf(s),
    shut: s.shut,
    orders: s.orders,
    order: orderOf(s),
    sure: s.sure,
  };
}
