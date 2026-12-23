import { useEffect, useRef } from 'react';
import type { Scene } from '../types.ts';

const saved = (): Scene | undefined => (window.history.state as { twiggy?: Scene } | null)?.twiggy;

/** The browser's Back button steps back through the screens instead of leaving the site. */
export function useBack(on: boolean, scene: Scene, go: (to: Scene) => void, allowed: (to: Scene) => boolean) {
  const popped = useRef(false);
  const latest = useRef({ go, allowed });
  useEffect(() => {
    latest.current = { go, allowed };
  });
  useEffect(() => {
    if (!on) return;
    const pop = () => {
      const to = saved();
      if (!to) return;
      popped.current = true;
      latest.current.go(latest.current.allowed(to) ? to : 'opening');
    };
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, [on]);
  useEffect(() => {
    if (!on) return;
    const old = saved();
    if (!old || popped.current) window.history.replaceState({ twiggy: scene }, '');
    else if (old !== scene) window.history.pushState({ twiggy: scene }, '');
    popped.current = false;
  }, [on, scene]);
}
