import { useEffect, useState } from 'react';
import type { Order, TwiggyApp } from '../types.ts';
import { cityOf } from '../data/cities.ts';
import { img } from '../lib/images.ts';
import type { Layout } from '../lib/layout.ts';
import { px, rupees, shortName } from '../lib/words.ts';
import { STAGES } from './Header.tsx';

const ANGLE = [-20, 15, 50, 86, 122];
const HEAD = ['Order placed', 'Accepted', 'Cooking', 'On the way', 'Delivered'];
export const newsOf = (o: Order) => {
  const what = o.lines.length === 1 ? shortName(o.lines[0]?.dish.name ?? 'order') : 'order';
  return [
    `Waiting for ${o.kitchen}.`,
    `${o.kitchen} has your order.`,
    `${o.kitchen} is making your ${what}.`,
    'Your tiffin has left the kitchen.',
    'Your tiffin is at the door. Enjoy it.',
  ][o.stage]!;
};
const spot = (at: Layout, angle: number, r: number) => {
  const a = (angle * Math.PI) / 180;
  return [at.tiffin.x + r * Math.cos(a), at.tiffin.y + r * Math.sin(a)] as const;
};

interface Props {
  className: string;
  app: TwiggyApp;
  at: Layout;
  w: number;
  h: number;
  billOut: boolean;
  onBill: () => void;
  onGenie: () => void;
}

/** The table is a sundial: the tiffin stands in the middle, and its shadow points at where the order has got to. */
export function Tracking({ className, app, at, w, h, billOut, onBill, onGenie }: Props) {
  const o = app.order;
  const [chosen, setSure] = useState(false);
  useEffect(() => setSure(false), [o?.id, app.scene]);
  // they have told Genie to cancel it, so the question is here already
  useEffect(() => {
    if (app.sure) setSure(app.sure.order === o?.id);
  }, [app.sure]);
  const sure = chosen && !!o?.canCancel;
  if (!o) return <section className={className} aria-label="Your orders" style={{ background: '#ffc02e' }} />;
  const { tracking: t, tiffin, phone } = at;
  const [ax, ay] = spot(at, phone ? -22 : -30, tiffin.R - 16);
  const [bx, by] = spot(at, 132, tiffin.R - 16);
  const r = (tiffin.R - 16).toFixed(1);
  const others = app.orders.filter((x) => x.id !== o.id && x.stage < 4);
  const done = o.stage === 4;
  return (
    <section className={className} aria-label="Your order" style={{ background: '#ffc02e' }}>
      <svg className="tw-arc" aria-hidden="true" width={w} height={h} style={{ left: 0, top: 0 }}>
        <path
          d={`M${ax.toFixed(1)} ${ay.toFixed(1)}A${r} ${r} 0 0 1 ${bx.toFixed(1)} ${by.toFixed(1)}`}
          fill="none"
          stroke="#13211a"
          strokeWidth="2"
          strokeDasharray="1 9"
          strokeLinecap="round"
        />
      </svg>
      <h2 className="tw-st" style={{ top: px(t.head), fontSize: px(t.headSize) }}>
        {HEAD[o.stage]}
      </h2>
      <div className="tw-sd" style={{ top: px(t.more) }}>
        <p aria-live="polite">{newsOf(o)}</p>
        <dl>
          <dt>{done ? 'Arrived' : 'Arrives'}</dt>
          <dd>
            {done ? '' : 'about '}
            {o.arrives}
          </dd>
          <dt>To</dt>
          <dd>
            {app.person?.place ?? 'You'}, {cityOf(o.city ?? app.city).name}
          </dd>
          <dt>Paid</dt>
          <dd>{rupees(o.total)}</dd>
        </dl>
        <div className="tw-two">
          {sure ? (
            <>
              <button type="button" className="tw-ln" onClick={() => app.cancel(o.id)}>
                Yes, cancel it
              </button>
              <button type="button" className="tw-ln" onClick={() => setSure(false)}>
                Keep it
              </button>
            </>
          ) : (
            <>
              <button type="button" className="tw-ln" onClick={onBill}>
                {billOut ? 'Put the bill away' : 'See the bill'}
              </button>
              {o.canCancel && !done && (
                <button type="button" className="tw-ln" onClick={() => setSure(true)}>
                  Cancel order
                </button>
              )}
              <button type="button" className="tw-ln" onClick={onGenie}>
                Ask Genie
              </button>
              {!done && !(phone && o.canCancel) && (
                <button type="button" className="tw-ln" onClick={() => app.go('opening')}>
                  Order something else
                </button>
              )}
              {done && (
                <button type="button" className="tw-go" onClick={() => app.go('opening')}>
                  Order again
                </button>
              )}
            </>
          )}
        </div>
        {others.length > 0 && !phone && (
          <div className="tw-also">
            {others.map((x) => (
              <button key={x.id} type="button" className="tw-ln" onClick={() => app.openOrder(x.id)}>
                {x.code}, {STAGES[x.stage].toLowerCase()}
              </button>
            ))}
          </div>
        )}
      </div>
      {others.length > 0 && phone && !billOut && (
        <div className="tw-also low">
          {others.map((x) => (
            <button key={x.id} type="button" className="tw-ln" onClick={() => app.openOrder(x.id)}>
              {x.code}, {STAGES[x.stage].toLowerCase()}
            </button>
          ))}
        </div>
      )}
      {phone && billOut && (
        <button type="button" className="tw-ln tw-put" onClick={onBill}>
          Put the bill away
        </button>
      )}
      <ol aria-label="Progress">
        {STAGES.map((s, i) => {
          const [x, y] = spot(at, ANGLE[i]!, tiffin.R);
          const shift = ANGLE[i]! < 100 ? 'translate(0,-50%)' : `translate(${phone ? -34 : -50}%,0)`;
          return (
            <li
              key={s}
              className={`tw-dl ${i === o.stage ? 'at' : done ? 'gone' : ''}`}
              aria-current={i === o.stage ? 'step' : undefined}
              style={{ transform: `translate(${px(x)},${px(y)}) ${shift}` }}
            >
              {s}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** The packed tiffin and its shadow. It waits above the page until there is an order. */
export function Tiffin({ at, order, on }: { at: Layout; order: Order | null; on: boolean }) {
  const { tiffin: t } = at;
  const stage = order?.stage ?? 0;
  const mark = (order?.kitchen ?? 'Twiggy').split(' ');
  const [a = '', b = ''] = [mark.map((w) => (/\d/.test(w) ? '' : w.slice(0, 1))).join(''), mark.find((w) => /\d/.test(w)) ?? ''];
  return (
    <div
      className="tw-car"
      aria-hidden="true"
      style={{
        transform: `translate(${px(t.x - 150)},${px(t.y - 150)}) scale(${(t.d / 265).toFixed(4)})`,
        transitionDelay: on ? '620ms' : '0ms',
      }}
    >
      <div
        className="tw-hand"
        style={{
          transform: on ? `rotate(${(ANGLE[stage]! - 40.9).toFixed(1)}deg)` : 'rotate(0deg) scale(.5)',
          transitionDelay: on && stage === 0 ? '900ms' : '0ms',
        }}
      >
        <img src={img('carrier-sh')} alt="" fetchPriority="low" decoding="async" />
      </div>
      <img className="tw-body" src={img('carrier')} alt="" fetchPriority="low" decoding="async" />
      <div className="tw-code">
        <span style={{ top: 62 }}>{`${a} ${b}`.trim()}</span>
        <span style={{ top: 214, color: '#173c8f' }}>{order?.code ?? ''}</span>
      </div>
    </div>
  );
}
