import { Link, Navigate, useParams } from 'react-router-dom';
import { Panel, Dot, termCard } from './term';
import DevLoaders from './DevLoaders';
import DevShutdown from './DevShutdown';

// Developer-only tools, reached from Admin panel → Developer tools (lands on /developer/overview). Each tool is a
// section in the list on the left and lives at /developer/<key>. Add a tool by adding an entry to TOOLS.
const TOOLS = [
  { key: 'loadinganimations', label: 'Loading animations', desc: 'The loading animation in every size and every place it is used.', Component: DevLoaders },
  { key: 'emergencyshutdown', label: 'Emergency shutdown', desc: 'Lock the whole site in an emergency, and unlock it again.', Component: DevShutdown, danger: true },
];

// Landing page: what's here, with a row per tool
function DevOverview() {
  return (
    <Panel title="Developer tools" right={`${TOOLS.length} ${TOOLS.length === 1 ? 'tool' : 'tools'}`} flush>
      <p className="px-4 py-3 text-xs text-zinc-500 border-b border-zinc-800/90">
        Tools for building and checking Verumen. Only accounts with the developer role can open these pages.
      </p>
      <div className="divide-y divide-zinc-800/70">
        {TOOLS.map(t => (
          <Link key={t.key} to={`/developer/${t.key}`} className="flex items-center justify-between gap-4 px-4 py-3 hover:bg-zinc-900/60 transition group">
            <span className="min-w-0">
              <span className={`block font-mono text-xs ${t.danger ? 'text-red-400 group-hover:text-red-300' : 'text-zinc-200 group-hover:text-white'}`}>{t.label}</span>
              <span className="block text-xs text-zinc-500 mt-0.5">{t.desc}</span>
            </span>
            <span className="font-mono text-[11px] text-zinc-600 group-hover:text-zinc-300 shrink-0">/developer/{t.key} →</span>
          </Link>
        ))}
      </div>
    </Panel>
  );
}

const SECTIONS = [{ key: 'overview', label: 'Overview', Component: DevOverview }, ...TOOLS];

export default function DevTools({ userRole }) {
  const { tool } = useParams();

  // Admins see the Developer tools entry in the admin panel, but only developers can open it
  if (userRole !== 'developer') {
    return (
      <div className="flex-1 min-h-0 overflow-y-auto text-white">
        <div className="max-w-md mx-auto px-6 py-24">
          <div className={`${termCard} overflow-hidden`}>
            <div className="flex items-center gap-2 px-4 h-9 border-b border-zinc-800/90 font-mono text-[10px] uppercase tracking-[0.2em] text-zinc-300 select-none">
              <Dot className="bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.8)]" />Developer tools
            </div>
            <div className="p-6 text-center">
              <p className="font-mono text-xs text-zinc-300 mb-1.5">developer role required</p>
              <p className="text-sm text-zinc-500">Developer tools are only available to accounts with the developer role.</p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const current = SECTIONS.find(t => t.key === tool);
  if (!current) return <Navigate to="/developer/overview" replace />;
  const { Component } = current;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto text-white">
      <div className="max-w-5xl mx-auto px-6 py-8 flex flex-col lg:flex-row gap-4 items-stretch lg:items-start">
        <div className="flex-1 min-w-0"><Component /></div>

        {/* Section list: on the left from lg up (order-first), above the content on smaller screens */}
        <aside className="order-first w-full lg:w-60 shrink-0 lg:sticky lg:top-8 flex flex-col gap-4">
          <Panel title="Developer tools" flush>
            <nav className="divide-y divide-zinc-800/70">
              {SECTIONS.map(t => {
                const active = t.key === tool;
                // Dangerous tools (Emergency shutdown) are red instead of emerald
                const tone = t.danger
                  ? (active ? 'bg-red-500/10 text-red-300 shadow-[inset_2px_0_0_rgba(239,68,68,0.8)]' : 'text-red-400 hover:bg-zinc-900/60 hover:text-red-300')
                  : (active ? 'bg-emerald-500/10 text-emerald-200 shadow-[inset_2px_0_0_rgba(16,185,129,0.8)]' : 'text-zinc-300 hover:bg-zinc-900/60 hover:text-white');
                return (
                  <Link key={t.key} to={`/developer/${t.key}`} aria-current={active ? 'page' : undefined}
                    className={`flex items-center justify-between px-4 py-2 font-mono text-xs transition ${tone}`}>
                    {t.label}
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
