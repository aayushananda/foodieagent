import type { TwiggyApp } from '../types.ts';
import { cityOf } from '../data/cities.ts';
import { img } from '../lib/images.ts';
import { rupees, shortName } from '../lib/words.ts';

export const STAGES = ['Placed', 'Accepted', 'Cooking', 'On the way', 'Delivered'] as const;

interface Props {
  app: TwiggyApp;
  phone: boolean;
  narrow: boolean;
  /** A panel is open on top. */
  quiet: boolean;
  onHome: () => void;
  onGenie: () => void;
  onLimits: () => void;
  onCities: () => void;
  /** A finger or pointer has reached the city's name. */
  onCitiesSoon: () => void;
  onPerson: () => void;
}

/** Shows only what is useful on this screen, so it never gets crowded on a phone. */
export function Header({ app, phone, narrow, quiet, onHome, onGenie, onLimits, onCities, onCitiesSoon, onPerson }: Props) {
  const front = app.scene === 'opening' || app.scene === 'results';
  const live = app.scene === 'tracking' ? [] : app.orders.filter((o) => o.stage < 4);
  const first = live[0];
  const onBill = app.bill.lines.length > 0 && app.bill.state !== 'placed' && app.scene !== 'bill' && app.scene !== 'tracking';
  const busy = !!first || onBill;
  // a phone has room for the logo, the badge and three more things at most
  const both = !!first && onBill;
  const show = {
    live: !!first && !(phone && !front && onBill),
    genie: !front,
    limits: !phone || (front ? app.scene === 'results' && !both : !(busy && (narrow || app.bill.total > 9999))),
    city: !phone || (front && !both && !(app.scene === 'results' && busy)),
  };
  // the twig stays while there is room for it
  const twig = !phone || (!busy && !narrow && app.scene !== 'results');
  return (
    <header className={`tw-top ${busy ? 'busy' : ''}`} inert={quiet}>
      <button type="button" className={`tw-logo ${twig ? '' : 'bare'}`} onClick={onHome} aria-label="Twiggy, start again">
        Twiggy
        {twig && (
          <span className="tw-twig" aria-hidden="true">
            <img src={img('twig-sh')} alt="" />
            <img src={img('twig')} alt="" />
          </span>
        )}
      </button>
      <nav className="tw-nav" aria-label="Main">
        {first && show.live && (
          <button type="button" className="tw-live" onClick={() => app.openOrder(first.id)}>
            {live.length > 1
              ? `${live.length} orders${phone ? '' : ' on the way'}`
              : phone
                ? STAGES[first.stage]
                : `${shortName(first.lines[0]?.dish.name ?? 'Your order')}, ${STAGES[first.stage].toLowerCase()}`}
          </button>
        )}
        {show.genie && (
          <button type="button" onClick={onGenie}>
            {phone ? 'Genie' : 'Ask Genie'}
          </button>
        )}
        {show.limits && (
          <button type="button" onClick={onLimits}>
            My limits
          </button>
        )}
        {show.city && (
          <button
            type="button"
            onClick={onCities}
            onPointerEnter={onCitiesSoon}
            onPointerDown={onCitiesSoon}
            onFocus={onCitiesSoon}
            aria-label={`${cityOf(app.city).name}. Change city`}
          >
            {cityOf(app.city).name}
          </button>
        )}
        {onBill && (
          <button type="button" className="tw-cart" onClick={() => app.go('bill')} aria-label={`See your order, ${rupees(app.bill.total)}`}>
            {phone ? rupees(Math.ceil(app.bill.total)) : `Your order, ${rupees(app.bill.total)}`}
          </button>
        )}
        <button type="button" className="tw-me" onClick={onPerson} aria-label={app.person ? 'Your details' : 'Sign in'}>
          {app.person ? <span>{app.person.name.slice(0, 1).toUpperCase()}</span> : phone ? <SignInIcon /> : 'Sign in'}
        </button>
      </nav>
    </header>
  );
}

function SignInIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="24"
      height="24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="8.2" r="4.2" />
      <path d="M4 20.500c1.200-4 4.200-6 8-6s6.800 2 8 6" />
    </svg>
  );
}
