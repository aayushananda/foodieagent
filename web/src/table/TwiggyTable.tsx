import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import type { Limits, Scene, TwiggyApp } from './types.ts';
import { cityOf } from './data/cities.ts';
import { TABLE } from './data/pictures.ts';
import { fetchLost, img, preload } from './lib/images.ts';
import { layout, ownLine } from './lib/layout.ts';
import { lidOf, NONE, onlyNow, reasons as reasonsFor, together } from './lib/limits.ts';
import { calm, flood, flyLid, pencilAt, setDown, write } from './lib/motion.ts';
import { Rest, useStable, useWarm } from './lib/rest.tsx';
import { isPhone, useStage } from './lib/stage.ts';
import { useBack } from './lib/useBack.ts';
import { SHEET_FIRST, useCovered } from './lib/useCovered.ts';
import { EXAMPLES, useExample } from './lib/useExample.ts';
import { useLast } from './lib/useLast.ts';
import { useSlots, type Wanted } from './lib/useSlots.ts';
import { clamp, heading, oneLine, pieces, shortName } from './lib/words.ts';
import { AskSlip, ideasFor } from './parts/AskSlip.tsx';
import { Beside } from './parts/Beside.tsx';
import { BillPaper } from './parts/BillPaper.tsx';
import { AccountCard, accountCardHeight, LimitsCard, limitsCardHeight } from './parts/Cards.tsx';
import { Dabba } from './parts/Dabba.tsx';
import { DishPage, longLines, nameLines, splitName } from './parts/DishPage.tsx';
import { Header } from './parts/Header.tsx';
import { InkFilters } from './parts/Ink.tsx';
import { newsOf, soFar } from './parts/news.ts';
import { Opening } from './parts/Opening.tsx';
import { Cities, PaperNote } from './parts/Panels.tsx';
import { Results } from './parts/Results.tsx';
import { Tiffin, Tracking } from './parts/Tracking.tsx';
import { useLimitsEdit } from './parts/useLimitsEdit.ts';

type Panel = 'genie' | 'cities' | 'limits' | 'account' | null;
type Point = [number, number];
/** Quiet moments it takes until everything is on the page. */
const PARTS = 4;

interface Props {
  app: TwiggyApp;
  /** Lets the browser's Back button step through the screens. Turn it off if the site's own router does this. */
  back?: boolean;
}

/**
 * The whole interface. One table, seen from above in the sun, that is never taken away: the dabbas, the bill and the tiffin
 * are built once and only moved, while coloured sheets change underneath them.
 *
 * `app` holds everything real. This component only keeps what is about the screen: which panel is open, half-typed words,
 * the quantity being chosen, and where the person last pressed.
 */
