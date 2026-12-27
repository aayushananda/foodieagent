import { useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import type { Dish, Offer, Step, Turn } from '../types.ts';
import type { Paper } from '../lib/layout.ts';
import { clamp } from '../lib/words.ts';
import { PaperCard } from './Cards.tsx';
import { Ornament, Pen } from './Ink.tsx';
import { Waiting } from './Results.tsx';

/** One box on the slip: the few words printed beside it, and the whole question that goes to Genie. */
export interface Idea {
  tick: string;
  ask: string;
}

/** Only print a question here if Genie answers it well. A box that leads to a wrong answer is worse than no box. */
export function ideasFor(d: Dish): Idea[] {
  const first = d.taste.includes('sweet') ? 'Any egg in it?' : 'Is it spicy?';
  return [
    { tick: first, ask: first },
    { tick: 'Any nuts in it?', ask: 'Any nuts in it?' },
    { tick: 'What goes with it?', ask: 'What goes with it?' },
    { tick: 'A cheaper one', ask: 'Show me a cheaper one' },
  ];
}

/** Everything above the first ruled line: the heading, the ornament and what the slip is about. */
const TOP = 116;
/** One line of handwriting, and the room above and below for tall letters and tails. */
const ROW = 38;
const ROOM = 17;

/** "get_menu: the label" is a tool and a note. Anything else is only a note, and it's shown when it's short. */
function onTheRight({ detail }: Step): string {
  const tool = /^([a-z]+(?:_[a-z]+)+):/.exec(detail)?.[1];
  return tool ?? (detail.length <= 26 ? detail.replace(/\.$/, '') : '');
}

interface Props {
  at: Paper;
  /** What it is about: a dish, the order, or the dishes on the table. When this changes, the line is blank again. */
  subject: string;
  /** The words under the heading, such as "About Butter Chicken." */
  about: string;
  /** What Genie says before anything is asked. */
  hello: string;
  ideas: Idea[];
  /** How the order on this page is going. Every live update adds a line by itself. */
  news: string[];
  /** The newest question about this subject and its answer. Never one about another dish. */
  turn: Turn | null;
  busy: string | null;
  /** What can be answered to a question of Genie's, such as "With dairy" and "Without dairy". */
  asks: string[];
  /** What else is worth doing about the dishes on the table. */
  offers: Offer[];
  height: number;
  /** The paper is as long as its words need, so it reports its own height. */
  onHeight: (h: number) => void;
  onAsk: (text: string) => void;
  onClose: () => void;
}

/**
 * Asking Genie, on the same paper as the bill and the limits. One question and one answer.
 * Tick a box and the pencil writes the question on the line, or write your own. The answer is printed underneath,
 * and the food stays in sight.
 */
export function AskSlip({ at, subject, about, hello, ideas, news, turn: last, busy, asks, offers, height, onHeight, onAsk, onClose }: Props) {
  const flow = useRef<HTMLFormElement>(null);
  const line = useRef<HTMLTextAreaElement>(null);
  const [of, setOf] = useState(subject);
  // null until they write or tick something, so a slip that opens on an old question shows that one.
  // `after` is the newest turn at that moment. As soon as there is a newer one, the slip belongs to that.
  const [mine, setMine] = useState<{ text: string; byHand: boolean; after: string | null } | null>(null);
  const [writing, setWriting] = useState(false);
  if (of !== subject) {
    setOf(subject);
    setMine(null);
  }
  const newest = last?.id ?? null;
  const own = mine && mine.after === newest ? mine : null;
  const text = own ? own.text : (last?.you ?? '');
  // an old answer must never stand under a new question, least of all one about an allergy
  const turn = own ? null : last;

  useLayoutEffect(() => {
    const t = line.current;
    if (!t) return;
    t.style.height = `${ROW + ROOM}px`;
    t.style.height = `${ROW * clamp(Math.round((t.scrollHeight - ROOM) / ROW), 1, 3) + ROOM}px`;
  }, [text]);
  useLayoutEffect(() => {
    if (flow.current?.offsetHeight) onHeight(TOP + flow.current.offsetHeight);
  });

  const send = (words: string, byHand: boolean) => {
    const q = words.replace(/\s+/g, ' ').trim();
    if (!q) return line.current?.focus();
    if (busy) return;
    setMine({ text: q, byHand, after: newest });
    // the keyboard on a phone would cover the answer
    line.current?.blur();
    flow.current?.closest<HTMLElement>('[data-panel]')?.focus({ preventScroll: true });
    onAsk(q);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    send(text, true);
  };
  const keys = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
    e.preventDefault();
    send(text, true);
  };

  const steps = turn && !busy ? turn.steps : [];
  return (
    <PaperCard at={at} name="genie" label="Ask Genie" height={height}>
      <h2 className="tw-bto">Ask Genie</h2>
      <Ornament />
      <p className="tw-btc">{about}</p>
      <form className="tw-slip" ref={flow} onSubmit={submit}>
        {ideas.length > 0 && (
          <div>
            <p id="tw-tick">Tick one, or write your own.</p>
            <div className="tw-cks" role="group" aria-labelledby="tw-tick">
              {ideas.map((i) => (
                <button key={i.tick} type="button" aria-pressed={text === i.ask} disabled={!!busy} onClick={() => send(i.ask, false)}>
                  <svg viewBox="0 0 26 26" fill="none" aria-hidden="true">
                    <rect x="3.5" y="4.5" width="18" height="18" stroke="currentColor" strokeWidth="1.4" />
                    <path className="tw-tk1" d="M7 13.5c2 2 3 4 4 6.500 2.500-7 6.500-13 12.500-17.500" pathLength={100} />
                  </svg>
                  <span>{i.tick}</span>
                </button>
              ))}
            </div>
          </div>
        )}
        <div>
          <label htmlFor="tw-q4">Your question</label>
          <div className={`tw-line ${text && !writing ? 'done' : ''}`}>
            <textarea
              id="tw-q4"
              ref={line}
              data-first={text ? undefined : ''}
              rows={1}
              maxLength={300}
              autoComplete="off"
              enterKeyHint="send"
              value={text}
              readOnly={!!busy}
              onFocus={(e) => {
                setWriting(true);
                // the first tap selects the old question, so writing replaces it. On a phone the tap would undo that, hence the wait.
                const t = e.currentTarget;
                requestAnimationFrame(() => t.setSelectionRange(0, t.value.length));
              }}
              onBlur={() => setWriting(false)}
              onChange={(e) => setMine({ text: e.target.value.replace(/\n/g, ' '), byHand: true, after: newest })}
              onKeyDown={keys}
            />
            {/* what they typed is already on the paper, so the pencil only writes what they ticked */}
            {text && !writing && (mine?.byHand && mine.text === text ? <span className="tw-pen">{text}</span> : <Pen pen="card-question">{text}</Pen>)}
          </div>
        </div>
        <div>
          <p>Genie says</p>
          <div className={`tw-ans ${turn && !busy ? '' : 'wait'}`} aria-live="polite">
            {busy ? (
              <p>
                <Waiting words={busy} />
              </p>
            ) : turn ? (
              <p key={turn.id} className="new">
                {turn.genie}
              </p>
            ) : (
              <p className="tw-soon">{hello}</p>
            )}
            {news[0] && (
              <ul className="tw-chk">
                {news.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            )}
          </div>
          {!busy && turn && asks.length + offers.length > 0 && (
            <p className="tw-pick">
              {/* what they press becomes the new question */}
              {asks.map((a) => (
                <button key={a} type="button" className="tw-ln" onClick={() => send(a, false)}>
                  {a}
                </button>
              ))}
              {offers.map((o) => (
                <button key={o.label} type="button" className="tw-ln" onClick={o.run}>
                  {o.label}
                </button>
              ))}
            </p>
          )}
          {steps.length > 0 && (
            <ul className="tw-chk" aria-label="How Genie checked">
              {steps.map((s, i) => (
                <li key={i} className={s.icon === 'fail' ? 'bad' : ''}>
                  {s.title}
                  {onTheRight(s) && <i aria-hidden="true" />}
                  <span>{onTheRight(s)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <footer>
          <button type="submit" className="tw-go" disabled={!!busy}>
            Ask Genie
          </button>
          <button type="button" className="tw-ln" onClick={onClose}>
            {turn || busy ? 'Close' : 'Not now'}
          </button>
        </footer>
        {steps.length > 0 && <p className="tw-mcp">Genie uses Twiggy's own MCP tools. Any assistant can.</p>}
      </form>
    </PaperCard>
  );
}
