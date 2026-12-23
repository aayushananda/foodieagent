import { useEffect, useState } from 'react';
import {
  ArrowRight, BadgeCheck, Check, ChevronDown, Clock3, Leaf, Minus, Plus, ReceiptText,
  ShoppingBag, SlidersHorizontal, Sparkles, Star, Trash2, Utensils, Wallet,
} from 'lucide-react';
import type { Profile, View } from './api.ts';
import { diets } from './account.tsx';

export const price = (n: number) => '₹' + Number(n.toFixed(2)).toLocaleString('en-IN');
export type Send = (message: string) => void;
export const statusNames: Record<string, string> = {
  PLACED: 'Order placed', ACCEPTED: 'Kitchen accepted', PREPARING: 'Preparing your food',
  OUT_FOR_DELIVERY: 'Out for delivery', DELIVERED: 'Delivered', CANCELLED: 'Cancelled',
};
export function Avatar() {
  return <span className="avatar"><Sparkles size={20} strokeWidth={1.8}/></span>;
}
export function Choices({ view, send }: { view: View; send: Send }) {
  if (!view.choices.length) return null;
  return <div className="choices">{view.choices.map((meal, i) => {
    const ordinal = ['first','second','third'][i];
    const swap = view.cart.lines.length === 1;
    const different = swap && meal.restaurant !== view.cart.restaurant;
    const command = (different ? 'Switch kitchen to' : swap ? 'Swap for' : 'Add') + ' the ' + ordinal + ' one';
    return <section key={i} className="choice">
      <div className="between"><span className="option">Option {i + 1}</span><span className="rating"><Star/>{meal.rating}</span></div>
      <h3>{meal.quantity > 1 && meal.quantity + ' × '}{meal.name}</h3>
      <p>{meal.restaurant} · {meal.cuisine}</p>
      <div className="facts"><b>{price(meal.total)}</b><span><Clock3/>{meal.eta} min</span>
        <span className={meal.diet === 'veg' ? 'veg' : ''}>{meal.jain ? 'Jain-friendly' : meal.diet === 'veg' ? 'Veg' : meal.diet === 'egg' ? 'Egg' : 'Non-veg'}</span></div>
      <details><summary>{meal.blocked.length ? 'Check labels' : 'Why this fits'} <ChevronDown/></summary>
        <p>{price(meal.total)} of {price(view.cap)} · {meal.eta} min {view.etaLimit !== undefined && 'of ' + view.etaLimit + ' min'} · Spice {meal.spice}/5</p>
        <p>Listed allergens: {meal.allergens.join(', ') || 'none recorded'}. {view.avoid.length > 0 && 'Excluding ' + view.avoid.join(', ') + '.'}</p>
        <small>Based on catalog labels. Cross-contact is unknown.</small>
      </details>
      {meal.blocked.length ? <p className="error">Excluded · {meal.blocked.join(', ')}</p> :
      <button className="secondary" onClick={() => send(command)}>
        {different ? 'Switch kitchen & replace' : swap ? 'Replace item' : 'Add to basket'}<Plus/></button>}
    </section>;
  })}</div>;
}
function Lines({ cart, remove }: { cart: View['cart']; remove?: Send }) {
  return <div className="lines"><p>{cart.restaurant}</p>
    {cart.lines.map((line, i) => <div className="between" key={i}>
      <span>{line.quantity} × {line.name}</span><b>{price(line.total)}</b>
      {remove && <button className="icon" aria-label={'Remove ' + line.name}
        onClick={() => remove('Remove line ' + (i + 1))}><Trash2/></button>}
    </div>)}</div>;
}
export function Decision({ view, send, edit }: { view: View; send: Send; edit: () => void }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!view.quote) return;
    const clock = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(clock);
  }, [view.quote]);
  if (view.quote) {
    const q = view.quote;
    const expired = Date.parse(q.expires) <= now;
    const extra = view.pending === 'extra';
    return <section className={'decision' + (extra ? ' extra' : '')}>
      <div className="between"><b>{extra ? 'Confirm the amount again' : 'Review your order'}</b>
        <small>{expired ? 'Expired' : 'Until ' + new Date(q.expires).toLocaleTimeString('en-IN', {hour:'numeric',minute:'2-digit'})}</small>
      </div>
      <Lines cart={q}/>
      <div className="between grand"><strong>{price(q.total)} total</strong><span>{q.eta} min · {price(view.cap - q.total)} left</span></div>
      <div className="actions">
        <button className="primary" onClick={() => send(expired ? 'Preview' : 'Yes, place that order')}>
          {expired ? 'Refresh preview' : (extra ? 'Reconfirm ' : 'Confirm order · ') + price(q.total)}<ArrowRight/></button>
        <button className="secondary" onClick={edit}>Edit</button>
        <button className="text" onClick={() => send('Dismiss')}>Dismiss</button>
      </div>
    </section>;
  }
  if (view.pending === 'save') return <div className="actions">
    <button className="primary" onClick={() => send('Save it to my profile')}>Save to profile</button>
    <button className="secondary" onClick={() => send('No')}>This chat only</button>
  </div>;
  if (view.pending === 'cheaper' || view.pending === 'cancel') return <div className="actions">
    <button className="primary" onClick={() => send('Yes')}>{view.pending === 'cancel' ? 'Confirm cancellation' : 'Find cheaper portions'}</button>
    <button className="secondary" onClick={() => send('No')}>{view.pending === 'cancel' ? 'Keep order' : 'No thanks'}</button>
  </div>;
  return null;
}

