import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import {
  BrandMark,
  IconAlert,
  IconCalendar,
  IconCheckCircle,
  IconEye,
  IconEyeOff,
  IconHome,
  IconLock,
  IconLogout,
  IconMail,
  IconMenu,
  IconShield,
  IconTarget,
  IconTrendingUp,
  IconUser,
  IconUsers,
  IconX,
} from './components/Icons';
import { doName, fetchLookups } from './lib/api';
import {
  clearLocalLeadData, pendingCount, syncQueue,
} from './lib/offlineQueue';
import { supabase, supabaseConfigured } from './lib/supabaseClient';
import type { AppContext, Page, Profile, Role } from './types';
import AdminPage from './pages/AdminPage';
import Dashboard from './pages/Dashboard';
import LeadDetail from './pages/LeadDetail';
import LeadsPage from './pages/LeadsPage';
import MeetingsPage from './pages/MeetingsPage';

function roleLabel(role: Role): string {
  if (role === 'master_admin') return 'Master Admin';
  if (role === 'admin') return 'Development Officer';
  return 'Agent';
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export default function App() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [blocked, setBlocked] = useState(false);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState<Page>({ name: 'dashboard' });
  const [lookups, setLookups] = useState<Omit<AppContext, 'profile' | 'refreshLookups'> | null>(null);
  const [updateReady, setUpdateReady] = useState<ServiceWorker | null>(null);
  const [unsynced, setUnsynced] = useState(0);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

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

  // Close drawer / profile modal on Escape.
  useEffect(() => {
    if (!sidebarOpen && !profileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSidebarOpen(false);
        setProfileOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [sidebarOpen, profileOpen]);

  const logout = async () => {
    const n = await pendingCount();
    if (n > 0 && !window.confirm(
      `You have ${n} unsynced lead(s) on this phone. Logging out will clear them. Continue?`)) {
      return;
    }
    await supabase.auth.signOut();
    await clearLocalLeadData(); // shared phones (TC26)
    setProfile(null);
    setPage({ name: 'dashboard' });
    setProfileOpen(false);
    setSidebarOpen(false);
  };

  if (!supabaseConfigured) {
    return (
      <div className="state-screen">
        <div className="state-card">
          <div className="row" style={{ justifyContent: 'center' }}><BrandMark size={38} /></div>
          <h1>LeadTrack</h1>
          <p>
            Supabase is not configured yet. Set <code>VITE_SUPABASE_URL</code> and{' '}
            <code>VITE_SUPABASE_ANON_KEY</code> (see README), then restart/redeploy.
          </p>
        </div>
      </div>
    );
  }
  if (loading) {
    return (
      <div className="state-screen">
        <div className="state-card">
          <div className="spinner" aria-hidden="true" />
          <p style={{ marginBottom: 0 }}>Loading LeadTrack…</p>
        </div>
      </div>
    );
  }
  if (blocked) {
    return (
      <div className="state-screen">
        <div className="state-card">
          <div className="row" style={{ justifyContent: 'center' }}><BrandMark size={38} /></div>
          <h1>Access blocked</h1>
          <p>
            This account is deactivated or has not been provisioned. Contact your
            Development Officer or the Master Admin.
          </p>
          <button type="button" className="primary" onClick={() => void logout()}>Sign out</button>
        </div>
      </div>
    );
  }
  if (!profile) return <Login />;
  if (!lookups) {
    return (
      <div className="state-screen">
        <div className="state-card">
          <div className="spinner" aria-hidden="true" />
          <p style={{ marginBottom: 0 }}>Loading workspace…</p>
        </div>
      </div>
    );
  }

  const ctx: AppContext = { profile, ...lookups, refreshLookups };
  const isAdminRole = profile.role !== 'agent';
  const nav: { name: Page['name']; label: string; icon: ReactNode }[] = [
    { name: 'dashboard', label: 'Home', icon: <IconHome size={18} /> },
    { name: 'leads', label: 'Leads', icon: <IconUsers size={18} /> },
    { name: 'meetings', label: 'Meetings', icon: <IconCalendar size={18} /> },
    ...(isAdminRole ? [{ name: 'admin' as const, label: 'Admin', icon: <IconShield size={18} /> }] : []),
  ];

  const navigate = (next: Page) => {
    setPage(next);
    setSidebarOpen(false);
    window.scrollTo({ top: 0, behavior: 'auto' });
  };

  const isActiveNav = (name: Page['name']) =>
    page.name === name || (name === 'leads' && page.name === 'lead-detail');

  const assignedDo = profile.development_officer_id
    ? doName(ctx.dos, ctx.profiles, profile.development_officer_id)
    : null;

  return (
    <div className="app-shell">
      <div
        className={`sidebar-backdrop${sidebarOpen ? ' open' : ''}`}
        onClick={() => setSidebarOpen(false)}
        aria-hidden="true"
      />

      <aside className={`sidebar${sidebarOpen ? ' open' : ''}`} aria-label="Main navigation">
        <div className="sidebar-header">
          <div className="sidebar-brand">
            <BrandMark size={30} />
            <div className="sidebar-brand-text">
              <span>LeadTrack</span>
              <span className="sidebar-brand-sub">{roleLabel(profile.role)}</span>
            </div>
          </div>
          <button
            type="button"
            className="sidebar-close"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation menu"
          >
            <IconX size={18} />
          </button>
        </div>

        <nav className="sidebar-nav">
          <div className="sidebar-section-label">Menu</div>
          {nav.map((n) => {
            const active = isActiveNav(n.name);
            return (
              <button
                key={n.name}
                type="button"
                className={`nav-item${active ? ' active' : ''}`}
                aria-current={active ? 'page' : undefined}
                onClick={() => navigate({ name: n.name } as Page)}
              >
                {n.icon}
                <span>{n.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <button
            type="button"
            className="sidebar-profile-btn"
            onClick={() => { setProfileOpen(true); setSidebarOpen(false); }}
            aria-label="View profile details"
          >
            <span className="avatar" aria-hidden="true">{initialsOf(profile.full_name)}</span>
            <span className="profile-meta">
              <span className="profile-name">{profile.full_name}</span>
              <span className="profile-role">Profile · {roleLabel(profile.role)}</span>
            </span>
          </button>
          <button
            type="button"
            className="sidebar-logout-btn"
            onClick={() => void logout()}
          >
            <IconLogout size={16} />
            <span>Log out</span>
          </button>
        </div>
      </aside>

      <div className="main-area">
        <header className="mobile-topbar">
          <button
            type="button"
            className="mobile-menu-btn"
            onClick={() => setSidebarOpen(true)}
            aria-label="Open navigation menu"
          >
            <IconMenu size={20} />
          </button>
          <div className="sidebar-brand" style={{ fontSize: '1rem' }}>
            <BrandMark size={26} />
            <span>LeadTrack</span>
          </div>
          <button
            type="button"
            className="mobile-menu-btn"
            onClick={() => setProfileOpen(true)}
            aria-label="View profile"
          >
            <IconUser size={18} />
          </button>
        </header>

        <main className="wrap">
          {updateReady && (
            <div className="banner">
              <span className="row">
                <IconCheckCircle size={18} />
                <span>A new version is available. Your unsynced leads stay safe.</span>
              </span>
              <button
                type="button"
                className="primary"
                onClick={() => updateReady.postMessage({ type: 'SKIP_WAITING' })}
              >
                Update now
              </button>
            </div>
          )}
          {unsynced > 0 && (
            <div className="banner">
              <span className="row">
                <IconAlert size={18} />
                <span>{unsynced} lead(s) waiting to sync on this phone.</span>
              </span>
            </div>
          )}

          {page.name === 'dashboard' && <Dashboard ctx={ctx} go={navigate} />}
          {page.name === 'leads' && <LeadsPage ctx={ctx} preset={page.preset} go={navigate} />}
          {page.name === 'lead-detail' && <LeadDetail ctx={ctx} leadId={page.leadId} go={navigate} />}
          {page.name === 'meetings' && <MeetingsPage ctx={ctx} />}
          {page.name === 'admin' && (isAdminRole
            ? <AdminPage ctx={ctx} />
            : (
              <div className="card">
                <h1>Access denied</h1>
                <p className="muted" style={{ marginTop: 8 }}>Agents cannot open admin pages.</p>
              </div>
            ))}
        </main>
      </div>

      {profileOpen && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="profile-modal-title"
          onClick={(e) => { if (e.target === e.currentTarget) setProfileOpen(false); }}
        >
          <div className="modal-card">
            <div className="row spread">
              <h2 id="profile-modal-title">Profile</h2>
              <button
                type="button"
                className="ghost icon-btn"
                onClick={() => setProfileOpen(false)}
                aria-label="Close profile dialog"
              >
                <IconX size={18} />
              </button>
            </div>
            <div className="modal-profile-head">
              <span className="avatar avatar-lg" aria-hidden="true">{initialsOf(profile.full_name)}</span>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: '1rem', color: 'var(--text)' }}>
                  {profile.full_name}
                </div>
                <span className="badge role" style={{ marginTop: 4 }}>{roleLabel(profile.role)}</span>
              </div>
            </div>
            <div className="profile-detail-list">
              <div className="profile-detail-row">
                <span className="muted">Email</span>
                <span style={{ fontWeight: 500, wordBreak: 'break-all' }}>{profile.email}</span>
              </div>
              <div className="profile-detail-row">
                <span className="muted">Role</span>
                <span style={{ fontWeight: 500 }}>{roleLabel(profile.role)}</span>
              </div>
              {assignedDo && assignedDo !== '—' && (
                <div className="profile-detail-row">
                  <span className="muted">Development Officer</span>
                  <span style={{ fontWeight: 500 }}>{assignedDo}</span>
                </div>
              )}
              <div className="profile-detail-row">
                <span className="muted">Account status</span>
                <span className={`badge ${profile.is_active ? 'won' : 'lost'}`}>
                  {profile.is_active ? 'Active' : 'Inactive'}
                </span>
              </div>
            </div>
            <div className="row spread">
              <button type="button" className="danger" onClick={() => void logout()}>
                <IconLogout size={16} />
                Log out
              </button>
              <button type="button" className="primary" onClick={() => setProfileOpen(false)}>
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    const { error: err } = await supabase.auth.signInWithPassword({ email, password });
    setBusy(false);
    if (err) setError('Invalid email or password.'); // generic (TC02)
  };

  return (
    <div className="login-shell">
      <section className="login-brand-panel" aria-label="About LeadTrack">
        <div className="brand-lockup">
          <BrandMark size={34} />
          <span>LeadTrack</span>
        </div>

        <div className="login-hero">
          <h2>Clear lead, meeting and target tracking.</h2>
          <p>
            A calm, focused workspace for Agents, Development Officers and
            Master Admins to stay on top of follow-ups and monthly goals.
          </p>
          <ul className="login-points">
            <li>
              <span className="login-point-icon"><IconTrendingUp size={17} /></span>
              <span>Track leads, stages and follow-ups in one place</span>
            </li>
            <li>
              <span className="login-point-icon"><IconCalendar size={17} /></span>
              <span>Schedule and manage Development Officer meetings</span>
            </li>
            <li>
              <span className="login-point-icon"><IconTarget size={17} /></span>
              <span>Monitor monthly IST targets and team progress</span>
            </li>
          </ul>
        </div>

        <div className="login-brand-footer">
          <IconShield size={15} />
          <span>Role-based access · IST monthly reporting</span>
        </div>
      </section>

      <section className="login-form-panel">
        <form className="login-card" onSubmit={submit}>
          <div className="login-mobile-brand">
            <BrandMark size={32} />
            <span>LeadTrack</span>
          </div>

          <h1>Welcome back</h1>
          <p className="login-subtitle">
            Sign in with the account your Development Officer or Master Admin
            created for you.
          </p>

          <div className="field">
            <label htmlFor="login-email">Email address</label>
            <div className="input-wrap">
              <span className="input-icon"><IconMail size={17} /></span>
              <input
                id="login-email"
                type="email"
                autoComplete="username"
                placeholder="you@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="login-password">Password</label>
            <div className="input-wrap has-trailing">
              <span className="input-icon"><IconLock size={17} /></span>
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <button
                type="button"
                className="pw-toggle"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
              >
                {showPassword ? <IconEyeOff size={18} /> : <IconEye size={18} />}
              </button>
            </div>
          </div>

          {error && (
            <div className="login-error" role="alert">
              <IconAlert size={16} />
              <span>{error}</span>
            </div>
          )}

          <button type="submit" className="primary login-submit" disabled={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>

          <div className="login-footnote">
            Accounts are admin-provisioned only. There is no public sign-up.
          </div>
        </form>
      </section>
    </div>
  );
}
