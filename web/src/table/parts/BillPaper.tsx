import type { CSSProperties } from 'react';
import type { Bill, Limits, Line } from '../types.ts';
import { img } from '../lib/images.ts';
import { asSaid } from '../../../../src/why.ts';
import { BILL, billHeight, ownLine, type Paper } from '../lib/layout.ts';
import { mustGo } from '../lib/limits.ts';
import { billDate, paise, px, rupees } from '../lib/words.ts';
import { Ornament, Pen, PencilButton } from './Ink.tsx';

const TILT = [-0.5, 0.35, -0.25, 0.45, -0.35, 0.2];

interface Props {
  at: Paper;
  city: string;
  name: string;
  date: Date;
  bill: { number: string; kitchen: string; lines: Line[]; total: number; arrives: string; state: Bill['state'] };
  /** False for the copy shown while tracking. */
  open: boolean;
  limits: Limits;
  /** Standing price cap, to say "cap" or "budget" correctly. */
  cap: number | null;
  onQty: (dishId: string, qty: number) => void;
  onPlace: () => void;
  onRecheck: () => void;
  onRaise: (to: number) => void;
  onPerson: () => void;
}

/** An old printed bill, filled in with pencil. Printed words never change; everything about this order is handwriting. */
export function BillPaper({ at, city, name, date, bill, open, limits, cap, onQty, onPlace, onRecheck, onRaise, onPerson }: Props) {
  const { lines, total, state } = bill;
  const n = Math.max(1, lines.length);
  const row = n > 3 ? BILL.row : 36;
  const over = open && /open|checking|refused/.test(state) && limits.price != null && total > limits.price;
  // Under 300 is kept as 299, and people count from the number they have said.
  const more = total - asSaid(limits.price ?? 0).price;
  const listed = [...new Set(lines.flatMap((l) => l.dish.allergens))];
  const two = ownLine(listed, limits.price != null);
  const height = billHeight(lines.length, two);
  const when = billDate(date);
  const tidy = Math.ceil(total / 10) * 10;
  const capped = cap != null && limits.price != null && cap <= limits.price;
  const stamped = !open || state === 'placed';
  const edit = open && state !== 'placing' && state !== 'placed';
  const bad = edit ? mustGo(lines, limits) : null;
  return (
    <div
      className={`tw-slw ${at.out ? '' : 'off'}`}
      style={{ width: px(at.w), height: px(at.h), transform: `translate(${px(at.x)},${px(at.y)}) rotate(${at.turn}deg)` }}
    >
      <aside
        className={`tw-bill ${open && state === 'placed' ? 'hit' : ''}`}
        aria-label="Your bill"
        style={{ height, transform: `scale(${at.scale.toFixed(4)})`, '--low': two ? '26px' : '0px' } as CSSProperties}
      >
        <img className="tw-ppr" src={img('paper')} alt="" fetchPriority="low" decoding="async" />
        <p className="tw-bby">
          <Pen pen="eta">by {bill.arrives || 'soon'}</Pen>
        </p>
        <p className="tw-bno">
          No. <b>{bill.number}</b>
        </p>
        <p className="tw-bdt">
          {city}, <Pen pen="date">{when.day}</Pen> 20<Pen pen="year">{when.year}</Pen>
        </p>
        <p className="tw-bms">
          M/s
          <button type="button" className="tw-dot tw-who" onClick={onPerson} aria-label={`${name}. Change name or address`}>
            <Pen pen="name">{name}</Pen>
          </button>
        </p>
        <h2 className="tw-bto">To Twiggy,</h2>
        <Ornament />
        <p className="tw-btc">Tiffin Carriers.</p>
        <p className="tw-bkt">
          From the kitchen of
          <span className="tw-dot">
            <Pen pen="kitchen" size={Math.max(13, Math.min(30, 218 / (0.45 * Math.max(1, bill.kitchen.length))))}>
              {bill.kitchen}
            </Pen>
          </span>
        </p>
        <div className="tw-grid" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </div>
        <div className="tw-bh" aria-hidden="true">
          <span>How many</span>
          <span>Particulars</span>
          <span>Rs.</span>
          <span>P.</span>
        </div>
        <ul className="tw-bl" style={{ '--rh': `${row}px` } as CSSProperties}>
          {lines.map(({ dish: d, qty }, i) => (
            <li key={d.id} style={{ height: row, transform: `rotate(${TILT[i % 6]!}deg)` }}>
              <div className="tw-bq">
                {edit && <PencilButton sign="minus" label={`One less ${d.name}`} onClick={() => onQty(d.id, qty - 1)} />}
                <Pen pen={`${d.id}-q`}>{qty}</Pen>
                {edit && <PencilButton sign="plus" label={`One more ${d.name}`} onClick={() => onQty(d.id, qty + 1)} />}
              </div>
              <div>
                <Pen pen={`${d.id}-n`} size={Math.max(15, Math.min(26, 222 / (0.5 * d.name.length), row * 1.05))}>
                  {d.name}
                </Pen>
              </div>
              <div className="r">
                <Pen pen={`${d.id}-a`}>{Math.floor(d.price * qty)}</Pen>
              </div>
              <div className="r">
                <Pen pen={`${d.id}-p`}>{paise(d.price * qty)}</Pen>
              </div>
            </li>
          ))}
        </ul>
        <div className="tw-bt">
          <span>Total</span>
          <strong className="tw-pen" data-pen="total" style={total > 9999 ? { fontSize: 25 } : undefined}>
            {Math.floor(total)}
          </strong>
          <Pen pen="paise">{paise(total)}</Pen>
          <svg
            className="tw-pen"
            viewBox="0 0 122 64"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M2 5C34 2 78 7 120 3" />
            <path d="M3 53C40 50 84 56 119 51" />
            <path d="M7 59C44 57 80 61 116 57" />
          </svg>
          {over && (
            <svg
              className="tw-pen tw-red"
              viewBox="0 0 122 64"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M20 14C44-4 100 0 110 24 118 48 40 62 14 44-2 30 14 12 40 8" pathLength={100} />
            </svg>
          )}
        </div>
        <div className={`tw-bf ${two ? 'two' : ''}`}>
          {limits.price != null && (
            <p>
              Not over Rs.
              <span className="tw-dot s">
                <Pen pen="cap">{limits.price}</Pen>
              </span>
            </p>
          )}
          <p>
            Contains
            <span className="tw-dot">
              <Pen pen="label" size={Math.max(13, Math.min(24, (two ? 660 : 430) / Math.max(1, listed.join(', ').length)))}>
                {listed.join(', ') || 'nothing listed'}
              </Pen>
            </span>
          </p>
        </div>
        <div
          className={`tw-stamp ${stamped ? 'on' : ''}`}
          aria-hidden="true"
          style={{ top: Math.min(346 + height - BILL.h - (two ? 26 : 0), 256 + n * row) }}
        >
          <b>Order placed</b>
          <span>
            {when.day} 20{when.year}
          </span>
        </div>
        <div className="tw-bx">
          {!open || state === 'placed' ? (
            <p className="tw-thx" role="status">
              Received with thanks.
            </p>
          ) : bad ? (
            <>
              <button type="button" className="tw-go" onClick={() => onQty(bad.dish.id, 0)} aria-describedby="tw-why">
                Take it off
              </button>
              <p role="status" id="tw-why" className={bad.why.length > 54 ? 'two' : ''}>
                {bad.why}
              </p>
            </>
          ) : over ? (
            <>
              <button type="button" className="tw-go" onClick={() => onRaise(tidy)}>
                Raise my {capped ? 'cap' : 'budget'} to {rupees(tidy)}
              </button>
              <p role="status">{more ? `That's Rs. ${rupees(Math.ceil(more)).slice(1)} over.` : 'You want to pay less.'} Or take something off.</p>
            </>
          ) : state === 'stale' || state === 'refused' ? (
            <>
              <button type="button" className="tw-go" onClick={onRecheck}>
                {state === 'stale' ? 'Check the price again' : 'Check again'}
              </button>
              <p role="status">{state === 'stale' && 'The price check ran out. '}Nothing was ordered.</p>
            </>
          ) : state === 'second-yes' ? (
            <>
              <button type="button" className="tw-go" onClick={onPlace}>
                Yes, place {rupees(total)}
              </button>
              <p role="status">This one is over Rs. 2,000, so it needs a second yes.</p>
            </>
          ) : (
            <>
              <button type="button" className="tw-go" onClick={onPlace} disabled={state !== 'open' || !lines.length}>
                {state === 'placing'
                  ? 'Placing your order'
                  : state === 'checking'
                    ? 'Working out the total'
                    : `Place order, ${rupees(total)}`}
              </button>
              <p>{state === 'placing' ? 'Asking the kitchen.' : 'Nothing is bought until you press Place order.'}</p>
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
