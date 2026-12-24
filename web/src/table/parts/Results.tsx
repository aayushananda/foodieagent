import { useRef, type FormEvent, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import type { LimitsEdit } from './useLimitsEdit.ts';
import type { TwiggyApp } from '../types.ts';
import type { Layout } from '../lib/layout.ts';
import { begins, clamp, dietWord, px, rupees, upTo } from '../lib/words.ts';
import { filled } from './Ink.tsx';

interface Props {
  className: string;
  app: TwiggyApp;
  at: Layout;
  w: number;
  edit: LimitsEdit;
  text: string;
  onType: (text: string) => void;
  onAsk: () => void;
  onGenie: () => void;
  onLimits: () => void;
  onEverything: () => void;
}

/** The ask is one sentence. Every limit in it is a word you can press, and the sums can be dragged. */
export function Results({ className, app, at, w, edit, text, onType, onAsk, onGenie, onLimits, onEverything }: Props) {
  const { results: r, phone } = at;
  const { limits: l } = edit;
  const parts: ReactNode[] = [
    <span key="taste">
      {begins(l, app).map(({ word, is }, i) => (
        <span key={word}>
          {i > 0 && ' '}
          {is ? (
            <Word on={edit.on === is} onPress={() => edit.open(is)}>
              {word}
            </Word>
          ) : (
            word
          )}
        </span>
      ))}
      {app.kitchen && (
        <>
          {' from '}
          <Word on={edit.on === 'kitchen'} onPress={() => edit.open('kitchen')}>
            {app.kitchen}
          </Word>
        </>
      )}
    </span>,
  ];
  if (l.diet !== 'any')
    parts.push(
      <Word key="diet" on={edit.on === 'diet'} onPress={() => edit.open('diet')}>
        {dietWord(l)}
      </Word>,
    );
  if (l.price != null)
    parts.push(
      <span key="price">
        {upTo(l.price)[0]}{' '}
        <Sum kind="price" edit={edit}>
          {upTo(l.price)[1]}
        </Sum>
      </span>,
    );
  if (l.minutes != null)
    parts.push(
      <span key="minutes">
        within{' '}
        <Sum kind="minutes" edit={edit}>
          {l.minutes} min
        </Sum>
      </span>,
    );
  if (l.avoid.length)
    parts.push(
      <span key="avoid">
        no{' '}
        <Word on={edit.on === 'avoid'} onPress={() => edit.open('avoid')}>
          {l.avoid.join(' or ')}
        </Word>
      </span>,
    );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onAsk();
  };
  const { busy, looking } = app.genie;
  const offer = busy ? null : app.genie.offer;
  const more = busy ? null : app.more;
  const restart = busy ? null : app.restart;
  // an answer in words only, such as a question back, stands where the food would
  const alone = !looking && !app.dishes.length;
  const long = !busy && !alone && app.genie.says.length > (phone ? 105 : 160);
  return (
    <section className={className} aria-label="Dishes" aria-busy={looking} style={{ background: '#fff' }}>
      <h2 className="tw-say" style={{ top: px(r.say), fontSize: px(r.saySize) }}>
        {parts.map((p, i) => (i ? [', ', p] : p))}
        {edit.canAdd && (
          <button type="button" className="tw-ln tw-add" onClick={() => edit.open('add')}>
            Add a limit
          </button>
        )}
      </h2>

      {edit.slider ? (
        <Ruler
          at={px(r.ruler)}
          edit={edit}
          w={w}
          phone={phone}
          dishes={app.dishes.map((d) => (edit.slider === 'price' ? d.price : d.minutes))}
        />
      ) : (
        <div className={`tw-opts ${r.tight ? 'tight' : ''}`} style={{ top: px(r.ruler) }}>
          {edit.choices.map((c) => (
            <button key={c.label} type="button" className={`tw-op ${c.on ? 'on' : ''}`} aria-pressed={c.on} onClick={c.pick}>
              {c.label}
            </button>
          ))}
        </div>
      )}

      <div
        className={`tw-gen ${alone ? 'alone' : ''}`}
        style={{ top: px(alone ? r.alone : r.genie), width: px(alone ? r.aloneWidth : r.genieWidth) }}
      >
        <p className={`tw-sayp ${long ? 'long' : ''}`} aria-live="polite">
          {busy ? <Waiting words={busy} /> : app.genie.says}
        </p>
        <div className="tw-lnk">
          {offer && (
            <button type="button" className="tw-ln" onClick={offer.opens ? onLimits : offer.run}>
              {offer.label}
            </button>
          )}
          {more && (
            <button type="button" className="tw-ln" onClick={more}>
              More dishes
            </button>
          )}
          {restart && (
            <button type="button" className="tw-ln" onClick={restart}>
              Back to the first six
            </button>
          )}
          {alone ? (
            <button type="button" className="tw-ln" onClick={onEverything}>
              Show everything
            </button>
          ) : (
            <button type="button" className="tw-ln" onClick={onGenie}>
              {phone && offer && more ? 'Steps' : long ? 'Read it all' : 'How Genie checked'}
            </button>
          )}
        </div>
      </div>

      <form className="tw-bar" onSubmit={submit} style={{ top: px(r.bar), left: px(r.barLeft) }}>
        <div className="tw-fld">
          <label className="tw-x" htmlFor="tw-q2">
            Ask Genie for a change
          </label>
          <input
            id="tw-q2"
            type="text"
            autoComplete="off"
            enterKeyHint="go"
            placeholder={phone ? 'Change anything' : 'Ask for a change'}
            value={text}
            onChange={(e) => onType(e.target.value)}
          />
        </div>
        <button type="submit" className="tw-go">
          Ask
        </button>
      </form>
    </section>
  );
}

