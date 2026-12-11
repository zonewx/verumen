import { useEffect, useRef, useState } from 'react';

// Shared chart helpers (Skins → Performance, Finance → Capital): colours, sizes, axis ticks, container width,
// the bar shape and month labels. The matching components are in ChartParts.jsx. Every chart: thin marks,
// recessive grid and axis text, a tooltip on hover.

export const GAIN = '#10b981', LOSS = '#ef4444';
export const GRID = 'rgba(63,63,70,0.55)';          // hairline, one step off the surface
export const BASELINE = 'rgba(113,113,122,0.8)';    // the zero line
export const AXIS_TEXT = '#71717a';                 // zinc-500 text token
export const SURFACE = '#0c0c0e';                   // ring around markers
export const PAD = { top: 12, right: 12, bottom: 26, left: 56 };
export const H = 220;

// Clean axis ticks covering [min, max] (always including 0)
export function niceTicks(min, max, count = 4) {
  const lo = Math.min(0, min), hi = Math.max(0, max);
  const span = hi - lo || 1;
  const raw = span / count, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) || 10 * mag;
  const start = Math.floor(lo / step) * step, end = Math.ceil(hi / step) * step;
  const ticks = [];
  for (let v = start; v <= end + step / 2; v += step) ticks.push(Math.round(v * 100) / 100);
  return ticks;
}

// Width of the chart's container, kept up to date
export function useWidth() {
  const ref = useRef(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => setW(el.clientWidth));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

// A column from the zero line: 4px rounded at the data end, square at the baseline. y maps a value to pixels.
export function barPath(x, v, barW, y) {
  const top = y(Math.max(v, 0)), bottom = y(Math.min(v, 0));
  const h = bottom - top;
  if (h < 0.5) return null;
  const r = Math.min(4, h, barW / 2);
  return v >= 0
    ? `M${x},${bottom} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${bottom} Z`
    : `M${x},${top} H${x + barW} V${bottom - r} Q${x + barW},${bottom} ${x + barW - r},${bottom} H${x + r} Q${x},${bottom} ${x},${bottom - r} Z`;
}

// Which months get an x-axis label (about one per 44px), and which of those carry the year: the first labelled
// month of each year shows "Feb 26", so the axis shows where a new year starts
export function monthLabels(dates, plotW) {
  const every = Math.max(1, Math.ceil(dates.length / Math.max(1, Math.floor(plotW / 44))));
  const labelled = dates.map((d, i) => i % every === 0);
  const seen = new Set();
  return dates.map((d, i) => {
    if (!labelled[i]) return null;
    const y = d.getFullYear();
    const withYear = !seen.has(y);
    seen.add(y);
    return `${d.toLocaleDateString('en-US', { month: 'short' })}${withYear ? ` ${String(y).slice(2)}` : ''}`;
  });
}
