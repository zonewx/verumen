// Developer tools → Loading animations: the loading animation in every size and every place it's used.
import { AsciiLoader, TermLoading, Panel, termBtn, termBtnGo, termCard } from './term';

function Example({ title, note, children }) {
  return (
    <Panel title={title} bodyClassName="p-5">
      <div className="min-h-16 flex items-center justify-center">{children}</div>
      {note && <p className="mt-3 font-mono text-[11px] text-zinc-500 text-center">{note}</p>}
    </Panel>
  );
}

export default function DevLoaders() {
  return (
    <div className="flex flex-col gap-4">

        <div className="grid sm:grid-cols-2 gap-4">
          <Example title="Page / panel loading" note="TermLoading: feed, profile, holdings, admin…">
            <TermLoading label="loading feed…" className="py-2" />
          </Example>

          <Example title="App start / auth check" note="full-screen loader, 7 cells">
            <AsciiLoader cells={7} className="text-emerald-400 text-lg" />
          </Example>

          <Example title="Login buttons" note="Sign in · Create account · Send reset link">
            <button className="w-56 bg-emerald-600 text-white font-semibold py-2.5 rounded-lg text-sm">
              <span className="flex items-center justify-center gap-2">Signing in…<AsciiLoader cells={3} className="text-white" /></span>
            </button>
          </Example>

          <Example title="Small buttons" note="Refresh (feed, inventory, log)">
            <div className="flex gap-2">
              <button className={`${termBtn} px-3 py-1.5`}>Refresh<AsciiLoader cells={3} /></button>
              <button className={`${termBtnGo} px-3 py-1.5`}>Saving<AsciiLoader cells={3} /></button>
            </div>
          </Example>

          <Example title="Inline" note="top-bar user search while searching">
            <div className="flex items-center gap-2 px-3 h-9 w-64 rounded-lg border bg-zinc-900/70 border-zinc-800">
              <span className="flex-1 font-mono text-xs text-white">adm</span>
              <AsciiLoader cells={3} className="text-emerald-400 text-[11px]" />
            </div>
          </Example>

          <Example title="Avatar upload" note="Edit profile, while processing a photo">
            <span className="relative w-24 h-24 rounded-full bg-zinc-800 border-4 border-zinc-700 flex items-center justify-center">
              <span className="absolute inset-0 rounded-full bg-black/60 flex items-center justify-center"><AsciiLoader cells={5} /></span>
            </span>
          </Example>
        </div>

        <div className={`${termCard} p-5`}>
          <p className="font-mono text-[10px] uppercase tracking-[0.15em] text-zinc-500 mb-4">Sizes and widths</p>
          <div className="flex flex-wrap items-end justify-around gap-6">
            {[3, 5, 7, 9].map(n => (
              <div key={n} className="flex flex-col items-center gap-2">
                <AsciiLoader cells={n} className="text-emerald-400 text-base" />
                <span className="font-mono text-[10px] text-zinc-600">{n} cells</span>
              </div>
            ))}
            {['text-xs', 'text-sm', 'text-xl', 'text-3xl'].map(sz => (
              <div key={sz} className="flex flex-col items-center gap-2">
                <AsciiLoader cells={5} className={`text-emerald-400 ${sz}`} />
                <span className="font-mono text-[10px] text-zinc-600">{sz}</span>
              </div>
            ))}
          </div>
        </div>
    </div>
  );
}
