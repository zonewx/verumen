import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import apiCache from './apiCache';
import { getToken } from './tokenStore';
import { flash } from './flash';
import { termBtn, termBtnGo, termInput, termLabel, termCard, Panel, Badge, Dot, TermLoading } from './term';
import { IconImage } from './icons';

const COUNTRIES = [
  { code: 'se', name: 'Sweden' }, { code: 'no', name: 'Norway' }, { code: 'dk', name: 'Denmark' },
  { code: 'fi', name: 'Finland' }, { code: 'de', name: 'Germany' }, { code: 'gb', name: 'United Kingdom' },
  { code: 'fr', name: 'France' }, { code: 'es', name: 'Spain' }, { code: 'it', name: 'Italy' },
  { code: 'nl', name: 'Netherlands' }, { code: 'pl', name: 'Poland' }, { code: 'ch', name: 'Switzerland' },
  { code: 'at', name: 'Austria' }, { code: 'be', name: 'Belgium' }, { code: 'pt', name: 'Portugal' },
  { code: 'us', name: 'United States' }, { code: 'ca', name: 'Canada' }, { code: 'au', name: 'Australia' },
  { code: 'nz', name: 'New Zealand' }, { code: 'jp', name: 'Japan' }, { code: 'cn', name: 'China' },
  { code: 'sg', name: 'Singapore' }, { code: 'in', name: 'India' }, { code: 'br', name: 'Brazil' },
  { code: 'za', name: 'South Africa' }, { code: 'ae', name: 'UAE' }, { code: 'ru', name: 'Russia' },
];

const BIO_MAX = 200;
const AVATAR_MAX_BYTES = 2 * 1024 * 1024;

const PRIVACY_OPTIONS = [
  { key: 'isPublic', title: 'Public profile', desc: 'Anyone can view your profile, even without logging in.' },
  { key: 'publicInventory', title: 'Steam inventory', desc: 'Show your CS inventory on your profile.' },
  { key: 'publicCsTrades', title: 'CS trades', desc: 'Show your trade registry on your profile and your trade posts in other people’s feeds.' },
];

