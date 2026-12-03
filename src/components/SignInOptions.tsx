/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React, { useState } from 'react';
import { Github, LogIn, Mail } from 'lucide-react';
import Orb from './Orb';
import type { SessionInfo } from './AccountSheet';

const here = () => (typeof window !== 'undefined' ? window.location.pathname || '/' : '/');


/** Google's "G", drawn in its colours, for the Continue with Google button. */
export const GoogleG = () => (
  <svg viewBox="0 0 48 48" className="w-4 h-4" aria-hidden="true">
    <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
    <path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
    <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
    <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
  </svg>
);

/** Google sign-in is paused while the studio moves to a web address Google accepts. Set to false to bring it back. */
export const GOOGLE_PAUSED = true;

/** Every way to sign in that this studio offers. Says nothing when none is set up. */
export default function SignInOptions({ session, wide = false, returnTo }: { session: SessionInfo | null; wide?: boolean; /** Where to come back to (default: this page). */ returnTo?: string }) {
  const target = returnTo ?? here();
  const back = () => `returnTo=${encodeURIComponent(target)}`;
  const offers = session?.signIn;
  const [email, setEmail] = useState('');
  const [state, setState] = useState<{ kind: 'idle' | 'sending' } | { kind: 'sent'; to: string } | { kind: 'error'; message: string }>({ kind: 'idle' });
  if (!session || (!offers?.google && !offers?.github && !offers?.email && !session.sso)) return null;
  const btn = `btn ${wide ? 'w-full' : 'btn-sm'} btn-secondary justify-center`;

  const sendLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setState({ kind: 'sending' });
    try {
      const r = await fetch('/api/auth/email/start', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, returnTo: target }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'The link couldn’t be sent.');
      setState({ kind: 'sent', to: email.trim() });
    } catch (err) {
      setState({ kind: 'error', message: (err as Error).message });
    }
  };

  return (
    <div className={`space-y-2 ${wide ? '' : 'pt-1'}`} data-agent="area-sign-in">
      <div className={wide ? 'space-y-2' : 'flex flex-wrap gap-2'}>
        {offers?.github && <a href={`/api/auth/github/login?${back()}`} className={`btn ${wide ? 'w-full' : 'btn-sm'} bg-label text-canvas hover:opacity-90 justify-center`} data-agent="sign-in-github"><Github className="w-4 h-4" /> Continue with GitHub</a>}
        {offers?.google && (GOOGLE_PAUSED
          ? <span aria-disabled="true" title="Currently unavailable" className={`${btn} opacity-45 cursor-not-allowed pointer-events-none`}><GoogleG /> Continue with Google</span>
          : <a href={`/api/auth/google/login?${back()}`} className={btn}><GoogleG /> Continue with Google</a>)}
        {session.sso && <a href={`/api/auth/login?${back()}`} className={btn}><LogIn className="w-4 h-4" /> Sign in with {session.sso.provider}</a>}
      </div>
      {offers?.google && GOOGLE_PAUSED && <p className="text-xs text-label-3">Google sign-in is currently unavailable. We’re fixing it; please use GitHub for now.</p>}
      {offers?.email && (state.kind === 'sent'
        ? <p role="status" className="text-xs text-green leading-relaxed">We sent a sign-in link to {state.to}. Open it on this device within 15 minutes (check spam too).</p>
        : (
          <form onSubmit={sendLink} className={`flex ${wide ? 'flex-col' : 'flex-wrap'} gap-2`}>
            <label className="sr-only" htmlFor="signin-email">Email</label>
            <input id="signin-email" type="email" required autoComplete="email" placeholder="you@example.com" value={email}
              onChange={e => setEmail(e.target.value)} className={`field ${wide ? 'w-full' : 'flex-1 min-w-[12rem]'}`} />
            <button type="submit" className={`btn ${wide ? 'w-full' : 'btn-sm'} bg-label text-canvas hover:opacity-90 justify-center`} disabled={state.kind === 'sending'} aria-busy={state.kind === 'sending'}>
              {state.kind === 'sending' ? <><Orb state="connecting" onAccent label="Sending" /> Sending…</> : <><Mail className="w-4 h-4" /> Email me a sign-in link</>}
            </button>
          </form>
        ))}
      {state.kind === 'error' && <p role="alert" className="text-xs text-red">{state.message}</p>}
    </div>
  );
}
