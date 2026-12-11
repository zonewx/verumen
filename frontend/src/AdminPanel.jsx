import { useState, useEffect, useCallback, useRef } from 'react';
import { getToken } from './tokenStore';
import { useLocation, Link } from 'react-router-dom';
import apiCache from './apiCache';
import { flash } from './flash';
import { IconX, IconRefresh, IconSearch } from './icons';
import ModLog from './ModLog';
import Select from './Select';
import AuthBackdrop from './AuthBackdrop';
import { AuthCard, EmailVerifyView } from './AuthScreens';
import { Panel, Stat, AsciiBar, TermLoading, Badge, Dot, termBtn, termBtnGo, termBtnDanger, termInput, termCard, termLabel, termStrip, noSpinner, ROLE_TONE, isStaffRole, Busy } from './term';
import { sideNavLayout, sideNavAside, sideNavMain } from './ui';


const TAB_MAP = {
  '': 'overview', 'overview': 'overview', 'database': 'database',
  'usermanagement': 'users',
  'announcements': 'announcements',
  'log': 'log',
};

// Admin sections, listed in the right-hand selector
const SECTIONS = [
  { key: 'overview', label: 'Overview', path: '/adminpanel' },
  { key: 'database', label: 'Database', path: '/adminpanel/database' },
  { key: 'users', label: 'User Management', path: '/adminpanel/usermanagement' },
  { key: 'announcements', label: 'Announcements', path: '/adminpanel/announcements' },
  { key: 'log', label: 'Log', path: '/adminpanel/log' },
  // Separate page (/developer). Shown to every admin, but only developers can open it.
  { key: 'dev', label: 'Developer tools', path: '/developer/overview', developerOnly: true },
];