export function TwiggyTable({ app: live, back = true }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const stage = useStage(root);
  const phone = isPhone(stage);
  const { scene } = live;

  // a screen that is being covered keeps its words, and food only changes under a lid
  const { dishes, ...cover } = useCovered(live.genie, live.dishes, scene);
  const dish = useLast(live.dish, !!live.dish);
  const order = useLast(live.order, !!live.order);
  const app: TwiggyApp = { ...live, dish, order, dishes, genie: { ...live.genie, ...cover } };
  const newest = useRef(live);
  useEffect(() => {
    newest.current = live;
  });

  const [panel, setPanel] = useState<Panel>(null);
  const [draft, setDraft] = useState<Limits>(NONE);
  const [text, setText] = useState('');
  const [guess, setGuess] = useState<Partial<Limits>>({});
  const [count, setCount] = useState({ id: '', n: 1 });
  const [billOut, setBillOut] = useState(false);
  const [citiesNear, setCitiesNear] = useState(false);

  // ---- sheets: the new one floods over the old one
  const look = `${scene}/${scene === 'dish' ? (dish?.id ?? '') : scene === 'opening' ? app.city : ''}`;
  const colour =
    scene === 'opening'
      ? cityOf(app.city).colour
      : scene === 'dish' && dish
        ? TABLE[dish.picture]
        : scene === 'tracking'
          ? '#ffc02e'
          : '#fff';
  const [trail, setTrail] = useState<{ look: string; scene: Scene; colour: string; was: Scene | null; floor: string }>({
    look,
    scene,
    colour,
    was: null,
    floor: '#fff',
  });
  if (trail.look !== look) {
    setTrail({ look, scene, colour, was: trail.scene === scene ? null : trail.scene, floor: trail.colour });
    if (trail.scene !== scene) {
      setPanel(null);
      setBillOut(false);
    }
  }
  const sheet = (s: Scene) => `tw-sheet ${scene === s ? 'now' : trail.was === s ? 'was' : ''}`;

  // ---- panels
  const opener = useRef<Element | null>(null);
  const [warm, warmUp] = useWarm(PARTS);
  const show = (p: Exclude<Panel, null>) => {
    if (!panel) opener.current = document.activeElement;
    if (warm === PARTS) return setPanel(p);
    // it isn't on the page yet, so put it there first and let it slide in on the next frame
    warmUp();
    requestAnimationFrame(() => requestAnimationFrame(() => setPanel(p)));
  };
  /** Parts that aren't needed for the first view join the page one at a time, in quiet moments. After that they rest while hidden. */
  const part = (seen: boolean, turn: number, children: ReactNode) =>
    seen || warm >= turn ? <Rest on={seen || stage.still}>{children}</Rest> : null;
  const seen = (s: Scene) => scene === s || trail.was === s;
  const giveBack = useRef(false);
  const close = () => {
    pending.current = null;
    if (panel === 'account') live.account.dismiss?.();
    giveBack.current = true;
    setPanel(null);
  };
  // focus moves into a panel when it opens, and back to the button that opened it when it is closed
  useEffect(() => {
    if (panel) {
      const paper = box.current?.querySelector<HTMLElement>(`[data-panel="${panel}"]`);
      // on a laptop the line is ready to write on; on a phone that would bring the keyboard up over the boxes
      ((phone ? null : paper?.querySelector<HTMLElement>('[data-first]')) ?? paper)?.focus({ preventScroll: true });
    } else if (giveBack.current && opener.current instanceof HTMLElement) opener.current.focus({ preventScroll: true });
    giveBack.current = false;
  }, [panel]);
  const quiet = panel !== null;
  const card = panel === 'limits' || panel === 'account' || panel === 'genie' ? panel : null;

  // ---- Genie's newest answer. A question that this page has no room for opens the slip, where its answers are buttons too.
  // Food, a changed order or a question about cancelling is on the page itself, so the slip makes way for it.
  const [turn] = live.genie.turns;
  const onTable = live.dishes.map((d) => d.id).join();
  const onBill = live.bill.lines.map((l) => `${l.qty} ${l.dish.id}`).join();
  const answered = useRef({ turn: turn?.id, onTable, onBill, sure: live.sure });
  useEffect(() => {
    const was = answered.current;
    answered.current = { turn: turn?.id, onTable, onBill, sure: live.sure };
    if (was.turn === turn?.id) return;
    if (turn?.asks && (scene !== 'results' || (onTable && !oneLine(turn.asks, phone)))) show('genie');
    else if (panel === 'genie' && (!turn || (scene === 'results' && was.onTable !== onTable) || (scene === 'bill' && was.onBill !== onBill) || (live.sure && was.sure !== live.sure))) close();
  }, [turn?.id]);

  // ---- signing in, only when it is needed. What they wanted happens right after.
  const pending = useRef<((app: TwiggyApp) => void) | null>(null);
  const openAccount = () => show('account');
  const need = (then: (app: TwiggyApp) => void) => {
    if (live.person) return then(live);
    pending.current = then;
    openAccount();
  };
  const signedIn = !!live.person;
  const wasIn = useRef(signedIn);
  useEffect(() => {
    if (wasIn.current === signedIn) return;
    wasIn.current = signedIn;
    const then = pending.current;
    pending.current = null;
    setPanel(null);
    if (signedIn) then?.(newest.current);
  }, [signedIn]);
  // the server signed them out in the middle of something. This has to come after the effect above, which closes every panel
  const { needed } = live.account;
  useEffect(() => {
    if (needed) (panel === 'genie' ? askGenie : openAccount)();
  }, [needed]);
  const openLimits = () =>
    need((a) => {
      setDraft(a.mine);
      show('limits');
    });

  // ---- asking
  const [firstVisit] = useState(scene === 'opening');
  const example = useExample({ on: firstVisit && scene === 'opening', phone, input, show: (t) => setGuess(t ? live.guess(t) : {}) });
  const typing = useRef(0);
  const type = (t: string) => {
    example.stop();
    setText(t);
    window.clearTimeout(typing.current);
    if (scene === 'opening') typing.current = window.setTimeout(() => setGuess(newest.current.guess(t)), 420);
  };
  const ask = (words?: string) => {
    const q = (words ?? text).trim() || (scene === 'opening' ? example.current() : '');
    if (!q) return;
    example.stop();
    window.clearTimeout(typing.current);
    need((a) => {
      setText('');
      setGuess({});
      a.ask(q);
    });
  };

  // ---- the slip for asking Genie. It is about whatever is open, and keeps its words while it slides away.
  const [slipHeight, setSlipHeight] = useState(540);
  const subject = scene === 'dish' ? (dish?.id ?? '') : scene === 'bill' || scene === 'tracking' ? scene : '';
  const said = live.genie.turns.find((t) => !subject || t.about === subject) ?? null;
  const { offer } = live.genie;
  const slip = useLast(
    {
      subject,
      about:
        scene === 'dish' && dish
          ? `About ${splitName(dish.name).title}.`
          : scene === 'bill'
            ? 'About your order.'
            : scene === 'tracking'
              ? `About order ${order?.code ?? ''}.`
              : 'How Genie chose these.',
      hello:
        scene === 'dish'
          ? "I read the kitchen's label before I answer."
          : scene === 'bill'
            ? 'I can change your order, or answer about it.'
            : scene === 'tracking'
              ? 'Ask me anything about this order.'
              : 'Ask me for anything on the menu.',
      ideas: scene === 'dish' && dish ? ideasFor(dish) : [],
      news: scene === 'tracking' && order ? soFar(order) : [],
      turn: said,
      // only the newest question of Genie's still waits for an answer
      asks: (said === turn && said?.asks) || [],
      // the offer belongs to the dishes on the table, so it has no place on a dish or a bill
      offers: subject || !offer ? [] : [offer.opens ? { ...offer, run: openLimits } : offer],
    },
    panel === 'genie',
  );
  // Also when the server signs them out while the slip is open. It opens again after that.
  const askGenie = () => need(() => show('genie'));
  const high = useLast(card === 'genie', !!card);

  // ---- which dish stands where
  const edit = useLimitsEdit(app, stage.u, openLimits);
  const inForce = { ...together(panel === 'limits' ? draft : app.mine, scene === 'opening' ? { ...NONE, ...guess } : app.limits), ...app.next };
  const { looking } = app.genie;
  const wanted: Wanted[] = [];
  if (scene === 'opening')
    wanted.push({ dish: app.dishes[0] ?? null, role: { at: 'hero', n: 0 } }, { dish: app.dishes[1] ?? null, role: { at: 'side', n: 1 } });
  if (scene === 'results')
    for (let n = 0; n < (looking ? 6 : Math.min(6, app.dishes.length)); n++)
      wanted.push({ dish: app.dishes[n] ?? null, role: { at: 'grid', n } });
  if (scene === 'dish') wanted.push({ dish, role: { at: 'close', n: 0 } });
  if (scene === 'bill') {
    const [last, ...rest] = app.bill.lines.map((l) => l.dish).reverse();
    if (last) wanted.push({ dish: last, role: { at: 'held', n: 0 } });
    if (!phone) app.goesWith.slice(0, 3).forEach((d, n) => wanted.push({ dish: d, role: { at: 'with', n } }));
    rest.slice(0, 2).forEach((d, n) => wanted.push({ dish: d, role: { at: 'under', n } }));
  }
  if (scene === 'tracking') order?.lines.slice(0, 3).forEach((l, n) => wanted.push({ dish: l.dish, role: { at: 'packed', n } }));
  const slots = useSlots(wanted, looking);
  const reasons = slots.map((s) => (s.dish && /hero|side|grid|away/.test(s.role.at) ? reasonsFor(s.dish, inForce) : []));
  const lids = slots.map(
    (s, i) =>
      !s.dish || !!reasons[i]!.length || (looking && /hero|side|grid|away/.test(s.role.at)) || (s.role.at === 'packed' && (order?.stage ?? 0) < 4),
  );

  // ---- the paper keeps its words while it slides away
  const bill = useLast(
    scene === 'tracking' && order
      ? { open: false, date: order.placedOn, city: order.city ?? app.city, bill: { ...order, state: 'placed' as const } }
      : { open: true, date: new Date(), city: app.city, bill: app.bill },
    scene === 'bill' || (scene === 'tracking' && !!order),
  );

  // ---- where everything sits
  const now = onlyNow(app.limits, app.mine);
  const cardHeight = useLast(
    card === 'genie' ? slipHeight : card === 'account' ? accountCardHeight(app.person ? 2 : app.account.fields.length) : limitsCardHeight(app.allergens.length, now),
    !!card,
  );
  const name = dish ? nameLines(splitName(dish.name).title) : [''];
  const onGrid = wanted.filter((w) => w.role.at === 'grid');
  // in a narrow window, a name of fewer letters takes two lines
  const letters = phone ? (stage.w < 384 ? 13 : 14) : Math.min(21, ((stage.w - 66) / clamp(onGrid.length, 4, 6) - 10) / 9);
  const at = layout({
    w: stage.w,
    h: stage.h,
    scene,
    words: pieces(heading(inForce, app.wish, app.kitchen)),
    addLink: edit.canAdd,
    chips: edit.slider ? [] : edit.choices.map((c) => c.label),
    shut: onGrid.map((_, n) => lids[slots.findIndex((s) => s.role.at === 'grid' && s.role.n === n)] ?? true),
    long: onGrid.map((w) => shortName(w.dish?.name ?? '').length > letters),
    title: name.length,
    longest: Math.max(1, ...name.map((l) => l.length)),
    clash: !!app.clash && !app.shut,
    extra: dish ? longLines(dish, phone) + (app.shut && phone ? 1 : 0) : 0,
    reply: app.genie.busy ?? app.genie.says,
    stage: order?.stage ?? 0,
    news: order ? newsOf(order) : '',
    billLines: bill.bill.lines.length,
    billTwo: ownLine(
      bill.bill.lines.flatMap((l) => l.dish.allergens).filter((a, i, all) => all.indexOf(a) === i),
      inForce.price != null,
    ),
    billOut,
    longWith: app.goesWith.slice(0, 3).some((d) => shortName(d.name).length > 21),
    card: { height: cardHeight, out: !!card, high, list: card === 'limits' && now.length > 0 },
  });

  // ---- where the person last pressed, so the next sheet can start from there
  const press = useRef<Point | null>(null);
  const toStage = (x: number, y: number): Point => {
    const r = box.current!.getBoundingClientRect();
    return [(x - r.left) / stage.u, (y - r.top) / stage.u];
  };
  const pressed = (): Point => {
    if (press.current) return press.current;
    const a = document.activeElement;
    if (!a || a === box.current || !box.current?.contains(a)) return [stage.w * 0.6, stage.h * 0.5];
    const b = a.getBoundingClientRect();
    return toStage(b.left + b.width / 2, b.top + b.height / 2);
  };
  const onDown = (e: PointerEvent) => {
    example.stop();
    press.current = toStage(e.clientX, e.clientY);
  };
  const onKey = (e: KeyboardEvent) => {
    example.stop();
    press.current = null;
    if (e.key === 'Escape' && panel) close();
  };

  const flooding = useRef<Animation | null>(null);
  const shown = useRef(look);
  useLayoutEffect(() => {
    const before = shown.current;
    if (before === look) return;
    shown.current = look;
    const now = box.current?.querySelector<HTMLElement>('.tw-sheet.now');
    if (!now) return;
    const [x, y] = pressed();
    if (!before.startsWith(`${scene}/`)) {
      const h = now.querySelector<HTMLElement>('h1, h2');
      if (h) {
        h.tabIndex = -1;
        h.focus({ preventScroll: true });
      }
    }
    flooding.current?.cancel();
    flooding.current = flood(now, x, y, stage.w, stage.h, () => {
      flooding.current = null;
      setTrail((t) => ({ ...t, was: null }));
    });
  });

  // ---- lids fly one after another
  const lidsNow = lids.map(Number).join('');
  const before = useRef({ lids: lidsNow, scene });
  useLayoutEffect(() => {
    const b = before.current;
    before.current = { lids: lidsNow, scene };
    if (b.lids === lidsNow || stage.still) return;
    const wait = b.scene === scene ? 0 : SHEET_FIRST;
    const flying = slots
      .map((s, i) => ({ i, n: s.role.n, away: s.role.at === 'away' }))
      .filter(({ i }) => b.lids[i] !== lidsNow[i])
      .sort((p, q) => p.n - q.n);
    // Those on their way out don't hold up the ones on show, whose food changes as soon as they should have landed.
    for (const away of [false, true])
      flying.filter((f) => f.away === away).forEach(({ i }, k) => flyLid(dabba(i), lids[i]!, wait + 55 * k));
  });
  const dabba = (i: number) => box.current?.querySelector(`[data-slot="${i}"]`) ?? null;

  // ---- the first time, the dabbas are set down on the table
  const entered = useRef(false);
  useLayoutEffect(() => {
    if (entered.current) return;
    entered.current = true;
    if (scene !== 'opening') return;
    slots.forEach((s, i) => {
      if (s.role.at !== 'away') setDown(dabba(i), s.role.at === 'hero' ? 1 : 4, !lids[i]);
    });
  });

  // ---- pencil
  const ink = useRef<{ words: Record<string, string>; bill: boolean; card: boolean; number: string }>({
    words: {},
    bill: false,
    card: false,
    number: '',
  });
  useLayoutEffect(() => {
    if (stage.still || !box.current) return;
    const i = ink.current;
    if (scene === 'bill' && app.bill.state !== 'placed' && i.number !== app.bill.number) {
      i.number = app.bill.number;
      i.words = Object.fromEntries(Object.entries(i.words).filter(([k]) => k.startsWith('card-')));
    }
    const fresh = (at.bill.out && !i.bill) || (at.card.out && !i.card);
    i.bill = at.bill.out;
    i.card = at.card.out;
    if (at.bill.out || at.card.out) i.words = write(box.current, i.words, { bill: at.bill, card: at.card }, fresh);
  });

  // ---- once the server has confirmed the order, the stamp comes down, and then tracking opens
  const placed = scene === 'bill' && live.bill.state === 'placed';
  useEffect(() => {
    if (!placed) return;
    const t = window.setTimeout(() => newest.current.go('tracking'), calm() ? 600 : 980);
    return () => window.clearTimeout(t);
  }, [placed]);

  // Back can't return to a bill that has been placed, or to a dish or an order that is gone
  useBack(back, scene, !!panel, close, live.go, (to) => {
    const { dish: d, bill: b, order: o } = newest.current;
    return { opening: true, results: true, dish: !!d, bill: b.lines.length > 0 && b.state !== 'placed', tracking: !!o }[to];
  });

  useEffect(fetchLost, []);
  const pictures = app.dishes.map((d) => d.picture).join();
  useEffect(() => {
    if (pictures) preload(pictures.split(',').map((p) => `${p}-s`));
  }, [pictures]);

  const openSlot = useStable((i: number) => {
    const slot = slots[i];
    const id = slot?.dish?.id;
    if (id && slot.role.at !== 'close') need((a) => a.openDish(id));
  });
  // paint on a lid must not flash in the wrong typeface the first time one says something
  useEffect(() => {
    if (warm) void document.fonts?.load('40px "Yatra One"', 'Not over ₹300');
  }, [warm]);

  const city = cityOf(app.city);
  const onTrack = scene === 'tracking';
  const cls = ['tw', stage.still && 'tw-still', card && 'tw-fo', onTrack && billOut && 'tw-bo'].filter(Boolean).join(' ');
  return (
    <div className="tw-root" ref={root}>
      <div
        className={cls}
        ref={box}
        data-ph={phone ? '1' : '0'}
        onPointerDownCapture={onDown}
        onKeyDownCapture={onKey}
        style={{ background: trail.floor, width: stage.w, height: stage.h, transform: `scale(${stage.u})` }}
      >
        <Header
          app={app}
          phone={phone}
          narrow={stage.w < 384}
          quiet={quiet}
          onHome={() => {
            setText('');
            app.go('opening');
          }}
          onLimits={openLimits}
          onCities={() => {
            setCitiesNear(true);
            show('cities');
          }}
          onCitiesSoon={() => setCitiesNear(true)}
          onPerson={openAccount}
        />

        <div inert={quiet}>
          <Rest on={seen('opening') || stage.still}>
            <Opening
              className={sheet('opening')}
              city={city}
              at={at}
              w={stage.w}
              h={stage.h}
              input={input}
              text={text}
              placeholder={(phone ? EXAMPLES.narrow : EXAMPLES.wide)[0]}
              onType={type}
              onAsk={() => ask()}
              onEverything={() => ask('Show everything')}
              cap={app.mine.price}
              onCap={openLimits}
            />
          </Rest>
          {part(
            seen('results'),
            1,
            <Results
              className={sheet('results')}
              app={app}
              at={at}
              w={stage.w}
              edit={edit}
              text={text}
              onType={type}
              onAsk={() => ask()}
              onGenie={askGenie}
              onLimits={openLimits}
              onEverything={() => ask('Show everything')}
            />,
          )}
          {part(
            seen('dish'),
            1,
            <DishPage
              className={sheet('dish')}
              app={app}
              at={at}
              qty={count.id === dish?.id ? count.n : 1}
              onQty={(n) => setCount({ id: dish?.id ?? '', n })}
              onLimits={openLimits}
              onNext={() => {
                press.current = [stage.w, stage.h * 0.8];
                app.nextDish();
              }}
              onGenie={askGenie}
            />,
          )}
          {part(seen('bill'), 1, <Beside className={sheet('bill')} app={app} at={at} onGenie={askGenie} />)}
          {part(
            seen('tracking'),
            1,
            <Tracking
              className={sheet('tracking')}
              app={app}
              at={at}
              w={stage.w}
              h={stage.h}
              billOut={billOut}
              onBill={() => setBillOut(!billOut)}
              onGenie={askGenie}
            />,
          )}

          <div className="tw-objs">
            <ul>
              {slots.map((s, i) => {
                const spot = at.spot(s.role, i);
                const [word, small] = looking ? ['', ''] : lidOf(reasons[i]!);
                return (
                  <Dabba
                    key={i}
                    slot={i}
                    dish={s.dish}
                    x={spot.x}
                    y={spot.y}
                    d={spot.d}
                    turn={spot.turn}
                    z={spot.z}
                    labelX={spot.label?.x ?? null}
                    labelY={spot.label?.y ?? null}
                    shut={lids[i]!}
                    word={word}
                    small={small}
                    left={s.role.at === 'held' && !phone}
                    delay={onTrack && order?.stage === 0 ? '120ms' : `${s.role.n * 38}ms`}
                    big={s.role.at === 'close' || s.role.at === 'hero'}
                    hush={looking && s.role.at === 'grid'}
                    reachable={/hero|side|grid|held|with/.test(s.role.at)}
                    place={s.role.at === 'away' ? -1 : s.role.n}
                    why={scene === 'results' ? reasons[i]!.map((r) => r.text).join('. ') : ''}
                    nameWidth={s.role.at === 'grid' ? at.nameWidth : 190}
                    smallName={at.small}
                    onOpen={openSlot}
                  />
                );
              })}
            </ul>
            {part(seen('tracking'), 2, <Tiffin at={at} order={order} on={onTrack} />)}
          </div>
          <InkFilters />
          {part(
            at.bill.out,
            2,
            <BillPaper
              at={at.bill}
              city={cityOf(bill.city).name}
              name={app.person ? `${app.person.name}, at ${app.person.place}` : ''}
              date={bill.date}
              bill={bill.bill}
              open={bill.open}
              limits={inForce}
              cap={app.mine.price}
              onQty={app.setQty}
              onPlace={app.place}
              onRecheck={app.recheck}
              onRaise={(to) => app.loosen('price', to)}
              onPerson={openAccount}
            />,
          )}
        </div>

        {part(
          card === 'limits',
          3,
          <LimitsCard
            at={card === 'limits' ? at.card : at.cardAway}
            allergens={app.allergens}
            draft={draft}
            now={now}
            onChange={setDraft}
            onForget={app.setLimit}
            onSave={() => {
              app.saveMine(draft);
              close();
            }}
            onClose={close}
          />,
        )}
        {part(card === 'account', 3, <AccountCard at={card === 'account' ? at.card : at.cardAway} app={app} onClose={close} />)}
        {part(
          card === 'genie',
          3,
          <AskSlip
            at={card === 'genie' ? at.card : at.cardAway}
            {...slip}
            busy={live.genie.busy}
            height={slipHeight}
            onHeight={setSlipHeight}
            onAsk={(q) => live.ask(q)}
            onClose={close}
          />,
        )}
        <div className={`tw-pcl ${card ? 'up' : ''}`} aria-hidden="true" style={{ transform: pencilAt(at.pencil) }}>
          {(warm > 1 || at.bill.out || card) && (
            <>
              <img src={img('pencil-sh')} alt="" fetchPriority="low" decoding="async" />
              <img src={img('pencil')} alt="" fetchPriority="low" decoding="async" />
            </>
          )}
        </div>

        {part(
          panel === 'cities' || citiesNear,
          4,
          <Cities
            open={panel === 'cities'}
            near={citiesNear}
            onClose={close}
            onPick={(id) => {
              press.current = [stage.w - 200, 30];
              setText('');
              app.chooseCity(id);
              setPanel(null);
            }}
          />,
        )}
        <PaperNote note={app.note} onClose={app.closeNote} />
      </div>
    </div>
  );
}
