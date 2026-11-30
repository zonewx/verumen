import { Link, Navigate, useParams } from 'react-router-dom';
import { Panel } from './term';
import FinancePerformance from './FinancePerformance';
import FinanceSummary from './FinanceSummary';
import FinanceDocuments from './FinanceDocuments';

// Finance: reports and records across what you track (today: the skins trade registry). Each section lives at
// /finance/<key> and is listed on the left, like the Skins and Admin pages. Add a section by adding it here.
const SECTIONS = [
  { key: 'performance', label: 'Performance', Component: FinancePerformance },
  { key: 'summary', label: 'Yearly summary', Component: FinanceSummary },
  { key: 'documents', label: 'Documents', Component: FinanceDocuments },
];

export default function Finance({ authUsername }) {
  const { section } = useParams();
  const current = SECTIONS.find(s => s.key === section);
  if (!current) return <Navigate to="/finance/performance" replace />;
  const { Component } = current;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto text-white">
      <div className="max-w-6xl mx-auto px-6 py-8 flex flex-col lg:flex-row gap-4 items-stretch lg:items-start">
        <div className="flex-1 min-w-0"><Component authUsername={authUsername} /></div>

        {/* Section list: on the left from lg up (order-first), above the content on smaller screens */}
        <aside className="order-first w-full lg:w-60 shrink-0 lg:sticky lg:top-8">
          <Panel title="Finance" flush>
            <nav className="divide-y divide-zinc-800/70">
              {SECTIONS.map(s => {
                const active = s.key === section;
                return (
                  <Link key={s.key} to={`/finance/${s.key}`} aria-current={active ? 'page' : undefined}
                    className={`flex items-center justify-between px-4 py-2 font-mono text-xs transition ${active ? 'bg-emerald-500/10 text-emerald-200 shadow-[inset_2px_0_0_rgba(16,185,129,0.8)]' : 'text-zinc-300 hover:bg-zinc-900/60 hover:text-white'}`}>
                    {s.label}
                  </Link>
                );
              })}
            </nav>
          </Panel>
        </aside>
      </div>
    </div>
  );
}
