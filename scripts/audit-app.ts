/**
 * What a customer sees, for `audit-answers.ts`: the real server over HTTP, and the page's own state on top of its answers. It takes the
 * folder of the app, so that an older version can be asked the same things.
 */
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type * as Server from '../src/app.ts';
import type { localPool } from '../src/db.ts';
import type { Provider } from '../src/genie/provider.ts';
import type { Limits as PageLimits } from '../web/src/table/types.ts';
import type * as LidWords from '../web/src/table/lib/limits.ts';
import type { heading } from '../web/src/table/lib/words.ts';
import type * as Convert from '../web/src/twiggy/convert.ts';
import type * as Page from '../web/src/twiggy/state.ts';
import type { Limits, Offer, Question, Seat, Shown } from './audit-answers.ts';

const diets = { nonveg: 'any', eggetarian: 'eggetarian', veg: 'vegetarian', jain: 'jain' } as const;
const onPage = (l: Limits, taste: PageLimits['taste'] = null): PageLimits => ({ price: l.price, minutes: l.minutes, taste, diet: diets[l.diet], avoid: l.avoid.map(label => label.replaceAll('_', ' ')) });

/** How the page puts what they want: a taste has a button of its own, and everything else is part of the search. `before` is how the older version put it. */
export type Ask = { taste: PageLimits['taste']; topic: object; before?: object };

