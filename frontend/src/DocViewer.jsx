import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { getToken } from './tokenStore';
import { flash } from './flash';
import { termCard, termStrip, termBtn, termBtnGo, Dot, TermLoading, Busy } from './term';
import { IconX } from './icons';

// In-page viewer for a document from the vault (Finance → Documents), instead of a new tab.
// The file is fetched through its one-minute signed link and shown from memory: PDFs in the browser's own PDF
// viewer, images fitted to the window, text as text and CSV as a table. The blob is given the type the server
// verified (never the one the response claims), so a file can only ever render as what it was accepted as.
// Office files have no viewer: showing them in a browser means sending them to Microsoft's online viewer.
//
// Text and CSV files can be edited here. Saving replaces the stored file; the server keeps the version before
// the last save, and "Restore previous" swaps back to it (restoring twice switches back again).

const MAX_TEXT_CHARS = 500_000;
const MAX_CSV_ROWS = 2000;
const BOM = String.fromCharCode(0xfeff);
const authHeaders = () => ({ 'Content-Type': 'application/json', ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}) });

// Text files may be UTF-8 or an older Windows encoding (Notepad, Excel "CSV"); try UTF-8 strictly first
function decodeText(buf) {
  try {
    const s = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    return s.startsWith(BOM) ? s.slice(1) : s;
  } catch { return new TextDecoder('windows-1252').decode(buf); }
}

