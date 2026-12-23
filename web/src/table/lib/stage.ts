import { useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { clamp } from './words.ts';

export interface Stage {
  w: number;
  h: number;
  /** The whole stage is scaled by this, so proportions hold from a 360px phone to a large monitor. */
  u: number;
  /** True for a moment after a resize, when things should jump into place and not glide. */
  still: boolean;
}

export function useStage(box: RefObject<HTMLElement | null>): Stage {
  const [stage, set] = useState<Stage>({ w: 1280, h: 680, u: 1, still: true });
  const timer = useRef(0);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const fit = () => {
      const W = el.clientWidth;
      const H = el.clientHeight;
      if (!W || !H) return;
      const tablet = H > W * 1.12 && W >= 520;
      const u = tablet
        ? clamp(Math.min(W / 440, H / 800), 1, 2.2)
        : W < 720
          ? 1
          : H < 560
            ? Math.max(0.82, H / 560)
            : clamp(Math.min(W / 1360, H / 680), 1, 1.9);
      const w = Math.round(W / u);
      const h = Math.round(H / u);
      set((p) => (p.w === w && p.h === h && p.u === u ? p : { w, h, u, still: true }));
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => set((p) => (p.still ? { ...p, still: false } : p)), 90);
    };
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => {
      watch.disconnect();
      window.clearTimeout(timer.current);
    };
  }, [box]);
  return stage;
}

export const isPhone = (s: { w: number; h: number }) => s.w < 720 && s.h > s.w * 0.9;
