import { useState, useEffect, useRef } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import apiCache from './apiCache';
import { getToken } from './tokenStore';
import { termBtn, termBtnGo, termBtnDanger, termInput, termCard, Dot, TermLoading, Badge, Panel, ROLE_TONE, Busy } from './term';

// Terminal design helpers for this page
const monoMeta = 'font-mono text-[11px] text-zinc-500';
const menuPanel = 'rounded-lg border border-zinc-800 bg-zinc-950 shadow-2xl shadow-black/60 overflow-hidden';
const menuItem = 'w-full flex items-center gap-2 px-3 py-1.5 font-mono text-[11px] text-left whitespace-nowrap transition';
import { flash } from './flash';
import { useIsOnline, isRealtimeLive } from './presence';

const withVanilla = n => (n && n.includes('★') && !n.includes('|')) ? `${n} | Vanilla` : (n || '');

// `online` (optional): true turns the ring green to show the user is online.
// `thick`: the large profile avatar keeps its thick frame, which also takes the online colour.
function AvatarDisplay({ src, username, size = 'w-24 h-24', textSize = 'text-4xl', online, thick = false }) {
  const width = thick || online === undefined ? 'border-4' : 'border-2';
  const color = online ? 'border-emerald-500' : 'border-zinc-700';
  const border = `${width} ${color}`;
  if (src) return <img src={src} alt={username} className={`${size} rounded-full object-cover ${border}`} />;
  const initial = username?.[0]?.toUpperCase() || '?';
  return <div className={`${size} rounded-full bg-zinc-800 flex items-center justify-center ${textSize} font-mono text-zinc-300 ${border}`}>{initial}</div>;
}

// The Steam level is still fetched and stored (steamLevel on the profile), just not shown on profiles.
// Set to true to bring the level badge back.
const SHOW_STEAM_LEVEL = false;

// Get Steam level badge colors based on level tier
function getSteamLevelColors(level) {
  // Calculate tier based on tens digit: level 550 = tier 5 (blue), level 15 = tier 1 (red)
  const tier = Math.floor(level / 10) % 10;

  const colorMap = {
    0: { from: '#5e5e5e', to: '#434343' },     // 0-9, 100s: Gray
    1: { from: '#c23030', to: '#8b2222' },     // 10s: Red
    2: { from: '#d97a2b', to: '#b85a1f' },     // 20s: Orange
    3: { from: '#d5b62b', to: '#a38d1f' },     // 30s: Yellow
    4: { from: '#5ea832', to: '#3d7a1f' },     // 40s: Green
    5: { from: '#3b82f6', to: '#2563eb' },     // 50s: Blue (brighter)
    6: { from: '#8b5fa8', to: '#65437a' },     // 60s: Purple
    7: { from: '#d65c9e', to: '#a34375' },     // 70s: Pink
    8: { from: '#8b2e3a', to: '#5c1f27' },     // 80s: Dark wine-red
    9: { from: '#a0826d', to: '#6b5744' },     // 90s: Brown
  };

  return colorMap[tier] || colorMap[0];
}

