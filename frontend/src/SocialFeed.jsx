import { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import apiCache from './apiCache';
import { IconX } from './icons';
import { useIsOnline, isRealtimeLive } from './presence';
import { getToken } from './tokenStore';
import { contentColumn } from './ui';
import { flash } from './flash';
import { termBtn, termBtnGo, termBtnDanger, termInput, termCard, Dot, TermLoading } from './term';

// Terminal design: posts are dark translucent cards with mono meta text
const postCard = `${termCard} p-4 transition-colors hover:border-zinc-700`;
const monoMeta = 'font-mono text-[11px] text-zinc-500';
// Post content starts under the username, to the right of the avatar (avatar 32px + 10px gap)
const postBody = 'pl-10.5';
const monoLabel = 'font-mono text-[10px] uppercase tracking-[0.15em] text-zinc-500';
const tooltip = 'absolute bottom-full left-0 mb-1.5 px-2 py-1 bg-zinc-950 border border-zinc-800 rounded-md shadow-xl opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none z-50 whitespace-nowrap';

const skinIconCache = {};

function skinNameColor(name) {
  if (!name) return 'text-zinc-100';
  if (name.includes('★')) return 'text-violet-300';
  if (name.includes('StatTrak')) return 'text-orange-400';
  return 'text-zinc-100';
}

function useSkinIcon(iconUrl, skinName, exterior) {
  const [resolved, setResolved] = useState(iconUrl || null);
  const fetched = useRef(false);
  useEffect(() => {
    if (iconUrl) { setResolved(iconUrl); return; }
    if (!skinName || fetched.current) return;
    const cacheKey = `${skinName}|${exterior || ''}`;
    if (skinIconCache[cacheKey] !== undefined) { setResolved(skinIconCache[cacheKey]); return; }
    fetched.current = true;
    const token = getToken();
    if (!token) return;
    fetch(`/api/cs/skin-icon?name=${encodeURIComponent(skinName)}&exterior=${encodeURIComponent(exterior || '')}`, {
      headers: { 'Authorization': `Bearer ${token}` }
    })
      .then(r => r.json())
      .then(d => { skinIconCache[cacheKey] = d.iconUrl || null; setResolved(d.iconUrl || null); })
      .catch(() => { skinIconCache[cacheKey] = null; });
  }, [iconUrl, skinName, exterior]);
  return resolved;
}

function SteamScreenshotPreview({ url, imgUrl }) {
  const [preview, setPreview] = useState(imgUrl || null);
  const [loading, setLoading] = useState(false);
  const [notPublic, setNotPublic] = useState(false);

  useEffect(() => {
    if (imgUrl) { setPreview(imgUrl); return; }
    if (!url) return;
    const match = url.match(/id=(\d+)/);
    if (!match) return;
    setLoading(true);
    const token = getToken();
    fetch(`/api/cs/steam/screenshot/${match[1]}`, {
      headers: token ? { 'Authorization': `Bearer ${token}` } : {}
    })
      .then(r => r.json())
      .then(d => { if (d.previewUrl) setPreview(d.previewUrl); else if (d.notPublic) setNotPublic(true); })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [url, imgUrl]);

  if (!url) return null;
  if (!loading && !preview && notPublic) return (
    <div className="mt-3 flex items-center gap-2 p-3 rounded-lg border bg-zinc-900/60 border-zinc-800 font-mono text-xs text-zinc-500">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-zinc-500 shrink-0" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
      screenshot not public
    </div>
  );
  return (
    <a href={url} target="_blank" rel="noreferrer" className="block mt-3 rounded-lg overflow-hidden group border border-zinc-800">
      {loading && (
        <TermLoading label="loading preview…" className="p-3 bg-zinc-900/60" />
      )}
      {!loading && preview && (
        <div className="relative">
          <img src={preview} alt="Steam screenshot" className="w-full object-contain" />
          <div className="absolute inset-0 bg-black/0 group-hover:bg-black/30 transition flex items-center justify-center">
            <span className="opacity-0 group-hover:opacity-100 transition text-zinc-100 font-mono text-[11px] bg-zinc-950/85 border border-zinc-800 px-2.5 py-1 rounded-md">View on Steam ↗</span>
          </div>
        </div>
      )}
      {!loading && !preview && (
        <div className="flex items-center gap-3 p-3 bg-zinc-900/60 hover:bg-zinc-900 transition">
          <div className="w-8 h-8 rounded-md border border-zinc-800 bg-zinc-950 flex items-center justify-center shrink-0">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-zinc-400">
              <rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>
            </svg>
          </div>
          <div className="flex-1 min-w-0">
            <p className={monoLabel}>Steam screenshot</p>
            <p className="font-mono text-[11px] text-zinc-500 truncate mt-0.5">{url}</p>
          </div>
          <span className="font-mono text-[11px] text-zinc-500 shrink-0">View ↗</span>
        </div>
      )}
    </a>
  );
}

const ROLE_BADGE = {
  admin: { label: 'Admin', cls: 'bg-red-900/40 text-red-400 border border-red-800' },
  moderator: { label: 'Mod', cls: 'bg-blue-900/40 text-blue-400 border border-blue-800' },
};

// `online` (optional): true/false draws a presence ring — green when online, grey otherwise
function Avatar({ src, username, size = 'w-8 h-8', text = 'text-xs', online }) {
  const ring = online === undefined ? '' : `ring-2 ${online ? 'ring-emerald-500 shadow-[0_0_8px_rgba(16,185,129,0.5)]' : 'ring-zinc-700'}`;
  return (
    <div className={`${size} rounded-full bg-zinc-800 border border-zinc-700 flex items-center justify-center text-zinc-200 font-mono ${text} overflow-hidden shrink-0 ${ring}`}>
      {src ? <img src={src} alt={username} className="w-full h-full object-cover" /> : username?.[0]?.toUpperCase()}
    </div>
  );
}

function timeAgo(dateStr) {
  const date = new Date(dateStr);
  const diff = (Date.now() - date) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  const year = date.getFullYear() !== new Date().getFullYear() ? ' ' + date.getFullYear() : '';
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) + year;
}

function ProfileLink({ username, avatar }) {
  const navigate = useNavigate();
  const isOnline = useIsOnline();
  const go = e => { e.preventDefault(); navigate(`/user/${username}`); };
  // Baseline-aligned on the name (the avatar is centred and left out), so the small mono words beside it line up
  return (
    <span className="inline-flex items-baseline gap-1.5">
      {avatar !== undefined && (
        <a href={`/user/${username}`} onClick={go} aria-label={`${username}'s profile`} className="self-center">
          <Avatar src={avatar} username={username} size="w-6 h-6" text="text-[10px]" online={isOnline({ username })} />
        </a>
      )}
      <a href={`/user/${username}`} onClick={go} className="font-semibold text-zinc-200 hover:underline">{username}</a>
    </span>
  );
}

// Short phrase after the author's name saying what the post is about
function postAction(item) {
  if (item.isUpdate) return 'updated a holding';
  if (item.type === 'cs_trade' || item.type === 'cs_trade_screenshot' || item.type === 'skin_trade') return item.action === 'sell' ? 'sold a holding' : 'added a holding';
  return null;
}

function PostHeader({ item, onDelete, onEdit, isOwn }) {
  const navigate = useNavigate();
  const isOnline = useIsOnline();
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return;
    const close = e => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menuOpen]);

  return (
    <div className="flex items-center gap-2.5 mb-1.5">
      <a href={`/user/${item.username}`} onClick={e => { e.preventDefault(); navigate(`/user/${item.username}`); }}>
        <Avatar src={item.avatarBase64} username={item.username} online={isOnline({ username: item.username })} />
      </a>
      <div className="flex-1 min-w-0">
        <div className="flex items-baseline gap-1.5 flex-wrap">
          <a href={`/user/${item.username}`} onClick={e => { e.preventDefault(); navigate(`/user/${item.username}`); }} className="font-semibold text-sm text-zinc-100 hover:underline">{item.username}</a>
          {postAction(item) && <span className={monoMeta}>{postAction(item)}</span>}
        </div>
      </div>
      {item.editedAt && <span className={`${monoMeta} shrink-0 text-zinc-600`} title={`Edited ${new Date(item.editedAt).toLocaleString()}`}>(Edited)</span>}
      <span className={`${monoMeta} shrink-0`}>{timeAgo(item.createdAt)}</span>
      {isOwn && (
        confirming ? (
          <div className="flex items-center gap-1.5 shrink-0">
            <span className={monoMeta}>delete?</span>
            <button onClick={onDelete} className={`${termBtnDanger} px-2 py-0.5`}>Yes</button>
            <button onClick={() => setConfirming(false)} className={`${termBtn} px-2 py-0.5`}>No</button>
          </div>
        ) : (
          <div ref={menuRef} className="relative shrink-0">
            <button onClick={() => setMenuOpen(v => !v)} className="text-zinc-500 hover:text-zinc-200 transition p-1.5 rounded-md hover:bg-zinc-800" aria-label="Post options">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                <circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/>
              </svg>
            </button>
            {menuOpen && (
              <div className="absolute right-0 top-full mt-1 z-20 bg-zinc-950 border border-zinc-800 rounded-lg shadow-2xl shadow-black/60 overflow-hidden min-w-[110px]">
                {onEdit && (
                  <button onClick={() => { setMenuOpen(false); onEdit(); }} className="w-full flex items-center gap-2 px-3 py-1.5 font-mono text-[11px] text-zinc-300 hover:bg-zinc-900 hover:text-white transition text-left border-b border-zinc-800/70">
                    Edit
                  </button>
                )}
                <button onClick={() => { setMenuOpen(false); setConfirming(true); }} className="w-full flex items-center gap-2 px-3 py-1.5 font-mono text-[11px] text-red-400 hover:bg-red-500/10 transition text-left">
                  Delete
                </button>
              </div>
            )}
          </div>
        )
      )}
    </div>
  );
}