export async function openApp(folder = '.') {
  const load = async <T>(path: string) => await import(pathToFileURL(resolve(folder, path)).href) as T;
  const [{ createApp }, { localPool: pool }, { testProvider }, page, lids, convert] = await Promise.all([
    load<typeof Server>('src/app.ts'), load<{ localPool: typeof localPool }>('src/db.ts'), load<{ testProvider: Provider }>('scripts/test-provider.ts'),
    load<typeof Page>('web/src/twiggy/state.ts'), load<typeof LidWords>('web/src/table/lib/limits.ts'), load<typeof Convert>('web/src/twiggy/convert.ts'),
  ]);
  const words = await load<{ heading?: typeof heading }>('web/src/table/lib/words.ts');
  const db = pool('twiggy_test');
  let now = new Date();
  const { app, close } = createApp(db, async () => now, testProvider);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const origin = 'http://127.0.0.1:' + (server.address() as { port: number }).port;
  let cookie = '';
  const request = async (path: string, body?: object, method = body ? 'POST' : 'GET') => {
    const res = await fetch(origin + '/api/' + path, { method, headers: { 'Content-Type': 'application/json', 'X-Twiggy-Web': '1', Origin: origin, Cookie: cookie }, body: body && JSON.stringify(body) });
    if (!res.ok) throw new Error(`${path} answered ${res.status}: ${await res.text()}`);
    return res;
  };
  const read = async <T>(path: string, body?: object) => await (await request(path, body)).json() as T;
  const email = randomUUID() + '@example.test';
  const signup = await request('auth/signup', { email, password: randomUUID(), address: '12 Sample Street', city: 'Pune', diet: 'nonveg', allergens: [], budget: 21_474_836.47 });
  cookie = signup.headers.get('set-cookie')!.split(';')[0]!;
  const { rows: [me] } = await db.query<{ id: string }>('SELECT id FROM principals WHERE email=$1', [email]);

  let state: Page.State;
  /** The page as it was before they asked for anything. */
  let blank: Page.State;
  let saved = '';
  const move = (action: Page.Action) => { state = page.reduce(state, action); };
  const older = !('reasons' in lids);
  const lidOf = (dish: Page.State['basket']['lines'][number]['dish'], limits: PageLimits) => {
    const first = lids.whyNot(dish, limits) as { lid?: [string, string] } | null;
    return first && (first.lid ?? lids.lidOf(lids.reasons(dish, limits))).join(' ').trim();
  };
  function shown(): Shown {
    const six = page.dishesOf(state);
    const limits = page.force(state);
    const { says, offer } = page.speech(state, six);
    const act = offer?.act;
    return {
      seats: six.map((d): Seat => ({ id: d.id, name: d.name, price: d.price, minutes: d.minutes, kitchen: d.kitchen, mark: d.mark, jain: d.jain, spice: d.spice, rating: d.rating, allergens: d.allergens, lid: lidOf(d, limits) })),
      more: next(state.found) !== null, says,
      heading: older || !words.heading ? '' : words.heading(limits, state.topic).map(group => group.map(piece => piece.text).join(' ')).join(', '),
      offer: offer && act ? { label: offer.label, does: act.do === 'loosen' ? act.kind : act.do, ...(act.do === 'loosen' && { to: act.to }), ...(act.do === 'open' && { dish: act.dish }) } satisfies Offer : null,
    };
  }
  type Laid = Parameters<typeof page.foundFrom>[1];
  /** What to send for more dishes. The older version counted them, and now the page says which ones it has. */
  function next(found: Page.Found | null): object | null {
    const { more, next, dishes } = (found ?? {}) as Partial<Page.Found> & { next?: { offset: number } | null };
    return more ? { skip: dishes!.map(d => d.id) } : next ? { offset: next.offset } : null;
  }
  const search = (more: object = {}) => {
    const { limits, topic } = state;
    return read<Laid>('table/search', { limits: convert.limitsTo({ ...limits, minutes: page.force(state).minutes }), topic, ...more });
  };
  /** The same steps as in actions.ts, without the pauses. */
  async function look() {
    const { limits, topic } = state;
    move({ type: 'looking', busy: 'Looking', search: { limits, topic, kitchen: null } });
    const laid = await search();
    move({ type: 'found', found: page.foundFrom(state, laid, { limits, topic, kitchen: null }), topic: laid.topic, checked: laid.checked, you: '', id: randomUUID() });
    return shown();
  }

  return {
    /** Every kitchen goes by this clock. */
    at(time: string) { now = new Date(`2026-12-21T${time}:00+05:30`); },
    /** Saves what stands on their My limits card, and opens the page again. */
    async person({ city, saved: own }: Question) {
      const account = JSON.stringify([city, own.diet, own.avoid, own.price]);
      if (account !== saved) await request('profile', { city, diet: own.diet, allergens: own.avoid, budget: own.price ?? 21_474_836.47 }, 'PATCH');
      saved = account;
      const { allergens, me } = await read<{ allergens: string[]; me: NonNullable<Extract<Page.Action, { type: 'started' }>['me']> }>('table/start');
      const id = convert.cityNamed(city);
      blank = state = page.reduce(page.begin(id), { type: 'started', allergens, me, kept: { minutes: own.minutes, city: id } });
    },
    /** Asks by hand: a taste, a word that Genie has understood before, and the limits on the bar. */
    async look({ asked }: Question, { taste, topic, before }: Ask) {
      state = { ...blank, scene: 'results', limits: onPage(asked, taste), topic: older && before ? before : topic };
      return look();
    },
    /** The same question once more, without anything that the first one has left. */
    again: look,
    /** Types it at the opening, as the first thing in a new conversation. */
    async type(text: string) {
      // Only this account's own. Other tests use the same database.
      for (const table of ['genie_grants', 'conversation_events', 'conversations']) await db.query(`DELETE FROM ${table} WHERE owner=$1`, [me!.id]);
      state = { ...blank, seen: 0, limits: { ...blank.limits, avoid: [] } };
      const res = await request('table/ask', {
        text, seen: state.seen, fresh: true, limits: convert.limitsTo({ ...state.limits, minutes: page.force(state).minutes }), topic: {}, kitchen: null, ...(older ? { shown: [] } : { screenDishIds: [] }),
      });
      const [name, data] = (await res.text()).split('\n\n').filter(block => block.startsWith('event: ')).at(-1)!.split('\n') as [string, string];
      if (name !== 'event: answer') throw new Error(data);
      move({ type: 'asking' });
      move({ type: 'answered', answer: JSON.parse(data.slice(6)), you: text, id: randomUUID(), from: 'opening', about: '' });
      return shown();
    },
    /** Presses the button that raises a limit, and looks again. */
    async loosen(offer: Offer) {
      move({ type: 'loosen', kind: offer.does as 'price' | 'minutes', to: offer.to ?? null });
      return look();
    },
    /** Goes through "More dishes" to the end. Gives back every dish that was on the table, in this order. */
    async all() {
      const { limits, topic } = state;
      let found = state.found!;
      for (let round = 0, more = next(found); more && round < 30; round++, more = next(found)) {
        const after = page.foundFrom(state, await search(more), { limits, topic, kitchen: null });
        found = { ...after, dishes: [...found.dishes, ...after.dishes] };
      }
      return found.dishes.map(d => d.id);
    },
    db,
    async close() {
      server.close();
      await close();
      await db.end();
    },
  };
}
export type App = Awaited<ReturnType<typeof openApp>>;
