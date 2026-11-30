import { useEffect, useState } from 'react';
import apiCache from './apiCache';
import { getToken } from './tokenStore';

// Shared data for the Skins report pages (yearly summary, performance). Built from the trade registry
// (/api/cs/inventory, warmed at sign-in), so it starts from the cache and refreshes in the background.
// All prices are USD, exactly as the user entered them.

export const fmtUSD = n => `$${Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const fmtSigned = n => `${n >= 0 ? '+' : '-'}${fmtUSD(Math.abs(n))}`;
export const fmtPct = n => (Number.isFinite(n) ? `${n >= 0 ? '+' : ''}${n.toFixed(1)}%` : '—');

const DAY = 24 * 60 * 60 * 1000;
// "2026-06-22" (or a full timestamp) → local midnight, so day counts and month buckets don't shift by timezone
const toDate = s => (s ? new Date(String(s).slice(0, 10) + 'T00:00:00') : null);

export function useTrades() {
  const [items, setItems] = useState(() => apiCache.get('/api/cs/inventory'));
  const [error, setError] = useState('');
  useEffect(() => {
    if (!getToken()) return;
    fetch('/api/cs/inventory', { headers: { Authorization: `Bearer ${getToken()}` } })
      .then(r => r.json())
      .then(d => { if (Array.isArray(d)) { apiCache.set('/api/cs/inventory', d); setItems(d); setError(''); } else if (!apiCache.has('/api/cs/inventory')) setError(d?.error || 'Could not load your trades.'); })
      .catch(() => { if (!apiCache.has('/api/cs/inventory')) setError('Could not load your trades.'); });
  }, []);
  return { items, error, loading: !items && !error };
}

// Every trade in a common shape. Closed = sold with a sale price and date.
export function normalize(items) {
  return (items || []).map(i => {
    const bought = toDate(i.purchase_date);
    const sold = i.sold && i.sale_price != null && i.sale_date ? toDate(i.sale_date) : null;
    const cost = Number(i.purchase_price) || 0;
    const proceeds = sold ? Number(i.sale_price) || 0 : null;
    const gain = sold ? proceeds - cost : null;
    return {
      id: i.id, name: i.skin_name || 'Unknown item', exterior: i.exterior || '', iconUrl: i.icon_url || null,
      bought, sold, cost, proceeds, gain,
      returnPct: sold && cost > 0 ? (gain / cost) * 100 : null,
      heldDays: sold && bought ? Math.max(0, Math.round((sold - bought) / DAY)) : null,
    };
  });
}

export const closedTrades = trades => trades.filter(t => t.sold);

// Years that have any buy or sale, newest first (the current year always included)
export function tradeYears(trades) {
  const ys = new Set([new Date().getFullYear()]);
  trades.forEach(t => { if (t.bought) ys.add(t.bought.getFullYear()); if (t.sold) ys.add(t.sold.getFullYear()); });
  return [...ys].sort((a, b) => b - a);
}

// Everything the yearly summary shows for one calendar year
export function yearSummary(trades, year) {
  const end = new Date(year, 11, 31, 23, 59, 59);
  const purchases = trades.filter(t => t.bought && t.bought.getFullYear() === year).sort((a, b) => a.bought - b.bought);
  const sales = trades.filter(t => t.sold && t.sold.getFullYear() === year).sort((a, b) => a.sold - b.sold);
  const holding = trades.filter(t => t.bought && t.bought <= end && (!t.sold || t.sold > end));
  const sum = (arr, k) => arr.reduce((n, t) => n + (t[k] || 0), 0);
  const gains = sales.filter(t => t.gain > 0), losses = sales.filter(t => t.gain < 0);
  return {
    purchases, sales, holding,
    spent: sum(purchases, 'cost'),
    proceeds: sum(sales, 'proceeds'),
    costBasis: sum(sales, 'cost'),
    realised: sum(sales, 'gain'),
    totalGains: sum(gains, 'gain'),
    totalLosses: sum(losses, 'gain'),
    holdingCost: sum(holding, 'cost'),
  };
}

// Realised P&L per calendar month between two dates (inclusive), with empty months filled in
export function monthlyRealised(trades, from, to) {
  const months = [];
  const cur = new Date(from.getFullYear(), from.getMonth(), 1);
  const last = new Date(to.getFullYear(), to.getMonth(), 1);
  while (cur <= last) { months.push({ key: `${cur.getFullYear()}-${cur.getMonth()}`, date: new Date(cur), value: 0, count: 0 }); cur.setMonth(cur.getMonth() + 1); }
  const byKey = Object.fromEntries(months.map(m => [m.key, m]));
  trades.forEach(t => {
    if (!t.sold) return;
    const m = byKey[`${t.sold.getFullYear()}-${t.sold.getMonth()}`];
    if (m) { m.value += t.gain; m.count++; }
  });
  return months;
}

// Running total of realised P&L, one point per sale, starting from 0 the day before the first sale
export function cumulativeRealised(closed) {
  const sorted = [...closed].sort((a, b) => a.sold - b.sold);
  if (!sorted.length) return [];
  let total = 0;
  const pts = [{ date: new Date(sorted[0].sold.getTime() - DAY), value: 0, trade: null }];
  sorted.forEach(t => { total += t.gain; pts.push({ date: t.sold, value: total, trade: t }); });
  return pts;
}

// CSV with a header row; values quoted when they need it
export function toCSV(rows) {
  const cell = v => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return rows.map(r => r.map(cell).join(',')).join('\n');
}
export function downloadFile(name, text, type = 'text/csv') {
  const url = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` }));
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const isoDay = d => (d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` : '');