export default function ProfilePageView({ authUsername, viewUsername = null, authToken = null }) {
  const navigate = useNavigate();
  const isOwnProfile = !viewUsername || viewUsername === authUsername;
  const targetUser = viewUsername || authUsername;

  // Your friendship with the profile being viewed: 'none' | 'outgoing' | 'incoming' | 'friends'
  // Seeded from the cached /api/friends (warmed at login) so the buttons render on the first paint
  const relationFrom = d => {
    if (!d || typeof d !== 'object') return null;
    const me = targetUser.toLowerCase();
    const has = list => (list || []).some(x => (typeof x === 'string' ? x : x.username)?.toLowerCase() === me);
    return has(d.friends) ? 'friends' : has(d.incoming) ? 'incoming' : has(d.outgoing) ? 'outgoing' : 'none';
  };
  const [relation, setRelation] = useState(() => (isOwnProfile ? null : relationFrom(apiCache.get('/api/friends'))));
  const [relationBusy, setRelationBusy] = useState(false);
  const [friendMenuOpen, setFriendMenuOpen] = useState(false);
  const friendMenuRef = useRef(null);
  useEffect(() => {
    if (!friendMenuOpen) return;
    const onDown = e => { if (!friendMenuRef.current?.contains(e.target)) setFriendMenuOpen(false); };
    const onKey = e => { if (e.key === 'Escape') setFriendMenuOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [friendMenuOpen]);
  // The profile this page is showing right now. Every loader checks it when its answer arrives, so moving from
  // one profile to another quickly can't let the previous profile's slower response fill in the new one's page.
  // Declared before the loading effects so it's already updated when they run.
  const viewingRef = useRef(targetUser);
  useEffect(() => { viewingRef.current = targetUser; }, [targetUser]);
  const stillViewing = user => viewingRef.current === user;

  function refreshRelation() {
    const token = getToken();
    if (!authUsername || isOwnProfile || !token) return;
    const user = targetUser;
    fetch('/api/friends', { headers: { Authorization: `Bearer ${token}` } })
      .then(r => r.ok ? r.json() : null)
      .then(d => {
        if (!d) return;
        apiCache.set('/api/friends', d);
        if (stillViewing(user)) setRelation(relationFrom(d));
      })
      .catch(() => {});
  }
  useEffect(() => {
    // Show the cached relation immediately, then revalidate in the background
    setRelation(isOwnProfile ? null : relationFrom(apiCache.get('/api/friends')));
    refreshRelation();
  }, [targetUser, authUsername]);

  async function friendAction(action) {
    if (action === 'remove' && relation === 'friends' && !confirm(`Remove ${targetUser} from your friends?`)) return;
    const token = getToken();
    if (!token) return;
    setRelationBusy(true);
    try {
      const res = await fetch(`/api/friends/${action}/${encodeURIComponent(targetUser)}`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) { flash(`✗ ${data.error || 'Something went wrong. Please try again.'}`); return; }
      if (action === 'request') {
        const accepted = data.status === 'accepted';
        setRelation(accepted ? 'friends' : 'outgoing');
        flash(accepted ? `✓ You and ${targetUser} are now friends` : `✓ Friend request sent to ${targetUser}`);
      } else if (action === 'accept') { setRelation('friends'); flash(`✓ You and ${targetUser} are now friends`); }
      else if (action === 'decline') { setRelation('none'); flash('Friend request declined'); }
      else { setRelation('none'); flash(relation === 'outgoing' ? 'Friend request cancelled' : `✓ Removed ${targetUser} from friends`); }
      loadFriends();
      refreshRelation(); // keeps the cached /api/friends in sync with the action just taken
      window.dispatchEvent(new Event('friends-updated'));
    } finally { setRelationBusy(false); }
  }

  const [profile, setProfile] = useState(() => apiCache.get(`/api/users/${targetUser}/profile`));
  const [userActivity, setUserActivity] = useState(() => apiCache.get(`/api/users/${targetUser}/activity`) || []);
  const [loadingActivity, setLoadingActivity] = useState(false);
  const [csTrades, setCsTrades] = useState(null);
  const [rowMenu, setRowMenu] = useState(null); // { id, hidden, top, right } for the open holdings row menu
  useEffect(() => {
    if (!rowMenu) return;
    const close = () => setRowMenu(null);
    const onKey = e => { if (e.key === 'Escape') close(); };
    document.addEventListener('click', close);
    document.addEventListener('scroll', close, true);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('click', close); document.removeEventListener('scroll', close, true); document.removeEventListener('keydown', onKey); };
  }, [rowMenu]);
  const [loadingCsTrades, setLoadingCsTrades] = useState(false);
  const [friends, setFriends] = useState([]);
  const [loadingFriends, setLoadingFriends] = useState(false);
  const [activeTab, setActiveTab] = useState('activity');

  const h = { 'Content-Type': 'application/json', ...(getToken() ? { 'Authorization': `Bearer ${getToken()}` } : {}) };

  useEffect(() => {
    const cached = apiCache.get(`/api/users/${targetUser}/profile`);
    setProfile(cached || null);
    setUserActivity(apiCache.get(`/api/users/${targetUser}/activity`) || []);
    setCsTrades(null);
    setFriends([]);
    // A loader for the previous profile that was still running won't clear its own spinner (its answer is
    // dropped), so the new profile starts with none
    setLoadingCsTrades(false);
    setLoadingFriends(false);
    setLoadingActivity(false);
    setActiveTab('activity');
    fetchProfile();
  }, [targetUser]);

  useEffect(() => {
    if (profile?.publicCsTrades || isOwnProfile) {
      loadPublicCsTrades();
    }
    loadUserActivity();
    loadFriends();
  }, [profile]);

  async function toggleHideFromProfile(id, currentlyHidden) {
    const token = getToken();
    if (!token) return;
    setCsTrades(prev => prev.map(t => t.id === id ? { ...t, hiddenFromProfile: !currentlyHidden } : t));
    await fetch(`/api/cs/inventory/${id}/profile-visibility`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ hidden: !currentlyHidden }),
    });
  }

  // Re-fetch cs-trades when the auth token arrives (token may not be ready on first profile load)
  useEffect(() => {
    if (!authToken || !profile) return;
    if (profile.publicCsTrades || isOwnProfile) {
      loadPublicCsTrades();
    }
  }, [authToken]);

  // Each loader remembers which profile it was asked for (`user`), caches the answer under that profile, and
  // only puts it on screen if that's still the profile being shown.
  async function fetchProfile() {
    const user = targetUser;
    try {
      const res = await fetch(`/api/users/${user}/profile`, { headers: h });
      const data = await res.json();
      apiCache.set(`/api/users/${user}/profile`, data);
      if (stillViewing(user)) setProfile(data);
    } catch { /* keep what's shown */ }
  }

  async function loadUserActivity() {
    const user = targetUser;
    if (!apiCache.has(`/api/users/${user}/activity`)) setLoadingActivity(true);
    try {
      const res = await fetch(`/api/users/${user}/activity`, { headers: h });
      if (res.ok) {
        const data = await res.json();
        apiCache.set(`/api/users/${user}/activity`, data);
        if (stillViewing(user)) setUserActivity(data);
      }
    } catch(e) {
      console.error('Failed to load user activity:', e);
    }
    if (stillViewing(user)) setLoadingActivity(false);
  }

  async function loadPublicCsTrades() {
    const user = targetUser;
    setLoadingCsTrades(true);
    try {
      const token = getToken();
      if (isOwnProfile && token) {
        const res = await fetch('/api/cs/profile-holdings', { headers: { Authorization: `Bearer ${token}` } });
        if (res.ok) {
          const data = await res.json();
          if (stillViewing(user)) { setCsTrades(data); setLoadingCsTrades(false); }
          return;
        }
      }
      // Fallback: public endpoint for other users
      const headers = token ? { Authorization: `Bearer ${token}` } : {};
      const res = await fetch(`/api/users/${user}/cs-trades`, { headers });
      if (res.ok) {
        const data = await res.json();
        if (stillViewing(user)) setCsTrades(data);
      }
    } catch { /* ignore */ }
    if (stillViewing(user)) setLoadingCsTrades(false);
  }

  const isOnline = useIsOnline();
  // When live presence isn't connected, refresh the friends list each minute so rings stay current
  useEffect(() => {
    if (!profile) return;
    const id = setInterval(() => { if (!isRealtimeLive() && document.visibilityState === 'visible') loadFriends(true); }, 60 * 1000);
    return () => clearInterval(id);
  }, [profile, targetUser]);

  async function loadFriends(silent = false) {
    const user = targetUser;
    if (!silent) setLoadingFriends(true);
    try {
      const res = await fetch(`/api/users/${user}/friends`, { headers: h });
      if (res.ok) {
        const data = await res.json();
        if (stillViewing(user)) setFriends(data);
      }
    } catch { /* ignore */ }
    if (!silent && stillViewing(user)) setLoadingFriends(false);
  }

  function formatDate(d) {
    if (!d) return 'Unknown';
    return new Date(d).toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  }

  const deleteActivity = async (id) => {
    setUserActivity(a => a.filter(item => String(item.id) !== String(id)));
    const token = getToken();
    if (token) fetch(`/api/activity/${id}`, { method: 'DELETE', headers: { Authorization: `Bearer ${token}` } }).catch(() => {});
  };

  const editActivity = async (id, caption) => {
    const token = getToken();
    if (token) {
      const d = await fetch(`/api/activity/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ caption }),
      }).then(r => r.json()).catch(() => ({}));
      setUserActivity(a => a.map(item => String(item.id) === String(id) ? { ...item, caption, ...(d?.editedAt ? { editedAt: d.editedAt } : {}) } : item));
      return;
    }
    setUserActivity(a => a.map(item => String(item.id) === String(id) ? { ...item, caption } : item));
  };

  if (!profile) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <TermLoading label="Loading profile" className="py-24" />
      </div>
    );
  }

  if (profile.error) {
    return (
      <div className="flex-1 flex items-center justify-center min-h-[60vh]">
        <div className="text-center">
          <p className="font-mono text-5xl text-zinc-700 mb-3 tracking-widest">404</p>
          <p className="font-mono text-xs text-zinc-500">user not found</p>
        </div>
      </div>
    );
  }

  if (profile.isPrivate) {
    return (
      <div className="flex-1 flex items-center justify-center min-h-[60vh]">
        <div className={`${termCard} p-8 flex items-center gap-6 max-w-lg w-full mx-6`}>
          <div className="shrink-0">
            {profile.avatarBase64
              ? <img src={profile.avatarBase64} alt={profile.username} className="w-24 h-24 rounded-full object-cover border-4 border-zinc-700" />
              : <div className="w-24 h-24 rounded-full bg-zinc-800 border-4 border-zinc-700 flex items-center justify-center text-4xl font-mono text-zinc-400">{profile.username?.[0]?.toUpperCase() || '?'}</div>
            }
          </div>
          <div>
            <h2 className="text-2xl font-semibold text-white mb-1.5">{profile.username}</h2>
            <p className="flex items-center gap-2 font-mono text-xs text-zinc-500">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>
              this profile is private
            </p>
          </div>
        </div>
      </div>
    );
  }


  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <div className="max-w-5xl mx-auto px-6 py-6">

        {/* Profile Header - Horizontal Steam-Style Layout */}
        {/* No overflow-hidden here: the More menu has to float outside the card */}
        <div className={`${termCard} relative z-10 mb-4`}>
          <header className="flex items-center justify-between gap-3 px-4 h-9 border-b border-zinc-800/90 font-mono text-[10px] uppercase tracking-[0.2em] select-none">
            <span className="flex items-center gap-2 text-zinc-300"><Dot />Profile</span>
            <span className="normal-case tracking-normal text-[11px] text-zinc-500">Member since {formatDate(profile.createdAt)}</span>
          </header>
          <div className="flex flex-col sm:flex-row sm:items-start gap-5 sm:gap-8 p-5 sm:p-6">
            {/* Avatar */}
            <div className="shrink-0">
              {/* Online ring for logged-in viewers: live presence, else the heartbeat flag from the cached friends list */}
              <AvatarDisplay src={profile.avatarBase64} username={targetUser} size="w-28 h-28 sm:w-40 sm:h-40" textSize="text-5xl sm:text-6xl" thick
                online={authUsername ? isOnline({
                  username: targetUser,
                  isOnline: isOwnProfile || !!apiCache.get('/api/friends')?.friends?.find(f => f.username?.toLowerCase() === targetUser?.toLowerCase())?.isOnline,
                }) : undefined} />
            </div>

            {/* User Info */}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-3 mb-2">
                <img src={`https://flagcdn.com/${profile.country || 'se'}.svg`} alt={profile.country || 'se'} className="w-7 h-5 rounded-sm" />
                <h2 className="text-3xl font-semibold tracking-tight">{targetUser}</h2>
                {ROLE_TONE[profile.role] && <Badge tone={ROLE_TONE[profile.role]}>{profile.role}</Badge>}
              </div>

              {profile.bio
                ? <p className="text-sm leading-relaxed mt-3 text-zinc-300 whitespace-pre-wrap break-words">{profile.bio}</p>
                : <p className={`${monoMeta} mt-3`}>no bio</p>}

              </div>

            {/* Right Side: Level Badge + action buttons */}
            <div className="flex flex-col items-start sm:items-end justify-between sm:self-stretch shrink-0">
              {SHOW_STEAM_LEVEL && profile.steamLevel > 0 && (() => {
                const colors = getSteamLevelColors(profile.steamLevel);
                return (
                  <div className="flex flex-col items-center gap-1.5">
                    <span className="font-mono text-[9px] uppercase tracking-[0.2em] text-zinc-500">Level</span>
                    <div
                      className="w-12 h-12 rounded-full flex items-center justify-center"
                      style={{
                        background: `linear-gradient(160deg, ${colors.from}, ${colors.to})`,
                        boxShadow: `0 0 16px ${colors.from}70, 0 0 5px ${colors.from}40`,
                      }}
                    >
                      <span className="font-mono font-bold text-base text-white drop-shadow">{profile.steamLevel}</span>
                    </div>
                  </div>
                );
              })()}
              {(profile.steamVerified || isOwnProfile || relation) && (
                <div className="flex flex-wrap items-center gap-2 mt-auto">
                  {profile.steamVerified && (
                    <a
                      href={`https://steamcommunity.com/profiles/${profile.steamId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`${termBtn} px-3 py-1.5`}
                    >
                      Steam profile ↗
                    </a>
                  )}
                  {relation && (() => {
                    const base = 'px-3 py-1.5';
                    const grey = termBtn;
                    const green = termBtnGo;
                    if (relation === 'none') return <button disabled={relationBusy} onClick={() => friendAction('request')} className={`${base} ${green}`}>Add friend</button>;
                    if (relation === 'incoming') return (<>
                      <button disabled={relationBusy} onClick={() => friendAction('accept')} className={`${base} ${green}`}>Accept request</button>
                      <button disabled={relationBusy} onClick={() => friendAction('decline')} className={`${base} ${grey}`}>Decline</button>
                    </>);
                    if (relation === 'outgoing') return <button disabled={relationBusy} onClick={() => friendAction('remove')} className={`${base} ${grey}`}>Cancel request</button>;
                    return (
                      <div ref={friendMenuRef} className="relative">
                        <button disabled={relationBusy} onClick={() => setFriendMenuOpen(o => !o)} aria-haspopup="menu" aria-expanded={friendMenuOpen}
                          className={`${base} ${grey} ${friendMenuOpen ? 'border-zinc-600 text-white' : ''}`}>
                          More
                          <svg className={`w-3 h-3 transition-transform ${friendMenuOpen ? 'rotate-180' : ''}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>
                        </button>
                        {friendMenuOpen && (
                          <div role="menu" className={`absolute right-0 top-full mt-1.5 w-max min-w-32 z-30 ${menuPanel}`}>
                            <button role="menuitem" onClick={() => { setFriendMenuOpen(false); friendAction('remove'); }}
                              className={`${menuItem} text-red-400 hover:bg-red-500/10`}>
                              Remove friend
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })()}
                  {isOwnProfile && (
                    <a
                      href={`/user/${targetUser}/edit`}
                      onClick={e => { e.preventDefault(); navigate(`/user/${targetUser}/edit`); }}
                      className={`${termBtn} px-3 py-1.5`}
                    >
                      Edit profile
                    </a>
                  )}
                </div>
              )}
            </div>
          </div>

        </div>

        {/* Two-column layout: tab content (left) + friends sidebar (right) */}
        <div className="flex flex-col lg:flex-row gap-4 items-stretch lg:items-start">

          {/* Left: Tab Content only */}
          <div className="flex-1 min-w-0">

            {/* Tabs: their own panel above the content, as wide as the content column */}
            <nav className={`${termCard} flex overflow-hidden mb-4`} aria-label="Profile sections">
              {[
                { id: 'activity', label: 'Recent Activity' },
                { id: 'cs-trades', label: 'Current Holdings' },
              ].map(t => {
                const active = activeTab === t.id;
                return (
                  <button key={t.id} onClick={() => setActiveTab(t.id)} aria-current={active ? 'page' : undefined}
                    className={`relative flex-1 h-11 font-mono text-[11px] uppercase tracking-[0.18em] transition ${active ? 'text-emerald-200 bg-emerald-500/5' : 'text-zinc-500 hover:text-zinc-200 hover:bg-zinc-900/50'}`}>
                    {t.label}
                    {active && <span className="absolute left-1/2 -translate-x-1/2 bottom-0 w-16 h-0.5 rounded-full bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.9)]" aria-hidden="true" />}
                  </button>
                );
              })}
            </nav>

            {/* Recent Activity Tab */}
            {activeTab === 'activity' && (
              loadingActivity ? (
                <div className={termCard}><TermLoading label="Loading activity" className="py-12" /></div>
              ) : userActivity.length > 0 ? (
                <div className="flex flex-col gap-3">
                  {userActivity.map(activity => (
                    <ActivityItem key={activity.id} activity={activity} isOwn={isOwnProfile} onDelete={deleteActivity} onSaveEdit={editActivity} profileAvatar={profile.avatarBase64} />
                  ))}
                </div>
              ) : (
                <div className={`${termCard} py-12 text-center font-mono text-xs text-zinc-500`}>no recent activity</div>
              )
            )}

            {/* Current Holdings Tab */}
            {activeTab === 'cs-trades' && (
              <div className={`${termCard} overflow-hidden`}>
                {!profile.publicCsTrades && !isOwnProfile ? (
                  <p className="text-center py-12 font-mono text-xs text-zinc-500">holdings are private</p>
                ) : loadingCsTrades ? (
                  <TermLoading label="Loading holdings" className="py-12" />
                ) : (() => {
                  // Owners see hidden items in place (dimmed); everyone else never receives them
                  const rows = (csTrades || []).filter(t => !t.sold && (isOwnProfile || !t.hiddenFromProfile));
                  if (!rows.length) return <p className="text-center py-12 font-mono text-xs text-zinc-500">no current holdings</p>;
                  return (
                    <div className="divide-y divide-zinc-800/70">
                      {rows.map(t => {
                        const hidden = !!t.hiddenFromProfile;
                        return (
                          <div key={t.id} className="flex items-center gap-3 px-4 py-2.5 hover:bg-zinc-900/50 transition">
                            <div className={`flex items-center gap-3 flex-1 min-w-0 ${hidden ? 'opacity-40' : ''}`}>
                              {t.iconUrl
                                ? <img src={t.iconUrl} alt="" className="w-10 h-10 object-contain shrink-0"/>
                                : <div className="w-10 h-10 shrink-0 rounded-md border border-zinc-800 bg-zinc-900/60 flex items-center justify-center">
                                    <svg className="w-5 h-5 text-zinc-600" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.5}><path strokeLinecap="round" strokeLinejoin="round" d="M20.25 7.5l-.625 10.632a2.25 2.25 0 01-2.247 2.118H6.622a2.25 2.25 0 01-2.247-2.118L3.75 7.5M10 11.25h4M3.375 7.5h17.25c.621 0 1.125-.504 1.125-1.125v-1.5c0-.621-.504-1.125-1.125-1.125H3.375c-.621 0-1.125.504-1.125 1.125v1.5c0 .621.504 1.125 1.125 1.125z"/></svg>
                                  </div>
                              }
                              {/* Name (includes wear) + purchase date */}
                              <div className="min-w-0">
                                <p className={`text-sm font-semibold truncate ${t.hasStar ? 'text-violet-300' : t.skinName?.includes('StatTrak') ? 'text-orange-400' : 'text-white'}`}>
                                  {withVanilla(t.skinName)}
                                </p>
                                {t.purchaseDate && <p className={`${monoMeta} mt-0.5`}>{t.purchaseDate}</p>}
                              </div>
                            </div>

                            {hidden && (
                              <span className="flex items-center gap-1 font-mono text-[11px] text-zinc-500 shrink-0" title="Only you can see this item">
                                <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={1.75}><path strokeLinecap="round" strokeLinejoin="round" d="M3.98 8.223A10.477 10.477 0 001.934 12C3.226 16.338 7.244 19.5 12 19.5c.993 0 1.953-.138 2.863-.395M6.228 6.228A10.45 10.45 0 0112 4.5c4.756 0 8.773 3.162 10.065 7.498a10.523 10.523 0 01-4.293 5.774M6.228 6.228L3 3m3.228 3.228l3.65 3.65m7.894 7.894L21 21m-3.228-3.228l-3.65-3.65m0 0a3 3 0 10-4.243-4.243m4.242 4.242L9.88 9.88"/></svg>
                                Hidden
                              </span>
                            )}

                            {/* View — opens the full trade page */}
                            {t.shareToken && (
                              <a href={`/trade/${t.shareToken}`} target="_blank" rel="noopener noreferrer"
                                className={termBtn}>
                                View ↗
                              </a>
                            )}

                            {/* Row menu — own profile only */}
                            {isOwnProfile && (
                              <button
                                aria-label="Item options" aria-haspopup="menu" aria-expanded={rowMenu?.id === t.id}
                                onClick={e => {
                                  e.stopPropagation();
                                  if (rowMenu?.id === t.id) { setRowMenu(null); return; }
                                  const r = e.currentTarget.getBoundingClientRect();
                                  setRowMenu({ id: t.id, hidden, top: r.bottom + 4, right: window.innerWidth - r.right });
                                }}
                                className={`p-1.5 rounded-md transition shrink-0 ${rowMenu?.id === t.id ? 'bg-zinc-800 text-white' : 'text-zinc-400 hover:text-white hover:bg-zinc-800'}`}
                              >
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="5" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="12" cy="19" r="2"/></svg>
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  );
                })()}
                {rowMenu && (
                  <div role="menu" onClick={e => e.stopPropagation()}
                    style={{ position: 'fixed', top: rowMenu.top, right: rowMenu.right, zIndex: 60 }}
                    className={`w-max ${menuPanel}`}>
                    <button role="menuitem"
                      onClick={() => { toggleHideFromProfile(rowMenu.id, rowMenu.hidden); setRowMenu(null); }}
                      className={`${menuItem} text-zinc-300 hover:bg-zinc-900 hover:text-white`}>
                      {rowMenu.hidden ? 'Display on profile' : 'Do not display'}
                    </button>
                  </div>
                )}
              </div>
            )}


          </div>{/* end left column */}

          {/* Right: Friends sidebar */}
          <div className="w-full lg:w-72 shrink-0 flex flex-col gap-4">

            {/* Friends Card */}
            <Panel title="Friends" right={friends.length > 0 ? String(friends.length) : null} flush>
              {loadingFriends ? (
                <TermLoading label="Loading" className="py-8" />
              ) : friends.length > 0 ? (
                <div className="flex flex-col divide-y divide-zinc-800/70">
                  {friends.map(friend => (
                    <a
                      key={friend.username}
                      href={`/user/${friend.username}`}
                      onClick={e => { e.preventDefault(); navigate(`/user/${friend.username}`); }}
                      className="flex items-center gap-3 px-4 py-2 hover:bg-zinc-900/60 transition"
                    >
                      <AvatarDisplay src={friend.avatarBase64} username={friend.username} size="w-8 h-8" textSize="text-sm" online={isOnline(friend)} />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold truncate">{friend.username}</p>
                      </div>
                    </a>
                  ))}
                </div>
              ) : (
                <p className="text-center py-6 font-mono text-[11px] text-zinc-500">no friends yet</p>
              )}
            </Panel>
          </div>

        </div>{/* end two-column layout */}

      </div>
    </div>
  );
}


function skinNameColor(name) {
  if (!name) return 'text-zinc-100';
  if (name.includes('★')) return 'text-violet-300';
  if (name.includes('StatTrak')) return 'text-orange-400';
  return 'text-zinc-100';
}

function formatActivityTime(date) {
  const d = new Date(date);
  const now = new Date();
  const diffMs = now - d;
  const diffMins = Math.floor(diffMs / 60000);
  if (diffMins < 1) return 'just now';
  if (diffMins < 60) return `${diffMins}m ago`;
  const diffHours = Math.floor(diffMins / 60);
  if (diffHours < 24) return `${diffHours}h ago`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays < 7) return `${diffDays}d ago`;
  return d.toLocaleDateString('sv-SE');
}

function ActivityItem({ activity, isOwn, onDelete, onSaveEdit, profileAvatar }) {
  const navigate = useNavigate();
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editCaption, setEditCaption] = useState(activity.caption || '');
  const [saving, setSaving] = useState(false);
  const menuRef = useRef(null);

  useEffect(() => {
    if (!menuOpen) return;
    const close = e => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [menuOpen]);

  if (activity.type === 'skin_screenshot') {
    return (
      <div className={`${termCard} p-4`}>
        {/* Header — avatar, username, timestamp + menu */}
        <div className="flex items-center gap-2.5 mb-1.5">
          <button onClick={() => navigate(`/user/${activity.username}`)} className="shrink-0">
            <div className="w-8 h-8 rounded-full bg-zinc-800 border border-zinc-700 flex items-center justify-center text-zinc-200 font-mono text-xs overflow-hidden shrink-0">
              {profileAvatar
                ? <img src={profileAvatar} alt={activity.username} className="w-full h-full object-cover" />
                : activity.username?.[0]?.toUpperCase()}
            </div>
          </button>
          <div className="flex-1 min-w-0">
            <button onClick={() => navigate(`/user/${activity.username}`)} className="font-semibold text-sm text-zinc-100 hover:underline">{activity.username}</button>
          </div>
          {activity.editedAt && <span className={`${monoMeta} shrink-0 text-zinc-600`} title={`Edited ${new Date(activity.editedAt).toLocaleString()}`}>(Edited)</span>}
          <span className={`${monoMeta} shrink-0`}>{formatActivityTime(activity.created_at)}</span>
          {isOwn && (
            confirming ? (
              <div className="flex items-center gap-1.5 shrink-0">
                <span className={monoMeta}>delete?</span>
                <button onClick={() => onDelete(activity.id)} className={`${termBtnDanger} px-2 py-0.5`}>Yes</button>
                <button onClick={() => setConfirming(false)} className={`${termBtn} px-2 py-0.5`}>No</button>
              </div>
            ) : (
              <div ref={menuRef} className="relative shrink-0">
                <button onClick={() => setMenuOpen(v => !v)} className="text-zinc-500 hover:text-zinc-200 transition p-1.5 rounded-md hover:bg-zinc-800" aria-label="Post options">
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="2"/><circle cx="12" cy="12" r="2"/><circle cx="19" cy="12" r="2"/></svg>
                </button>
                {menuOpen && (
                  <div className={`absolute right-0 top-full mt-1 z-20 min-w-[110px] ${menuPanel}`}>
                    <button onClick={() => { setMenuOpen(false); setEditing(true); }} className={`${menuItem} text-zinc-300 hover:bg-zinc-900 hover:text-white border-b border-zinc-800/70`}>Edit</button>
                    <button onClick={() => { setMenuOpen(false); setConfirming(true); }} className={`${menuItem} text-red-400 hover:bg-red-500/10`}>Delete</button>
                  </div>
                )}
              </div>
            )
          )}
        </div>
        <div className="pl-10.5">
        {activity.skinName && <p className={`font-semibold text-sm mb-1 ${skinNameColor(activity.skinName)}`}>{activity.skinName}</p>}
        {editing ? (
          <div className="mt-1">
            <textarea
              value={editCaption}
              onChange={e => setEditCaption(e.target.value)}
              maxLength={500}
              rows={2}
              className={`${termInput} resize-none`}
            />
            <div className="flex gap-2 mt-2">
              <button
                onClick={async () => { setSaving(true); await onSaveEdit(activity.id, editCaption); setSaving(false); setEditing(false); }}
                disabled={saving}
                className={termBtnGo}
              >{saving ? <Busy label="Saving" /> : 'Save'}</button>
              <button onClick={() => { setEditing(false); setEditCaption(activity.caption || ''); }} className={termBtn}>Cancel</button>
            </div>
          </div>
        ) : activity.caption ? (
          <p className={`text-sm leading-relaxed whitespace-pre-wrap break-words ${activity.skinName ? 'text-zinc-400' : 'text-zinc-200'}`}>{activity.caption}</p>
        ) : null}
        {activity.imageBase64 && (
          <div className="rounded-lg overflow-hidden mt-3 border border-zinc-800">
            <img src={activity.imageBase64} alt={activity.skinName || `Image posted by ${activity.username}`} className="w-full object-contain" />
          </div>
        )}
        </div>
      </div>
    );
  }

  if (activity.type === 'cs_trade' || activity.type === 'skin_trade') {
    const isBuy = (activity.action || activity.tradeType) === 'buy';
    return (
      <div className="rounded-lg border border-zinc-800/80 bg-zinc-900/60 px-3 py-2">
        <div className="flex items-center gap-2">
          <svg className={`w-3.5 h-3.5 shrink-0 ${isBuy ? 'text-emerald-400' : 'text-red-400'}`} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            {isBuy ? <path d="M12 5v14M5 12l7 7 7-7"/> : <path d="M12 19V5M5 12l7-7 7 7"/>}
          </svg>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold truncate">{activity.skinName}</p>
            <p className="font-mono text-[10px] text-zinc-500">{formatActivityTime(activity.created_at)}</p>
          </div>
          <Badge tone={isBuy ? 'green' : 'red'}>{isBuy ? 'Buy' : 'Sell'}</Badge>
        </div>
      </div>
    );
  }

  if (activity.type === 'holdings_update') {
    return (
      <div className="rounded-lg border border-zinc-800/80 bg-zinc-900/60 px-3 py-2">
        <div className="flex items-center gap-2">
          <svg className="w-3.5 h-3.5 shrink-0 text-zinc-500" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"/>
          </svg>
          <div className="flex-1 min-w-0">
            <p className="text-xs font-semibold text-zinc-300">Portfolio updated</p>
            <p className="font-mono text-[10px] text-zinc-500">{formatActivityTime(activity.created_at)}</p>
          </div>
        </div>
      </div>
    );
  }

  return null;
}