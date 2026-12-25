import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { fetchLookups } from './lib/api';
import {
  clearLocalLeadData, pendingCount, syncQueue,
} from './lib/offlineQueue';
import { supabase, supabaseConfigured } from './lib/supabaseClient';
import type { AppContext, Page, Profile } from './types';
import AdminPage from './pages/AdminPage';
import Dashboard from './pages/Dashboard';
import LeadDetail from './pages/LeadDetail';
import LeadsPage from './pages/LeadsPage';
import MeetingsPage from './pages/MeetingsPage';

export default function App() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState<Page>({ name: 'dashboard' });
  const [lookups, setLookups] = useState<Omit<AppContext, 'profile' | 'refreshLookups'> | null>(null);
  const [updateReady, setUpdateReady] = useState<ServiceWorker | null>(null);
  const [unsynced, setUnsynced] = useState(0);

  const refreshLookups = useCallback(async () => {
    setLookups(await fetchLookups());
  }, []);

  const loadProfile = useCallback(async () => {
    const { data: sessionData } = await supabase.auth.getSession();
    const user = sessionData.session?.user;
    if (!user) { setProfile(null); setBlocked(false); setLoading(false); return; }
    const { data } = await supabase.from('profiles').select('*').eq('id', user.id).maybeSingle();
    const p = data as Profile | null;
    if (!p || !p.is_active) {
      // Deactivated / unprovisioned account: blocked even with a live session (TC04).
      setProfile(null); setBlocked(true); setLoading(false); return;
    }
    setProfile(p); setBlocked(false);
    await refreshLookups();
    setLoading(false);
  }, [refreshLookups]);

  useEffect(() => {
    void loadProfile();
    const { data: sub } = supabase.auth.onAuthStateChange(() => { void loadProfile(); });
    return () => sub.subscription.unsubscribe();
  }, [loadProfile]);

  // Sync offline leads on reconnect / login (TC25); track unsynced count.
  useEffect(() => {
    if (!profile) return;
    const sync = async () => { await syncQueue(); setUnsynced(await pendingCount()); };
    void sync();
    window.addEventListener('online', sync);
    return () => window.removeEventListener('online', sync);
  }, [profile, page]);

  // Safe SW update: prompt first; queue in IndexedDB is untouched (TC27).
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    let reg: ServiceWorkerRegistration | undefined;
    const check = async () => {
      reg = await navigator.serviceWorker.getRegistration();
      if (reg?.waiting) setUpdateReady(reg.waiting);
      reg?.addEventListener('updatefound', () => {
        const sw = reg?.installing;
        sw?.addEventListener('statechange', () => {
          if (sw.state === 'installed' && navigator.serviceWorker.controller) {
            setUpdateReady(sw);
          }
        });
      });
    };
    void check();
    const onController = () => window.location.reload();
    navigator.serviceWorker.addEventListener('controllerchange', onController);
    return () => navigator.serviceWorker.removeEventListener('controllerchange', onController);
  }, []);

  const logout = async () => {
    const n = await pendingCount();
    if (n > 0 && !window.confirm(
      `You have ${n} unsynced lead(s) on this phone. Logging out will clear them. Continue?`)) {
      return;
    }
    await supabase.auth.signOut();
    await clearLocalLeadData(); // shared phones (TC26)
    setProfile(null); setPage({ name: 'dashboard' });
  };

  if (!supabaseConfigured) {
    return <div className="center card">
      <h1>LeadTrack</h1>
      <p>Supabase is not configured yet. Set <code>VITE_SUPABASE_URL</code> and{' '}
        <code>VITE_SUPABASE_ANON_KEY</code> (see README), then restart/redeploy.</p>
    </div>;
  }
  if (loading) return <div className="center"><p>Loading LeadTrack…</p></div>;
  if (blocked) {
    return <div className="center card">
      <h1>Access blocked</h1>
      <p>This account is deactivated or has not been provisioned. Contact your
        Development Officer or the Master Admin.</p>
      <button type="button" className="primary" onClick={() => void logout()}>Sign out</button>
    </div>;
  }
  if (!profile) return <Login />;
  if (!lookups) return <div className="center"><p>Loading…</p></div>;

  const ctx: AppContext = { profile, ...lookups, refreshLookups };
  const isAdminRole = profile.role !== 'agent';
  const nav: { name: Page['name']; label: string }[] = [
    { name: 'dashboard', label: 'Home' },
    { name: 'leads', label: 'Leads' },
    { name: 'meetings', label: 'Meetings' },
    ...(isAdminRole ? [{ name: 'admin' as const, label: 'Admin' }] : []),
  ];

  return (
    <div>
      <header className="top">
        <div className="wrap">
          <strong>LeadTrack</strong>
          <span className="row">
            <span>{profile.full_name}</span>
            <button type="button" onClick={() => void logout()}>Log out</button>
          </span>
        </div>
      </header>
      <main className="wrap">
        {updateReady && (
          <div className="banner row spread">
            <span>A new version is available. Your unsynced leads stay safe.</span>
            <button type="button" className="primary"
              onClick={() => updateReady.postMessage({ type: 'SKIP_WAITING' })}>
              Update now
            </button>
          </div>
        )}
        {unsynced > 0 && (
          <div className="banner">⚠ {unsynced} lead(s) waiting to sync on this phone.</div>
        )}
        {page.name === 'dashboard' && <Dashboard ctx={ctx} go={setPage} />}
        {page.name === 'leads' && <LeadsPage ctx={ctx} preset={page.preset} go={setPage} />}
        {page.name === 'lead-detail' && <LeadDetail ctx={ctx} leadId={page.leadId} go={setPage} />}
        {page.name === 'meetings' && <MeetingsPage ctx={ctx} />}
        {page.name === 'admin' && (isAdminRole
          ? <AdminPage ctx={ctx} />
          : <div className="card"><h1>Access denied</h1>
              <p>Agents cannot open admin pages.</p></div>)}
      </main>
      <nav className="bottom">
        {nav.map((n) => (
          <button key={n.name} type="button"
            className={page.name === n.name || (n.name === 'leads' && page.name === 'lead-detail') ? 'active' : ''}
            onClick={() => setPage({ name: n.name } as Page)}>
            {n.label}
          </button>
        ))}
      </nav>
    </div>
  );
}

function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    const { error: err } = await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (err) setError('Invalid email or password.'); // generic (TC02)
  };

  return (
    <div className="center">
      <form className="card" onSubmit={submit}>
        <h1>LeadTrack</h1>
        <p className="muted">Sign in with the account your Development Officer or
          Master Admin created for you. There is no public sign-up.</p>
        <label>Email</label>
        <input type="email" autoComplete="username" value={email}
          onChange={(e) => setEmail(e.target.value)} required />
        <label>Password</label>
        <input type="password" autoComplete="current-password" value={password}
          onChange={(e) => setPassword(e.target.value)} required />
        {error && <p className="error">{error}</p>}
        <p><button type="submit" className="primary" disabled={busy} style={{ width: '100%' }}>
          {busy ? 'Signing in…' : 'Sign in'}</button></p>
      </form>
    </div>
  );
}
