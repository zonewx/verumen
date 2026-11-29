import { Component } from 'react';
import { IconAlert } from './icons';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, info) {
    console.error('[ErrorBoundary]', error.message, info.componentStack);
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      // Plain classes only (no shared components), so this screen still renders if something else is broken
      <div className="flex h-screen items-center justify-center bg-[#0e0e10] text-white">
        <div className="w-full max-w-md mx-4 rounded-xl border border-zinc-800/90 bg-zinc-950/70 shadow-xl shadow-black/30 overflow-hidden">
          <div className="flex items-center gap-2 px-4 h-9 border-b border-zinc-800/90 font-mono text-[10px] uppercase tracking-[0.2em] text-zinc-300 select-none">
            <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.8)]" />Error
          </div>
          <div className="p-6 text-center">
            <div className="flex justify-center mb-3 text-amber-400"><IconAlert size={28} strokeWidth={1.75} /></div>
            <h2 className="text-base font-semibold mb-1.5">Something went wrong</h2>
            <p className="text-sm mb-5 text-zinc-500">
              An unexpected error occurred. Refreshing the page usually fixes it.
            </p>
            {this.state.error?.message && (
              <p className="font-mono text-[11px] mb-5 px-3 py-2 rounded-lg border border-zinc-800 bg-zinc-900/70 text-zinc-400 break-words text-left">
                {this.state.error.message}
              </p>
            )}
            <button
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-emerald-500/40 bg-emerald-500/10 font-mono text-[11px] text-emerald-300 hover:bg-emerald-500/20 hover:text-emerald-200 transition">
              Refresh page
            </button>
          </div>
        </div>
      </div>
    );
  }
}