function TradeCard({ item, onDelete, isOwn }) {
  const isBuy = item.action === 'buy';
  const skinIcon = useSkinIcon(item.iconUrl, item.skinName, item.exterior);

  return (
    <div className={postCard}>
      <PostHeader item={item} onDelete={() => onDelete(item.id)} isOwn={isOwn} />
      <div className={postBody}>
      <div className={`pl-3 border-l-2 ${isBuy ? 'border-emerald-500/70' : 'border-red-500/70'}`}>
        <div className="flex items-center gap-3">
          {skinIcon && (
            <div className="w-14 h-14 shrink-0 flex items-center justify-center">
              <img src={skinIcon} alt={item.skinName} className="w-full h-full object-contain drop-shadow-md" />
            </div>
          )}
          <div className="flex-1 min-w-0">
            <p className={`font-semibold text-sm truncate ${skinNameColor(item.skinName)}`}>{item.skinName}</p>
            <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
              <p className={monoMeta}>
                {isBuy
                  ? <span className="text-zinc-300">{item.price} USD</span>
                  : <>sold for <span className="text-zinc-300">{item.sellPrice} USD</span> · bought {item.buyPrice} USD</>}
                {item.floatValue != null && <span className="ml-1.5 text-zinc-600">· {parseFloat(item.floatValue).toFixed(4)}</span>}
              </p>
              {item.stickers?.map((s, i) => (
                <div key={i} className="relative group">
                  <img src={s.url} alt={s.name} className="w-5 h-5 object-contain opacity-80 hover:opacity-100 transition" />
                  {s.name && (
                    <div className={tooltip}>
                      <p className="font-mono text-[11px] text-zinc-100">{s.name}</p>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      </div>
    </div>
  );
}

function ScreenshotCard({ item, onDelete, isOwn }) {
  const skinIcon = useSkinIcon(item.iconUrl, item.skinName, item.exterior);
  const isBuy = item.action !== 'sell';
  const borderCls = isBuy ? 'border-emerald-500/70' : 'border-red-500/70';

  return (
    <div className={postCard}>
      <PostHeader item={item} onDelete={() => onDelete(item.id)} isOwn={isOwn} />
      <div className={postBody}>
      <div className={`pl-3 border-l-2 ${borderCls} mb-3`}>
        <div className="flex items-center gap-3">
          {skinIcon && (
            <div className="w-14 h-14 shrink-0 flex items-center justify-center">
              <img src={skinIcon} alt={item.skinName} className="w-full h-full object-contain drop-shadow-md" />
            </div>
          )}
          <div className="flex-1 min-w-0">
            <p className={`font-semibold text-sm truncate ${skinNameColor(item.skinName)}`}>{item.skinName}</p>
            <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
              <p className={monoMeta}>
                {item.price != null ? <span className="text-zinc-300">{item.price} USD</span> : ''}
                {item.floatValue != null && <span className="ml-1.5 text-zinc-600">· {parseFloat(item.floatValue).toFixed(4)}</span>}
              </p>
              {item.stickers?.map((s, i) => (
                <div key={i} className="relative group">
                  <img src={s.url} alt={s.name} className="w-5 h-5 object-contain opacity-80 hover:opacity-100 transition" />
                  {s.name && (
                    <div className={tooltip}>
                      <p className="font-mono text-[11px] text-zinc-100">{s.name}</p>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
      <SteamScreenshotPreview url={item.screenshotUrl} imgUrl={item.screenshotImgUrl} />
      </div>
    </div>
  );
}

function ActivityCard({ item, onDelete, onSaveEdit, isOwn }) {
  const [editing, setEditing] = useState(false);
  const [editCaption, setEditCaption] = useState(item.caption || '');
  const [saving, setSaving] = useState(false);

  const handleSave = async () => {
    setSaving(true);
    await onSaveEdit(item.id, editCaption);
    setSaving(false);
    setEditing(false);
  };

  if (item.type === 'cs_trade') {
    return <TradeCard item={item} onDelete={onDelete} isOwn={isOwn} />;
  }

  if (item.type === 'cs_trade_screenshot') {
    return <ScreenshotCard item={item} onDelete={onDelete} isOwn={isOwn} />;
  }

  if (item.type === 'skin_screenshot') {
    return (
      <div className={postCard}>
        <PostHeader item={item} onDelete={() => onDelete(item.id)} onEdit={isOwn ? () => setEditing(true) : null} isOwn={isOwn} />
        <div className={postBody}>
        {/* Older posts had a skin name as a title; new posts are just text and/or an image */}
        {item.skinName && <p className={`text-sm font-semibold mb-1 ${skinNameColor(item.skinName)}`}>{item.skinName}</p>}
        {editing ? (
          <div className="mt-1">
            <textarea
              value={editCaption}
              onChange={e => setEditCaption(e.target.value)}
              maxLength={500}
              rows={3}
              className={`${termInput} resize-none`}
            />
            <div className="flex gap-2 mt-2">
              <button onClick={handleSave} disabled={saving} className={termBtnGo}>
                {saving ? 'Saving…' : 'Save'}
              </button>
              <button onClick={() => { setEditing(false); setEditCaption(item.caption || ''); }} className={termBtn}>
                Cancel
              </button>
            </div>
          </div>
        ) : (
          item.caption && <p className={`text-sm leading-relaxed whitespace-pre-wrap break-words ${item.skinName ? 'text-zinc-400' : 'text-zinc-200'}`}>{item.caption}</p>
        )}
        {item.imageBase64 && (
          <div className="rounded-lg overflow-hidden mt-3 border border-zinc-800">
            <img src={item.imageBase64} alt={item.skinName || `Image posted by ${item.username}`} className="w-full object-contain" />
          </div>
        )}
        </div>
      </div>
    );
  }

  if (item.type === 'friend_added') {
    const { requester, addressee } = friendPair(item);
    const avatars = item.avatarsByUser || { [item.username]: item.avatarBase64 };
    return (
      <div className={`${termCard} px-4 py-4 flex items-center gap-3`}>
        <p className="flex-1 min-w-0 flex flex-wrap items-baseline gap-x-1.5 gap-y-1 text-sm text-zinc-400">
          <ProfileLink username={requester} avatar={avatars[requester] ?? null} />
          <span className={monoMeta}>and</span>
          <ProfileLink username={addressee} avatar={avatars[addressee] ?? null} />
          <span className={monoMeta}>became friends</span>
        </p>
        <span className={`${monoMeta} shrink-0`}>{timeAgo(item.createdAt)}</span>
      </div>
    );
  }

  return null;
}

// A friendship writes one activity row per person (so each side's friends see it). Show the
// pair as a single post: rows for the same two users within a few minutes are merged, keeping
// the requester's row. Older rows without requester info fall back to author + target.
const friendPair = i => ({ requester: i.requester || i.username, addressee: i.addressee || i.targetUser });
const pairKey = i => { const p = friendPair(i); return [p.requester, p.addressee].map(n => (n || '').toLowerCase()).sort().join('|'); };
const postTime = i => new Date(i.createdAt || i.created_at).getTime();
function mergeFriendPosts(items) {
  const out = [];
  for (const it of items) {
    if (it.type !== 'friend_added') { out.push(it); continue; }
    const dup = out.findIndex(o => o.type === 'friend_added' && pairKey(o) === pairKey(it) && Math.abs(postTime(o) - postTime(it)) < 5 * 60 * 1000);
    const avatarsByUser = { ...(dup === -1 ? {} : out[dup].avatarsByUser), [it.username]: it.avatarBase64 };
    if (dup === -1) out.push({ ...it, avatarsByUser });
    else out[dup] = { ...(it.requester && it.username === it.requester ? it : out[dup]), avatarsByUser };
  }
  return out;
}

export default function SocialFeed({ authUsername, onViewProfile }) {
  const [feed, setFeed] = useState(() => apiCache.get('/api/feed') || []);
  const [friends, setFriends] = useState(() => apiCache.get('/api/friends') || { friends: [], incoming: [], outgoing: [] });
  const [feedLoading, setFeedLoading] = useState(!apiCache.has('/api/feed'));
  const [friendsLoading, setFriendsLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [announcements, setAnnouncements] = useState(() => apiCache.get('/api/announcements') || []);
  const [showUpload, setShowUpload] = useState(false);
  const [uploadForm, setUploadForm] = useState({ caption: '', imageBase64: null });
  const POST_MAX = 500;
  const [uploading, setUploading] = useState(false);

  const h = { 'Content-Type': 'application/json', ...(getToken() ? { 'Authorization': `Bearer ${getToken()}` } : {}) };

  const [refreshing, setRefreshing] = useState(false);

  const fetchFeed = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    else setFeedLoading(true);
    try {
      const token = getToken();
      const headers = token ? { 'Authorization': `Bearer ${token}` } : {};
      const res = await fetch('/api/feed', { headers });
      if (res.status === 401) { window.dispatchEvent(new Event('session-expired')); setFeedLoading(false); setRefreshing(false); return; }
      if (!res.ok) { setFeedLoading(false); setRefreshing(false); return; }
      const data = await res.json();
      if (Array.isArray(data)) {
        apiCache.set('/api/feed', data);
        setFeed(data);
      }
    } catch(e) { console.error('Feed fetch error:', e); }
    setFeedLoading(false);
    setRefreshing(false);
  }, [authUsername]);

  const fetchFriends = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setFriendsLoading(true);
    try {
      const data = await fetch('/api/friends', { headers: h }).then(r => r.json());
      apiCache.set('/api/friends', data);
      setFriends(data);
    } catch(e) {}
    if (!silent) setFriendsLoading(false);
  }, [authUsername]);

  useEffect(() => {
    fetchFeed();
    fetchFriends();
    fetch('/api/announcements').then(r => r.json()).then(data => {
      if (Array.isArray(data)) { apiCache.set('/api/announcements', data); setAnnouncements(data); }
    }).catch(() => {});
  }, []);

  // When live presence isn't connected, poll so friends' online status stays fresh
  useEffect(() => {
    const id = setInterval(() => { if (!isRealtimeLive() && document.visibilityState === 'visible') fetchFriends({ silent: true }); }, 60 * 1000);
    return () => clearInterval(id);
  }, [fetchFriends]);

  const searchUsers = async (q) => {
    setSearchQuery(q);
    if (q.trim().length < 1) { setSearchResults([]); return; }
    try {
      const users = await fetch('/api/users', { headers: h }).then(r => r.json());
      setSearchResults(users.filter(u =>
        u.username !== authUsername &&
        u.username.toLowerCase().includes(q.toLowerCase())
      ));
    } catch(e) {}
  };

  const sendRequest = async (username) => {
    const res = await fetch(`/api/friends/request/${username}`, { method: 'POST', headers: h });
    const data = await res.json();
    if (data.success) { flash(data.status === 'accepted' ? `✓ Now friends with ${username}!` : `✓ Request sent to ${username}`); fetchFriends(); }
    else flash('Error: ' + data.error);
  };

  const acceptRequest = async (username) => {
    await fetch(`/api/friends/accept/${username}`, { method: 'POST', headers: h });
    flash(`✓ Now friends with ${username}!`); fetchFriends(); fetchFeed();
  };

  const declineRequest = async (username) => {
    await fetch(`/api/friends/decline/${username}`, { method: 'POST', headers: h });
    flash('Request declined.'); fetchFriends();
  };

  const removeFriend = async (username) => {
    if (!confirm(`Remove ${username} from friends?`)) return;
    await fetch(`/api/friends/remove/${username}`, { method: 'POST', headers: h });
    flash(`Removed ${username}.`); fetchFriends(); fetchFeed();
  };

  const deleteActivity = async (id) => {
    setFeed(f => f.filter(item => String(item.id) !== String(id)));
    try {
      const authHeader = getToken() ? { 'Authorization': `Bearer ${getToken()}` } : {};
      await fetch(`/api/activity/${id}`, { method: 'DELETE', headers: authHeader });
    } catch(e) { console.error('Delete error:', e); }
  };

  const editActivity = async (id, caption) => {
    try {
      const token = getToken();
      const res = await fetch(`/api/activity/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', ...(token ? { 'Authorization': `Bearer ${token}` } : {}) },
        body: JSON.stringify({ caption }),
      });
      const d = await res.json().catch(() => ({}));
      setFeed(f => f.map(item => String(item.id) === String(id) ? { ...item, caption, ...(d.editedAt ? { editedAt: d.editedAt } : {}) } : item));
    } catch(e) { console.error('Edit error:', e); }
  };

  const handleImageUpload = (file) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { alert('Image must be under 5 MB'); return; }
    const reader = new FileReader();
    reader.onload = e => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxW = 1200;
        const scale = img.width > maxW ? maxW / img.width : 1;
        canvas.width = img.width * scale;
        canvas.height = img.height * scale;
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
        setUploadForm(f => ({ ...f, imageBase64: canvas.toDataURL('image/jpeg', 0.85) }));
      };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  };

  const canPost = !uploading && (uploadForm.caption.trim() || uploadForm.imageBase64) && uploadForm.caption.length <= POST_MAX;
  const closePostForm = () => { setShowUpload(false); setUploadForm({ caption: '', imageBase64: null }); };
  const postScreenshot = async () => {
    if (!canPost) return;
    setUploading(true);
    try {
      const res = await fetch('/api/activity/screenshot', { method: 'POST', headers: h, body: JSON.stringify({ caption: uploadForm.caption.trim(), imageBase64: uploadForm.imageBase64 }) });
      const data = await res.json();
      if (data.success) { closePostForm(); flash('✓ Posted'); fetchFeed(); }
      else flash('✗ ' + (data.error || 'Failed to post'));
    } catch(e) { flash('✗ Failed to post'); }
    setUploading(false);
  };

  const isOnline = useIsOnline();
  const FriendRow = ({ user, actions, showPresence }) => (
    <div className="flex items-center gap-2.5 py-2 group/row">
      <button onClick={() => onViewProfile(user.username)} className="shrink-0 opacity-90 group-hover/row:opacity-100 transition">
        <Avatar src={user.avatarBase64} username={user.username} online={showPresence ? isOnline(user) : undefined} />
      </button>
      <div className="flex-1 min-w-0">
        <button onClick={() => onViewProfile(user.username)} className="font-medium text-sm text-zinc-200 hover:text-white truncate text-left block w-full">
          {user.username}
        </button>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">{actions}</div>
    </div>
  );

  // Same announcement tones as the admin panel
  const announcementStyles = {
    info:    'bg-sky-500/10 border-sky-500/30 text-sky-300',
    warning: 'bg-amber-500/10 border-amber-500/30 text-amber-300',
    success: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300',
    error:   'bg-red-500/10 border-red-500/30 text-red-300',
  };
  const announcementDot = { info: 'bg-sky-400', warning: 'bg-amber-400', success: 'bg-emerald-400', error: 'bg-red-400' };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      {/* Same max width as the top bar, so the friends panel lines up with its right edge */}
      <div className={`${contentColumn} px-6 py-6 flex gap-6`}>

        {/* Left spacer mirrors friends panel width so feed centers in content area */}
        <div className="w-64 shrink-0 hidden xl:block" />

        {/* Feed column */}
        <div className="flex-1 min-w-0">
          <div className="mx-auto max-w-[680px]">

          {/* Announcements */}
          {announcements.length > 0 && (
            <div className="flex flex-col gap-2 mb-5">
              {announcements.map(a => (
                <div key={a.id} className={`flex items-start gap-3 px-4 py-3 rounded-lg border text-sm ${announcementStyles[a.type] || announcementStyles.info}`}>
                  <span className={`mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${announcementDot[a.type] || announcementDot.info}`} />
                  <div className="flex-1 min-w-0">
                    <span className="font-semibold">{a.title}</span>
                    {a.message && <span className="ml-2 opacity-75">{a.message}</span>}
                  </div>
                  {a.posted_by && <span className="font-mono text-[10px] opacity-50 shrink-0 mt-0.5">by {a.posted_by}</span>}
                </div>
              ))}
            </div>
          )}

            {/* Action bar */}
            <div className="flex items-center justify-end mb-4">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowUpload(v => !v)}
                  className={`${showUpload ? termBtnGo : termBtn} px-3 py-1.5`}
                >
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                  Post
                </button>
                <button
                  onClick={() => fetchFeed(true)}
                  disabled={refreshing}
                  className={`${termBtn} px-3 py-1.5`}
                >
                  {refreshing
                    ? <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                    : <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 21h5v-5"/></svg>
                  }
                  Refresh
                </button>
              </div>
            </div>

            {/* Post form */}
            {showUpload && (
              <div className={`${termCard} mb-4 overflow-hidden`}>
                <div className="px-4 h-9 border-b border-zinc-800/90 flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.2em] select-none">
                  <span className="flex items-center gap-2 text-zinc-300"><Dot />New post</span>
                  <button onClick={closePostForm} className="text-zinc-500 hover:text-white transition" aria-label="Close">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                  </button>
                </div>
                <div className="p-4 flex flex-col gap-2.5">
                  {/* One text box; an image is optional. Ctrl/Cmd+Enter posts. */}
                  <textarea
                    autoFocus
                    value={uploadForm.caption}
                    onChange={e => setUploadForm(f => ({ ...f, caption: e.target.value }))}
                    onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); postScreenshot(); } if (e.key === 'Escape') closePostForm(); }}
                    maxLength={POST_MAX}
                    rows={3}
                    placeholder="Write something…"
                    className={`${termInput} resize-none`}
                  />
                  {uploadForm.imageBase64 && (
                    <div className="relative self-start rounded-lg overflow-hidden border border-zinc-800">
                      <img src={uploadForm.imageBase64} alt="Selected image" className="max-h-56 object-contain" />
                      <button onClick={() => setUploadForm(f => ({ ...f, imageBase64: null }))} aria-label="Remove image"
                        className="absolute top-1.5 right-1.5 w-6 h-6 flex items-center justify-center rounded-md border border-zinc-800 bg-zinc-950/85 text-zinc-400 hover:text-white transition">
                        <IconX size={12} />
                      </button>
                    </div>
                  )}
                  <div className="flex items-center gap-2 pt-0.5">
                    <label className={`${termBtn} px-3 py-1.5 cursor-pointer`}>
                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/>
                      </svg>
                      {uploadForm.imageBase64 ? 'Change image' : 'Add image'}
                      <input type="file" accept="image/*" className="hidden" onChange={e => { handleImageUpload(e.target.files[0]); e.target.value = ''; }} />
                    </label>
                    <span className={`ml-auto font-mono text-[11px] tabular-nums ${uploadForm.caption.length > POST_MAX - 50 ? 'text-amber-400' : 'text-zinc-600'}`}>{uploadForm.caption.length}/{POST_MAX}</span>
                    <button onClick={closePostForm} className={`${termBtn} px-3 py-1.5`}>
                      Cancel
                    </button>
                    <button onClick={postScreenshot} disabled={!canPost} className={`${termBtnGo} px-3 py-1.5`}>
                      {uploading ? 'Posting…' : 'Post'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Feed items */}
            {feedLoading ? (
              <TermLoading label="loading feed…" className="py-24" />
            ) : (() => {
              // "Became friends" posts disappear after 24h (the server filters too; this covers a cached or long-open feed)
              const friendCutoff = Date.now() - 24 * 60 * 60 * 1000;
              const items = mergeFriendPosts(feed.filter(i => i.type !== 'holdings_update' && (i.type !== 'friend_added' || postTime(i) >= friendCutoff)));

              if (items.length === 0) return (
                <div className={`${termCard} px-6 py-12 text-center`}>
                  <p className="font-mono text-xs text-zinc-300 mb-1.5">your feed is empty</p>
                  <p className="text-sm text-zinc-500">Add friends to see their activity here.</p>
                </div>
              );

              return (
                <div className="flex flex-col gap-3">
                  {items.map(item => (
                    <ActivityCard key={item.id} item={item} onDelete={deleteActivity} onSaveEdit={editActivity} isOwn={item.username === authUsername} />
                  ))}
                </div>
              );
            })()}
          </div>{/* end max-w content wrapper */}
        </div>{/* end feed column */}

        {/* Friends panel */}
        <div className="w-64 shrink-0 sticky top-6 self-start">
            <div className={`${termCard} overflow-hidden`}>

              {/* Friends header strip (opens the friends page) */}
              <button onClick={() => window.location.href = '/friends'} className="w-full flex items-center justify-between gap-3 px-4 h-9 border-b border-zinc-800/90 font-mono text-[10px] uppercase tracking-[0.2em] select-none hover:bg-zinc-900/60 transition">
                <span className="flex items-center gap-2 text-zinc-300"><Dot />Friends</span>
                <span className="normal-case tracking-normal text-[11px] text-zinc-500">{friends.friends?.length || 0} →</span>
              </button>

              <div className="p-3">

              {/* Search */}
              <div className="relative mb-3">
                <input
                  value={searchQuery}
                  onChange={e => searchUsers(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Escape') { setSearchQuery(''); setSearchResults([]); e.currentTarget.blur(); } }}
                  placeholder="Find users…"
                  className="w-full px-3 h-8 rounded-lg border font-mono text-xs outline-none bg-zinc-900/70 border-zinc-800 text-zinc-200 placeholder-zinc-600 focus:border-emerald-500/40 focus:ring-2 focus:ring-emerald-500/10 transition"
                />
                {searchResults.length > 0 && (
                  <div className="absolute top-full left-0 right-0 mt-1 rounded-lg border shadow-2xl shadow-black/60 overflow-hidden z-20 bg-zinc-950 border-zinc-800">
                    {searchResults.map(u => {
                      const isFriend = friends.friends?.some(f => f.username === u.username);
                      const isPending = friends.outgoing?.includes(u.username);
                      return (
                        <div key={u.username} className="flex items-center gap-2.5 px-3 py-2 border-b border-zinc-800/70 last:border-0 hover:bg-zinc-900 transition">
                          <button onClick={() => { onViewProfile(u.username); setSearchQuery(''); setSearchResults([]); }} className="shrink-0">
                            <Avatar src={u.avatarBase64} username={u.username} size="w-6 h-6" text="text-[10px]" />
                          </button>
                          <span className="flex-1 text-xs font-semibold text-zinc-200 truncate">{u.username}</span>
                          {isFriend
                            ? <span className="font-mono text-[10px] text-zinc-500">friends</span>
                            : isPending
                              ? <span className="font-mono text-[10px] text-sky-400">sent</span>
                              : <button onClick={() => { sendRequest(u.username); setSearchQuery(''); setSearchResults([]); }} className={`${termBtnGo} px-2 py-0.5 text-[10px]`}>Add</button>
                          }
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Incoming requests */}
              {friends.incoming?.length > 0 && (
                <div className="mb-3">
                  <p className={`${monoLabel} mb-1`}>Requests · {friends.incoming.length}</p>
                  <div className="flex flex-col">
                    {friends.incoming.map(u => (
                      <FriendRow key={u.username} user={u} actions={<>
                        <button onClick={() => acceptRequest(u.username)} className={`${termBtnGo} px-2 py-0.5 text-[10px]`}>Accept</button>
                        <button onClick={() => declineRequest(u.username)} className={`${termBtn} px-1.5 py-1`} aria-label="Decline"><IconX size={11} /></button>
                      </>} />
                    ))}
                  </div>
                </div>
              )}

              {/* Outgoing */}
              {friends.outgoing?.length > 0 && (
                <div className="mb-3">
                  <p className={`${monoLabel} mb-1`}>Sent</p>
                  <div className="flex flex-col">
                    {friends.outgoing.map(u => (
                      <div key={u} className="flex items-center gap-2 py-2">
                        <span className="text-xs font-medium text-zinc-300 flex-1 truncate">{u}</span>
                        <span className="font-mono text-[10px] text-sky-400">pending</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Friends list */}
              {friends.friends?.length === 0 && friends.incoming?.length === 0 ? (
                <p className="font-mono text-[11px] text-zinc-600 text-center py-4">search above to find users</p>
              ) : friends.friends?.length > 0 && (
                <div>
                  {(friends.incoming?.length > 0 || friends.outgoing?.length > 0) && (
                    <div className="border-t border-zinc-800/90 mt-2 pt-2.5 mb-1">
                      <p className={monoLabel}>Friends</p>
                    </div>
                  )}
                  <div className="flex flex-col divide-y divide-zinc-800/70">
                    {friends.friends.map(u => (
                      <FriendRow key={u.username} user={u} showPresence />
                    ))}
                  </div>
                </div>
              )}
              </div>
            </div>
        </div>
      </div>
    </div>
  );
}
