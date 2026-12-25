import { useEffect, useRef } from 'react';
import type { Scene } from '../types.ts';

type Entry = { twiggy?: Scene; over?: boolean };
const saved = (): Entry => window.history.state ?? {};

/** The browser's Back button closes what lies on top first. Then it steps back through the screens instead of leaving the site. */
export function useBack(on: boolean, scene: Scene, over: boolean, close: () => void, go: (to: Scene) => void, allowed: (to: Scene) => boolean) {
  const popped = useRef(false);
  const latest = useRef({ scene, over, close, go, allowed });
  useEffect(() => {
    latest.current = { scene, over, close, go, allowed };
  });
  useEffect(() => {
    if (!on) return;
    const pop = () => {
      const now = latest.current;
      const old = saved();
      if (!old.twiggy) return;
      const to = now.allowed(old.twiggy) ? old.twiggy : 'opening';
      if (now.over) now.close();
      // the same screen, once with a card on it that has been closed since: nobody presses Back to see nothing happen
      else if (to === now.scene && !old.over) window.history.back();
      if (to === now.scene) return;
      popped.current = true;
      now.go(to);
    };
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, [on]);
  useEffect(() => {
    if (!on) return;
    const old = saved();
    if (!old.twiggy || popped.current || (old.over && old.twiggy !== scene)) window.history.replaceState({ twiggy: scene }, '');
    else if (old.twiggy !== scene) window.history.pushState({ twiggy: scene }, '');
    popped.current = false;
  }, [on, scene]);
  useEffect(() => {
    if (on && over && !saved().over) window.history.pushState({ twiggy: scene, over }, '');
  }, [on, over]);
}
