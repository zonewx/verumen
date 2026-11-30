import { useState, useEffect, useCallback, useRef, Fragment } from 'react';
import { useLocation, useNavigate, Link } from 'react-router-dom';
import apiCache from './apiCache';
import { getToken } from './tokenStore';
import { flash } from './flash';
import { contentColumn } from './ui';
import { termBtn, termBtnGo, termBtnDanger, termInput, termCard, termLabel, Dot, TermLoading, Badge, Panel, AsciiLoader, Busy } from './term';

// Section list on the left (replaces the Skins dropdown in the top bar), same as the admin/moderator panels
const SKINS_SECTIONS = [
  { key: 'overview', label: 'Overview', path: '/skins/overview' },
  { key: 'inventory', label: 'Steam Inventory', path: '/skins/inventory' },
  { key: 'tracker', label: 'Trade Registry', path: '/skins/traderegistry' },
  { key: 'performance', label: 'Performance', path: '/skins/performance' },
  { key: 'summary', label: 'Yearly summary', path: '/skins/summary' },
];
import { IconX, IconImage } from './icons';
import SkinsPerformance from './SkinsPerformance';
import SkinsSummary from './SkinsSummary';

// Item search: the query is split into words, and a name matches when it contains every word, in any order
// ("karambit lore" finds "★ Karambit | Lore (Field-Tested)"). An empty query matches everything.
function matchesWords(name, query) {
  const words = (query || '').toLowerCase().split(/[\s|★™]+/).filter(Boolean);
  const hay = (name || '').toLowerCase();
  return words.every(w => hay.includes(w));
}


// Vanilla = special item (★) with no skin pattern (no |)
const withVanilla = n => (n && n.includes('★') && !n.includes('|')) ? `${n} | Vanilla` : (n || '');

const parseExteriorFromName = n => { const m = n?.match(/\((Factory New|Minimal Wear|Field-Tested|Well-Worn|Battle-Scarred)\)/); return m?.[1] || null; };
// Exterior is never picked by hand: it follows the float, or is N/A for items without a wear
function ExteriorReadout({ hasExterior, floatValue, exterior }) {
  const known = hasExterior && floatValue !== '' && floatValue != null;
  return (
    <div>
      <label className={termLabel}>Exterior</label>
      <div className={`${termInput} flex items-center ${known ? 'text-white' : 'text-zinc-500'}`}>
        {!hasExterior ? 'N/A' : (known ? exterior : '—')}
      </div>
    </div>
  );
}
const floatToExterior = v => { const f = parseFloat(v); if (isNaN(f)) return null; if (f < 0.07) return 'Factory New'; if (f < 0.15) return 'Minimal Wear'; if (f < 0.38) return 'Field-Tested'; if (f < 0.45) return 'Well-Worn'; return 'Battle-Scarred'; };

function NumInput({ value, onChange, step = 'any', min, max, placeholder, disabled, className, wrapperClass = '' }) {
  return (
    <input
      type="number" inputMode="decimal" step={step} min={min} max={max}
      value={value} onChange={onChange} placeholder={placeholder} disabled={disabled}
      onWheel={e => e.currentTarget.blur()}
      className={`${className} ${wrapperClass} [appearance:textfield] [&::-webkit-inner-spin-button]:hidden [&::-webkit-outer-spin-button]:hidden`}
    />
  );
}

// Typed date field (no native picker): digits are formatted as "YYYY - MM - DD" while typing,
// and onChange only receives an ISO date once all 8 digits form a real date, '' otherwise.
const fmtDateDigits = d => [d.slice(0, 4), d.slice(4, 6), d.slice(6, 8)].filter(Boolean).join(' - ');
const digitsToIso = d => {
  if (d.length !== 8) return '';
  const iso = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
  const dt = new Date(`${iso}T00:00:00Z`);
  return !isNaN(dt) && dt.toISOString().slice(0, 10) === iso ? iso : '';
};
function DateInput({ value, onChange, className }) {
  const [text, setText] = useState(() => fmtDateDigits((value || '').replace(/\D/g, '')));
  useEffect(() => {
    if ((value || '') !== digitsToIso(text.replace(/\D/g, ''))) setText(fmtDateDigits((value || '').replace(/\D/g, '')));
  }, [value]);
  return (
    <input
      type="text" inputMode="numeric" placeholder="YYYY - MM - DD" value={text}
      onChange={e => {
        const digits = e.target.value.replace(/\D/g, '').slice(0, 8);
        setText(fmtDateDigits(digits));
        onChange(digitsToIso(digits));
      }}
      className={className}
    />
  );
}

