import type { CSSProperties } from 'react';
import type { CityId, Note } from '../types.ts';
import { CITIES } from '../data/cities.ts';
import { img } from '../lib/images.ts';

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
