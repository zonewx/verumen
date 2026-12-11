import { useState, useEffect, useCallback } from 'react';
import { getToken } from './tokenStore';
import { termBtnGo, termInput, termLabel, Panel, Badge, Busy } from './term';

const authHeaders = () => {
  const token = getToken();
  return { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
};

// A settings block: terminal panel with the title in its header strip and the description on top of the body
function Section({ title, desc, children }) {
  return (
    <Panel title={title} bodyClassName="p-5">
      {desc && <p className="text-xs text-zinc-500 mb-4">{desc}</p>}
      {children}
    </Panel>
  );
}

function Status({ msg }) {
  if (!msg) return null;
  return <p className={`font-mono text-[11px] mt-3 ${msg.ok ? 'text-emerald-400' : 'text-red-400'}`}>{msg.text}</p>;
}

const hint = 'font-mono text-[11px] mt-1.5 text-zinc-500';
const field = 'flex items-center gap-2 px-3 py-2 rounded-lg bg-zinc-900/70 border text-sm';

function UsernameSection({ authUsername }) {
  const [newUsername, setNewUsername] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  // Root status comes from the server (decided by account id, not by name)
  const [isRootAdmin, setIsRootAdmin] = useState(false);
  useEffect(() => {
    fetch('/api/auth/me', { headers: authHeaders() }).then(r => r.json()).then(d => setIsRootAdmin(!!d.isRootAdmin)).catch(() => {});
  }, []);

  const submit = async () => {
    const name = newUsername.trim();
    if (!name) return;
    if (name === authUsername) { setMsg({ ok: false, text: 'That is already your username.' }); return; }
    if (!/^[a-zA-Z0-9_]{3,20}$/.test(name)) { setMsg({ ok: false, text: 'Use 3–20 letters, numbers or underscores.' }); return; }
    setBusy(true); setMsg(null);
    try {
      const res = await fetch(`/api/users/${encodeURIComponent(authUsername)}/username`, {
        method: 'PUT', headers: authHeaders(), body: JSON.stringify({ newUsername: name }),
      });
      const data = await res.json();
      if (!data.success) { setMsg({ ok: false, text: data.error || 'Failed to change username.' }); setBusy(false); return; }
      localStorage.setItem('auth_user', data.username);
      setMsg({ ok: true, text: 'Username changed. Reloading…' });
      // Full reload so every part of the app picks up the new name from the server
      setTimeout(() => window.location.assign('/settings'), 1200);
    } catch {
      setMsg({ ok: false, text: 'Something went wrong. Please try again.' });
      setBusy(false);
    }
  };

  return (
    <Section title="Username" desc="Your username is how you sign in and how others find you.">
      <p className="font-mono text-[11px] text-zinc-500 mb-4">current <span className="font-sans text-sm font-semibold text-white ml-1">{authUsername}</span></p>
      {isRootAdmin ? (
        <p className="font-mono text-[11px] text-zinc-500">The root admin account's username can't be changed.</p>
      ) : (
        <>
          <label className={termLabel}>New username</label>
          <div className="flex gap-2">
            <input
              value={newUsername}
              onChange={e => { setNewUsername(e.target.value); setMsg(null); }}
              onKeyDown={e => e.key === 'Enter' && submit()}
              placeholder="New username"
              maxLength={20}
              className={`${termInput} flex-1`}
            />
            <button onClick={submit} disabled={busy || !newUsername.trim()} className={`${termBtnGo} px-3 shrink-0`}>
              {busy ? <Busy label="Saving" /> : 'Change username'}
            </button>
          </div>
          <p className={hint}>3–20 characters: letters, numbers and underscores.</p>
          <Status msg={msg} />
        </>
      )}
    </Section>
  );
}

function EmailSection() {
  const [me, setMe] = useState(null);
  const [form, setForm] = useState({ email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);

  const load = useCallback(() => {
    fetch('/api/auth/me', { headers: authHeaders() }).then(r => r.json()).then(d => { if (d.username) setMe(d); }).catch(() => {});
  }, []);
  useEffect(() => {
    load();
    window.addEventListener('email-verified', load);
    return () => window.removeEventListener('email-verified', load);
  }, [load]);

  const set = key => e => { setForm(f => ({ ...f, [key]: e.target.value })); setMsg(null); };
  const canSubmit = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim()) && form.password && !busy;

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true); setMsg(null);
    try {
      const res = await fetch('/api/auth/change-email', {
        method: 'POST', headers: authHeaders(),
        body: JSON.stringify({ email: form.email.trim(), password: form.password }),
      });
      const data = await res.json();
      if (!res.ok) setMsg({ ok: false, text: data.error || 'Failed to change email.' });
      else {
        setForm({ email: '', password: '' });
        setMe(m => ({ ...m, pendingEmail: data.pendingEmail }));
        setMsg({ ok: true, text: `We sent a confirmation link to ${data.pendingEmail}. Your email changes once you click it.` });
      }
    } catch {
      setMsg({ ok: false, text: 'Something went wrong. Please try again.' });
    }
    setBusy(false);
  };

  return (
    <Section title="Email" desc="Used for password resets. A new address only takes effect after you confirm it from that inbox.">
      <div className="flex flex-col gap-2 mb-5">
        <div className={`${field} border-zinc-800`}>
          {me === null
            ? <span className="font-mono text-[11px] text-zinc-500">loading…</span>
            : me.email
              ? <><span className="flex-1 truncate text-zinc-200">{me.email}</span>{me.emailVerified && <Badge tone="green">verified</Badge>}</>
              : <span className="font-mono text-[11px] text-zinc-500">no email set</span>}
        </div>
        {me?.pendingEmail && (
          <div className={`${field} border-amber-500/30`}>
            <span className="flex-1 truncate text-zinc-400">{me.pendingEmail}</span>
            <Badge tone="amber">awaiting confirmation</Badge>
          </div>
        )}
      </div>
      <div className="flex flex-col gap-3 max-w-md">
        <div>
          <label className={termLabel}>New email</label>
          <input type="email" value={form.email} onChange={set('email')} autoComplete="email" placeholder="you@example.com" className={termInput} />
        </div>
        <div>
          <label className={termLabel}>Current password</label>
          <input type="password" value={form.password} onChange={set('password')} onKeyDown={e => e.key === 'Enter' && submit()} autoComplete="current-password" className={termInput} />
        </div>
        <div>
          <button onClick={submit} disabled={!canSubmit} className={`${termBtnGo} px-3 py-1.5`}>{busy ? <Busy label="Sending" /> : 'Change email'}</button>
        </div>
      </div>
      <Status msg={msg} />
    </Section>
  );
}

