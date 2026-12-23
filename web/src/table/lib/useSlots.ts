import { useState } from 'react';
import type { Dish } from '../types.ts';
import type { Role } from './layout.ts';

export interface Wanted {
  dish: Dish | null;
  role: Role;
}
interface Slot extends Wanted {
  /** The change with which it left the table. */
  left: number;
}
const AWAY: Role = { at: 'away', n: 0 };
/** At most six are ever on show. Six more wait off the edge, so a whole new table can come in while the old one leaves. */
export const EMPTY: Slot[] = Array.from({ length: 12 }, () => ({ dish: null, role: AWAY, left: 0 }));
const same = (a: Role, b: Role) => a.at === b.at && a.n === b.n;

/**
 * There are twelve real dabbas and they never leave the page. This decides which dish is in which one.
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

export function assign(prev: Slot[], wanted: Wanted[], wasHidden: boolean): Slot[] {
  const turn = Math.max(...prev.map((p) => p.left)) + 1;
  const next: Slot[] = prev.map((p) => ({ dish: p.dish, role: AWAY, left: p.role.at === 'away' ? p.left : turn }));
  const taken = new Set<number>();
  const put = (w: Wanted, i: number) => {
    if (i < 0) return false;
    next[i] = { ...w, left: turn };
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
  // The one that has been away the longest is out of sight for sure. One that has only just left may still be on its way.
  const rested = () => prev.reduce((best, p, j) => (p.role.at === 'away' && !taken.has(j) && (best < 0 || p.left < prev[best]!.left) ? j : best), -1);
  for (const w of left) if (!put(w, rested())) put(w, free(() => true));
  return next;
}