// Every price is entered and stored in USD — no conversion anywhere
function fmtUSD(n) {
  const v = Number(n) || 0;
  return `${v < 0 ? '-' : ''}$${Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

// ── Terminal design helpers for this page ─────────────────────────────────────
const segWrap = 'flex rounded-md border border-zinc-800 bg-zinc-900/70 p-0.5 gap-0.5 shrink-0';
const segBtn = active => `px-2.5 py-1 rounded font-mono text-[11px] transition ${active ? 'bg-emerald-500/10 text-emerald-200 shadow-[inset_0_0_0_1px_rgba(16,185,129,0.3)]' : 'text-zinc-500 hover:text-zinc-200'}`;
const modalShell = 'bg-zinc-950 border border-zinc-800/90 rounded-xl shadow-2xl shadow-black/60';
const monoLabel = 'font-mono text-[10px] uppercase tracking-[0.15em] text-zinc-500';
const statBox = 'rounded-lg border border-zinc-800/80 bg-zinc-900/60 px-3 py-2';
const CARD_BG = '#111113';
const unitTag = 'shrink-0 self-center font-mono text-[11px] text-zinc-500';

// Page heading: mono uppercase title with the emerald dot, optional subtitle, and actions on the right
function PageHead({ title, sub, children }) {
  return (
    <div className="flex items-end justify-between gap-3 flex-wrap">
      <div className="min-w-0">
        <h2 className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.2em] text-zinc-300"><Dot />{title}</h2>
        {sub && <p className="mt-1.5 text-xs text-zinc-500">{sub}</p>}
      </div>
      {children && <div className="flex items-center gap-2 flex-wrap">{children}</div>}
    </div>
  );
}

// Dialog header strip: optional back arrow, mono title, optional subtitle, close button
function ModalHead({ title, sub, onClose, onBack, dot }) {
  return (
    <header className="flex items-center gap-3 px-4 h-11 border-b border-zinc-800/90 shrink-0 select-none">
      {onBack && (
        <button onClick={onBack} className="text-zinc-500 hover:text-white transition shrink-0" aria-label="Back">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5M12 5l-7 7 7 7"/></svg>
        </button>
      )}
      <span className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.2em] text-zinc-300 shrink-0"><Dot className={dot} />{title}</span>
      {sub && <span className="font-mono text-[11px] text-zinc-500 truncate min-w-0">{sub}</span>}
      <button onClick={onClose} className="ml-auto text-zinc-500 hover:text-white transition shrink-0" aria-label="Close"><IconX size={14} /></button>
    </header>
  );
}

// Compact search field; Esc clears it
function SearchBox({ value, onChange, placeholder, className = '' }) {
  return (
    <div className={`flex items-center gap-2 px-3 h-8 rounded-lg border bg-zinc-900/70 border-zinc-800 focus-within:border-emerald-500/40 focus-within:ring-2 focus-within:ring-emerald-500/10 transition ${className}`}>
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-zinc-500 shrink-0" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
      <input
        value={value}
        onChange={e => onChange(e.target.value)}
        onKeyDown={e => { if (e.key === 'Escape') { onChange(''); e.currentTarget.blur(); } }}
        placeholder={placeholder}
        className="bg-transparent outline-none flex-1 min-w-0 font-mono text-xs text-white placeholder-zinc-600"
      />
      {value && <button type="button" onClick={() => onChange('')} className="text-zinc-500 hover:text-white transition shrink-0" aria-label="Clear search"><IconX size={12} /></button>}
    </div>
  );
}

const _screenshotCache = {};

function SteamScreenshotEmbed({ url }) {
  const match = url?.match(/id=(\d+)/);
  const cacheKey = match?.[1];
  const [preview, setPreview] = useState(() => (cacheKey ? _screenshotCache[cacheKey] ?? null : null));
  const [loading, setLoading] = useState(!preview && !!cacheKey);
  const [notPublic, setNotPublic] = useState(false);

  useEffect(() => {
    if (!cacheKey || _screenshotCache[cacheKey]) return;
    setLoading(true);
    const token = getToken();
    fetch(`/api/cs/steam/screenshot/${cacheKey}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then(r => r.json())
      .then(d => { if (d.previewUrl) { _screenshotCache[cacheKey] = d.previewUrl; setPreview(d.previewUrl); } else if (d.notPublic) setNotPublic(true); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [cacheKey]);

  if (!url) return null;
  if (!loading && !preview && notPublic) return (
    <div className="mt-2 flex items-center gap-2 p-3 rounded-lg border bg-zinc-900/60 border-zinc-800 font-mono text-xs text-zinc-500">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-zinc-500 shrink-0" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
      screenshot not public
    </div>
  );
  return (
    <a href={url} target="_blank" rel="noreferrer" className="block mt-2 rounded-lg overflow-hidden group border border-zinc-800">
      {loading && (
        <TermLoading label="Loading preview" className="p-3 bg-zinc-900/60" />
      )}
      {!loading && preview && (
        <div className="relative">
          <img src={preview} alt="Steam screenshot" className="w-full object-contain" />
          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition flex items-center justify-center">
            <span className="opacity-0 group-hover:opacity-100 transition text-zinc-100 font-mono text-[11px] bg-zinc-950/85 border border-zinc-800 px-2.5 py-1 rounded-md">view on steam ↗</span>
          </div>
        </div>
      )}
      {!loading && !preview && (
        <div className="flex items-center gap-3 p-3 bg-zinc-900/60 hover:bg-zinc-900 transition">
          <div className="flex-1 min-w-0">
            <p className={monoLabel}>Steam screenshot</p>
            <p className="font-mono text-[11px] text-zinc-400 truncate mt-0.5">{url}</p>
          </div>
        </div>
      )}
    </a>
  );
}

function authHeaders(extra = {}) {
  const token = getToken();
  return { ...(token ? { 'Authorization': `Bearer ${token}` } : {}), ...extra };
}

function SkinCard({ item, onClick, inRegistry, registryId }) {
  const [hovered, setHovered] = useState(false);
  const isSpecial = item.quality && (item.quality.includes('StatTrak') || item.quality.includes('Souvenir'));
  const qualityColor = item.quality?.includes('StatTrak') ? '#cf6a32' : item.quality?.includes('Souvenir') ? '#ffd700' : null;

  const addRegistryUrl = (() => {
    const baseName = item.name
      .replace(/^StatTrak™\s*/i, '')
      .replace(/\s*\((Factory New|Minimal Wear|Field-Tested|Well-Worn|Battle-Scarred)\)\s*$/i, '');
    const params = new URLSearchParams({ addSkin: baseName });
    if (item.exterior) params.set('exterior', item.exterior); else params.set('noExterior', '1');
    if (item.quality?.toLowerCase().includes('stattrak')) params.set('statTrak', '1');
    if (item.iconUrl) params.set('iconUrl', item.iconUrl);
    if (item.assetId) params.set('assetId', String(item.assetId));
    return `/skins/traderegistry?${params.toString()}`;
  })();

  return (
    <div
      onClick={onClick}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={`relative rounded-xl border flex flex-col transition hover:scale-[1.02] hover:z-10 ${onClick ? 'cursor-pointer' : ''} ${inRegistry ? 'border-emerald-500/40' : 'border-zinc-800 hover:border-zinc-700'}`}
      style={{ background: item.rarityColor ? `linear-gradient(160deg, ${item.rarityColor}22 0%, transparent 100%), ${CARD_BG}` : CARD_BG }}
    >
      {/* Image area */}
      <div className="relative p-3 pb-2">
        {inRegistry && (
          <div className="absolute top-2 right-2 z-10 flex items-center gap-1.5 bg-zinc-950/90 border border-emerald-500/30 rounded px-1.5 py-0.5">
            <span className="w-1 h-1 rounded-full bg-emerald-400" /><span className="font-mono text-[9px] text-emerald-300 uppercase tracking-wider">in registry</span>
          </div>
        )}
        {item.iconUrl
          ? <img src={item.iconUrl} alt={item.name} className="w-full h-24 object-contain mt-5" />
          : <div className="w-full h-24 flex items-center justify-center mt-5 text-zinc-600"><IconImage size={32} /></div>
        }
        {/* Sticker row */}
        {item.stickers?.length > 0 && (
          <div className="relative z-10 flex gap-1 mt-1.5 flex-wrap">
            {item.stickers.map((s, i) => (
              <div key={i} className="relative group">
                <img src={s.url} alt={s.name} className="w-9 h-9 object-contain opacity-85 hover:opacity-100 transition" />
                {s.name && (
                  <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-2 py-1 bg-zinc-950 border border-zinc-800 rounded-md shadow-xl opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-[100] whitespace-nowrap">
                    <p className="font-mono text-[11px] text-zinc-100">{s.name}</p>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Info area */}
      <div className="px-3 pb-3 flex flex-col flex-1">
        <div className="mt-auto flex flex-col gap-0.5">
          {/* Rarity badge */}
          <div className="flex items-center gap-1.5 mb-0.5">
            {item.rarityColor && (
              <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: item.rarityColor }} />
            )}
            {item.rarity && <span className="font-mono text-[10px]" style={{ color: item.rarityColor || 'inherit' }}>{item.rarity}</span>}
          </div>

          {/* Name — StatTrak™ prefix and wear suffix stripped since both shown separately */}
          <p className="text-xs font-semibold leading-tight line-clamp-2" title={item.name}>
            {item.name.replace(/^StatTrak™\s*/i, '').startsWith('★') && <span className="mr-0.5">★</span>}
            {item.name
              .replace(/^★\s*/, '')
              .replace(/^StatTrak™\s*/i, '')
              .replace(/\s*\((Factory New|Minimal Wear|Field-Tested|Well-Worn|Battle-Scarred)\)\s*$/i, '')}
          </p>

          {/* StatTrak / Souvenir + Exterior on same row */}
          {(isSpecial || item.exterior) && (
            <div className="flex items-center gap-1.5">
              {isSpecial && (
                <span className="font-mono text-[10px]" style={{ color: qualityColor }}>{item.quality}</span>
              )}
              {item.exterior && (
                <span className="font-mono text-[10px] text-zinc-500">{item.exterior}</span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Swoop-in button — absolute overlay, card height never changes */}
      <div
        className="absolute inset-x-0 px-3 pb-3 pt-10"
        style={{
          bottom: '1px',
          borderRadius: '0 0 11px 11px',
          background: `linear-gradient(to top, ${CARD_BG} 55%, transparent)`,
          opacity: hovered ? 1 : 0,
          transform: hovered ? 'translateY(0)' : 'translateY(8px)',
          pointerEvents: hovered ? 'auto' : 'none',
          transition: 'opacity 200ms ease-out, transform 200ms ease-out',
        }}
      >
        {inRegistry ? (
          <a
            href={`/skins/traderegistry${registryId ? `?expand=${registryId}` : ''}`}
            target="_blank"
            rel="noreferrer"
            onClick={e => e.stopPropagation()}
            className={`${termBtnGo} w-full py-1.5`}
          >
            View in registry
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M18 13v6a2 2 0 01-2 2H5a2 2 0 01-2-2V8a2 2 0 012-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/>
            </svg>
          </a>
        ) : (
          <a
            href={addRegistryUrl}
            target="_blank"
            rel="noreferrer"
            onClick={e => e.stopPropagation()}
            className={`${termBtn} w-full py-1.5`}
          >
            Add to registry
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
              <line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/>
            </svg>
          </a>
        )}
      </div>
    </div>
  );
}

export default function CSSkins({ authUsername }) {
  const location = useLocation();
  const navigate = useNavigate();
  const tab = location.pathname === '/skins/inventory' ? 'inventory'
    : location.pathname === '/skins/traderegistry' ? 'tracker'
    : location.pathname === '/skins/performance' ? 'performance'
    : location.pathname === '/skins/summary' ? 'summary'
    : 'overview';
  const tabPaths = { overview: '/skins/overview', inventory: '/skins/inventory', tracker: '/skins/traderegistry' };
  const setTab = (t) => navigate(tabPaths[t] || '/skins/overview');

  const [settings, setSettings] = useState(() => apiCache.get('/api/cs/settings') || {});
  const [steamInventory, setSteamInventory] = useState(null);
  const [steamLoading, setSteamLoading] = useState(false);
  const [steamError, setSteamError] = useState('');
  const [invSort, setInvSort] = useState('default');
  const [invSearch, setInvSearch] = useState('');
const [inventory, setInventory] = useState(() => apiCache.get('/api/cs/inventory') || []);
  const [pnl, setPnl] = useState(() => apiCache.get('/api/cs/pnl'));
  // ?add=1 (e.g. "Add trade" on Home) opens the add dialog at its first step
  const [openAddOnLoad] = useState(() => new URLSearchParams(location.search).get('add') === '1');
  const [showAddForm, setShowAddForm] = useState(openAddOnLoad);
  const [addModalTab, setAddModalTab] = useState(openAddOnLoad ? null : 'inventory');
  useEffect(() => {
    if (openAddOnLoad) navigate(location.pathname, { replace: true }); // drop ?add=1 so a refresh doesn't reopen it
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [modalInventory, setModalInventory] = useState(null);
  const [modalInvLoading, setModalInvLoading] = useState(false);
  const [modalInvSearch, setModalInvSearch] = useState('');
  const [modalInvSort, setModalInvSort] = useState('default');
  const [selectedModalItem, setSelectedModalItem] = useState(null);
  const [showEditForm, setShowEditForm] = useState(null);
  const [editModalTab, setEditModalTab] = useState('skin');
  const [editInvSearch, setEditInvSearch] = useState('');
  const [selectedEditItem, setSelectedEditItem] = useState(null);
  const [editForm, setEditForm] = useState({});
  const [showSellForm, setShowSellForm] = useState(null);
  const [iconResetting, setIconResetting] = useState(false);
  const [skinSearch, setSkinSearch] = useState('');
  const [skinSearchResults, setSkinSearchResults] = useState([]);
  const skinSearchRef = useRef(null);
  useEffect(() => {
    if (skinSearchResults.length === 0) return;
    const close = e => { if (!skinSearchRef.current?.contains(e.target)) setSkinSearchResults([]); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [skinSearchResults.length]);
  const [filterSold, setFilterSold] = useState('all');
  const [expandedRows, setExpandedRows] = useState(new Set());
  const [openActionMenu, setOpenActionMenu] = useState(null);
  const [menuPos, setMenuPos] = useState(null);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(null);
  const [trackerSearch, setTrackerSearch] = useState('');
  const [sortCol, setSortCol] = useState('purchase_date');
  const [sortDir, setSortDir] = useState('desc');
  const [addForm, setAddForm] = useState({
    skin_name: '', statTrak: false, hasExterior: true, exterior: 'Factory New', float_value: '', pattern: '',
    purchase_price: '',
    purchase_date: new Date().toISOString().split('T')[0],
    notes: '', screenshot_url: '', icon_url: ''
  });
  const [sellForm, setSellForm] = useState({
    sale_price: '',
    sale_date: new Date().toISOString().split('T')[0],
    notes: '', screenshot_url: ''
  });


  const _urlParams = new URLSearchParams(location.search);
  const expandParam = _urlParams.get('expand');
  const addSkinParam = _urlParams.get('addSkin');

  // Close the row action menu when clicking outside or scrolling
  useEffect(() => {
    if (!openActionMenu) return;
    const close = () => { setOpenActionMenu(null); setMenuPos(null); };
    document.addEventListener('click', close);
    document.addEventListener('scroll', close, true);
    return () => { document.removeEventListener('click', close); document.removeEventListener('scroll', close, true); };
  }, [openActionMenu]);

  // Auto-expand + scroll to a registry row when ?expand=<id> is in the URL
  useEffect(() => {
    if (!expandParam || inventory.length === 0) return;
    const id = parseInt(expandParam, 10);
    setExpandedRows(prev => new Set([...prev, id]));
    setTimeout(() => {
      document.getElementById(`registry-row-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 150);
  }, [expandParam, inventory.length]);

  // Pre-fill and open the add form when ?addSkin=... is in the URL
  useEffect(() => {
    if (!addSkinParam) return;
    setAddForm(f => ({
      ...f,
      skin_name: addSkinParam,
      statTrak: _urlParams.get('statTrak') === '1',
      hasExterior: _urlParams.get('noExterior') !== '1',
      exterior: _urlParams.get('exterior') || 'Factory New',
      icon_url: _urlParams.get('iconUrl') || '',
      float_value: '',
      pattern: '',
      _assetId: _urlParams.get('assetId') || null,
    }));
    setSkinSearch(addSkinParam);
    setAddModalTab('manual');
    setShowAddForm(true);
  }, [addSkinParam]);


  const [addError, setAddError] = useState('');
  const [sellError, setSellError] = useState('');
  // Closing a modal clears its error, so the next open starts fresh
  const closeSellModal = () => { setShowSellForm(null); setSellError(''); };

  // Sends a JSON request; returns null on success or a message to show the user on failure
  const sendJson = async (url, method, body) => {
    try {
      const res = await fetch(url, {
        method,
        headers: authHeaders(body ? { 'Content-Type': 'application/json' } : {}),
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (res.ok) return null;
      const d = await res.json().catch(() => ({}));
      return d.error || `Server error ${res.status}`;
    } catch {
      return 'Network error — please try again.';
    }
  };

  const fetchAll = useCallback(async () => {
    try {
      const h = authHeaders();
      const [inv, p, s] = await Promise.all([
        fetch('/api/cs/inventory', { headers: h }).then(r => r.json()),
        fetch('/api/cs/pnl', { headers: h }).then(r => r.json()),
        fetch('/api/cs/settings', { headers: h }).then(r => r.json()),
      ]);
      apiCache.set('/api/cs/inventory', Array.isArray(inv) ? inv : []);
      apiCache.set('/api/cs/pnl', p);
      apiCache.set('/api/cs/settings', s);
      setInventory(Array.isArray(inv) ? inv : []);
      setPnl(p);
      setSettings(s);
    } catch(e) { console.error(e); }
  }, []);

  useEffect(() => { fetchAll(); }, [fetchAll]);

  // Auto-fetch missing Steam market icons for items without one
  useEffect(() => {
    if (!inventory.length) return;
    if (!inventory.some(i => !i.icon_url)) return;
    const h = authHeaders();
    fetch('/api/cs/sync-icons', { method: 'POST', headers: h })
      .then(r => r.json())
      .then(d => { if (d.updated > 0) fetchAll(); })
      .catch(() => {});
  }, [inventory.length]);

  // Load the Steam inventory on any Skins page, so the section list can show its item count right away.
  // fetchSteamInventory uses the 24h browser cache first, so this rarely hits Steam.
  useEffect(() => {
    if (settings.steam_id) {
      fetchSteamInventory();
    }
  }, [settings.steam_id, tab]);



  const INVENTORY_CACHE_TTL = 24 * 60 * 60 * 1000; // 24h auto-refresh
  const INVENTORY_CACHE_VERSION = 3; // bump when item shape changes

  const fetchSteamInventory = async (force = false) => {
    const id = settings.steam_id;
    if (!id) { setSteamError('No Steam ID linked — set it in your profile settings'); return; }
    if (!force) {
      try {
        const cached = localStorage.getItem(`steam_inv_cache:${id}`);
        if (cached) {
          const { data, ts, v } = JSON.parse(cached);
          if (v === INVENTORY_CACHE_VERSION && Date.now() - ts < INVENTORY_CACHE_TTL) { setSteamInventory(data); return; }
        }
      } catch { /* ignore */ }
    }
    setSteamLoading(true); setSteamError('');
    try {
      const res = await fetch(`/api/cs/steam/inventory/${id}`, { headers: authHeaders() });
      const data = await res.json();
      if (!res.ok) { setSteamError(data.error || 'Failed to fetch inventory'); }
      else {
        setSteamInventory(data);
        try { localStorage.setItem(`steam_inv_cache:${id}`, JSON.stringify({ data, ts: Date.now(), v: INVENTORY_CACHE_VERSION })); } catch { /* ignore */ }
      }
    } catch(e) { setSteamError('Network error: ' + e.message); }
    setSteamLoading(false);
  };

  const loadModalInventory = async () => {
    if (modalInventory) return;
    const id = settings.steam_id;
    if (!id) return;
    // Use the same localStorage cache as the inventory tab
    try {
      const cached = localStorage.getItem(`steam_inv_cache:${id}`);
      if (cached) {
        const { data, ts, v } = JSON.parse(cached);
        if (v === INVENTORY_CACHE_VERSION && Date.now() - ts < INVENTORY_CACHE_TTL) { setModalInventory((data.items || []).filter(i => i.tradable)); return; }
      }
    } catch { /* ignore */ }
    setModalInvLoading(true);
    try {
      const res = await fetch(`/api/cs/steam/inventory/${id}`, { headers: authHeaders() });
      const data = await res.json();
      if (res.ok) {
        setModalInventory((data.items || []).filter(i => i.tradable));
        try { localStorage.setItem(`steam_inv_cache:${id}`, JSON.stringify({ data, ts: Date.now(), v: INVENTORY_CACHE_VERSION })); } catch { /* ignore */ }
      }
    } catch { /* ignore */ }
    setModalInvLoading(false);
  };

  const openAddModal = () => {
    setShowAddForm(true);
    setAddModalTab(null);
    setSelectedModalItem(null);
    setModalInvSearch('');
    setModalInvSort('default');
  };

  const closeAddModal = () => {
    setShowAddForm(false);
    setAddError('');
    setSelectedModalItem(null);
    setSkinSearchResults([]);
    setSkinSearch('');
    setModalInvSearch('');
  };

  const selectModalSkin = (item) => {
    setSelectedModalItem(item);
    const exterior = parseExteriorFromName(item.name);
    setAddForm(f => ({ ...f, skin_name: withVanilla(item.name), icon_url: item.iconUrl || '', hasExterior: !!exterior, float_value: '', ...(exterior ? { exterior } : {}) }));
  };

  const searchSkins = async (q) => {
    if (q.length < 1) { setSkinSearchResults([]); return; }
    try {
      const res = await fetch(`/api/cs/skins/search/${encodeURIComponent(q)}`, { headers: authHeaders() });
      setSkinSearchResults(await res.json());
    } catch { /* ignore */ }
  };

  const addItem = async () => {
    if (!addForm.skin_name || !addForm.purchase_price || !addForm.purchase_date) return;
    // Construct full skin name from parts (only in manual tab)
    const isManual = !selectedModalItem;
    let finalSkinName = addForm.skin_name;
    if (isManual) {
      const stripped = finalSkinName.replace(/^StatTrak™\s*/, '').replace(/\s*\((Factory New|Minimal Wear|Field-Tested|Well-Worn|Battle-Scarred)\)\s*$/, '').trim();
      finalSkinName = (addForm.statTrak ? 'StatTrak™ ' : '') + stripped + (addForm.hasExterior ? ` (${addForm.exterior})` : '');
    }
    const payload = { ...addForm, skin_name: finalSkinName };
    if (!addForm.hasExterior) payload.exterior = null;
    delete payload.statTrak; delete payload.hasExterior;
    const pendingAssetId = payload._assetId;
    delete payload._assetId;
    if (selectedModalItem) {
      payload.steam_asset_id = selectedModalItem.assetId;
      payload.stickers = selectedModalItem.stickers || [];
    } else if (pendingAssetId) {
      payload.steam_asset_id = pendingAssetId;
    }
    setAddError('');
    // On failure keep the modal open with the form intact so nothing has to be re-entered
    const err = await sendJson('/api/cs/inventory', 'POST', payload);
    if (err) { setAddError(err); return; }
    closeAddModal();
    setAddForm({
      skin_name: '', statTrak: false, hasExterior: true, exterior: 'Factory New', float_value: '', pattern: '',
      purchase_price: '',
      purchase_date: new Date().toISOString().split('T')[0],
      notes: '', screenshot_url: '', icon_url: '', _assetId: null,
    });
    await fetchAll();
  };

  const sellItem = async (id) => {
    if (!sellForm.sale_price || !sellForm.sale_date) return;
    setSellError('');
    const err = await sendJson(`/api/cs/inventory/${id}/sell`, 'POST', sellForm);
    if (err) { setSellError(err); return; }
    closeSellModal();
    setSellForm({
      sale_price: '',
      sale_date: new Date().toISOString().split('T')[0],
      notes: '', screenshot_url: ''
    });
    await fetchAll();
  };

  const deleteItem = async (id) => {
    const err = await sendJson(`/api/cs/inventory/${id}`, 'DELETE');
    if (err) flash(`✗ Could not delete trade: ${err}`, 5000);
    await fetchAll();
  };

  const openEditModal = (item) => {
    setShowEditForm(item);
    setEditModalTab('skin');
    setEditInvSearch('');
    setSelectedEditItem(null);
    setEditForm({
      skin_name: item.skin_name || '',
      // Items without a wear (vanilla knives etc.) keep exterior null instead of becoming Factory New
      hasExterior: !!item.exterior,
      exterior: item.exterior || null,
      float_value: item.float_value ?? '',
      pattern: item.pattern || '',
      purchase_price: item.purchase_price ?? '',
      purchase_date: item.purchase_date || new Date().toISOString().split('T')[0],
      notes: item.notes || '',
      screenshot_url: item.screenshot_url || '',
      steam_asset_id: item.steam_asset_id || null,
      icon_url: item.icon_url || '',
      stickers: item.stickers || [],
    });
    loadModalInventory();
  };

  const closeEditModal = () => {
    setShowEditForm(null);
    setSelectedEditItem(null);
    setEditInvSearch('');
    setEditSaveError('');
  };

  const selectEditSkin = (item) => {
    setSelectedEditItem(item);
    // The linked item decides whether there is a wear; the float (if typed) decides which one
    const ext = parseExteriorFromName(item.name);
    setEditForm(f => ({
      ...f, skin_name: item.name, steam_asset_id: item.assetId, icon_url: item.iconUrl || '', stickers: item.stickers || [],
      hasExterior: !!ext,
      exterior: ext ? (floatToExterior(f.float_value) || ext) : null,
    }));
  };

  const resetIcon = async () => {
    if (!showEditForm) return;
    setIconResetting(true);
    try {
      const res = await fetch(`/api/cs/inventory/${showEditForm.id}/reset-icon`, {
        method: 'POST',
        headers: authHeaders(),
      });
      if (res.ok) {
        const { iconUrl } = await res.json();
        setEditForm(f => ({ ...f, icon_url: iconUrl || '' }));
        setShowEditForm(f => ({ ...f, icon_url: iconUrl || '' }));
      }
    } finally {
      setIconResetting(false);
    }
  };

  const [editSaveError, setEditSaveError] = useState('');

  const saveEdit = async () => {
    if (!editForm.skin_name || editForm.purchase_price === '' || !editForm.purchase_date) return;
    setEditSaveError('');
    const payload = {
      ...editForm,
      // A linked inventory item without an icon keeps the trade's current icon instead of clearing it
      ...(selectedEditItem ? { steam_asset_id: selectedEditItem.assetId, ...(selectedEditItem.iconUrl ? { icon_url: selectedEditItem.iconUrl } : {}) } : {}),
    };
    const res = await fetch(`/api/cs/inventory/${showEditForm.id}`, {
      method: 'PUT',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      const d = await res.json().catch(() => ({}));
      setEditSaveError(d.error || `Server error ${res.status}`);
      return;
    }
    closeEditModal();
    await fetchAll();
  };

  const toggleSort = (col) => {
    if (sortCol === col) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortCol(col); setSortDir('desc'); }
  };

  const SortIcon = ({ col }) => {
    if (sortCol !== col) return <span className="opacity-30 ml-1">↕</span>;
    return <span className="ml-1 text-emerald-400">{sortDir === 'asc' ? '↑' : '↓'}</span>;
  };

  const filteredInv = inventory
    .filter(i => {
      if (filterSold === 'active') return !i.sold;
      if (filterSold === 'sold') return i.sold;
      return true;
    })
    .filter(i => matchesWords(i.skin_name, trackerSearch))
    .sort((a, b) => {
      let av = a[sortCol], bv = b[sortCol];
      if (sortCol === 'pnl') {
        av = a.sold ? ((a.sale_price || 0) - (a.purchase_price || 0)) : null;
        bv = b.sold ? ((b.sale_price || 0) - (b.purchase_price || 0)) : null;
      }
      if (av == null) av = '';
      if (bv == null) bv = '';
      if (typeof av === 'string') av = av.toLowerCase();
      if (typeof bv === 'string') bv = bv.toLowerCase();
      if (av < bv) return sortDir === 'asc' ? -1 : 1;
      if (av > bv) return sortDir === 'asc' ? 1 : -1;
      return 0;
    });

  const registeredAssetIds = new Set(inventory.filter(i => i.steam_asset_id).map(i => i.steam_asset_id));

  const PnlCard = ({ label, value, positive, sub }) => (
    <div className={`${termCard} px-4 py-3.5`}>
      <p className={`${monoLabel} mb-1.5`}>{label}</p>
      <p className={`font-mono text-2xl ${positive === undefined ? 'text-zinc-100' : positive ? 'text-emerald-400' : 'text-red-400'}`}>{value}</p>
      {sub && <p className="font-mono text-[11px] mt-1 text-zinc-500">{sub}</p>}
    </div>
  );

  return (
    <div className={`flex flex-col flex-1 min-h-0 overflow-y-auto text-white`}>
      <div className={`${contentColumn} px-6 py-8 w-full flex flex-col lg:flex-row gap-4 items-stretch lg:items-start`}>

        {/* Section selector: on the left from lg up (order-first), above the content on smaller screens */}
        <aside className="order-first w-full lg:w-60 shrink-0 lg:sticky lg:top-8">
          <Panel title="Skins" flush>
            <nav className="divide-y divide-zinc-800/70">
              {SKINS_SECTIONS.map(sec => {
                const active = tab === sec.key;
                const meta = sec.key === 'inventory' ? (steamInventory ? steamInventory.items.filter(i => i.tradable).length : null)
                  : sec.key === 'tracker' ? inventory.length
                  : null;
                return (
                  <Link key={sec.key} to={sec.path} aria-current={active ? 'page' : undefined}
                    className={`flex items-center justify-between px-4 py-2 font-mono text-xs transition ${active ? 'bg-emerald-500/10 text-emerald-200 shadow-[inset_2px_0_0_rgba(16,185,129,0.8)]' : 'text-zinc-300 hover:bg-zinc-900/60 hover:text-white'}`}>
                    <span>{sec.label}</span>
                    {meta != null && <span className={`text-[11px] tabular-nums ${active ? 'text-emerald-200/70' : 'text-zinc-600'}`}>{meta}</span>}
                  </Link>
                );
              })}
            </nav>
          </Panel>
        </aside>

        <div className="flex-1 min-w-0">

          {/* OVERVIEW */}
          {tab === 'overview' && (
            <div className="flex flex-col gap-6">

              <PageHead title="Overview" sub="Your CS2 skin portfolio at a glance" />

              {pnl && (
                <div className="grid grid-cols-2 gap-3">
                  <PnlCard label="Total Invested" value={fmtUSD(pnl.totalInvested)} sub={`${pnl.holdingCount} skins held`} />
                  <PnlCard label="Realised P&L" value={`${pnl.realised >= 0 ? '+' : ''}${fmtUSD(pnl.realised)}`} positive={pnl.realised >= 0} sub={`${pnl.soldCount} skins sold`} />
                </div>
              )}

              {/* Recent trades */}
              {inventory.length > 0 && (
                <section className={`${termCard} overflow-hidden`}>
                  <header className="flex items-center justify-between gap-3 px-4 h-9 border-b border-zinc-800/90 font-mono text-[10px] uppercase tracking-[0.2em] select-none">
                    <span className="flex items-center gap-2 text-zinc-300"><Dot />Recent trades</span>
                    <button onClick={() => setTab('tracker')} className="normal-case tracking-normal text-[11px] text-zinc-500 hover:text-zinc-200 transition">View all →</button>
                  </header>
                  <div className="flex flex-col divide-y divide-zinc-800/70">
                    {inventory.slice(0, 5).map(item => {
                      const costPrice = item.purchase_price || 0;
                      const pnlVal = item.sold ? ((item.sale_price || 0) - costPrice) : null;
                      const pnlPos = pnlVal !== null && pnlVal >= 0;
                      return (
                        <div key={item.id} className="flex items-center gap-4 px-4 py-2.5">
                          <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${item.sold ? 'bg-zinc-600' : 'bg-emerald-400 shadow-[0_0_6px_rgba(16,185,129,0.7)]'}`} />
                          {/* Item icon, same as in the trade registry; a fixed-size slot keeps names lined up */}
                          <div className="w-10 h-10 shrink-0 flex items-center justify-center text-zinc-700">
                            {item.icon_url
                              ? <img src={item.icon_url} alt="" className="w-10 h-10 object-contain" />
                              : <IconImage size={18} />}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold truncate">{withVanilla(item.skin_name)}</p>
                            <p className="font-mono text-[11px] text-zinc-500">
                              {item.purchase_date}
                              {item.exterior && <span className="ml-1">· {item.exterior}</span>}
                            </p>
                          </div>
                          {pnlVal !== null && (
                            <div className="text-right shrink-0">
                              <p className={`font-mono text-sm ${pnlPos ? 'text-emerald-400' : 'text-red-400'}`}>
                                {pnlPos ? '+' : ''}{fmtUSD(pnlVal)}
                              </p>
                              <p className="font-mono text-[11px] text-zinc-500">{fmtUSD(costPrice)}</p>
                            </div>
                          )}
                          <span className="shrink-0"><Badge tone={item.sold ? 'zinc' : 'green'}>{item.sold ? 'sold' : 'holding'}</Badge></span>
                        </div>
                      );
                    })}
                  </div>
                </section>
              )}
            </div>
          )}

          {/* STEAM INVENTORY TAB */}
          {tab === 'inventory' && (
            <div className="flex flex-col gap-4">

              {/* Header */}
              <div className="flex items-center gap-3 flex-wrap">
                <h2 className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.2em] text-zinc-300 shrink-0"><Dot />Steam inventory</h2>
                {steamInventory && (() => {
                  const _tradable = steamInventory.items.filter(i => i.tradable);
                  const _filtered = invSearch ? _tradable.filter(i => matchesWords(i.name, invSearch)) : _tradable;
                  return (
                    <div className="flex-1 flex items-center justify-center gap-3 min-w-[200px]">
                      <SearchBox value={invSearch} onChange={setInvSearch} placeholder="search inventory…" className="w-full max-w-xs" />
                      <span className="font-mono text-[11px] text-zinc-500 shrink-0 tabular-nums">{invSearch ? `${_filtered.length} / ${_tradable.length}` : `${_tradable.length} items`}</span>
                    </div>
                  );
                })()}
                <div className="flex items-center gap-2 shrink-0">
                  {steamInventory && (
                    <button onClick={() => fetchSteamInventory(true)} disabled={steamLoading} className={termBtn}>
                      {!steamLoading && (
                        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/>
                        </svg>
                      )}
                      Refresh
                      {steamLoading && <AsciiLoader cells={3} />}
                    </button>
                  )}
                  {steamInventory && (
                    <div className={segWrap}>
                      {[['default', 'Inventory order'], ['rarity', 'Rarity']].map(([v, l]) => (
                        <button key={v} onClick={() => setInvSort(v)} className={segBtn(invSort === v)}>
                          {l}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {!settings.steam_id && (
                <div className={`${termCard} px-6 py-10 text-center`}>
                  <p className="font-mono text-xs text-zinc-300 mb-1">no steam account linked</p>
                  <p className="text-sm text-zinc-500">Link your Steam ID in your profile settings to fetch your inventory.</p>
                </div>
              )}
              {steamError && <div className={`${termCard} px-4 py-3 flex items-center gap-2 border-red-500/30`}><Dot className="bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.8)]" /><p className="font-mono text-xs text-red-300">{steamError}</p></div>}
              {steamInventory?.stale && (
                <p className="font-mono text-[11px] px-3 py-2 rounded-lg border border-amber-500/30 bg-amber-500/10 text-amber-300">
                  Showing cached inventory — Steam is temporarily unavailable ({steamInventory.staleReason})
                </p>
              )}
              {steamInventory && (() => {
                const RARITY_RANK = {
  // Weapons / gloves / knives
  Contraband: 8, Covert: 7, Classified: 6, Restricted: 5, 'Mil-Spec Grade': 4, 'Industrial Grade': 1, 'Consumer Grade': 0,
  // Stickers / charms / music kits (color-matched to weapon tiers)
  Extraordinary: 8, Exotic: 6, Remarkable: 5, 'High Grade': 4, 'Base Grade': 0,
  // Agents
  Master: 7, Distinguished: 6, Exceptional: 5, Superior: 4,
};
                const tradable = steamInventory.items.filter(i=>i.tradable);
                const filtered = invSearch ? tradable.filter(i => matchesWords(i.name, invSearch)) : tradable;
                const sorted = invSort === 'rarity'
                  ? [...filtered].sort((a, b) => (RARITY_RANK[b.rarity] ?? -1) - (RARITY_RANK[a.rarity] ?? -1))
                  : filtered;
                return (
                  <>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                      {sorted.map((item, i) => (
                        <SkinCard key={i} item={item}
                          inRegistry={registeredAssetIds.has(item.assetId)}
                          registryId={inventory.find(r => r.steam_asset_id === item.assetId)?.id} />
                      ))}
                    </div>
                  </>
                );
              })()}
              {steamLoading && (
                <div className={termCard}><TermLoading label="Fetching your Steam inventory" className="py-12" /></div>
              )}
              {!steamInventory && !steamLoading && !steamError && settings.steam_id && (
                <div className={termCard}><TermLoading label="Loading your Steam inventory" className="py-12" /></div>
              )}
            </div>
          )}

          {/* TRADE REGISTRY */}
          {tab === 'tracker' && (
            <div className="flex flex-col gap-4">
              <PageHead title="Trade registry" sub="Track every skin you've bought and sold">
                <button onClick={openAddModal} className={`${termBtnGo} px-3 py-1.5`}>
                  <svg width="11" height="11" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><path d="M7 1v12M1 7h12"/></svg>
                  Register trade
                </button>
              </PageHead>

              {/* Filters & search */}
              <div className="flex flex-wrap gap-2 items-center">
                <div className={segWrap}>
                  {[['all','All'],['active','Holding'],['sold','Sold']].map(([v, l]) => (
                    <button key={v} onClick={() => setFilterSold(v)} className={segBtn(filterSold === v)}>{l}</button>
                  ))}
                </div>
                <SearchBox value={trackerSearch} onChange={setTrackerSearch} placeholder="search skins…" className="ml-auto w-56" />
                <span className="font-mono text-[11px] text-zinc-500 tabular-nums">{filteredInv.length} trades</span>
              </div>

              {/* Stats strip */}
              {inventory.length > 0 && (() => {
                const holding = inventory.filter(i => !i.sold);
                const sold = inventory.filter(i => i.sold);
                const invested = holding.reduce((s, i) => s + (i.purchase_price || 0), 0);
                const realized = sold.reduce((s, i) => s + ((i.sale_price || 0) - (i.purchase_price || 0)), 0);
                return (
                  <div className="flex flex-wrap gap-x-6 gap-y-1.5 font-mono text-[11px] text-zinc-500 px-1">
                    {holding.length > 0 && (
                      <span>
                        <span className="text-zinc-200">{holding.length}</span> holding
                        <span className="ml-3 text-zinc-200">{fmtUSD(invested)}</span>
                      </span>
                    )}
                    {sold.length > 0 && (
                      <span>
                        <span className="text-zinc-200">{sold.length}</span> sold
                        {' · '}realised <span className={realized >= 0 ? 'text-emerald-400' : 'text-red-400'}>{realized >= 0 ? '+' : ''}{fmtUSD(realized)}</span>
                      </span>
                    )}
                  </div>
                );
              })()}

              {/* Add trade modal */}
              {showAddForm && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-sm px-4" onClick={closeAddModal}>
                  <div className={`${modalShell} w-full flex flex-col overflow-hidden ${addModalTab === 'inventory' ? 'max-w-7xl' : addModalTab === 'manual' ? 'max-w-3xl' : 'max-w-lg'}`} style={{ height: addModalTab === 'inventory' ? '92vh' : 'auto', maxHeight: '96vh' }} onClick={e => e.stopPropagation()}>

                    <ModalHead
                      title={addModalTab === 'inventory' ? 'From Steam inventory' : addModalTab === 'manual' ? 'Enter manually' : 'Register trade'}
                      onClose={closeAddModal}
                      onBack={addModalTab ? () => {
                        if (addModalTab === 'inventory' && selectedModalItem) {
                          setSelectedModalItem(null);
                        } else {
                          setAddModalTab(null);
                          setSelectedModalItem(null);
                        }
                      } : undefined}
                    />

                    {/* Scrollable body */}
                    <div className="overflow-y-auto flex-1 min-h-0">

                      {/* MODE PICKER */}
                      {!addModalTab && (
                        <div className="p-5 flex flex-col gap-2.5">
                          <button
                            onClick={() => { setAddModalTab('inventory'); loadModalInventory(); }}
                            className="group flex items-start gap-4 p-4 rounded-lg border border-zinc-800 bg-zinc-900/60 hover:bg-zinc-900 hover:border-emerald-500/40 transition text-left"
                          >
                            <div className="mt-0.5 p-2 rounded-md border border-zinc-800 bg-zinc-950 shrink-0">
                              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-zinc-400 group-hover:text-emerald-300 transition">
                                <rect x="2" y="3" width="20" height="14" rx="2"/><path d="M8 21h8M12 17v4"/>
                              </svg>
                            </div>
                            <div>
                              <p className="font-semibold text-sm text-white mb-1">From Steam inventory</p>
                              <p className="text-xs text-zinc-500 leading-relaxed">Pick a skin directly from your current Steam inventory. Float and exterior are fetched automatically.</p>
                            </div>
                          </button>
                          <button
                            onClick={() => setAddModalTab('manual')}
                            className="group flex items-start gap-4 p-4 rounded-lg border border-zinc-800 bg-zinc-900/60 hover:bg-zinc-900 hover:border-emerald-500/40 transition text-left"
                          >
                            <div className="mt-0.5 p-2 rounded-md border border-zinc-800 bg-zinc-950 shrink-0">
                              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-zinc-400 group-hover:text-emerald-300 transition">
                                <path d="M11 4H4a2 2 0 00-2 2v14a2 2 0 002 2h14a2 2 0 002-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 013 3L12 15l-4 1 1-4 9.5-9.5z"/>
                              </svg>
                            </div>
                            <div>
                              <p className="font-semibold text-sm text-white mb-1">Enter manually</p>
                              <p className="text-xs text-zinc-500 leading-relaxed">Log a past trade or a skin no longer in your inventory. Enter all details by hand.</p>
                            </div>
                          </button>
                        </div>
                      )}

                      {/* FROM INVENTORY */}
                      {addModalTab === 'inventory' && (
                        <div className="p-5 flex flex-col gap-4">
                          {!settings.steam_id ? (
                            <div className="text-center py-8">
                              <p className="font-mono text-xs text-zinc-300 mb-1">no steam account linked</p>
                              <p className="text-sm text-zinc-500">Link your Steam ID in profile settings to use this feature.</p>
                            </div>
                          ) : (
                            <>
                              {/* Selected skin preview */}
                              {selectedModalItem && (
                                <div className="flex items-center gap-3 p-3 rounded-lg border border-emerald-500/40 bg-emerald-500/5">
                                  <img src={selectedModalItem.iconUrl} alt={selectedModalItem.name} className="w-14 h-14 object-contain shrink-0" />
                                  <div className="flex-1 min-w-0">
                                    <p className="font-semibold text-sm truncate">{selectedModalItem.name}</p>
                                    <p className="font-mono text-[11px] text-zinc-500">{selectedModalItem.type}</p>
                                  </div>
                                  <button onClick={() => { setSelectedModalItem(null); setAddForm(f => ({ ...f, skin_name: '' })); }} className={termBtn}>Change</button>
                                </div>
                              )}

                              {/* Grid */}
                              {!selectedModalItem && (
                                <>
                                  <div className="flex items-center justify-center gap-3">
                                    <SearchBox value={modalInvSearch} onChange={setModalInvSearch} placeholder="search your inventory…" className="w-1/2" />
                                    <div className={segWrap}>
                                      {[['default', 'Inventory order'], ['rarity', 'Rarity']].map(([v, l]) => (
                                        <button key={v} onClick={() => setModalInvSort(v)} className={segBtn(modalInvSort === v)}>
                                          {l}
                                        </button>
                                      ))}
                                    </div>
                                  </div>
                                  <div>
                                  {modalInvLoading ? (
                                    <TermLoading label="Loading inventory" className="py-12" />
                                  ) : modalInventory === null ? (
                                    <div className="text-center py-8">
                                      <button onClick={loadModalInventory} className={termBtn}>Load inventory</button>
                                    </div>
                                  ) : modalInventory.length === 0 ? (
                                    <p className="text-center py-8 font-mono text-xs text-zinc-500">no cs items found in your inventory</p>
                                  ) : (
                                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
                                      {(() => {
                                        const RARITY_RANK = {
  // Weapons / gloves / knives
  Contraband: 8, Covert: 7, Classified: 6, Restricted: 5, 'Mil-Spec Grade': 4, 'Industrial Grade': 1, 'Consumer Grade': 0,
  // Stickers / charms / music kits (color-matched to weapon tiers)
  Extraordinary: 8, Exotic: 6, Remarkable: 5, 'High Grade': 4, 'Base Grade': 0,
  // Agents
  Master: 7, Distinguished: 6, Exceptional: 5, Superior: 4,
};
                                        const filtered = modalInventory.filter(i => matchesWords(i.name, modalInvSearch));
                                        const displayed = modalInvSort === 'rarity' ? [...filtered].sort((a, b) => (RARITY_RANK[b.rarity] ?? -1) - (RARITY_RANK[a.rarity] ?? -1)) : filtered;
                                        return displayed;
                                      })().map(item => {
                                          const alreadyTracked = registeredAssetIds.has(item.assetId);
                                          const isSpecial = item.quality && (item.quality.includes('StatTrak') || item.quality.includes('Souvenir'));
                                          const qualityColor = item.quality?.includes('StatTrak') ? '#cf6a32' : item.quality?.includes('Souvenir') ? '#ffd700' : null;
                                          const baseName = item.name.replace(/^StatTrak™\s*/i, '').replace(/^★\s*/, '').replace(/\s*\((Factory New|Minimal Wear|Field-Tested|Well-Worn|Battle-Scarred)\)\s*$/i, '');
                                          return (
                                            <button
                                              key={item.assetId}
                                              onClick={() => !alreadyTracked && selectModalSkin(item)}
                                              disabled={alreadyTracked}
                                              className={`relative rounded-xl border flex flex-col text-left transition ${alreadyTracked ? 'border-emerald-500/30 opacity-60 cursor-not-allowed' : 'border-zinc-800 hover:border-emerald-500/40 hover:scale-[1.02] hover:z-10 cursor-pointer'}`}
                                              style={{ background: item.rarityColor ? `linear-gradient(160deg, ${item.rarityColor}22 0%, transparent 100%), ${CARD_BG}` : CARD_BG }}
                                            >
                                              {/* Image area */}
                                              <div className="relative p-3 pb-2">
                                                {alreadyTracked && (
                                                  <div className="absolute top-2 right-2 z-10 flex items-center gap-1.5 bg-zinc-950/90 border border-emerald-500/30 rounded px-1.5 py-0.5">
                                                    <span className="w-1 h-1 rounded-full bg-emerald-400" /><span className="font-mono text-[9px] text-emerald-300 uppercase tracking-wider">in registry</span>
                                                  </div>
                                                )}
                                                {item.iconUrl
                                                  ? <img src={item.iconUrl} alt={item.name} className="w-full h-24 object-contain mt-5" />
                                                  : <div className="w-full h-24 flex items-center justify-center mt-5 text-zinc-600"><IconImage size={32} /></div>
                                                }
                                              </div>
                                              {/* Info area */}
                                              <div className="px-3 pb-3 flex flex-col flex-1">
                                                <div className="mt-auto flex flex-col gap-0.5">
                                                  <div className="flex items-center gap-1.5 mb-0.5">
                                                    {item.rarityColor && <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: item.rarityColor }} />}
                                                    {item.rarity && <span className="font-mono text-[10px]" style={{ color: item.rarityColor || 'inherit' }}>{item.rarity}</span>}
                                                  </div>
                                                  <p className="text-xs font-semibold leading-tight line-clamp-2">{baseName}</p>
                                                  {(isSpecial || item.exterior) && (
                                                    <div className="flex items-center gap-1.5">
                                                      {isSpecial && <span className="font-mono text-[10px]" style={{ color: qualityColor }}>{item.quality}</span>}
                                                      {item.exterior && <span className="font-mono text-[10px] text-zinc-500">{item.exterior}</span>}
                                                    </div>
                                                  )}
                                                </div>
                                              </div>
                                            </button>
                                          );
                                        })
                                      }
                                    </div>
                                  )}
                                  </div>
                                </>
                              )}

                              {/* Trade details form (shown after skin is selected) */}
                              {selectedModalItem && (
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                                  <div>
                                    <label className={termLabel}>Float {addForm.hasExterior && <span className="text-emerald-400">*</span>}</label>
                                    {addForm.hasExterior ? (
                                      <NumInput step="0.0001" min="0" max="1" value={addForm.float_value} onChange={e => { const ext = floatToExterior(e.target.value); setAddForm(f => ({ ...f, float_value: e.target.value, ...(ext ? { exterior: ext } : {}) })); }} placeholder="0.0000" className={termInput} />
                                    ) : (
                                      <div className={`${termInput} flex items-center font-mono text-zinc-500`}>0.0000</div>
                                    )}
                                  </div>
                                  <ExteriorReadout hasExterior={addForm.hasExterior} floatValue={addForm.float_value} exterior={addForm.exterior} />
                                  <div>
                                    <label className={termLabel}>Buy price <span className="text-emerald-400">*</span></label>
                                    <div className="flex gap-2">
                                      <NumInput step="0.01" value={addForm.purchase_price} onChange={e => setAddForm(f => ({ ...f, purchase_price: e.target.value }))} placeholder="0.00" className={termInput} wrapperClass="flex-1" />
                                      <span className={unitTag}>USD</span>
                                    </div>
                                  </div>
                                  <div>
                                    <label className={termLabel}>Buy date <span className="text-emerald-400">*</span></label>
                                    <DateInput value={addForm.purchase_date} onChange={v => setAddForm(f => ({ ...f, purchase_date: v }))} className={termInput} />
                                  </div>
                                  <div>
                                    <label className={termLabel}>Pattern / Seed</label>
                                    <NumInput value={addForm.pattern} onChange={e => setAddForm(f => ({ ...f, pattern: e.target.value }))} placeholder="Optional" className={termInput} />
                                  </div>
                                  <div>
                                    <label className={termLabel}>Notes</label>
                                    <input value={addForm.notes} onChange={e => setAddForm(f => ({ ...f, notes: e.target.value }))} placeholder="Optional" className={termInput} />
                                  </div>
                                  <div className="sm:col-span-2">
                                    <label className={termLabel}>Steam screenshot URL</label>
                                    <input value={addForm.screenshot_url} onChange={e => setAddForm(f => ({ ...f, screenshot_url: e.target.value }))} placeholder="https://steamcommunity.com/sharedfiles/filedetails/?id=..." className={termInput} />
                                    <p className="font-mono text-[11px] mt-1.5 text-zinc-500">Upload to Steam (Public), paste the share link here.</p>
                                  </div>
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      )}

                      {/* MANUAL TAB */}
                      {addModalTab === 'manual' && (
                        <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div ref={skinSearchRef} className="sm:col-span-2 relative">
                            <label className={termLabel}>Item search <span className="text-emerald-400">*</span></label>
                            <input value={skinSearch} onChange={e => { const v = e.target.value; setSkinSearch(v); setAddForm(f => ({ ...f, skin_name: v, statTrak: /^StatTrak™/i.test(v.trim()) })); searchSkins(v); }} placeholder="e.g. AK-47 | Redline" className={termInput} />
                            {skinSearchResults.length > 0 && (
                              <div className="absolute z-50 w-full mt-1 bg-zinc-950 border-zinc-800 border rounded-lg shadow-2xl shadow-black/60 overflow-hidden max-h-48 overflow-y-auto">
                                {skinSearchResults.map((r, i) => (
                                  <div key={i} onClick={() => { const n = withVanilla(r.skin_name); const hasExt = r.hasExterior ?? true; setAddForm(f => ({ ...f, skin_name: n, hasExterior: hasExt, statTrak: /^StatTrak™/i.test(r.skin_name), ...(hasExt ? {} : { float_value: '0.0000', exterior: 'N/A' }) })); setSkinSearch(n); setSkinSearchResults([]); }} className="px-3 py-2 cursor-pointer hover:bg-emerald-500/10 hover:text-emerald-100 border-b border-zinc-800/70 last:border-0 transition">
                                    <span className="text-sm">{withVanilla(r.skin_name)}</span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                          <div>
                            <label className={termLabel}>Float {addForm.hasExterior && <span className="text-emerald-400">*</span>}</label>
                            {addForm.hasExterior ? (
                              <NumInput step="0.0001" min="0" max="1" value={addForm.float_value} onChange={e => { const ext = floatToExterior(e.target.value); setAddForm(f => ({ ...f, float_value: e.target.value, ...(ext ? { exterior: ext } : {}) })); }} placeholder="0.0000" className={termInput} />
                            ) : (
                              <div className={`${termInput} flex items-center font-mono text-zinc-500`}>0.0000</div>
                            )}
                          </div>
                          <ExteriorReadout hasExterior={addForm.hasExterior} floatValue={addForm.float_value} exterior={addForm.exterior} />
                          <div>
                            <label className={termLabel}>Buy price <span className="text-emerald-400">*</span></label>
                            <div className="flex gap-2">
                              <NumInput step="0.01" value={addForm.purchase_price} onChange={e => setAddForm(f => ({ ...f, purchase_price: e.target.value }))} placeholder="0.00" className={termInput} wrapperClass="flex-1" />
                              <span className={unitTag}>USD</span>
                            </div>
                          </div>
                          <div>
                            <label className={termLabel}>Buy date <span className="text-emerald-400">*</span></label>
                            <DateInput value={addForm.purchase_date} onChange={v => setAddForm(f => ({ ...f, purchase_date: v }))} className={termInput} />
                          </div>
                          <div>
                            <label className={termLabel}>Pattern / Seed</label>
                            <NumInput value={addForm.pattern} onChange={e => setAddForm(f => ({ ...f, pattern: e.target.value }))} placeholder="Optional" className={termInput} />
                          </div>
                          <div>
                            <label className={termLabel}>Notes</label>
                            <input value={addForm.notes} onChange={e => setAddForm(f => ({ ...f, notes: e.target.value }))} placeholder="Optional" className={termInput} />
                          </div>
                          <div className="sm:col-span-2">
                            <label className={termLabel}>Steam screenshot URL</label>
                            <input value={addForm.screenshot_url} onChange={e => setAddForm(f => ({ ...f, screenshot_url: e.target.value }))} placeholder="https://steamcommunity.com/sharedfiles/filedetails/?id=..." className={termInput} />
                            <p className="font-mono text-[11px] mt-1.5 text-zinc-500">Upload to Steam (Public), paste the share link here.</p>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Footer — only shown when in a mode and a skin is selected (inventory) or any time (manual) */}
                    {(addModalTab === 'manual' || (addModalTab === 'inventory' && selectedModalItem)) && (
                      <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-t border-zinc-800/90 shrink-0">
                        {addError && <p className="basis-full font-mono text-[11px] text-red-400">{addError}</p>}
                        {(() => {
                          const isDisabled = addModalTab === 'inventory'
                            ? !selectedModalItem || !addForm.purchase_price || !addForm.purchase_date || (addForm.hasExterior && !addForm.float_value)
                            : !addForm.skin_name || !addForm.purchase_price || !addForm.purchase_date || (addForm.hasExterior && !addForm.float_value);
                          return (
                            <button
                              onClick={addItem}
                              disabled={isDisabled}
                              className={`${termBtnGo} px-3 py-1.5`}
                            >
                              Add to registry
                            </button>
                          );
                        })()}
                        <button
                          onClick={() => addModalTab === 'inventory' ? setSelectedModalItem(null) : closeAddModal()}
                          className={`${termBtn} px-3 py-1.5`}
                        >
                          {addModalTab === 'inventory' ? 'Back' : 'Cancel'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Edit trade modal */}
              {showEditForm && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 backdrop-blur-sm px-4">
                  <div className={`${modalShell} w-full max-w-6xl flex flex-col overflow-hidden`} style={{ maxHeight: '92vh' }}>

                    <ModalHead title="Edit trade" sub={withVanilla(showEditForm.skin_name)} onClose={closeEditModal} />

                    {/* Tabs */}
                    <div className="flex border-b border-zinc-800/90 shrink-0">
                      {[['skin', 'Attached skin'], ['details', 'Trade details']].map(([t, tLabel]) => (
                        <button
                          key={t}
                          onClick={() => setEditModalTab(t)}
                          className={`flex-1 py-2.5 font-mono text-[11px] uppercase tracking-[0.15em] transition border-b-2 -mb-px ${editModalTab === t ? 'border-emerald-500 text-emerald-200 bg-emerald-500/5' : 'border-transparent text-zinc-500 hover:text-zinc-200'}`}
                        >
                          {tLabel}
                        </button>
                      ))}
                    </div>

                    <div className="overflow-y-auto flex-1 min-h-0">

                      {/* ATTACHED SKIN TAB */}
                      {editModalTab === 'skin' && (
                        <div className="p-5 flex flex-col gap-4">
                          {!settings.steam_id ? (
                            <div className="text-center py-8">
                              <p className="font-mono text-xs text-zinc-300 mb-1">no steam account linked</p>
                              <p className="text-sm text-zinc-500">Link your Steam ID in profile settings to attach a skin.</p>
                            </div>
                          ) : (
                            <>
                              {/* Currently attached or newly selected skin */}
                              {(selectedEditItem || editForm.steam_asset_id) && (
                                <div className="flex items-center gap-3 p-3 rounded-lg border border-emerald-500/40 bg-emerald-500/5">
                                  {selectedEditItem ? (
                                    <>
                                      <img src={selectedEditItem.iconUrl} alt={selectedEditItem.name} className="w-14 h-14 object-contain shrink-0" />
                                      <div className="flex-1 min-w-0">
                                        <p className="font-semibold text-sm truncate">{selectedEditItem.name}</p>
                                        <p className="font-mono text-[11px] text-zinc-500">{selectedEditItem.type}</p>
                                      </div>
                                    </>
                                  ) : (
                                    <div className="flex-1 min-w-0">
                                      <p className="font-semibold text-sm truncate">{withVanilla(editForm.skin_name)}</p>
                                      <p className="font-mono text-[11px] text-zinc-500">previously attached · select from inventory to change</p>
                                    </div>
                                  )}
                                  <button
                                    onClick={() => { setSelectedEditItem(null); setEditForm(f => ({ ...f, steam_asset_id: null })); }}
                                    className={termBtn}
                                  >
                                    Detach
                                  </button>
                                </div>
                              )}

                              {/* Inventory grid */}
                              <SearchBox value={editInvSearch} onChange={setEditInvSearch} placeholder="search your inventory…" />
                              {modalInvLoading ? (
                                <TermLoading label="Loading inventory" className="py-12" />
                              ) : modalInventory === null ? (
                                <div className="text-center py-8">
                                  <button onClick={loadModalInventory} className={termBtn}>Load inventory</button>
                                </div>
                              ) : modalInventory.length === 0 ? (
                                <p className="text-center py-8 font-mono text-xs text-zinc-500">no cs items found in your inventory</p>
                              ) : (
                                <div className="grid grid-cols-5 sm:grid-cols-6 md:grid-cols-7 gap-2 max-h-96 overflow-y-auto">
                                  {modalInventory
                                    .filter(i => matchesWords(i.name, editInvSearch))
                                    .map(item => {
                                      const isAttached = selectedEditItem?.assetId === item.assetId || (!selectedEditItem && editForm.steam_asset_id === item.assetId);
                                      return (
                                        <button
                                          key={item.assetId}
                                          onClick={() => selectEditSkin(item)}
                                          className={`p-2 rounded-lg border transition text-left ${isAttached ? 'border-emerald-500/60 bg-emerald-500/10' : 'border-zinc-800 bg-zinc-900/60 hover:bg-zinc-900 hover:border-zinc-700'}`}
                                        >
                                          <img src={item.iconUrl} alt={item.name} className="w-full aspect-square object-contain mb-1" />
                                          <p className="font-mono text-[10px] truncate text-zinc-400">{item.name}</p>
                                        </button>
                                      );
                                    })
                                  }
                                </div>
                              )}
                            </>
                          )}
                        </div>
                      )}

                      {/* TRADE DETAILS TAB */}
                      {editModalTab === 'details' && (
                        <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                          <div className="sm:col-span-2">
                            <label className={termLabel}>Skin name <span className="text-emerald-400">*</span></label>
                            <input value={editForm.skin_name} onChange={e => setEditForm(f => ({ ...f, skin_name: e.target.value }))} placeholder="e.g. AK-47 | Redline" className={termInput} />
                          </div>
                          <div>
                            <label className={termLabel}>Float</label>
                            {editForm.hasExterior ? (
                              <NumInput step="0.0001" min="0" max="1" value={editForm.float_value} onChange={e => { const ext = floatToExterior(e.target.value); setEditForm(f => ({ ...f, float_value: e.target.value, ...(ext ? { exterior: ext } : {}) })); }} placeholder="0.0000" className={termInput} />
                            ) : (
                              <div className={`${termInput} flex items-center font-mono text-zinc-500`}>0.0000</div>
                            )}
                          </div>
                          <ExteriorReadout hasExterior={editForm.hasExterior} floatValue={editForm.float_value} exterior={editForm.exterior} />
                          <div>
                            <label className={termLabel}>Buy price <span className="text-emerald-400">*</span></label>
                            <div className="flex gap-2">
                              <NumInput step="0.01" value={editForm.purchase_price} onChange={e => setEditForm(f => ({ ...f, purchase_price: e.target.value }))} placeholder="0.00" className={termInput} wrapperClass="flex-1" />
                              <span className={unitTag}>USD</span>
                            </div>
                          </div>
                          <div>
                            <label className={termLabel}>Buy date <span className="text-emerald-400">*</span></label>
                            <DateInput value={editForm.purchase_date} onChange={v => setEditForm(f => ({ ...f, purchase_date: v }))} className={termInput} />
                          </div>
                          <div>
                            <label className={termLabel}>Pattern / Seed</label>
                            <NumInput value={editForm.pattern} onChange={e => setEditForm(f => ({ ...f, pattern: e.target.value }))} placeholder="Optional" className={termInput} />
                          </div>
                          <div>
                            <label className={termLabel}>Notes</label>
                            <input value={editForm.notes} onChange={e => setEditForm(f => ({ ...f, notes: e.target.value }))} placeholder="Optional" className={termInput} />
                          </div>
                          <div className="sm:col-span-2">
                            <label className={termLabel}>Steam screenshot URL</label>
                            <input value={editForm.screenshot_url} onChange={e => setEditForm(f => ({ ...f, screenshot_url: e.target.value }))} placeholder="https://steamcommunity.com/sharedfiles/filedetails/?id=..." className={termInput} />
                            <p className="font-mono text-[11px] mt-1.5 text-zinc-500">Upload to Steam (Public), paste the share link here.</p>
                          </div>
                          <div className="sm:col-span-2">
                            <label className={termLabel}>Skin Image</label>
                            <div className="flex items-center gap-3">
                              {editForm.icon_url
                                ? <img src={editForm.icon_url} alt="" className="w-12 h-12 object-contain rounded-md border border-zinc-800 bg-zinc-900/60 p-1 shrink-0" />
                                : <div className="w-12 h-12 rounded-md border border-zinc-800 bg-zinc-900/60 flex items-center justify-center shrink-0 text-zinc-600"><IconImage size={20} /></div>
                              }
                              <div>
                                <button
                                  type="button"
                                  onClick={resetIcon}
                                  disabled={iconResetting}
                                  className={termBtn}
                                >
                                  {iconResetting ? <Busy label="Fetching" /> : 'Refresh icon'}
                                </button>
                                <p className="font-mono text-[11px] mt-1.5 text-zinc-500">Fetches from Steam Market. Use if the wrong image shows.</p>
                              </div>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Footer */}
                    <div className="flex flex-col gap-2 px-4 py-3 border-t border-zinc-800/90 shrink-0">
                      {editSaveError && (
                        <p className="font-mono text-[11px] text-red-400">{editSaveError}</p>
                      )}
                      <div className="flex gap-2">
                        <button
                          onClick={saveEdit}
                          disabled={!editForm.skin_name || editForm.purchase_price === '' || !editForm.purchase_date}
                          className={`${termBtnGo} px-3 py-1.5`}
                        >
                          Save changes
                        </button>
                        <button onClick={closeEditModal} className={`${termBtn} px-3 py-1.5`}>Cancel</button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Sell modal */}
              {showDeleteConfirm && (
                <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 backdrop-blur-sm px-4" onClick={() => setShowDeleteConfirm(null)}>
                  <div className={`${modalShell} w-full max-w-sm overflow-hidden`} onClick={e => e.stopPropagation()}>
                    <ModalHead title="Delete trade" dot="bg-red-500 shadow-[0_0_6px_rgba(239,68,68,0.8)]" onClose={() => setShowDeleteConfirm(null)} />
                    <div className="p-4">
                      <p className="text-sm text-zinc-400">
                        This will permanently remove <span className="text-white font-semibold">{withVanilla(showDeleteConfirm.skin_name)}</span> from your registry. This cannot be undone.
                      </p>
                      <div className="flex gap-2 mt-4">
                        <button onClick={() => { deleteItem(showDeleteConfirm.id); setShowDeleteConfirm(null); }} className={`${termBtnDanger} flex-1 py-1.5`}>Delete</button>
                        <button onClick={() => setShowDeleteConfirm(null)} className={`${termBtn} flex-1 py-1.5`}>Cancel</button>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {showSellForm && (
                <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-sm px-4">
                  <div className={`${modalShell} w-full max-w-lg overflow-hidden`}>
                    <ModalHead title="Mark as sold" sub={withVanilla(showSellForm.skin_name)} onClose={closeSellModal} />
                    <div className="p-5 grid grid-cols-2 gap-3">
                      <div>
                        <label className={termLabel}>Sale price <span className="text-emerald-400">*</span></label>
                        <div className="flex gap-2">
                          <NumInput step="0.01" value={sellForm.sale_price} onChange={e => setSellForm(f => ({ ...f, sale_price: e.target.value }))} placeholder="0.00" className={termInput} />
                          <span className={unitTag}>USD</span>
                        </div>
                      </div>
                      <div>
                        <label className={termLabel}>Sale date <span className="text-emerald-400">*</span></label>
                        <DateInput value={sellForm.sale_date} onChange={v => setSellForm(f => ({ ...f, sale_date: v }))} className={termInput} />
                      </div>
                      <div className="col-span-2">
                        <label className={termLabel}>Notes</label>
                        <input value={sellForm.notes} onChange={e => setSellForm(f => ({ ...f, notes: e.target.value }))} placeholder="Optional" className={termInput} />
                      </div>
                      <div className="col-span-2">
                        <label className={termLabel}>Steam screenshot URL</label>
                        <input
                          value={sellForm.screenshot_url}
                          onChange={e => setSellForm(f => ({ ...f, screenshot_url: e.target.value }))}
                          placeholder="https://steamcommunity.com/sharedfiles/filedetails/?id=..."
                          className={termInput}
                        />
                        <p className="font-mono text-[11px] mt-1.5 text-zinc-500">Link a Steam screenshot of the sale (optional)</p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 px-4 py-3 border-t border-zinc-800/90">
                      {sellError && <p className="basis-full font-mono text-[11px] text-red-400">{sellError}</p>}
                      <button onClick={() => sellItem(showSellForm.id)} disabled={!sellForm.sale_price || !sellForm.sale_date} className={`${termBtnGo} px-3 py-1.5`}>Confirm sale</button>
                      <button onClick={closeSellModal} className={`${termBtn} px-3 py-1.5`}>Cancel</button>
                    </div>
                  </div>
                </div>
              )}

              {/* Table */}
              {filteredInv.length === 0 ? (
                <div className={`${termCard} px-6 py-12 text-center`}>
                  <svg className="mx-auto mb-4 text-zinc-700" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/>
                  </svg>
                  <p className="font-mono text-xs text-zinc-300 mb-1.5">
                    {trackerSearch ? 'no matching trades' : filterSold === 'sold' ? 'no sold trades yet' : filterSold === 'active' ? 'no trades currently held' : 'no trades registered yet'}
                  </p>
                  <p className="text-sm mb-5 text-zinc-500">
                    {trackerSearch ? 'Try a different search term.' : filterSold === 'sold' ? 'Trades you mark as sold will appear here.' : filterSold === 'active' ? 'All your trades have been marked as sold.' : 'Register skins you\'ve bought to track their value and P&L over time.'}
                  </p>
                  {!trackerSearch && filterSold !== 'sold' && <button onClick={openAddModal} className={`${termBtnGo} px-3 py-1.5`}>+ Register first trade</button>}
                </div>
              ) : (
                <div className={`${termCard} overflow-hidden`}>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="border-zinc-800/90 border-b">
                        <tr>
                          <th className="pl-3 pr-1 py-3 w-6" />
                          {[
                            { key: 'skin_name', label: 'Skin' },
                          ].map(({ key, label: colLabel }) => (
                            <th
                              key={key}
                              onClick={() => toggleSort(key)}
                              className="px-4 py-2.5 text-left font-mono text-[10px] font-normal uppercase tracking-[0.15em] cursor-pointer select-none whitespace-nowrap text-zinc-500 hover:text-zinc-200 transition"
                            >
                              {colLabel}<SortIcon col={key} />
                            </th>
                          ))}
                          <th className="px-3 py-2.5 text-left font-mono text-[10px] font-normal uppercase tracking-[0.15em] text-zinc-500 whitespace-nowrap min-w-[120px]">Stickers</th>
                          <th className="px-2 py-3 w-8" />
                          {[
                            { key: 'exterior', label: 'Exterior' },
                            { key: 'float_value', label: 'Float' },
                            { key: 'purchase_date', label: 'Buy Date' },
                            { key: 'purchase_price', label: 'Buy Price' },
                            { key: 'sold', label: 'Status' },
                            { key: 'pnl', label: 'P&L' },
                          ].map(({ key, label: colLabel }) => (
                            <th
                              key={key}
                              onClick={() => toggleSort(key)}
                              className="px-4 py-2.5 text-left font-mono text-[10px] font-normal uppercase tracking-[0.15em] cursor-pointer select-none whitespace-nowrap text-zinc-500 hover:text-zinc-200 transition"
                            >
                              {colLabel}<SortIcon col={key} />
                            </th>
                          ))}
                          <th className="px-2 py-3 w-10" />
                        </tr>
                      </thead>
                      <tbody>
                        {filteredInv.map(item => {
                          const buyPrice = item.purchase_price || 0;
                          const pnlVal = item.sold ? ((item.sale_price || 0) - buyPrice) : null;
                          const pnlPos = pnlVal !== null && pnlVal >= 0;
                          const isExpanded = expandedRows.has(item.id);
                          const screenshotUrl = item.screenshot_url || item.cs_sales?.[0]?.screenshot_url;
                          const isVanilla = !item.float_value;
                          return (
                            <Fragment key={item.id}>
                              <tr
                                id={`registry-row-${item.id}`}
                                onClick={() => setExpandedRows(prev => { const next = new Set(prev); isExpanded ? next.delete(item.id) : next.add(item.id); return next; })}
                                className={`border-t ${isExpanded ? 'bg-zinc-900/70' : ''} border-zinc-800/70 hover:bg-zinc-900/60 transition cursor-pointer`}
                              >
                                <td className="pl-3 pr-1 py-2.5 w-6">
                                  <svg
                                    width="14" height="14" viewBox="0 0 16 16" fill="currentColor"
                                    className={`text-zinc-500 transition-transform duration-150 ${isExpanded ? 'rotate-90' : ''}`}
                                  >
                                    <path d="M6.22 3.22a.75.75 0 0 1 1.06 0l4.25 4.25a.75.75 0 0 1 0 1.06l-4.25 4.25a.75.75 0 0 1-1.06-1.06L9.94 8 6.22 4.28a.75.75 0 0 1 0-1.06Z"/>
                                  </svg>
                                </td>
                                <td className="px-4 py-2.5">
                                  <div className="flex items-center gap-2.5">
                                    {item.icon_url && (
                                      <img src={item.icon_url} alt="" className="w-10 h-10 object-contain shrink-0 rounded" />
                                    )}
                                    <div className="flex flex-col min-w-0 flex-1">
                                      <div className="w-fit flex flex-col">
                                        {(() => { const n = withVanilla(item.skin_name.replace(/\s*\((Factory New|Minimal Wear|Field-Tested|Well-Worn|Battle-Scarred)\)\s*$/i, '')); const hasStar = n.startsWith('★'); const isST = n.startsWith('StatTrak'); const nameColor = hasStar ? 'text-violet-300' : isST ? 'text-orange-400' : 'text-white'; return (<span className={`font-semibold flex items-baseline min-w-0 ${nameColor}`}><span className="shrink-0 w-4 text-xs">{hasStar ? '★' : ''}</span><span className="truncate">{hasStar ? n.slice(1).trim() : n}</span></span>); })()}
                                      </div>
                                    </div>
                                  </div>
                                </td>
                                <td className="px-3 py-2.5">
                                  {item.stickers?.length > 0 && (
                                    <div className="flex gap-0.5">
                                      {item.stickers.map((s, i) => (
                                        <div key={i} className="relative group/sticker">
                                          <img src={s.url} alt={s.name || ''} className="w-8 h-8 object-contain opacity-70 hover:opacity-100 transition" />
                                          {s.name && (
                                            <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 px-2 py-1 bg-zinc-950 border border-zinc-800 rounded-md font-mono text-[11px] text-zinc-100 whitespace-nowrap opacity-0 group-hover/sticker:opacity-100 transition-opacity pointer-events-none z-50 shadow-lg">
                                              {s.name}
                                            </div>
                                          )}
                                        </div>
                                      ))}
                                    </div>
                                  )}
                                </td>
                                <td className="px-2 py-2.5 w-8" onClick={e => e.stopPropagation()}>
                                  {item.share_token && (
                                    <a
                                      href={`/trade/${item.share_token}`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      title="Share"
                                      className="inline-flex items-center justify-center w-7 h-7 rounded-md border border-zinc-800 bg-zinc-900/70 text-zinc-400 hover:border-zinc-600 hover:text-white transition"
                                    >
                                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="M12 3v13M7 8l5-5 5 5"/>
                                        <path d="M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6"/>
                                      </svg>
                                    </a>
                                  )}
                                </td>
                                <td className="px-4 py-2.5 font-mono text-[11px] text-zinc-400 whitespace-nowrap">{isVanilla ? '—' : (item.exterior || '—')}</td>
                                <td className="px-4 py-2.5 font-mono text-[11px] text-zinc-400">{item.float_value ? parseFloat(item.float_value).toFixed(4) : '—'}</td>
                                <td className="px-4 py-2.5 font-mono text-[11px] text-zinc-400 whitespace-nowrap">{item.purchase_date}</td>
                                <td className="px-4 py-2.5 whitespace-nowrap font-mono text-xs text-zinc-200">
                                  {fmtUSD(item.purchase_price)}
                                </td>
                                <td className="px-4 py-2.5">
                                  <span className="flex items-center gap-1.5 whitespace-nowrap">
                                    <Badge tone={item.sold ? 'zinc' : 'green'}>{item.sold ? 'sold' : 'holding'}</Badge>
                                    {item.sold && item.sale_date && <span className="font-mono text-[11px] text-zinc-500">{item.sale_date}</span>}
                                  </span>
                                </td>
                                <td className="px-4 py-2.5 whitespace-nowrap font-mono text-xs">
                                  {pnlVal !== null ? (
                                    <span className={pnlPos ? 'text-emerald-400' : 'text-red-400'}>
                                      {pnlPos ? '+' : ''}{fmtUSD(pnlVal)}
                                    </span>
                                  ) : (
                                    <span className="text-zinc-600">—</span>
                                  )}
                                </td>
                                <td className="px-2 py-2.5 w-10">
                                  <div className="relative flex justify-center">
                                    <button
                                      onClick={e => { e.stopPropagation(); if (openActionMenu === item.id) { setOpenActionMenu(null); setMenuPos(null); } else { const r = e.currentTarget.getBoundingClientRect(); setMenuPos({ top: r.bottom + 4, right: window.innerWidth - r.right }); setOpenActionMenu(item.id); } }}
                                      className="p-1.5 rounded-md text-zinc-400 hover:text-white hover:bg-zinc-800 transition"
                                    >
                                      <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                                        <circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/>
                                      </svg>
                                    </button>
                                    {openActionMenu === item.id && menuPos && (
                                      <div style={{ position: 'fixed', top: menuPos.top, right: menuPos.right, zIndex: 9999, width: 'max-content' }} className="bg-zinc-950 border border-zinc-800 rounded-lg shadow-2xl shadow-black/60 overflow-hidden min-w-[96px]" onClick={e => e.stopPropagation()}>
                                        {!item.sold && (
                                          <button onClick={() => { setOpenActionMenu(null); setMenuPos(null); setShowSellForm(item); }} className="w-full text-left px-3 py-1.5 font-mono text-[11px] text-zinc-300 hover:bg-zinc-900 hover:text-white transition border-b border-zinc-800/70 whitespace-nowrap">Sell</button>
                                        )}
                                        <button onClick={() => { setOpenActionMenu(null); setMenuPos(null); openEditModal(item); }} className="w-full text-left px-3 py-1.5 font-mono text-[11px] text-zinc-300 hover:bg-zinc-900 hover:text-white transition border-b border-zinc-800/70 whitespace-nowrap">Edit</button>
                                        <button onClick={() => { setOpenActionMenu(null); setMenuPos(null); setShowDeleteConfirm(item); }} className="w-full text-left px-3 py-1.5 font-mono text-[11px] text-red-400 hover:bg-red-500/10 transition whitespace-nowrap">Delete</button>
                                      </div>
                                    )}
                                  </div>
                                </td>
                              </tr>
                              {isExpanded && (
                                <tr className="border-t border-zinc-800/70">
                                  <td colSpan={11} className="p-0">
                                    <div className="bg-zinc-900/40 px-6 py-5 flex items-stretch gap-5" onClick={e => e.stopPropagation()}>
                                      {/* Left: content */}
                                      <div className="flex-1 min-w-0 flex flex-col gap-4">
                                        {/* Stat grid */}
                                        <div className="grid grid-cols-2 gap-2">
                                          <div className={statBox}>
                                            <p className={`${monoLabel} mb-0.5`}>Buy Price</p>
                                            <p className="text-sm font-mono text-zinc-200">{fmtUSD(buyPrice)}</p>
                                          </div>
                                          <div className={statBox}>
                                            <p className={`${monoLabel} mb-0.5`}>Sale Price</p>
                                            <p className={`text-sm font-mono ${item.sold && item.sale_price != null ? 'text-zinc-200' : 'text-zinc-600'}`}>
                                              {item.sold && item.sale_price != null ? fmtUSD(item.sale_price) : '—'}
                                            </p>
                                          </div>
                                          <div className={statBox}>
                                            <p className={`${monoLabel} mb-0.5`}>Float</p>
                                            <p className={`text-sm font-mono ${item.float_value && !isVanilla ? 'text-zinc-200' : 'text-zinc-600'}`}>
                                              {item.float_value && !isVanilla ? parseFloat(item.float_value).toFixed(4) : '—'}
                                            </p>
                                          </div>
                                          <div className={statBox}>
                                            <p className={`${monoLabel} mb-0.5`}>Pattern</p>
                                            <p className={`text-sm font-mono ${item.pattern != null && item.pattern !== '' ? 'text-zinc-200' : 'text-zinc-600'}`}>
                                              {item.pattern != null && item.pattern !== '' ? item.pattern : '—'}
                                            </p>
                                          </div>
                                        </div>
                                        {/* Wear bar (left) + Stickers (right): both always shown at a fixed height, so rows line up whatever data exists */}
                                        <div className="grid grid-cols-2 gap-2 items-start">
                                          <div>
                                            <p className={`${monoLabel} mb-1.5`}>Wear</p>
                                            <div className="flex flex-col justify-center h-10">
                                            <div className="relative h-1.5 rounded-full overflow-hidden" style={{background:'linear-gradient(to right,#22c55e,#84cc16,#eab308,#f97316,#ef4444)'}}>
                                              {[0.07,0.15,0.38,0.45].map(v => (
                                                <div key={v} className="absolute top-0 bottom-0 w-px bg-black/40" style={{left:`${v*100}%`}} />
                                              ))}
                                              {item.float_value && !isVanilla && (
                                                <div className="absolute top-1/2 w-2.5 h-2.5 bg-white rounded-full shadow border-2 border-zinc-950" style={{left:`${Math.min(parseFloat(item.float_value)*100,99.5)}%`,transform:'translate(-50%,-50%)'}} />
                                              )}
                                            </div>
                                            <div className="relative mt-1.5" style={{height:'12px'}}>
                                              {[
                                                { label: 'FN',  center: 0.035 },
                                                { label: 'MW',  center: 0.11  },
                                                { label: 'FT',  center: 0.265 },
                                                { label: 'WW',  center: 0.415 },
                                                { label: 'BS',  center: 0.725 },
                                              ].map(({ label, center }) => (
                                                <span key={label} className="absolute font-mono text-[9px] text-zinc-600 -translate-x-1/2 select-none" style={{left:`${center*100}%`}}>
                                                  {label}
                                                </span>
                                              ))}
                                            </div>
                                            </div>
                                          </div>
                                          <div>
                                            {/* With no stickers the label is hidden but keeps its space, so the layout stays the same */}
                                            <p className={`${monoLabel} mb-1.5 ${item.stickers?.length > 0 ? '' : 'invisible'}`}>Stickers</p>
                                            {item.stickers?.length > 0 ? (
                                                <div className="flex gap-1.5 flex-wrap min-h-10">
                                                  {item.stickers.map((s, i) => (
                                                    <div key={i} className="relative group/sticker">
                                                      <img src={s.url} alt={s.name || ''} className="w-10 h-10 object-contain opacity-80 hover:opacity-100 transition" />
                                                      {s.name && (
                                                        <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 px-2 py-1 bg-zinc-950 border border-zinc-800 rounded-md font-mono text-[11px] text-zinc-100 whitespace-nowrap opacity-0 group-hover/sticker:opacity-100 transition-opacity pointer-events-none z-50 shadow-lg">
                                                          {s.name}
                                                        </div>
                                                      )}
                                                    </div>
                                                  ))}
                                                </div>
                                            ) : (
                                              <div className="h-10" aria-hidden="true" />
                                            )}
                                          </div>
                                        </div>
                                        {/* Notes: directly under the wear/stickers row, so its position never depends on the screenshot's height */}
                                        <div className={`${statBox} py-2.5 w-[calc(50%-4px)]`}>
                                          <p className={`${monoLabel} mb-1`}>Notes</p>
                                          {item.notes
                                            ? <p className="text-sm text-zinc-300 leading-relaxed">{item.notes}</p>
                                            : <p className="font-mono text-xs text-zinc-600">no notes</p>
                                          }
                                        </div>
                                      </div>
                                      {/* Right: screenshot, or a same-sized placeholder so every row has the same layout */}
                                      <div className="shrink-0 max-w-lg w-full self-start">
                                        {screenshotUrl ? (
                                          <SteamScreenshotEmbed url={screenshotUrl} />
                                        ) : (
                                          <div className="mt-2 aspect-video rounded-lg border border-dashed border-zinc-800 bg-zinc-900/40 flex flex-col items-center justify-center gap-2 text-zinc-600 select-none">
                                            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>
                                            <span className="font-mono text-xs">no screenshot</span>
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'performance' && <SkinsPerformance />}
          {tab === 'summary' && <SkinsSummary authUsername={authUsername} />}

        </div>
        </div>
    </div>
  );
}
