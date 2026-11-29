import { useState, useEffect, useCallback } from 'react';
import apiCache from './apiCache';
import { getToken } from './tokenStore';
import { flash } from './flash';
import { IconX, IconRefresh } from './icons';
import ModLog from './ModLog';
import { termBtn, termBtnGo, termBtnDanger, termInput, termCard, termLabel, termStrip, Panel, Stat, AsciiBar, Dot, TermLoading, Badge, ROLE_TONE, isStaffRole } from './term';

const SECTIONS = [
  { key: 'overview', label: 'Overview' },
  { key: 'users', label: 'Users' },
  { key: 'announcements', label: 'Announcements' },
  { key: 'log', label: 'Log' },
];

// Announcement tones: tinted border and background, matching the terminal panels (same as the admin panel)
const typeColors = {
  info: 'bg-sky-500/10 text-sky-300 border-sky-500/30',
  warning: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
  success: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
  error: 'bg-red-500/10 text-red-300 border-red-500/30',
};
const typeDot = { info: 'bg-sky-400', warning: 'bg-amber-400', success: 'bg-emerald-400', error: 'bg-red-400' };
const roleTone = ROLE_TONE;

const formatUptime = (s) => {
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
  return [d && `${d}d`, h && `${h}h`, `${m}m`].filter(Boolean).join(' ');
};

