import { useEffect, useRef, useState } from 'react';
import type { Dish, Scene } from '../types.ts';
import { img } from './images.ts';

/** A lid takes 760 ms to land, and six of them start 55 ms apart. */
const LIDS_ON = 1050;
/** When the screen changes as well, its sheet goes first and the lids start this much later. */
export const SHEET_FIRST = 160;
/** After this the lids come off anyway, even if a picture is still loading. */
const PATIENCE = 2600;

/**
 * Keeps the old dishes, with their lids on, until every lid has landed and the new pictures have loaded.
 * Without this, a fast answer would change the food in plain sight.
 */
export function useCovered(busy: string | null, dishes: Dish[], scene: Scene): { busy: string | null; dishes: Dish[] } {
  const [cover, setCover] = useState<{ words: string; dishes: Dish[]; scene: Scene } | null>(null);
  const since = useRef(0);
  const before = useRef(scene);
  if (busy && !cover) setCover({ words: busy, dishes, scene });
  else if (busy && cover && cover.words !== busy) setCover({ ...cover, words: busy });
  // They asked from another screen, so the old dishes aren't on show. The new ones can come in under their lids at once.
  else if (!busy && cover && cover.scene !== scene) setCover({ ...cover, dishes, scene });

  const latest = useRef(dishes);
  useEffect(() => {
    latest.current = dishes;
  });
  useEffect(() => {
    if (busy) {
      if (!since.current) since.current = performance.now() + (before.current === scene ? 0 : SHEET_FIRST);
      return;
    }
    if (!since.current) return;
    let live = true;
    let timer = 0;
    const wait = (ms: number) => new Promise<void>((done) => (timer = window.setTimeout(done, ms)));
    const pictures = Promise.all(
      latest.current.slice(0, 6).map((d) => {
        const i = new Image();
        i.src = img(`${d.picture}-s`);
        return i.decode().catch(() => undefined);
      }),
    );
    void wait(Math.max(0, LIDS_ON - (performance.now() - since.current)))
      .then(() => Promise.race([pictures, wait(PATIENCE)]))
      .then(() => {
        if (!live) return;
        since.current = 0;
        setCover(null);
      });
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
  }, [busy]);
  useEffect(() => {
    before.current = scene;
  }, [scene]);

  return cover ? { busy: busy ?? cover.words, dishes: cover.dishes } : { busy, dishes };
}
