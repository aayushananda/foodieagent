import type { Dish, TwiggyApp } from '../types.ts';
import { TABLE } from '../data/pictures.ts';
import type { Layout } from '../lib/layout.ts';
import { BLANK, fixLabel, forOne, roomAfter, together, verdict, whyNot } from '../lib/limits.ts';
import { list, minutes, px, rupees } from '../lib/words.ts';
import { DietMark } from './Dabba.tsx';

/** "Kadai Paneer (Regular)" becomes a big name and a small portion. */
export function splitName(name: string) {
  const m = /^(.*?)\s*\(([^)]+)\)\s*$/.exec(name);
  return { title: m?.[1] ?? name, portion: m?.[2] ?? '' };
}
/** At most three lines, joining the shortest neighbours first. */
export function nameLines(title: string, max = 3): string[] {
  const l = title.split(/\s+/).filter(Boolean);
  while (l.length > max) {
    let at = 0;
    for (let i = 1; i < l.length - 1; i++) if (l[i]!.length + l[i + 1]!.length < l[at]!.length + l[at + 1]!.length) at = i;
    l.splice(at, 2, `${l[at]!} ${l[at + 1]!}`);
  }
  return l;
}

/** Opens the slip. On a dish it is part of the sentence about the label. */
const ASK = 'Ask Genie about it';
const labelOf = (d: Dish) =>
  d.allergens.includes(BLANK) ? "The kitchen hasn't listed its allergens" : d.allergens.length ? `The label lists ${list(d.allergens)}` : 'The label lists no allergens';
/** How many extra lines a long kitchen name and a long label will take. */
export const longLines = (d: Dish, phone: boolean) => {
  const fits = phone ? 44 : 54;
  return [`${d.kitchen}, rated 4.5, ${splitName(d.name).portion}`, `${labelOf(d)}. ${ASK}`].filter((s) => s.length > fits).length;
};

interface Props {
  className: string;
  app: TwiggyApp;
  at: Layout;
  qty: number;
  onQty: (n: number) => void;
  onLimits: () => void;
  onNext: () => void;
  onGenie: () => void;
}

/** One dish up close. One sentence says whether it fits, and the label is always spelled out. */
export function DishPage({ className, app, at, qty, onQty, onLimits, onNext, onGenie }: Props) {
  const d = app.dish;
  if (!d) return <section className={className} aria-label="Dish" />;
  const { dish: t, phone } = at;
  // They chose this one themselves, so it doesn't have to be spicy or sweet any more. Every other limit still counts.
  const l = { ...together(app.mine, app.limits), ...app.next, portions: 1, taste: null, spice: undefined };
  const no = whyNot(d, l);
  const { title, portion } = splitName(d.name);
  const [room, soon] = [roomAfter(d, l), forOne(l).minutes];
  const spare = [room > 0 && rupees(room), soon != null && soon > d.minutes && minutes(soon - d.minutes)].filter((s): s is string => !!s);
  const any = l.price != null || l.minutes != null || l.diet !== 'any' || l.avoid.length > 0;
  const fits = `Fits${phone && spare.length ? '' : ' all your limits'}${spare.length ? `, with ${list(spare)} to spare` : ''}.`;
  const label = labelOf(d);
  const clear = l.avoid.filter((a) => !d.allergens.includes(a));
  // A closed kitchen comes before everything else, because no other limit would help.
  const { shut } = app;
  const bad = !!shut || !!no;
  const says = shut ?? (no ? verdict(d, l) : any && fits);
  const { kind, needs } = no ?? {};
  const total = rupees(d.price * qty);
  return (
    <section className={className} aria-label={d.name} style={{ background: TABLE[d.picture] }}>
      <button type="button" className="tw-ln tw-back" style={{ top: px(t.back) }} onClick={() => app.go('results')}>
        All dishes
      </button>
      <h2 className="tw-dn" style={{ top: px(t.name), fontSize: px(t.nameSize) }}>
        {nameLines(title).map((line) => (
          <span key={line}>{line} </span>
        ))}
      </h2>
      <div className="tw-dm" style={{ top: px(t.more) }}>
        <p>
          <DietMark mark={d.mark} />{' '}
          <button
            type="button"
            className="tw-kit"
            aria-label={`${d.kitchen}, see its whole menu`}
            onClick={() => app.openKitchen(d.kitchen)}
          >
            {d.kitchen}
          </button>
          {d.rating ? `, rated ${d.rating.toFixed(1)}` : ''}
          {portion ? `, ${portion.toLowerCase()}` : ''}
        </p>
        <p className="tw-fact">
          <span>{total}</span>
          <span>
            {d.minutes} <small>minutes</small>
          </span>
        </p>
        {says && (
          <p className={`tw-fit ${bad ? 'no' : ''}`}>
            <svg
              viewBox="0 0 18 18"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d={bad ? 'M4 4l10 10M14 4L4 14' : 'M3 9.5l4 4L15 4.5'} />
            </svg>
            <span>{says}</span>
          </p>
        )}
        <p className="tw-lab">
          {label}
          {clear.length && d.allergens.length && no?.kind !== 'avoid' ? `, and no ${list(clear, 'or')}` : ''}.{' '}
          <button type="button" className="tw-ln" onClick={onGenie}>
            {ASK}
          </button>
        </p>
        {app.clash && !bad && <p className="tw-lab">Your order is from {app.clash}. This would start a new one.</p>}
        <div className="tw-act">
          {!bad && !app.clash && (
            <>
              <div className="tw-step" role="group" aria-label="How many">
                <button type="button" aria-label="One less" onClick={() => onQty(Math.max(1, qty - 1))}>
                  −
                </button>
                <b aria-live="polite">{qty}</b>
                <button type="button" aria-label="One more" onClick={() => onQty(Math.min(20, qty + 1))}>
                  +
                </button>
              </div>
              <button type="button" className="tw-go" onClick={() => app.add(d, qty)}>
                Add {qty > 1 ? `${qty}, ` : ''}
                {total}
              </button>
            </>
          )}
          {!bad && app.clash && (
            <>
              <button type="button" className="tw-go" onClick={() => app.add(d, qty)}>
                Start a new order
              </button>
              <button type="button" className="tw-ln" onClick={() => app.go('bill')}>
                Keep my order
              </button>
            </>
          )}
          {kind && !shut && (
            <button
              type="button"
              className="tw-go"
              onClick={() => (kind === 'price' || kind === 'minutes' ? app.loosen(kind, needs ?? null) : onLimits())}
            >
              {fixLabel(kind, needs ?? null, app.mine)}
            </button>
          )}
          {(shut || !app.clash) && (
            <button type="button" className="tw-ln" onClick={onNext}>
              Next dish
            </button>
          )}
        </div>
      </div>
    </section>
  );
}
