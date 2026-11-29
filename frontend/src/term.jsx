import { useEffect, useRef, useState } from 'react';

// ── Terminal design language ─────────────────────────────────────────────────
// Dark translucent panels with a monospace header strip, mono labels and values, compact outlined controls,
// and emerald accents. Matches the login card and the ASCII backdrop.

const btnBase = 'inline-flex items-center justify-center gap-1.5 px-2.5 py-1 rounded-md border font-mono text-[11px] transition disabled:opacity-40 disabled:cursor-not-allowed shrink-0';
export const termBtn = `${btnBase} border-zinc-800 bg-zinc-900/70 text-zinc-300 hover:border-zinc-600 hover:text-white`;
export const termBtnGo = `${btnBase} border-emerald-500/40 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20 hover:text-emerald-200`;
export const termBtnDanger = `${btnBase} border-red-500/40 bg-red-500/10 text-red-300 hover:bg-red-500/20 hover:text-red-200`;

export const termInput = 'w-full px-3 py-2 rounded-lg border text-sm outline-none transition bg-zinc-900/70 border-zinc-800 text-white placeholder-zinc-600 focus:border-emerald-500/40 focus:ring-2 focus:ring-emerald-500/10';
// Hides the browser's number spinner, which renders as a bright white box on dark inputs
export const noSpinner = '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none';

export const termCard = 'rounded-xl border border-zinc-800/90 bg-zinc-950/70 backdrop-blur-sm shadow-xl shadow-black/30';
export const termLabel = 'block font-mono text-[10px] uppercase tracking-[0.15em] text-zinc-500 mb-1.5';
export const termStrip = 'flex items-center justify-between gap-3 px-4 h-9 border-b border-zinc-800/90 font-mono text-[10px] uppercase tracking-[0.2em] select-none';

