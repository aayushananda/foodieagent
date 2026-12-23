import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { calm } from './motion.ts';

/** The first is a plain ask. The second is Hinglish on purpose, so people can see it's welcome. */
export const EXAMPLES = {
  wide: ['Something spicy under ₹300', 'Kuch meetha, 200 ke andar'],
  narrow: ['Spicy, under ₹300', 'Meetha, 200 tak'],
} as const;

/**
 * On a first visit the example types itself, and the lids answer it. It runs once, about ten seconds, and any touch stops it.
 * It writes to the placeholder directly, so typing never re-renders the page.
 */
export function useExample(o: {
  on: boolean;
  phone: boolean;
  input: RefObject<HTMLInputElement | null>;
  show: (text: string | null) => void;
}) {
  const timer = useRef(0);
  const now = useRef<0 | 1>(0);
  const live = useRef(false);
  const latest = useRef(o);
  useEffect(() => {
    latest.current = o;
  });
  const text = useCallback((i: 0 | 1) => (latest.current.phone ? EXAMPLES.narrow : EXAMPLES.wide)[i], []);

  const stop = useCallback(() => {
    if (!live.current) return;
    live.current = false;
    window.clearTimeout(timer.current);
    if (latest.current.input.current) latest.current.input.current.placeholder = text(now.current);
    latest.current.show(null);
  }, [text]);

  useEffect(() => {
    if (!o.on || calm()) return;
    live.current = true;
    const later = (f: () => void, ms: number) => (timer.current = window.setTimeout(f, ms));
    const type = (i: 0 | 1, then: () => void) => {
      now.current = i;
      const t = text(i);
      let k = 0;
      const next = () => {
        const n = latest.current.input.current;
        if (!n) return;
        n.placeholder = t.slice(0, ++k);
        later(k < t.length ? next : then, k < t.length ? 46 : 260);
      };
      next();
    };
    const show = (i: 0 | 1) => latest.current.show(EXAMPLES.wide[i]);
    later(() => {
      show(0);
      later(
        () =>
          type(1, () => {
            show(1);
            later(
              () =>
                type(0, () => {
                  live.current = false;
                  latest.current.show(null);
                }),
              3400,
            );
          }),
        3400,
      );
    }, 3000);
    return () => {
      window.clearTimeout(timer.current);
      if (live.current) latest.current.show(null);
      live.current = false;
    };
  }, [o.on, text]);

  return { stop, current: () => text(now.current) };
}
