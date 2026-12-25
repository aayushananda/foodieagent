import { useEffect, useRef, useState } from 'react';
import type { Dish, Scene, TwiggyApp } from '../types.ts';
import { img } from './images.ts';

/** A lid takes 760 ms to land, and six of them start 55 ms apart. */
const LIDS_ON = 1050;
/** When the screen changes as well, its sheet goes first and the lids start this much later. */
export const SHEET_FIRST = 160;
/** After this the lids come off anyway, even if a picture is still loading. */
const PATIENCE = 2600;

type Covered = Pick<TwiggyApp['genie'], 'busy' | 'looking'> & { dishes: Dish[] };
/**
 * Keeps the old dishes, with their lids on, until every lid has landed and the new pictures have loaded.
 * Without this, a fast answer would change the food in plain sight.
 */
export function useCovered({ busy, looking }: Pick<Covered, 'busy' | 'looking'>, dishes: Dish[], scene: Scene): Covered {
  const [cover, setCover] = useState<{ words: string; dishes: Dish[]; scene: Scene } | null>(null);
  const since = useRef(0);
  const before = useRef(scene);
  // What is decided here holds for this drawing already. One with the old dishes on the new screen would put them into tins that nobody has covered.
  let now = cover;
  if (looking && !cover) now = { words: busy ?? '', dishes, scene };
  else if (looking && cover && busy && cover.words !== busy) now = { ...cover, words: busy };
  // They asked from another screen, so the old dishes aren't on show. The new ones can come in under their lids at once.
  else if (!looking && cover && cover.scene !== scene) now = { ...cover, dishes, scene };
  if (now !== cover) setCover(now);

  const latest = useRef(dishes);
  useEffect(() => {
    latest.current = dishes;
  });
  useEffect(() => {
    if (looking) {
      if (since.current) return;
      const late = before.current === scene ? 0 : SHEET_FIRST;
      since.current = performance.now() + late;
      // The lids set off with the next picture that the browser draws. On a slow phone that can take a while.
      requestAnimationFrame(() => since.current && (since.current = performance.now() + late));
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
  }, [looking]);
  useEffect(() => {
    before.current = scene;
  }, [scene]);

  return now ? { busy: busy ?? now.words, looking: true, dishes: now.dishes } : { busy, looking, dishes };
}
