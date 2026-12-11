// Finance → Capital: turning accounts and monthly balances into net worth per month.
// A balance is what the account held in that month. A month without a new balance keeps the one before it, and a
// closed account stops counting from the month it was closed. Loans and other debts count against the total
// (entered as what you owe, positive or negative both work). Accounts in another currency than the display
// currency are converted at that month's end-of-month rate; without a rate they're left out and listed.

export const KINDS = [
  ['cash', 'Cash'], ['savings', 'Savings'], ['investment', 'Investments'], ['pension', 'Pension'], ['crypto', 'Crypto'],
  ['property', 'Property'], ['other', 'Other asset'], ['loan', 'Loan'], ['debt', 'Other debt'],
];
export const KIND_LABEL = Object.fromEntries(KINDS);
export const isDebt = kind => kind === 'loan' || kind === 'debt';

export const monthKey = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
export const monthDate = k => new Date(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, 1);
export const thisMonth = () => monthKey(new Date());
export const prevMonth = k => monthKey(new Date(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 2, 1));
export const monthName = (k, long = false) => monthDate(k).toLocaleDateString('en-US', { month: long ? 'long' : 'short', year: 'numeric' });
export function monthsBetween(from, to) {
  const out = [];
  for (let d = monthDate(from), end = monthDate(to); d <= end; d = new Date(d.getFullYear(), d.getMonth() + 1, 1)) out.push(monthKey(d));
  return out;
}

// Money in the browser's own number style ("12 000 kr" in Sweden, "SEK 12,000" in the US)
export function fmtMoney(v, cur, { decimals = 0, signed = false } = {}) {
  if (v == null || !Number.isFinite(v)) return '—';
  return new Intl.NumberFormat(undefined, {
    style: 'currency', currency: cur, minimumFractionDigits: decimals, maximumFractionDigits: decimals,
    signDisplay: signed ? 'exceptZero' : 'auto',
  }).format(v);
}
export const fmtCompact = (v, cur) => new Intl.NumberFormat(undefined, { style: 'currency', currency: cur, notation: 'compact', maximumFractionDigits: 1 }).format(v);
// For an input field: plain, with no grouping, so it reads back the same
export const plainAmount = v => (v == null ? '' : String(Math.round(v * 100) / 100));

// Group the whole-number part in threes with spaces while typing ("1000000,5" -> "1 000 000,5"). Anything that
// isn't a plain number (two decimal marks, letters) is left exactly as typed; parseAmount still reads it.
export function groupDigits(input) {
  const s = String(input ?? '');
  const m = s.replace(/[\s\u00a0\u202f]/g, '').match(/^([-−]?)(\d*)([.,]\d*)?$/);
  if (!m) return s;
  return m[1] + m[2].replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + (m[3] || '');
}

// What someone typed: "12 000", "12,000.50", "12.000,50", "1 234,5 kr", "-500". null when empty, NaN when unreadable.
export function parseAmount(input) {
  let s = String(input ?? '').trim().replace(/[\s\u00a0\u202f'’_]/g, '').replace(/^[−–]/, '-').replace(/[^\d.,-]/g, '');
  if (!s) return String(input ?? '').trim() ? NaN : null;
  const comma = s.lastIndexOf(','), dot = s.lastIndexOf('.');
  if (comma > -1 && dot > -1) {
    // Both used: whichever comes last is the decimal mark, the other groups thousands
    const [dec, group] = comma > dot ? [',', '.'] : ['.', ','];
    s = s.split(group).join('').replace(dec, '.');
  } else if (comma > -1) {
    const parts = s.split(',');
    s = parts.length === 2 && parts[1].length <= 2 ? parts.join('.') : parts.join('');
  } else if (dot > -1) {
    const parts = s.split('.');
    if (parts.length > 2) s = parts.join('');
  }
  return /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

// Everything the Capital page and Home need, worked out from the /api/capital response. With `only` (a Set of
// account ids) the totals cover just those accounts, e.g. one group's.
export function buildCapital(data, { only = null } = {}) {
  const { balances: allBalances = [], displayCurrency: cur, rates = {} } = data || {};
  const accounts = only ? (data?.accounts || []).filter(a => only.has(a.id)) : (data?.accounts || []);
  const balances = only ? allBalances.filter(b => only.has(b.accountId)) : allBalances;
  const byAccount = new Map(accounts.map(a => [a.id, []]));
  for (const b of [...balances].sort((x, y) => x.month.localeCompare(y.month))) byAccount.get(b.accountId)?.push(b);
  const now = thisMonth();
  const first = balances.reduce((m, b) => (b.month < m ? b.month : m), now);
  const months = balances.length ? monthsBetween(first, now) : [];

  const convert = (amount, from, k) => {
    if (from === cur) return amount;
    const r = rates?.[k];
    return r && r[from] && r[cur] ? amount * (r[cur] / r[from]) : null;
  };
  // The balance an account had in month k: its latest entry up to k, or null (none yet, or closed by then)
  const balanceAt = (account, k) => {
    if (account.closedMonth && k >= account.closedMonth) return null;
    let found = null;
    for (const b of byAccount.get(account.id) || []) { if (b.month <= k) found = b; else break; }
    return found;
  };

  const points = months.map(k => {
    let assets = 0, debts = 0;
    const byKind = {}, perAccount = {}, missing = [];
    for (const a of accounts) {
      const b = balanceAt(a, k);
      if (!b) continue;
      const v = convert(b.amount, a.currency, k);
      if (v == null) { missing.push(a); continue; }
      const amount = isDebt(a.kind) ? Math.abs(v) : v;
      if (isDebt(a.kind)) debts += amount; else assets += amount;
      byKind[a.kind] = (byKind[a.kind] || 0) + amount;
      perAccount[a.id] = isDebt(a.kind) ? -amount : amount;   // what the account adds to the total
    }
    return { key: k, date: monthDate(k), total: assets - debts, assets, debts, byKind, perAccount, missing };
  });

  const enteredMonths = new Set(balances.map(b => b.month));
  return { cur, now, months, points, current: points[points.length - 1] || null, balanceAt, convert, enteredMonths, byAccount };
}