export function Dot({ className = 'bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.8)]' }) {
  return <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${className}`} />;
}

// The emerald "V" tile on its own (logo): used large on the sign-in card. `animated` gives it the same scramble
// as the browser-tab icon (asciiFavicon.js): it flicks through ASCII characters, brighter, and settles back on
// the V. Paused while the tab is hidden; a still V with prefers-reduced-motion.
// One clock for the whole page: the first scramble comes shortly after the page loads, then one every
// TILE_IDLE_MS. Switching between the sign-in screens (each mounts a new tile) doesn't restart it.
const TILE_GLYPHS = '@#%*+=-:.';
const TILE_FRAMES = 9, TILE_FRAME_MS = 70, TILE_IDLE_MS = 30000; // rests 30 s between scrambles (the tab icon uses 1 s)
const TILE_FIRST_MS = 1500;
const tileSubs = new Set();
let tileChar = null;          // null = resting on the V
let tileClock = null;         // the pending timeout while any tile is mounted
let tileNextAt = 0;           // when the next scramble is due (kept while no tile is mounted)
const tileEmit = ch => { tileChar = ch; tileSubs.forEach(fn => fn(ch)); };
function tileSchedule() {
  tileClock = setTimeout(function scramble() {
    if (document.hidden) { tileNextAt = Date.now() + TILE_IDLE_MS; tileClock = setTimeout(scramble, TILE_IDLE_MS); return; }
    let frame = 0;
    const step = () => {
      if (frame++ < TILE_FRAMES) { tileEmit(TILE_GLYPHS[(Math.random() * TILE_GLYPHS.length) | 0]); tileClock = setTimeout(step, TILE_FRAME_MS); }
      else { tileEmit(null); tileNextAt = Date.now() + TILE_IDLE_MS; tileClock = setTimeout(scramble, TILE_IDLE_MS); }
    };
    step();
  }, Math.max(0, tileNextAt - Date.now()));
}
function useTileScramble(enabled) {
  const [ch, setCh] = useState(tileChar);
  useEffect(() => {
    if (!enabled || reducedMotion()) return;
    tileSubs.add(setCh);
    if (!tileClock) {
      if (!tileNextAt) tileNextAt = Date.now() + TILE_FIRST_MS; // first tile on this page load
      tileSchedule();
    }
    return () => {
      tileSubs.delete(setCh);
      if (!tileSubs.size) {
        clearTimeout(tileClock); tileClock = null; tileEmit(null);
        if (tileNextAt <= Date.now()) tileNextAt = Date.now() + TILE_IDLE_MS; // stopped mid-scramble: next one a full rest later
      }
    };
  }, [enabled]);
  return enabled ? ch : null;
}

export function BrandTile({ className = 'w-12 h-12 rounded-xl text-2xl', animated = false }) {
  const ch = useTileScramble(animated);
  const tone = ch ? 'text-emerald-300 [text-shadow:0_0_14px_rgba(16,185,129,0.9)]' : 'text-emerald-400 [text-shadow:0_0_10px_rgba(16,185,129,0.55)]';
  return (
    <span className={`flex items-center justify-center border border-zinc-800 bg-zinc-950 font-mono font-bold leading-none select-none ${tone} ${className}`} aria-hidden="true">{ch || 'V'}</span>
  );
}

// Brand mark: the emerald "V" tile (same as the favicon) next to a mono VERUMEN wordmark
export function BrandMark({ className = '' }) {
  return (
    <span className={`flex items-center gap-2.5 select-none ${className}`}>
      <span className="w-7 h-7 rounded-md border border-zinc-800 bg-zinc-950 flex items-center justify-center font-mono font-bold text-[15px] leading-none text-emerald-400 [text-shadow:0_0_8px_rgba(16,185,129,0.7)]" aria-hidden="true">V</span>
      <span className="font-mono text-[12px] font-semibold uppercase tracking-[0.25em] text-zinc-100">Verumen</span>
    </span>
  );
}

// Panel: card with a header strip. `right` sits at the right end of the strip; `flush` drops the body padding.
export function Panel({ title, right, className = '', bodyClassName = '', flush = false, children }) {
  return (
    <section className={`${termCard} overflow-hidden ${className}`}>
      <header className={termStrip}>
        <span className="flex items-center gap-2 text-zinc-300 min-w-0"><Dot /><span className="truncate">{title}</span></span>
        {right && <span className="flex items-center gap-3 text-zinc-500 normal-case tracking-normal text-[11px] shrink-0">{right}</span>}
      </header>
      <div className={`${flush ? '' : 'p-4'} ${bodyClassName}`}>{children}</div>
    </section>
  );
}

// Stat: small uppercase mono label over a mono value
export function Stat({ label, value, big = false }) {
  return (
    <div className="rounded-lg border border-zinc-800/80 bg-zinc-900/60 px-3 py-2.5">
      <p className="font-mono text-[10px] uppercase tracking-[0.15em] text-zinc-500 mb-1">{label}</p>
      <p className={`font-mono text-zinc-100 ${big ? 'text-2xl' : 'text-sm'}`}>{value}</p>
    </div>
  );
}

// AsciiBar: [#####.......] progress bar that fills the width of its container
export function AsciiBar({ pct, color = 'text-emerald-400', className = '' }) {
  const ref = useRef(null);
  const [cells, setCells] = useState(40);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const probe = document.createElement('span');
    probe.textContent = '#'.repeat(10);
    probe.style.cssText = 'position:absolute;visibility:hidden;white-space:pre';
    el.appendChild(probe);
    const ro = new ResizeObserver(() => {
      const charW = probe.getBoundingClientRect().width / 10 || 7.2;
      setCells(Math.max(8, Math.floor(el.clientWidth / charW) - 2)); // minus the two brackets
    });
    ro.observe(el);
    return () => { ro.disconnect(); probe.remove(); };
  }, []);
  const filled = Math.max(0, Math.min(cells, Math.round((pct / 100) * cells)));
  return (
    <p ref={ref} className={`relative font-mono text-xs leading-none whitespace-nowrap overflow-hidden select-none ${className}`} aria-hidden="true">
      <span className="text-zinc-600">[</span>
      <span className={color}>{'#'.repeat(filled)}</span>
      <span className="text-zinc-700">{'.'.repeat(cells - filled)}</span>
      <span className="text-zinc-600">]</span>
    </p>
  );
}

// ── Loading animation ────────────────────────────────────────────────────────
// A short row of mono characters stepping up and down the ASCII density ramp in a wave (each cell one step
// behind its neighbour), in emerald with a soft glow. Same family as the ASCII backdrop and the favicon scramble.
// Every loader on the page shares one clock, so they move in sync and only one timer runs.
const LOAD_RAMP = ' .:-=+*#%@';
const LOAD_STEP_MS = 85;
const loaderSubs = new Set();
let loaderTick = 0;
let loaderTimer = null;
const reducedMotion = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function useLoaderTick() {
  const [t, setT] = useState(loaderTick);
  useEffect(() => {
    if (reducedMotion()) return; // still frame
    loaderSubs.add(setT);
    if (!loaderTimer) loaderTimer = setInterval(() => { loaderTick++; loaderSubs.forEach(fn => fn(loaderTick)); }, LOAD_STEP_MS);
    return () => {
      loaderSubs.delete(setT);
      if (!loaderSubs.size) { clearInterval(loaderTimer); loaderTimer = null; }
    };
  }, []);
  return t;
}

// cells: how many characters wide; className: colour/size (emerald by default)
export function AsciiLoader({ cells = 5, className = 'text-emerald-400' }) {
  const t = useLoaderTick();
  const top = LOAD_RAMP.length - 1, period = top * 2;
  let chars = '';
  for (let i = 0; i < cells; i++) {
    const k = (((t + top - i * 2) % period) + period) % period; // ping-pong through the ramp
    chars += LOAD_RAMP[k <= top ? k : period - k];
  }
  return (
    <span aria-hidden="true" className={`inline-block font-mono font-bold leading-none whitespace-pre tracking-[0.15em] [text-shadow:0_0_6px_rgba(16,185,129,0.6)] ${className}`}>
      {chars}
    </span>
  );
}

// Loading state: a mono label with the ASCII loader after it
export function TermLoading({ label = 'Loading', className = 'py-10' }) {
  return (
    <p role="status" className={`flex items-center justify-center gap-2.5 font-mono text-[11px] text-zinc-500 ${className}`}>
      {label}<AsciiLoader />
    </p>
  );
}

// Busy: a button's in-progress label: the text, then the ASCII loader (no "…")
export function Busy({ label, className = 'text-emerald-400' }) {
  return <>{label}<AsciiLoader cells={3} className={className} /></>;
}

// Badge: small mono tag; tone picks the colour
const BADGE_TONES = {
  zinc: 'border-zinc-700 bg-zinc-800/60 text-zinc-300',
  red: 'border-red-500/40 bg-red-500/10 text-red-300',
  blue: 'border-sky-500/40 bg-sky-500/10 text-sky-300',
  orange: 'border-orange-500/40 bg-orange-500/10 text-orange-300',
  green: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
  amber: 'border-amber-500/40 bg-amber-500/10 text-amber-300',
  violet: 'border-violet-500/40 bg-violet-500/10 text-violet-300',
};
// Badge colour per role (user has no badge)
export const ROLE_TONE = { developer: 'violet', admin: 'red', moderator: 'blue' };
export const isAdminRole = role => role === 'admin' || role === 'developer';
export const isStaffRole = role => isAdminRole(role) || role === 'moderator';
export function Badge({ tone = 'zinc', children }) {
  return <span className={`inline-flex items-center px-1.5 py-px rounded border font-mono text-[10px] uppercase tracking-wider ${BADGE_TONES[tone] || BADGE_TONES.zinc}`}>{children}</span>;
}
