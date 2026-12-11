import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import apiCache from './apiCache';
import { getToken } from './tokenStore';
import { useIsOnline } from './presence';
import { termCard, termStrip, termBtn, termBtnGo, termInput, Badge, Dot, ROLE_TONE } from './term';
import { IconSearch, IconStar, IconMore } from './icons';
import { useTrades, normalize, fmtSigned } from './tradeStats';
import { buildCapital, fmtMoney } from './capitalStats';

// Account home: where you land after signing in. Inspired by account dashboards such as Cloudflare's: a plain
// header with the main actions, one search that filters the areas and jumps to pages and documents, a table
// with one row per area of the site (star to pin, "..." for quick actions), and a slim side column with a
// 30-day snapshot, what's new and quick links. Deliberately no lists copied from other pages.
// Everything starts from the caches warmed at sign-in and is refreshed in the background.

const DAY = 24 * 60 * 60 * 1000;
const QUOTA_FALLBACK = 100 * 1024 * 1024;
const authHeaders = () => (getToken() ? { Authorization: `Bearer ${getToken()}` } : {});
const fmtBytes = n => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(n >= 10 * 1024 * 1024 ? 0 : 1)} MB` : `${Math.max(0, Math.round(n / 1024))} KB`);
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// "just now", "3 h ago", "yesterday", "3 Nov", "3 Nov 2025"; dayOnly for dates without a time (trades)
function when(d, dayOnly = false) {
  if (!d) return '—';
  const t = d instanceof Date ? d : new Date(d);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (!dayOnly) {
    const s = (now - t) / 1000;
    if (s < 60) return 'just now';
    if (s < 3600) return `${Math.floor(s / 60)} min ago`;
    if (t.getTime() >= startOfToday) return `${Math.floor(s / 3600)} h ago`;
  } else if (t.getTime() >= startOfToday) return 'today';
  if (t.getTime() >= startOfToday - DAY) return 'yesterday';
  return t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(t.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) });
}

// Every page and action Home's search can jump to
const PAGES = [
  { label: 'Add trade', hint: 'Skins', to: '/skins/traderegistry?add=1' },
  { label: 'Check in balances', hint: 'Finance', to: '/finance/assets?checkin=1' },
  { label: 'Upload document', hint: 'Finance', to: '/finance/documents' },
  { label: 'Skins overview', hint: 'Skins', to: '/skins/overview' },
  { label: 'Steam inventory', hint: 'Skins', to: '/skins/inventory' },
  { label: 'Trade registry', hint: 'Skins', to: '/skins/traderegistry' },
  { label: 'Performance', hint: 'Skins', to: '/skins/performance' },
  { label: 'Yearly summary', hint: 'Skins', to: '/skins/summary' },
  { label: 'Asset management (net worth)', hint: 'Finance', to: '/finance/assets' },
  { label: 'Documents', hint: 'Finance', to: '/finance/documents' },
  { label: 'Feed', hint: 'Social', to: '/feed' },
  { label: 'Friends', hint: 'Social', to: '/friends' },
  { label: 'Settings', hint: 'Account', to: '/settings' },
  { label: 'Profile', hint: 'Account', to: '/user' },
  { label: 'Edit profile', hint: 'Account', to: '/profile/edit' },
];
const viewable = mime => mime === 'application/pdf' || mime === 'text/plain' || mime === 'text/csv' || (mime || '').startsWith('image/');

// Starred areas: remembered per account in this browser
const starKey = u => `home-stars:${u}`;
function readStars(u) { try { return new Set(JSON.parse(localStorage.getItem(starKey(u)) || '[]')); } catch { return new Set(); } }
function writeStars(u, set) { try { localStorage.setItem(starKey(u), JSON.stringify([...set])); } catch { /* storage unavailable */ } }

// Load a cached endpoint and refresh it in the background
function useCached(url, ok = d => d && !d.error) {
  const [data, setData] = useState(() => apiCache.get(url));
  useEffect(() => {
    if (!getToken() || !url) return;
    let live = true;
    fetch(url, { headers: authHeaders() }).then(r => r.json())
      .then(d => { if (live && ok(d)) { apiCache.set(url, d); setData(d); } }).catch(() => {});
    return () => { live = false; };
  }, [url]); // eslint-disable-line react-hooks/exhaustive-deps
  return data;
}

function useWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

// Running realised P&L over the last 30 days: 2px line with a 10% wash, a hairline at zero when the line crosses
// it, and a crosshair with the day's value on hover
function Sparkline({ points }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const H = 48, P = 3;
  const vals = points.map(p => p.v);
  const lo = Math.min(0, ...vals), hi = Math.max(0, ...vals);
  const span = hi - lo || 1;
  const x = i => P + (i / (points.length - 1)) * (width - P * 2);
  const y = v => P + (1 - (v - lo) / span) * (H - P * 2);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
  const area = `${line}L${x(points.length - 1).toFixed(1)},${y(lo)}L${x(0).toFixed(1)},${y(lo)}Z`;
  const onMove = e => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left - P) / (width - P * 2)) * (points.length - 1));
    setHover(Math.max(0, Math.min(points.length - 1, i)));
  };
  const h = hover != null ? points[hover] : null;
  return (
    <div ref={ref} className="relative">
      {width > 0 && (
        <svg width={width} height={H} className="block" onMouseMove={onMove} onMouseLeave={() => setHover(null)} role="img"
          aria-label={`Realised profit and loss over the last 30 days, ending at ${fmtSigned(vals[vals.length - 1] || 0)}`}>
          {lo < 0 && hi > 0 && <line x1={P} x2={width - P} y1={y(0)} y2={y(0)} stroke="rgba(63,63,70,0.8)" strokeDasharray="2 3" />}
          <path d={area} fill="#10b981" fillOpacity="0.1" />
          <path d={line} fill="none" stroke="#10b981" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          {h && <>
            <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} stroke="rgba(161,161,170,0.4)" />
            <circle cx={x(hover)} cy={y(h.v)} r="3.5" fill="#10b981" stroke="#09090b" strokeWidth="2" />
          </>}
        </svg>
      )}
      {h && (
        <div className="pointer-events-none absolute -top-7 px-2 py-0.5 rounded border border-zinc-700 bg-zinc-900 font-mono text-[10px] text-zinc-200 whitespace-nowrap"
          style={{ left: Math.min(Math.max(0, x(hover) - 50), Math.max(0, width - 110)) }}>
          {h.d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })} · {fmtSigned(h.v)}
        </div>
      )}
    </div>
  );
}

// Small side-column card: header strip and a body
function Side({ title, children }) {
  return (
    <section className={`${termCard} overflow-hidden`}>
      <header className={termStrip}><span className="flex items-center gap-2 text-zinc-300"><Dot />{title}</span></header>
      {children}
    </section>
  );
}

// Row "..." menu: quick actions for one area
function RowMenu({ label, actions, open, onToggle }) {
  const navigate = useNavigate();
  return (
    <span className="relative inline-flex" onClick={e => e.stopPropagation()}>
      <button onClick={onToggle} aria-haspopup="menu" aria-expanded={open} aria-label={`${label} actions`}
        className="p-1.5 rounded-md text-zinc-500 hover:text-white hover:bg-zinc-800/80 transition"><IconMore size={16} /></button>
      {open && (
        <div role="menu" className="absolute right-0 top-full mt-1 z-20 min-w-44 py-1 rounded-lg border border-zinc-800 bg-zinc-950 shadow-xl shadow-black/40">
          {actions.map(a => (
            <button key={a.label} role="menuitem" onClick={() => { onToggle(); navigate(a.to); }}
              className="w-full text-left px-3 py-1.5 font-mono text-xs text-zinc-300 hover:bg-zinc-900 hover:text-white transition">{a.label}</button>
          ))}
        </div>
      )}
    </span>
  );
}

export default function HomePage({ authUsername }) {
  const navigate = useNavigate();
  const isOnline = useIsOnline();
  const { items } = useTrades();
  const trades = useMemo(() => normalize(items), [items]);
  const docs = useCached('/api/documents');
  const capitalData = useCached('/api/capital');
  const capital = useMemo(() => (capitalData?.accounts?.length ? buildCapital(capitalData) : null), [capitalData]);
  const friends = useCached('/api/friends');
  const feed = useCached('/api/feed', Array.isArray);
  const announcements = useCached('/api/announcements', Array.isArray) || [];
  const profile = useCached(authUsername ? `/api/users/${authUsername}/profile` : null);

  const [stars, setStars] = useState(() => readStars(authUsername));
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [menu, setMenu] = useState(null);

  // Close a row menu on an outside click or Escape
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('click', close);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('click', close); document.removeEventListener('keydown', onKey); };
  }, [menu]);

  // ── Figures ──
  const year = new Date().getFullYear();
  const held = trades.filter(t => !t.sold).length;
  const soldThisYear = trades.filter(t => t.sold && t.sold.getFullYear() === year).length;
  const lastTrade = trades.reduce((m, t) => Math.max(m, t.bought?.getTime() || 0, t.sold?.getTime() || 0), 0);

  const documents = docs?.documents || [];
  const lastDoc = documents.reduce((m, d) => Math.max(m, new Date(d.updatedAt || d.createdAt).getTime() || 0), 0);
  const lastFinance = Math.max(lastDoc, capitalData?.lastCheckIn ? new Date(capitalData.lastCheckIn).getTime() : 0);
  const docSummary = docs ? plural(documents.length, 'document') : null;

  const allFriends = friends?.friends || [];
  const online = allFriends.filter(f => isOnline(f)).length;
  const requests = friends?.incoming?.length || 0;
  const lastPost = Array.isArray(feed) && feed[0]?.createdAt;

  // Snapshot: the last 30 days
  const from = new Date(new Date().setHours(0, 0, 0, 0) - 29 * DAY);
  const recentSales = trades.filter(t => t.sold && t.sold >= from);
  const realised30 = recentSales.reduce((n, t) => n + t.gain, 0);
  const trades30 = trades.filter(t => t.bought && t.bought >= from).length + recentSales.length;
  const docs30 = documents.filter(d => new Date(d.createdAt) >= from).length;
  const spark = Array.from({ length: 30 }, (_, i) => {
    const d = new Date(from.getTime() + i * DAY);
    const end = d.getTime() + DAY;
    return { d, v: recentSales.filter(t => t.sold.getTime() < end).reduce((n, t) => n + t.gain, 0) };
  });

  // ── Areas ──
  const areas = [
    {
      id: 'skins', name: 'Skins', about: 'CS2 trades and Steam inventory', to: '/skins/overview',
      summary: trades.length || items ? `${held} held · ${soldThisYear} sold this year` : '—',
      updated: lastTrade ? when(new Date(lastTrade), true) : '—',
      actions: [
        { label: 'Add trade', to: '/skins/traderegistry?add=1' },
        { label: 'Trade registry', to: '/skins/traderegistry' },
        { label: 'Performance', to: '/skins/performance' },
        { label: 'Yearly summary', to: '/skins/summary' },
      ],
    },
    {
      id: 'finance', name: 'Finance', about: 'Net worth, accounts and private documents', to: '/finance/assets',
      summary: capital?.current
        ? `net worth ${fmtMoney(capital.current.total, capital.cur)}${docSummary ? ` · ${docSummary}` : ''}`
        : docs ? `${docSummary} · ${fmtBytes(docs.usedBytes || 0)} of ${fmtBytes(docs.quotaBytes || QUOTA_FALLBACK)}` : '—',
      updated: lastFinance ? when(new Date(lastFinance)) : '—',
      actions: [
        { label: 'Check in balances', to: '/finance/assets?checkin=1' },
        { label: 'Asset management', to: '/finance/assets' },
        { label: 'Upload document', to: '/finance/documents' },
        { label: 'Documents', to: '/finance/documents' },
      ],
    },
    {
      id: 'social', name: 'Social', about: 'Feed and friends', to: '/feed',
      summary: friends ? `${plural(allFriends.length, 'friend')} · ${online} online${requests ? ` · ${plural(requests, 'request')}` : ''}` : '—',
      updated: lastPost ? when(lastPost) : '—',
      actions: [
        { label: 'Feed', to: '/feed' },
        { label: requests ? `Friend requests (${requests})` : 'Friends', to: '/friends' },
      ],
    },
  ];

  // ── Search: filters the table and lists pages and documents to jump to ──
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = text => words.every(w => text.toLowerCase().includes(w));
  // The table narrows to matching areas; if none match (e.g. a document name) it stays whole under the results
  const matchingAreas = areas.filter(a => !words.length || matches(`${a.name} ${a.about} ${a.summary}`));
  const shownAreas = (matchingAreas.length ? matchingAreas : areas)
    .sort((a, b) => Number(stars.has(b.id)) - Number(stars.has(a.id)));
  const results = !words.length ? [] : [
    ...PAGES.filter(p => matches(`${p.label} ${p.hint}`)),
    ...documents.filter(d => matches(`${d.name} ${d.note || ''}`)).slice(0, 5).map(d => ({
      label: d.name, hint: 'Document',
      to: viewable(d.mime) ? `/finance/documents?open=${d.id}` : `/finance/documents?q=${encodeURIComponent(d.name)}`,
    })),
  ].slice(0, 8);
  const onSearchKey = e => {
    if (!results.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(i => (i + 1) % results.length); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(i => (i - 1 + results.length) % results.length); }
    else if (e.key === 'Enter') { e.preventDefault(); navigate(results[Math.min(active, results.length - 1)].to); }
    else if (e.key === 'Escape') setQuery('');
  };

  const toggleStar = id => setStars(s => {
    const next = new Set(s);
    if (next.has(id)) next.delete(id); else next.add(id);
    writeStars(authUsername, next);
    return next;
  });

  const role = profile?.role || 'user';
  const since = profile?.createdAt ? new Date(profile.createdAt).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) : null;
  const th = 'px-4 py-2.5 font-mono text-[10px] uppercase tracking-[0.15em] text-zinc-500 font-normal text-left';

  return (
    <div className="flex-1 min-h-0 overflow-y-auto text-white">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 flex flex-col gap-6">

        {/* Header */}
        <header className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight">Account home</h1>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 font-mono text-[11px] text-zinc-500">
              <span className="text-zinc-300">{authUsername}</span>
              <Badge tone={ROLE_TONE[role] || 'zinc'}>{role}</Badge>
              {since && <span>member since {since}</span>}
            </p>
          </div>
          <div className="flex gap-2 shrink-0">
            <Link to="/skins/traderegistry?add=1" className={`${termBtnGo} px-3 py-1.5`}>+ Add trade</Link>
            <Link to="/finance/documents" className={`${termBtn} px-3 py-1.5`}>Upload document</Link>
          </div>
        </header>

        <div className="flex flex-col lg:flex-row gap-6 items-stretch lg:items-start">
          {/* Main column: search + areas */}
          <div className="flex-1 min-w-0 flex flex-col gap-3">
            <div className="relative">
              <IconSearch size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
              <input value={query} onChange={e => { setQuery(e.target.value); setActive(0); }} onKeyDown={onSearchKey}
                placeholder="Search areas, pages and documents" aria-label="Search" role="combobox"
                aria-expanded={results.length > 0} aria-controls="home-search-results"
                className={`${termInput} pl-9`} />
              {results.length > 0 && (
                <ul id="home-search-results" role="listbox" className="absolute left-0 right-0 top-full mt-1 z-30 py-1 rounded-lg border border-zinc-800 bg-zinc-950 shadow-xl shadow-black/40">
                  {results.map((r, i) => (
                    <li key={`${r.hint}-${r.label}-${r.to}`} role="option" aria-selected={i === active}>
                      <Link to={r.to} onMouseEnter={() => setActive(i)}
                        className={`flex items-center justify-between gap-3 px-3 py-1.5 text-sm transition ${i === active ? 'bg-zinc-900 text-white' : 'text-zinc-300'}`}>
                        <span className="truncate">{r.label}</span>
                        <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-zinc-500 shrink-0">{r.hint}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className={termCard}>
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-zinc-800/90">
                    <th className="w-10 pl-3" aria-label="Starred" />
                    <th className={th}>Area</th>
                    <th className={`${th} hidden sm:table-cell`}>Summary</th>
                    <th className={`${th} hidden md:table-cell`}>Updated</th>
                    <th className="w-12" aria-label="Actions" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/60">
                  {shownAreas.map(a => (
                    <tr key={a.id} onClick={() => navigate(a.to)} className="cursor-pointer hover:bg-zinc-900/50 transition">
                      <td className="pl-3" onClick={e => e.stopPropagation()}>
                        <button onClick={() => toggleStar(a.id)} aria-pressed={stars.has(a.id)} aria-label={stars.has(a.id) ? `Unstar ${a.name}` : `Star ${a.name}`}
                          className={`p-1.5 rounded-md transition ${stars.has(a.id) ? 'text-amber-300' : 'text-zinc-600 hover:text-zinc-300'}`}>
                          <IconStar size={14} filled={stars.has(a.id)} />
                        </button>
                      </td>
                      <td className="px-4 py-3">
                        <Link to={a.to} onClick={e => e.stopPropagation()} className="font-medium text-zinc-100 hover:text-emerald-300 transition">{a.name}</Link>
                        <p className="text-xs text-zinc-500 mt-0.5">{a.about}</p>
                        <p className="sm:hidden font-mono text-[11px] text-zinc-400 mt-1">{a.summary}</p>
                      </td>
                      <td className="px-4 py-3 hidden sm:table-cell font-mono text-xs text-zinc-300">{a.summary}</td>
                      <td className="px-4 py-3 hidden md:table-cell font-mono text-xs text-zinc-500 whitespace-nowrap">{a.updated}</td>
                      <td className="pr-3 text-right">
                        <RowMenu label={a.name} actions={a.actions} open={menu === a.id} onToggle={() => setMenu(m => (m === a.id ? null : a.id))} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Side column */}
          <aside className="w-full lg:w-80 shrink-0 flex flex-col gap-4">
            <Side title="Last 30 days">
              <div className="p-4 flex flex-col gap-4">
                <div>
                  <p className="font-mono text-[10px] uppercase tracking-[0.15em] text-zinc-500">Realised P&amp;L</p>
                  <p className="font-mono text-2xl text-zinc-100 mt-1">{fmtSigned(realised30)}</p>
                  <div className="mt-3">
                    {recentSales.length ? <Sparkline points={spark} /> : <p className="font-mono text-[11px] text-zinc-600">No sales in the last 30 days.</p>}
                  </div>
                </div>
                <dl className="grid grid-cols-2 gap-3 pt-3 border-t border-zinc-800/80">
                  <div><dt className="font-mono text-[10px] uppercase tracking-[0.15em] text-zinc-500">Trades</dt><dd className="font-mono text-sm text-zinc-200 mt-0.5">{trades30}</dd></div>
                  <div><dt className="font-mono text-[10px] uppercase tracking-[0.15em] text-zinc-500">Documents</dt><dd className="font-mono text-sm text-zinc-200 mt-0.5">+{docs30}</dd></div>
                </dl>
              </div>
            </Side>

            <Side title="What's new">
              {announcements.length === 0 ? (
                <p className="px-4 py-4 text-xs text-zinc-500">Nothing new right now.</p>
              ) : (
                <ul className="divide-y divide-zinc-800/70">
                  {announcements.slice(0, 4).map(a => (
                    <li key={a.id} className="px-4 py-3">
                      <p className="text-sm text-zinc-100">{a.title}</p>
                      {a.message && <p className="text-xs text-zinc-500 mt-0.5 break-words">{a.message}</p>}
                    </li>
                  ))}
                </ul>
              )}
            </Side>

            <Side title="Quick links">
              <nav className="flex flex-col py-1">
                {[['Settings', '/settings'], ['Your profile', '/user'], ['Edit profile', '/profile/edit'], ['Friends', '/friends']].map(([label, to]) => (
                  <Link key={to} to={to} className="flex items-center justify-between px-4 py-1.5 font-mono text-xs text-zinc-400 hover:text-white hover:bg-zinc-900/60 transition">
                    {label}<span className="text-zinc-600">→</span>
                  </Link>
                ))}
              </nav>
            </Side>
          </aside>
        </div>
      </div>
    </div>
  );
}
