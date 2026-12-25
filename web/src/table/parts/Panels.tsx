import { useState, type CSSProperties, type FormEvent } from 'react';
import type { CityId, Note, TwiggyApp } from '../types.ts';
import { CITIES } from '../data/cities.ts';
import { img } from '../lib/images.ts';
import { Waiting } from './Results.tsx';

const ICON = {
  look: 'M8 2.5a5.5 5.5 0 110 11 5.5 5.5 0 010-11zM12 12l5 5',
  check: 'M4 10.5l4 4 8-9',
  bag: 'M4 7h12l-1 10H5zM7 7a3 3 0 016 0',
  hold: 'M5 9V5a5 5 0 0110 0v4M4 9h12v8H4z',
  fail: 'M5 5l10 10M15 5L5 15',
};

/** The whole conversation, newest first, with every tool call in plain words. Reachable from every screen. */
export function GeniePanel({ app, open, onClose }: { app: TwiggyApp; open: boolean; onClose: () => void }) {
  const [text, setText] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    app.ask(text.trim());
    setText('');
  };
  return (
    <aside className={`tw-pan ${open ? 'on' : ''}`} data-panel="genie" tabIndex={-1} aria-label="Genie">
      <div className="tw-ph">
        <h2>You and Genie</h2>
        <button type="button" className="tw-ln" onClick={onClose}>
          Close
        </button>
      </div>
      <form className="tw-talk" onSubmit={submit}>
        <div className="tw-fld">
          <label className="tw-x" htmlFor="tw-q3">
            Message Genie
          </label>
          <input
            id="tw-q3"
            type="text"
            autoComplete="off"
            enterKeyHint="send"
            placeholder="Ask or change anything"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
        <button type="submit" className="tw-go">
          Ask
        </button>
      </form>
      <div role="log" aria-live={open ? 'polite' : 'off'}>
        {app.genie.busy && (
          <p className="tw-busy">
            <Waiting words={app.genie.busy} />
          </p>
        )}
        {app.genie.turns.length ? (
          <ol className="tw-log">
            {app.genie.turns.map((t, i) => (
              <li key={t.id}>
                {t.you && <p className="me">{t.you}</p>}
                <p className="ge">{t.genie}</p>
                {i === 0 && t.asks && !app.genie.busy && (
                  <div className="tw-pick">
                    {t.asks.map((a) => (
                      <button key={a} type="button" className="tw-ln" onClick={() => app.ask(a)}>
                        {a}
                      </button>
                    ))}
                  </div>
                )}
                <ol>
                  {t.steps.map((s, i) => (
                    <li key={i}>
                      <svg
                        viewBox="0 0 20 20"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d={ICON[s.icon]} />
                      </svg>
                      <p>
                        <b>{s.title}</b>
                        <span>{s.detail}</span>
                      </p>
                    </li>
                  ))}
                </ol>
              </li>
            ))}
          </ol>
        ) : (
          <p className="tw-none">Nothing asked yet. Try "something light under ₹200", or "where is my order?"</p>
        )}
      </div>
      <p className="tw-mcp">These steps use Twiggy's own MCP tools. Any assistant that speaks MCP can use the same ones.</p>
    </aside>
  );
}

/** Six places. Their pictures load once a finger or pointer reaches the city's name. They open in real colour, then each city's own colour washes over. Pointing at one brings its colours back. */
export function Cities({
  open,
  near,
  onPick,
  onClose,
}: {
  open: boolean;
  near: boolean;
  onPick: (id: CityId) => void;
  onClose: () => void;
}) {
  return (
    <div
      className={`tw-city ${open ? 'on' : ''}`}
      data-panel="cities"
      tabIndex={-1}
      role="dialog"
      aria-modal="true"
      aria-label="Choose your city"
    >
      <div className="tw-ph">
        <h2>Where are you eating?</h2>
        <button type="button" className="tw-ln" onClick={onClose}>
          Close
        </button>
      </div>
      <ul>
        {CITIES.map((c, i) => (
          <li key={c.id}>
            <button type="button" className="tw-cb" style={{ '--c': c.colour, '--i': i } as CSSProperties} onClick={() => onPick(c.id)}>
              {near && <img src={img(`place-${c.id}`)} alt="" decoding="async" />}
              <b lang={c.lang} style={{ fontFamily: `"${c.font}","Anek Latin",sans-serif` }}>
                {c.own}
              </b>
              <span className="tw-cn">
                {c.name}
                <em>{c.sight}</em>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** A scrap of the same paper, for errors and slow starts. It lies over the header, so it never hides food, words or buttons. */
export function PaperNote({ note, onClose }: { note: Note | null; onClose: () => void }) {
  const bad = note?.tone === 'problem';
  return (
    <div className={`tw-note ${note ? 'on' : ''} ${bad ? 'bad' : ''}`} role={bad ? 'alert' : 'status'}>
      {note && (
        <>
          <p>{note.text}</p>
          <span>
            {note.action && (
              <button type="button" className="tw-ln" onClick={note.action.run}>
                {note.action.label}
              </button>
            )}
            <button type="button" className="tw-ln" onClick={onClose}>
              {note.no ?? 'OK'}
            </button>
          </span>
        </>
      )}
    </div>
  );
}