const authHeaders = () => {
  const token = getToken();
  return { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
};

// A form block: terminal panel with the title in its header strip and the description on top of the body
function Section({ title, desc, children }) {
  return (
    <Panel title={title} bodyClassName="p-5">
      {desc && <p className="text-xs text-zinc-500 mb-4">{desc}</p>}
      {children}
    </Panel>
  );
}

// Same switch as the admin panel's registration toggle
function Toggle({ value, onChange, labelText }) {
  return (
    <button type="button" role="switch" aria-checked={value} aria-label={labelText} onClick={() => onChange(!value)}
      className={`relative inline-flex items-center h-5 w-9 shrink-0 rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 ${value ? 'bg-emerald-500/90 border-emerald-400/60' : 'bg-zinc-800 border-zinc-700'}`}>
      <span className={`absolute top-0.5 left-0.5 w-3.5 h-3.5 bg-white rounded-full shadow-sm transition-transform duration-200 ${value ? 'translate-x-4' : 'translate-x-0'}`} />
    </button>
  );
}

// Profile photo with a hover overlay; clicking it opens the file picker
function AvatarPicker({ src, username, busy, onPick }) {
  return (
    <label className="relative group shrink-0 cursor-pointer" title="Change photo">
      {src
        ? <img src={src} alt={username} className="w-28 h-28 rounded-full object-cover border-4 border-zinc-700" />
        : <div className="w-28 h-28 rounded-full bg-zinc-800 border-4 border-zinc-700 flex items-center justify-center text-5xl font-mono text-zinc-300">{username?.[0]?.toUpperCase() || '?'}</div>}
      <span className="absolute inset-0 rounded-full bg-black/60 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition flex flex-col items-center justify-center gap-1 text-white font-mono text-[11px]">
        <IconImage size={18} />
        Change
      </span>
      {busy && <span className="absolute inset-0 rounded-full bg-black/60 flex items-center justify-center"><span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" /></span>}
      <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="sr-only" onChange={e => { onPick(e.target.files[0]); e.target.value = ''; }} />
    </label>
  );
}

const toForm = data => ({
  bio: data.bio || '',
  country: data.country || 'se',
  isPublic: data.isPublic !== false,
  publicInventory: data.publicInventory || false,
  publicCsTrades: data.publicCsTrades || false,
});

export default function ProfileEditPage({ authUsername }) {
  const navigate = useNavigate();
  const [profile, setProfile] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [form, setForm] = useState(null);
  const [savedForm, setSavedForm] = useState(null);   // last saved state, for "unsaved changes"
  const [avatar, setAvatar] = useState(null);         // what's shown in the picker
  const [avatarChanged, setAvatarChanged] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [avatarError, setAvatarError] = useState('');
  const [steam, setSteam] = useState({ verified: false, id: '', level: 0 });
  const [steamBusy, setSteamBusy] = useState(false);
  const [steamError, setSteamError] = useState('');
  const [saving, setSaving] = useState(false);

  const dirty = !!form && (avatarChanged || JSON.stringify(form) !== JSON.stringify(savedForm));
  const set = (key, value) => setForm(f => ({ ...f, [key]: value }));

  async function fetchProfile() {
    try {
      const res = await fetch(`/api/users/${authUsername}/profile`, { headers: authHeaders() });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error);
      apiCache.set(`/api/users/${authUsername}/profile`, data);
      setProfile(data);
      setForm(toForm(data));
      setSavedForm(toForm(data));
      setAvatar(data.avatarBase64 || null);
      setAvatarChanged(false);
      setSteam({ verified: !!data.steamVerified, id: data.steamId || '', level: data.steamLevel || 0 });
    } catch {
      setLoadError('Could not load your profile. Please refresh the page.');
    }
  }

  useEffect(() => {
    fetchProfile();
    // Result of the Steam link flow (the callback redirects back here with these params)
    const params = new URLSearchParams(window.location.search);
    if (params.get('steam_success')) {
      const steamName = params.get('steam_name');
      flash(steamName ? `✓ Steam linked as ${steamName}` : '✓ Steam account linked');
    } else if (params.get('steam_error')) {
      setSteamError('Steam verification failed. Please try again.');
    }
    if (params.has('steam_success') || params.has('steam_error')) window.history.replaceState({}, '', window.location.pathname);
  }, []);

  async function linkSteam() {
    // Linking leaves the site for Steam's login page, so unsaved edits would be lost
    if (dirty) { setSteamError('Save or discard your changes first — linking takes you to Steam and back.'); return; }
    setSteamBusy(true); setSteamError('');
    try {
      const data = await fetch('/api/steam/auth', { headers: authHeaders() }).then(r => r.json());
      if (data.url) { window.location.href = data.url; return; }
      setSteamError('Could not start Steam login. Please try again.');
    } catch { setSteamError('Could not start Steam login. Please try again.'); }
    setSteamBusy(false);
  }

  async function unlinkSteam() {
    setSteamBusy(true); setSteamError('');
    try {
      const res = await fetch('/api/steam/unlink', { method: 'DELETE', headers: authHeaders() });
      if (!res.ok) throw new Error();
      setSteam({ verified: false, id: '', level: 0 });
      apiCache.del(`/api/users/${authUsername}/profile`);
      window.dispatchEvent(new Event('profile-updated'));
    } catch { setSteamError('Could not unlink Steam. Please try again.'); }
    setSteamBusy(false);
  }

  function pickAvatar(file) {
    if (!file) return;
    setAvatarError('');
    if (file.size > AVATAR_MAX_BYTES) { setAvatarError('Image must be under 2 MB.'); return; }
    setAvatarBusy(true);
    const reader = new FileReader();
    reader.onload = e => {
      const img = new Image();
      img.onload = () => {
        // Center-crop to a 200×200 square
        const canvas = document.createElement('canvas');
        const size = Math.min(img.width, img.height);
        canvas.width = 200; canvas.height = 200;
        canvas.getContext('2d').drawImage(img, (img.width - size) / 2, (img.height - size) / 2, size, size, 0, 0, 200, 200);
        setAvatar(canvas.toDataURL('image/jpeg', 0.85));
        setAvatarChanged(true);
        setAvatarBusy(false);
      };
      img.onerror = () => { setAvatarError('That file could not be read as an image.'); setAvatarBusy(false); };
      img.src = e.target.result;
    };
    reader.readAsDataURL(file);
  }

  function removeAvatar() {
    setAvatar(null);
    setAvatarChanged(true);
  }

  function discard() {
    setForm(savedForm);
    setAvatar(profile.avatarBase64 || null);
    setAvatarChanged(false);
    setAvatarError('');
  }

  async function save() {
    if (!dirty || saving) return;
    setSaving(true);
    try {
      const payload = { ...form };
      // Only send the avatar when it changed; an empty string removes it
      if (avatarChanged) payload.avatarBase64 = avatar || '';
      const res = await fetch(`/api/users/${authUsername}/profile`, { method: 'PUT', headers: authHeaders(), body: JSON.stringify(payload) });
      const data = await res.json();
      if (!data.success) { flash(`✗ ${data.error || 'Could not save your profile.'}`, 5000); setSaving(false); return; }
      apiCache.del(`/api/users/${authUsername}/profile`);
      window.dispatchEvent(new Event('profile-updated'));
      flash('✓ Profile saved');
      navigate('/user');
    } catch {
      flash('✗ Could not save your profile. Please try again.', 5000);
      setSaving(false);
    }
  }

  if (loadError) {
    return <div className="flex-1 flex items-center justify-center font-mono text-xs text-red-400">{loadError}</div>;
  }
  if (!profile || !form) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <TermLoading label="loading profile…" className="py-24" />
      </div>
    );
  }

  const memberSince = profile.createdAt
    ? new Date(profile.createdAt).toLocaleDateString('en-US', { month: 'short', year: 'numeric' })
    : null;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto text-white">
      <div className="max-w-3xl mx-auto w-full px-6 pt-8 flex flex-col gap-4">
        {/* Live preview — mirrors the header on the public profile page */}
        <section className={`${termCard} overflow-hidden`}>
        <header className="flex items-center justify-between gap-3 px-4 h-9 border-b border-zinc-800/90 font-mono text-[10px] uppercase tracking-[0.2em] select-none">
          <span className="flex items-center gap-2 text-zinc-300"><Dot />Edit profile · preview</span>
          <button onClick={() => navigate('/user')} className="normal-case tracking-normal text-[11px] text-zinc-500 hover:text-zinc-200 transition">View profile →</button>
        </header>
        <div className="p-6 flex flex-col sm:flex-row sm:items-center gap-6">
          <div className="flex flex-col items-center gap-2">
            <AvatarPicker src={avatar} username={authUsername} busy={avatarBusy} onPick={pickAvatar} />
            {avatar && <button onClick={removeAvatar} className="font-mono text-[11px] text-zinc-500 hover:text-red-400 transition">Remove photo</button>}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-3 mb-1">
              <img src={`https://flagcdn.com/${form.country}.svg`} alt="" className="w-7 h-5 rounded-sm shrink-0" />
              <h2 className="text-2xl font-semibold tracking-tight truncate">{authUsername}</h2>
            </div>
            {memberSince && <p className="font-mono text-[11px] text-zinc-500 mb-3">Member since {memberSince}</p>}
            {form.bio
              ? <p className="text-sm text-zinc-300 break-words whitespace-pre-wrap">{form.bio}</p>
              : <p className="font-mono text-[11px] text-zinc-500">no bio</p>}
            {avatarError && <p className="font-mono text-[11px] text-red-400 mt-3">{avatarError}</p>}
          </div>
        </div>
        </section>

        <Section title="About" desc="Shown at the top of your profile.">
          <div className="flex flex-col gap-4">
            <div>
              <label className={termLabel} htmlFor="bio">Bio</label>
              <textarea id="bio" value={form.bio} onChange={e => set('bio', e.target.value)} rows={4} maxLength={BIO_MAX}
                placeholder="Tell the community about yourself…" className={`${termInput} resize-none`} />
              <p className={`font-mono text-[11px] mt-1.5 text-right tabular-nums ${form.bio.length > BIO_MAX - 20 ? 'text-amber-400' : 'text-zinc-600'}`}>{form.bio.length}/{BIO_MAX}</p>
            </div>
            <div className="max-w-sm">
              <label className={termLabel} htmlFor="country">Country</label>
              <div className="flex items-center gap-3">
                <img src={`https://flagcdn.com/${form.country}.svg`} alt="" className="w-8 h-6 rounded-sm shrink-0" />
                <select id="country" value={form.country} onChange={e => set('country', e.target.value)} className={termInput}>
                  {COUNTRIES.map(c => <option key={c.code} value={c.code}>{c.name}</option>)}
                </select>
              </div>
            </div>
          </div>
        </Section>

        <Section title="Steam account" desc="Linking verifies the account through Steam. Linking and unlinking take effect right away.">
          {steam.verified && steam.id ? (
            <div className="flex items-center gap-3 px-3 py-2.5 rounded-lg bg-zinc-900/60 border border-zinc-800">
              <img src="https://store.steampowered.com/favicon.ico" alt="" className="w-6 h-6 shrink-0" />
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold flex items-center gap-2">
                  Linked
                  <Badge tone="green">verified</Badge>
                </p>
                <a href={`https://steamcommunity.com/profiles/${steam.id}`} target="_blank" rel="noopener noreferrer" className="font-mono text-[11px] text-zinc-500 hover:text-zinc-200 transition">{steam.id} ↗</a>
              </div>
              <button onClick={unlinkSteam} disabled={steamBusy} className={termBtn}>{steamBusy ? 'Unlinking…' : 'Unlink'}</button>
            </div>
          ) : (
            <div className="flex flex-col items-start gap-2">
              <button onClick={linkSteam} disabled={steamBusy} className="hover:opacity-90 transition disabled:opacity-50" aria-label="Sign in through Steam">
                <img src="https://community.cloudflare.steamstatic.com/public/images/signinthroughsteam/sits_01.png" alt="Sign in through Steam" className="h-10" />
              </button>
              <p className="font-mono text-[11px] text-zinc-500">You’ll sign in on Steam’s own site and come straight back here.</p>
            </div>
          )}
          {steamError && <p className="font-mono text-[11px] mt-3 text-red-400">{steamError}</p>}
        </Section>

        <Section title="Privacy" desc="Choose what others can see. You always see everything on your own profile.">
          <div className="divide-y divide-zinc-800/80 -my-3">
            {PRIVACY_OPTIONS.map(({ key, title, desc }) => (
              <div key={key} className="flex items-center justify-between gap-4 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-zinc-100">{title}</p>
                  <p className="text-xs text-zinc-500 mt-0.5">{desc}</p>
                </div>
                <Toggle value={form[key]} onChange={v => set(key, v)} labelText={title} />
              </div>
            ))}
          </div>
        </Section>

        {/* Room for the floating save bar, so it never covers the last panel */}
        <div className="h-24 shrink-0" aria-hidden="true" />
      </div>

      {/* Save bar: hidden until something changes, then slides up from the bottom edge (and back down when the
          change is reverted). Only the position animates, no fade, like the notifications' movement. */}
      <div className="fixed inset-x-0 bottom-5 z-40 pointer-events-none">
        <div className="max-w-3xl mx-auto px-6">
          <div
            aria-hidden={!dirty}
            inert={!dirty}
            className={`${termCard} backdrop-blur-md px-4 py-3 flex items-center justify-between gap-3 ${dirty ? 'pointer-events-auto' : ''}`}
            // Inline on purpose: index.css has an unlayered "* { transition-property: color, border-color }" that
            // beats Tailwind's transition utilities, so a class here would jump instead of slide
            style={{
              transform: dirty ? 'translateY(0)' : 'translateY(calc(100% + 2rem))',
              transition: `transform 300ms ${dirty ? 'cubic-bezier(0.16, 1, 0.3, 1)' : 'cubic-bezier(0.7, 0, 0.84, 0)'}`,
            }}
          >
            <p className="flex items-center gap-2 font-mono text-[11px] text-amber-400">
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.8)]" />
              unsaved changes
            </p>
            <div className="flex gap-2">
              <button onClick={discard} className={`${termBtn} px-3 py-1.5`}>Discard</button>
              <button onClick={save} disabled={saving} className={`${termBtnGo} px-3 py-1.5`}>{saving ? 'Saving…' : 'Save changes'}</button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
