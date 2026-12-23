/**
 * What this browser remembers between visits: the last city, who was here last, and each customer's name and longest wait,
 * because their account has no place for those two. Nothing that was fetched is ever stored.
 */
import type { CityId } from '../table/types.ts';
import { CITIES } from '../table/data/cities.ts';

interface Kept {
  city?: CityId;
  last?: { key: string; name: string };
  people?: Record<string, { name?: string; minutes?: number | null }>;
}
const PLACE = 'twiggy';

export function recall(): Kept {
  try {
    const kept = JSON.parse(localStorage.getItem(PLACE) ?? '{}') as Kept;
    return CITIES.some((c) => c.id === kept.city) ? kept : { ...kept, city: undefined };
  } catch {
    // Some private windows don't allow it. Then every visit is a first visit.
    return {};
  }
}
export function remember(change: Partial<Kept>) {
  try {
    localStorage.setItem(PLACE, JSON.stringify({ ...recall(), ...change }));
  } catch {
    // As above.
  }
}
export function rememberFor(key: string, change: { name?: string; minutes?: number | null }) {
  const { people } = recall();
  remember({ people: { ...people, [key]: { ...people?.[key], ...change } } });
}