export function Waiting({ words }: { words: string }) {
  return (
    <span className="tw-wait">
      {words}
      <i aria-hidden="true" />
      <i aria-hidden="true" />
      <i aria-hidden="true" />
    </span>
  );
}

function Word({ on, onPress, children }: { on: boolean; onPress: () => void; children: ReactNode }) {
  return (
    <button type="button" className={`tw-w ${on ? 'sel' : ''}`} onClick={onPress}>
      {children}
    </button>
  );
}

/** A sum in the sentence. Press to select it, drag sideways or use the arrow keys to change it. */
function Sum({ kind, edit, children }: { kind: 'price' | 'minutes'; edit: LimitsEdit; children: ReactNode }) {
  const from = useRef<{ x: number; value: number } | null>(null);
  const value = edit.limits[kind] ?? 0;
  const down = (e: PointerEvent<HTMLButtonElement>) => {
    from.current = { x: e.clientX, value };
    e.currentTarget.setPointerCapture(e.pointerId);
    edit.open(kind);
  };
  const move = (e: PointerEvent<HTMLButtonElement>) => {
    const f = from.current;
    if (!f || Math.abs(e.clientX - f.x) < 4) return;
    const dx = (e.clientX - f.x) / edit.zoom;
    edit.set(kind, kind === 'price' ? Math.round((f.value + dx * 1.6) / 10) * 10 : Math.round(f.value + dx / 7));
  };
  const keys = (e: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    edit.set(kind, value + step * (kind === 'price' ? 10 : 1));
  };
  const stop = () => (from.current = null);
  return (
    <button
      type="button"
      className={`tw-w ${edit.slider === kind ? 'sel' : ''}`}
      data-drag="1"
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={stop}
      onPointerCancel={stop}
      onKeyDown={keys}
    >
      {children}
    </button>
  );
}

function Ruler({ at, edit, w, phone, dishes }: { at: string; edit: LimitsEdit; w: number; phone: boolean; dishes: number[] }) {
  const kind = edit.slider ?? 'price';
  const money = kind === 'price';
  const value = edit.limits[kind];
  const top = money
    ? Math.ceil(Math.max(400, ...dishes, value ?? 0) / 100) * 100
    : Math.ceil(Math.max(60, ...dishes, value ?? 0) / 10) * 10;
  const now = value ?? top;
  const place = (v: number) => `calc(27px + (100% - 54px) * ${clamp(v / top, 0, 1).toFixed(4)})`;
  const cap = edit.mine[kind];
  const fromCap = edit.ask[kind] == null && cap != null;
  let last = -99;
  const ticks = [...new Set(dishes)]
    .sort((a, b) => a - b)
    .map((v) => {
      const x = ((w - (phone ? 170 : 310)) * v) / top;
      const show = x - last > 46;
      if (show) last = x;
      return { v, show };
    });
  return (
    <div className="tw-rule" style={{ top: at }}>
      <label htmlFor="tw-rng">{money ? 'Budget' : 'Time limit'}</label>
      <div className="tw-rw">
        <div className="tw-tk" aria-hidden="true">
          {ticks.map((t) => (
            <span key={t.v}>
              <i className={t.v > now ? 'off' : ''} style={{ left: place(t.v) }} />
              {t.show && <b style={{ left: place(t.v) }}>{money ? rupees(t.v) : `${t.v} min`}</b>}
            </span>
          ))}
        </div>
        {cap != null && cap <= top && (
          <b className="tw-cap" aria-hidden="true" style={{ left: place(cap) }}>
            Your cap
          </b>
        )}
        <input
          id="tw-rng"
          className="tw-rng"
          type="range"
          min={0}
          max={top}
          step={money ? (top > 1000 ? 50 : 10) : 1}
          value={now}
          aria-valuetext={money ? `Up to ${now} rupees` : `Up to ${now} minutes`}
          onChange={(e) => edit.set(kind, +e.target.value)}
          style={filled(now / top)}
        />
      </div>
      {value == null && <span className="tw-any">{money ? 'Any price' : 'Any time'}</span>}
      {value != null && (
        <button
          type="button"
          className="tw-ln tw-rm"
          aria-label={fromCap ? 'Change my saved limit' : money ? 'Remove budget' : 'Remove time limit'}
          onClick={() => edit.clear(kind)}
        >
          {fromCap ? 'Change' : 'Remove'}
        </button>
      )}
    </div>
  );
}