export default function AdminPanel({ authUsername, userRole }) {
  const { pathname } = useLocation();
  const tab = TAB_MAP[pathname.replace(/^\/adminpanel\/?/, '')] ?? 'overview';
  const [stats, setStats] = useState(() => apiCache.get('/api/admin/stats'));
  const [announcements, setAnnouncements] = useState(() => apiCache.get('/api/announcements') || []);
  const [loading, setLoading] = useState(!apiCache.has('/api/admin/stats'));
  const [emailTemplates, setEmailTemplates] = useState([]);
  const [annOpen, setAnnOpen] = useState(false); // overview: active announcements row
  useEffect(() => {
    const tok = getToken();
    fetch('/api/admin/email-templates', { headers: { Authorization: `Bearer ${tok}` } })
      .then(r => r.ok ? r.json() : []).then(list => Array.isArray(list) && setEmailTemplates(list)).catch(() => {});
  }, []);
  // Check-in reminders overview (Asset management's monthly email)
  const [reminders, setReminders] = useState(null);
  useEffect(() => {
    fetch('/api/admin/reminders', { headers: { Authorization: `Bearer ${getToken()}` } })
      .then(r => r.json().then(d => ({ ok: r.ok, d })))
      .then(({ ok, d }) => setReminders(ok ? d : { error: d.error || 'Could not load reminders.' }))
      .catch(() => setReminders({ error: 'Could not load reminders.' }));
  }, []);

  // Test send: one template, with its sample values, to a real address (prefilled with your own)
  const [testType, setTestType] = useState('');
  const [testTo, setTestTo] = useState('');
  const [testBusy, setTestBusy] = useState(false);
  const [testMsg, setTestMsg] = useState(null);
  useEffect(() => {
    fetch('/api/auth/me', { headers: { Authorization: `Bearer ${getToken()}` } })
      .then(r => r.json()).then(d => { if (d.email) setTestTo(t => t || d.email); }).catch(() => {});
  }, []);
  const sendTestEmail = async () => {
    const type = testType || emailTemplates[0]?.type;
    if (!type || !testTo.trim()) return;
    setTestBusy(true); setTestMsg(null);
    try {
      const res = await fetch('/api/admin/test-email', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` }, body: JSON.stringify({ type, to: testTo.trim() }) });
      const d = await res.json().catch(() => ({}));
      setTestMsg(res.ok ? { ok: true, text: `Sent to ${testTo.trim()}. It can take a minute to arrive (check spam too).` } : { ok: false, text: d.error || 'Could not send the test email.' });
    } catch { setTestMsg({ ok: false, text: 'Could not send the test email.' }); }
    setTestBusy(false);
  };
  const previewEmail = async (type) => {
    const res = await fetch(`/api/admin/preview-email?type=${encodeURIComponent(type)}`, { headers: { Authorization: `Bearer ${getToken()}` } });
    if (!res.ok) { flash(`✗ Email preview failed (${res.status})`); return; }
    const url = URL.createObjectURL(new Blob([await res.text()], { type: 'text/html' }));
    window.open(url, '_blank');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };

  // User accordion + inline editing
  const [expandedUsers, setExpandedUsers] = useState(new Set());
  const [editingEmailFor, setEditingEmailFor] = useState(null);
  const [inlineEmailVal, setInlineEmailVal] = useState('');
  const [inlineEmailStatus, setInlineEmailStatus] = useState('');
  const [settingPasswordFor, setSettingPasswordFor] = useState(null);
  const [inlinePasswordVal, setInlinePasswordVal] = useState('');
  const [showInlinePassword, setShowInlinePassword] = useState(false);
  const [inlinePasswordStatus, setInlinePasswordStatus] = useState('');
  const [sendingResetFor, setSendingResetFor] = useState({});
  const [deleteModal, setDeleteModal] = useState(null); // username
  const [deletePw, setDeletePw] = useState('');
  const [deleteError, setDeleteError] = useState('');
  const [annForm, setAnnForm] = useState({ title: '', message: '', type: 'info' });
  const [settings, setSettings] = useState({ allowRegistration: true, userLimit: 0 });
  const [userLimitInput, setUserLimitInput] = useState('0');

  const [userSearch, setUserSearch] = useState('');

  // Database storage
  const [dbSize, setDbSize] = useState(null);
  const [dbSizeLoading, setDbSizeLoading] = useState(false);

  // Database browser
  const [dbTables, setDbTables] = useState([]);
  const [dbTablesLoading, setDbTablesLoading] = useState(false);
  const [selectedTable, setSelectedTable] = useState(null);
  const [tableData, setTableData] = useState(null);
  const [tableLoading, setTableLoading] = useState(false);
  const [tablePage, setTablePage] = useState(0);
  const [tableUserFilter, setTableUserFilter] = useState('');
  const [tableProfiles, setTableProfiles] = useState(null);
  const tableScrollRef = useRef(null);
  const tableSearchRef = useRef(''); // search term the table data was fetched with
  const tableReqSeq = useRef(0);

  const token = getToken();
  const h = { 'Content-Type': 'application/json', ...(token ? { 'Authorization': `Bearer ${token}` } : {}) };

  const fetchStats = useCallback(async () => {
    if (!apiCache.has('/api/admin/stats')) setLoading(true);
    try {
      const token = getToken();
      const headers = { 'Content-Type': 'application/json', ...(token ? { 'Authorization': `Bearer ${token}` } : {}) };
      const [statsRes, annRes, settingsRes] = await Promise.all([
        fetch('/api/admin/stats', { headers }).then(r => r.json()),
        fetch('/api/announcements', { headers }).then(r => r.json()),
        fetch('/api/admin/settings', { headers }).then(r => r.json()),
      ]);
      if (statsRes.error) { flash('Stats error: ' + statsRes.error); }
      else { apiCache.set('/api/admin/stats', statsRes); setStats(statsRes); }
      if (Array.isArray(annRes)) { apiCache.set('/api/announcements', annRes); setAnnouncements(annRes); }
      if (settingsRes && !settingsRes.error) {
        const limit = parseInt(settingsRes.userLimit || '0', 10);
        setSettings({ allowRegistration: settingsRes.allowRegistration !== 'false', userLimit: limit });
        setUserLimitInput(String(limit));
      }
    } catch(e) { flash('Failed to load stats: ' + e.message); }
    setLoading(false);
  }, []);

  useEffect(() => { fetchStats(); fetchDbSize(); }, []);
  useEffect(() => { if (tab === 'database') { fetchDbTables(); fetchDbSize(); } }, [tab]);

  // Database table "fullscreen" popout: closes with Esc, and whenever the table or tab changes
  const [tableFull, setTableFull] = useState(false);
  // Full-screen preview of the email verification screen: null | 'loading' | 'success' | 'error'
  const [screenPreview, setScreenPreview] = useState(null);
  useEffect(() => {
    if (!screenPreview) return;
    const onKey = e => { if (e.key === 'Escape') setScreenPreview(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [screenPreview]);
  useEffect(() => { setTableFull(false); }, [selectedTable, tab]);
  const [tableSearch, setTableSearch] = useState('');
  useEffect(() => {
    const q = tableSearch.trim();
    if (!selectedTable || selectedTable === '__storage__' || q === tableSearchRef.current) return;
    const t = setTimeout(() => { tableSearchRef.current = q; setTablePage(0); fetchTableData(selectedTable, 0, tableUserFilter); }, 300);
    return () => clearTimeout(t);
  }, [tableSearch]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!tableFull) return;
    const onKey = e => { if (e.key === 'Escape') setTableFull(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [tableFull]);

  useEffect(() => {
    const el = tableScrollRef.current;
    if (!el) return;
    const handler = e => {
      if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      // Only turn vertical wheel into sideways scroll when the table has no vertical overflow (e.g. not in fullscreen)
      if (el.scrollHeight > el.clientHeight + 1) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener('wheel', handler, { passive: false });
    return () => el.removeEventListener('wheel', handler);
  }, [tableData, selectedTable, tableFull]);

  const deleteUser = (username) => {
    setDeleteModal(username);
    setDeletePw('');
    setDeleteError('');
  };

  const confirmDeleteUser = async () => {
    setDeleteError('');
    const res = await fetch(`/api/admin/users/${deleteModal}`, { method: 'DELETE', headers: h, body: JSON.stringify({ password: deletePw }) });
    const data = await res.json();
    if (!res.ok || !data.success) { setDeleteError(data.error || 'Incorrect password'); return; }
    setDeleteModal(null); setDeletePw('');
    flash(`✓ Deleted ${deleteModal}`); fetchStats();
  };

  const setPasswordInline = async (username) => {
    if (!inlinePasswordVal || inlinePasswordVal.length < 6) { setInlinePasswordStatus('Must be 6+ characters.'); return; }
    setInlinePasswordStatus('Saving...');
    const res = await fetch(`/api/admin/users/${username}/reset-password`, { method: 'POST', headers: h, body: JSON.stringify({ newPassword: inlinePasswordVal }) });
    const data = await res.json();
    if (data.success) { setSettingPasswordFor(null); setInlinePasswordVal(''); setInlinePasswordStatus(''); flash(`✓ Password updated for ${username}`); }
    else setInlinePasswordStatus(`Error: ${data.error}`);
  };

  const sendResetLinkInline = async (username) => {
    setSendingResetFor(s => ({ ...s, [username]: 'sending' }));
    const res = await fetch(`/api/admin/users/${username}/send-reset-email`, { method: 'POST', headers: h });
    const data = await res.json();
    setSendingResetFor(s => ({ ...s, [username]: data.success ? 'sent' : 'error' }));
  };

  const saveInlineEmail = async (username) => {
    const trimmed = inlineEmailVal.trim().toLowerCase();
    if (trimmed && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) { setInlineEmailStatus('Invalid email format.'); return; }
    setInlineEmailStatus('Saving...');
    const res = await fetch(`/api/admin/users/${username}/set-email`, { method: 'POST', headers: h, body: JSON.stringify({ email: trimmed }) });
    const data = await res.json();
    if (data.success) {
      if (stats) setStats(s => ({ ...s, users: s.users.map(u => u.username === username
        ? trimmed
          ? { ...u, pendingEmail: { email: trimmed } }
          : { ...u, email: null, emailVerified: false, pendingEmail: null }
        : u) }));
      setEditingEmailFor(null);
      setInlineEmailStatus('');
      flash(data.emailSent ? `✓ Email set — verification link sent to ${trimmed}` : `✓ Email updated for ${username}`);
    } else {
      setInlineEmailStatus(`Error: ${data.error}`);
    }
  };

  const clearBio = async (username) => {
    await fetch(`/api/admin/users/${username}/clear-bio`, { method: 'POST', headers: h });
    flash(`✓ Bio cleared for ${username}`);
    fetchStats();
  };

  const postAnnouncement = async () => {
    if (!annForm.title || !annForm.message) { flash('Title and message required'); return; }
    const res = await fetch('/api/admin/announcements', { method: 'POST', headers: h, body: JSON.stringify(annForm) });
    const data = await res.json();
    if (data.success) { setAnnForm({ title: '', message: '', type: 'info' }); flash('✓ Announcement posted'); fetchStats(); }
    else flash('Error: ' + data.error);
  };

  const deleteAnnouncement = async (id) => {
    await fetch(`/api/admin/announcements/${id}`, { method: 'DELETE', headers: h });
    setAnnouncements(a => a.filter(x => x.id !== id));
    flash('✓ Announcement removed');
  };

  const toggleRegistration = async () => {
    const newVal = !settings.allowRegistration;
    setSettings(s => ({ ...s, allowRegistration: newVal }));
    const tok = getToken();
    const authH = { 'Content-Type': 'application/json', ...(tok ? { 'Authorization': `Bearer ${tok}` } : {}) };
    const res = await fetch('/api/admin/settings', { method: 'POST', headers: authH, body: JSON.stringify({ key: 'allowRegistration', value: String(newVal) }) });
    const data = await res.json();
    if (!res.ok) {
      setSettings(s => ({ ...s, allowRegistration: !newVal })); // revert
      flash(`Error: ${data.error}`);
    } else {
      window.dispatchEvent(new CustomEvent('settings-changed', { detail: { allowRegistration: newVal } }));
      localStorage.setItem('verumen_allowRegistration', String(newVal));
      flash(`✓ Registration ${newVal ? 'enabled' : 'disabled'}`);
    }
  };

  const saveUserLimit = async () => {
    const limit = Math.max(0, parseInt(userLimitInput, 10) || 0);
    setUserLimitInput(String(limit));
    setSettings(s => ({ ...s, userLimit: limit }));
    await fetch('/api/admin/settings', { method: 'POST', headers: h, body: JSON.stringify({ key: 'userLimit', value: String(limit) }) });
    flash(`✓ User limit set to ${limit === 0 ? 'unlimited' : limit}`);
  };

  const setRole = async (username, role) => {
    const res = await fetch(`/api/admin/users/${username}/set-role`, { method: 'POST', headers: h, body: JSON.stringify({ role }) });
    const data = await res.json();
    if (data.success) { flash(`✓ ${username} is now ${role}`); fetchStats(); }
    else flash('Error: ' + data.error);
  };

  const setAdminRole = async (username, role) => {
    const res = await fetch(`/api/admin/users/${username}/set-role-admin`, { method: 'POST', headers: h, body: JSON.stringify({ role }) });
    const data = await res.json();
    if (data.success) { flash(`✓ ${username} is now ${role}`); fetchStats(); }
    else flash('Error: ' + data.error);
  };

  const formatUptime = (s) => {
    const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
    return [d && `${d}d`, h && `${h}h`, `${m}m`].filter(Boolean).join(' ');
  };


  const fetchDbSize = useCallback(async () => {
    setDbSizeLoading(true);
    try {
      const tok = getToken();
      const headers = { 'Content-Type': 'application/json', ...(tok ? { 'Authorization': `Bearer ${tok}` } : {}) };
      const res = await fetch('/api/admin/db/size', { headers });
      const data = await res.json();
      if (!data.error) setDbSize(data);
    } catch { /* ignore */ }
    setDbSizeLoading(false);
  }, []);

  const fetchDbTables = useCallback(async () => {
    setDbTablesLoading(true);
    const res = await fetch('/api/admin/db/tables', { headers: h });
    const data = await res.json();
    setDbTablesLoading(false);
    if (Array.isArray(data)) setDbTables(data);
  }, []);

  const fetchTableData = useCallback(async (name, page = 0, userId = '') => {
    const seq = ++tableReqSeq.current; // only the latest request may update the table
    setTableLoading(true);
    const tok = getToken();
    const headers = { 'Content-Type': 'application/json', ...(tok ? { 'Authorization': `Bearer ${tok}` } : {}) };
    const params = new URLSearchParams({ page: String(page) });
    if (userId) { params.set('filter_col', 'user_id'); params.set('filter_val', userId); }
    if (tableSearchRef.current) params.set('q', tableSearchRef.current); // searched server-side across every page
    const res = await fetch(`/api/admin/db/table/${name}?${params}`, { headers });
    const data = await res.json();
    if (seq !== tableReqSeq.current) return;
    setTableLoading(false);
    if (!data.error) {
      setTableData(data);
      // Auto-load profiles for user filter dropdown when table has user_id column
      if (data.rows?.length && Object.keys(data.rows[0]).includes('user_id')) {
        setTableProfiles(p => {
          if (p) return p;
          const tok2 = getToken();
          const h2 = { 'Content-Type': 'application/json', ...(tok2 ? { 'Authorization': `Bearer ${tok2}` } : {}) };
          fetch('/api/admin/db/table/profiles?page=0', { headers: h2 }).then(r => r.json()).then(d => {
            if (d.rows) setTableProfiles(d.rows.map(r => ({ id: r.id, username: r.username })).filter(r => r.username));
          }).catch(() => {});
          return p; // keep null until fetch resolves
        });
      }
    }
  }, []);

  // Announcement tones: tinted border and background, matching the terminal panels
  const typeColors = {
    info: 'bg-sky-500/10 text-sky-300 border-sky-500/30',
    warning: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
    success: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
    error: 'bg-red-500/10 text-red-300 border-red-500/30',
  };
  const typeDot = { info: 'bg-sky-400', warning: 'bg-amber-400', success: 'bg-emerald-400', error: 'bg-red-400' };

  // Text shown for a table cell; objects (jsonb columns) are shown as JSON instead of [object Object]
  const cellText = v => (v !== null && typeof v === 'object') ? JSON.stringify(v) : String(v);
  const visibleRows = tableData?.rows || []; // already filtered by the server when searching

  // Database tab: storage summary and table list. Shown in the left column on wide screens, inline otherwise.
  const dbSidebar = (
    <div className="flex flex-col gap-4">

    {/* Compact storage summary — clickable */}
    <button
      onClick={() => { setSelectedTable('__storage__'); setTableData(null); }}
      className={`${termCard} w-full text-left overflow-hidden transition ${selectedTable === '__storage__' ? 'border-emerald-500/40' : 'hover:border-zinc-700'}`}
    >
      <div className={termStrip}>
        <p className="flex items-center gap-2 text-zinc-300"><Dot />Storage</p>
        <span
          role="button"
          onClick={e => { e.stopPropagation(); fetchDbSize(); }}
          className="normal-case tracking-normal text-[11px] text-zinc-500 hover:text-zinc-200 transition"
        >refresh</span>
      </div>
      {dbSizeLoading ? (
        <TermLoading className="py-4" />
      ) : dbSize ? (() => {
        const FREE_TIER_BYTES = 500 * 1024 * 1024;
        const usedPct = Math.min(100, (dbSize.dbSizeBytes / FREE_TIER_BYTES) * 100);
        const barColor = usedPct > 80 ? 'text-red-400' : usedPct > 60 ? 'text-amber-400' : 'text-emerald-400';
        return (
          <div className="px-4 py-3">
            <div className="flex items-baseline justify-between mb-2 font-mono">
              <span className="text-lg text-white">{dbSize.dbSizePretty}</span>
              <span className="text-[11px] text-zinc-500">/ 500 MB · {usedPct.toFixed(1)}%</span>
            </div>
            <AsciiBar pct={usedPct} color={barColor} />
          </div>
        );
      })() : (
        <p className="px-4 py-3 font-mono text-[11px] text-zinc-500">storage stats unavailable</p>
      )}
    </button>

    {/* Table list */}
    <div className={`${termCard} overflow-hidden`}>
      <div className={termStrip}>
        <p className="flex items-center gap-2 text-zinc-300"><Dot />Tables</p>
      </div>
      {dbTablesLoading ? (
        <TermLoading className="py-8" />
      ) : (() => {
        const sizeMap = {};
        (dbSize?.tables || []).forEach(t => { sizeMap[t.name] = t.size; });
        return (
          <div className="divide-y divide-zinc-800/70">
            {dbTables.map(t => (
              <button
                key={t.table}
                onClick={() => { setSelectedTable(t.table); setTablePage(0); setTableData(null); setTableUserFilter(''); setTableSearch(''); tableSearchRef.current = ''; fetchTableData(t.table, 0, ''); }}
                className={`w-full flex items-center justify-between px-4 py-2 text-left transition ${selectedTable === t.table ? 'bg-emerald-500/10 text-emerald-200 shadow-[inset_2px_0_0_rgba(16,185,129,0.8)]' : 'text-zinc-300 hover:bg-zinc-900/60 hover:text-white'}`}
              >
                <span className="font-mono text-xs truncate">{t.table}</span>
                <div className="flex flex-col items-end ml-2 shrink-0">
                  <span className={`font-mono text-[11px] tabular-nums ${selectedTable === t.table ? 'text-emerald-200/80' : 'text-zinc-400'}`}>
                    {t.rows === null ? '—' : t.rows.toLocaleString()} rows
                  </span>
                  {sizeMap[t.table] && (
                    <span className="font-mono text-[11px] text-zinc-600 tabular-nums">{sizeMap[t.table]}</span>
                  )}
                </div>
              </button>
            ))}
          </div>
        );
      })()}
    </div>
    </div>
  );

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      {/* Verification screen preview: the real component on the login backdrop, in a fixed state */}
      {screenPreview && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center bg-zinc-950 text-white overflow-hidden">
          <AuthBackdrop />
          <div className="absolute top-0 inset-x-0 z-10 flex items-center justify-between gap-3 px-4 h-10 border-b border-zinc-800/90 bg-zinc-950/85 backdrop-blur-md font-mono text-[10px] uppercase tracking-[0.2em] select-none">
            <span className="flex items-center gap-2 text-zinc-300"><Dot className="bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.8)]" />Preview · email verification · {screenPreview}</span>
            <span className="flex items-center gap-1.5 normal-case tracking-normal">
              {['loading', 'success', 'error'].map(st => (
                <button key={st} onClick={() => setScreenPreview(st)}
                  className={`px-2 py-0.5 rounded font-mono text-[11px] transition ${screenPreview === st ? 'bg-emerald-500/10 text-emerald-200 shadow-[inset_0_0_0_1px_rgba(16,185,129,0.3)]' : 'text-zinc-500 hover:text-zinc-200'}`}>
                  {st[0].toUpperCase() + st.slice(1)}
                </button>
              ))}
              <button onClick={() => setScreenPreview(null)} className="ml-2 text-zinc-500 hover:text-white transition" aria-label="Close preview (Esc)"><IconX size={14} /></button>
            </span>
          </div>
          <div className="relative w-full max-w-[264px] sm:max-w-[296px] mx-4 flex flex-col items-center">
            <AuthCard center>
              {/* key: remount when switching state so each one starts fresh */}
              <EmailVerifyView key={screenPreview} preview={screenPreview} onDone={() => setScreenPreview(null)} />
            </AuthCard>
          </div>
        </div>
      )}

      {/* Delete user modal */}
      {deleteModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-sm" onClick={() => setDeleteModal(null)}>
          <div className={`${termCard} bg-zinc-950/95 backdrop-blur-md p-5 w-80 shadow-2xl`} onClick={e => e.stopPropagation()}>
            <h3 className="font-mono text-[11px] uppercase tracking-[0.2em] text-red-300 mb-3 flex items-center gap-2"><Dot className="bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.8)]" />Delete user</h3>
            <p className={`text-sm mb-1 text-zinc-400`}>This will permanently delete <span className="font-semibold text-white">{deleteModal}</span> and all their data.</p>
            <p className={`text-sm mb-4 text-zinc-300`}>Enter your password to confirm.</p>
            <input type="password" value={deletePw} onChange={e => setDeletePw(e.target.value)} onKeyDown={e => e.key === 'Enter' && confirmDeleteUser()} placeholder="Your password" className={`${termInput} mb-2`} autoFocus />
            {deleteError && <p className="text-xs text-red-400 mb-2">{deleteError}</p>}
            <div className="flex gap-2 mt-1">
              <button onClick={confirmDeleteUser} className={termBtnDanger + ' flex-1 py-1.5'}>Delete</button>
              <button onClick={() => setDeleteModal(null)} className={termBtn + ' flex-1 py-1.5'}>Cancel</button>
            </div>
          </div>
        </div>
      )}


      <div className={sideNavLayout}>
      <div className={sideNavMain}>


        {loading && tab === 'overview' ? (
          <TermLoading label="Loading admin data" className="py-20" />
        ) : !stats && tab === 'overview' ? (
          <div className="flex flex-col items-center justify-center py-20 gap-3 font-mono text-xs text-zinc-500">
            <p>failed to load stats</p>
            <button onClick={fetchStats} className={termBtn}><IconRefresh size={11} />Retry</button>
          </div>
        ) : (
          <>
            {/* OVERVIEW */}
            {tab === 'overview' && stats && (
              <div className="flex flex-col gap-4">
                {/* System */}
                <Panel title="System" right={<button onClick={() => { fetchStats(); fetchDbSize(); }} className="inline-flex items-center gap-1 text-zinc-500 hover:text-zinc-200 transition"><IconRefresh size={10} />Refresh</button>}>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    <Stat label="Uptime" value={formatUptime(stats.system.uptime)} />
                    <Stat label="Memory" value={`${stats.system.memoryMB} MB`} />
                    <Stat label="Heap" value={`${stats.system.heapUsedMB} MB`} />
                    <Stat label="Node" value={stats.system.nodeVersion} />
                  </div>
                  {dbSize && (() => {
                    const FREE_TIER_BYTES = 500 * 1024 * 1024;
                    const usedPct = Math.min(100, (dbSize.dbSizeBytes / FREE_TIER_BYTES) * 100);
                    const color = usedPct > 80 ? 'text-red-400' : usedPct > 60 ? 'text-amber-400' : 'text-emerald-400';
                    return (
                      <div className="mt-3 rounded-lg border border-zinc-800/80 bg-zinc-900/60 px-3 py-2.5">
                        <div className="flex items-center justify-between mb-2 font-mono text-[10px] uppercase tracking-[0.15em]">
                          <span className="text-zinc-500">Database storage</span>
                          <span className="text-zinc-500 normal-case tracking-normal text-[11px]"><span className="text-zinc-100">{dbSize.dbSizePretty}</span> / 500 MB · {usedPct.toFixed(1)}%</span>
                        </div>
                        <AsciiBar pct={usedPct} color={color} />
                      </div>
                    );
                  })()}
                </Panel>

                {/* Registration */}
                <Panel title="Registration">
                  <div className="divide-y divide-zinc-800/80">
                    <div className="flex items-center justify-between gap-4 pb-3">
                      <div>
                        <p className="text-sm text-zinc-100">Allow new registrations</p>
                        <p className="text-xs mt-0.5 text-zinc-500">When off, the sign-up form is hidden and no new accounts can be created.</p>
                      </div>
                      <button type="button" role="switch" aria-checked={!!settings.allowRegistration} onClick={toggleRegistration}
                        className={`relative inline-flex items-center h-5 w-9 rounded-full border transition-colors shrink-0 ${settings.allowRegistration ? 'bg-emerald-500/90 border-emerald-400/60' : 'bg-zinc-800 border-zinc-700'}`}>
                        <span className={`absolute top-0.5 left-0.5 w-3.5 h-3.5 bg-white rounded-full shadow-sm transition-transform duration-200 ${settings.allowRegistration ? 'translate-x-4' : 'translate-x-0'}`}/>
                      </button>
                    </div>
                    <div className="flex items-center justify-between gap-4 pt-3">
                      <div>
                        <p className="text-sm text-zinc-100">User limit</p>
                        <p className="text-xs mt-0.5 text-zinc-500">Maximum number of accounts. 0 means unlimited.</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <input
                          type="number" min="0" value={userLimitInput}
                          onChange={e => setUserLimitInput(e.target.value)}
                          onKeyDown={e => e.key === 'Enter' && saveUserLimit()}
                          className={`w-20 px-2 py-1 rounded-md border font-mono text-sm text-center outline-none ${noSpinner} transition bg-zinc-900/70 border-zinc-800 text-white focus:border-emerald-500/40 focus:ring-2 focus:ring-emerald-500/10`}
                        />
                        <button onClick={saveUserLimit} className={termBtn}>Save</button>
                      </div>
                    </div>
                  </div>
                </Panel>

                {/* Totals */}
                <Panel title="Totals">
                  <div className="grid grid-cols-2 gap-2">
                    <Stat big label="Users" value={stats.totals.userCount} />
                    <Stat big label="Registered trades" value={(stats.totals.totalTrades ?? 0).toLocaleString()} />
                  </div>
                </Panel>

                {/* Active announcements: an expandable row, always shown */}
                <section className={`${termCard} overflow-hidden`}>
                  <button type="button" onClick={() => setAnnOpen(o => !o)} aria-expanded={annOpen}
                    className={`${termStrip} w-full ${annOpen ? '' : 'border-b-0'} hover:bg-zinc-900/60 transition`}>
                    <span className="flex items-center gap-2 text-zinc-300">
                      <Dot className={announcements.length ? undefined : 'bg-zinc-600'} />Active announcements
                    </span>
                    <span className="flex items-center gap-2 normal-case tracking-normal text-[11px] text-zinc-500">
                      {announcements.length ? `${announcements.length} active` : 'none'}
                      <svg className={`w-3.5 h-3.5 transition-transform duration-200 ${annOpen ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7"/></svg>
                    </span>
                  </button>
                  {annOpen && (
                    <div className="p-4">
                      {announcements.length === 0 ? (
                        <p className="font-mono text-[11px] text-zinc-500">no active announcements · post one from the announcements tab</p>
                      ) : (
                        <div className="flex flex-col gap-2">
                          {announcements.map(a => (
                            <div key={a.id} className={`flex items-start gap-3 p-3 rounded-lg border ${typeColors[a.type] || typeColors.info}`}>
                              <div className="flex-1 min-w-0">
                                <p className="font-semibold text-sm">{a.title}</p>
                                <p className="text-xs mt-0.5 opacity-80">{a.message}</p>
                              </div>
                              <button onClick={() => deleteAnnouncement(a.id)} className="opacity-60 hover:opacity-100 shrink-0 transition" aria-label="Remove"><IconX size={14} /></button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </section>

                {/* Monthly check-in reminders: who has them on, what this month's runs did, when the next goes out */}
                <Panel title="Check-in reminders" right={reminders && !reminders.error ? <span className="font-mono">{reminders.month}</span> : null}>
                  {!reminders ? <p className="font-mono text-[11px] text-zinc-500">loading…</p>
                    : reminders.error ? <p className="font-mono text-[11px] text-red-400">{reminders.error}</p>
                    : (
                      <div className="flex flex-col gap-3">
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                          <Stat label="Turned on" value={reminders.enabled} />
                          <Stat label="Sent this month" value={reminders.thisMonth.sent} />
                          <Stat label="Skipped this month" value={reminders.thisMonth.skipped} />
                          <Stat label="Failed this month" value={reminders.thisMonth.failed || 0} />
                        </div>
                        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1.5 font-mono text-[11px]">
                          <div className="flex gap-2"><dt className="text-zinc-500">Next send</dt><dd className="text-zinc-200">{reminders.nextSend} {String(reminders.sendHour).padStart(2, '0')}:00 (Swedish time)</dd></div>
                          <div className="flex gap-2"><dt className="text-zinc-500">Last run</dt><dd className="text-zinc-200">{reminders.lastRunAt ? new Date(reminders.lastRunAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : 'not yet'}</dd></div>
                          {reminders.waiting != null && <div className="flex gap-2"><dt className="text-zinc-500">Still to go this month</dt><dd className="text-zinc-200">{reminders.waiting}</dd></div>}
                          {reminders.noEmail > 0 && <div className="flex gap-2"><dt className="text-zinc-500">On, but no verified email</dt><dd className="text-amber-300">{reminders.noEmail}</dd></div>}
                        </dl>
                        {!reminders.emailConfigured && <p className="font-mono text-[11px] text-red-400">RESEND_API_KEY is not set on this server, so nothing will be sent.</p>}
                        <p className="text-xs text-zinc-500">Sent on the 25th from 09:00 Swedish time to people who turned reminders on in Settings, at most once a month. Skipped when someone's accounts are already up to date or they have no verified email. Preview or test-send the email below.</p>
                      </div>
                    )}
                </Panel>

                {/* Email previews — rendered from the same templates the server sends */}
                <Panel title="Email previews">
                  <p className="text-xs text-zinc-500 mb-3">Opens each email exactly as users receive it, filled with sample values.</p>
                  <div className="flex gap-2 flex-wrap">
                    {emailTemplates.map(({ type, label }) => (
                      <button key={type} className={termBtn} onClick={() => previewEmail(type)}>{label}</button>
                    ))}
                    {emailTemplates.length === 0 && <p className="font-mono text-[11px] text-zinc-500">loading…</p>}
                  </div>
                  {/* Test send to a real inbox */}
                  <p className={`${termLabel} mt-5`}>Send a test</p>
                  <p className="text-xs text-zinc-500 mb-2">Sends the chosen email with the same sample values to a real address. The subject starts with [Test], and its links don't change anything.</p>
                  {emailTemplates.length > 0 && (
                    <div className="flex flex-col sm:flex-row gap-2">
                      <div className="sm:w-64 shrink-0">
                        <Select value={testType || emailTemplates[0].type} onChange={v => { setTestType(v); setTestMsg(null); }} aria-label="Email to test"
                          options={emailTemplates.map(({ type, label }) => ({ value: type, label }))} />
                      </div>
                      <input type="email" value={testTo} onChange={e => { setTestTo(e.target.value); setTestMsg(null); }} onKeyDown={e => e.key === 'Enter' && sendTestEmail()}
                        placeholder="you@example.com" aria-label="Send the test to" className={`${termInput} flex-1 min-w-0`} />
                      <button onClick={sendTestEmail} disabled={testBusy || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testTo.trim())} className={`${termBtnGo} px-3 py-1.5 shrink-0`}>
                        {testBusy ? <Busy label="Sending" /> : 'Send test'}
                      </button>
                    </div>
                  )}
                  {testMsg && <p className={`font-mono text-[11px] mt-2 ${testMsg.ok ? 'text-emerald-400' : 'text-red-400'}`}>{testMsg.text}</p>}
                  {/* Screens users land on from those emails */}
                  <p className={`${termLabel} mt-5`}>Screens</p>
                  <div className="flex gap-2 flex-wrap">
                    <button className={termBtn} onClick={() => setScreenPreview('success')}>Email verification (link opened)</button>
                  </div>
                </Panel>
              </div>
            )}

            {/* USERS */}
            {tab === 'users' && stats && (
              <div className="flex flex-col gap-3 max-w-2xl mx-auto">
                <div className="flex items-start gap-2.5 px-3 py-2.5 rounded-lg border border-sky-500/30 bg-sky-500/10 text-sky-300">
                  <span className="mt-1.5 w-1.5 h-1.5 rounded-full bg-sky-400 shrink-0" />
                  <p className="text-xs leading-relaxed">The <Badge tone="violet">developer</Badge> role can only be set in the database (the <span className="font-mono">role</span> column of <span className="font-mono">profiles</span>). Developers have every admin permission, plus Developer tools.</p>
                </div>
                <div className="flex items-center gap-3">
                  <input value={userSearch} onChange={e => setUserSearch(e.target.value)} placeholder="Search users…" className={`${termInput} flex-1`} />
                  <p className="font-mono text-[11px] shrink-0 text-zinc-500">{stats.users.length} users</p>
                  <button onClick={fetchStats} className={termBtn}><IconRefresh size={11} />Refresh</button>
                </div>
                {[...stats.users]
                  .filter(u => !userSearch || u.username.toLowerCase().includes(userSearch.toLowerCase()))
                  .sort((a, b) => a.username.localeCompare(b.username))
                  .map(u => {
                  const roleTone = ROLE_TONE;
                  const isExpanded = expandedUsers.has(u.username);
                  // Mirrors the server rule: staff can't change each other's credentials; only the
                  // recovery account may reset the root admin's password (email stays locked).
                  const targetIsRoot = !!u.isRoot;
                  const targetIsStaff = isStaffRole(u.role);
                  const canResetPassword = targetIsRoot ? !!stats.viewer?.isRecovery : !targetIsStaff;
                  const canEditEmail = !targetIsRoot && !targetIsStaff;
                  const protectedTag = <span className="font-mono text-[11px] text-zinc-600 shrink-0 px-1">no permission</span>;
                  const isEditingEmail = editingEmailFor === u.username;
                  const isSettingPassword = settingPasswordFor === u.username;
                  const resetStatus = sendingResetFor[u.username];
                  const fieldBox = 'w-full bg-zinc-900/70 border border-zinc-800 rounded-lg px-3 py-2 text-sm';
                  const fieldLabel = termLabel;
                  return (
                  <div key={u.username} className={`${termCard} overflow-hidden`}>
                    {/* Collapsed header row — click to toggle */}
                    <div className="w-full flex items-center gap-3 px-4 py-2.5 hover:bg-zinc-900/60 transition cursor-pointer" onClick={() => { setExpandedUsers(prev => { const next = new Set(prev); isExpanded ? next.delete(u.username) : next.add(u.username); return next; }); setEditingEmailFor(null); setSettingPasswordFor(null); setInlinePasswordStatus(''); setInlineEmailStatus(''); }}>
                      <div className="w-8 h-8 rounded-full bg-zinc-800 border border-zinc-700 flex items-center justify-center text-zinc-200 font-mono text-xs shrink-0 overflow-hidden">
                        {u.avatarBase64 ? <img src={u.avatarBase64} className="w-full h-full object-cover" alt={u.username}/> : u.username[0].toUpperCase()}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-sm">{u.username}</span>
                          {roleTone[u.role] && <Badge tone={roleTone[u.role]}>{u.role}</Badge>}
                          {u.hasSteam && <Badge tone="orange">steam</Badge>}
                        </div>
                        <p className="font-mono text-[11px] text-zinc-500 mt-0.5">joined {new Date(u.createdAt).toLocaleDateString()}</p>
                      </div>
                      <a href={`/user/${u.username}`} onClick={e => e.stopPropagation()} className={termBtn}>Profile</a>
                      <svg className={`w-4 h-4 text-zinc-500 shrink-0 transition-transform duration-200 ${isExpanded ? 'rotate-180' : ''}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7"/></svg>
                    </div>

                    {/* Expanded details */}
                    {isExpanded && (
                      <div className="border-t border-zinc-800/90 px-4 py-4 flex flex-col gap-4">

                        {/* Email field */}
                        <div>
                          <label className={fieldLabel}>Email</label>
                          {isEditingEmail ? (
                            <div className="flex gap-2">
                              <input type="email" value={inlineEmailVal} onChange={e => { setInlineEmailVal(e.target.value); setInlineEmailStatus(''); }} onKeyDown={e => { if (e.key === 'Enter') saveInlineEmail(u.username); if (e.key === 'Escape') setEditingEmailFor(null); }} placeholder="email@example.com" autoFocus className={`${fieldBox} flex-1 focus:border-emerald-500/40 focus:outline-none`}/>
                              <button onClick={() => saveInlineEmail(u.username)} disabled={inlineEmailStatus === 'Saving...'} className={`${termBtnGo} disabled:opacity-50`}>{inlineEmailStatus === 'Saving...' ? <Busy label="Sending" /> : 'Send'}</button>
                              <button onClick={() => setEditingEmailFor(null)} className={termBtn}>Cancel</button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2">
                              <div className="flex-1 flex flex-col gap-2">
                                {/* Current verified email */}
                                {(!u.pendingEmail || u.email) && (
                                  <div className={`${fieldBox} flex items-center gap-2 text-zinc-300`}>
                                    {u.email ? (
                                      <>
                                        <span className="flex-1 truncate">{u.email}</span>
                                        <Badge tone="green">verified</Badge>
                                      </>
                                    ) : (
                                      <span className="text-zinc-500 italic">No email set</span>
                                    )}
                                  </div>
                                )}
                                {/* Pending new email (only shown while verification is in-flight) */}
                                {u.pendingEmail && (
                                  <div className={`${fieldBox} flex items-center gap-2 border-amber-700/50`}>
                                    <span className="flex-1 truncate text-zinc-400">{u.pendingEmail.email}</span>
                                    <Badge tone="amber">pending</Badge>
                                  </div>
                                )}
                              </div>
                              {canEditEmail
                                ? <button onClick={() => { setEditingEmailFor(u.username); setInlineEmailVal(u.email || u.pendingEmail?.email || ''); setInlineEmailStatus(''); }} className={`${termBtn} shrink-0`}>Edit</button>
                                : protectedTag}
                            </div>
                          )}
                          {inlineEmailStatus && inlineEmailStatus !== 'Saving...' && isEditingEmail && <p className={`text-xs mt-1.5 ${inlineEmailStatus.startsWith('Error') ? 'text-red-400' : 'text-zinc-400'}`}>{inlineEmailStatus}</p>}
                        </div>

                        {/* Password field */}
                        <div>
                          <label className={fieldLabel}>Password</label>
                          {isSettingPassword ? (
                            <div className="flex flex-col gap-2">
                              <div className="flex gap-2">
                                <div className="relative flex-1">
                                  <input type={showInlinePassword ? 'text' : 'password'} value={inlinePasswordVal} onChange={e => { setInlinePasswordVal(e.target.value); setInlinePasswordStatus(''); }} onKeyDown={e => { if (e.key === 'Enter') setPasswordInline(u.username); if (e.key === 'Escape') { setSettingPasswordFor(null); setInlinePasswordVal(''); setInlinePasswordStatus(''); }}} placeholder="New password (6+ chars)" autoFocus className={`${fieldBox} pr-10 focus:border-emerald-500/40 focus:outline-none`}/>
                                  <button type="button" onClick={() => setShowInlinePassword(v => !v)} className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200 transition">
                                    {showInlinePassword
                                      ? <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>
                                      : <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>}
                                  </button>
                                </div>
                                <button onClick={() => setPasswordInline(u.username)} disabled={inlinePasswordStatus === 'Saving...'} className={`${termBtnGo} disabled:opacity-50`}>{inlinePasswordStatus === 'Saving...' ? <Busy label="Setting" /> : 'Set'}</button>
                                <button onClick={() => { setSettingPasswordFor(null); setInlinePasswordVal(''); setInlinePasswordStatus(''); }} className={termBtn}>Cancel</button>
                              </div>
                              {inlinePasswordStatus && inlinePasswordStatus !== 'Saving...' && <p className={`text-xs ${inlinePasswordStatus.startsWith('Error') ? 'text-red-400' : 'text-zinc-400'}`}>{inlinePasswordStatus}</p>}
                            </div>
                          ) : (
                            <div className="flex items-center gap-2">
                              <div className={`${fieldBox} flex-1 flex items-center text-zinc-500`}>
                                <span className="tracking-widest">••••••••••••</span>
                              </div>
                              {canResetPassword ? (<>
                                <button onClick={() => { setSettingPasswordFor(u.username); setInlinePasswordVal(''); setInlinePasswordStatus(''); setShowInlinePassword(false); }} className={termBtnGo}>Set Password</button>
                                <button onClick={() => sendResetLinkInline(u.username)} disabled={!u.email || resetStatus === 'sending' || resetStatus === 'sent'} className={`${termBtn} disabled:opacity-40`} title={!u.email ? 'No email on file' : ''}>
                                  {resetStatus === 'sending' ? <Busy label="Sending" /> : resetStatus === 'sent' ? 'Sent' : resetStatus === 'error' ? 'Error' : 'Send Reset Link'}
                                </button>
                              </>) : protectedTag}
                            </div>
                          )}
                        </div>

                        {/* Role (left) + Actions (right) */}
                        {(() => {
                          const role = u.role || 'user';
                          const isRootAdmin = !!u.isRoot;
                          const isSelf = u.username === authUsername;
                          const viewerIsRoot = !!stats.viewer?.isRoot;
                          const isStaff = isStaffRole(role);
                          
                          return (
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
                              <div>
                                <label className={fieldLabel}>Role</label>
                                <div className="flex gap-2 flex-wrap items-center">
                                  <Badge tone={roleTone[role] || 'zinc'}>{role}</Badge>
                                  {role === 'developer' && <span className="font-mono text-[11px] text-zinc-600">set in database</span>}
                                  {!isRootAdmin && role !== 'admin' && role !== 'developer' && (
                                    role !== 'moderator'
                                      ? <button onClick={() => setRole(u.username, 'moderator')} className={termBtn}>Promote to Mod</button>
                                      : <button onClick={() => setRole(u.username, 'user')} className={termBtn}>Demote to User</button>
                                  )}
                                  {viewerIsRoot && !isRootAdmin && !isSelf && role !== 'developer' && (
                                    role !== 'admin'
                                      ? <button onClick={() => setAdminRole(u.username, 'admin')} className={termBtnDanger}>Promote to Admin</button>
                                      : <button onClick={() => setAdminRole(u.username, 'user')} className={termBtn}>Revoke Admin</button>
                                  )}
                                </div>
                              </div>
                              <div>
                                <label className={fieldLabel}>Actions</label>
                                <div className="flex gap-2 flex-wrap">
                                  {/* Same rule as the server: other staff members' profiles are root-admin only */}
                                  {(viewerIsRoot || !isStaff || isSelf) && <button onClick={() => clearBio(u.username)} className={termBtn}>Clear Bio</button>}
                                  {!isRootAdmin && !isSelf && (viewerIsRoot || !isStaff) && <button onClick={() => deleteUser(u.username)} className={termBtnDanger}>Delete User</button>}
                                </div>
                              </div>
                            </div>
                          );
                        })()}

                      </div>
                    )}
                  </div>
                  );
                })}
              </div>
            )}

            {/* DATABASE */}
            {tab === 'database' && (
              <div className="flex flex-col gap-4">

              <div className="flex gap-4 items-start">
                {/* Storage + tables: inline below lg; on wide screens they sit in the left column */}
                <div className="lg:hidden w-64 shrink-0">{dbSidebar}</div>

                {/* Content panel */}
                <div className="flex-1 min-w-0">
                  {!selectedTable ? (
                    <div className={`${termCard} flex items-center justify-center py-24`}>
                      <p className="font-mono text-[11px] text-zinc-500">select a table_</p>
                    </div>
                  ) : selectedTable === '__storage__' ? (
                    <div className={`${termCard} overflow-hidden`}>
                      <div className={termStrip}>
                        <span className="flex items-center gap-2 text-zinc-300"><Dot />Storage breakdown</span>
                        {dbSize && (() => {
                          const FREE_TIER_BYTES = 500 * 1024 * 1024;
                          const usedPct = Math.min(100, (dbSize.dbSizeBytes / FREE_TIER_BYTES) * 100);
                          const barColor = usedPct > 80 ? 'text-red-400' : usedPct > 60 ? 'text-amber-400' : 'text-emerald-400';
                          return (
                            <div className="flex items-center gap-3 normal-case tracking-normal text-[11px]">
                              <AsciiBar pct={usedPct} color={barColor} className="w-40" />
                              <span className="text-zinc-500"><span className="text-zinc-100">{dbSize.dbSizePretty}</span> / 500 MB</span>
                            </div>
                          );
                        })()}
                      </div>
                      {dbSize?.tables?.length > 0 ? (() => {
                        const parseBytes = s => {
                          if (!s) return 0;
                          const [n, u] = s.trim().split(' ');
                          const v = parseFloat(n);
                          if (u === 'kB') return v * 1024;
                          if (u === 'MB') return v * 1024 * 1024;
                          if (u === 'GB') return v * 1024 * 1024 * 1024;
                          return v;
                        };
                        const maxBytes = Math.max(...dbSize.tables.map(t => parseBytes(t.size)), 1);
                        return (
                          <div className="divide-y divide-zinc-800/70">
                            {dbSize.tables.map(t => {
                              const pct = Math.min(100, (parseBytes(t.size) / maxBytes) * 100);
                              return (
                                <div key={t.name} className="flex items-center gap-4 px-4 py-2 hover:bg-zinc-900/60 transition">
                                  <span className="font-mono text-xs text-zinc-200 w-48 shrink-0 truncate">{t.name}</span>
                                  <AsciiBar pct={pct} color="text-zinc-400" className="flex-1 min-w-0" />
                                  <span className="font-mono text-[11px] text-zinc-300 tabular-nums w-16 text-right shrink-0">{t.size}</span>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })() : (
                        <p className="px-4 py-8 font-mono text-[11px] text-zinc-500 text-center">no table data available</p>
                      )}
                    </div>
                  ) : (<>
                    {tableFull && <div className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm" onClick={() => setTableFull(false)} />}
                    <div className={tableFull
                      ? `${termCard} fixed inset-4 sm:inset-6 z-[71] flex flex-col overflow-hidden bg-zinc-950 shadow-2xl`
                      : `${termCard} overflow-hidden`}>
                      <div className={`${termStrip} h-auto min-h-9 py-1.5 shrink-0`}>
                        <div className="flex items-center gap-2 text-zinc-300">
                          <Dot /><span>Table</span>
                          <span className="normal-case tracking-normal text-[12px] text-white">{selectedTable}</span>
                          <div className="relative ml-2 normal-case tracking-normal">
                            <span className="absolute left-2 top-1/2 -translate-y-1/2 text-zinc-600 pointer-events-none"><IconSearch size={11} /></span>
                            <input value={tableSearch} onChange={e => setTableSearch(e.target.value)} placeholder="search rows…" aria-label="Search rows"
                              onKeyDown={e => { if (e.key === 'Escape' && tableSearch) { e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); setTableSearch(''); } }}
                              className="w-44 pl-6 pr-6 py-1 rounded-md border font-mono text-[11px] outline-none transition bg-zinc-900/70 border-zinc-800 text-zinc-200 placeholder-zinc-600 focus:border-emerald-500/40" />
                            {tableSearch && <button onClick={() => setTableSearch('')} className="absolute right-1.5 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-zinc-200" aria-label="Clear search"><IconX size={11} /></button>}
                          </div>
                        </div>
                        <div className="flex items-center gap-3 normal-case tracking-normal text-[11px]">
                          {tableProfiles && tableData?.rows?.length > 0 && Object.keys(tableData.rows[0]).includes('user_id') && (
                            <Select value={tableUserFilter} aria-label="Filter by user"
                              onChange={v => { setTableUserFilter(v); setTablePage(0); setTableData(null); fetchTableData(selectedTable, 0, v); }}
                              options={[{ value: '', label: 'All users' }, ...tableProfiles.map(p => ({ value: p.id, label: p.username }))]}
                              triggerClassName="font-mono text-[11px] bg-zinc-900/70 border border-zinc-800 text-zinc-200 rounded-md px-2 py-1 outline-none focus:border-emerald-500/40 min-w-32" />
                          )}
                          {tableData?.searched && (
                            <span className="text-emerald-300/80">{tableData.total.toLocaleString()} match{tableData.total === 1 ? '' : 'es'}</span>
                          )}
                          {tableData?.total > 0 && (
                            <span className="text-zinc-500">
                              {tableData.page * tableData.limit + 1}–{Math.min((tableData.page + 1) * tableData.limit, tableData.total)} of {tableData.total.toLocaleString()} rows
                            </span>
                          )}
                          <button onClick={() => fetchTableData(selectedTable, tablePage, tableUserFilter)} className={termBtn} aria-label="Refresh" title="Refresh"><IconRefresh size={11} /></button>
                          {tableFull ? (
                            <button onClick={() => setTableFull(false)} className={termBtn} aria-label="Close fullscreen" title="Close (Esc)"><IconX size={12} /></button>
                          ) : (
                            <button onClick={() => setTableFull(true)} className={termBtn} aria-label="Fullscreen" title="Fullscreen">
                              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>
                            </button>
                          )}
                        </div>
                      </div>
                      {tableLoading ? (
                        <TermLoading className="py-12" />
                      ) : tableData?.rows?.length > 0 ? (
                        <>
                          <div
                            ref={tableScrollRef}
                            className={tableFull ? 'flex-1 min-h-0 overflow-auto pb-3' : 'overflow-x-auto pb-3'}
                            style={{ overscrollBehaviorX: 'contain' }}
                          >
                            <table className="w-full text-xs">
                              <thead className="bg-zinc-950 border-b border-zinc-800 sticky top-0 z-10">
                                <tr>
                                  {Object.keys(tableData.rows[0]).map(col => (
                                    <th key={col} className="px-3 py-2 text-left font-mono text-[10px] font-normal uppercase tracking-[0.15em] text-zinc-500 whitespace-nowrap bg-zinc-950">{col}</th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {visibleRows.map((row, i) => (
                                  <tr key={i} className="border-t border-zinc-800/70 hover:bg-zinc-900/60">
                                    {Object.values(row).map((val, j) => (
                                      <td key={j} className={`px-3 py-1.5 text-zinc-200 ${tableFull ? 'max-w-xl' : 'max-w-xs'} whitespace-nowrap overflow-hidden text-ellipsis font-mono`} title={val !== null && typeof val !== 'boolean' && cellText(val).length > 40 ? cellText(val) : undefined}>
                                        {val === null ? <span className="text-zinc-600">null</span> : val === true ? <span className="text-emerald-400">true</span> : val === false ? <span className="text-red-400">false</span> : cellText(val).length > (tableFull ? 240 : 80) ? cellText(val).slice(0, tableFull ? 240 : 80) + '…' : cellText(val)}
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          {tableData.total > tableData.limit && (
                            <div className="flex items-center justify-between px-4 py-2.5 border-t border-zinc-800/90 shrink-0">
                              <button disabled={tablePage === 0} onClick={() => { const p = tablePage - 1; setTablePage(p); fetchTableData(selectedTable, p, tableUserFilter); }} className={termBtn}>← Prev</button>
                              <span className="font-mono text-[11px] text-zinc-500">page {tablePage + 1} / {Math.ceil(tableData.total / tableData.limit)}</span>
                              <button disabled={(tablePage + 1) * tableData.limit >= tableData.total} onClick={() => { const p = tablePage + 1; setTablePage(p); fetchTableData(selectedTable, p, tableUserFilter); }} className={termBtn}>Next →</button>
                            </div>
                          )}
                        </>
                      ) : tableData?.rows?.length === 0 ? (
                        <p className="px-4 py-8 font-mono text-[11px] text-zinc-500 text-center">{tableData.searched ? `no rows match “${tableSearchRef.current}”` : 'table is empty'}</p>
                      ) : null}
                    </div>
                  </>)}
                </div>
              </div>
              </div>
            )}

            {/* LOG */}
            {tab === 'log' && (
              <div className="flex flex-col gap-5">
                <p className="font-mono text-[11px] text-zinc-500">every action taken by admins and moderators: who did it, to whom, and when</p>
                <ModLog />
              </div>
            )}
            {/* ANNOUNCEMENTS */}
            {tab === 'announcements' && (
              <div className="flex flex-col gap-4">
                {/* Post new */}
                <Panel title="Post announcement">
                  <div className="flex flex-col gap-2.5">
                    <div>
                      <label className={termLabel}>Title</label>
                      <input value={annForm.title} onChange={e => setAnnForm(f => ({ ...f, title: e.target.value }))} placeholder="Scheduled maintenance" className={termInput} />
                    </div>
                    <div>
                      <label className={termLabel}>Message</label>
                      <textarea value={annForm.message} onChange={e => setAnnForm(f => ({ ...f, message: e.target.value }))} rows={3} placeholder="What users should know…" className={`${termInput} resize-none`} />
                    </div>
                    <div>
                      <label className={termLabel}>Type</label>
                      <div className="flex gap-1.5 flex-wrap">
                        {['info', 'success', 'warning', 'error'].map(t => (
                          <button key={t} type="button" onClick={() => setAnnForm(f => ({ ...f, type: t }))}
                            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border font-mono text-[11px] transition ${annForm.type === t ? typeColors[t] : 'border-zinc-800 bg-zinc-900/70 text-zinc-500 hover:text-zinc-300'}`}>
                            <span className={`w-1.5 h-1.5 rounded-full ${typeDot[t]}`} />{t[0].toUpperCase() + t.slice(1)}
                          </button>
                        ))}
                      </div>
                    </div>
                    {/* Preview */}
                    {annForm.title && (
                      <div>
                        <label className={termLabel}>Preview</label>
                        <div className={`px-3 py-2 rounded-lg border text-sm ${typeColors[annForm.type] || typeColors.info}`}>
                          <span className="font-semibold">{annForm.title}</span>
                          {annForm.message && <span className="ml-2 opacity-80 text-xs">{annForm.message}</span>}
                        </div>
                      </div>
                    )}
                    <button onClick={postAnnouncement} className={`${termBtnGo} self-start mt-1 px-3 py-1.5`}>Post announcement</button>
                  </div>
                </Panel>

                {/* Existing */}
                <Panel title="Active announcements" right={String(announcements.length)}>
                  {announcements.length === 0 ? (
                    <p className="font-mono text-[11px] text-zinc-500 py-6 text-center">no announcements posted</p>
                  ) : (
                    <div className="flex flex-col gap-2">
                      {announcements.map(a => (
                        <div key={a.id} className={`flex items-start gap-3 p-3 rounded-lg border ${typeColors[a.type] || typeColors.info}`}>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-0.5">
                              <p className="font-semibold text-sm">{a.title}</p>
                              <span className="font-mono text-[10px] opacity-60">{new Date(a.createdAt).toLocaleDateString()}</span>
                            </div>
                            <p className="text-xs opacity-80">{a.message}</p>
                          </div>
                          <button onClick={() => deleteAnnouncement(a.id)} className="opacity-60 hover:opacity-100 shrink-0 hover:text-red-400 transition" aria-label="Remove"><IconX size={14} /></button>
                        </div>
                      ))}
                    </div>
                  )}
                </Panel>
              </div>
            )}
          </>
        )}
      </div>

      {/* Section selector: on the left from 1024px, above the content on phones (see sideNavLayout),
          since it's the only admin navigation (the top bar entry is a plain link) */}
      <aside className={`${sideNavAside} flex flex-col gap-4 ${tab === 'database' ? '' : 'lg:sticky lg:top-8'}`}>
        <Panel title="Sections" flush>
          <nav className="divide-y divide-zinc-800/70">
            {SECTIONS.map(sec => {
              const active = tab === sec.key;
              const meta = sec.key === 'users' ? stats?.users?.length
                : sec.key === 'announcements' ? announcements.length
                : sec.key === 'database' ? (dbSize ? dbSize.dbSizePretty : null)
                : null;
              if (sec.developerOnly && userRole !== 'developer') {
                return (
                  <span key={sec.key} title="Developer role required" aria-disabled="true"
                    className="flex items-center justify-between px-4 py-2 font-mono text-xs text-zinc-600 cursor-not-allowed select-none">
                    <span>{sec.label}</span>
                    <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-label="Locked"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
                  </span>
                );
              }
              return (
                <Link key={sec.key} to={sec.path} aria-current={active ? 'page' : undefined}
                  className={`flex items-center justify-between px-4 py-2 font-mono text-xs transition ${active ? 'bg-emerald-500/10 text-emerald-200 shadow-[inset_2px_0_0_rgba(16,185,129,0.8)]' : 'text-zinc-300 hover:bg-zinc-900/60 hover:text-white'}`}>
                  <span>{sec.label}</span>
                  {sec.developerOnly
                    ? <span className="text-[11px] text-zinc-600">↗</span>
                    : meta != null && <span className={`text-[11px] tabular-nums ${active ? 'text-emerald-200/70' : 'text-zinc-600'}`}>{meta}</span>}
                </Link>
              );
            })}
          </nav>
        </Panel>
        {tab === 'database' && <div className="hidden lg:block">{dbSidebar}</div>}
      </aside>
      </div>
    </div>
  );
}