export function Receipt({ order, send }: { order: NonNullable<View['order']>; send: Send }) {
  const closed = order.status === 'CANCELLED';
  return <section className={'receipt' + (closed ? ' closed' : '')}>
    <div className="receipt-title"><BadgeCheck/><b>{statusNames[order.status]}</b><span>{price(order.total)}</span></div>
    <Lines cart={order}/>
    <div className="between"><small>#{order.id.slice(0, 8)} · {order.eta} min quoted</small>
      {order.canCancel && <button className="text" onClick={() => send('Cancel order ' + order.id)}>Cancel order</button>}</div>
    <details><summary><ReceiptText/> Receipt <ChevronDown/></summary>
      <small>Order ID</small><code>{order.id}</code>
      <small>{new Date(order.placed).toLocaleString('en-IN')} · Simulation</small>
    </details>
  </section>;
}

export function Basket({ view, profile, send, settings }: { view: View; profile: Profile; send: Send; settings: () => void }) {
  const cart = view.cart;
  const line = cart.lines.length === 1 ? cart.lines[0] : undefined;
  return <div className="basket">
    <section className="basket-box">
      <div className="basket-title"><ShoppingBag/><h2>Your basket</h2><span>{cart.lines.reduce((n, l) => n + l.quantity, 0)}</span></div>
      {!cart.lines.length ? <div className="empty"><span><Utensils/></span>
        <h3>{view.order ? 'Ready for next time' : 'Nothing here yet'}</h3>
        <p>Meals you add will appear here for review.</p></div> :
        <>
          <Lines cart={cart} remove={line ? undefined : send}/>
          {line && <div className="between step-row"><div className="step">
            <button aria-label="Decrease quantity" disabled={line.quantity <= 1} onClick={() => send('Make it ' + (line.quantity - 1))}><Minus/></button>
            <b>{line.quantity}</b>
            <button aria-label="Increase quantity" disabled={line.quantity >= 99} onClick={() => send('Make it ' + (line.quantity + 1))}><Plus/></button>
          </div><button className="text" onClick={() => send('Remove it')}><Trash2/> Remove</button></div>}
          {view.blocked.length > 0 && <p className="error">Remove or replace items listing {view.blocked.join(', ')} to check out.</p>}
          {cart.issues.length > 0 && <p className="error">{cart.issues.join(', ').replaceAll('_',' ').toLowerCase()}</p>}
          <div className="between grand"><b>{price(cart.total)} total</b><span>{cart.eta} min</span></div>
          {!view.quote && !view.blocked.length && <button className="secondary wide" onClick={() => send('Preview')}>Review basket <ArrowRight/></button>}
        </>}
      <div className="budget"><div className="between"><span><Wallet/> Budget</span><b>{price(cart.total)} / {price(view.cap)}</b></div>
        <progress value={cart.total} max={Math.max(view.cap, .01)} aria-label="Budget used"/>
      </div>
    </section>
    <section className="pref-box"><div className="between"><span><Leaf/> Preferences</span>
      <button className="icon" aria-label="Edit preferences" onClick={settings}><SlidersHorizontal/></button></div>
      <div className="chips"><span><Check/>{diets[profile.diet]}</span>
        {view.avoid.map(a => <span key={a}>No {a.replaceAll('_',' ')}</span>)}
        {view.etaLimit !== undefined && <span>Within {view.etaLimit} min</span>}</div>
    </section>
  </div>;
}
