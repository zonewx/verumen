import { PAD, GRID, BASELINE, AXIS_TEXT } from './chartKit';

// Chart components shared by Skins → Performance and Finance → Capital (helpers are in chartKit.js)

export function ChartTooltip({ x, y, width, children }) {
  if (x == null) return null;
  const left = Math.min(Math.max(x, 70), width - 70);
  return (
    <div className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-md border border-zinc-700 bg-zinc-950/95 px-2.5 py-1.5 shadow-xl shadow-black/50 whitespace-nowrap"
      style={{ left, top: y - 8 }}>
      {children}
    </div>
  );
}

// Horizontal grid lines with their value labels on the left
export function YGrid({ ticks, y, width, label }) {
  return ticks.map(t => (
    <g key={t}>
      <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? BASELINE : GRID} strokeWidth="1" />
      <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize="10" fill={AXIS_TEXT} fontFamily="ui-monospace, monospace" style={{ fontVariantNumeric: 'tabular-nums' }}>{label(t)}</text>
    </g>
  ));
}
