import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

/**
 * Leaves a part exactly as it was while nobody can see it. Dragging a slider then only redraws what is on the screen,
 * not the bill, the cards, the cities and four other sheets.
 */
export const Rest = memo(
  function Rest({ children }: { on: boolean; children: ReactNode }) {
    return children;
  },
  (was, now) => !was.on && !now.on,
);

/** One function for the life of the component that always runs the newest version. It lets memo() do its work. */
export function useStable<A extends unknown[], R>(f: (...a: A) => R): (...a: A) => R {
  const newest = useRef(f);
  useLayoutEffect(() => {
    newest.current = f;
  });
  return useCallback((...a: A) => newest.current(...a), []);
}

/**
 * Counts quiet moments after the first view is up, from 0 to `parts`. Everything that isn't needed for the first view waits for
 * its turn: four sheets, the paper, the pencil, the tiffin, the cities, and the typefaces and pictures that only they use.
 * One part per moment, so none of them makes a press wait. The second value brings them all in at once.
 */
export function useWarm(parts: number): [number, () => void] {
  const [warm, setWarm] = useState(0);
  useEffect(() => {
    if (warm >= parts) return;
    const next = () => setWarm((n) => Math.min(parts, n + 1));
    const idle = window.requestIdleCallback as typeof window.requestIdleCallback | undefined;
    let handle = 0;
    const timer = window.setTimeout(() => (idle ? (handle = idle(next, { timeout: 1500 })) : next()), warm ? 120 : 1500);
    return () => {
      window.clearTimeout(timer);
      if (handle) window.cancelIdleCallback(handle);
    };
  }, [warm, parts]);
  return [warm, useCallback(() => setWarm(parts), [parts])];
}
