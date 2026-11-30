import { useEffect, useRef, useState } from 'react';
import { Panel, Stat, TermLoading, termBtn, termBtnGo } from './term';
import { useTrades, normalize, closedTrades, monthlyRealised, cumulativeRealised, fmtSigned, fmtPct, isoDay } from './financeData';

// Finance → Performance: how closed trades have done. Headline numbers, realised P&L per month (gains above the
// zero line, losses below it, so the sign never depends on colour), the running total over time, and the best
// and worst trades. One time-range control above everything.

const GAIN = '#10b981', LOSS = '#ef4444';
const GRID = 'rgba(63,63,70,0.55)';          // hairline, one step off the surface
const AXIS_TEXT = '#71717a';                 // zinc-500 text token
const RANGES = [['all', 'All time'], ['12m', 'Last 12 months'], ['ytd', 'This year']];

// Clean axis ticks covering [min, max] (always including 0)
function niceTicks(min, max, count = 4) {
  const lo = Math.min(0, min), hi = Math.max(0, max);
  const span = hi - lo || 1;
  const raw = span / count, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) || 10 * mag;
  const start = Math.floor(lo / step) * step, end = Math.ceil(hi / step) * step;
  const ticks = [];
  for (let v = start; v <= end + step / 2; v += step) ticks.push(Math.round(v * 100) / 100);
  return ticks;
}
const tickLabel = v => {
  const a = Math.abs(v), s = v < 0 ? '-' : '';
  return a >= 10000 ? `${s}$${(a / 1000).toFixed(a % 1000 ? 1 : 0)}K` : `${s}$${a.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
};

// Width of the chart's container, kept up to date
function useWidth() {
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

function Tooltip({ x, y, width, children }) {
  if (x == null) return null;
  const left = Math.min(Math.max(x, 70), width - 70);
  return (
    <div className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-md border border-zinc-700 bg-zinc-950/95 px-2.5 py-1.5 shadow-xl shadow-black/50 whitespace-nowrap"
      style={{ left, top: y - 8 }}>
      {children}
    </div>
  );
}

const PAD = { top: 12, right: 12, bottom: 26, left: 56 };
const H = 220;

// Realised P&L per month: columns from the zero line, 4px rounded at the data end, square at the baseline
function MonthlyChart({ months }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const values = months.map(m => m.value);
  const ticks = niceTicks(Math.min(...values, 0), Math.max(...values, 0));
  const lo = ticks[0], hi = ticks[ticks.length - 1];
  const plotW = Math.max(0, width - PAD.left - PAD.right), plotH = H - PAD.top - PAD.bottom;
  const y = v => PAD.top + plotH - ((v - lo) / (hi - lo || 1)) * plotH;
  const band = months.length ? plotW / months.length : 0;
  const barW = Math.max(2, Math.min(24, band - 2));    // capped at 24px, with at least a 2px gap between bars
  const zero = y(0);
  const labelEvery = Math.max(1, Math.ceil(months.length / Math.max(1, Math.floor(plotW / 44))));
  // The first label of each year carries the year ("Feb 26"), so the axis shows where a new year starts
  const labelled = months.map((m, i) => i % labelEvery === 0);
  const showYear = months.map((m, i) => labelled[i] && !months.slice(0, i).some((p, j) => labelled[j] && p.date.getFullYear() === m.date.getFullYear()));
  const bar = (x, v) => {
    const top = y(Math.max(v, 0)), bottom = y(Math.min(v, 0));
    const h = bottom - top;
    if (h < 0.5) return null;
    const r = Math.min(4, h, barW / 2);
    return v >= 0
      ? `M${x},${bottom} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${bottom} Z`
      : `M${x},${top} H${x + barW} V${bottom - r} Q${x + barW},${bottom} ${x + barW - r},${bottom} H${x + r} Q${x},${bottom} ${x},${bottom - r} Z`;
  };
  const h = hover != null ? months[hover] : null;
  return (
    <div ref={ref} className="relative">
      {width > 0 && (
        <svg width={width} height={H} role="img" aria-label="Realised profit and loss per month">
          {ticks.map(t => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'rgba(113,113,122,0.8)' : GRID} strokeWidth="1" />
              <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize="10" fill={AXIS_TEXT} fontFamily="ui-monospace, monospace" style={{ fontVariantNumeric: 'tabular-nums' }}>{tickLabel(t)}</text>
            </g>
          ))}
          {months.map((m, i) => {
            const x = PAD.left + i * band + (band - barW) / 2;
            const d = bar(x, m.value);
            return (
              <g key={m.key}>
                {d && <path d={d} fill={m.value >= 0 ? GAIN : LOSS} opacity={hover == null || hover === i ? 1 : 0.45} />}
                {labelled[i] && (
                  <text x={PAD.left + i * band + band / 2} y={H - 8} textAnchor="middle" fontSize="10" fill={AXIS_TEXT} fontFamily="ui-monospace, monospace">
                    {m.date.toLocaleDateString('en-US', { month: 'short' })}{showYear[i] ? ` ${String(m.date.getFullYear()).slice(2)}` : ''}
                  </text>
                )}
                {/* Hit target: the whole column of the band, bigger than the bar */}
                <rect x={PAD.left + i * band} y={PAD.top} width={band} height={plotH} fill="transparent"
                  onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />
              </g>
            );
          })}
          <line x1={PAD.left} x2={width - PAD.right} y1={zero} y2={zero} stroke="rgba(113,113,122,0.8)" strokeWidth="1" pointerEvents="none" />
        </svg>
      )}
      {h && (
        <Tooltip x={PAD.left + hover * band + band / 2} y={y(Math.max(h.value, 0))} width={width}>
          <p className="font-mono text-[10px] uppercase tracking-[0.15em] text-zinc-500">{h.date.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</p>
          <p className="font-mono text-sm text-zinc-100">{fmtSigned(h.value)}</p>
          <p className="font-mono text-[10px] text-zinc-500">{h.count} {h.count === 1 ? 'sale' : 'sales'}</p>
        </Tooltip>
      )}
    </div>
  );
}

// Running total of realised P&L: a 2px step line (it only changes on a sale) over a 10% wash, crosshair on hover
function CumulativeChart({ points }) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState(null);
  const values = points.map(p => p.value);
  const ticks = niceTicks(Math.min(...values, 0), Math.max(...values, 0));
  const lo = ticks[0], hi = ticks[ticks.length - 1];
  const plotW = Math.max(0, width - PAD.left - PAD.right), plotH = H - PAD.top - PAD.bottom;
  const t0 = points[0].date.getTime(), t1 = Math.max(points[points.length - 1].date.getTime(), t0 + 1);
  const x = d => PAD.left + ((d.getTime() - t0) / (t1 - t0)) * plotW;
  const y = v => PAD.top + plotH - ((v - lo) / (hi - lo || 1)) * plotH;
  let line = `M${x(points[0].date)},${y(points[0].value)}`;
  for (let i = 1; i < points.length; i++) line += ` H${x(points[i].date)} V${y(points[i].value)}`;
  const area = `${line} V${y(0)} H${x(points[0].date)} Z`;
  const final = points[points.length - 1].value;
  const color = final >= 0 ? GAIN : LOSS;
  // x-axis: start, middle and end dates
  const xTicks = [points[0].date, new Date((t0 + t1) / 2), points[points.length - 1].date];
  const onMove = e => {
    const rect = e.currentTarget.getBoundingClientRect();
    const mx = e.clientX - rect.left;
    let best = 0;
    points.forEach((p, i) => { if (x(p.date) <= mx + 0.5) best = i; });
    setHover(best);
  };
  const hp = hover != null ? points[hover] : null;
  return (
    <div ref={ref} className="relative">
      {width > 0 && (
        <svg width={width} height={H} role="img" aria-label="Running total of realised profit and loss">
          {ticks.map(t => (
            <g key={t}>
              <line x1={PAD.left} x2={width - PAD.right} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'rgba(113,113,122,0.8)' : GRID} strokeWidth="1" />
              <text x={PAD.left - 8} y={y(t)} dy="0.32em" textAnchor="end" fontSize="10" fill={AXIS_TEXT} fontFamily="ui-monospace, monospace" style={{ fontVariantNumeric: 'tabular-nums' }}>{tickLabel(t)}</text>
            </g>
          ))}
          {xTicks.map((d, i) => (
            <text key={i} x={x(d)} y={H - 8} textAnchor={i === 0 ? 'start' : i === 2 ? 'end' : 'middle'} fontSize="10" fill={AXIS_TEXT} fontFamily="ui-monospace, monospace">
              {d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: '2-digit' })}
            </text>
          ))}
          <path d={area} fill={color} opacity="0.1" />
          <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          {/* End marker with a surface ring, and the end value as the one direct label */}
          <circle cx={x(points[points.length - 1].date)} cy={y(final)} r="4" fill={color} stroke="#0c0c0e" strokeWidth="2" />
          {hp && (
            <g pointerEvents="none">
              <line x1={x(hp.date)} x2={x(hp.date)} y1={PAD.top} y2={PAD.top + plotH} stroke="rgba(161,161,170,0.5)" strokeWidth="1" />
              <circle cx={x(hp.date)} cy={y(hp.value)} r="4" fill={color} stroke="#0c0c0e" strokeWidth="2" />
            </g>
          )}
          <rect x={PAD.left} y={PAD.top} width={plotW} height={plotH} fill="transparent" onMouseMove={onMove} onMouseLeave={() => setHover(null)} />
        </svg>
      )}
      {hp && (
        <Tooltip x={x(hp.date)} y={y(hp.value)} width={width}>
          <p className="font-mono text-[10px] uppercase tracking-[0.15em] text-zinc-500">{isoDay(hp.date)}</p>
          <p className="font-mono text-sm text-zinc-100">{fmtSigned(hp.value)} total</p>
          {hp.trade && <p className="font-mono text-[10px] text-zinc-400 max-w-[14rem] truncate">{hp.trade.name} · {fmtSigned(hp.trade.gain)}</p>}
        </Tooltip>
      )}
    </div>
  );
}

function TradeList({ title, trades }) {
  return (
    <Panel title={title} flush className="flex-1 min-w-0">
      {!trades.length ? <p className="px-4 py-6 text-center text-sm text-zinc-500">No closed trades yet.</p> : (
        <ul className="divide-y divide-zinc-800/70">
          {trades.map(t => (
            <li key={t.id} className="flex items-center gap-3 px-4 py-2.5">
              {t.iconUrl ? <img src={t.iconUrl} alt="" className="w-10 h-7 object-contain shrink-0" /> : <span className="w-10 h-7 shrink-0" />}
              <span className="flex-1 min-w-0">
                <span className="block text-sm text-zinc-200 truncate" title={t.name}>{t.name}</span>
                <span className="block font-mono text-[10px] text-zinc-500">sold {isoDay(t.sold)} · held {t.heldDays}d</span>
              </span>
              <span className="text-right shrink-0">
                <span className={`block font-mono text-sm ${t.gain > 0 ? 'text-emerald-400' : t.gain < 0 ? 'text-red-400' : 'text-zinc-300'}`}>{fmtSigned(t.gain)}</span>
                <span className="block font-mono text-[10px] text-zinc-500">{fmtPct(t.returnPct)}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export default function FinancePerformance() {
  const { items, error, loading } = useTrades();
  const [range, setRange] = useState('all');
  if (loading) return <Panel title="Performance" flush><TermLoading label="Loading your trades" className="py-12" /></Panel>;
  if (error) return <Panel title="Performance"><p className="text-sm text-red-300">{error}</p></Panel>;

  const now = new Date();
  const allClosed = closedTrades(normalize(items));
  const from = range === 'ytd' ? new Date(now.getFullYear(), 0, 1)
    : range === '12m' ? new Date(now.getFullYear(), now.getMonth() - 11, 1)
    : allClosed.length ? new Date(Math.min(...allClosed.map(t => t.sold.getTime()))) : new Date(now.getFullYear(), now.getMonth(), 1);
  const closed = allClosed.filter(t => t.sold >= from);

  const realised = closed.reduce((n, t) => n + t.gain, 0);
  const wins = closed.filter(t => t.gain > 0).length;
  const withPct = closed.filter(t => t.returnPct != null);
  const avgReturn = withPct.length ? withPct.reduce((n, t) => n + t.returnPct, 0) / withPct.length : null;
  const avgDays = closed.length ? Math.round(closed.reduce((n, t) => n + (t.heldDays || 0), 0) / closed.length) : null;
  const months = monthlyRealised(closed, from, now);
  const points = cumulativeRealised(closed);
  const byGain = [...closed].sort((a, b) => b.gain - a.gain);

  return (
    <div className="flex flex-col gap-4">
      {/* Time range: one control for everything below */}
      <div className="flex flex-wrap gap-1.5" role="group" aria-label="Time range">
        {RANGES.map(([k, label]) => (
          <button key={k} onClick={() => setRange(k)} aria-pressed={range === k} className={`${range === k ? termBtnGo : termBtn} px-3 py-1.5`}>{label}</button>
        ))}
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-lg border border-zinc-800/80 bg-zinc-900/60 px-3 py-2.5">
          <p className="font-mono text-[10px] uppercase tracking-[0.15em] text-zinc-500 mb-1">Realised P&amp;L</p>
          <p className={`font-mono text-2xl ${realised > 0 ? 'text-emerald-400' : realised < 0 ? 'text-red-400' : 'text-zinc-100'}`}>{fmtSigned(realised)}</p>
          <p className="font-mono text-[10px] text-zinc-500 mt-1">{closed.length} closed {closed.length === 1 ? 'trade' : 'trades'}</p>
        </div>
        <Stat label="Win rate" value={closed.length ? `${Math.round((wins / closed.length) * 100)}%` : '—'} big />
        <Stat label="Average return" value={fmtPct(avgReturn)} big />
        <Stat label="Average time held" value={avgDays != null ? `${avgDays} days` : '—'} big />
      </div>

      {closed.length === 0 ? (
        <Panel title="Charts"><p className="py-6 text-center text-sm text-zinc-500">No sales in this period yet. Charts appear once you've sold something.</p></Panel>
      ) : (
        <>
          <Panel title="Realised P&L per month" right="gains above the line, losses below">
            <MonthlyChart months={months} />
          </Panel>
          <Panel title="Realised P&L over time" right={<span className="font-mono">{fmtSigned(realised)}</span>}>
            <CumulativeChart points={points} />
          </Panel>
        </>
      )}

      <div className="flex flex-col lg:flex-row gap-4 items-stretch lg:items-start">
        <TradeList title="Best trades" trades={byGain.filter(t => t.gain > 0).slice(0, 5)} />
        <TradeList title="Worst trades" trades={byGain.filter(t => t.gain < 0).reverse().slice(0, 5)} />
      </div>
    </div>
  );
}