function PasswordSection() {
  const empty = { current: '', next: '', confirm: '' };
  const [form, setForm] = useState(empty);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const set = key => e => { setForm(f => ({ ...f, [key]: e.target.value })); setMsg(null); };

  const mismatch = form.confirm && form.next !== form.confirm;
  const canSubmit = form.current && form.next.length >= 6 && form.next === form.confirm && !busy;

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true); setMsg(null);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST', headers: authHeaders(),
        body: JSON.stringify({ currentPassword: form.current, newPassword: form.next }),
      });
      const data = await res.json();
      if (!res.ok) setMsg({ ok: false, text: data.error || 'Failed to change password.' });
      else { setForm(empty); setMsg({ ok: true, text: 'Password changed. Any other devices have been signed out.' }); }
    } catch {
      setMsg({ ok: false, text: 'Something went wrong. Please try again.' });
    }
    setBusy(false);
  };

  return (
    <Section title="Password" desc="Changing your password signs you out on all other devices.">
      <div className="flex flex-col gap-3 max-w-md">
        <div>
          <label className={termLabel}>Current password</label>
          <input type="password" value={form.current} onChange={set('current')} autoComplete="current-password" className={termInput} />
        </div>
        <div>
          <label className={termLabel}>New password</label>
          <input type="password" value={form.next} onChange={set('next')} autoComplete="new-password" placeholder="At least 6 characters" className={termInput} />
        </div>
        <div>
          <label className={termLabel}>Confirm new password</label>
          <input type="password" value={form.confirm} onChange={set('confirm')} onKeyDown={e => e.key === 'Enter' && submit()} autoComplete="new-password" className={termInput} />
          {mismatch && <p className="font-mono text-[11px] mt-1.5 text-red-400">passwords don't match</p>}
        </div>
        <div>
          <button onClick={submit} disabled={!canSubmit} className={`${termBtnGo} px-3 py-1.5`}>{busy ? <Busy label="Saving" /> : 'Change password'}</button>
        </div>
      </div>
      <Status msg={msg} />
    </Section>
  );
}

