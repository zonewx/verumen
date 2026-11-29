import { useEffect, useState } from 'react';
import { getToken } from './tokenStore';
import { flash } from './flash';
import { setSiteLock } from './siteLock';
import { Panel, Badge, TermLoading, termBtnGo, termBtnDanger, termInput, termLabel, Busy } from './term';

// Developer tools → Emergency shutdown: lock the whole site in an emergency (e.g. someone got access they shouldn't have).
// The server enforces the lock; this page shows the state and changes it (password required every time).
const CONFIRM_WORD = 'LOCK';
const authHeaders = () => ({ 'Content-Type': 'application/json', ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}) });

export default function DevShutdown() {
  const [state, setState] = useState(null);       // { locked, since, by, message }
  const [loadError, setLoadError] = useState('');
  const [message, setMessage] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = () => fetch('/api/dev/lockdown', { headers: authHeaders() })
    .then(r => r.json().then(d => ({ ok: r.ok, d })))
    .then(({ ok, d }) => { if (ok) { setState(d); setLoadError(''); } else setLoadError(d.error || 'Could not load the lockdown state.'); })
    .catch(() => setLoadError('Could not load the lockdown state.'));
  useEffect(() => { load(); }, []);

  const submit = async (locked) => {
    setBusy(true); setError('');
    try {
      const res = await fetch('/api/dev/lockdown', { method: 'POST', headers: authHeaders(), body: JSON.stringify({ locked, password, message }) });
      const d = await res.json();
      if (!res.ok) { setError(d.error || 'Something went wrong.'); setBusy(false); return; }
      setState(d);
      setSiteLock(d.locked, d.message || '');
      setPassword(''); setConfirm(''); if (!locked) setMessage('');
      flash(locked ? '✓ Site locked' : '✓ Site unlocked');
    } catch { setError('Something went wrong.'); }
    setBusy(false);
  };

  if (loadError) return <Panel title="Emergency shutdown"><p className="font-mono text-xs text-red-400">{loadError}</p></Panel>;
  if (!state) return <Panel title="Emergency shutdown" flush><TermLoading label="Loading lockdown state" className="py-12" /></Panel>;

  const canLock = password && confirm.trim().toUpperCase() === CONFIRM_WORD && !busy;
  const canUnlock = password && !busy;

  return (
    <div className="flex flex-col gap-4">
      {/* Current state */}
      <Panel title="Site status" right={<Badge tone={state.locked ? 'red' : 'green'}>{state.locked ? 'Locked' : 'Online'}</Badge>}>
        {state.locked ? (
          <div className="flex flex-col gap-1.5">
            <p className="text-sm text-red-300">The site is locked. Only developer accounts can use it.</p>
            <p className="font-mono text-[11px] text-zinc-500">
              locked {state.since ? new Date(state.since).toLocaleString() : '—'}{state.by ? ` by ${state.by}` : ''}
            </p>
            {state.message && <p className="font-mono text-[11px] text-zinc-400">message: “{state.message}”</p>}
          </div>
        ) : (
          <p className="text-sm text-zinc-400">The site is online and working normally.</p>
        )}
      </Panel>

      {/* What it does */}
      <Panel title="What locking does">
        <ul className="flex flex-col gap-1.5 text-xs text-zinc-400 list-none">
          <li><span className="font-mono text-zinc-600 mr-2">01</span>The server refuses every request that isn't from a developer account, including admins and moderators.</li>
          <li><span className="font-mono text-zinc-600 mr-2">02</span>Signed-in users see a "temporarily unavailable" screen with your message. Only developers can sign in.</li>
          <li><span className="font-mono text-zinc-600 mr-2">03</span>Sign-ups, password resets and shared trade links stop working until you unlock.</li>
          <li><span className="font-mono text-zinc-600 mr-2">04</span>Every lock and unlock is written to the moderation log.</li>
          <li><span className="font-mono text-zinc-600 mr-2">05</span>Without the site: in Supabase, open the <span className="font-mono text-zinc-300">site_shutdown</span> table and tick or untick <span className="font-mono text-zinc-300">shutdown</span>. It takes effect within 30 seconds.</li>
        </ul>
      </Panel>

      {/* Lock / unlock */}
      {state.locked ? (
        <Panel title="Unlock site">
          <div className="flex flex-col gap-3 max-w-md">
            <p className="text-xs text-zinc-500">Brings the site back for everyone. People who were signed in may need to sign in again.</p>
            <div>
              <label className={termLabel}>Your password</label>
              <input type="password" value={password} onChange={e => { setPassword(e.target.value); setError(''); }} onKeyDown={e => e.key === 'Enter' && canUnlock && submit(false)} autoComplete="current-password" className={termInput} />
            </div>
            {error && <p className="font-mono text-[11px] text-red-400">{error}</p>}
            <button onClick={() => submit(false)} disabled={!canUnlock} className={`${termBtnGo} self-start px-3 py-1.5`}>{busy ? <Busy label="Unlocking" /> : 'Unlock site'}</button>
          </div>
        </Panel>
      ) : (
        <Panel title="Lock site">
          <div className="flex flex-col gap-3 max-w-md">
            <p className="text-xs text-zinc-500">Use this if someone has access they shouldn't. Everyone except developer accounts is locked out straight away.</p>
            <div>
              <label className={termLabel}>Message shown to users (optional)</label>
              <input value={message} onChange={e => setMessage(e.target.value)} maxLength={300} placeholder="Verumen is down for maintenance." className={termInput} />
            </div>
            <div>
              <label className={termLabel}>Your password</label>
              <input type="password" value={password} onChange={e => { setPassword(e.target.value); setError(''); }} autoComplete="current-password" className={termInput} />
            </div>
            <div>
              <label className={termLabel}>Type {CONFIRM_WORD} to confirm</label>
              <input value={confirm} onChange={e => setConfirm(e.target.value)} onKeyDown={e => e.key === 'Enter' && canLock && submit(true)} placeholder={CONFIRM_WORD} className={`${termInput} font-mono`} />
            </div>
            {error && <p className="font-mono text-[11px] text-red-400">{error}</p>}
            <button onClick={() => submit(true)} disabled={!canLock} className={`${termBtnDanger} self-start px-3 py-1.5`}>{busy ? <Busy label="Locking" className="text-red-300" /> : 'Lock site'}</button>
          </div>
        </Panel>
      )}
    </div>
  );
}
