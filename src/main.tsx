import {StrictMode, useEffect, useState} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { PipelineProvider } from './contexts/PipelineContext';
import { SignInGate, describeSignInProblem, fetchSession, type SessionInfo } from './components/AccountSheet';

/** Deployments with AUTH_REQUIRED=1 show the sign-in page until the visitor signs in. */
function Root() {
  const [session, setSession] = useState<SessionInfo | null | undefined>(undefined);
  useEffect(() => { void fetchSession().then(setSession); }, []);
  const problem = describeSignInProblem(new URLSearchParams(window.location.search).get('signin'));
  if (session?.authRequired && !session.signedIn) return <SignInGate session={session} problem={problem} />;
  return (
    <PipelineProvider>
      <App />
    </PipelineProvider>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Root />
  </StrictMode>,
);
