import {StrictMode, useEffect, useState} from 'react';
import {createRoot} from 'react-dom/client';
import { Megaphone, X } from 'lucide-react';
import App from './App.tsx';
import './index.css';
import { PipelineProvider } from './contexts/PipelineContext';
import { SignInGate, describeSignInProblem, fetchSession, type SessionInfo } from './components/AccountSheet';
import { installErrorReporting } from './utils/errorReport';
import { finishGitHubWindow } from './github/popup';
import { lazyScreen } from './components/LazyScreen';

// The owner dashboard (/owner) loads on its own, only when opened (with tries, and a message if it can't).
const OwnerApp = lazyScreen(() => import('./owner/OwnerApp'));
const isOwnerPage = /^\/owner\/?$/.test(window.location.pathname);
// The small GitHub window coming back from GitHub: it tells the studio and closes.
const isGitHubWindow = finishGitHubWindow();

installErrorReporting();

/** The banner the studio's owner turned on (maintenance, news), until the visitor closes it. */
function Announcement() {
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    fetch('/api/announcement', { credentials: 'same-origin' }).then(r => (r.ok ? r.json() : null)).then(a => {
      let closed: string | null = null;
      try { closed = sessionStorage.getItem('dss-announcement-closed'); } catch { /* private mode */ }
      if (a?.text && a.text !== closed) setText(a.text);
    }).catch(() => {});
  }, []);
  if (!text) return null;
  const close = () => { try { sessionStorage.setItem('dss-announcement-closed', text); } catch { /* private mode */ } setText(null); };
  return (
    <div role="status" className="fixed z-[60] bottom-[max(16px,env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 w-[min(640px,calc(100vw-32px))] flex items-start gap-3 rounded-2xl bg-raised shadow-xl border border-separator px-4 py-3 text-sm text-label">
      <Megaphone className="w-4 h-4 mt-0.5 text-blue shrink-0" />
      <p className="flex-1 leading-relaxed">{text}</p>
      <button type="button" onClick={close} aria-label="Close" className="text-label-3 hover:text-label"><X className="w-4 h-4" /></button>
    </div>
  );
}

/** Deployments with AUTH_REQUIRED=1 show the sign-in page until the visitor signs in. */
function Root() {
  const [session, setSession] = useState<SessionInfo | null | undefined>(undefined);
  useEffect(() => { void fetchSession().then(setSession); }, []);
  const problem = describeSignInProblem(new URLSearchParams(window.location.search).get('signin'));
  if (isGitHubWindow) {
    const ok = new URLSearchParams(window.location.search).get('github');
    return (
      <div className="min-h-screen grid place-items-center bg-canvas p-6 text-center">
        <div className="space-y-2">
          <p className="text-lg font-semibold text-label">{ok === 'connected' || ok === 'installed' ? 'Done' : 'GitHub wasn’t connected'}</p>
          <p className="text-sm text-label-2">You can close this window and go back to the studio.</p>
        </div>
      </div>
    );
  }
  if (isOwnerPage) {
    return <OwnerApp />;
  }
  if (session?.authRequired && !session.signedIn) return <SignInGate session={session} problem={problem} />;
  return (
    <PipelineProvider>
      <Announcement />
      <App />
    </PipelineProvider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
