import { useEffect, useRef, useState } from 'react';
import apiCache from './apiCache';
import { getToken } from './tokenStore';
import { flash } from './flash';
import { Panel, TermLoading, Busy, termBtn, termBtnGo, termBtnDanger, termInput, termLabel } from './term';
import { useTrades, normalize, isoDay } from './financeData';

// Finance → Documents: a private vault for receipts, trade confirmations, statements and the like.
// Files go to the server (stored privately); opening one asks the server for a link that works for a minute.

const ACCEPT = 'application/pdf,image/png,image/jpeg,image/webp';
const ACCEPT_TYPES = ACCEPT.split(',');
const MAX_BYTES = 10 * 1024 * 1024;
const authHeaders = () => ({ 'Content-Type': 'application/json', ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}) });

const fmtBytes = n => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const typeTag = mime => (mime === 'application/pdf' ? 'PDF' : (mime || '').replace('image/', '').toUpperCase());
const readAsDataURL = file => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result); r.onerror = () => reject(r.error);
  r.readAsDataURL(file);
});

// Picker of the user's trades, newest first ("" = not linked)
function TradeSelect({ trades, value, onChange, id }) {
  return (
    <select id={id} value={value ?? ''} onChange={e => onChange(e.target.value)} className={`${termInput} pr-8`}>
      <option value="">Not linked to a trade</option>
      {trades.map(t => <option key={t.id} value={t.id}>{t.name}{t.bought ? ` · bought ${isoDay(t.bought)}` : ''}</option>)}
    </select>
  );
}

function Uploader({ trades, onUploaded, usedBytes, quotaBytes }) {
  const [file, setFile] = useState(null);
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [tradeId, setTradeId] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const inputRef = useRef(null);

  const pick = f => {
    setError('');
    if (!f) return;
    if (!ACCEPT_TYPES.includes(f.type)) { setError('Only PDF, PNG, JPEG and WebP files can be uploaded.'); return; }
    if (f.size > MAX_BYTES) { setError('Files can be at most 10 MB.'); return; }
    if (usedBytes + f.size > quotaBytes) { setError('Not enough storage left. Delete some documents first.'); return; }
    setFile(f);
    if (!name) setName(f.name.replace(/\.[^.]+$/, '').slice(0, 120));
  };
  const reset = () => { setFile(null); setName(''); setNote(''); setTradeId(''); setError(''); if (inputRef.current) inputRef.current.value = ''; };

  const upload = async () => {
    if (!file) { setError('Choose a file first.'); return; }
    if (!name.trim()) { setError('Give the document a name.'); return; }
    setBusy(true); setError('');
    try {
      const data = await readAsDataURL(file);
      const res = await fetch('/api/documents', { method: 'POST', headers: authHeaders(), body: JSON.stringify({ name: name.trim(), note, data, inventoryId: tradeId || null }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) { setError(d.error || 'Upload failed. Please try again.'); setBusy(false); return; }
      onUploaded(d.document);
      flash('✓ Document uploaded');
      reset();
    } catch { setError('Upload failed. Please try again.'); }
    setBusy(false);
  };

  return (
    <Panel title="Upload a document" right={<span className="font-mono">PDF, PNG, JPEG, WebP · max 10 MB</span>}>
      <div className="flex flex-col gap-3">
        <button type="button" onClick={() => inputRef.current?.click()}
          onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={e => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0]); }}
          className={`w-full rounded-lg border border-dashed px-4 py-6 text-center transition ${drag ? 'border-emerald-500/60 bg-emerald-500/5' : 'border-zinc-700 bg-zinc-900/40 hover:border-zinc-500'}`}>
          {file
            ? <span className="font-mono text-xs text-zinc-200">{file.name} <span className="text-zinc-500">· {fmtBytes(file.size)}</span></span>
            : <span className="text-sm text-zinc-400">Drop a file here, or <span className="text-emerald-300">choose one</span></span>}
        </button>
        <input ref={inputRef} type="file" accept={ACCEPT} className="hidden" onChange={e => pick(e.target.files?.[0])} />
        {file && (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="doc-name" className={termLabel}>Name</label>
                <input id="doc-name" value={name} maxLength={120} onChange={e => setName(e.target.value)} className={termInput} />
              </div>
              <div>
                <label htmlFor="doc-trade" className={termLabel}>Trade (optional)</label>
                <TradeSelect id="doc-trade" trades={trades} value={tradeId} onChange={setTradeId} />
              </div>
            </div>
            <div>
              <label htmlFor="doc-note" className={termLabel}>Note (optional)</label>
              <input id="doc-note" value={note} maxLength={500} onChange={e => setNote(e.target.value)} placeholder="e.g. receipt from the seller" className={termInput} />
            </div>
            <div className="flex gap-2">
              <button onClick={upload} disabled={busy} className={`${termBtnGo} px-3 py-1.5`}>{busy ? <Busy label="Uploading" /> : 'Upload'}</button>
              <button onClick={reset} disabled={busy} className={`${termBtn} px-3 py-1.5`}>Cancel</button>
            </div>
          </>
        )}
        {error && <p role="alert" className="font-mono text-[11px] text-red-400">{error}</p>}
      </div>
    </Panel>
  );
}

