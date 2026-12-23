import { createRoot } from 'react-dom/client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowUp, ArrowUpRight, ChevronDown, Clock3, Flame, Leaf, MapPin, RefreshCw, ShoppingBag, UserRound, X,
} from 'lucide-react';
import { Auth, Logo, Settings } from './account.tsx';
import { api, streamTurn, type Profile, type Tool, type View } from './api.ts';
import { Avatar, Basket, Choices, Decision, price, Receipt } from './ordering.tsx';
import plate from './plate.svg';
import './style.css';

function Modal({ close, children }: { close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} onCancel={close} onClick={e => { if (e.target === ref.current) close(); }}>{children}</dialog>;
}
const prompts = [
  { title: 'Something spicy', note: 'Under ₹300 · 30 min', text: 'Find something spicy under ₹300 in 30 minutes', icon: Flame },
  { title: 'Quick lunch', note: 'Within 25 minutes', text: 'Find lunch within 25 minutes', icon: Clock3 },
  { title: 'Veg favourites', note: 'Up to ₹350', text: 'Find vegetarian meals up to ₹350', icon: Leaf },
];
function Welcome({ send }: { send: (text: string) => void }) {
  return <div className="welcome">
    <div className="hero">
      <div><div className="eyebrow"><Avatar/> Hello, I’m Genie</div>
        <h1>What are you<br/><i>craving?</i></h1>
        <p>Tell me what you like, your budget and when you want it.</p>
      </div><img src={plate} alt=""/>
    </div>
    <h3>Try a suggestion</h3>
    <div className="prompts">{prompts.map(({ title, note, text, icon: Icon }) =>
      <button key={title} onClick={() => send(text)}>
        <Icon/><ArrowUpRight/><b>{title}</b><span>{note}</span>
      </button>)}</div>
  </div>;
}

