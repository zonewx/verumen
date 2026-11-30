import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { termCard, termStrip, termBtn, Dot, TermLoading } from './term';
import { IconX } from './icons';

// In-page viewer for a document from the vault (Finance → Documents), instead of a new tab.
// The file is fetched through its one-minute signed link and shown from memory: PDFs in the browser's own PDF
// viewer, images fitted to the window, text as text and CSV as a table. The blob is given the type the server
// verified (never the one the response claims), so a file can only ever render as what it was accepted as.
// Office files have no viewer: showing them in a browser means sending them to Microsoft's online viewer.

const MAX_TEXT_CHARS = 500_000;
const MAX_CSV_ROWS = 2000;

// Text files may be UTF-8 or an older Windows encoding (Notepad, Excel "CSV"); try UTF-8 strictly first
function decodeText(buf) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^\uFEFF/, ''); }
  catch { return new TextDecoder('windows-1252').decode(buf); }
}

// Small CSV parser: quoted fields, doubled quotes, CRLF; the delimiter (, ; or tab) is sniffed from the first line
function parseCSV(text) {
  const first = text.slice(0, text.indexOf('\n') + 1 || undefined);
  const delim = [',', ';', '\t'].map(d => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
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
  return rows;
}

function Body({ doc, content }) {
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
        {rows.length > MAX_CSV_ROWS && <p className="p-4 font-mono text-[11px] text-amber-300">Showing the first {MAX_CSV_ROWS} rows. Download the file to see all of it.</p>}
      </div>
    );
  }
  return null;
}

export default function DocViewer({ doc, getUrl, onDownload, onClose }) {
  const [content, setContent] = useState(null);
  const [error, setError] = useState('');
  const closeRef = useRef(null);

  // Load the file (aborted if the viewer closes first); the object URL is released on close
  useEffect(() => {
    const ctrl = new AbortController();
    let objectUrl = null;
    (async () => {
      try {
        const url = await getUrl();
        const res = await fetch(url, { signal: ctrl.signal });
        if (!res.ok) throw new Error('Could not load the document.');
        const buf = await res.arrayBuffer();
        if (doc.mime === 'application/pdf' || doc.mime.startsWith('image/')) {
          objectUrl = URL.createObjectURL(new Blob([buf], { type: doc.mime }));
          setContent({ kind: doc.mime === 'application/pdf' ? 'pdf' : 'image', url: objectUrl });
        } else {
          const text = decodeText(buf);
          if (doc.mime === 'text/csv') setContent({ kind: 'csv', rows: parseCSV(text) });
          else setContent({ kind: 'text', text: text.slice(0, MAX_TEXT_CHARS), truncated: text.length > MAX_TEXT_CHARS });
        }
      } catch (e) {
        if (e.name !== 'AbortError') setError(e.message || 'Could not load the document.');
      }
    })();
    return () => { ctrl.abort(); if (objectUrl) URL.revokeObjectURL(objectUrl); };
  }, [doc.id, doc.mime, getUrl]);

  // Escape closes; focus starts on the close button and returns to where it was
  useEffect(() => {
    const prev = document.activeElement;
    closeRef.current?.focus();
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); prev?.focus?.(); };
  }, [onClose]);

  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-black/75 backdrop-blur-sm p-2 sm:p-6" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={doc.name} onClick={e => e.stopPropagation()}
        className={`${termCard} bg-zinc-950 flex flex-col w-full max-w-6xl h-full max-h-[92vh] overflow-hidden`}>
        <header className={`${termStrip} shrink-0`}>
          <span className="flex items-center gap-2 text-zinc-300 min-w-0"><Dot /><span className="truncate normal-case tracking-normal font-mono text-xs">{doc.name}</span></span>
          <span className="flex items-center gap-2 shrink-0 normal-case tracking-normal">
            <button onClick={onDownload} className={termBtn}>Download</button>
            <button ref={closeRef} onClick={onClose} aria-label="Close" className={`${termBtn} px-1.5`}><IconX size={14} /></button>
          </span>
        </header>
        <div className="flex-1 min-h-0">
          {error ? <p role="alert" className="p-6 text-center font-mono text-xs text-red-400">{error}</p>
            : content ? <Body doc={doc} content={content} />
            : <TermLoading label="Loading document" className="h-full" />}
        </div>
      </div>
    </div>,
    document.body,
  );
}
