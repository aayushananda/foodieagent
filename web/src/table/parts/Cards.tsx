import { useState, type FormEvent, type ReactNode } from 'react';
import type { Diet, Limits, TwiggyApp } from '../types.ts';
import { img } from '../lib/images.ts';
import { CARD, type Paper } from '../lib/layout.ts';
import { NONE, STRICT } from '../lib/limits.ts';
import { capital, dietWord, px, upTo } from '../lib/words.ts';
import { filled, Ornament, Pen, TickBox } from './Ink.tsx';

/** Four allergens fit the paper as it is. Each extra pair makes it one row longer, and so does every pair that isn't saved. */
export const limitsCardHeight = (allergens: number, now: Now[]) =>
  CARD.h + Math.max(0, Math.ceil(allergens / 2) - 2) * 34 + (now.length ? 44 + 34 * Math.ceil(now.length / 2) : 0);

/** A limit that counts for now and isn't saved, and the change that takes it away. */
export interface Now {
  label: string;
  without: Partial<Limits>;
}
/** What they told Genie, or chose for this ask, that goes further than their saved limits. */
export function onlyNow(asked: Limits, mine: Limits): Now[] {
  const now: Now[] = asked.avoid
    .filter((a) => !mine.avoid.includes(a))
    .map((a) => ({ label: `No ${a}`, without: { avoid: asked.avoid.filter((other) => other !== a) } }));
  if (STRICT[asked.diet] > STRICT[mine.diet]) now.push({ label: capital(dietWord(asked.diet)), without: { diet: 'any' } });
  if (asked.price != null && asked.price < (mine.price ?? Infinity)) now.push({ label: capital(upTo(asked.price).join(' ')), without: { price: null } });
  if (asked.minutes != null && asked.minutes < (mine.minutes ?? Infinity)) now.push({ label: `Within ${asked.minutes} min`, without: { minutes: null } });
  return now;
}
export const accountCardHeight = (fields: number) => 292 + fields * 74;

function PaperCard({
  at,
  name,
  label,
  children,
  height,
}: {
  at: Paper;
  name: 'limits' | 'account';
  label: string;
  children: ReactNode;
  height: number;
}) {
  return (
    <div
      className={`tw-fmw ${at.out ? '' : 'off'}`}
      style={{ width: px(at.w), height: px(at.h), transform: `translate(${px(at.x)},${px(at.y)}) rotate(${at.turn}deg)` }}
    >
      <section
        className="tw-form"
        data-panel={name}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        style={{ height, transform: `scale(${at.scale.toFixed(4)})` }}
      >
        <img className="tw-ppr" src={img('form')} alt="" fetchPriority="low" decoding="async" />
        {children}
      </section>
    </div>
  );
}

const EAT: [string, Diet][] = [
  ['Everything', 'any'],
  ['Eggs, no meat', 'eggetarian'],
  ['Vegetarian', 'vegetarian'],
  ['Jain', 'jain'],
];

interface LimitsProps {
  at: Paper;
  allergens: string[];
  draft: Limits;
  /** What counts for now without being saved. It never gets a tick. */
  now: Now[];
  onChange: (l: Limits) => void;
  onForget: (without: Partial<Limits>) => void;
  onSave: () => void;
  onClose: () => void;
}

