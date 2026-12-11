import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import apiCache from './apiCache';
import { getToken } from './tokenStore';
import { flash } from './flash';
import Select from './Select';
import { IconMore } from './icons';
import { Panel, TermLoading, Busy, termCard, termBtn, termBtnGo, termBtnDanger, termInput, termLabel } from './term';
import { GAIN, LOSS, AXIS_TEXT, SURFACE, PAD, H, niceTicks, useWidth, barPath, monthLabels } from './chartKit';
import { ChartTooltip, YGrid } from './ChartParts';
import {
  KINDS, KIND_LABEL, isDebt, buildCapital, thisMonth, prevMonth, monthName, fmtMoney, fmtCompact, parseAmount, plainAmount, groupDigits,
} from './capitalStats';

// Finance → Asset management (called "Capital" internally: /api/capital, the capital_* tables): a private
// overview of what you own and owe. List your accounts, check in once a month with
// each balance, and see net worth over time, how it changed month by month, and what it's made of.
// Only you can see any of it; nothing here is shared with friends, the feed or staff.

const API = '/api/capital';
const authHeaders = () => ({ 'Content-Type': 'application/json', ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}) });
const KIND_GROUPS = [
  { label: 'Assets', options: KINDS.filter(([k]) => !isDebt(k)).map(([value, label]) => ({ value, label })) },
  { label: 'Debts', options: KINDS.filter(([k]) => isDebt(k)).map(([value, label]) => ({ value, label })) },
];
const RANGES = [['all', 'All time'], ['12m', 'Last 12 months'], ['ytd', 'This year']];

const fetchCapital = () => fetch(API, { headers: authHeaders(), cache: 'no-store' })
  .then(r => r.json().catch(() => ({})).then(d => ({ ok: r.ok, d })))
  .catch(() => ({ ok: false, d: {} }));

async function send(method, path, body) {
  const res = await fetch(path, { method, headers: authHeaders(), body: body ? JSON.stringify(body) : undefined });
  const d = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(d.error || 'Something went wrong. Please try again.');
  return d;
}

// ── Charts ──────────────────────────────────────────────────────────────────

