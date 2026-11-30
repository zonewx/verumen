import { useState } from 'react';
import { Panel, TermLoading, termBtn, termBtnGo } from './term';
import { useTrades, normalize, tradeYears, yearSummary, fmtUSD, fmtSigned, fmtPct, toCSV, downloadFile, isoDay } from './financeData';

// Finance → Yearly summary: what was bought, sold and held in one calendar year, with realised gains and losses.
// Export as CSV, or print / save as PDF (a clean report opens in a new window).

const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function printReport(year, sum, username) {
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Verumen ${year} summary</title>
<style>
  body{font:12px/1.5 -apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#111;margin:32px}
  h1{font-size:18px;margin:0 0 2px} h2{font-size:13px;margin:22px 0 6px;text-transform:uppercase;letter-spacing:.08em}
  .muted{color:#666} table{width:100%;border-collapse:collapse} th,td{text-align:left;padding:4px 6px;border-bottom:1px solid #ddd}
  th{font-size:10px;text-transform:uppercase;letter-spacing:.06em;color:#555} td.n,th.n{text-align:right;font-variant-numeric:tabular-nums}
  .grid{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-top:14px} .box{border:1px solid #ddd;border-radius:6px;padding:8px}
  .box b{display:block;font-size:15px;margin-top:2px}
</style></head><body>
<h1>Verumen · ${year} summary</h1>
<p class="muted">${esc(username)} · generated ${esc(new Date().toLocaleString())} · all amounts in USD as entered</p>
<div class="grid">
  <div class="box">Bought<b>${sum.purchases.length} · ${fmtUSD(sum.spent)}</b></div>
  <div class="box">Sold<b>${sum.sales.length} · ${fmtUSD(sum.proceeds)}</b></div>
  <div class="box">Realised P&amp;L<b>${fmtSigned(sum.realised)}</b></div>
  <div class="box">Held at year end<b>${sum.holding.length} · ${fmtUSD(sum.holdingCost)}</b></div>
</div>
<h2>Sales</h2>
${sum.sales.length ? `<table><thead><tr><th>Sold</th><th>Item</th><th>Bought</th><th class="n">Cost</th><th class="n">Sale</th><th class="n">Gain</th><th class="n">Days held</th></tr></thead><tbody>
${sum.sales.map(t => `<tr><td>${isoDay(t.sold)}</td><td>${esc(t.name)}</td><td>${isoDay(t.bought)}</td><td class="n">${fmtUSD(t.cost)}</td><td class="n">${fmtUSD(t.proceeds)}</td><td class="n">${fmtSigned(t.gain)}</td><td class="n">${t.heldDays ?? ''}</td></tr>`).join('')}
</tbody></table>` : '<p class="muted">No sales this year.</p>'}
<h2>Purchases</h2>
${sum.purchases.length ? `<table><thead><tr><th>Bought</th><th>Item</th><th>Exterior</th><th class="n">Cost</th></tr></thead><tbody>
${sum.purchases.map(t => `<tr><td>${isoDay(t.bought)}</td><td>${esc(t.name)}</td><td>${esc(t.exterior)}</td><td class="n">${fmtUSD(t.cost)}</td></tr>`).join('')}
</tbody></table>` : '<p class="muted">No purchases this year.</p>'}
<script>window.onload=()=>{window.print()}</script>
</body></html>`;
  const w = window.open('', '_blank');
  if (!w) return false;
  w.document.open(); w.document.write(html); w.document.close();
  return true;
}

function Table({ head, rows, empty }) {
  if (!rows.length) return <p className="px-4 py-6 text-center text-sm text-zinc-500">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-zinc-800/90">
            {head.map(([label, right]) => <th key={label} className={`px-4 py-2 font-mono text-[10px] uppercase tracking-[0.15em] text-zinc-500 font-normal ${right ? 'text-right' : 'text-left'}`}>{label}</th>)}
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-800/60">{rows}</tbody>
      </table>
    </div>
  );
}
// Figure tile: label, value, and a short line underneath
function Tile({ label, value, sub, tone = 'text-zinc-100' }) {
  return (
    <div className="rounded-lg border border-zinc-800/80 bg-zinc-900/60 px-3 py-2.5">
      <p className="font-mono text-[10px] uppercase tracking-[0.15em] text-zinc-500 mb-1 truncate">{label}</p>
      <p className={`font-mono text-2xl ${tone}`}>{value}</p>
      {sub && <p className="font-mono text-[10px] text-zinc-500 mt-1">{sub}</p>}
    </div>
  );
}
const td = 'px-4 py-2 whitespace-nowrap';
const tdNum = `${td} text-right font-mono text-xs tabular-nums`;

export default function FinanceSummary({ authUsername }) {
  const { items, error, loading } = useTrades();
  const trades = normalize(items);
  const years = tradeYears(trades);
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [popupBlocked, setPopupBlocked] = useState(false);

  if (loading) return <Panel title="Yearly summary" flush><TermLoading label="Loading your trades" className="py-12" /></Panel>;
  if (error) return <Panel title="Yearly summary"><p className="text-sm text-red-300">{error}</p></Panel>;

  const sum = yearSummary(trades, year);

  const exportCSV = () => {
    const rows = [['Type', 'Date', 'Item', 'Exterior', 'Bought on', 'Cost (USD)', 'Sale (USD)', 'Gain (USD)', 'Return %', 'Days held']];
    sum.purchases.forEach(t => rows.push(['Buy', isoDay(t.bought), t.name, t.exterior, isoDay(t.bought), t.cost.toFixed(2), '', '', '', '']));
    sum.sales.forEach(t => rows.push(['Sell', isoDay(t.sold), t.name, t.exterior, isoDay(t.bought), t.cost.toFixed(2), t.proceeds.toFixed(2), t.gain.toFixed(2), t.returnPct != null ? t.returnPct.toFixed(1) : '', t.heldDays ?? '']));
    downloadFile(`verumen-${year}-trades.csv`, toCSV(rows));
  };

  return (
    <div className="flex flex-col gap-4">
      <Panel title="Yearly summary" right={<span className="font-mono">all amounts USD</span>}>
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Year">
            {years.map(y => (
              <button key={y} onClick={() => setYear(y)} aria-pressed={y === year}
                className={`${y === year ? termBtnGo : termBtn} px-3 py-1.5`}>{y}</button>
            ))}
          </div>
          <div className="flex gap-2">
            <button onClick={exportCSV} className={`${termBtn} px-3 py-1.5`}>Export CSV</button>
            <button onClick={() => setPopupBlocked(!printReport(year, sum, authUsername))} className={`${termBtn} px-3 py-1.5`}>Print / PDF</button>
          </div>
        </div>
        {popupBlocked && <p className="mt-3 text-xs text-amber-300">Your browser blocked the report window. Allow pop-ups for this site and try again.</p>}
      </Panel>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Tile label="Bought" value={fmtUSD(sum.spent)} sub={`${sum.purchases.length} ${sum.purchases.length === 1 ? 'item' : 'items'}`} />
        <Tile label="Sold" value={fmtUSD(sum.proceeds)} sub={`${sum.sales.length} ${sum.sales.length === 1 ? 'item' : 'items'} · cost ${fmtUSD(sum.costBasis)}`} />
        <Tile label="Realised P&L" value={fmtSigned(sum.realised)} sub={`gains ${fmtUSD(sum.totalGains)} · losses ${fmtUSD(Math.abs(sum.totalLosses))}`}
          tone={sum.realised > 0 ? 'text-emerald-400' : sum.realised < 0 ? 'text-red-400' : 'text-zinc-100'} />
        <Tile label="Held at year end" value={fmtUSD(sum.holdingCost)} sub={`${sum.holding.length} ${sum.holding.length === 1 ? 'item' : 'items'} at cost`} />
      </div>

      <Panel title={`Sales in ${year}`} right={`${sum.sales.length}`} flush>
        <Table empty={`No sales in ${year}.`}
          head={[['Sold'], ['Item'], ['Bought'], ['Cost', 1], ['Sale', 1], ['Gain', 1], ['Return', 1], ['Days', 1]]}
          rows={sum.sales.map(t => (
            <tr key={t.id} className="hover:bg-zinc-900/50">
              <td className={`${td} font-mono text-xs text-zinc-400`}>{isoDay(t.sold)}</td>
              <td className={`${td} text-zinc-200 max-w-[16rem] truncate`} title={t.name}>{t.name}</td>
              <td className={`${td} font-mono text-xs text-zinc-500`}>{isoDay(t.bought)}</td>
              <td className={`${tdNum} text-zinc-300`}>{fmtUSD(t.cost)}</td>
              <td className={`${tdNum} text-zinc-300`}>{fmtUSD(t.proceeds)}</td>
              <td className={`${tdNum} ${t.gain > 0 ? 'text-emerald-400' : t.gain < 0 ? 'text-red-400' : 'text-zinc-300'}`}>{fmtSigned(t.gain)}</td>
              <td className={`${tdNum} text-zinc-400`}>{fmtPct(t.returnPct)}</td>
              <td className={`${tdNum} text-zinc-500`}>{t.heldDays ?? '—'}</td>
            </tr>
          ))} />
      </Panel>

      <Panel title={`Purchases in ${year}`} right={`${sum.purchases.length}`} flush>
        <Table empty={`No purchases in ${year}.`}
          head={[['Bought'], ['Item'], ['Exterior'], ['Cost', 1], ['Status', 1]]}
          rows={sum.purchases.map(t => (
            <tr key={t.id} className="hover:bg-zinc-900/50">
              <td className={`${td} font-mono text-xs text-zinc-400`}>{isoDay(t.bought)}</td>
              <td className={`${td} text-zinc-200 max-w-[16rem] truncate`} title={t.name}>{t.name}</td>
              <td className={`${td} text-xs text-zinc-500`}>{t.exterior || '—'}</td>
              <td className={`${tdNum} text-zinc-300`}>{fmtUSD(t.cost)}</td>
              <td className={`${tdNum} text-zinc-500`}>{t.sold ? `sold ${isoDay(t.sold)}` : 'holding'}</td>
            </tr>
          ))} />
      </Panel>
    </div>
  );
}
