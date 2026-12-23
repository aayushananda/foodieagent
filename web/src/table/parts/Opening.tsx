import type { FormEvent, RefObject } from 'react';
import type { City } from '../data/cities.ts';
import { img } from '../lib/images.ts';
import type { Layout } from '../lib/layout.ts';
import { px, rupees } from '../lib/words.ts';

interface Props {
  className: string;
  city: City;
  at: Layout;
  w: number;
  h: number;
  input: RefObject<HTMLInputElement | null>;
  text: string;
  placeholder: string;
  onType: (text: string) => void;
  onAsk: () => void;
  onEverything: () => void;
  /** The standing price cap, if there is one. */
  cap: number | null;
  onCap: () => void;
}

export function Opening(p: Props) {
  const { opening: o, phone } = p.at;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    p.onAsk();
  };
  return (
    <section className={p.className} aria-label="Ask Genie" style={{ background: p.city.colour }}>
      {!phone && (
        <img
          className="tw-leafsh"
          src={img('twig-sh')}
          alt=""
          style={{ left: px(-p.w * 0.13), top: px(p.h * 0.6), width: px(Math.max(560, p.w * 0.46)) }}
        />
      )}
      <h1
        className="tw-hi"
        lang={p.city.lang}
        style={{ top: px(o.hi), fontSize: px(o.hiSize * p.city.scale), fontFamily: `"${p.city.font}","Anek Latin",sans-serif` }}
      >
        {p.city.greeting}
      </h1>
      <p className="tw-lead" style={{ top: px(o.lead) }}>
        Hungry? Tell Genie what you want. Dishes that fit open their lids.
      </p>
      <form className="tw-ask" onSubmit={submit} style={{ top: px(o.ask), width: px(o.askWidth) }}>
        <div className="tw-fld">
          <label className="tw-x" htmlFor="tw-q1">
            What do you want to eat?
          </label>
          <input
            id="tw-q1"
            ref={p.input}
            type="text"
            autoComplete="off"
            enterKeyHint="go"
            placeholder={p.placeholder}
            value={p.text}
            onChange={(e) => p.onType(e.target.value)}
          />
        </div>
        <button type="submit" className="tw-go">
          Ask Genie
        </button>
      </form>
      <div className="tw-try" style={{ top: px(o.links), width: px(o.askWidth) }}>
        <button type="button" onClick={p.onEverything}>
          Show everything
        </button>
        <button type="button" onClick={p.onCap}>
          {p.cap == null ? 'Set a budget cap' : `My cap is ${rupees(p.cap)}`}
        </button>
      </div>
    </section>
  );
}
