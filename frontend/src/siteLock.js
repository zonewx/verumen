import { useSyncExternalStore } from 'react';

// Site lockdown state as the frontend sees it (the server enforces it; this only decides what to show).
// Sources: /api/auth/status (polled), and any API response that comes back 503 with { locked: true }.
let state = { locked: false, message: '' };
const listeners = new Set();
const set = next => {
  if (next.locked === state.locked && next.message === state.message) return;
  state = next;
  listeners.forEach(fn => fn());
};

export function refreshSiteLock() {
  return nativeFetch('/api/auth/status', { cache: 'no-store' })
    .then(r => r.json())
    .then(d => {
      set({ locked: !!d.siteLocked, message: d.lockMessage || '' });
      // The same answer says whether sign-ups are open. App listens for this, so the sign-in card shows or
      // hides "Create an account" without a reload when an admin changes it (from any browser or device).
      if (typeof d.allowRegistration === 'boolean') {
        window.dispatchEvent(new CustomEvent('settings-changed', { detail: { allowRegistration: d.allowRegistration && !d.reachedLimit } }));
      }
    })
    .catch(() => {});
}

// Called by the Shutdown tool right after it locks/unlocks, so the app updates without waiting for a poll
export const setSiteLock = (locked, message = '') => set({ locked, message });

export function useSiteLock() {
  return useSyncExternalStore(fn => { listeners.add(fn); return () => listeners.delete(fn); }, () => state);
}

// Watch every API response: a 503 with { locked: true } means the site was locked while the page was open
const nativeFetch = window.fetch.bind(window);
window.fetch = async (...args) => {
  const res = await nativeFetch(...args);
  if (res.status === 503) {
    res.clone().json().then(d => { if (d?.locked) set({ locked: true, message: d.message || '' }); }).catch(() => {});
  }
  return res;
};

// Initial check, then every 30 s while the tab is visible (matches the server's own refresh interval), and
// whenever the tab or window comes back into focus
refreshSiteLock();
setInterval(() => { if (document.visibilityState === 'visible') refreshSiteLock(); }, 30 * 1000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') refreshSiteLock(); });
window.addEventListener('focus', () => refreshSiteLock());