// Small CSV parser: quoted fields, doubled quotes, CRLF; the delimiter (, ; or tab) is sniffed from the first line.
// Also notes the line ending, so a saved file keeps the style it came with.
function parseCSV(text) {
  const first = text.slice(0, text.indexOf('\n') + 1 || undefined);
  const delim = [',', ';', '\t'].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const rows = []; let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length && rows.length < MAX_CSV_ROWS + 1; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; }
      else field += c;
    } else if (c === '"' && field === '') quoted = true;
    else if (c === delim) { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return { rows, delim, eol, complete: rows.length <= MAX_CSV_ROWS };
}
function toCSV(rows, delim, eol) {
  const q = v => (v.includes(delim) || /["\r\n]/.test(v) || /^\s|\s$/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return rows.map(r => r.map(q).join(delim)).join(eol) + eol;
}
// Every row as wide as the widest, so the editor is a proper grid
const squareUp = rows => {
  const w = Math.max(1, ...rows.map(r => r.length));
  const out = rows.map(r => [...r, ...Array(w - r.length).fill('')]);
  return out.length ? out : [['']];
};

function Viewer({ doc, content }) {
  if (content.kind === 'pdf') return <iframe title={doc.name} src={content.url} className="w-full h-full bg-zinc-900 border-0" />;
  if (content.kind === 'image') return (
    <div className="w-full h-full flex items-center justify-center p-4 overflow-auto bg-[repeating-conic-gradient(#18181b_0%_25%,#111113_0%_50%)] bg-[length:16px_16px]">
      <img src={content.url} alt={doc.name} className="max-w-full max-h-full object-contain" />
    </div>
  );
  if (content.kind === 'text') return (
    <div className="w-full h-full overflow-auto">
      <pre className="p-4 font-mono text-xs leading-relaxed text-zinc-200 whitespace-pre-wrap break-words">{content.text}</pre>
      {content.truncated && <p className="px-4 pb-4 font-mono text-[11px] text-amber-300">Showing the start of the file only. Download it to see all of it.</p>}
    </div>
  );
  if (content.kind === 'csv') {
    const [head, ...rows] = content.rows;
    return (
      <div className="w-full h-full overflow-auto">
        <table className="text-xs font-mono border-collapse">
          <thead className="sticky top-0 bg-zinc-950">
            <tr>{(head || []).map((h, i) => <th key={i} className="px-3 py-2 text-left font-normal text-[10px] uppercase tracking-[0.12em] text-zinc-400 border-b border-zinc-800 whitespace-nowrap">{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-zinc-800/60">
            {rows.slice(0, MAX_CSV_ROWS).map((r, i) => (
              <tr key={i} className="hover:bg-zinc-900/50">{r.map((c, j) => <td key={j} className="px-3 py-1.5 text-zinc-200 whitespace-nowrap">{c}</td>)}</tr>
            ))}
          </tbody>
        </table>
        {!content.complete && <p className="p-4 font-mono text-[11px] text-amber-300">Showing the first {MAX_CSV_ROWS} rows. Download the file to see all of it.</p>}
      </div>
    );
  }
  return null;
}

// Plain-text editor
function TextEditor({ value, onChange }) {
  return (
    <textarea value={value} onChange={e => onChange(e.target.value)} spellCheck={false} aria-label="File contents" autoFocus
      className="w-full h-full resize-none p-4 bg-transparent font-mono text-xs leading-relaxed text-zinc-100 outline-none" />
  );
}

// CSV editor: one input per cell; the first row is the header. Add or remove rows and columns.
const cellInput = 'w-full min-w-[6rem] bg-transparent px-2 py-1 rounded outline-none border border-transparent focus:border-emerald-500/40 focus:bg-zinc-900';
const iconBtn = 'text-zinc-600 hover:text-red-300 transition px-1';
function CsvEditor({ rows, onChange }) {
  const width = rows[0]?.length || 1;
  const setCell = (r, c, v) => onChange(rows.map((row, i) => (i === r ? row.map((x, j) => (j === c ? v : x)) : row)));
  const addRow = () => onChange([...rows, Array(width).fill('')]);
  const addCol = () => onChange(rows.map(r => [...r, '']));
  const delRow = r => onChange(rows.length > 1 ? rows.filter((_, i) => i !== r) : [Array(width).fill('')]);
  const delCol = c => onChange(width > 1 ? rows.map(r => r.filter((_, j) => j !== c)) : rows.map(() => ['']));
  return (
    <div className="w-full h-full overflow-auto">
      <table className="text-xs font-mono border-collapse">
        <thead className="sticky top-0 z-10 bg-zinc-950">
          <tr>
            {rows[0].map((_, c) => (
              <th key={c} className="px-1 pt-1 text-right font-normal">
                <button onClick={() => delCol(c)} className={iconBtn} title={`Remove column ${c + 1}`} aria-label={`Remove column ${c + 1}`}><IconX size={11} /></button>
              </th>
            ))}
            <th />
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r} className={r === 0 ? 'border-b border-zinc-800' : 'border-b border-zinc-800/40'}>
              {row.map((v, c) => (
                <td key={c} className="px-1 py-0.5">
                  <input value={v} onChange={e => setCell(r, c, e.target.value)} aria-label={`Row ${r + 1}, column ${c + 1}`}
                    className={`${cellInput} ${r === 0 ? 'text-zinc-400 uppercase tracking-[0.08em] text-[10px]' : 'text-zinc-100'}`} />
                </td>
              ))}
              <td className="px-1">
                <button onClick={() => delRow(r)} className={iconBtn} title={`Remove row ${r + 1}`} aria-label={`Remove row ${r + 1}`}><IconX size={11} /></button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex gap-2 p-3">
        <button onClick={addRow} className={termBtn}>+ Row</button>
        <button onClick={addCol} className={termBtn}>+ Column</button>
      </div>
    </div>
  );
}

export default function DocViewer({ doc, getUrl, onDownload, onSaved, onClose }) {
  const [content, setContent] = useState(null);
  const [error, setError] = useState('');
  const [draft, setDraft] = useState(null);       // null = viewing; text (string) or grid (rows) while editing
  const [dirty, setDirty] = useState(false);
  const [askDiscard, setAskDiscard] = useState(false);
  const [busy, setBusy] = useState('');
  const [actionError, setActionError] = useState('');
  const closeRef = useRef(null);

  // Load the file (aborted if the viewer closes first); reloads after a save or restore (updatedAt changes).
  // The object URL is released on close.
  useEffect(() => {
    const ctrl = new AbortController();
    let objectUrl = null;
    (async () => {
      try {
        const url = await getUrl();
        const res = await fetch(url, { signal: ctrl.signal, cache: 'no-store' });
        if (!res.ok) throw new Error('Could not load the document.');
        const buf = await res.arrayBuffer();
        if (doc.mime === 'application/pdf' || doc.mime.startsWith('image/')) {
          objectUrl = URL.createObjectURL(new Blob([buf], { type: doc.mime }));
          setContent({ kind: doc.mime === 'application/pdf' ? 'pdf' : 'image', url: objectUrl });
        } else {
          const text = decodeText(buf);
          if (doc.mime === 'text/csv') setContent({ kind: 'csv', ...parseCSV(text) });
          else setContent({ kind: 'text', text: text.slice(0, MAX_TEXT_CHARS), truncated: text.length > MAX_TEXT_CHARS });
        }
        setError('');
      } catch (e) {
        if (e.name !== 'AbortError') setError(e.message || 'Could not load the document.');
      }
    })();
    return () => { ctrl.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [doc.id, doc.mime, doc.updatedAt, getUrl]);

  const editable = content && ((content.kind === 'text' && !content.truncated) || (content.kind === 'csv' && content.complete));
  const editing = draft !== null;

  const startEdit = () => {
    setActionError('');
    setDraft(content.kind === 'text' ? content.text : squareUp(content.rows));
    setDirty(false);
  };
  const change = v => { setDraft(v); setDirty(true); };
  const stopEdit = () => { setDraft(null); setDirty(false); setAskDiscard(false); setActionError(''); };

  const call = async (kind, url, init) => {
    setBusy(kind); setActionError('');
    try {
      const res = await fetch(url, { headers: authHeaders(), ...init });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.document) throw new Error(d.error || 'Something went wrong. Please try again.');
      return d.document;
    } catch (e) { setActionError(e.message); return null; }
    finally { setBusy(''); }
  };
  const save = async () => {
    const text = content.kind === 'csv' ? toCSV(draft, content.delim, content.eol) : draft;
    const saved = await call('save', `/api/documents/${doc.id}/content`, { method: 'PUT', body: JSON.stringify({ text }) });
    if (!saved) return;
    stopEdit(); onSaved(saved); flash('✓ Saved');
  };
  const restore = async () => {
    const saved = await call('restore', `/api/documents/${doc.id}/restore`, { method: 'POST' });
    if (saved) { onSaved(saved); flash('Previous version restored'); }
  };

  // Closing with unsaved changes asks first
  const requestClose = useCallback(() => { if (dirty) setAskDiscard(true); else onClose(); }, [dirty, onClose]);
  const closeLatest = useRef(requestClose);
  useEffect(() => { closeLatest.current = requestClose; }, [requestClose]);

  // Escape closes; focus starts on the close button and returns to where it was
  useEffect(() => {
    const prev = document.activeElement;
    closeRef.current?.focus();
    const onKey = e => { if (e.key === 'Escape') closeLatest.current(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, []);

  // Leaving the page with unsaved changes gets the browser's own warning
  useEffect(() => {
    if (!dirty) return;
    const warn = e => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 backdrop-blur-sm p-2 sm:p-6" onClick={requestClose}>
      <div role="dialog" aria-modal="true" aria-label={doc.name} onClick={e => e.stopPropagation()}
        className={`${termCard} bg-zinc-950 flex flex-col w-full max-w-6xl h-full max-h-[92vh] overflow-hidden`}>
        <header className={`${termStrip} shrink-0`}>
          <span className="flex items-center gap-2 text-zinc-300 min-w-0">
            <Dot className={editing ? 'bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.8)]' : undefined} />
            <span className="truncate normal-case tracking-normal font-mono text-xs">{doc.name}</span>
            {editing && <span className="text-amber-300/80">{dirty ? 'editing · unsaved' : 'editing'}</span>}
          </span>
          <span className="flex items-center gap-2 shrink-0 normal-case tracking-normal">
            {editing ? (
              <>
                <button onClick={save} disabled={!!busy || !dirty} className={termBtnGo}>{busy === 'save' ? <Busy label="Saving" /> : 'Save'}</button>
                <button onClick={() => (dirty ? setAskDiscard(true) : stopEdit())} disabled={!!busy} className={termBtn}>Cancel</button>
              </>
            ) : (
              <>
                {editable && <button onClick={startEdit} disabled={!!busy} className={termBtn}>Edit</button>}
                {doc.hasPrevious && (content?.kind === 'text' || content?.kind === 'csv') && (
                  <button onClick={restore} disabled={!!busy} className={termBtn}
                    title="Switch to the version from before the last save. The current version is kept, so you can switch back.">
                    {busy === 'restore' ? <Busy label="Restoring" /> : 'Restore previous'}
                  </button>
                )}
                <button onClick={onDownload} disabled={!!busy} className={termBtn}>Download</button>
              </>
            )}
            <button ref={closeRef} onClick={requestClose} aria-label="Close" className={`${termBtn} px-1.5`}><IconX size={14} /></button>
          </span>
        </header>

        {askDiscard && (
          <div role="alertdialog" aria-label="Unsaved changes" className="shrink-0 flex flex-wrap items-center gap-3 px-4 py-2 border-b border-amber-500/30 bg-amber-500/10 font-mono text-[11px] text-amber-200">
            <span className="flex-1 min-w-0">You have unsaved changes. Discard them?</span>
            <button onClick={() => { stopEdit(); onClose(); }} className={termBtn}>Discard and close</button>
            <button onClick={stopEdit} className={termBtn}>Discard, keep viewing</button>
            <button onClick={() => setAskDiscard(false)} className={termBtnGo}>Keep editing</button>
          </div>
        )}
        {actionError && <p role="alert" className="shrink-0 px-4 py-2 border-b border-red-500/30 bg-red-500/10 font-mono text-[11px] text-red-300">{actionError}</p>}

        <div className="flex-1 min-h-0">
          {error ? <p role="alert" className="p-6 text-center font-mono text-xs text-red-400">{error}</p>
            : !content ? <TermLoading label="Loading document" className="h-full" />
            : editing ? (content.kind === 'csv' ? <CsvEditor rows={draft} onChange={change} /> : <TextEditor value={draft} onChange={change} />)
            : <Viewer doc={doc} content={content} />}
        </div>
      </div>
    </div>,
    document.body,
  );
}