// Read-only label + value row, used where the admin panel has a switch or an input
function InfoRow({ title, desc, children }) {
  return (
    <div className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
      <div>
        <p className="text-sm text-zinc-100">{title}</p>
        <p className="text-xs mt-0.5 text-zinc-500">{desc}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export default function ModeratorPanel({ authUsername }) {
  const [tab, setTab] = useState('overview');
  const [users, setUsers] = useState(() => apiCache.get('/api/users') || []);
  const [announcements, setAnnouncements] = useState(() => apiCache.get('/api/announcements') || []);
  const [loading, setLoading] = useState(!apiCache.has('/api/users'));
  const [resetModal, setResetModal] = useState(null);
  const [resetPw, setResetPw] = useState('');
  const [annForm, setAnnForm] = useState({ title: '', message: '', type: 'info' });
  const [userSearch, setUserSearch] = useState('');
  const [overview, setOverview] = useState(() => apiCache.get('/api/mod/overview') || null);
  const [overviewError, setOverviewError] = useState(false);
  const [annOpen, setAnnOpen] = useState(false);

  const h = { 'Content-Type': 'application/json', ...(getToken() ? { 'Authorization': `Bearer ${getToken()}` } : {}) };

  const fetchAll = useCallback(async () => {
    if (!apiCache.has('/api/users')) setLoading(true);
    try {
      // The log tab loads its own data (ModLog)
      const [usersRes, annRes] = await Promise.all([
        fetch('/api/users', { headers: h }).then(r => r.json()),
        fetch('/api/announcements', { headers: h }).then(r => r.json()),
      ]);
      const filtered = usersRes.filter(u => u.username !== authUsername);
      apiCache.set('/api/users', filtered);
      apiCache.set('/api/announcements', annRes);
      setUsers(filtered);
      setAnnouncements(annRes);
    } catch { /* ignore */ }
    setLoading(false);
  }, []);

  useEffect(() => { fetchAll(); }, []);

  // Overview is read-only for moderators: system health, registration settings and totals
  const fetchOverview = useCallback(async () => {
    setOverviewError(false);
    try {
      const r = await fetch('/api/mod/overview', { headers: h });
      if (!r.ok) throw new Error();
      const d = await r.json();
      apiCache.set('/api/mod/overview', d);
      setOverview(d);
    } catch { setOverviewError(true); }
  }, []);

  useEffect(() => { fetchOverview(); }, []);

  // Esc closes the reset-password dialog
  useEffect(() => {
    if (!resetModal) return;
    const onKey = e => { if (e.key === 'Escape') { setResetModal(null); setResetPw(''); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [resetModal]);

  const resetPassword = async () => {
    if (!resetPw || resetPw.length < 6) { flash('✗ Password must be 6+ chars'); return; }
    const res = await fetch(`/api/mod/users/${resetModal.username}/reset-password`, { method: 'POST', headers: h, body: JSON.stringify({ newPassword: resetPw }) });
    const data = await res.json();
    if (data.success) { flash(`✓ Password reset for ${resetModal.username}`); setResetModal(null); setResetPw(''); }
    else flash('✗ ' + (data.error || 'Reset failed'));
  };

  const clearBio = async (username) => {
    await fetch(`/api/mod/users/${username}/clear-bio`, { method: 'POST', headers: h });
    flash(`✓ Bio cleared for ${username}`); fetchAll();
  };

  const postAnn = async () => {
    if (!annForm.title || !annForm.message) { flash('✗ Title and message required'); return; }
    const res = await fetch('/api/mod/announcements', { method: 'POST', headers: h, body: JSON.stringify(annForm) });
    const data = await res.json();
    if (data.success) { setAnnForm({ title: '', message: '', type: 'info' }); flash('✓ Posted'); fetchAll(); }
    else flash('✗ ' + (data.error || 'Post failed'));
  };

  const deleteAnn = async (id) => {
    await fetch(`/api/mod/announcements/${id}`, { method: 'DELETE', headers: h });
    setAnnouncements(a => a.filter(x => x.id !== id)); flash('✓ Removed');
  };

  const shownUsers = users
    .filter(u => !userSearch || u.username.toLowerCase().includes(userSearch.toLowerCase()))
    .sort((a, b) => a.username.localeCompare(b.username));

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      {resetModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-sm px-4" onClick={() => { setResetModal(null); setResetPw(''); }}>
          <div className={`${termCard} w-full max-w-sm overflow-hidden bg-zinc-950`} onClick={e => e.stopPropagation()}>
            <header className="flex items-center justify-between gap-3 px-4 h-9 border-b border-zinc-800/90 font-mono text-[10px] uppercase tracking-[0.2em] select-none">
              <span className="flex items-center gap-2 text-zinc-300"><span className="w-1.5 h-1.5 rounded-full bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.8)]" />Reset password</span>
              <button onClick={() => { setResetModal(null); setResetPw(''); }} className="text-zinc-500 hover:text-white transition" aria-label="Close"><IconX size={12} /></button>
            </header>
            <div className="p-4 flex flex-col gap-3">
              <p className="font-mono text-xs text-zinc-400">user <span className="text-zinc-100">{resetModal.username}</span></p>
              <div>
                <label className={termLabel}>New password</label>
                <input type="password" value={resetPw} autoFocus onChange={e => setResetPw(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') resetPassword(); }} placeholder="6+ characters" className={termInput} />
              </div>
              <div className="flex gap-2 mt-1">
                <button onClick={resetPassword} className={termBtnDanger + ' flex-1 py-1.5'}>Reset</button>
                <button onClick={() => { setResetModal(null); setResetPw(''); }} className={termBtn + ' flex-1 py-1.5'}>Cancel</button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="max-w-5xl mx-auto px-6 py-8 flex flex-col lg:flex-row gap-4 items-stretch lg:items-start">
        <div className="flex-1 min-w-0">
          {loading ? <TermLoading label="Loading moderator data" className="py-20" /> : (
            <>
              {/* OVERVIEW (read-only) */}
              {tab === 'overview' && (
                !overview ? (
                  overviewError ? (
                    <div className="flex flex-col items-center justify-center py-20 gap-3 font-mono text-xs text-zinc-500">
                      <p>failed to load overview</p>
                      <button onClick={fetchOverview} className={termBtn}><IconRefresh size={11} />Retry</button>
                    </div>
                  ) : <TermLoading label="Loading overview" className="py-20" />
                ) : (
                  <div className="flex flex-col gap-4">
                    <Panel title="System" right={<button onClick={() => { fetchOverview(); fetchAll(); }} className="inline-flex items-center gap-1 text-zinc-500 hover:text-zinc-200 transition"><IconRefresh size={10} />Refresh</button>}>
                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                        <Stat label="Uptime" value={formatUptime(overview.system.uptime)} />
                        <Stat label="Memory" value={`${overview.system.memoryMB} MB`} />
                        <Stat label="Heap" value={`${overview.system.heapUsedMB} MB`} />
                        <Stat label="Node" value={overview.system.nodeVersion} />
                      </div>
                      {overview.dbSize && (() => {
                        const FREE_TIER_BYTES = 500 * 1024 * 1024;
                        const usedPct = Math.min(100, (overview.dbSize.dbSizeBytes / FREE_TIER_BYTES) * 100);
                        const color = usedPct > 80 ? 'text-red-400' : usedPct > 60 ? 'text-amber-400' : 'text-emerald-400';
                        return (
                          <div className="mt-3 rounded-lg border border-zinc-800/80 bg-zinc-900/60 px-3 py-2.5">
                            <div className="flex items-center justify-between mb-2 font-mono text-[10px] uppercase tracking-[0.15em]">
                              <span className="text-zinc-500">Database storage</span>
                              <span className="text-zinc-500 normal-case tracking-normal text-[11px]"><span className="text-zinc-100">{overview.dbSize.dbSizePretty}</span> / 500 MB · {usedPct.toFixed(1)}%</span>
                            </div>
                            <AsciiBar pct={usedPct} color={color} />
                          </div>
                        );
                      })()}
                    </Panel>

                    <Panel title="Registration" right="read-only">
                      <div className="divide-y divide-zinc-800/80">
                        <InfoRow title="New registrations" desc="When off, the sign-up form is hidden and no new accounts can be created.">
                          <Badge tone={overview.registration.allowRegistration ? 'green' : 'red'}>{overview.registration.allowRegistration ? 'open' : 'closed'}</Badge>
                        </InfoRow>
                        <InfoRow title="User limit" desc="Maximum number of accounts. Only admins can change these settings.">
                          <span className="font-mono text-sm text-zinc-100">{overview.registration.userLimit > 0 ? `${overview.totals.userCount} / ${overview.registration.userLimit}` : 'unlimited'}</span>
                        </InfoRow>
                      </div>
                    </Panel>

                    <Panel title="Totals">
                      <div className="grid grid-cols-2 gap-2">
                        <Stat big label="Users" value={overview.totals.userCount} />
                        <Stat big label="Registered trades" value={(overview.totals.totalTrades ?? 0).toLocaleString()} />
                      </div>
                    </Panel>

                    {/* Active announcements: an expandable row, always shown; managed from the announcements tab */}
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
                                <div key={a.id} className={`p-3 rounded-lg border ${typeColors[a.type] || typeColors.info}`}>
                                  <p className="font-semibold text-sm">{a.title}</p>
                                  <p className="text-xs mt-0.5 opacity-80">{a.message}</p>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      )}
                    </section>
                  </div>
                )
              )}

              {/* USERS */}
              {tab === 'users' && (
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2 mb-2">
                    <input value={userSearch} onChange={e => setUserSearch(e.target.value)} placeholder="Search users…" className={`${termInput} flex-1`} />
                    <p className="font-mono text-[11px] shrink-0 text-zinc-500">{users.length} users</p>
                    <button onClick={fetchAll} className={termBtn}><IconRefresh size={11} />Refresh</button>
                  </div>
                  {shownUsers.length === 0 && <p className="font-mono text-[11px] text-zinc-500 py-10 text-center">no users match “{userSearch}”</p>}
                  {shownUsers.map(u => (
                    <div key={u.username} className={`${termCard} flex items-center gap-3 px-4 py-2.5`}>
                      <div className="w-8 h-8 rounded-full bg-zinc-800 border border-zinc-700 flex items-center justify-center text-zinc-200 font-mono text-xs shrink-0 overflow-hidden">
                        {u.avatarBase64 ? <img src={u.avatarBase64} className="w-full h-full object-cover" alt={u.username} /> : u.username[0].toUpperCase()}
                      </div>
                      <div className="flex-1 min-w-0 flex items-center gap-2 flex-wrap">
                        <span className="font-semibold text-sm truncate">{u.username}</span>
                        {roleTone[u.role] && <Badge tone={roleTone[u.role]}>{u.role}</Badge>}
                        {u.publicInventory && <Badge tone="green">public</Badge>}
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap justify-end">
                        <a href={`/user/${u.username}`} className={termBtn}>Profile</a>
                        {/* Staff profiles and credentials can only be changed by the root admin (from the admin panel) */}
                        {!isStaffRole(u.role) && (<>
                          <button onClick={() => clearBio(u.username)} className={termBtn}>Clear bio</button>
                          <button onClick={() => setResetModal({ username: u.username })} className={termBtnDanger}>Reset password</button>
                        </>)}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* ANNOUNCEMENTS */}
              {tab === 'announcements' && (
                <div className="flex flex-col gap-4">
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
                      {annForm.title && (
                        <div>
                          <label className={termLabel}>Preview</label>
                          <div className={`px-3 py-2 rounded-lg border text-sm ${typeColors[annForm.type] || typeColors.info}`}>
                            <span className="font-semibold">{annForm.title}</span>
                            {annForm.message && <span className="ml-2 opacity-80 text-xs">{annForm.message}</span>}
                          </div>
                        </div>
                      )}
                      <button onClick={postAnn} className={`${termBtnGo} self-start mt-1 px-3 py-1.5`}>Post announcement</button>
                    </div>
                  </Panel>

                  <Panel title="Active announcements" right={String(announcements.length)}>
                    {announcements.length === 0 ? (
                      <p className="font-mono text-[11px] text-zinc-500 py-6 text-center">no announcements posted</p>
                    ) : (
                      <div className="flex flex-col gap-2">
                        {announcements.map(a => (
                          <div key={a.id} className={`flex items-start gap-3 p-3 rounded-lg border ${typeColors[a.type] || typeColors.info}`}>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-2 mb-0.5 flex-wrap">
                                <p className="font-semibold text-sm">{a.title}</p>
                                {(a.posted_by || a.postedBy) && <span className="font-mono text-[10px] opacity-60">by {a.posted_by || a.postedBy}</span>}
                              </div>
                              <p className="text-xs opacity-80">{a.message}</p>
                            </div>
                            <button onClick={() => deleteAnn(a.id)} className="opacity-60 hover:opacity-100 shrink-0 hover:text-red-400 transition" aria-label="Remove"><IconX size={14} /></button>
                          </div>
                        ))}
                      </div>
                    )}
                  </Panel>
                </div>
              )}

              {tab === 'log' && <ModLog />}
            </>
          )}
        </div>

        {/* Section selector: on the left from lg up (order-first), above the content on smaller screens */}
        <aside className="flex flex-col gap-4 order-first w-full lg:w-60 shrink-0 lg:sticky lg:top-8">
          <Panel title="Moderator panel" flush>
            <nav className="divide-y divide-zinc-800/70">
              {SECTIONS.map(sec => {
                const active = tab === sec.key;
                const meta = sec.key === 'users' ? users.length : sec.key === 'announcements' ? announcements.length : null;
                return (
                  <button key={sec.key} type="button" onClick={() => setTab(sec.key)} aria-current={active ? 'page' : undefined}
                    className={`w-full flex items-center justify-between px-4 py-2 font-mono text-xs transition ${active ? 'bg-emerald-500/10 text-emerald-200 shadow-[inset_2px_0_0_rgba(16,185,129,0.8)]' : 'text-zinc-300 hover:bg-zinc-900/60 hover:text-white'}`}>
                    <span>{sec.label}</span>
                    {meta != null && <span className={`text-[11px] tabular-nums ${active ? 'text-emerald-200/70' : 'text-zinc-600'}`}>{meta}</span>}
                  </button>
                );
              })}
            </nav>
          </Panel>
        </aside>
      </div>
    </div>
  );
}
