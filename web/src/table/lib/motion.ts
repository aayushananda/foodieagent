import type { Paper } from './layout.ts';

/** Movements that a CSS transition can't do alone. Each one shows a change that has already happened, so nothing waits for them. */

export const calm = () => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const TUCKED = 'translate(30px,-25px) rotate(0deg) scale(.985)';
const SHUT = 'translate(0px,0px) rotate(0deg) scale(1.075)';
const lifted = (r: number) => `translate(204px,-206px) rotate(${r}deg) scale(1.2)`;

const turning = new WeakMap<Element, number>();

/**
 * A lid lifts off, tips, and slides in under its own dabba. Or the other way round. It changes sides at the top of the flight.
 * Only transform and opacity are animated, so the browser can run the flight apart from the page's own work. The change of
 * sides is a single style change on a timer, because animating z-index would drag the whole flight back.
 */
export function flyLid(dabba: Element | null, shut: boolean, delay = 0) {
  const lid = dabba?.querySelector<HTMLElement>('.tw-lid');
  const shadow = dabba?.querySelector('.tw-lsh');
  if (!lid || calm()) return;
  const o: KeyframeAnimationOptions = { duration: shut ? 760 : 860, delay, easing: 'linear', fill: 'backwards' };
  const up = 'cubic-bezier(.5,0,.3,1)';
  const down = 'cubic-bezier(.3,0,.2,1)';
  const top = shut ? 0.45 : 0.485;
  window.clearTimeout(turning.get(lid));
  lid.style.zIndex = shut ? '1' : '3';
  turning.set(
    lid,
    window.setTimeout(() => (lid.style.zIndex = ''), delay + (shut ? 760 : 860) * top),
  );
  lid.animate(
    shut
      ? [
          { transform: TUCKED, easing: up },
          { transform: lifted(22), offset: top, easing: down },
          { transform: 'translate(-2px,2px) rotate(-3deg) scale(1.09)', offset: 0.86 },
          { transform: SHUT },
        ]
      : [{ transform: SHUT, easing: up }, { transform: lifted(26), offset: top, easing: down }, { transform: TUCKED }],
    o,
  );
  shadow?.animate(
    shut
      ? [
          { transform: 'translate(30px,-25px)', opacity: 1 },
          { transform: 'translate(262px,-70px)', opacity: 0.6, offset: 0.44 },
          { transform: 'translate(60px,56px)', opacity: 0 },
        ]
      : [
          { transform: 'translate(40px,36px)', opacity: 0 },
          { transform: 'translate(262px,-70px)', opacity: 0.6, offset: 0.48 },
          { transform: 'translate(30px,-25px)', opacity: 1 },
        ],
    o,
  );
}

/** First visit: a dabba is set down on the table, then its lid comes off. */
export function setDown(dabba: Element | null, n: number, open: boolean) {
  const inner = dabba?.querySelector('.tw-in');
  if (!inner || calm()) return;
  inner.animate(
    [{ transform: `translate(${420 + n * 60}px,${340 - n * 30}px) rotate(${50 - n * 14}deg) scale(1.35)` }, { transform: 'none' }],
    {
      duration: 1150,
      delay: 60 + n * 85,
      easing: 'cubic-bezier(.16,1,.3,1)',
      fill: 'backwards',
    },
  );
  if (open) flyLid(dabba, false, 760 + n * 120);
}

/** The next sheet floods out from the point that was pressed. */
export function flood(sheet: Element, x: number, y: number, w: number, h: number, done: () => void): Animation | null {
  if (calm()) {
    done();
    return null;
  }
  const r = Math.hypot(Math.max(x, w - x), Math.max(y, h - y)) + 24;
  const a = sheet.animate([{ clipPath: `circle(0px at ${x}px ${y}px)` }, { clipPath: `circle(${r}px at ${x}px ${y}px)` }], {
    duration: 880,
    easing: 'cubic-bezier(.62,0,.18,1)',
  });
  a.onfinish = done;
  return a;
}

/** The tip of the pencil sits here inside its 326px picture. */
export const pencilAt = ([x, y]: [number, number]) => `translate(${(x - 86.4).toFixed(1)}px,${(y - 30.6).toFixed(1)}px)`;

