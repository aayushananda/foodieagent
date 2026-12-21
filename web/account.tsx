import { useState, type FormEvent } from 'react';
import { ArrowRight, Eye, EyeOff, Leaf, LogOut, Sprout, X } from 'lucide-react';
import { api, type Profile } from './api.ts';
import plate from './plate.svg';

export function Logo() {
  return <span className="brand"><span><Sprout size={25} strokeWidth={2.4}/></span>Twiggy</span>;
}
const cities = ['Bengaluru','Mumbai','Delhi','Hyderabad','Chennai','Pune'];
export const diets = { veg: 'Vegetarian', nonveg: 'Non-vegetarian', eggetarian: 'Eggetarian', jain: 'Jain' };
function Fields({ profile }: { profile?: Profile }) {
  return <>
    <div className="split"><label>City<select name="city" defaultValue={profile?.city}>
      {cities.map(city => <option key={city}>{city}</option>)}</select></label>
      <label>Diet<select name="diet" defaultValue={profile?.diet}>
        {Object.entries(diets).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
      </select></label></div>
    <label>Delivery address<input name="address" required maxLength={500} defaultValue={profile?.address ?? ''}
      autoComplete="street-address" placeholder="Building, street and area"/></label>
    <div className="split"><label>Allergens<input name="allergens" placeholder="Peanuts, dairy" maxLength={128}
      defaultValue={profile?.allergens.join(', ')}/></label>
      <label>Default budget (₹)<input name="budget" type="number" required min="0" step=".01" max="21474836.47"
        defaultValue={profile?.budget ?? 500}/></label></div>
    <small>Separate allergens with commas. We use the city reference point for delivery estimates.</small>
  </>;
}
function AccountForm({ profile, onDone }: { profile?: Profile; onDone: () => Promise<void> }) {
  const [signup, setSignup] = useState(false);
  const [reveal, setReveal] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const editing = !!profile;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    setError('');
    const data = Object.fromEntries(new FormData(event.currentTarget)) as Record<string, string>;
    try {
      const payload = signup || editing ? {
        ...data, budget: Number(data.budget), allergens: data.allergens!.split(',').map(x => x.trim()).filter(Boolean),
        ...(profile && profile.city === data.city && profile.address === data.address && { location: profile.location }),
      } : data;
      await api(editing ? 'profile' : signup ? 'auth/signup' : 'auth/login', payload, editing ? 'PATCH' : 'POST');
      await onDone();
    } catch (e) {
      setError(e instanceof Error && e.message !== 'SESSION' ? e.message : 'Please sign in again.');
    } finally { setPending(false); }
  }
  return <form className="account-form" onSubmit={submit}>
    <div><h1>{editing ? 'Your preferences' : signup ? 'Create your account' : 'Welcome back'}</h1>
      <p>{editing ? 'Changes require a fresh checkout preview.' : signup ? 'Tell Genie what works for you.' : 'Sign in to pick up where you left off.'}</p></div>
    {!editing && <>
      <label>Email<input name="email" type="email" required autoComplete="email" placeholder="you@example.com"/></label>
      <label>Password<span className="password">
        <input name="password" type={reveal ? 'text' : 'password'} minLength={12} maxLength={256} required
          placeholder={signup ? 'At least 12 characters' : 'Enter your password'} autoComplete={signup ? 'new-password' : 'current-password'}/>
        <button type="button" className="icon" aria-label={reveal ? 'Hide password' : 'Show password'} onClick={() => setReveal(!reveal)}>
          {reveal ? <EyeOff/> : <Eye/>}</button></span>
      </label>
    </>}
    {(signup || editing) && <Fields profile={profile}/>}
    {error && <div className="error" role="alert">{error}</div>}
    <button className="primary" disabled={pending}>{pending ? 'One moment…' : editing ? 'Save preferences' : signup ? 'Create account' : 'Sign in'}<ArrowRight/></button>
    {!editing && <p className="switch">{signup ? 'Already have an account?' : 'New to Twiggy?'}{' '}
      <button className="link" type="button" onClick={() => { setSignup(!signup); setError(''); }}>
        {signup ? 'Sign in' : 'Create an account'}</button></p>}
  </form>;
}

export function Auth({ onDone }: { onDone: () => Promise<void> }) {
  return <main className="auth">
    <div className="cover">
      <Logo/>
      <div className="cover-content">
        <h2>Good food.<br/><i>Your way.</i></h2>
        <p>Find a meal that fits your taste, time and budget with Genie.</p>
        <img src={plate} alt="A colourful bowl of paneer, cucumber and tomatoes"/>
      </div>
      <div className="caption"><Leaf/> Six cities <span>•</span> 120 kitchens <span>•</span> 3,000 dishes</div>
    </div>
    <section><AccountForm onDone={onDone}/><small className="simulation">Local simulation · No payments or real deliveries</small></section>
  </main>;
}
export function Settings({ profile, close, logout, onDone }: {
  profile: Profile; close: () => void; logout: () => void; onDone: () => Promise<void>;
}) {
  return <div className="settings">
    <button className="icon close" aria-label="Close preferences" onClick={close}><X/></button>
    <AccountForm profile={profile} onDone={onDone}/>
    <button className="logout link" onClick={logout}><LogOut/> Sign out</button>
  </div>;
}
