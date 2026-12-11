import { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import { Routes, Route, Navigate, Link, useNavigate, useLocation, useParams } from 'react-router-dom';
import GlobalBar from './GlobalBar';
import { BrandMark, AsciiLoader } from './term';
import { TOPBAR_H, contentColumn } from './ui';
import apiCache from './apiCache';
import { getToken, setToken, clearToken } from './tokenStore';
import { flash } from './flash';
import { startPresence, stopPresence } from './presence';
import AuthBackdrop, { AppBackdrop } from './AuthBackdrop';
import { AuthCard, EmailVerifyView } from './AuthScreens';
import { useSiteLock } from './siteLock';
import { useAuthZoom } from './authScale';

const CSSkins = lazy(() => import('./CSSkins'));
const ProfilePageView = lazy(() => import('./ProfilePageView'));
const ProfileEditPage = lazy(() => import('./ProfileEditPage'));
const AdminPanel = lazy(() => import('./AdminPanel'));
const ModeratorPanel = lazy(() => import('./ModeratorPanel'));
const SocialFeed = lazy(() => import('./SocialFeed'));
const Finance = lazy(() => import('./Finance'));
const HomePage = lazy(() => import('./HomePage'));
const FriendsPage = lazy(() => import('./FriendsPage'));
const DevTools = lazy(() => import('./DevTools'));
const SettingsPage = lazy(() => import('./SettingsPage'));

function ProfileRoute({ authUsername, authToken, shellProps }) {
  const { username } = useParams();
  const viewUser = username || null;
  return <PageShell {...shellProps}><ProfilePageView authUsername={authUsername} viewUsername={viewUser} authToken={authToken}/></PageShell>;
}

// Card shared by the logged-out screens: a translucent panel with a monospace header strip that echoes the ASCII backdrop.
// It's defined at module scope so the inputs inside it keep focus while the user types.
// Shown above the sign-in card while the site is locked: a calm status notice (amber, not an error)
function LockNotice({ message }) {
  return (
    <div role="status" className="w-full mb-3 rounded-lg border border-amber-500/30 bg-zinc-950/80 backdrop-blur-md overflow-hidden">
      <p className="flex items-center gap-2 px-3 h-8 border-b border-amber-500/20 font-mono text-[10px] uppercase tracking-[0.2em] text-amber-300">
        <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.8)]" />Service unavailable
      </p>
      <div className="px-3 py-2.5">
        <p className="text-xs leading-relaxed text-zinc-200 break-words">{message || 'Verumen is temporarily unavailable while we carry out maintenance.'}</p>
        <p className="text-[11px] leading-relaxed mt-1 text-zinc-500">Sign-in is limited to authorized accounts until service is restored.</p>
      </div>
    </div>
  );
}

// Full-screen notice for signed-in accounts (other than developers) while the site is locked
function LockScreen({ message, onSignOut }) {
  const authZoom = useAuthZoom();
  return (
    <div className="relative flex h-screen items-center justify-center bg-zinc-950 text-white overflow-hidden">
      <AuthBackdrop />
      <div className="relative w-full max-w-[20.25rem] sm:max-w-[18.5rem] mx-4" style={{ zoom: authZoom }}>
        <AuthCard center>
          <div className="w-11 h-11 rounded-full border border-amber-500/40 bg-amber-500/10 text-amber-400 flex items-center justify-center mx-auto mb-4">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
          </div>
          <h1 className="text-base font-semibold tracking-tight mb-1.5">Service temporarily unavailable</h1>
          <p className="text-sm text-zinc-300 mb-1.5 break-words">{message || 'Verumen is temporarily unavailable while we carry out maintenance.'}</p>
          <p className="text-xs text-zinc-500 mb-5">We’ll be back shortly. Thank you for your patience.</p>
          <button onClick={onSignOut} className="w-full rounded-lg border border-zinc-800 bg-zinc-900/70 py-2.5 text-sm font-semibold text-zinc-300 hover:border-zinc-600 hover:text-white transition">Sign out</button>
        </AuthCard>
      </div>
    </div>
  );
}

function PageShell({ title, children }) {
  // No background here: the shared AppBackdrop (rendered once, behind every page) shows through
  return (
    <div className="flex flex-col h-screen text-white overflow-hidden" style={{ paddingTop: TOPBAR_H }}>
      {title && <div className={`px-8 py-3 border-b shrink-0 border-zinc-700 bg-zinc-900`}><h1 className="text-base font-bold">{title}</h1></div>}
      {children}
    </div>
  );
}

// Per-user data kept in localStorage. Wiped whenever a session ends or a different user's
// session is found, so the next person on a shared browser never starts from someone else's data.
// 'portfolio' / 'baseCurrency' / 'hidePortfolioValues' are left over from the removed stock portfolio
const USER_STORAGE_KEYS = ['auth_user', 'auth_role', 'portfolio', 'baseCurrency', 'hidePortfolioValues'];
const USER_STORAGE_PREFIXES = ['steam_inv_cache'];
function clearUserStorage() {
  try {
    USER_STORAGE_KEYS.forEach(k => localStorage.removeItem(k));
    Object.keys(localStorage)
      .filter(k => USER_STORAGE_PREFIXES.some(p => k.startsWith(p)))
      .forEach(k => localStorage.removeItem(k));
  } catch {
    // Storage unavailable (e.g. blocked by the browser) — then there's nothing stored to clear
  }
}

