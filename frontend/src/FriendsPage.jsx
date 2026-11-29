import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import apiCache from './apiCache';
import { getToken } from './tokenStore';
import { useIsOnline } from './presence';
import { IconX } from './icons';
import { termBtn, termBtnGo, termBtnDanger, Panel, TermLoading } from './term';

// Avatar with an optional online ring (green when online), same as the feed and profile pages
function Avatar({ user, username, online }) {
  const name = user?.username || username || '';
  const ring = online === undefined ? '' : `ring-2 ${online ? 'ring-emerald-500' : 'ring-zinc-700'}`;
  return (
    <div className={`w-10 h-10 rounded-full bg-zinc-800 border border-zinc-700 flex items-center justify-center font-mono text-sm text-zinc-200 overflow-hidden shrink-0 ${ring}`}>
      {user?.avatarBase64
        ? <img src={user.avatarBase64} alt="" className="w-full h-full object-cover" />
        : name[0]?.toUpperCase()}
    </div>
  );
}

const row = 'px-4 py-3 flex items-center gap-3';
const empty = 'py-10 text-center font-mono text-xs text-zinc-500';

export default function FriendsPage() {
  const [friends, setFriends] = useState(() => apiCache.get('/api/friends')?.friends || []);
  const [incoming, setIncoming] = useState(() => apiCache.get('/api/friends')?.incoming || []);
  const [outgoing, setOutgoing] = useState(() => apiCache.get('/api/friends')?.outgoing || []);
  const [loading, setLoading] = useState(!apiCache.has('/api/friends'));
  const [searchQuery, setSearchQuery] = useState('');
  const navigate = useNavigate();
  const isOnline = useIsOnline();

  const h = { ...(getToken() ? { 'Authorization': `Bearer ${getToken()}` } : {}) };

  useEffect(() => { loadFriends(); }, []);

  async function loadFriends() {
    if (!apiCache.has('/api/friends')) setLoading(true);
    try {
      const res = await fetch('/api/friends', { headers: h });
      if (res.ok) {
        const data = await res.json();
        apiCache.set('/api/friends', data);
        setFriends(Array.isArray(data.friends) ? data.friends : []);
        setIncoming(Array.isArray(data.incoming) ? data.incoming : []);
        setOutgoing(Array.isArray(data.outgoing) ? data.outgoing : []);
      }
    } catch { /* ignore */ }
    setLoading(false);
  }

  async function handleAccept(username) {
    await fetch(`/api/friends/accept/${username}`, { method: 'POST', headers: h });
    loadFriends();
    window.dispatchEvent(new Event('friends-updated'));
  }

  async function handleDecline(username) {
    await fetch(`/api/friends/decline/${username}`, { method: 'POST', headers: h });
    loadFriends();
    window.dispatchEvent(new Event('friends-updated'));
  }

  async function handleRemove(username) {
    if (!confirm(`Remove ${username} from your friends?`)) return;
    await fetch(`/api/friends/remove/${username}`, { method: 'POST', headers: h });
    loadFriends();
    window.dispatchEvent(new Event('friends-updated'));
  }

  const goTo = username => e => { e.preventDefault(); navigate(`/user/${username}`); };
  const filteredFriends = friends.filter(f => f.username.toLowerCase().includes(searchQuery.trim().toLowerCase()));
  const onlineCount = friends.filter(f => isOnline(f)).length;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto text-white">
      <div className="max-w-3xl mx-auto px-6 py-8 flex flex-col gap-4">

        {loading ? (
          <TermLoading label="Loading friends" className="py-24" />
        ) : (
          <>
            {/* Incoming requests */}
            {incoming.length > 0 && (
              <Panel title="Requests" right={String(incoming.length)} flush>
                <div className="divide-y divide-zinc-800/70">
                  {incoming.map(req => (
                    <div key={req.username} className={row}>
                      <a href={`/user/${req.username}`} onClick={goTo(req.username)}><Avatar user={req} /></a>
                      <div className="flex-1 min-w-0">
                        <a href={`/user/${req.username}`} onClick={goTo(req.username)} className="block font-semibold text-sm truncate hover:text-white text-zinc-100">{req.username}</a>
                        {req.bio && <p className="text-xs truncate text-zinc-500 mt-0.5">{req.bio}</p>}
                      </div>
                      <div className="flex gap-1.5 shrink-0">
                        <button onClick={() => handleAccept(req.username)} className={`${termBtnGo} px-3 py-1.5`}>Accept</button>
                        <button onClick={() => handleDecline(req.username)} className={`${termBtn} px-2 py-1.5`} aria-label={`Decline ${req.username}`}><IconX size={12} /></button>
                      </div>
                    </div>
                  ))}
                </div>
              </Panel>
            )}

            {/* Sent requests */}
            {outgoing.length > 0 && (
              <Panel title="Sent requests" right={String(outgoing.length)} flush>
                <div className="divide-y divide-zinc-800/70">
                  {outgoing.map(username => (
                    <div key={username} className={row}>
                      <a href={`/user/${username}`} onClick={goTo(username)}><Avatar username={username} /></a>
                      <a href={`/user/${username}`} onClick={goTo(username)} className="flex-1 min-w-0 font-semibold text-sm truncate text-zinc-100 hover:text-white">{username}</a>
                      <span className="font-mono text-[11px] text-sky-400 shrink-0">pending</span>
                    </div>
                  ))}
                </div>
              </Panel>
            )}

            {/* Friends list, with its own search in the header strip */}
            <Panel
              title="Friends"
              right={<span className="tabular-nums">{onlineCount > 0 && <span className="text-emerald-400">{onlineCount} online · </span>}{friends.length}</span>}
              flush
            >
              <div className="px-4 py-3 border-b border-zinc-800/90">
                <div className="flex items-center gap-2 px-3 h-8 rounded-lg border bg-zinc-900/70 border-zinc-800 focus-within:border-emerald-500/40 focus-within:ring-2 focus-within:ring-emerald-500/10 transition">
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-zinc-500 shrink-0" aria-hidden="true"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/></svg>
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={e => setSearchQuery(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Escape') { setSearchQuery(''); e.currentTarget.blur(); } }}
                    placeholder="Search friends…"
                    className="bg-transparent outline-none flex-1 min-w-0 font-mono text-xs text-white placeholder-zinc-600"
                  />
                  {searchQuery && <button type="button" onClick={() => setSearchQuery('')} className="text-zinc-500 hover:text-white transition shrink-0" aria-label="Clear search"><IconX size={12} /></button>}
                </div>
              </div>

              {filteredFriends.length > 0 ? (
                <div className="divide-y divide-zinc-800/70">
                  {filteredFriends.map(friend => {
                    const online = isOnline(friend);
                    return (
                      <div key={friend.username} className={`${row} hover:bg-zinc-900/50 transition`}>
                        <a href={`/user/${friend.username}`} onClick={goTo(friend.username)}><Avatar user={friend} online={online} /></a>
                        <div className="flex-1 min-w-0">
                          <a href={`/user/${friend.username}`} onClick={goTo(friend.username)} className="block font-semibold text-sm truncate text-zinc-100 hover:text-white">{friend.username}</a>
                          {friend.bio
                            ? <p className="text-xs truncate text-zinc-500 mt-0.5">{friend.bio}</p>
                            : <p className={`font-mono text-[11px] mt-0.5 ${online ? 'text-emerald-400' : 'text-zinc-600'}`}>{online ? 'online' : 'offline'}</p>}
                        </div>
                        <div className="flex gap-1.5 shrink-0">
                          <a href={`/user/${friend.username}`} onClick={goTo(friend.username)} className={`${termBtn} px-3 py-1.5`}>Profile</a>
                          <button onClick={() => handleRemove(friend.username)} className={`${termBtnDanger} px-3 py-1.5`}>Remove</button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className={empty}>{searchQuery ? `no friends match “${searchQuery}”` : 'no friends yet · use the search in the top bar to find people'}</p>
              )}
            </Panel>
          </>
        )}
      </div>
    </div>
  );
}
