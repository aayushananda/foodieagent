import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Role } from '../web/src/table/lib/layout.ts';
import { assign, EMPTY, type Wanted } from '../web/src/table/lib/useSlots.ts';
import type { Dish } from '../web/src/table/types.ts';

test('food never changes in plain sight, whatever screen they come from', () => {
  // The same walk every time: five thousand screens after each other, with dishes that are sometimes old and sometimes new.
  let seed = 7;
  const upTo = (n: number) => (seed = (seed * 48_271) % 2_147_483_647) % n;
  const dishes = (n: number) => {
    const from = upTo(40);
    return Array.from({ length: n }, (_, i) => ({ id: `D${(from + i * 7) % 40}` }) as Dish);
  };
  const place = (list: Dish[], ...at: Role['at'][]) => list.map((dish, n): Wanted => ({ dish, role: { at: at[n] ?? at.at(-1)!, n } }));
  const screens = [
    () => place(dishes(2), 'hero', 'side'),
    () => place(dishes(1 + upTo(6)), 'grid'),
    () => place(dishes(1), 'close'),
    () => place(dishes(1 + upTo(6)), 'held', 'with', 'with', 'with', 'under'),
    () => place(dishes(1 + upTo(3)), 'packed'),
  ];
  let slots = EMPTY, hidden = false, under = 0;
  for (let i = 0; i < 5000; i++) {
    const wanted: Wanted[] = screens[hidden ? 1 : upTo(screens.length)]!();
    const next = assign(slots, wanted, hidden);
    slots.forEach((old, n) => {
      const now = next[n]!;
      if (old.role.at === 'away' || old.dish!.id === now.dish!.id) return;
      // Only on the results, and only while every lid is on.
      assert.ok(hidden && old.role.at === 'grid' && now.role.at === 'grid' && old.role.n === now.role.n, `screen ${i}, dabba ${n}`);
      under++;
    });
    for (const { dish, role } of wanted)
      assert.equal(next.filter(s => s.dish?.id === dish!.id && s.role.at === role.at && s.role.n === role.n).length, 1, `screen ${i}`);
    assert.equal(next.filter(s => s.role.at !== 'away').length, wanted.length);
    // Tab goes through dishes that have just come in from left to right.
    const fresh = next.flatMap((s, n) => s.role.at === 'grid' && slots[n]!.role.at === 'away' && s.dish!.id !== slots[n]!.dish?.id ? [s.role.n] : []);
    assert.deepEqual(fresh, [...fresh].sort((a, b) => a - b), `screen ${i}`);
    slots = next;
    hidden = wanted[0]!.role.at === 'grid' && !!upTo(2);
  }
  assert.ok(under > 1000);
});
