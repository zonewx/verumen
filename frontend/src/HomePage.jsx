import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import apiCache from './apiCache';
import { getToken } from './tokenStore';
import { useIsOnline } from './presence';
import { Panel, Stat, termBtn, termBtnGo } from './term';

// Home: where you land after signing in. A short overview that links into the rest of the site: your trade
// numbers, the latest from your feed, which friends are online, and announcements. Everything starts from the
// caches warmed at sign-in (so it renders straight away) and is refreshed in the background.

const fmtUSD = n => `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function timeAgo(dateStr) {
  const date = new Date(dateStr);
  const diff = (Date.now() - date) / 1000;
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? 'Good night' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
}

function Avatar({ user, online }) {
  const ring = online === undefined ? '' : `ring-2 ${online ? 'ring-emerald-500' : 'ring-zinc-700'}`;
  return (
    <span className={`w-7 h-7 rounded-full bg-zinc-800 border border-zinc-700 flex items-center justify-center font-mono text-[11px] text-zinc-200 overflow-hidden shrink-0 ${ring}`}>
      {user?.avatarBase64 ? <img src={user.avatarBase64} alt="" className="w-full h-full object-cover" /> : user?.username?.[0]?.toUpperCase()}
    </span>
  );
}

// One line describing a feed post
function summary(item) {
  const name = item.skinName ? <span className="text-zinc-200">{item.skinName}</span> : null;
  switch (item.type) {
    case 'cs_trade':
    case 'cs_trade_screenshot':
      return item.action === 'sell' ? <>sold {name}</> : <>bought {name}</>;
    case 'friend_added': {
      const other = item.requester && item.addressee
        ? (item.username === item.requester ? item.addressee : item.requester)
        : item.targetUser;
      return <>became friends with <span className="text-zinc-200">{other}</span></>;
    }
    case 'skin_screenshot':
      return item.caption
        ? <span className="text-zinc-300">“{item.caption.length > 70 ? item.caption.slice(0, 70) + '…' : item.caption}”</span>
        : <>posted an image</>;
    default:
      return <>posted</>;
  }
}

// Latest posts, newest first: friend posts older than a day are dropped (as on the feed) and the two rows
// written for one new friendship are shown once
function recentPosts(feed, n) {
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  const seenPairs = new Set();
  const out = [];
  for (const item of feed || []) {
    if (item.type === 'holdings_update') continue;
    if (item.type === 'friend_added') {
      if (new Date(item.createdAt).getTime() < cutoff) continue;
      const key = [item.requester, item.addressee].sort().join('|');
      if (item.requester && seenPairs.has(key)) continue;
      seenPairs.add(key);
    }
    out.push(item);
    if (out.length >= n) break;
  }
  return out;
}

const ANN_DOT = { info: 'bg-sky-400', warning: 'bg-amber-400', success: 'bg-emerald-400', error: 'bg-red-400' };

export default function HomePage({ authUsername }) {
  const [pnl, setPnl] = useState(() => apiCache.get('/api/cs/pnl'));
  const [feed, setFeed] = useState(() => apiCache.get('/api/feed') || []);
  const [friends, setFriends] = useState(() => apiCache.get('/api/friends'));
  const [announcements, setAnnouncements] = useState(() => apiCache.get('/api/announcements') || []);
  const isOnline = useIsOnline();

  // Refresh everything in the background
  useEffect(() => {
    if (!getToken()) return;
    const h = { Authorization: `Bearer ${getToken()}` };
    const load = (url, set, ok = d => d && !d.error) => fetch(url, { headers: h })
      .then(r => r.json()).then(d => { if (ok(d)) { apiCache.set(url, d); set(d); } }).catch(() => {});
    load('/api/cs/pnl', setPnl);
    load('/api/feed', setFeed, Array.isArray);
    load('/api/friends', setFriends);
    load('/api/announcements', setAnnouncements, Array.isArray);
  }, [authUsername]);

  const posts = recentPosts(feed, 6);
  const allFriends = friends?.friends || [];
  const online = allFriends.filter(f => isOnline(f));
  const incoming = friends?.incoming?.length || 0;
  const today = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

  return (
    <div className="flex-1 min-h-0 overflow-y-auto text-white">
      <div className="max-w-5xl mx-auto px-6 py-8 flex flex-col gap-4">

        {/* Greeting + quick links */}
        <Panel title="Home" right={today}>
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="min-w-0">
              <h1 className="text-xl font-semibold tracking-tight">{greeting()}, <span className="text-emerald-300">{authUsername}</span></h1>
              <p className="text-sm text-zinc-500 mt-1">
                {online.length ? `${online.length} ${online.length === 1 ? 'friend is' : 'friends are'} online` : 'None of your friends are online right now'}
                {incoming > 0 && <> · <Link to="/friends" className="text-amber-300 hover:text-amber-200">{incoming} friend {incoming === 1 ? 'request' : 'requests'}</Link></>}
              </p>
            </div>
            <div className="flex flex-wrap gap-2 shrink-0">
              <Link to="/skins/traderegistry" className={`${termBtnGo} px-3 py-1.5`}>Trade registry</Link>
              <Link to="/skins/inventory" className={`${termBtn} px-3 py-1.5`}>Inventory</Link>
              <Link to="/feed" className={`${termBtn} px-3 py-1.5`}>Feed</Link>
            </div>
          </div>
        </Panel>

        {/* Trade numbers */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <Stat label="Holding" value={pnl ? pnl.holdingCount : '—'} big />
          <Stat label="Invested" value={pnl ? fmtUSD(pnl.totalInvested) : '—'} big />
          <Stat label="Sold" value={pnl ? pnl.soldCount : '—'} big />
          <div className="rounded-lg border border-zinc-800/80 bg-zinc-900/60 px-3 py-2.5">
            <p className="font-mono text-[10px] uppercase tracking-[0.15em] text-zinc-500 mb-1">Realised P&amp;L</p>
            <p className={`font-mono text-2xl ${!pnl ? 'text-zinc-100' : pnl.realised >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
              {pnl ? `${pnl.realised >= 0 ? '+' : '-'}${fmtUSD(Math.abs(pnl.realised))}` : '—'}
            </p>
          </div>
        </div>

        <div className="flex flex-col lg:flex-row gap-4 items-stretch lg:items-start">
          {/* Latest from the feed */}
          <Panel title="Recent activity" right={<Link to="/feed" className="hover:text-zinc-200">Open feed →</Link>} flush className="flex-1 min-w-0">
            {posts.length === 0 ? (
              <p className="px-4 py-8 text-center text-sm text-zinc-500">Nothing yet. Posts from you and your friends show up here.</p>
            ) : (
              <ul className="divide-y divide-zinc-800/70">
                {posts.map(item => (
                  <li key={item.id}>
                    <Link to="/feed" className="flex items-center gap-3 px-4 py-2.5 hover:bg-zinc-900/60 transition">
                      <Avatar user={item} />
                      <span className="flex-1 min-w-0 truncate text-sm text-zinc-400">
                        <span className="font-semibold text-white">{item.username}</span>{' '}{summary(item)}
                      </span>
                      <span className="font-mono text-[11px] text-zinc-600 shrink-0">{timeAgo(item.createdAt)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Panel>

          <div className="w-full lg:w-80 shrink-0 flex flex-col gap-4">
            {/* Friends online */}
            <Panel title="Friends online" right={<Link to="/friends" className="hover:text-zinc-200">{allFriends.length} friends →</Link>} flush>
              {online.length === 0 ? (
                <p className="px-4 py-6 text-center text-xs text-zinc-500">{allFriends.length ? 'No friends online right now.' : 'Add friends to see them here.'}</p>
              ) : (
                <ul className="divide-y divide-zinc-800/70">
                  {online.slice(0, 8).map(f => (
                    <li key={f.username}>
                      <Link to={`/user/${f.username}`} className="flex items-center gap-3 px-4 py-2 hover:bg-zinc-900/60 transition">
                        <Avatar user={f} online />
                        <span className="text-sm text-zinc-200 truncate">{f.username}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Panel>

            {/* Announcements */}
            {announcements.length > 0 && (
              <Panel title="Announcements" flush>
                <ul className="divide-y divide-zinc-800/70">
                  {announcements.slice(0, 3).map(a => (
                    <li key={a.id} className="flex items-start gap-2.5 px-4 py-3">
                      <span className={`mt-1.5 w-1.5 h-1.5 rounded-full shrink-0 ${ANN_DOT[a.type] || ANN_DOT.info}`} />
                      <span className="min-w-0 text-sm">
                        <span className="block font-semibold text-zinc-100">{a.title}</span>
                        {a.message && <span className="block text-zinc-400 mt-0.5 break-words">{a.message}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              </Panel>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