export default function App() {
  const navigate = useNavigate();
  const location = useLocation();

  // ── Auth ───────────────────────────────────────────────────────────────────
  // Start in 'loading' when a stored username exists so we can verify the
  // session via the HttpOnly refresh cookie before showing the app.
  const siteLock = useSiteLock();
  const authZoom = useAuthZoom(); // logged-out cards keep their 1920×1080 proportions on every screen
  const [authStatus, setAuthStatus] = useState(() =>
    localStorage.getItem('auth_user') ? 'loading' : 'logged-out'
  );
  const [authUsername, setAuthUsername] = useState(() => localStorage.getItem('auth_user') || '');
  const [authToken, setAuthToken] = useState(null);
  const [authMode, setAuthMode] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('reset_token')) return 'reset-password';
    if (params.get('email_token')) return 'verify-email';
    return 'login';
  });
  // While the site is locked, signing in is the only thing possible: no sign-up, password reset or
  // email verification screens (the server refuses those requests anyway)
  useEffect(() => {
    if (!siteLock.locked) return;
    if (authMode !== 'login') setAuthMode('login');
    if (authStatus === 'no-user') setAuthStatus('logged-out');
  }, [siteLock.locked, authMode, authStatus]);
  const [resetToken] = useState(() => new URLSearchParams(window.location.search).get('reset_token') || '');
  const [emailVerifyToken] = useState(() => new URLSearchParams(window.location.search).get('email_token') || '');
  // The verify screen only renders when logged out. If the link is opened while already
  // logged in (typical for a self-service email change), verify in the background instead.
  // Online presence: live via Supabase Realtime when it's available, plus a heartbeat ping
  // (server treats <2 min as online) that keeps status working if realtime can't connect.
  useEffect(() => {
    if (authStatus === 'logged-in' && authToken && authUsername) startPresence(authUsername);
    else if (authStatus !== 'logged-in') stopPresence();
  }, [authStatus, authToken, authUsername]);
  useEffect(() => {
    if (authStatus !== 'logged-in') return;
    const beat = () => {
      const token = getToken();
      if (token && document.visibilityState === 'visible') fetch('/api/users/heartbeat', { method: 'POST', headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
    };
    beat();
    const id = setInterval(beat, 60 * 1000);
    document.addEventListener('visibilitychange', beat);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', beat); };
  }, [authStatus]);

  const emailVerifyHandled = useRef(false);
  useEffect(() => {
    if (authStatus !== 'logged-in' || !emailVerifyToken || emailVerifyHandled.current) return;
    emailVerifyHandled.current = true;
    window.history.replaceState({}, '', window.location.pathname);
    setAuthMode('login');
    fetch('/api/auth/verify-email', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: emailVerifyToken }) })
      .then(r => r.json())
      .then(d => {
        flash(d.success ? '✓ Email address confirmed' : `✗ ${d.error || 'Email verification failed'}`, 5000);
        if (d.success) window.dispatchEvent(new Event('email-verified'));
      })
      .catch(() => flash('✗ Email verification failed. Please try again.', 5000));
  }, [authStatus, emailVerifyToken]);
  const [authForm, setAuthForm] = useState({ username: '', email: '', password: '', confirmPassword: '', newPassword: '' });
  const [authError, setAuthError] = useState('');
  // Sign-in / create-account fields that are missing or invalid get a red outline instead of a message
  const [fieldErrors, setFieldErrors] = useState({});
  const [authLoading, setAuthLoading] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [sessionExpiredMsg, setSessionExpiredMsg] = useState('');
  const [userRole, setUserRole] = useState(() => localStorage.getItem('auth_role') || 'user');
  const [allowRegistration, setAllowRegistration] = useState(() => {
    const early = window.__AUTH_STATUS_DATA;
    if (early) return early.allowRegistration !== false && !early.reachedLimit;
    const cfg = window.__VERUMEN_CONFIG;
    if (cfg) return cfg.allowRegistration;
    const ls = localStorage.getItem('verumen_allowRegistration');
    return ls !== null ? ls !== 'false' : true;
  });
  // True from login (or page-load while already logged in) until first fetchAllData completes
  const [isInitializing, setIsInitializing] = useState(() =>
    !!localStorage.getItem('auth_user')
  );

  // ── Global flash notification ───────────────────────────────────────────────
  const [globalFlash, setGlobalFlash] = useState(null); // { msg, ms }
  useEffect(() => {
    const handler = e => {
      const { msg, ms = 3000 } = e.detail;
      setGlobalFlash({ msg, ms });
      setTimeout(() => setGlobalFlash(f => f?.msg === msg ? null : f), ms);
    };
    window.addEventListener('app:flash', handler);
    return () => window.removeEventListener('app:flash', handler);
  }, []);

  const globalSearchRef = useRef(null);

  // ── API helper ─────────────────────────────────────────────────────────────
  const apiFetch = useCallback(async (url, opts = {}) => {
    const token = getToken();
    const res = await fetch(url, {
      ...opts,
      credentials: 'include',
      headers: { 'Content-Type': 'application/json', ...(token ? { 'Authorization': `Bearer ${token}` } : {}), ...(opts.headers || {}) }
    });
    if (res.status === 401) {
      handleLogout('Your session has expired. Please sign in again.');
    }
    return res;
  }, []);

  // ── Token refresh ──────────────────────────────────────────────────────────
  useEffect(() => {
    const handler = () => handleLogout('Your session has expired. Please sign in again.');
    window.addEventListener('session-expired', handler);
    return () => window.removeEventListener('session-expired', handler);
  }, []);

  useEffect(() => {
    if (authStatus !== 'logged-in') return;
    // Refresh access token every 45 minutes (tokens expire after 60 min)
    const interval = setInterval(async () => {
      try {
        const res = await fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' });
        if (res.ok) {
          const data = await res.json();
          setToken(data.token);
        } else {
          handleLogout();
        }
      } catch { /* ignore */ }
    }, 45 * 60 * 1000);
    return () => clearInterval(interval);
  }, [authStatus]);


  // ── Bootstrap: single round-trip auth + data fetch ───────────────────────
  useEffect(() => {
    fetch('/api/init', { credentials: 'include', cache: 'no-store' }).then(r => r.json()).then(d => {
      // Site locked (the server refuses /api/init for everyone but developers — a developer's session gets the
      // normal answer, so reloading during a lockdown keeps them signed in): go to sign-in. Without this the
      // refusal, which has no hasUsers field, was read as "no users yet" and opened the first-account sign-up.
      if (d.locked) { setAuthMode('login'); setAuthStatus('logged-out'); return; }
      const val = d.allowRegistration !== false && !d.reachedLimit;
      setAllowRegistration(val);
      localStorage.setItem('verumen_allowRegistration', String(val));
      // Only an explicit "no users" answer means first-time setup (an error response must never open sign-up)
      if (d.hasUsers === false) { setAuthStatus('no-user'); setAuthMode('signup'); return; }
      if (!d.ok) {
        // Session gone (expired / revoked) — drop the previous user's cached data too,
        // including what was already loaded into state from localStorage at mount
        clearUserStorage();
        setAuthStatus('logged-out');
        return;
      }
      // Cookie belongs to a different user than the cached data (e.g. left over from before this fix)
      if (localStorage.getItem('auth_user') && localStorage.getItem('auth_user') !== d.username) {
        clearUserStorage();
      }
      setToken(d.token);
      setAuthToken(d.token);
      setAuthUsername(d.username);
      setUserRole(d.role || 'user');
      localStorage.setItem('auth_user', d.username);
      localStorage.setItem('auth_role', d.role || 'user');
      if (Array.isArray(d.feed)) apiCache.set('/api/feed', d.feed);
      if (d.friends) apiCache.set('/api/friends', d.friends);
      if (Array.isArray(d.announcements)) apiCache.set('/api/announcements', d.announcements);
      setAuthStatus('logged-in');
    }).catch(() => setAuthStatus('logged-out'));
  }, []);

  // Re-fetch registration status when returning to this tab while logged out
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      if (getToken()) return;
      fetch('/api/auth/status', { cache: 'no-store' }).then(r => r.json()).then(d => {
        const val = d.allowRegistration !== false && !d.reachedLimit;
        setAllowRegistration(val); localStorage.setItem('verumen_allowRegistration', String(val));
        if (!val) setAuthMode(m => m === 'signup' ? 'login' : m);
      }).catch(() => {});
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, []);

  // Keep allowRegistration in sync when admin changes it (same session or other tabs)
  useEffect(() => {
    const handler = (e) => {
      const val = e.detail?.allowRegistration;
      if (typeof val === 'boolean') {
        setAllowRegistration(val); localStorage.setItem('verumen_allowRegistration', String(val));
        if (!val) setAuthMode(m => m === 'signup' ? 'login' : m);
      }
    };
    const storageHandler = (e) => {
      if (e.key !== 'verumen_allowRegistration') return;
      fetch('/api/auth/status').then(r => r.json()).then(d => {
        const val = d.allowRegistration !== false && !d.reachedLimit;
        setAllowRegistration(val); localStorage.setItem('verumen_allowRegistration', String(val));
        if (!val) setAuthMode(m => m === 'signup' ? 'login' : m);
      }).catch(() => {});
    };
    window.addEventListener('settings-changed', handler);
    window.addEventListener('storage', storageHandler);
    return () => {
      window.removeEventListener('settings-changed', handler);
      window.removeEventListener('storage', storageHandler);
    };
  }, []);

  const handleAuth = async () => {
    setAuthError('');
    // Check every field first and outline the ones that are wrong (same rules as the server)
    const bad = {};
    if (authMode === 'signup') {
      if (!/^[a-zA-Z0-9_]{3,20}$/.test(authForm.username.trim())) bad.username = true;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(authForm.email.trim())) bad.email = true;
      if (authForm.password.length < 6) bad.password = true;
      if (!authForm.confirmPassword || authForm.confirmPassword !== authForm.password) bad.confirmPassword = true;
    } else {
      if (!authForm.username.trim()) bad.username = true;
      if (!authForm.password) bad.password = true;
    }
    setFieldErrors(bad);
    if (Object.keys(bad).length) return;
    setAuthLoading(true);
    try {
      if (authMode === 'signup') {
        const res = await fetch('/api/auth/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: authForm.username, password: authForm.password, email: authForm.email.trim() }) });
        const data = await res.json();
        if (!res.ok) {
          const msg = String(data.error || '');
          setFieldErrors({ username: /username/i.test(msg), email: /email/i.test(msg), password: /password/i.test(msg) });
          setAuthError(msg); setAuthLoading(false); return;
        }
        setAuthMode('verify-pending');
      } else {
        const res = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: authForm.username, password: authForm.password }) });
        const data = await res.json();
        if (!res.ok) { setAuthError(data.error); setAuthLoading(false); return; }
        localStorage.setItem('auth_user', data.username);
        localStorage.setItem('auth_role', data.role || 'user');
        setToken(data.token);
        setAuthToken(data.token);
        setAuthUsername(data.username); setUserRole(data.role || 'user'); setIsInitializing(true); setAuthStatus('logged-in');
        setUserRole(data.role || 'user');
      }
    } catch { setAuthError('Connection error.'); }
    setAuthLoading(false);
  };

  // "Create an account": ask the server first, so a link left over from before registration was closed never
  // opens the sign-up form (not even for a moment). Closed → the link is swapped for the "closed" notice instead.
  const openSignup = async () => {
    let open = true;
    try {
      const d = await fetch('/api/auth/status', { cache: 'no-store' }).then(r => r.json());
      open = d.allowRegistration !== false && !d.reachedLimit;
    } catch { /* offline: let the server refuse the sign-up itself */ }
    setAllowRegistration(open); localStorage.setItem('verumen_allowRegistration', String(open));
    if (!open) return;
    setAuthMode('signup'); setAuthError(''); setFieldErrors({});
    setAuthForm({ username: '', email: '', password: '', confirmPassword: '', newPassword: '' });
  };

  const handleForgotPassword = async () => {
    setAuthError('');
    const email = (authForm.email || '').trim();
    // A missing or malformed address outlines the field (server errors still show as a message)
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { setFieldErrors({ email: true }); return; }
    setFieldErrors({});
    setAuthLoading(true);
    try {
      const res = await fetch('/api/auth/forgot-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) });
      // The server answers "success" whether or not the address has an account; anything else is a real error
      if (!res.ok) { const d = await res.json().catch(() => ({})); setAuthError(d.error || 'Something went wrong. Please try again.'); setAuthLoading(false); return; }
      setAuthMode('forgot-sent');
    } catch { setAuthError('Connection error.'); }
    setAuthLoading(false);
  };

  const handleResetPassword = async () => {
    setAuthError('');
    // Too short, or a confirmation that's empty / doesn't match: outline those fields
    const bad = {};
    if (authForm.password.length < 6) bad.password = true;
    if (!authForm.confirmPassword || authForm.confirmPassword !== authForm.password) bad.confirmPassword = true;
    setFieldErrors(bad);
    if (Object.keys(bad).length) return;
    setAuthLoading(true);
    try {
      const res = await fetch('/api/auth/reset-password', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: resetToken, password: authForm.password }) });
      const data = await res.json();
      if (!res.ok) { setAuthError(data.error || 'Reset failed.'); setAuthLoading(false); return; }
      window.history.replaceState({}, '', '/');
      setAuthMode('login');
      setAuthForm(f => ({ ...f, password: '', confirmPassword: '' }));
      setSessionExpiredMsg('Password updated — please sign in.');
    } catch { setAuthError('Connection error.'); }
    setAuthLoading(false);
  };

  const handleLogout = (msg = '') => {
    clearToken();
    setAuthToken(null);
    clearUserStorage();
    setAuthStatus('logged-out'); setAuthUsername('');
    setAuthMode('login');
    setAuthForm({ username: '', password: '', confirmPassword: '', newPassword: '' });
    navigate('/');
    setUserRole('user');
    apiCache.bust('/api/cs/'); apiCache.bust('/api/users/'); apiCache.del('/api/announcements'); apiCache.del('/api/feed'); apiCache.del('/api/friends'); apiCache.del('/api/documents'); apiCache.del('/api/capital');
    fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
    if (msg) setSessionExpiredMsg(msg);
    fetch('/api/auth/status').then(r => r.json()).then(d => {
      const val = d.allowRegistration !== false && !d.reachedLimit;
      setAllowRegistration(val); localStorage.setItem('verumen_allowRegistration', String(val));
      if (!val) setAuthMode('login');
    }).catch(() => {});
  };

  const handleNavigate = (dest, param = null) => {
    const map = { home:'/home', skins:'/skins/overview', social:'/feed', friends:'/friends', profile:'/user', admin:'/adminpanel', moderator:'/moderatorpanel' };
    if (dest === 'view-profile' && param) navigate(`/user/${param}`);
    else navigate(map[dest] || '/');
  };

  // ── Data prefetch ──────────────────────────────────────────────────────────
  // After login, warm the caches the first pages read from, then reveal the app
  useEffect(() => {
    if (!authUsername || authStatus !== 'logged-in') return;
    const get = url => apiFetch(url).then(r => (r.ok ? r.json() : null)).catch(() => null);
    const cached = url => (apiCache.has(url) ? Promise.resolve(null) : get(url));
    (async () => {
      const [feedRes, friendsRes, csInvRes, csPnlRes, csSetRes, annRes, profRes] = await Promise.all([
        cached('/api/feed'),
        cached('/api/friends'),
        cached('/api/cs/inventory'),
        cached('/api/cs/pnl'),
        cached('/api/cs/settings'),
        cached('/api/announcements'),
        cached(`/api/users/${authUsername}/profile`),
      ]);
      if (Array.isArray(feedRes)) apiCache.set('/api/feed', feedRes);
      if (friendsRes && typeof friendsRes === 'object') apiCache.set('/api/friends', friendsRes);
      if (Array.isArray(csInvRes)) apiCache.set('/api/cs/inventory', csInvRes);
      if (csPnlRes && typeof csPnlRes === 'object') apiCache.set('/api/cs/pnl', csPnlRes);
      if (csSetRes && typeof csSetRes === 'object') apiCache.set('/api/cs/settings', csSetRes);
      if (Array.isArray(annRes)) apiCache.set('/api/announcements', annRes);
      if (profRes && typeof profRes === 'object' && !profRes.error) apiCache.set(`/api/users/${authUsername}/profile`, profRes);
      setIsInitializing(false);

      // Preload friends' profile data in background
      (friendsRes?.friends || []).forEach(friend => {
        if (!apiCache.has(`/api/users/${friend.username}/profile`)) {
          get(`/api/users/${friend.username}/profile`).then(data => {
            if (data && typeof data === 'object' && !data.error) apiCache.set(`/api/users/${friend.username}/profile`, data);
          });
        }
      });
    })();
  }, [authUsername, authStatus, apiFetch]);


  // Shortcuts
  useEffect(() => {
    const hkd = e => {
      if (e.code === 'Space' && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA' && document.activeElement.tagName !== 'SELECT' && document.activeElement.tagName !== 'BUTTON') {
        e.preventDefault();
        if (globalSearchRef.current) { globalSearchRef.current.focus(); globalSearchRef.current.select(); }
      }
      if (e.key === '/' && document.activeElement.tagName !== 'INPUT' && document.activeElement.tagName !== 'TEXTAREA') {
        e.preventDefault();
        if (globalSearchRef.current) { globalSearchRef.current.focus(); }
      }
      if (e.key === 'Escape' && globalSearchRef.current) globalSearchRef.current.blur();
    };
    document.addEventListener('keydown', hkd);
    return () => document.removeEventListener('keydown', hkd);
  }, []);

  useEffect(() => { document.title = 'Verumen'; }, []);

  // ── Pages ─────────────────────────────────────────────────────────────
  // Build stable shell props so PageShell (defined at module scope) preserves child component state across App re-renders
  const shellProps = { authUsername, onNavigate: handleNavigate, onLogout: handleLogout, userRole, searchInputRef: globalSearchRef };


  // ── Auth screens ────────────────────────────────────────────────────────────
  if (authStatus === 'loading') return (
    <div className="fixed inset-0 bg-[#0e0e10]">
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2">
        <AsciiLoader cells={7} className="text-emerald-400 text-lg" />
      </div>
    </div>
  );

  if (authStatus !== 'logged-in' && location.pathname.match(/^\/user\/[^/]+$/)) {
    const viewUsername = location.pathname.split('/').pop().replace('@', '');
    return (
      <div className="fixed inset-0 bg-zinc-950 text-white overflow-y-auto">
        <header className="fixed inset-x-0 top-0 bg-zinc-950/85 backdrop-blur-md border-b border-zinc-800/90 z-50" style={{ height: TOPBAR_H }}>
          <div className={`${contentColumn} h-full px-6 flex items-center`}>
            <a href="/" aria-label="Verumen home"><BrandMark /></a>
          </div>
        </header>
        <div style={{ paddingTop: TOPBAR_H }}>
          <ProfilePageView authUsername={authUsername} viewUsername={viewUsername} authToken={authToken} />
        </div>
      </div>
    );
  }

  if (authStatus !== 'logged-in') {
    const isSignup = authMode === 'signup';
    const isForgot = authMode === 'forgot-password';
    const isForgotSent = authMode === 'forgot-sent';
    const isReset = authMode === 'reset-password';
    const isVerifyEmail = authMode === 'verify-email';

    const authBackground = (
      <>
        {/* Fills the screen behind the auth card (a flex child would get zero width and clip the animation) */}
        <AuthBackdrop />
        {/* Raised below lg so it doesn't run into the contact line on narrower screens */}
        <p className="fixed inset-x-0 bottom-11 lg:bottom-4 mx-auto max-w-xl px-4 text-center text-[11px] italic tracking-wide leading-relaxed text-zinc-400 pointer-events-none select-none z-40">
          {/* Dark, blurred backing keeps it readable over the ASCII backdrop */}
          <span className="inline-block px-3 py-1 rounded-md bg-zinc-950/80 backdrop-blur-sm">
            Verumen operates independently and is not affiliated with any other entity.
          </span>
        </p>
        <p className="fixed bottom-4 inset-x-0 text-center sm:inset-x-auto sm:right-5 sm:text-right text-xs text-zinc-500 pointer-events-none select-none z-50">Issues? contact: <a href="mailto:w@verumen.com" className="text-zinc-400 hover:text-zinc-300 transition pointer-events-auto">w@verumen.com</a></p>
      </>
    );

    if (isForgot) return (
      <div className="relative flex h-screen items-center justify-center bg-zinc-950 text-white overflow-hidden">
        {authBackground}
        <div className="relative w-full max-w-[20.25rem] sm:max-w-[18.5rem] mx-4 flex flex-col items-center" style={{ zoom: authZoom }}>
          {siteLock.locked && <LockNotice message={siteLock.message} />}
          <AuthCard>
            <h1 className="mb-4 text-center text-base font-semibold text-white tracking-tight">Forgot password?</h1>
            {authError && <div role="alert" className="flex items-start gap-2 text-left rounded-lg border border-red-500/25 bg-red-500/[0.07] px-3 py-2.5 mb-4 text-xs leading-relaxed text-red-300"><span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-red-400 shrink-0" /><span>{authError}</span></div>}
            <div className="flex flex-col gap-3">
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-600 pointer-events-none">
                  <svg className="w-4 h-4" viewBox="0 0 16 16" fill="currentColor"><path d="M0 4a2 2 0 012-2h12a2 2 0 012 2v8a2 2 0 01-2 2H2a2 2 0 01-2-2V4zm2-1a1 1 0 00-1 1v.217l7 4.2 7-4.2V4a1 1 0 00-1-1H2zm13 2.383l-4.758 2.855L15 11.114V5.383zm-.034 6.878L9.271 8.82 8 9.583 6.728 8.82l-5.694 3.44A1 1 0 002 13h12a1 1 0 00.966-.739zM1 11.114l4.758-2.876L1 5.383v5.731z"/></svg>
                </span>
                <input type="email" value={authForm.email} aria-invalid={!!fieldErrors.email} onChange={e=>{setAuthForm(f=>({...f,email:e.target.value}));setFieldErrors(fe=>({...fe,email:false}));}} onKeyDown={e=>e.key==='Enter'&&handleForgotPassword()} autoFocus placeholder="Enter your email"
                  className={`w-full pl-9 pr-4 py-2.5 rounded-lg border text-sm outline-none transition bg-zinc-900/70 text-white placeholder-zinc-600 focus:ring-2 ${fieldErrors.email ? "border-red-500/60 focus:border-red-500/70 focus:ring-red-500/10" : "border-zinc-800 focus:border-emerald-500/40 focus:ring-emerald-500/10"}`}/>
              </div>
              {/* Same height as an input, in the slot sign-in uses for the password field, so the green button
                  lines up with sign-in's */}
              <p className="flex items-center justify-center h-[calc(2.5rem+2px)] text-xs text-zinc-500">We'll send a reset link.</p>
              <button onClick={handleForgotPassword} disabled={authLoading} className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold py-2.5 rounded-lg transition text-sm mt-1">
                {authLoading ? <span className="flex items-center justify-center gap-2">Sending<AsciiLoader cells={3} className="text-white" /></span> : 'Send reset link'}
              </button>
              <button onClick={()=>{setAuthMode('login');setAuthError('');setFieldErrors({});}} className="text-sm text-center text-zinc-400 hover:text-zinc-200 transition">Back to sign in</button>
            </div>
          </AuthCard>
          <p className="mt-4 px-2.5 py-0.5 rounded-md bg-zinc-950/80 backdrop-blur-sm font-mono text-[10px] tracking-[0.2em] text-zinc-400">© {new Date().getFullYear()}</p>
        </div>
      </div>
    );

    if (authMode === 'verify-pending') return (
      <div className="relative flex h-screen items-center justify-center bg-zinc-950 text-white overflow-hidden">
        {authBackground}
        <div className="relative w-full max-w-[20.25rem] sm:max-w-[18.5rem] mx-4 flex flex-col items-center" style={{ zoom: authZoom }}>
          {siteLock.locked && <LockNotice message={siteLock.message} />}
          <AuthCard center>
            <div className="w-10 h-10 rounded-full bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center mx-auto mb-4">
              <svg className="w-5 h-5 text-emerald-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/></svg>
            </div>
            <p className="font-bold text-white mb-2">Verify your email</p>
            <p className="text-sm text-zinc-400 mb-2">Account created! A verification link has been sent to <span className="text-zinc-300">{authForm.email}</span>.</p>
            <p className="text-sm text-zinc-500 mb-6">Click the link in that email to activate your account. It expires in 24 hours.</p>
            <button onClick={()=>{setAuthMode('login');setAuthError('');setFieldErrors({});}} className="text-sm text-zinc-400 hover:text-zinc-200 transition">Back to sign in</button>
          </AuthCard>
          <p className="mt-4 px-2.5 py-0.5 rounded-md bg-zinc-950/80 backdrop-blur-sm font-mono text-[10px] tracking-[0.2em] text-zinc-400">© {new Date().getFullYear()}</p>
        </div>
      </div>
    );

    if (isForgotSent) return (
      <div className="relative flex h-screen items-center justify-center bg-zinc-950 text-white overflow-hidden">
        {authBackground}
        <div className="relative w-full max-w-[20.25rem] sm:max-w-[18.5rem] mx-4 flex flex-col items-center" style={{ zoom: authZoom }}>
          {siteLock.locked && <LockNotice message={siteLock.message} />}
          <AuthCard center>
            <div className="w-10 h-10 rounded-full bg-zinc-800 border border-zinc-700 flex items-center justify-center mx-auto mb-4">
              <svg className="w-5 h-5 text-zinc-400" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z"/></svg>
            </div>
            <p className="font-bold text-white mb-2">Check your email</p>
            <p className="text-sm text-zinc-400 mb-6">If an account exists for <span className="text-zinc-300">{authForm.email}</span>, a reset link has been sent. It expires in 10 minutes.</p>
            <button onClick={()=>{setAuthMode('login');setAuthError('');setFieldErrors({});}} className="text-sm text-zinc-400 hover:text-zinc-200 transition">Back to sign in</button>
          </AuthCard>
          <p className="mt-4 px-2.5 py-0.5 rounded-md bg-zinc-950/80 backdrop-blur-sm font-mono text-[10px] tracking-[0.2em] text-zinc-400">© {new Date().getFullYear()}</p>
        </div>
      </div>
    );

    if (isReset) return (
      <div className="relative flex h-screen items-center justify-center bg-zinc-950 text-white overflow-hidden">
        {authBackground}
        <div className="relative w-full max-w-[20.25rem] sm:max-w-[18.5rem] mx-4 flex flex-col items-center" style={{ zoom: authZoom }}>
          {siteLock.locked && <LockNotice message={siteLock.message} />}
          <AuthCard>
            <h1 className="mb-4 text-center text-base font-semibold text-white tracking-tight">Set a new password</h1>
            {authError && <div role="alert" className="flex items-start gap-2 text-left rounded-lg border border-red-500/25 bg-red-500/[0.07] px-3 py-2.5 mb-4 text-xs leading-relaxed text-red-300"><span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-red-400 shrink-0" /><span>{authError}</span></div>}
            <div className="flex flex-col gap-3">
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-600 pointer-events-none">
                  <svg className="w-4 h-4" viewBox="0 0 16 16" fill="currentColor"><path d="M11 7V5a3 3 0 00-6 0v2H4a1 1 0 00-1 1v5a1 1 0 001 1h8a1 1 0 001-1V8a1 1 0 00-1-1h-1zM6 5a2 2 0 014 0v2H6V5zm2 6a1 1 0 110-2 1 1 0 010 2z"/></svg>
                </span>
                <input type="password" value={authForm.password} aria-invalid={!!fieldErrors.password} onChange={e=>{setAuthForm(f=>({...f,password:e.target.value}));setFieldErrors(fe=>({...fe,password:false}));}} onKeyDown={e=>e.key==='Enter'&&handleResetPassword()} autoFocus placeholder="New password (6+ chars)"
                  className={`w-full pl-9 pr-4 py-2.5 rounded-lg border text-sm outline-none transition bg-zinc-900/70 text-white placeholder-zinc-600 focus:ring-2 ${fieldErrors.password ? "border-red-500/60 focus:border-red-500/70 focus:ring-red-500/10" : "border-zinc-800 focus:border-emerald-500/40 focus:ring-emerald-500/10"}`}/>
              </div>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-600 pointer-events-none">
                  <svg className="w-4 h-4" viewBox="0 0 16 16" fill="currentColor"><path d="M11 7V5a3 3 0 00-6 0v2H4a1 1 0 00-1 1v5a1 1 0 001 1h8a1 1 0 001-1V8a1 1 0 00-1-1h-1zM6 5a2 2 0 014 0v2H6V5zm2 6a1 1 0 110-2 1 1 0 010 2z"/></svg>
                </span>
                <input type="password" value={authForm.confirmPassword} aria-invalid={!!fieldErrors.confirmPassword} onChange={e=>{setAuthForm(f=>({...f,confirmPassword:e.target.value}));setFieldErrors(fe=>({...fe,confirmPassword:false}));}} onKeyDown={e=>e.key==='Enter'&&handleResetPassword()} placeholder="Confirm new password"
                  className={`w-full pl-9 pr-4 py-2.5 rounded-lg border text-sm outline-none transition bg-zinc-900/70 text-white placeholder-zinc-600 focus:ring-2 ${fieldErrors.confirmPassword ? "border-red-500/60 focus:border-red-500/70 focus:ring-red-500/10" : "border-zinc-800 focus:border-emerald-500/40 focus:ring-emerald-500/10"}`}/>
              </div>
              <button onClick={handleResetPassword} disabled={authLoading} className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold py-2.5 rounded-lg transition text-sm mt-1">
                {authLoading ? <span className="flex items-center justify-center gap-2">Updating<AsciiLoader cells={3} className="text-white" /></span> : 'Set New Password'}
              </button>
            </div>
          </AuthCard>
          <p className="mt-4 px-2.5 py-0.5 rounded-md bg-zinc-950/80 backdrop-blur-sm font-mono text-[10px] tracking-[0.2em] text-zinc-400">© {new Date().getFullYear()}</p>
        </div>
      </div>
    );

    if (isVerifyEmail) return (
      <div className="relative flex h-screen items-center justify-center bg-zinc-950 text-white overflow-hidden">
        {authBackground}
        <div className="relative w-full max-w-[20.25rem] sm:max-w-[18.5rem] mx-4 flex flex-col items-center" style={{ zoom: authZoom }}>
          {siteLock.locked && <LockNotice message={siteLock.message} />}
          <AuthCard center>
            <EmailVerifyView token={emailVerifyToken} onDone={() => { window.history.replaceState({}, '', '/'); setAuthMode('login'); setSessionExpiredMsg('Email verified — please sign in.'); }}/>
          </AuthCard>
          <p className="mt-4 px-2.5 py-0.5 rounded-md bg-zinc-950/80 backdrop-blur-sm font-mono text-[10px] tracking-[0.2em] text-zinc-400">© {new Date().getFullYear()}</p>
        </div>
      </div>
    );

    return (
      <div className="relative flex h-screen items-center justify-center bg-zinc-950 text-white overflow-hidden">
        {authBackground}

        <div className="relative w-full max-w-[20.25rem] sm:max-w-[18.5rem] mx-4 flex flex-col items-center" style={{ zoom: authZoom }}>
          {siteLock.locked && <LockNotice message={siteLock.message} />}
          <AuthCard fit={isSignup}>
            <h1 className="mb-4 text-center text-base font-semibold text-white tracking-tight">{isSignup ? 'Create account' : 'Sign in'}</h1>
            {sessionExpiredMsg && (
              <div className="flex items-start gap-3 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-3 mb-4">
                <svg className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"/></svg>
                <div>
                  <p className="text-sm font-semibold text-amber-300">Your session has expired.</p>
                  <p className="text-xs text-amber-400/80 mt-0.5">Please sign in again.</p>
                </div>
              </div>
            )}
            {authError && (
              <div role="alert" className="flex items-start gap-2 text-left rounded-lg border border-red-500/25 bg-red-500/[0.07] px-3 py-2.5 mb-4 text-xs leading-relaxed text-red-300"><span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-red-400 shrink-0" /><span>{authError}</span></div>
            )}
            <div className="flex flex-col gap-3">
              {/* Username */}
              <div>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-600 pointer-events-none">
                    <svg className="w-4 h-4" viewBox="0 0 16 16" fill="currentColor"><path d="M8 8a3 3 0 100-6 3 3 0 000 6zm-4.5 5c0-2 2-3.5 4.5-3.5s4.5 1.5 4.5 3.5H3.5z"/></svg>
                  </span>
                  <input type="text" value={authForm.username} aria-invalid={!!fieldErrors.username} onChange={e=>{setAuthForm(f=>({...f,username:e.target.value}));setFieldErrors(fe=>({...fe,username:false}));}} onKeyDown={e=>e.key==='Enter'&&handleAuth()} autoFocus placeholder="Username"
                    className={`w-full pl-9 pr-4 py-2.5 rounded-lg border text-sm outline-none transition bg-zinc-900/70 text-white placeholder-zinc-600 focus:ring-2 ${fieldErrors.username ? "border-red-500/60 focus:border-red-500/70 focus:ring-red-500/10" : "border-zinc-800 focus:border-emerald-500/40 focus:ring-emerald-500/10"}`}/>
                </div>
              </div>
              {/* Email (signup only) */}
              {isSignup && (
                <div>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-600 pointer-events-none">
                      <svg className="w-4 h-4" viewBox="0 0 16 16" fill="currentColor"><path d="M0 4a2 2 0 012-2h12a2 2 0 012 2v8a2 2 0 01-2 2H2a2 2 0 01-2-2V4zm2-1a1 1 0 00-1 1v.217l7 4.2 7-4.2V4a1 1 0 00-1-1H2zm13 2.383l-4.758 2.855L15 11.114V5.383zm-.034 6.878L9.271 8.82 8 9.583 6.728 8.82l-5.694 3.44A1 1 0 002 13h12a1 1 0 00.966-.739zM1 11.114l4.758-2.876L1 5.383v5.731z"/></svg>
                    </span>
                    <input type="email" value={authForm.email} aria-invalid={!!fieldErrors.email} onChange={e=>{setAuthForm(f=>({...f,email:e.target.value}));setFieldErrors(fe=>({...fe,email:false}));}} onKeyDown={e=>e.key==='Enter'&&handleAuth()} placeholder="Email address"
                      className={`w-full pl-9 pr-4 py-2.5 rounded-lg border text-sm outline-none transition bg-zinc-900/70 text-white placeholder-zinc-600 focus:ring-2 ${fieldErrors.email ? "border-red-500/60 focus:border-red-500/70 focus:ring-red-500/10" : "border-zinc-800 focus:border-emerald-500/40 focus:ring-emerald-500/10"}`}/>
                  </div>
                </div>
              )}
              {/* Password */}
              <div>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-600 pointer-events-none">
                    <svg className="w-4 h-4" viewBox="0 0 16 16" fill="currentColor"><path d="M11 7V5a3 3 0 00-6 0v2H4a1 1 0 00-1 1v5a1 1 0 001 1h8a1 1 0 001-1V8a1 1 0 00-1-1h-1zM6 5a2 2 0 014 0v2H6V5zm2 6a1 1 0 110-2 1 1 0 010 2z"/></svg>
                  </span>
                  <input type={showPassword?'text':'password'} value={authForm.password} aria-invalid={!!fieldErrors.password} onChange={e=>{setAuthForm(f=>({...f,password:e.target.value}));setFieldErrors(fe=>({...fe,password:false}));}} onKeyDown={e=>e.key==='Enter'&&handleAuth()} placeholder="Password"
                    className={`w-full pl-9 pr-10 py-2.5 rounded-lg border text-sm outline-none transition bg-zinc-900/70 text-white placeholder-zinc-600 focus:ring-2 ${fieldErrors.password ? "border-red-500/60 focus:border-red-500/70 focus:ring-red-500/10" : "border-zinc-800 focus:border-emerald-500/40 focus:ring-emerald-500/10"}`}/>
                  <button type="button" onClick={()=>setShowPassword(s=>!s)} className={`absolute right-3 top-1/2 -translate-y-1/2 transition ${showPassword?'text-zinc-300':'text-zinc-500 hover:text-zinc-300'}`}>
                    {showPassword
                      ? <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
                      : <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>}
                  </button>
                </div>
              </div>
              {/* Confirm password (signup) */}
              {isSignup && (
                <div>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-600 pointer-events-none">
                      <svg className="w-4 h-4" viewBox="0 0 16 16" fill="currentColor"><path d="M11 7V5a3 3 0 00-6 0v2H4a1 1 0 00-1 1v5a1 1 0 001 1h8a1 1 0 001-1V8a1 1 0 00-1-1h-1zM6 5a2 2 0 014 0v2H6V5zm2 6a1 1 0 110-2 1 1 0 010 2z"/></svg>
                    </span>
                    <input type={showConfirmPassword?'text':'password'} value={authForm.confirmPassword} aria-invalid={!!fieldErrors.confirmPassword} onChange={e=>{setAuthForm(f=>({...f,confirmPassword:e.target.value}));setFieldErrors(fe=>({...fe,confirmPassword:false}));}} onKeyDown={e=>e.key==='Enter'&&handleAuth()} placeholder="Confirm password"
                      className={`w-full pl-9 pr-10 py-2.5 rounded-lg border text-sm outline-none transition bg-zinc-900/70 text-white placeholder-zinc-600 focus:ring-2 ${fieldErrors.confirmPassword ? "border-red-500/60 focus:border-red-500/70 focus:ring-red-500/10" : "border-zinc-800 focus:border-emerald-500/40 focus:ring-emerald-500/10"}`}/>
                    <button type="button" onClick={()=>setShowConfirmPassword(s=>!s)} className={`absolute right-3 top-1/2 -translate-y-1/2 transition ${showConfirmPassword?'text-zinc-300':'text-zinc-500 hover:text-zinc-300'}`}>
                      {showConfirmPassword
                        ? <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0112 20c-7 0-11-8-11-8a18.45 18.45 0 015.06-5.94"/><path d="M9.9 4.24A9.12 9.12 0 0112 4c7 0 11 8 11 8a18.5 18.5 0 01-2.16 3.19"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
                        : <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>}
                    </button>
                  </div>
                </div>
              )}
              <button onClick={handleAuth} disabled={authLoading}
                className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold py-2.5 rounded-lg transition text-sm mt-1">
                {authLoading?<span className="flex items-center justify-center gap-2">{isSignup ? 'Creating account' : 'Signing in'}<AsciiLoader cells={3} className="text-white" /></span>:isSignup?'Create Account':'Sign In'}
              </button>
              <div className="flex flex-col items-center gap-1">
                {authStatus==='logged-out' && allowRegistration === true && isSignup && (
                  <div className="flex flex-col items-center gap-1">
                    <span className="text-sm text-zinc-400">Already have an account?</span>
                    <button onClick={()=>{setAuthMode('login');setAuthError('');setFieldErrors({});setAuthForm({username:'',email:'',password:'',confirmPassword:'',newPassword:''});setFieldErrors({});}} className="text-sm font-semibold text-zinc-400 hover:text-zinc-200 transition">Sign in</button>
                  </div>
                )}
                {!siteLock.locked && authStatus==='logged-out' && allowRegistration === true && !isSignup && (
                  <button onClick={openSignup} className="text-sm font-semibold text-center text-zinc-400 hover:text-zinc-200 transition">Create an account</button>
                )}
                {!siteLock.locked && authStatus==='logged-out' && allowRegistration === false && authMode==='login' && <p className="text-xs text-center text-zinc-400">Registration is currently closed.</p>}
                {!isSignup && !siteLock.locked && <button onClick={()=>{setAuthMode('forgot-password');setAuthError('');setFieldErrors({});setAuthForm(f=>({...f,email:''}));}} className="text-xs font-semibold text-center text-zinc-400 hover:text-zinc-200 transition">Forgot password?</button>}
              </div>
            </div>
          </AuthCard>
          <p className="mt-4 px-2.5 py-0.5 rounded-md bg-zinc-950/80 backdrop-blur-sm font-mono text-[10px] tracking-[0.2em] text-zinc-400">© {new Date().getFullYear()}</p>
        </div>
      </div>
    );
  }

  // ── Initializing screen (shown once after login until first data fetch completes) ──
  if (isInitializing) return (
    <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: '#0e0e10', zIndex: 9999 }}>
      <div style={{ position: 'absolute', top: '50%', left: '50%', transform: 'translate(-50%, -50%)' }}>
        <AsciiLoader cells={7} className="text-emerald-400 text-lg" />
      </div>
    </div>
  );

  // Locked site: everyone but developers gets the lock screen (the server refuses their requests anyway)
  if (siteLock.locked && userRole !== 'developer') return <LockScreen message={siteLock.message} onSignOut={() => handleLogout()} />;

  // ── Main App Return with Routes ─────────────────────────────────────────────
  return (
    <div className="fixed inset-0 flex overflow-hidden">
      
      {/* Dimmed, slow ASCII field behind every logged-in page (one instance, so it never restarts on navigation) */}
      <AppBackdrop />

      {/* Reminder for developers while the site is locked (everyone else sees the lock screen) */}
      {siteLock.locked && (
        <Link to="/developer/emergencyshutdown" className="fixed bottom-4 left-4 z-[60] flex items-center gap-2 px-3 py-1.5 rounded-md border border-red-500/40 bg-red-950/80 backdrop-blur-md font-mono text-[10px] uppercase tracking-[0.2em] text-red-300 hover:text-red-200 transition">
          <span className="w-1.5 h-1.5 rounded-full bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.8)] animate-pulse" />Site locked
        </Link>
      )}

      {/* GlobalBar rendered once here so it never remounts on navigation */}
      <GlobalBar authUsername={authUsername} onLogout={handleLogout} userRole={userRole} searchInputRef={globalSearchRef} />

      {/* Main content area. No z-index here: dialogs inside it (z-60) must still cover the top bar (z-50). */}
      <div className="flex-1 overflow-hidden">
        <Suspense fallback={null}>
        <Routes>
          {/* Home is where you land after signing in */}
          <Route path="/" element={<Navigate to="/home" replace/>}/>
          <Route path="/home" element={<PageShell {...shellProps}><HomePage authUsername={authUsername}/></PageShell>}/>
          <Route path="/feed" element={<PageShell {...shellProps}><SocialFeed authUsername={authUsername} onViewProfile={u=>navigate(`/user/${u}`)}/></PageShell>}/>
          <Route path="/finance" element={<Navigate to="/finance/capital" replace/>}/>
          <Route path="/finance/:section" element={<PageShell {...shellProps}><Finance authUsername={authUsername}/></PageShell>}/>
          <Route path="/friends" element={<PageShell {...shellProps}><FriendsPage authUsername={authUsername}/></PageShell>}/>
          {/* Developer tools (developer role only; the page itself shows a locked notice to everyone else) */}
          <Route path="/developer" element={<Navigate to="/developer/overview" replace/>}/>
          <Route path="/developer/:tool" element={<PageShell {...shellProps}><DevTools userRole={userRole}/></PageShell>}/>
          {/* Skins routes */}
          <Route path="/skins/overview" element={<PageShell {...shellProps}><CSSkins/></PageShell>}/>
          <Route path="/skins/inventory" element={<PageShell {...shellProps}><CSSkins/></PageShell>}/>
          <Route path="/skins/traderegistry" element={<PageShell {...shellProps}><CSSkins/></PageShell>}/>
          <Route path="/skins/performance" element={<PageShell {...shellProps}><CSSkins/></PageShell>}/>
          <Route path="/skins/summary" element={<PageShell {...shellProps}><CSSkins authUsername={authUsername}/></PageShell>}/>
          <Route path="/settings" element={<PageShell {...shellProps}><SettingsPage authUsername={authUsername}/></PageShell>}/>
          {/* The Steam link callback returns here; forward to the user's own edit page, keeping
              the steam_success / steam_error params so the result is shown */}
          <Route path="/profile/edit" element={<Navigate to={`/user/${authUsername}/edit${location.search}`} replace/>}/>
          <Route path="/user/:username/edit" element={<PageShell {...shellProps}><ProfileEditPage authUsername={authUsername}/></PageShell>}/>
          <Route path="/user" element={<ProfileRoute authUsername={authUsername} authToken={authToken} shellProps={shellProps}/>}/>
          <Route path="/user/:username" element={<ProfileRoute authUsername={authUsername} authToken={authToken} shellProps={shellProps}/>}/>

          {/* Admin routes — single wildcard prevents remount on sub-nav */}
          <Route path="/adminpanel/users" element={<Navigate to="/adminpanel/usermanagement" replace/>}/>
          <Route path="/adminpanel/*" element={<PageShell {...shellProps}><AdminPanel authUsername={authUsername} userRole={userRole}/></PageShell>}/>

          <Route path="/moderatorpanel" element={<PageShell {...shellProps}><ModeratorPanel authUsername={authUsername}/></PageShell>}/>
          <Route path="*" element={<Navigate to="/" replace/>}/>
        </Routes>
        </Suspense>
      </div>

      {/* Global flash notification — centered in content area */}
      {globalFlash && (
        <div className="fixed z-[9998] pointer-events-none flex justify-center" style={{ top: TOPBAR_H + 12, left: 0, right: 0 }}>
          {(() => {
            // Terminal-style toast: tone tag, message, and a thin bar that runs down while the toast is fully visible
            // (it empties at 75% of the lifetime, exactly when flash-toast starts fading out)
            const tone = globalFlash.msg.startsWith('✓') ? 'ok' : globalFlash.msg.startsWith('✗') ? 'err' : 'info';
            const t = {
              ok:   { tag: 'ok',   text: 'text-emerald-400', dot: 'bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.8)]', bar: 'bg-emerald-500/60' },
              err:  { tag: 'err',  text: 'text-red-400',     dot: 'bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.8)]',   bar: 'bg-red-500/60' },
              info: { tag: 'info', text: 'text-zinc-400',    dot: 'bg-zinc-400',                                       bar: 'bg-zinc-500/60' },
            }[tone];
            return (
              <div
                key={globalFlash.msg + globalFlash.ms}
                className="relative max-w-[calc(100vw-32px)] overflow-hidden rounded-lg border border-zinc-800/90 bg-zinc-950/85 backdrop-blur-md shadow-2xl shadow-black/60"
                style={{ animation: `flash-toast ${globalFlash.ms}ms ease forwards` }}
              >
                <div className="flex items-center gap-3 px-3.5 h-9 font-mono text-xs">
                  <span className={`flex items-center gap-2 text-[10px] uppercase tracking-[0.2em] ${t.text}`}>
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${t.dot}`} />{t.tag}
                  </span>
                  <span className="w-px h-3.5 bg-zinc-800" />
                  <span className="text-zinc-200 truncate">
                    {/^[✓✗] /.test(globalFlash.msg) ? globalFlash.msg.slice(2) : globalFlash.msg}
                  </span>
                </div>
                <span className={`absolute left-0 bottom-0 h-px w-full origin-left ${t.bar}`}
                  style={{ animation: `flash-timer ${Math.round(globalFlash.ms * 0.75)}ms linear forwards` }} />
              </div>
            );
          })()}
        </div>
      )}
    </div>
  );
}