/** Standing limits. The lids on the table answer while people are still choosing. */
export function LimitsCard({ at, allergens, draft, now, onChange, onForget, onSave, onClose }: LimitsProps) {
  const top = (draft.price ?? 0) > 950 ? 5000 : 1000;
  const set = (c: Partial<Limits>) => onChange({ ...draft, ...c });
  const price = draft.price ?? top;
  const wait = draft.minutes ?? 60;
  return (
    <PaperCard at={at} name="limits" label="My limits" height={limitsCardHeight(allergens.length, now)}>
      <h2 className="tw-bto">My limits</h2>
      <Ornament />
      <p className="tw-btc">To be followed on every order.</p>
      <div className="tw-fr" style={{ top: 116 }}>
        <label htmlFor="tw-cap">
          Never spend over Rs.
          <span className="tw-dot s">
            <Pen pen="card-price">{draft.price ?? 'any sum'}</Pen>
          </span>
          per order.
        </label>
        <input
          id="tw-cap"
          className="tw-rng"
          type="range"
          min={50}
          max={top}
          step={top > 1000 ? 50 : 10}
          value={price}
          aria-valuetext={draft.price == null ? 'No cap' : `${draft.price} rupees`}
          onChange={(e) => set({ price: +e.target.value >= top ? null : +e.target.value })}
          style={filled((price - 50) / (top - 50))}
        />
        <p className="tw-ends" aria-hidden="true">
          <span>Rs. 50</span>
          <span>No cap</span>
        </p>
      </div>
      <div className="tw-fr" style={{ top: 226 }}>
        <label htmlFor="tw-wait">
          Never make me wait over
          <span className="tw-dot s">
            <Pen pen="card-minutes">{draft.minutes ?? 'any'}</Pen>
          </span>
          minutes.
        </label>
        <input
          id="tw-wait"
          className="tw-rng"
          type="range"
          min={10}
          max={60}
          step={5}
          value={wait}
          aria-valuetext={draft.minutes == null ? 'Any time' : `${draft.minutes} minutes`}
          onChange={(e) => set({ minutes: +e.target.value >= 60 ? null : +e.target.value })}
          style={filled((wait - 10) / 50)}
        />
        <p className="tw-ends" aria-hidden="true">
          <span>10</span>
          <span>Any time</span>
        </p>
      </div>
      <fieldset className="tw-fr" style={{ top: 336 }}>
        <legend>What I eat</legend>
        <div className="tw-cks">
          {EAT.map(([label, diet]) => (
            <TickBox key={diet} kind="radio" name="tw-eat" checked={draft.diet === diet} onChange={() => set({ diet })}>
              {label}
            </TickBox>
          ))}
        </div>
      </fieldset>
      <fieldset className="tw-fr" style={{ top: 440 }}>
        <legend>Never send me</legend>
        <div className="tw-cks">
          {allergens.map((a) => (
            <TickBox
              key={a}
              kind="checkbox"
              name={`tw-no-${a}`}
              checked={draft.avoid.includes(a)}
              onChange={() => set({ avoid: draft.avoid.includes(a) ? draft.avoid.filter((x) => x !== a) : [...draft.avoid, a] })}
            >
              {capital(a)}
            </TickBox>
          ))}
        </div>
      </fieldset>
      {now.length > 0 && (
        <fieldset className="tw-fr" style={{ top: 478 + 34 * Math.max(2, Math.ceil(allergens.length / 2)) }}>
          <legend>Only for now, not saved</legend>
          <div className="tw-cks">
            {now.map(({ label, without }) => (
              <p key={label}>
                {label}
                <button type="button" className="tw-ln" aria-label={`Remove ${label}`} onClick={() => onForget(without)}>
                  Remove
                </button>
              </p>
            ))}
          </div>
        </fieldset>
      )}
      <div className="tw-fx">
        <button type="button" className="tw-go" onClick={onSave}>
          Save my limits
        </button>
        <button type="button" className="tw-ln" onClick={() => onChange(NONE)}>
          Clear all
        </button>
        <button type="button" className="tw-ln" onClick={onClose}>
          Not now
        </button>
      </div>
    </PaperCard>
  );
}

/** Sign in, sign up, or change your details, on the same paper. */
export function AccountCard({ at, app, onClose }: { at: Paper; app: TwiggyApp; onClose: () => void }) {
  const { account: a, person } = app;
  const [show, setShow] = useState(false);
  const fields = person ? 1 : a.fields.length;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const v = Object.fromEntries([...new FormData(e.currentTarget)].map(([k, x]) => [k, String(x)]));
    if (person) {
      app.saveAddress(v.address ?? '');
      onClose();
    } else a.submit(v);
  };
  const title = person ? 'Your details' : a.mode === 'in' ? 'Sign in' : 'Open an account';
  return (
    <PaperCard at={at} name="account" label={title} height={accountCardHeight(person ? 2 : fields)}>
      <h2 className="tw-bto">{title}</h2>
      <Ornament />
      <p className="tw-btc">{person ? 'So the tiffin finds you.' : 'So Genie remembers your limits.'}</p>
      <form className="tw-acc" onSubmit={submit}>
        {person ? (
          <>
            <p className="tw-fi">
              Name
              <span className="tw-dot">
                <Pen pen="card-name">{person.name}</Pen>
              </span>
            </p>
            <label className="tw-fi">
              Bring it to
              <textarea name="address" rows={2} defaultValue={person.address} autoComplete="street-address" />
            </label>
          </>
        ) : (
          a.fields.map((f) => (
            <label key={`${a.mode}-${f.name}`} className="tw-fi">
              {f.label}
              <input name={f.name} type={f.type === 'password' && show ? 'text' : f.type} autoComplete={f.autoComplete} required />
              {f.type === 'password' && (
                <button type="button" className="tw-ln" aria-pressed={show} onClick={() => setShow(!show)}>
                  {show ? 'Hide' : 'Show'}
                </button>
              )}
            </label>
          ))
        )}
        {a.error && !person && (
          <p className="tw-err" role="alert">
            {a.error}
          </p>
        )}
        <div className="tw-fx">
          <button type="submit" className="tw-go" disabled={a.busy}>
            {person ? 'Save' : a.busy ? 'One moment' : a.mode === 'in' ? 'Sign in' : 'Open my account'}
          </button>
          <button type="button" className="tw-ln" onClick={person ? app.signOut : a.switchMode}>
            {person ? 'Sign out' : a.mode === 'in' ? "I'm new here" : 'I have one'}
          </button>
          <button type="button" className="tw-ln" onClick={onClose}>
            Not now
          </button>
        </div>
        <p className="tw-fine">A demo. No real payments or deliveries.</p>
      </form>
    </PaperCard>
  );
}
