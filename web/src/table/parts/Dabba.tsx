import { memo } from 'react';
import type { Dish } from '../types.ts';
import { img, preload } from '../lib/images.ts';
import { nameUnder } from '../lib/layout.ts';
import { minutes, px, rupees } from '../lib/words.ts';

interface Props {
  slot: number;
  dish: Dish | null;
  x: number;
  y: number;
  d: number;
  turn: number;
  z: number;
  /** Where its name stands. Null hides the name. */
  labelX: number | null;
  labelY: number | null;
  shut: boolean;
  /** Painted on the lid while it's shut: a big word and a small one. */
  word: string;
  small: string;
  /** Beside the bill the open lid tucks to the left, so it doesn't cover the paper. */
  left: boolean;
  delay: string;
  /** Loads the large picture as well. */
  big: boolean;
  /** Genie is looking, so nobody knows yet what will be in here. */
  hush: boolean;
  reachable: boolean;
  /** Which one it is, counted from the left. Below zero while it waits off the edge. */
  place: number;
  why: string;
  nameWidth: number;
  smallName: boolean;
  /** The same function every time. */
  onOpen: (slot: number) => void;
}

/**
 * One steel dabba: its shadow, the food, the lid and the name under it. Built once and moved around for as long as the page is open.
 * Every prop is a plain value, so while someone drags a slider only the dabbas whose lids change are drawn again.
 */
export const Dabba = memo(function Dabba(p: Props) {
  const { dish, word } = p;
  const lid = p.shut ? 'on' : p.left ? 'left' : '';
  const named = p.labelX !== null && !p.hush;
  const labelX = p.labelX ?? p.x;
  const labelY = p.labelY ?? p.y + p.d / 2;
  const turn = { transform: `rotate(${p.turn}deg)` };
  // the large picture starts loading when a finger or pointer arrives, before the press is finished
  const soon = () => dish && preload([`${dish.picture}-l`]);
  return (
    // one that waits off the edge isn't there for a screen reader either, and Tab goes from left to right where a browser can do that
    <li inert={p.place < 0} style={{ readingOrder: String(p.place) }}>
      <div
        className="tw-d"
        data-slot={p.slot}
        style={{
          transform: `translate(${px(p.x - 150)},${px(p.y - 150)}) scale(${(p.d / 259.6).toFixed(4)})`,
          zIndex: 10 + p.z,
          transitionDelay: p.delay,
        }}
      >
        <div className="tw-in">
          <img className="tw-tsh" src={img('tier-sh')} alt="" />
          <div className={`tw-lsh ${lid}`}>
            <img src={img('lid-sh')} alt="" />
          </div>
          <div className={`tw-lid ${lid}`}>
            <img src={img('lid')} alt="" />
            <div className="tw-paint" aria-hidden="true">
              <b style={{ fontSize: word.length > 14 ? 29 : word.length > 11 ? 36 : word.length > 7 ? 46 : 56 }}>{word}</b>
              <i>{p.small}</i>
            </div>
          </div>
          <button
            type="button"
            className="tw-food"
            tabIndex={p.reachable ? 0 : -1}
            disabled={!dish || p.hush}
            onClick={() => p.onOpen(p.slot)}
            onPointerEnter={soon}
            onPointerDown={soon}
            onFocus={soon}
            aria-label={
              dish && !p.hush
                ? `${dish.name}, ${rupees(dish.price)}, ${minutes(dish.minutes)}. ${p.why || 'Open to see details'}`
                : 'Waiting for a dish'
            }
          >
            {/* A new dish gets a new image. The same one would show the old food under the new name until its picture has loaded. */}
            {dish && <img key={dish.picture} src={img(`${dish.picture}-s`)} alt="" style={turn} fetchPriority={p.big ? 'high' : 'auto'} decoding="async" />}
            {dish && p.big && <img key={`${dish.picture}-l`} src={img(`${dish.picture}-l`)} alt="" style={turn} fetchPriority="high" decoding="async" />}
          </button>
        </div>
      </div>
      <p
        className={`tw-nm ${named ? '' : 'off'} ${p.smallName ? 'small' : ''}`}
        aria-hidden="true"
        style={{ width: p.nameWidth, transform: `translate(${px(labelX - p.nameWidth / 2)},${px(labelY)})`, transitionDelay: p.delay }}
      >
        {dish && (
          <>
            <b>{nameUnder(dish.name, p.nameWidth)}</b>
            <span>
              <DietMark mark={dish.mark} /> {rupees(dish.price)}, {dish.minutes} min
            </span>
          </>
        )}
      </p>
    </li>
  );
});

/** The Indian veg and non-veg marks: a green dot in a green square, a brown triangle in a brown square. */
export function DietMark({ mark, words = false }: { mark: Dish['mark']; words?: boolean }) {
  const veg = mark === 'veg';
  const text = veg ? 'Vegetarian' : mark === 'egg' ? 'Has egg' : 'Non-vegetarian';
  return (
    <span className="tw-mark">
      <svg viewBox="0 0 14 14" width="13" height="13" aria-hidden="true">
        <rect x="1" y="1" width="12" height="12" fill="#fff" stroke={veg ? '#0a7a2f' : '#7c3a12'} strokeWidth="1.6" />
        {veg ? <circle cx="7" cy="7" r="3" fill="#0a7a2f" /> : <path d="M7 3.6l3.5 6.2h-7z" fill="#7c3a12" />}
      </svg>
      {words ? ` ${text}` : <span className="tw-x">{text}, </span>}
    </span>
  );
}