// Net worth at the end of each month: a 2px line over a 10% wash, the latest value marked, crosshair on hover
function NetWorthChart({ points, prevTotal, cur }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const values = points.map(p => p.total);
  const ticks = niceTicks(Math.min(...values, 0), Math.max(...values, 0));
  const lo = ticks[0], hi = ticks[ticks.length - 1];
  const plotW = Math.max(0, width - PAD.left - PAD.right), plotH = H - PAD.top - PAD.bottom;
  const n = points.length;
  const x = i => PAD.left + (n > 1 ? (i / (n - 1)) * plotW : plotW / 2);
  const y = v => PAD.top + plotH - ((v - lo) / (hi - lo || 1)) * plotH;
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.total)}`).join(' ');
  const area = `${line} L${x(n - 1)},${y(0)} L${x(0)},${y(0)} Z`;
  const labels = monthLabels(points.map(p => p.date), plotW);
  const onMove = e => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = n > 1 ? Math.round(((e.clientX - r.left - PAD.left) / plotW) * (n - 1)) : 0;
    setHover(Math.max(0, Math.min(n - 1, i)));
  };
  const hp = hover != null ? points[hover] : null;
  const before = hover > 0 ? points[hover - 1].total : hover === 0 ? prevTotal : null;
  const last = points[n - 1];
  return (
    <div ref={ref} className="relative">
      {width > 0 && (
        <svg width={width} height={H} role="img" aria-label={`Net worth per month, now ${fmtMoney(last.total, cur)}`}>
          <YGrid ticks={ticks} y={y} width={width} label={t => fmtCompact(t, cur)} />
          {labels.map((l, i) => l && (
            <text key={i} x={x(i)} y={H - 8} textAnchor={n === 1 ? 'middle' : i === 0 ? 'start' : 'middle'} fontSize="10" fill={AXIS_TEXT} fontFamily="ui-monospace, monospace">{l}</text>
          ))}
          {n > 1 && <path d={area} fill={GAIN} opacity="0.1" />}
          {n > 1 && <path d={line} fill="none" stroke={GAIN} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />}
          <circle cx={x(n - 1)} cy={y(last.total)} r="4" fill={GAIN} stroke={SURFACE} strokeWidth="2" />
          {hp && (
            <g pointerEvents="none">
              <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + plotH} stroke="rgba(161,161,170,0.5)" strokeWidth="1" />
              <circle cx={x(hover)} cy={y(hp.total)} r="4" fill={GAIN} stroke={SURFACE} strokeWidth="2" />
            </g>
          )}
          <rect x={PAD.left} y={PAD.top} width={plotW} height={plotH} fill="transparent" onMouseMove={onMove} onMouseLeave={() => setHover(null)} />
        </svg>
      )}
      {hp && (
        <ChartTooltip x={x(hover)} y={y(hp.total)} width={width}>
          <p className="font-mono text-[10px] uppercase tracking-[0.15em] text-zinc-500">{monthName(hp.key, true)}</p>
          <p className="font-mono text-sm text-zinc-100">{fmtMoney(hp.total, cur)}</p>
          {before != null && <p className="font-mono text-[10px] text-zinc-400">{fmtMoney(hp.total - before, cur, { signed: true })} on the month before</p>}
        </ChartTooltip>
      )}
    </div>
  );
}

// Change in net worth per month: rises above the zero line, falls below it, so the sign never depends on colour
function ChangeChart({ months, cur }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const values = months.map(m => m.change);
  const ticks = niceTicks(Math.min(...values, 0), Math.max(...values, 0));
  const lo = ticks[0], hi = ticks[ticks.length - 1];
  const plotW = Math.max(0, width - PAD.left - PAD.right), plotH = H - PAD.top - PAD.bottom;
  const y = v => PAD.top + plotH - ((v - lo) / (hi - lo || 1)) * plotH;
  const band = months.length ? plotW / months.length : 0;
  const barW = Math.max(2, Math.min(24, band - 2));
  const labels = monthLabels(months.map(m => m.date), plotW);
  const h = hover != null ? months[hover] : null;
  return (
    <div ref={ref} className="relative">
      {width > 0 && (
        <svg width={width} height={H} role="img" aria-label="Change in net worth per month">
          <YGrid ticks={ticks} y={y} width={width} label={t => fmtCompact(t, cur)} />
          {months.map((m, i) => {
            const d = barPath(PAD.left + i * band + (band - barW) / 2, m.change, barW, y);
            return (
              <g key={m.key}>
                {d && <path d={d} fill={m.change >= 0 ? GAIN : LOSS} opacity={hover == null || hover === i ? 1 : 0.45} />}
                {labels[i] && <text x={PAD.left + i * band + band / 2} y={H - 8} textAnchor="middle" fontSize="10" fill={AXIS_TEXT} fontFamily="ui-monospace, monospace">{labels[i]}</text>}
                <rect x={PAD.left + i * band} y={PAD.top} width={band} height={plotH} fill="transparent" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />
              </g>
            );
          })}
        </svg>
      )}
      {h && (
        <ChartTooltip x={PAD.left + hover * band + band / 2} y={y(Math.max(h.change, 0))} width={width}>
          <p className="font-mono text-[10px] uppercase tracking-[0.15em] text-zinc-500">{monthName(h.key, true)}</p>
          <p className="font-mono text-sm text-zinc-100">{fmtMoney(h.change, cur, { signed: true })}</p>
          <p className="font-mono text-[10px] text-zinc-500">net worth {fmtMoney(h.total, cur)}</p>
        </ChartTooltip>
      )}
    </div>
  );
}

// ── Accounts ────────────────────────────────────────────────────────────────

const NEW_GROUP = '__new';
// Add or edit an account. Besides its details it has a balance field for one month (this month unless you pick
// another), so a value can be set or corrected here as well as in the monthly check-in. `history` is the account's
// saved balances, used to fill the field for the chosen month.
function AccountForm({ initial, currencies, groups, history = [], currencyLocked, onSave, onCancel, saveLabel }) {
  const [form, setForm] = useState({ groupId: '', ...initial });
  const [newGroup, setNewGroup] = useState('');
  const storedFor = m => history.find(b => b.month === m)?.amount ?? null;
  const [balMonth, setBalMonth] = useState(thisMonth());
  const [balValue, setBalValue] = useState(() => { const v = storedFor(thisMonth()); return v == null ? '' : groupDigits(plainAmount(v)); });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const submit = async e => {
    e.preventDefault();
    if (!form.name.trim()) { setError('Give the account a name.'); return; }
    if (form.groupId === NEW_GROUP && !newGroup.trim()) { setError('Give the new group a name.'); return; }
    const amount = parseAmount(balValue);
    if (Number.isNaN(amount)) { setError('Check the balance. Only numbers are allowed.'); return; }
    const before = storedFor(balMonth);
    setBusy(true); setError('');
    try {
      // A new group is created first, then the account is saved into it
      const groupId = form.groupId === NEW_GROUP ? (await send('POST', `${API}/groups`, { name: newGroup.trim() })).group.id : form.groupId || null;
      // balance: what to save for balMonth, or null when it's unchanged (an emptied field removes that month's value)
      const balance = amount === before ? null : { month: balMonth, amount };
      await onSave({ ...form, groupId, name: form.name.trim(), note: form.note.trim() }, balance);
    } catch (err) { setError(err.message); setBusy(false); }
  };
  const groupOptions = [{ value: '', label: 'No group' }, ...groups.map(g => ({ value: g.id, label: g.name })), { value: NEW_GROUP, label: '+ New group…' }];
  // Month + balance, side by side; sits next to Group (or under it while a new group is being named)
  const balanceFields = (
    <div className="grid grid-cols-[minmax(0,11rem)_minmax(0,1fr)] gap-3">
      <div>
        <label htmlFor="acc-bal-month" className={termLabel}>Balance for</label>
        <input id="acc-bal-month" type="month" value={balMonth} max={thisMonth()} min="2000-01" className={`${termInput} [color-scheme:dark]`}
          onChange={e => { const m = e.target.value; if (m && m <= thisMonth()) { setBalMonth(m); const v = storedFor(m); setBalValue(v == null ? '' : groupDigits(plainAmount(v))); } }} />
      </div>
      <div>
        <label htmlFor="acc-bal" className={termLabel}>{isDebt(form.kind) ? 'Owed' : 'Balance'}</label>
        <div className="relative">
          <AmountInput id="acc-bal" value={balValue} onChange={setBalValue}
            placeholder={(() => { const c = [...history].reverse().find(b => b.month < balMonth); return c ? `${fmtMoney(c.amount, form.currency, { decimals: 2 })} (${monthName(c.month)})` : 'No balance yet'; })()}
            className={`${termInput} pr-12 text-right font-mono`} />
          <span className="absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[10px] text-zinc-500 pointer-events-none">{form.currency}</span>
        </div>
      </div>
    </div>
  );
  return (
    <form onSubmit={submit} className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      <div>
        <label htmlFor="acc-name" className={termLabel}>Name</label>
        <input id="acc-name" value={form.name} maxLength={80} onChange={e => set('name', e.target.value)} placeholder="e.g. Savings account" className={termInput} autoFocus />
      </div>
      <div>
        <label htmlFor="acc-note" className={termLabel}>Note (optional)</label>
        <input id="acc-note" value={form.note} maxLength={200} onChange={e => set('note', e.target.value)} placeholder="e.g. Bank, account number ending" className={termInput} />
      </div>
      <div>
        <label htmlFor="acc-kind" className={termLabel}>Type</label>
        <Select id="acc-kind" value={form.kind} onChange={v => set('kind', v)} groups={KIND_GROUPS} />
      </div>
      <div>
        <label htmlFor="acc-cur" className={termLabel}>Currency</label>
        <Select id="acc-cur" value={form.currency} onChange={v => set('currency', v)} disabled={currencyLocked} options={currencies.map(c => ({ value: c, label: c }))} />
        {currencyLocked && <p className="mt-1 font-mono text-[10px] text-zinc-500">Fixed once balances are entered.</p>}
      </div>
      <div>
        <label htmlFor="acc-group" className={termLabel}>Group (optional)</label>
        <Select id="acc-group" value={form.groupId} onChange={v => set('groupId', v)} options={groupOptions} />
      </div>
      {form.groupId === NEW_GROUP ? (
        <>
          <div>
            <label htmlFor="acc-newgroup" className={termLabel}>New group name</label>
            <input id="acc-newgroup" value={newGroup} maxLength={60} onChange={e => setNewGroup(e.target.value)} placeholder="e.g. Montrose" className={termInput} autoFocus />
          </div>
          {balanceFields}
        </>
      ) : balanceFields}
      {isDebt(form.kind) && <p className="sm:col-span-2 text-xs text-zinc-500">Enter what you owe as the balance. It counts against your net worth.</p>}
      <div className="sm:col-span-2 flex flex-wrap items-center gap-2">
        <button type="submit" disabled={busy} className={`${termBtnGo} px-3 py-1.5`}>{busy ? <Busy label="Saving" /> : saveLabel}</button>
        {onCancel && <button type="button" onClick={onCancel} disabled={busy} className={`${termBtn} px-3 py-1.5`}>Cancel</button>}
        {error && <p role="alert" className="font-mono text-[11px] text-red-400">{error}</p>}
      </div>
    </form>
  );
}

// "More" button with a small menu of account actions. Hovering (or moving to) an option shows what it does in a
// note to the right of the menu, or to its left or under it when the window is too narrow. Rendered in a portal
// so the account panel doesn't clip it.
function MoreMenu({ label, items, disabled, busyLabel }) {
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState(null);   // the option under the mouse (or picked with the arrow keys)
  const [pos, setPos] = useState(null);
  const btnRef = useRef(null), menuRef = useRef(null), itemRefs = useRef([]);
  const NOTE_W = 240, MENU_W = 176, ITEM_H = 28;   // items are h-7 (28px), so the note lines up with the hovered one

  useLayoutEffect(() => {
    if (!open) return;
    // The menu lines up with the button's right edge, kept on screen. The note goes to the right of the menu when
    // the window has room for it, otherwise to its left, otherwise under it (kept on screen). Worked out again
    // whenever the window is resized, so the note moves as the window gets narrower or wider.
    const place = () => {
      const r = btnRef.current?.getBoundingClientRect();
      if (!r) return;
      const W = window.innerWidth, gap = 8;
      const up = window.innerHeight - r.bottom < 160 && r.top > window.innerHeight - r.bottom;
      const left = Math.min(Math.max(gap, r.right - MENU_W), W - MENU_W - gap);
      const side = left + MENU_W + gap + NOTE_W <= W - gap ? 'right' : left - gap - NOTE_W >= gap ? 'left' : 'below';
      const noteX = side === 'right' ? MENU_W + gap : side === 'left' ? -NOTE_W - gap
        : Math.min(Math.max(gap, left + MENU_W - NOTE_W), W - NOTE_W - gap) - left;
      setPos({ left, top: up ? undefined : r.bottom + 4, bottom: up ? window.innerHeight - r.top + 4 : undefined, noteBeside: side !== 'below', noteX });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open]);
  // Move focus into the menu once it's on screen (the menu itself, not an option, so nothing is highlighted and
  // no note shows until you point at an option), so the arrow keys and Escape work straight away
  const shown = open && !!pos;
  useEffect(() => { if (shown) menuRef.current?.focus(); }, [shown]);
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onDown = e => { if (!menuRef.current?.contains(e.target) && !btnRef.current?.contains(e.target)) close(); };
    const onEsc = e => { if (e.key === 'Escape') { close(); btnRef.current?.focus(); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onEsc);
    window.addEventListener('scroll', close, true);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onEsc); window.removeEventListener('scroll', close, true); };
  }, [open]);

  const onKey = e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = hover == null ? (e.key === 'ArrowDown' ? 0 : items.length - 1) : (hover + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      setHover(next); itemRefs.current[next]?.focus();
    } else if (e.key === 'Tab') setOpen(false);
  };
  const note = hover != null ? items[hover]?.info : null;

  return (
    <>
      <button ref={btnRef} onClick={() => { setHover(null); setOpen(o => !o); }} disabled={disabled} aria-haspopup="menu" aria-expanded={open} aria-label={label}
        title="More actions" className={`${termBtn} px-1.5 ${open ? 'border-zinc-600 text-white' : ''}`}>
        {busyLabel ? <Busy label={busyLabel} /> : <IconMore size={16} />}
      </button>
      {open && pos && createPortal(
        <div ref={menuRef} tabIndex={-1} onKeyDown={onKey} className="fixed z-[100] outline-none" style={{ left: pos.left, top: pos.top, bottom: pos.bottom }}>
          <div role="menu" aria-label={label} className="relative py-1 rounded-lg border border-zinc-800 bg-zinc-950 shadow-xl shadow-black/50" style={{ width: MENU_W }}>
            {items.map((it, i) => (
              <button key={it.label} ref={el => { itemRefs.current[i] = el; }} role="menuitem"
                onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(h => (h === i ? null : h))}
                onClick={() => { setOpen(false); it.onSelect(); }}
                className={`w-full h-7 text-left px-3 font-mono text-xs outline-none transition ${hover === i ? 'bg-zinc-900' : ''} ${it.danger ? 'text-red-300 hover:text-red-200' : 'text-zinc-300 hover:text-white'}`}>
                {it.label}
              </button>
            ))}
            {note && (
              <p role="note" className={`absolute rounded-md border border-zinc-800 bg-zinc-950/95 px-3 py-2 text-[11px] leading-relaxed text-zinc-300 shadow-xl shadow-black/50 ${pos.noteBeside ? '' : 'top-full mt-1.5'}`}
                style={{ width: NOTE_W, left: pos.noteX, top: pos.noteBeside ? hover * ITEM_H : undefined }}>
                {note}
              </p>
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

function AccountRow({ account, cap, currencies, groups, onChanged }) {
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const closed = !!account.closedMonth;
  const history = cap.byAccount.get(account.id) || [];
  const latest = history[history.length - 1] || null;
  const debt = isDebt(account.kind);
  const converted = latest && account.currency !== cap.cur ? cap.convert(latest.amount, account.currency, cap.now) : null;

  const act = async (what, fn) => {
    setBusy(what); setError('');
    try { await fn(); await onChanged(); } catch (e) { setError(e.message); }
    setBusy(''); setConfirm(false);
  };
  const save = async (form, balance) => {
    const { name, note, kind, currency, groupId } = form;
    await send('PATCH', `${API}/accounts/${account.id}`, { name, note, kind, currency, groupId });
    if (balance) await send('PUT', `${API}/balances`, { month: balance.month, entries: [{ accountId: account.id, amount: balance.amount }] });
    await onChanged();
    setEditing(false);
  };

  return (
    <li className="px-4 py-3">
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <span className="flex-1 min-w-0">
          <span className="block text-sm text-zinc-100 truncate" title={account.name}>{account.name}</span>
          <span className="block font-mono text-[10px] text-zinc-500 truncate">
            {KIND_LABEL[account.kind]} · {account.currency}{closed ? ` · closed ${monthName(account.closedMonth)}` : ''}{account.note ? ` · ${account.note}` : ''}
          </span>
        </span>
        <span className="sm:text-right shrink-0">
          <span className={`block font-mono text-sm ${closed ? 'text-zinc-500' : debt ? 'text-red-300' : 'text-zinc-100'}`}>
            {!latest ? 'No balance yet' : debt ? `−${fmtMoney(Math.abs(latest.amount), account.currency, { decimals: 2 })}` : fmtMoney(latest.amount, account.currency, { decimals: 2 })}
          </span>
          <span className="block font-mono text-[10px] text-zinc-500">
            {latest ? `${monthName(latest.month)}${converted != null ? ` · ≈ ${fmtMoney(debt ? -Math.abs(converted) : converted, cap.cur)}` : ''}` : 'Add one with Check in'}
          </span>
        </span>
        <span className="flex flex-wrap gap-1.5 shrink-0">
          {confirm
            ? <><button onClick={() => act('delete', () => send('DELETE', `${API}/accounts/${account.id}`))} disabled={!!busy} className={termBtnDanger}>{busy === 'delete' ? <Busy label="Deleting" className="text-red-300" /> : 'Delete account'}</button>
                <button onClick={() => setConfirm(false)} disabled={!!busy} className={termBtn}>Keep</button></>
            : <MoreMenu label={`More actions for ${account.name}`} disabled={!!busy}
                busyLabel={busy === 'close' ? 'Closing' : busy === 'reopen' ? 'Reopening' : null}
                items={[
                  { label: editing ? 'Close editor' : 'Edit account', info: 'Change the name, type, currency or group, or set a balance for any month.',
                    onSelect: () => { setEditing(e => !e); setError(''); } },
                  closed
                    ? { label: 'Reopen account', info: 'Counts the account again, as if it had never been closed. Months since it was closed use its last balance until you check in a new one.',
                        onSelect: () => act('reopen', () => send('PATCH', `${API}/accounts/${account.id}`, { closedMonth: null })) }
                    : { label: 'Close account', info: 'Stops counting the account from this month on. Its past balances stay in your net worth history, and you can reopen it later.',
                        onSelect: () => act('close', () => send('PATCH', `${API}/accounts/${account.id}`, { closedMonth: thisMonth() })) },
                  { label: 'Delete account', danger: true, info: 'Removes the account and every balance it has, also from past months, so your net worth history changes. This can\'t be undone.',
                    onSelect: () => setConfirm(true) },
                ]} />}
        </span>
      </div>
      {confirm && <p className="mt-2 font-mono text-[11px] text-zinc-400">Deleting removes the account and all its balances, also from past months in the chart. To keep the history, close it instead.</p>}
      {editing && (
        <div className="mt-3">
          <AccountForm initial={{ name: account.name, note: account.note, kind: account.kind, currency: account.currency, groupId: account.groupId || '' }} currencies={currencies} groups={groups}
            history={history} currencyLocked={history.length > 0} onSave={save} onCancel={() => setEditing(false)} saveLabel="Save changes" />
        </div>
      )}
      {error && <p role="alert" className="mt-2 font-mono text-[11px] text-red-400">{error}</p>}
    </li>
  );
}

// ── Check-in ────────────────────────────────────────────────────────────────

// Amount field that groups digits as you type (1000000 -> 1 000 000) and keeps the cursor next to the same digit.
// Backspace/Delete next to a grouping space removes the digit beyond it, so the space never gets in the way.
const nonSpaces = s => s.replace(/ /g, '').length;
function AmountInput({ value, onChange, ...rest }) {
  const update = (el, raw, caretRaw) => {
    const keep = nonSpaces(raw.slice(0, caretRaw));
    const next = groupDigits(raw);
    onChange(next);
    requestAnimationFrame(() => {
      let i = 0, n = 0;
      while (i < next.length && n < keep) { if (next[i] !== ' ') n++; i++; }
      if (document.activeElement === el) el.setSelectionRange(i, i);
    });
  };
  const onKeyDown = e => {
    const el = e.currentTarget, { selectionStart: a, selectionEnd: b, value: v } = el;
    if (a !== b) return;
    if (e.key === 'Backspace' && v[a - 1] === ' ' && a > 1) { e.preventDefault(); update(el, v.slice(0, a - 2) + v.slice(a), a - 2); }
    else if (e.key === 'Delete' && v[a] === ' ' && a + 1 < v.length) { e.preventDefault(); update(el, v.slice(0, a + 1) + v.slice(a + 2), a + 1); }
  };
  return <input {...rest} inputMode="decimal" autoComplete="off" value={value} onKeyDown={onKeyDown}
    onChange={e => {
      // Only digits, decimal marks, a minus and spaces get in; anything else (letters, symbols) is dropped
      const raw = e.target.value, at = e.target.selectionStart ?? raw.length;
      const clean = s => s.replace(/[^\d.,\s\-−]/g, '');
      update(e.target, clean(raw), clean(raw.slice(0, at)).length);
    }} />;
}

// One field per open account for the chosen month. An empty field keeps the balance from before (shown as the
// placeholder); clearing a value entered for this month removes it.
function CheckIn({ data, cap, onSaved, onClose }) {
  const [month, setMonth] = useState(thisMonth());
  const open = data.accounts.filter(a => !a.closedMonth || a.closedMonth > month);
  const entered = useCallback(m => Object.fromEntries(data.balances.filter(b => b.month === m).map(b => [b.accountId, groupDigits(plainAmount(b.amount))])), [data.balances]);
  const [values, setValues] = useState(() => entered(thisMonth()));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const stored = entered(month);
  const parsed = Object.fromEntries(open.map(a => [a.id, parseAmount(values[a.id])]));
  const bad = open.filter(a => Number.isNaN(parsed[a.id]));
  const changes = open.filter(a => {
    const before = stored[a.id] === undefined ? null : parseAmount(stored[a.id]);
    return !Number.isNaN(parsed[a.id]) && parsed[a.id] !== before;
  });

  const save = async e => {
    e.preventDefault();
    if (bad.length) { setError(`Check the amount for ${bad[0].name}.`); return; }
    if (!changes.length) { onClose(); return; }
    setBusy(true); setError('');
    try {
      await send('PUT', `${API}/balances`, { month, entries: changes.map(a => ({ accountId: a.id, amount: parsed[a.id] })) });
      await onSaved();
      flash(`✓ Balances saved for ${monthName(month)}`);
      onClose();
    } catch (err) { setError(err.message); setBusy(false); }
  };

  return (
    <Panel title="Check in" right={<button onClick={onClose} className="font-mono text-zinc-400 hover:text-white transition normal-case tracking-normal">Close</button>}>
      <form onSubmit={save} className="flex flex-col gap-4">
        <div className="flex flex-col sm:flex-row sm:items-end gap-3">
          <div>
            <label htmlFor="ci-month" className={termLabel}>Month</label>
            <input id="ci-month" type="month" value={month} max={thisMonth()} min="2000-01" onChange={e => { const m = e.target.value; if (m && m <= thisMonth()) { setMonth(m); setValues(entered(m)); setError(''); } }} className={`${termInput} sm:w-48 [color-scheme:dark]`} />
          </div>
          <p className="text-xs text-zinc-500 sm:pb-2">Type each balance as it stands. Leave a field empty to keep the one from before.</p>
        </div>
        {open.length === 0 ? <p className="text-sm text-zinc-500">No open accounts in {monthName(month)}.</p> : (
          <ul className="divide-y divide-zinc-800/70 border-y border-zinc-800/70">
            {open.map(a => {
              const carried = cap.balanceAt(a, prevMonth(month));
              const invalid = Number.isNaN(parsed[a.id]);
              return (
                <li key={a.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center gap-2">
                  <label htmlFor={`ci-${a.id}`} className="flex-1 min-w-0">
                    <span className="block text-sm text-zinc-200 truncate">{a.name}</span>
                    <span className="block font-mono text-[10px] text-zinc-500">{KIND_LABEL[a.kind]}{isDebt(a.kind) ? ' · what you owe' : ''}</span>
                  </label>
                  <div className="relative sm:w-60">
                    <AmountInput id={`ci-${a.id}`} value={values[a.id] ?? ''}
                      onChange={next => setValues(v => ({ ...v, [a.id]: next }))}
                      placeholder={carried ? `${fmtMoney(carried.amount, a.currency, { decimals: 2 })} (${monthName(carried.month)})` : 'No balance yet'}
                      aria-invalid={invalid || undefined}
                      className={`${termInput} pr-12 text-right font-mono ${invalid ? 'border-red-500/60' : ''}`} />
                    <span className="absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[10px] text-zinc-500 pointer-events-none">{a.currency}</span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" disabled={busy || !open.length} className={`${termBtnGo} px-3 py-1.5`}>
            {busy ? <Busy label="Saving" /> : changes.length ? `Save ${changes.length} ${changes.length === 1 ? 'balance' : 'balances'}` : 'Save'}
          </button>
          <button type="button" onClick={onClose} disabled={busy} className={`${termBtn} px-3 py-1.5`}>Cancel</button>
          {error && <p role="alert" className="font-mono text-[11px] text-red-400">{error}</p>}
        </div>
      </form>
    </Panel>
  );
}

// ── Page ────────────────────────────────────────────────────────────────────

// A card floating over the page (add account, new group): dims the page behind it and closes on Escape, a click
// outside it, or the X. Dropdowns and menus inside it open above it (they sit at z-100).
function Dialog({ title, onClose, narrow = false, children }) {
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-[90] flex items-start sm:items-center justify-center overflow-y-auto bg-black/60 backdrop-blur-[2px] p-4"
      onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label={title} className={`w-full ${narrow ? 'max-w-md' : 'max-w-3xl'} my-8 text-white`}>
        <Panel title={title} right={
          <button onClick={onClose} aria-label="Close" className="text-zinc-500 hover:text-white transition">
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><path d="M3 3l6 6M9 3l-6 6" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
          </button>}>
          {children}
        </Panel>
      </div>
    </div>,
    document.body,
  );
}

// Horizontal bars for what a total is made of: one row per type, group or account. Negative rows (debts) are
// red and shown with a minus; the percentage is each positive row's share of everything positive.
function Breakdown({ title, rows, cur, right }) {
  const shownRows = rows.filter(r => r.v !== 0);
  const max = Math.max(...shownRows.map(r => Math.abs(r.v)), 1);
  const positive = shownRows.reduce((n, r) => n + Math.max(0, r.v), 0);
  const grid = 'grid grid-cols-[6.5rem_1fr_auto] sm:grid-cols-[10rem_1fr_9rem_3.5rem] items-center gap-3';
  return (
    <Panel title={title} right={right}>
      {!shownRows.length ? <p className="text-sm text-zinc-500">Nothing yet.</p> : (
        <ul className="flex flex-col gap-2.5">
          {shownRows.map(r => {
            const neg = r.v < 0;
            return (
              <li key={r.key} className={grid}>
                <span className="text-sm text-zinc-300 truncate" title={r.label}>{r.label}</span>
                <span className="h-1.5 rounded-full bg-zinc-800/80 overflow-hidden">
                  <span className={`block h-full rounded-full ${neg ? 'bg-red-400/70' : 'bg-emerald-500'}`} style={{ width: `${(Math.abs(r.v) / max) * 100}%` }} />
                </span>
                <span className={`font-mono text-xs text-right ${neg ? 'text-red-300' : 'text-zinc-200'}`}>{neg ? '−' : ''}{fmtMoney(Math.abs(r.v), cur)}</span>
                <span className="hidden sm:block font-mono text-[10px] text-zinc-500 text-right">{!neg && positive > 0 ? `${Math.round((r.v / positive) * 100)}%` : ''}</span>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

// Section header for one group in the accounts list: its name, what it adds up to, and rename/delete
function GroupHeader({ group, total, count, cur, onChanged, onView, collapsed, onToggle }) {
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(group?.name || '');
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const run = async (what, fn) => {
    setBusy(what); setError('');
    try { await fn(); await onChanged(); setRenaming(false); setConfirm(false); } catch (e) { setError(e.message); }
    setBusy('');
  };
  return (
    // The whole header row shows or hides the group's accounts (like the rows in the trade registry); the
    // buttons inside it stop their clicks from reaching the row
    <div onClick={renaming ? undefined : onToggle}
      className={`px-4 py-2.5 transition ${collapsed ? '' : 'border-b border-zinc-800/70'} ${renaming ? 'bg-zinc-900/40' : 'bg-zinc-900/40 hover:bg-zinc-900/80 cursor-pointer select-none'}`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {renaming ? (
          <form className="flex items-center gap-1.5" onClick={e => e.stopPropagation()} onSubmit={e => { e.preventDefault(); run('rename', () => send('PATCH', `${API}/groups/${group.id}`, { name })); }}>
            <input value={name} maxLength={60} onChange={e => setName(e.target.value)} aria-label="Group name" autoFocus
              onKeyDown={e => { if (e.key === 'Escape') { setRenaming(false); setName(group.name); } }}
              className="w-48 px-2 py-1 rounded-md border border-zinc-700 bg-zinc-900 font-mono text-xs text-white outline-none focus:border-emerald-500/40" />
            <button type="submit" disabled={!!busy} className={termBtnGo}>{busy === 'rename' ? <Busy label="Saving" /> : 'Save'}</button>
            <button type="button" onClick={() => { setRenaming(false); setName(group.name); }} className={termBtn}>Cancel</button>
          </form>
        ) : (
          <span className="flex items-baseline gap-2 min-w-0">
            <button onClick={e => { e.stopPropagation(); onToggle(); }} aria-expanded={!collapsed} aria-label={`${collapsed ? 'Show' : 'Hide'} the accounts in ${group ? group.name : 'No group'}`}
              className="self-center -ml-1 p-0.5 rounded text-zinc-500 hover:text-white transition">
              <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true" className={`transition-transform ${collapsed ? '-rotate-90' : ''}`}>
                <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
            <span className={`font-mono text-[11px] uppercase tracking-[0.15em] truncate ${group ? 'text-zinc-200' : 'text-zinc-400'}`}>{group ? group.name : 'No group'}</span>
            <span className="font-mono text-[10px] text-zinc-500 shrink-0">{count} {count === 1 ? 'account' : 'accounts'}</span>
          </span>
        )}
        <span className="ml-auto flex items-center gap-3">
          <span className={`font-mono text-xs ${total < 0 ? 'text-red-300' : 'text-zinc-200'}`}>{fmtMoney(total, cur)}</span>
          {group && !renaming && <span className="flex items-center gap-1.5" onClick={e => e.stopPropagation()}>{confirm
            ? <><button onClick={() => run('delete', () => send('DELETE', `${API}/groups/${group.id}`))} disabled={!!busy} className={termBtnDanger}>{busy === 'delete' ? <Busy label="Deleting" className="text-red-300" /> : 'Delete group'}</button>
                <button onClick={() => setConfirm(false)} disabled={!!busy} className={termBtn}>Keep</button></>
            : <MoreMenu label={`More actions for group ${group.name}`} disabled={!!busy} items={[
                ...(onView ? [{ label: 'Show only this group', info: 'Switches the page to this group: its value, graph, breakdown and accounts.', onSelect: onView }] : []),
                { label: 'Rename group', info: 'Changes the group\'s name. Its accounts and their history stay as they are.', onSelect: () => { setName(group.name); setRenaming(true); } },
                { label: 'Delete group', danger: true, info: 'Removes the group only. Its accounts and all their balances stay, and move to No group.', onSelect: () => setConfirm(true) },
              ]} />}</span>}
        </span>
      </div>
      {confirm && <p className="mt-1.5 font-mono text-[11px] text-zinc-400">Delete the group "{group.name}"? Its accounts stay, with their history, under No group.</p>}
      {error && <p role="alert" className="mt-1.5 font-mono text-[11px] text-red-400">{error}</p>}
    </div>
  );
}

// A change figure in the graph card: signed amount (green up, red down), an optional percentage and what it's
// measured against
function Change({ label, value, cur, sub, pct = null }) {
  const tone = value > 0 ? 'text-emerald-400' : value < 0 ? 'text-red-400' : 'text-zinc-100';
  return (
    <div className="min-w-0">
      <p className="font-mono text-[10px] uppercase tracking-[0.15em] text-zinc-500 mb-1 truncate">{label}</p>
      <p className={`font-mono text-lg truncate ${tone}`}>
        {value == null ? '—' : fmtMoney(value, cur, { signed: true })}
        {value != null && pct != null && Number.isFinite(pct) && <span className="ml-2 text-xs text-zinc-400">{pct > 0 ? '+' : ''}{pct.toFixed(1)}%</span>}
      </p>
      <p className="font-mono text-[10px] text-zinc-500 mt-0.5 truncate">{sub}</p>
    </div>
  );
}

// The group shown on the page is remembered in this browser (a group that isn't yours or no longer exists
// falls back to all accounts)
const VIEW_KEY = 'capital-view';
const readView = () => { try { return localStorage.getItem(VIEW_KEY) || 'all'; } catch { return 'all'; } };
const saveView = v => { try { localStorage.setItem(VIEW_KEY, v); } catch { /* storage unavailable */ } };
// Collapsed group sections (group ids, or 'none' for accounts without a group), also remembered in this browser
const COLLAPSED_KEY = 'capital-collapsed';
const readCollapsed = () => { try { return new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY) || '[]')); } catch { return new Set(); } };

export default function FinanceCapital() {
  const [data, setData] = useState(() => apiCache.get(API));
  const [loadError, setLoadError] = useState('');
  const [params, setParams] = useSearchParams();
  const [checkIn, setCheckIn] = useState(() => params.get('checkin') === '1');
  const [adding, setAdding] = useState(false);
  const [chart, setChart] = useState('worth');
  const [range, setRange] = useState('all');
  const [savingCur, setSavingCur] = useState(false);
  const [showClosed, setShowClosed] = useState(false);
  const [viewPref, setViewPref] = useState(readView);
  const [split, setSplit] = useState('type');            // breakdown in the all-accounts view: by type or by group
  const [newGroup, setNewGroup] = useState(null);       // name being typed for a new group, or null when closed
  const [groupBusy, setGroupBusy] = useState(false);
  const [groupError, setGroupError] = useState('');
  const [collapsed, setCollapsed] = useState(readCollapsed);
  const toggleSection = key => setCollapsed(prev => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key); else next.add(key);
    try { localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next])); } catch { /* storage unavailable */ }
    return next;
  });

  const apply = useCallback(({ ok, d }) => {
    if (ok) { apiCache.set(API, d); setData(d); setLoadError(''); } else setLoadError(d.error || 'Could not load Asset management.');
  }, []);
  const load = useCallback(() => fetchCapital().then(apply), [apply]);
  useEffect(() => { fetchCapital().then(apply); }, [apply]);
  // ?checkin=1 (from Home) opens the check-in; drop it from the address afterwards
  useEffect(() => { if (params.has('checkin')) setParams({}, { replace: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const groups = useMemo(() => data?.groups || [], [data]);
  // A remembered group that no longer exists falls back to all accounts
  const view = viewPref !== 'all' && groups.some(g => g.id === viewPref) ? viewPref : 'all';
  const setView = v => { setViewPref(v); saveView(v); };
  const viewGroup = groups.find(g => g.id === view) || null;
  const cap = useMemo(() => (data ? buildCapital(data) : null), [data]);
  const capView = useMemo(() => {
    if (!data || !viewGroup) return cap;
    return buildCapital(data, { only: new Set(data.accounts.filter(a => a.groupId === viewGroup.id).map(a => a.id)) });
  }, [data, viewGroup, cap]);

  if (loadError && !data) return <Panel title="Asset management"><p className="text-sm text-red-300">{loadError}</p></Panel>;
  if (!data || !cap) return <Panel title="Asset management" flush><TermLoading label="Loading your accounts" className="py-12" /></Panel>;

  const cur = cap.cur;
  const currencies = data.currencies || [cur];
  const inView = a => !viewGroup || a.groupId === viewGroup.id;
  const openAccounts = data.accounts.filter(a => !a.closedMonth && inView(a));
  const closedAccounts = data.accounts.filter(a => a.closedMonth && inView(a));

  const addAccount = async (form, balance) => {
    const { account } = await send('POST', `${API}/accounts`, form);
    // The account exists now; if its first balance fails, close the form anyway (retrying would add it twice)
    let balanceError = null;
    if (balance && balance.amount != null) {
      try { await send('PUT', `${API}/balances`, { month: balance.month, entries: [{ accountId: account.id, amount: balance.amount }] }); }
      catch (e) { balanceError = e.message; }
    }
    await load();
    setAdding(false);
    flash(balanceError ? `Account added, but its balance wasn't saved: ${balanceError}` : '✓ Account added', balanceError ? 6000 : 3000);
  };
  const changeCurrency = async c => {
    setSavingCur(true);
    try { await send('PUT', `${API}/settings`, { displayCurrency: c }); await load(); } catch (e) { flash(e.message); }
    setSavingCur(false);
  };
  const createGroup = async e => {
    e.preventDefault();
    setGroupBusy(true); setGroupError('');
    try { await send('POST', `${API}/groups`, { name: newGroup }); await load(); setNewGroup(null); flash('✓ Group created. Add accounts to it with Edit.'); }
    catch (err) { setGroupError(err.message); }
    setGroupBusy(false);
  };

  const newAccountForm = (
    <AccountForm initial={{ name: '', note: '', kind: 'savings', currency: cur, groupId: '' }} currencies={currencies} groups={groups}
      onSave={addAccount} onCancel={data.accounts.length ? () => setAdding(false) : null} saveLabel="Add account" />
  );

  // First visit: explain, and go straight to adding an account
  if (!data.accounts.length) {
    return (
      <div className="flex flex-col gap-4">
        <Panel title="Asset management">
          <div className="flex flex-col gap-2 text-sm text-zinc-400 max-w-2xl">
            <p className="text-zinc-200">See everything you own and owe in one place, and how it changes over time.</p>
            <p>Add your accounts: bank, savings, investments, pension, crypto, property, and loans. Then check in once a month with each balance. Accounts can be in different currencies; totals are converted at each month's exchange rate. Put accounts in groups (for example everything at one broker) to see each group on its own.</p>
            <p className="font-mono text-[11px] text-zinc-500">Only you can see this. It isn't shared with friends, the feed or staff.</p>
          </div>
        </Panel>
        <Panel title="Add your first account">{newAccountForm}</Panel>
      </div>
    );
  }

  const { points, current } = capView;
  const missingNow = current?.missing || [];
  const checkedThisMonth = data.balances.some(b => b.month === cap.now);
  const subject = viewGroup ? viewGroup.name : 'Net worth';

  // Changes: this month against last month's end, this year against last December (or the first month there is)
  const totalAt = k => points.find(p => p.key === k)?.total ?? null;
  const monthChange = current && totalAt(prevMonth(cap.now)) != null ? current.total - totalAt(prevMonth(cap.now)) : null;

  // Chart range
  const year = String(new Date().getFullYear());
  const startIdx = range === '12m' ? Math.max(0, points.length - 12) : range === 'ytd' ? Math.max(0, points.findIndex(p => p.key.startsWith(year))) : 0;
  const shown = points.slice(startIdx);
  const prevTotal = startIdx > 0 ? points[startIdx - 1].total : null;
  const changes = shown.map((p, i) => ({ ...p, change: p.total - (i > 0 ? shown[i - 1].total : prevTotal ?? p.total) }));

  // Change over the chosen range: against the month just before it (so "This year" counts from the end of last
  // December), or against its first month when there's nothing before it
  const RANGE_LABEL = { all: 'All time', '12m': 'Last 12 months', ytd: 'This year' };
  const lastShown = shown[shown.length - 1];
  const rangeBase = prevTotal != null
    ? { v: prevTotal, sub: range === 'ytd' ? 'since new year' : `since end of ${monthName(points[startIdx - 1].key)}` }
    : shown.length > 1 ? { v: shown[0].total, sub: `since ${monthName(shown[0].key)}` } : null;
  const rangeChange = rangeBase && lastShown ? lastShown.total - rangeBase.v : null;
  const rangePct = rangeBase && rangeBase.v !== 0 ? (rangeChange / Math.abs(rangeBase.v)) * 100 : null;
  // Month-by-month figures for the change view (the first month only counts when there's a month before it)
  const realChanges = prevTotal != null ? changes : changes.slice(1);
  const avgChange = realChanges.length ? realChanges.reduce((n, m) => n + m.change, 0) / realChanges.length : null;
  const bestMonth = realChanges.length ? realChanges.reduce((b, m) => (m.change > b.change ? m : b)) : null;

  // What each group (and the accounts outside any group) adds up to this month
  const perAccount = cap.current?.perAccount || {};
  const sumOf = accs => accs.reduce((n, a) => n + (perAccount[a.id] || 0), 0);
  const ungrouped = data.accounts.filter(a => !a.groupId);

  // Breakdown rows: a group's accounts when viewing a group; otherwise by type or by group
  let breakdown;
  if (viewGroup) {
    breakdown = { title: `What ${viewGroup.name} is made of`, rows: data.accounts.filter(a => a.groupId === viewGroup.id).map(a => ({ key: a.id, label: a.name, v: current?.perAccount[a.id] || 0 })) };
  } else if (split === 'group' && groups.length) {
    breakdown = { title: "What it's made of", rows: [...groups.map(g => ({ key: g.id, label: g.name, v: sumOf(data.accounts.filter(a => a.groupId === g.id)) })), { key: 'none', label: 'No group', v: sumOf(ungrouped) }] };
  } else {
    breakdown = { title: "What it's made of", rows: KINDS.map(([k, label]) => ({ key: k, label, v: (current?.byKind[k] || 0) * (isDebt(k) ? -1 : 1) })) };
  }

  // Accounts list: one section per group (all-accounts view), or just the group being viewed
  const sections = viewGroup
    ? [{ key: viewGroup.id, group: viewGroup, accounts: openAccounts }]
    : groups.length
      ? [...groups.map(g => ({ key: g.id, group: g, accounts: openAccounts.filter(a => a.groupId === g.id) })),
         ...(openAccounts.some(a => !a.groupId) ? [{ key: 'none', group: null, accounts: openAccounts.filter(a => !a.groupId) }] : [])]
      : [{ key: 'all', group: null, accounts: openAccounts, plain: true }];
  const viewOptions = [{ value: 'all', label: 'All accounts' }, ...groups.map(g => ({ value: g.id, label: g.name }))];
  const row = a => <AccountRow key={a.id} account={a} cap={cap} currencies={currencies} groups={groups} onChanged={load} />;

  return (
    <div className="flex flex-col gap-4">
      {/* Actions */}
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={() => { setCheckIn(c => !c); setAdding(false); setNewGroup(null); }} aria-pressed={checkIn} className={`${checkIn ? termBtn : termBtnGo} px-3 py-1.5`}>Check in</button>
        <button onClick={() => { setAdding(a => !a); setCheckIn(false); setNewGroup(null); }} aria-pressed={adding} className={`${termBtn} px-3 py-1.5`}>+ Add account</button>
        <button onClick={() => { setNewGroup(g => (g === null ? '' : null)); setGroupError(''); setAdding(false); setCheckIn(false); }} aria-pressed={newGroup !== null} className={`${termBtn} px-3 py-1.5`}>+ New group</button>
        <div className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-2 font-mono text-[10px] uppercase tracking-[0.15em] text-zinc-500">
          {groups.length > 0 && (
            <span className="flex items-center gap-2">
              View
              <Select value={view} onChange={setView} aria-label="Show all accounts or one group" options={viewOptions}
                triggerClassName="rounded-md border border-zinc-800 bg-zinc-900/70 px-2 py-1 font-mono text-[11px] text-zinc-200 normal-case tracking-normal outline-none focus:border-emerald-500/40 min-w-[8.5rem] max-w-[14rem]" />
            </span>
          )}
          <span className="flex items-center gap-2">
            Totals in
            <Select value={cur} onChange={changeCurrency} disabled={savingCur} aria-label="Currency for totals" options={currencies.map(c => ({ value: c, label: c }))}
              triggerClassName="rounded-md border border-zinc-800 bg-zinc-900/70 px-2 py-1 font-mono text-[11px] text-zinc-200 normal-case tracking-normal outline-none focus:border-emerald-500/40 w-[4.5rem]" />
            {savingCur && <Busy label="" />}
          </span>
        </div>
      </div>

      {checkIn && <CheckIn data={data} cap={cap} onSaved={load} onClose={() => setCheckIn(false)} />}
      {adding && <Dialog title="Add account" onClose={() => setAdding(false)}>{newAccountForm}</Dialog>}
      {newGroup !== null && (
        <Dialog title="New group" onClose={() => setNewGroup(null)} narrow>
          <form onSubmit={createGroup} className="flex flex-wrap items-center gap-2">
            <input value={newGroup} maxLength={60} onChange={e => setNewGroup(e.target.value)} placeholder="Group name, e.g. Montrose" aria-label="New group name" autoFocus
              className={`${termInput} flex-1 min-w-[12rem]`} />
            <button type="submit" disabled={groupBusy || !newGroup.trim()} className={`${termBtnGo} px-3 py-1.5`}>{groupBusy ? <Busy label="Creating" /> : 'Create group'}</button>
            <button type="button" onClick={() => setNewGroup(null)} className={`${termBtn} px-3 py-1.5`}>Cancel</button>
            {groupError && <p role="alert" className="w-full font-mono text-[11px] text-red-400">{groupError}</p>}
          </form>
          <p className="mt-2 text-xs text-zinc-500">Group accounts that belong together, for example everything at one broker. Move accounts into it with Edit.</p>
        </Dialog>
      )}

      {!checkIn && !checkedThisMonth && data.accounts.some(a => !a.closedMonth) && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/25 bg-emerald-500/5 px-4 py-2.5">
          <p className="text-sm text-zinc-300">No check-in for {monthName(cap.now, true)} yet. The figures below use your latest balances.</p>
          <button onClick={() => { setCheckIn(true); setAdding(false); }} className={termBtnGo}>Check in now</button>
        </div>
      )}
      {missingNow.length > 0 && (
        <p role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-2.5 text-sm text-amber-200">
          {data.ratesError || 'No exchange rate is available for some accounts yet.'} Left out: {missingNow.map(a => a.name).join(', ')}.
        </p>
      )}
      {viewGroup && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800/80 bg-zinc-900/40 px-4 py-2">
          <p className="text-sm text-zinc-300">Showing the group <span className="text-white">{viewGroup.name}</span> only.</p>
          <button onClick={() => setView('all')} className={termBtn}>Show all accounts</button>
        </div>
      )}

      {/* Headline: what it's worth now, and what that's made of */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-lg border border-zinc-800/80 bg-zinc-900/60 px-4 py-3 min-w-0">
          <p className="font-mono text-[10px] uppercase tracking-[0.15em] text-zinc-500 mb-1 truncate">{viewGroup ? `${viewGroup.name} · value` : 'Net worth'}</p>
          <p className="font-mono text-3xl text-zinc-100 truncate">{current ? fmtMoney(current.total, cur) : '—'}</p>
          <p className="font-mono text-[10px] text-zinc-500 mt-1.5">
            {openAccounts.length} open {openAccounts.length === 1 ? 'account' : 'accounts'}
            {viewGroup && cap.current && cap.current.assets > 0 && current && current.assets > 0 ? ` · ${Math.round((current.assets / cap.current.assets) * 100)}% of your assets` : ''}
          </p>
        </div>
        <div className="rounded-lg border border-zinc-800/80 bg-zinc-900/60 px-4 py-3 min-w-0">
          <p className="font-mono text-[10px] uppercase tracking-[0.15em] text-zinc-500 mb-1">Assets / debts</p>
          <p className="font-mono text-3xl truncate">
            <span className="text-zinc-100">{current ? fmtMoney(current.assets, cur) : '—'}</span>
            <span className="text-zinc-600"> / </span>
            <span className={current?.debts ? 'text-red-300' : 'text-zinc-100'}>{current ? fmtMoney(current.debts, cur) : '—'}</span>
          </p>
          <p className="font-mono text-[10px] text-zinc-500 mt-1.5">
            {current && current.assets > 0 ? `debts are ${Math.round((current.debts / current.assets) * 100)}% of assets` : 'what you own / what you owe'}
          </p>
        </div>
      </div>

      {/* Over time */}
      {points.length > 0 && (
        <Panel title={chart === 'worth' ? `${subject} over time` : 'Change per month'}
          right={
            <span className="flex gap-1" role="group" aria-label="Chart">
              {[['worth', viewGroup ? 'Value' : 'Net worth'], ['change', 'Monthly change']].map(([k, l]) => (
                <button key={k} onClick={() => setChart(k)} aria-pressed={chart === k}
                  className={`px-2 py-0.5 rounded font-mono text-[10px] normal-case tracking-normal transition ${chart === k ? 'bg-emerald-500/15 text-emerald-200' : 'text-zinc-500 hover:text-zinc-200'}`}>{l}</button>
              ))}
            </span>
          }>
          <div className="flex flex-wrap gap-1.5 mb-3" role="group" aria-label="Time range">
            {RANGES.map(([k, l]) => <button key={k} onClick={() => setRange(k)} aria-pressed={range === k} className={range === k ? termBtnGo : termBtn}>{l}</button>)}
          </div>
          {/* Change figures for the chosen range; the change view adds the average and best month */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-3 mb-4 pb-4 border-b border-zinc-800/70">
            <Change label="This month" value={monthChange} cur={cur} sub={monthChange == null ? 'needs last month' : `since end of ${monthName(prevMonth(cap.now))}`} />
            <Change label={RANGE_LABEL[range]} value={rangeChange} pct={rangePct} cur={cur} sub={rangeChange == null ? 'needs more than one month' : rangeBase.sub} />
            {chart === 'change' && <>
              <Change label="Average month" value={avgChange} cur={cur} sub={avgChange == null ? 'needs more than one month' : `over ${realChanges.length} ${realChanges.length === 1 ? 'month' : 'months'}`} />
              <Change label="Best month" value={bestMonth?.change ?? null} cur={cur} sub={bestMonth ? monthName(bestMonth.key, true) : 'needs more than one month'} />
            </>}
          </div>
          {points.length < 2 && <p className="mb-2 font-mono text-[11px] text-zinc-500">One month so far. The line grows as you check in each month.</p>}
          {chart === 'worth'
            ? <NetWorthChart points={shown} prevTotal={prevTotal} cur={cur} />
            : <ChangeChart months={changes} cur={cur} />}
        </Panel>
      )}
      {viewGroup && !points.length && (
        <Panel title={`${viewGroup.name} over time`}><p className="text-sm text-zinc-500">No balances in this group yet. Add accounts to it with Edit, then check in.</p></Panel>
      )}

      {/* Accounts: one card per group, then a card for accounts without a group (or a single card when there
          are no groups), and closed accounts in their own card at the bottom */}
      {sections.length === 1 && sections[0].plain ? (
        <Panel title="Accounts" flush right={<span className="font-mono">{openAccounts.length} open</span>}>
          <ul className="divide-y divide-zinc-800/70">{sections[0].accounts.map(row)}</ul>
        </Panel>
      ) : (
        <div className="flex flex-col gap-3">
          {sections.map(sec => {
            const isCollapsed = collapsed.has(sec.key);
            return (
              <section key={sec.key} className={`${termCard} overflow-hidden`}>
                <GroupHeader group={sec.group} count={sec.accounts.length} cur={cur} onChanged={load}
                  total={sumOf(sec.accounts)} onView={sec.group && !viewGroup ? () => setView(sec.group.id) : null}
                  collapsed={isCollapsed} onToggle={() => toggleSection(sec.key)} />
                {!isCollapsed && (sec.accounts.length
                  ? <ul className="divide-y divide-zinc-800/70">{sec.accounts.map(row)}</ul>
                  : <p className="px-4 py-3 text-xs text-zinc-500">No open accounts in this group. Use Edit on an account to move it here, or add a new one.</p>)}
              </section>
            );
          })}
        </div>
      )}
      {closedAccounts.length > 0 && (
        <section className={`${termCard} overflow-hidden`}>
          <button onClick={() => setShowClosed(s => !s)} aria-expanded={showClosed}
            className="w-full px-4 py-2.5 text-left font-mono text-[11px] text-zinc-500 hover:text-zinc-200 hover:bg-zinc-900/60 transition">
            {showClosed ? '▾' : '▸'} Closed accounts ({closedAccounts.length})
          </button>
          {showClosed && <ul className="divide-y divide-zinc-800/70 border-t border-zinc-800/70">{closedAccounts.map(row)}</ul>}
        </section>
      )}
      {current && (
        <Breakdown title={breakdown.title} rows={breakdown.rows} cur={cur}
          right={!viewGroup && groups.length > 0 ? (
            <span className="flex gap-1" role="group" aria-label="Break down by">
              {[['type', 'By type'], ['group', 'By group']].map(([k, l]) => (
                <button key={k} onClick={() => setSplit(k)} aria-pressed={split === k}
                  className={`px-2 py-0.5 rounded font-mono text-[10px] normal-case tracking-normal transition ${split === k ? 'bg-emerald-500/15 text-emerald-200' : 'text-zinc-500 hover:text-zinc-200'}`}>{l}</button>
              ))}
            </span>
          ) : <span className="font-mono">{monthName(current.key)}</span>} />
      )}

      <p className="font-mono text-[10px] text-zinc-600">Only you can see this. Exchange rates: European Central Bank, end of each month.</p>
    </div>
  );
}