// Opt-in monthly email on the 25th reminding you to check in your balances in Asset management. Off by default;
// needs a verified email address. Each email also has a one-click link to turn it off.
function RemindersSection() {
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  useEffect(() => {
    fetch('/api/capital/reminders', { headers: authHeaders() })
      .then(r => r.json().then(d => ({ ok: r.ok, d })))
      .then(({ ok, d }) => (ok ? setState(d) : setMsg({ ok: false, text: d.error || 'Could not load your reminder setting.' })))
      .catch(() => setMsg({ ok: false, text: 'Could not load your reminder setting.' }));
  }, []);

  const canEnable = !!(state?.email && state?.emailVerified);
  const toggle = async () => {
    if (!state || busy) return;
    const enabled = !state.enabled;
    setBusy(true); setMsg(null);
    try {
      const res = await fetch('/api/capital/reminders', { method: 'PUT', headers: authHeaders(), body: JSON.stringify({ enabled }) });
      const d = await res.json();
      if (!res.ok) setMsg({ ok: false, text: d.error || 'Could not save your reminder setting.' });
      else { setState(s => ({ ...s, enabled: d.enabled })); setMsg({ ok: true, text: d.enabled ? `Reminders on. The next one goes to ${state.email}.` : 'Reminders off.' }); }
    } catch { setMsg({ ok: false, text: 'Something went wrong. Please try again.' }); }
    setBusy(false);
  };

  const on = !!state?.enabled;
  return (
    <Section title="Reminders" desc="Emails that help you keep your numbers up to date. Nothing is sent unless you turn it on here.">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm text-zinc-200">Monthly check-in reminder</p>
          <p className="text-xs text-zinc-500 mt-1 max-w-lg">
            An email on the {state?.day || 25}th of each month, about a week before the month ends, reminding you to update your
            balances in Asset management. Skipped when every account is already up to date that month.
          </p>
          {state && !canEnable && !on && (
            <p className="font-mono text-[11px] mt-2 text-amber-300/90">Add and verify an email address above to turn this on.</p>
          )}
        </div>
        {state === null && !msg ? <Busy label="" /> : (
          <button type="button" role="switch" aria-checked={on} aria-label="Monthly check-in reminder" onClick={toggle}
            disabled={!state || busy || (!on && !canEnable)}
            className={`relative inline-flex items-center h-5 w-9 shrink-0 mt-0.5 rounded-full border transition-colors disabled:opacity-40 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 ${on ? 'bg-emerald-500/90 border-emerald-400/60' : 'bg-zinc-800 border-zinc-700'}`}>
            <span className={`absolute top-0.5 left-0.5 w-3.5 h-3.5 bg-white rounded-full shadow-sm transition-transform duration-200 ${on ? 'translate-x-4' : 'translate-x-0'}`} />
          </button>
        )}
      </div>
      <Status msg={msg} />
    </Section>
  );
}

export default function SettingsPage({ authUsername }) {
  return (
    <div className="flex-1 min-h-0 overflow-y-auto px-6 py-8 text-white">
      <div className="max-w-3xl mx-auto w-full flex flex-col gap-4">
        <UsernameSection authUsername={authUsername} />
        <EmailSection />
        <PasswordSection />
        <RemindersSection />
      </div>
    </div>
  );
}
