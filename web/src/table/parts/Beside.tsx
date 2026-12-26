import type { TwiggyApp } from '../types.ts';
import type { Layout } from '../lib/layout.ts';
import { together } from '../lib/limits.ts';
import { useLast } from '../lib/useLast.ts';
import { list, px, rupees } from '../lib/words.ts';

/** The left side of the bill: up to three dishes that go with it, from the same kitchen. Phones show the heading and a way to its menu. */
export function Beside({ className, app, at, onGenie }: { className: string; app: TwiggyApp; at: Layout; onGenie: () => void }) {
  const { beside: b, phone } = at;
  const l = together(app.mine, app.limits);
  // While the stamp comes down, the order is gone from the bill already. The words beside it stay until the next page covers them.
  const open = app.bill.lines.length > 0;
  const { goesWith, bill } = useLast(app, open);
  const some = goesWith.length > 0 && !phone;
  const [are, have, labels] = goesWith.length > 1 ? ['These are', 'These have', 'their labels'] : ['This is', 'This has', 'its label'];
  // only what the label says. Nobody can promise more
  const none = l.avoid.length ? `no ${list(l.avoid, 'or')} on ${labels}` : '';
  const eat = l.diet === 'any' ? '' : l.diet === 'jain' ? 'Jain' : l.diet === 'vegetarian' ? 'vegetarian' : 'without meat';
  // an order holds one kitchen, so more of the same kitchen is what people need most here
  const menu = () => app.openKitchen(bill.kitchen);
  return (
    <section className={className} aria-label="Check your order" style={{ background: '#fff' }}>
      <h2 className="tw-sh1" style={{ top: px(b.head), fontSize: px(b.headSize) }}>
        {some ? 'Anything with it?' : 'Check your order'}
      </h2>
      {!phone && (
        <p className="tw-sh2" style={{ top: px(b.sub) }}>
          {!some
            ? 'Nothing is bought until you place it.'
            : eat
              ? `${are} ${eat}${none && `, with ${none}`}.`
              : none
                ? `${have} ${none}.`
                : `Also from ${bill.kitchen}.`}
        </p>
      )}
      {some && open &&
        goesWith.slice(0, 3).map((d, i) => (
          <button
            key={d.id}
            type="button"
            className="tw-ln tw-plus"
            aria-label={`Add ${d.name}, ${rupees(d.price)}`}
            style={{ top: px(b.add), left: px(b.addLeft(i)) }}
            onClick={() => app.add(d, 1)}
          >
            Add
          </button>
        ))}
      <div className="tw-foot">
        {!phone && (
          <button type="button" className="tw-ln" onClick={() => app.go('results')}>
            Back to all dishes
          </button>
        )}
        <button type="button" className="tw-ln" onClick={menu}>
          {phone ? 'Add more from this kitchen' : `Everything from ${bill.kitchen}`}
        </button>
        <button type="button" className="tw-ln" onClick={onGenie}>
          Ask Genie
        </button>
      </div>
    </section>
  );
}