/**
 * Anything new or changed inside [data-pen] is written from left to right. The pencil follows the lines that matter:
 * quantities, names, amounts, the total, and the sums on the limits card.
 * `seen` is what was already on the paper. Returns what is on it now.
 */
export function write(
  stage: HTMLElement,
  seen: Record<string, string>,
  papers: { bill: Paper; card: Paper },
  fresh: boolean,
): Record<string, string> {
  const now: Record<string, string> = { ...seen };
  const jobs: { node: HTMLElement; key: string; text: string; paper: Paper }[] = [];
  for (const node of stage.querySelectorAll<HTMLElement>('[data-pen]')) {
    const key = node.dataset.pen ?? '';
    const paper = key.startsWith('card-') ? papers.card : papers.bill;
    // several cards share one place, so skip the ones that are put away
    if (!paper.out || node.closest('.tw-fmw.off')) continue;
    const text = node.textContent ?? '';
    now[key] = text;
    if (seen[key] !== text && text) jobs.push({ node, key, text, paper });
  }
  if (calm() || !jobs.length) return now;

  // a long bill is written faster, so nobody waits for the total
  const follows = (key: string) => /-(q|n|a)$|^total$|^card-/.test(key);
  const slow = (text: string) => Math.min(620, Math.max(130, text.length * 34));
  const pace = Math.min(1, 2300 / jobs.reduce((sum, j) => sum + (follows(j.key) ? slow(j.text) + 90 : 0), 1));
  let t = fresh ? 760 : 40;
  let extra = 0;
  const path: { at: number; dur: number; from: [number, number]; to: [number, number] }[] = [];
  for (const { node, key, text, paper } of jobs) {
    const follow = follows(key);
    const dur = slow(text) * (follow ? pace : 1);
    const at = follow ? t : (fresh ? 620 : 40) + 70 * extra++;
    node.animate([{ clipPath: 'inset(-40% 100% -40% -4%)' }, { clipPath: 'inset(-40% -6% -40% -4%)' }], {
      duration: dur,
      delay: at,
      easing: 'linear',
      fill: 'backwards',
    });
    if (!follow) continue;
    path.push({ at, dur, from: onStage(node, paper, 0), to: onStage(node, paper, node.offsetWidth) });
    t += dur + 90 * pace;
  }

  const pencil = stage.querySelector<HTMLElement>('.tw-pcl');
  if (!pencil || !path.length) return now;
  const rest = pencil.style.transform;
  const end = t + 260;
  const keys: Keyframe[] = [{ transform: rest, offset: 0 }];
  for (const p of path) {
    const n = Math.max(3, Math.round(p.dur / 55));
    for (let i = 0; i <= n; i++) {
      const x = p.from[0] + ((p.to[0] - p.from[0]) * i) / n;
      const y = p.from[1] + ((p.to[1] - p.from[1]) * i) / n + (i % 2 ? -5 : 4);
      keys.push({ transform: pencilAt([x, y]), offset: Math.min(0.98, (p.at + (p.dur * i) / n) / end) });
    }
  }
  keys.push({ transform: rest, offset: 1 });
  for (const a of pencil.getAnimations()) if (!(a instanceof CSSTransition)) a.cancel();
  pencil.animate(keys, { duration: end, easing: 'linear' });
  return now;
}

/** A point on a word, in stage pixels, for where the paper will lie. It may still be sliding in, so its real position is no use. */
function onStage(node: HTMLElement, paper: Paper, dx: number): [number, number] {
  let x = dx;
  let y = node.offsetHeight * 0.62;
  for (let n: HTMLElement | null = node; n && !n.matches('.tw-bill, .tw-form'); n = n.offsetParent as HTMLElement | null) {
    x += n.offsetLeft;
    y += n.offsetTop;
  }
  const a = (paper.turn * Math.PI) / 180;
  const [cx, cy] = [paper.w / 2, paper.h / 2];
  const [px, py] = [x * paper.scale - cx, y * paper.scale - cy];
  return [paper.x + cx + px * Math.cos(a) - py * Math.sin(a), paper.y + cy + px * Math.sin(a) + py * Math.cos(a)];
}