function DocRow({ doc, trades, onChange, onDelete }) {
  const [editing, setEditing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState('');
  const [form, setForm] = useState({ name: doc.name, note: doc.note, inventoryId: doc.inventoryId ?? '' });
  const [error, setError] = useState('');

  const open = async download => {
    setBusy(download ? 'download' : 'open'); setError('');
    // Open the tab now (while the click still counts as a user action), then point it at the file
    const w = download ? null : window.open('', '_blank');
    try {
      const res = await fetch(`/api/documents/${doc.id}/url${download ? '?download=1' : ''}`, { headers: authHeaders() });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.url) throw new Error(d.error || 'Could not open the document.');
      if (w) w.location.href = d.url; else window.location.href = d.url;
    } catch (e) { w?.close(); setError(e.message); }
    setBusy('');
  };
  const save = async () => {
    setBusy('save'); setError('');
    const res = await fetch(`/api/documents/${doc.id}`, { method: 'PATCH', headers: authHeaders(), body: JSON.stringify({ name: form.name, note: form.note, inventoryId: form.inventoryId || null }) });
    const d = await res.json().catch(() => ({}));
    setBusy('');
    if (!res.ok) { setError(d.error || 'Could not save the changes.'); return; }
    onChange(d.document); setEditing(false);
  };
  const remove = async () => {
    setBusy('delete'); setError('');
    const res = await fetch(`/api/documents/${doc.id}`, { method: 'DELETE', headers: authHeaders() });
    const d = await res.json().catch(() => ({}));
    setBusy('');
    if (!res.ok) { setError(d.error || 'Could not delete the document.'); setConfirm(false); return; }
    onDelete(doc.id); flash('Document deleted');
  };

  return (
    <li className="px-4 py-3">
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <span className="w-11 shrink-0 rounded border border-zinc-700 bg-zinc-900/70 py-1 text-center font-mono text-[10px] text-zinc-300">{typeTag(doc.mime)}</span>
        <span className="flex-1 min-w-0">
          <span className="block text-sm text-zinc-100 truncate" title={doc.name}>{doc.name}</span>
          <span className="block font-mono text-[10px] text-zinc-500 truncate">
            {isoDay(new Date(doc.createdAt))} · {fmtBytes(doc.size)}{doc.tradeName ? ` · ${doc.tradeName}` : ''}{doc.note ? ` · ${doc.note}` : ''}
          </span>
        </span>
        <span className="flex flex-wrap gap-1.5 shrink-0">
          <button onClick={() => open(false)} disabled={!!busy} className={termBtn}>{busy === 'open' ? <Busy label="Opening" /> : 'Open'}</button>
          <button onClick={() => open(true)} disabled={!!busy} className={termBtn}>{busy === 'download' ? <Busy label="Download" /> : 'Download'}</button>
          <button onClick={() => { setEditing(e => !e); setForm({ name: doc.name, note: doc.note, inventoryId: doc.inventoryId ?? '' }); setError(''); }} disabled={!!busy} className={termBtn}>{editing ? 'Close' : 'Edit'}</button>
          {confirm
            ? <><button onClick={remove} disabled={!!busy} className={termBtnDanger}>{busy === 'delete' ? <Busy label="Deleting" className="text-red-300" /> : 'Delete'}</button>
                <button onClick={() => setConfirm(false)} disabled={!!busy} className={termBtn}>Keep</button></>
            : <button onClick={() => setConfirm(true)} disabled={!!busy} className={termBtn}>Delete</button>}
        </span>
      </div>
      {editing && (
        <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label htmlFor={`n-${doc.id}`} className={termLabel}>Name</label>
            <input id={`n-${doc.id}`} value={form.name} maxLength={120} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} className={termInput} />
          </div>
          <div>
            <label htmlFor={`t-${doc.id}`} className={termLabel}>Trade</label>
            <TradeSelect id={`t-${doc.id}`} trades={trades} value={form.inventoryId} onChange={v => setForm(f => ({ ...f, inventoryId: v }))} />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor={`o-${doc.id}`} className={termLabel}>Note</label>
            <input id={`o-${doc.id}`} value={form.note} maxLength={500} onChange={e => setForm(f => ({ ...f, note: e.target.value }))} className={termInput} />
          </div>
          <div className="sm:col-span-2">
            <button onClick={save} disabled={!!busy} className={`${termBtnGo} px-3 py-1.5`}>{busy === 'save' ? <Busy label="Saving" /> : 'Save changes'}</button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="mt-2 font-mono text-[11px] text-red-400">{error}</p>}
    </li>
  );
}