function Chat({ profile, refresh, logout }: { profile: Profile; refresh: () => Promise<void>; logout: () => void }) {
  const [view, setView] = useState<View>();
  const [notice, setNotice] = useState('');
  const [text, setText] = useState('');
  const [pending, setPending] = useState('');
  const [reply, setReply] = useState('');
  const [sheet, setSheet] = useState<'profile' | 'basket'>();
  const [calls, setCalls] = useState<Tool[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const messages = useRef<HTMLDivElement>(null);
  const lock = useRef(false);
  const generation = useRef(0);
  const channel = useRef<BroadcastChannel | null>(null);
  const [editing, setEditing] = useState(false);
  const [local, setLocal] = useState<Record<number,string>>({});
  const disabled = !!(pending || view?.busy || view?.uncertain);
  const savingProfile = !!pending && view?.pending === 'save';

  async function read() {
    if (lock.current) return;
    const request = ++generation.current;
    try {
      const result = await api<View>('genie');
      if (!lock.current && request === generation.current) {
        setView(old => old && old.version > result.version ? old : result);
        setNotice('');
      }
    } catch (error) {
      if (lock.current || request !== generation.current) return;
      if (error instanceof Error && error.message === 'SESSION') await refresh();
      else setNotice('Could not sync. Reconnect to check the latest basket.');
    }
  }
  useEffect(() => {
    void read();
    const ch = new BroadcastChannel('twiggy-session');
    channel.current = ch;
    ch.onmessage = e => {
      if (e.data === 'session') window.location.reload();
      else if (e.data === 'account') void refresh();
      else void read();
    };
    window.addEventListener('focus', read);
    return () => { ch.close(); window.removeEventListener('focus', read); };
  }, [profile]);
  useEffect(() => {
    if (view?.busy) {
      const timer = setTimeout(read, 1500);
      return () => clearTimeout(timer);
    }
  }, [view]);
  const liveIds = view?.orders.filter(o => !['DELIVERED', 'CANCELLED'].includes(o.status)).map(o => o.id).join(',');
  useEffect(() => {
    if (!liveIds) return;
    const events = new EventSource('/api/genie/progress');
    events.addEventListener('order', event => {
      const order: View['orders'][number] = JSON.parse(event.data);
      setView(old => {
        const current = old?.orders.find(o => o.id === order.id);
        if (!old || !current || ['DELIVERED', 'CANCELLED'].includes(current.status)) return old;
        const orders = old.orders.map(o => o.id === order.id ? order : o);
        return { ...old, orders, order: orders.at(-1) };
      });
    });
    return () => events.close();
  }, [liveIds]);
  useEffect(() => {
    const scroll = messages.current;
    if (!scroll) return;
    if (!view?.history.length && !pending) { scroll.scrollTop = 0; return; }
    const options = scroll.querySelector('.choices');
    if (options && options.clientHeight > scroll.clientHeight * .7) {
      scroll.scrollTop += options.getBoundingClientRect().top - scroll.getBoundingClientRect().top - 75;
    } else scroll.scrollTop = scroll.scrollHeight;
  }, [view?.version, pending, editing]);
  async function send(message: string) {
    if (!message.trim() || !view || disabled || lock.current) return;
    generation.current++;
    lock.current = true;
    setPending(message); setReply(''); setText(''); setNotice(''); setCalls([]); setSheet(undefined); setEditing(false);
    try {
      const next = await streamTurn(message, view.version, tool => setCalls(prev => tool.status === 'working'
        ? [...prev, tool] : [...prev.slice(0,-1), tool]),
        cart => setView(old => old && { ...old, cart, quote: undefined, pending: undefined }), setReply);
      setLocal(prev => ({ ...prev, [next.version]: message }));
      setNotice('');
      if (view.pending === 'save') {
        // A streamed save reply can arrive before the fresh profile. Avoid opening
        // the preferences form with stale defaults during that interval.
        await refresh();
        channel.current?.postMessage('account');
      }
      setView(next);
      channel.current?.postMessage('sync');
    } catch {
      lock.current = false;
      await read();
      setNotice('The turn was interrupted or out of date. We refreshed without resending it.');
    } finally { lock.current = false; setPending(''); }
  }
  const settings = () => setSheet('profile');
  const close = () => setSheet(undefined);
  const basket = view && <Basket profile={profile} view={view} send={send} settings={settings}/>;
  return <div className="shell">
    <header><div className="nav">
      <Logo/>
      <button className="location" disabled={savingProfile} onClick={settings}><MapPin/>{profile.city}<ChevronDown/></button>
      <div className="nav-end"><span className="mode">{view?.provider}</span>
        <button className="mobile-cart" aria-label="Open basket" onClick={() => setSheet('basket')}><ShoppingBag/>{view?.cart.total ? price(view.cart.total) : ''}</button>
        <button className="account-icon" aria-label="Account" disabled={savingProfile} onClick={settings}><UserRound/></button>
      </div></div></header>
    <div className="workspace">
      <main className="chat">
        <div className="chat-heading"><Avatar/><strong>Genie</strong>
          <span>{view?.provider}</span>
          <button className="text" onClick={() => send('New search')} disabled={disabled || !view?.history.length}><RefreshCw/>New search</button>
        </div>
        <div className="scroll" ref={messages}>
          {!view && !notice && <p>Syncing your basket…</p>}
          {view && <fieldset disabled={disabled} className="feed">
            {!view.history.length && !pending && <Welcome send={send}/>}
            {view.history.map((line,i) => {
              const version = view.version - Math.floor((view.history.length - 1 - i) / 2);
              return <div key={i} className={'turn ' + line.role}>
                {line.role === 'genie' && <Avatar/>}
                <div>{line.role === 'user' ? local[version] ?? line.text : line.text}</div>
              </div>;
            })}
            {pending && <><div className="turn user"><div>{pending}</div></div>
              <div className="turn genie"><Avatar/>{reply || <span className="working">Checking…</span>}</div></>}
            {calls.length > 0 && <details className="trace"><summary>Tool activity · {calls.length}<ChevronDown/></summary>
              {calls.map((call,i) => <div key={i} className="between"><code>{call.tool}</code><span>{call.status}</span></div>)}</details>}
            {!pending && <>
              <Choices view={view} send={send}/>
              <Decision view={view} send={send} edit={() => { setEditing(true); input.current?.focus(); }}/>
              {editing && <div className="actions">
                <button className="secondary" onClick={() => send('Make it two')}>Make it two</button>
                <button className="secondary" onClick={() => send('Find other options')}>Find alternatives</button>
                <button className="text" onClick={() => send('Remove it')}>Remove item</button>
              </div>}
              {view.orders.map(order => <Receipt key={order.id} order={order} send={send}/>)}
            </>}
          </fieldset>}
        </div>
        {(notice || view?.uncertain || view?.provider === 'Model unavailable') && <div className="notice" role="alert">
          {notice || (view?.uncertain ? 'Checking an uncertain write. Review before continuing.' : 'Model unavailable. Use the offline demo for a test conversation.')}
          <button className="link" onClick={read}>Refresh</button></div>}
        <form className="composer" onSubmit={event => { event.preventDefault(); void send(text); }}>
          <input aria-label="Message Genie" ref={input} placeholder="Ask Genie for a meal…" value={text} maxLength={600}
            onChange={e => setText(e.target.value)} disabled={disabled || !view}/>
          <button className="send" aria-label="Send message" disabled={disabled || !text.trim()}><ArrowUp/></button>
        </form>
        <small className="foot">Simulated checkout · Review recorded allergen labels before ordering.</small>
      </main>
      <fieldset className="rail" disabled={disabled}>{basket}</fieldset>
    </div>
    {sheet && <Modal close={close}>{sheet === 'profile' ?
      <Settings profile={profile} close={close} logout={logout} onDone={async () => {
        close(); await refresh(); channel.current?.postMessage('account');
      }}/> : <fieldset className="sheet" disabled={disabled}>
        <button aria-label="Close basket" className="icon close" onClick={close}><X/></button>{basket}
      </fieldset>}
    </Modal>}
  </div>;
}

function App() {
  const [profile, setProfile] = useState<Profile | null>();
  const [failure, setFailure] = useState(false);
  async function refresh() {
    try {
      setProfile(await api<Profile>('profile')); setFailure(false);
    } catch (e) {
      if (e instanceof Error && e.message === 'SESSION') { setProfile(null); setFailure(false); }
      else setFailure(true);
    }
  }
  useEffect(() => { void refresh(); }, []);
  function notifySession() {
    const channel = new BroadcastChannel('twiggy-session');
    channel.postMessage('session');
    channel.close();
  }
  async function logout() {
    await api('auth/logout', {});
    setProfile(null);
    notifySession();
  }
  if (failure) return <button className="primary retry" onClick={refresh}>Reconnect</button>;
  return profile ? <Chat profile={profile} refresh={refresh} logout={logout}/> :
    profile === null ? <Auth onDone={async () => { notifySession(); await refresh(); }}/> : <div className="retry"><Logo/></div>;
}
createRoot(document.getElementById('root')!).render(<App/>);
