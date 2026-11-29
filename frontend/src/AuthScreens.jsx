import { useState, useEffect } from 'react';
import { TermLoading, BrandTile } from './term';

// Pieces of the logged-out screens that are also shown elsewhere (the admin panel previews them).

// The card behind every logged-out screen (sign in, create account, password reset, email verification…).
// The V logo sits at the top of each one. Every version is the same size: the body's min-height is the height
// of the tallest one (create account); forms start under the logo with their links at the bottom, status screens are centred. Measured in rem, so it
// scales with the root font size like everything else (mobile has more vertical padding, hence the larger value).
export function AuthCard({ center = false, children }) {
  return (
    <div data-ascii-quiet className="relative w-full rounded-xl border border-zinc-800/90 bg-zinc-950/70 backdrop-blur-md shadow-2xl shadow-black/60 overflow-hidden">
      <div className="flex items-center px-4 h-9 border-b border-zinc-800/90 font-mono text-[10px] uppercase tracking-[0.2em] select-none">
        <span className="flex items-center gap-2 text-zinc-300">
          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.8)]" />
          Verumen
        </span>
      </div>
      <div className={`flex flex-col min-h-[30.25rem] sm:min-h-[30rem] px-5 pt-7 pb-7 sm:pb-6 ${center ? 'text-center' : ''}`}>
        {/* Logo pinned near the top. Forms run down from under it (a footer with mt-auto sits at the bottom);
            status screens (center) are centred in the space below it. */}
        <BrandTile className="mx-auto shrink-0 w-12 h-12 rounded-xl text-2xl" />
        <div className={`flex-1 flex flex-col pt-4 ${center ? 'justify-center pb-4' : ''}`}>{children}</div>
      </div>
    </div>
  );
}

// `preview` ('loading' | 'success' | 'error') shows that state without calling the server (admin panel preview)
export function EmailVerifyView({ token, onDone, preview = null }) {
  const [status, setStatus] = useState(preview || 'loading');
  const [error, setError] = useState(preview === 'error' ? 'This verification link is invalid or has expired.' : '');
  useEffect(() => {
    if (preview) return;
    fetch('/api/auth/verify-email', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) })
      .then(r => r.json()).then(d => { if (d.success) setStatus('success'); else { setStatus('error'); setError(d.error); } })
      .catch(() => { setStatus('error'); setError('Connection error.'); });
  }, []);
  if (status === 'loading') return (
    <TermLoading label="Verifying your email" className="py-6" />
  );
  const ok = status === 'success';
  return (
    <>
      <div className={`w-11 h-11 rounded-full border flex items-center justify-center mx-auto mb-4 ${ok ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400' : 'border-red-500/40 bg-red-500/10 text-red-400'}`}>
        {ok
          ? <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7"/></svg>
          : <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth="2"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12"/></svg>}
      </div>
      <h1 className="text-base font-semibold text-white tracking-tight mb-1">{ok ? 'Email verified' : 'Verification failed'}</h1>
      <p className="font-mono text-[11px] text-zinc-500 mb-5">{ok ? 'your email address has been confirmed' : (error || 'this link is invalid or has expired')}</p>
      <button onClick={onDone} className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-semibold py-2.5 rounded-lg transition text-sm">
        {ok ? 'Sign in' : 'Back to sign in'}
      </button>
    </>
  );
}