export default function FinanceDocuments() {
  const [state, setState] = useState(() => apiCache.get('/api/documents'));
  const [loadError, setLoadError] = useState('');
  const [query, setQuery] = useState('');
  const { items } = useTrades();
  const trades = normalize(items).sort((a, b) => (b.bought || 0) - (a.bought || 0));

  useEffect(() => {
    fetch('/api/documents', { headers: authHeaders() })
      .then(r => r.json().then(d => ({ ok: r.ok, d })))
      .then(({ ok, d }) => { if (ok) { apiCache.set('/api/documents', d); setState(d); setLoadError(''); } else setLoadError(d.error || 'Could not load your documents.'); })
      .catch(() => setLoadError('Could not load your documents.'));
  }, []);

  const update = fn => setState(s => {
    const documents = fn(s.documents);
    const next = { ...s, documents, usedBytes: documents.reduce((n, d) => n + (d.size || 0), 0) };
    apiCache.set('/api/documents', next);
    return next;
  });

  if (loadError && !state) return <Panel title="Documents"><p className="text-sm text-red-300">{loadError}</p></Panel>;
  if (!state) return <Panel title="Documents" flush><TermLoading label="Loading your documents" className="py-12" /></Panel>;

  const q = query.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  const shown = state.documents.filter(d => {
    const hay = `${d.name} ${d.note} ${d.tradeName || ''}`.toLowerCase();
    return words.every(w => hay.includes(w));
  });
  const pct = Math.min(100, (state.usedBytes / state.quotaBytes) * 100);

  return (
    <div className="flex flex-col gap-4">
      <Uploader trades={trades} usedBytes={state.usedBytes} quotaBytes={state.quotaBytes} onUploaded={doc => update(ds => [doc, ...ds])} />

      <Panel title="Your documents" right={<span className="font-mono">{fmtBytes(state.usedBytes)} of {fmtBytes(state.quotaBytes)} used</span>} flush>
        <div className="px-4 py-3 border-b border-zinc-800/90 flex flex-col sm:flex-row sm:items-center gap-3">
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search name, note or trade" className={`${termInput} sm:max-w-xs`} />
          {/* Storage used, as a thin meter */}
          <div className="flex-1 h-1.5 rounded-full bg-zinc-800 overflow-hidden" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label="Storage used">
            <div className={`h-full rounded-full ${pct > 90 ? 'bg-red-500' : pct > 75 ? 'bg-amber-400' : 'bg-emerald-500'}`} style={{ width: `${pct}%` }} />
          </div>
        </div>
        {shown.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-zinc-500">{state.documents.length ? 'No documents match your search.' : 'No documents yet. Upload receipts, confirmations or statements above. Only you can see them.'}</p>
        ) : (
          <ul className="divide-y divide-zinc-800/70">
            {shown.map(doc => (
              <DocRow key={doc.id} doc={doc} trades={trades}
                onChange={nd => update(ds => ds.map(d => (d.id === nd.id ? nd : d)))}
                onDelete={id => update(ds => ds.filter(d => d.id !== id))} />
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
