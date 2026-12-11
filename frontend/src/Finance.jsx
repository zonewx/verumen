import { Link, Navigate, useLocation, useParams } from 'react-router-dom';
import { Panel } from './term';
import { sideNavLayout, sideNavAside, sideNavMain } from './ui';
import FinanceCapital from './FinanceCapital';
import FinanceDocuments from './FinanceDocuments';

// Finance: private capital management, kept separate from Skins (the skin-trade reports live under Skins).
// Each section lives at /finance/<key> and is listed on the left, like the Skins and Admin pages. Add a section
// by adding it here.
const SECTIONS = [
  { key: 'assets', label: 'Asset management', Component: FinanceCapital },
  { key: 'documents', label: 'Documents', Component: FinanceDocuments },
];

export default function Finance({ authUsername }) {
  const { section } = useParams();
  const { search } = useLocation();
  // Asset management used to live at /finance/capital; old links (and their ?checkin=1) still land there
  if (section === 'capital') return <Navigate to={`/finance/assets${search}`} replace />;
  const current = SECTIONS.find(s => s.key === section);
  if (!current) return <Navigate to="/finance/assets" replace />;
  const { Component } = current;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto text-white">
      <div className={sideNavLayout}>
        <div className={sideNavMain}><Component authUsername={authUsername} /></div>

        {/* Section list: on the left from 1024px, above the content on phones (see sideNavLayout) */}
        <aside className={`${sideNavAside} lg:sticky lg:top-8`}>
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
