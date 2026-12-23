import { useState } from 'react';
import type { Dish } from '../types.ts';
import type { Role } from './layout.ts';

export interface Wanted {
  dish: Dish | null;
  role: Role;
}
const AWAY: Role = { at: 'away', n: 0 };
/** At most six are ever on show. Two spares wait off the edge, so a new dish can come in while the old ones leave. */
const EMPTY: Wanted[] = Array.from({ length: 8 }, () => ({ dish: null, role: AWAY }));
const same = (a: Role, b: Role) => a.at === b.at && a.n === b.n;

/**
 * There are eight real dabbas and they never leave the page. This decides which dish is in which one.
 *
 * A dish that is already on the table keeps its dabba, so it glides to its new place, and a new dish comes in from the edge.
 * Results are different: `hidden` means every lid is on, so the food is simply changed underneath and only the lids move.
 */
export function useSlots(wanted: Wanted[], hidden: boolean): Wanted[] {
  const key = `${hidden}|${wanted.map((w) => `${w.dish?.id ?? '-'}@${w.role.at}${w.role.n}`).join('|')}`;
  const [table, setTable] = useState(() => ({ key, hidden, slots: assign(EMPTY, wanted, false) }));
  if (table.key !== key) setTable({ key, hidden, slots: assign(table.slots, wanted, table.hidden) });
  // prices and times can change while the dish stays put, so always hand back the newest copy
  return table.slots.map((s) => wanted.find((w) => w.dish && w.dish.id === s.dish?.id && same(w.role, s.role)) ?? s);
}

function assign(prev: Wanted[], wanted: Wanted[], wasHidden: boolean): Wanted[] {
  const next: Wanted[] = prev.map((p) => ({ dish: p.dish, role: AWAY }));
  const taken = new Set<number>();
  const put = (w: Wanted, i: number) => {
    if (i < 0) return false;
    next[i] = w;
    taken.add(i);
    return true;
  };
  const free = (test: (p: Wanted) => boolean) => prev.findIndex((p, j) => !taken.has(j) && test(p));
  const inPlace = (w: Wanted) => (w.role.at === 'grid' ? free((p) => same(p.role, w.role)) : -1);

  let left = wanted.slice(0, 6);
  if (wasHidden) left = left.filter((w) => !put(w, inPlace(w)));
  left = left.filter(
    (w) =>
      !w.dish ||
      !put(
        w,
        free((p) => p.dish?.id === w.dish?.id),
      ),
  );
  for (const w of left)
    if (
      !put(
        w,
        free((p) => p.role.at === 'away'),
      )
    )
      put(
        w,
        free(() => true),
      );
  return next;
}
