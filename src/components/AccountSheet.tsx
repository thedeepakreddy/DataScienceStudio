/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { onGitHubReturn, openGitHubWindow } from '../github/popup';
import { AVATARS, AVATAR_SETS, avatarUrl, setAvatar, useAvatar } from '../utils/avatar';
import { AlertTriangle, CheckCircle2, ChevronRight, Gauge, Github, KeyRound, LogOut, Moon, ShieldCheck, Sun, Trash2 } from 'lucide-react';
import { engine, type WorkspaceInfo } from '../engine/client';
import { setUsageAnalytics, usageAnalyticsAllowed } from '../utils/privacy';
import { github, type GitHubStatus } from '../github/client';
import SignInOptions from './SignInOptions';
import AboutYouPanel from './auth/AboutYouPanel';
import { type PersonProfile } from '../engine/client';
import { ConnectGitHub } from './github/GitHubDialog';
import { UsageSection } from './UsagePanel';

/** What /api/auth/me says about this browser's session. */
export type SessionInfo = {
  signedIn: boolean;
  user: { email: string | null; name: string | null; provider?: 'oidc' | 'google' | 'github' | 'email' } | null;
  workspace: 'browser' | 'personal' | 'organisation' | null;
  organisation: string | null;
  authRequired: boolean;
  sso: { provider: string } | null;
  /** Other ways to sign in this studio offers. */
  signIn?: { google: boolean; github: boolean; email: boolean };
  /** This person is one of the studio's owners (OWNER_EMAILS). */
  owner?: boolean;
  /** The owner suspended this account: everything, or AI only. */
  suspended?: { scope: 'all' | 'ai' } | null;
};

export async function fetchSession(): Promise<SessionInfo | null> {
  try {
    const r = await fetch('/api/auth/me', { credentials: 'same-origin' });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
}

export const signInUrl = () => `/api/auth/login?returnTo=${encodeURIComponent(window.location.pathname || '/')}`;

const SIGN_IN_PROBLEMS: Record<string, string> = {
  domain_not_allowed: 'That account’s email domain isn’t allowed to sign in to this studio.',
  email_unverified: 'Your account’s email address isn’t verified with the sign-in provider.',
  email_required: 'Your account didn’t share an email address, which this studio needs.',
  expired: 'The sign-in took too long or was started in another tab. Try again.',
  provider_refused: 'The sign-in provider didn’t sign you in.',
  link_used: 'That sign-in link was used already. Ask for a new one.',
  link_expired: 'That sign-in link has expired. Ask for a new one.',
  token_exchange_failed: 'The sign-in couldn’t be completed. Try again.',
  unavailable: 'The sign-in provider couldn’t be reached. Try again in a moment.',
};
export const describeSignInProblem = (code: string | null) => (code ? SIGN_IN_PROBLEMS[code] ?? 'Signing in didn’t work. Try again.' : null);

const mb = (b: number) => (b / (1024 * 1024)).toFixed(b < 10 * 1024 * 1024 ? 1 : 0);

export type AccountSettings = {
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  expertMode: boolean;
  onExpertMode: (expert: boolean) => void;
  /** True when the visitor has added an AI key of their own. */
  hasOwnKey: boolean;
  onOpenAiKeys: () => void;
};

/**
 * The visitor's account, in one place: who they are signed in as (sign in or out), their own
 * AI keys, settings, and privacy: what their private engine workspace holds, deleting it,
 * and anonymous usage counts.
 */
export default function AccountSheet({ session, onClose, onSignedOut, settings }: {
  session: SessionInfo | null; onClose: () => void; onSignedOut: () => void; settings: AccountSettings;
}) {
  const [info, setInfo] = useState<WorkspaceInfo | null>(null);
  const [infoError, setInfoError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [erasing, setErasing] = useState(false);
  const [erased, setErased] = useState<string | null>(null);
  const [analytics, setAnalytics] = useState(() => usageAnalyticsAllowed());
  const [gh, setGh] = useState<GitHubStatus | null>(null);
  const avatar = useAvatar();
  useEffect(() => {
    const load = () => { github.status().then(setGh).catch(() => setGh(null)); };
    load();
    return onGitHubReturn(load);   // after connecting in the GitHub window
  }, []);
  const disconnectGitHub = async () => { await github.disconnect().catch(() => null); setGh(g => (g ? { ...g, connected: false, login: null } : g)); };

  const load = () => engine.workspace.get().then(i => { setInfo(i); setInfoError(null); }).catch(e => setInfoError((e as Error).message));
  useEffect(() => { void load(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const erase = async () => {
    setErasing(true);
    try {
      const r = await engine.workspace.erase();
      setErased(`Deleted ${r.files} stored file${r.files === 1 ? '' : 's'} from the server.`);
      setConfirming(false);
      await load();
    } catch (e) {
      setInfoError((e as Error).message);
    } finally {
      setErasing(false);
    }
  };

  const signOut = async () => {
    await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => null);
    onSignedOut();
  };

  const where = session?.workspace === 'organisation' ? `Shared with everyone at ${session.organisation}`
    : session?.workspace === 'personal' ? 'Yours alone, on any device you sign in from'
      : 'Private to this browser';

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} onClick={onClose} className="absolute inset-0 bg-[var(--scrim)]" />
      <motion.div
        role="dialog" aria-modal="true" aria-labelledby="account-title"
        initial={{ opacity: 0, y: 24, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 24, scale: 0.98 }}
        transition={{ duration: 0.3, ease: [0.28, 0.11, 0.32, 1] }}
        className="relative z-10 w-full sm:max-w-md bg-raised rounded-t-3xl sm:rounded-3xl shadow-xl p-6 sm:p-7 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <img src={avatarUrl(avatar)} alt="" className="w-10 h-10 rounded-full object-cover shrink-0" />
            <h2 id="account-title" className="text-xl font-semibold tracking-tight text-label">Account</h2>
          </div>
          <button type="button" onClick={onClose} className="btn btn-plain font-semibold -mr-2 -mt-1">Done</button>
        </div>

        <div className="mt-5 rounded-2xl bg-well p-4 space-y-2">
          {session?.signedIn ? (
            <>
              <p className="text-sm font-semibold text-label">{session.user?.name || session.user?.email || 'Signed in'}</p>
              {session.user?.email && session.user?.name && <p className="text-xs text-label-2">{session.user.email}</p>}
              {session.user?.provider && session.user.provider !== 'oidc' && (
                <p className="text-xs text-label-3">Signed in with {({ google: 'Google', github: 'GitHub', email: 'an email link' } as const)[session.user.provider]}</p>
              )}
              <div className="flex flex-wrap gap-2">
                <button type="button" className="btn btn-sm btn-secondary" onClick={signOut}><LogOut className="w-4 h-4" /> Sign out</button>
                {/* Only for the studio's owners (OWNER_EMAILS, checked on the server); everyone else never sees it. */}
                {session.owner && <a href="/owner" className="btn btn-sm bg-label text-canvas hover:opacity-90" data-agent="account-owner-dashboard"><Gauge className="w-4 h-4" /> Owner dashboard</a>}
              </div>
              {session.suspended && <p className="text-xs text-red">{session.suspended.scope === 'ai' ? 'AI features are turned off for this account.' : 'This account is suspended.'} Contact the studio’s owner if you think this is a mistake.</p>}
            </>
          ) : (
            <>
              <p className="text-sm font-semibold text-label">Not signed in</p>
              <p className="text-xs text-label-2 leading-relaxed">
                Your work is kept in a private workspace tied to this browser. No one else can see your data.
              </p>
              <SignInOptions session={session} />
            </>
          )}
        </div>

        <UsageSection />

        <AvatarPicker />
        {session?.signedIn && <AboutYouRow onSignedOut={signOut} />}

        {gh?.configured && (
          <div className="mt-4 space-y-2" data-agent="account-github">
            <p className="flex items-center gap-1.5 text-sm font-medium text-label"><Github className="w-4 h-4" /> GitHub</p>
            {gh.connected ? (
              <div className="rounded-2xl bg-well p-3.5 space-y-2">
                <p className="text-sm text-label">Connected as <span className="font-medium">@{gh.login}</span></p>
                <p className="text-xs text-label-2">Open data and notebooks from your repositories, and save notebooks, code and reports to them.</p>
                <div className="flex flex-wrap gap-2">
                  {gh.installUrl && <button type="button" onClick={() => openGitHubWindow(gh.installUrl!)} className="btn btn-sm btn-secondary">Choose repositories</button>}
                  <button type="button" className="btn btn-sm btn-secondary" onClick={() => void disconnectGitHub()}>Disconnect</button>
                </div>
              </div>
            ) : <div className="rounded-2xl bg-well p-3.5"><ConnectGitHub compact /></div>}
          </div>
        )}

        <div className="mt-4 space-y-2">
          <p className="text-sm font-medium text-label">AI keys</p>
          <button type="button" data-agent="account-ai-keys" onClick={settings.onOpenAiKeys}
            className="w-full flex items-center gap-3 rounded-2xl bg-well p-3.5 text-left hover:bg-fill transition-colors">
            <KeyRound className="w-5 h-5 text-blue shrink-0" />
            <span className="flex-1 min-w-0">
              <span className="block text-sm text-label">{settings.hasOwnKey ? 'Your own key is added' : 'Use your own ARC or Gemini key'}</span>
              <span className="block text-xs text-label-2">Keeps AI working when the studio’s runs out. Saved only in this browser.</span>
            </span>
            {settings.hasOwnKey && <span className="w-2 h-2 rounded-full bg-green shrink-0" aria-hidden="true" />}
            <ChevronRight className="w-4 h-4 text-label-3 shrink-0" />
          </button>
        </div>

        <div className="mt-4 space-y-2">
          <p className="text-sm font-medium text-label">Settings</p>
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-label-2">Appearance</span>
            <div className="segmented" role="group" aria-label="Appearance">
              <button type="button" aria-pressed={settings.theme === 'light'} onClick={() => settings.theme !== 'light' && settings.onToggleTheme()}><Sun className="w-4 h-4 inline -mt-0.5" /> Light</button>
              <button type="button" aria-pressed={settings.theme === 'dark'} onClick={() => settings.theme !== 'dark' && settings.onToggleTheme()}><Moon className="w-4 h-4 inline -mt-0.5" /> Dark</button>
            </div>
          </div>
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-label-2">Mode</span>
            <div className="segmented" role="group" aria-label="Beginner or Expert mode">
              <button type="button" aria-pressed={!settings.expertMode} onClick={() => settings.onExpertMode(false)}>Beginner</button>
              <button type="button" aria-pressed={settings.expertMode} onClick={() => settings.onExpertMode(true)}>Expert</button>
            </div>
          </div>
        </div>

        <div className="mt-4 pt-4 border-t border-separator space-y-1.5">
          <p className="flex items-center gap-1.5 text-sm font-medium text-label"><ShieldCheck className="w-4 h-4 text-blue" /> Privacy: your workspace on the server</p>
          <p className="text-xs text-label-2">{where}.</p>
          {info && (
            <p className="text-xs text-label-2">
              {info.datasets} dataset{info.datasets === 1 ? '' : 's'}, {info.models} model{info.models === 1 ? '' : 's'}, {info.runs} saved run{info.runs === 1 ? '' : 's'} ·
              {' '}{mb(info.bytesUsed)} MB{info.bytesQuota ? ` of ${mb(info.bytesQuota)} MB` : ''}
              {info.anonymousRetentionDays ? ` · deleted automatically after ${info.anonymousRetentionDays} days without use` : ''}
            </p>
          )}
          {infoError && <p className="text-xs text-label-3">The analysis engine couldn’t be reached: {infoError}</p>}
          {erased && <p role="status" className="flex items-start gap-2 text-xs text-green"><CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />{erased}</p>}
          {!confirming ? (
            <button type="button" className="btn btn-sm bg-red/10 text-red hover:bg-red/15" onClick={() => setConfirming(true)} disabled={!info?.tenant}>
              <Trash2 className="w-4 h-4" /> Delete my data on the server
            </button>
          ) : (
            <div className="rounded-xl bg-red/8 p-3 space-y-2">
              <p className="flex items-start gap-2 text-xs text-red">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                This permanently deletes every dataset, model, run, schedule and log in this workspace on the server
                {session?.workspace === 'organisation' ? ', for everyone in your organisation' : ''}. Work saved in this browser stays.
              </p>
              <div className="flex gap-2">
                <button type="button" className="btn btn-sm bg-red text-white" onClick={erase} disabled={erasing} aria-busy={erasing}>
                  {erasing ? 'Deleting…' : 'Delete permanently'}
                </button>
                <button type="button" className="btn btn-sm btn-secondary" onClick={() => setConfirming(false)}>Cancel</button>
              </div>
            </div>
          )}
        </div>

        <div className="mt-4 pt-4 border-t border-separator space-y-2">
          <label className="flex items-start gap-3 text-sm text-label cursor-pointer">
            <input type="checkbox" className="mt-1" checked={analytics}
              onChange={e => { setAnalytics(e.target.checked); setUsageAnalytics(e.target.checked); }} />
            <span>
              Share anonymous usage counts
              <span className="block text-xs text-label-2 leading-relaxed">Which steps and buttons are used, to improve the studio. Never your data, file names or who you are.</span>
            </span>
          </label>
          <p className="text-xs text-label-3">
            <a href="/privacy.html" target="_blank" rel="noopener" className="text-blue hover:underline">Privacy policy</a>
            {' · '}
            <a href="/terms.html" target="_blank" rel="noopener" className="text-blue hover:underline">Terms of use</a>
          </p>
        </div>
      </motion.div>
    </div>
  );
}

/** Shown instead of the studio when this deployment requires signing in. */
export function SignInGate({ session, problem }: { session: SessionInfo; problem: string | null }) {
  return (
    <div className="min-h-screen bg-canvas flex items-center justify-center p-6">
      <div className="w-full max-w-sm rounded-3xl bg-raised shadow-xl p-7 space-y-4 text-center">
        <span className="mx-auto text-blue flex items-center justify-center"><ShieldCheck className="w-6 h-6" /></span>
        <h1 className="text-xl font-semibold tracking-tight text-label">Sign in to Data Science Studio</h1>
        <p className="text-sm text-label-2">Your organisation requires signing in. Your data stays in your organisation’s private workspace.</p>
        {problem && <p role="alert" className="text-xs text-red">{problem}</p>}
        {session.sso || session.signIn?.google || session.signIn?.github || session.signIn?.email
          ? <div className="text-left"><SignInOptions session={session} wide /></div>
          : <p className="text-xs text-label-3">Sign-in isn’t set up on this server yet. Ask your administrator.</p>}
        <p className="text-xs text-label-3">
          <a href="/privacy.html" className="text-blue hover:underline">Privacy</a> · <a href="/terms.html" className="text-blue hover:underline">Terms</a>
        </p>
      </div>
    </div>
  );
}

/**
 * Profile picture: one compact row (the picture, its name and Change). Change opens the
 * pictures in place, one set at a time, so the sheet stays short.
 */
function AvatarPicker() {
  const avatar = useAvatar();
  const current = AVATARS.find(a => a.id === avatar);
  const [open, setOpen] = useState(false);
  const [set, setSet] = useState<string>(current?.set ?? AVATAR_SETS[0].id);
  const shown = AVATAR_SETS.find(x => x.id === set) ?? AVATAR_SETS[0];
  return (
    <div className="mt-4 rounded-2xl bg-well p-3" data-agent="account-avatar">
      <div className="flex items-center gap-3">
        <img src={avatarUrl(avatar)} alt="" className="w-11 h-11 rounded-full object-cover shrink-0" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-label">Profile picture</p>
          <p className="text-xs text-label-2 truncate">{current ? current.label : 'The default picture'}</p>
        </div>
        <button type="button" className="btn btn-sm btn-secondary" aria-expanded={open} data-agent="account-avatar-change" onClick={() => setOpen(o => !o)}>
          {open ? 'Close' : 'Change'}
        </button>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }} className="overflow-hidden">
            <div className="pt-3">
              <div className="flex p-[3px] rounded-[10px] bg-fill" role="tablist" aria-label="Picture sets">
                {AVATAR_SETS.map(x => (
                  <button key={x.id} type="button" role="tab" aria-selected={set === x.id} data-agent={`account-avatar-set-${x.id}`} onClick={() => setSet(x.id)}
                    className={`flex-1 h-7 rounded-[7px] text-xs font-medium transition ${set === x.id ? 'bg-raised text-label shadow-[0_1px_3px_rgba(0,0,0,0.12)] dark:bg-fill-strong' : 'text-label-2 hover:text-label'}`}>
                    {x.label}
                  </button>
                ))}
              </div>
              <div className="mt-2 p-1 grid grid-cols-6 gap-2" role="radiogroup" aria-label={`${shown.label} pictures`}>
                {shown.items.map(([id, label]) => (
                  <button key={id} type="button" role="radio" aria-checked={avatar === id} aria-label={label} title={label}
                    data-agent={`account-avatar-${id}`} onClick={() => setAvatar(id)}
                    className={`relative aspect-square rounded-full transition-transform hover:scale-[1.08] active:scale-95 ${avatar === id ? 'ring-2 ring-label ring-offset-2 ring-offset-[var(--well)]' : ''}`}>
                    <img src={avatarUrl(id)} alt="" loading="lazy" className="w-full h-full rounded-full object-cover" />
                  </button>
                ))}
              </div>
              {avatar && <button type="button" className="mt-2 text-xs text-label-2 hover:text-label underline-offset-2 hover:underline" data-agent="account-avatar-clear" onClick={() => setAvatar(null)}>Use the default picture</button>}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/** About you: the age check and phone the person gave (or didn't), with Edit. */
function AboutYouRow({ onSignedOut }: { onSignedOut: () => void }) {
  const [p, setP] = useState<PersonProfile | null>(null);
  const [open, setOpen] = useState(false);
  useEffect(() => { engine.workspace.profile().then(setP).catch(() => setP(null)); }, []);
  const age = p?.ageConfirmed ? `Age checked (born ${p.birthYear})` : 'Date of birth not added';
  return (
    <div className="mt-3 rounded-2xl bg-well p-3 flex items-center gap-3" data-agent="account-about-you">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-label">About you</p>
        <p className="text-xs text-label-2 truncate">{p ? `${age} · ${p.phone ?? 'no phone'}` : 'Loading…'}</p>
      </div>
      <button type="button" className="btn btn-sm btn-secondary" onClick={() => setOpen(true)} disabled={!p} data-agent="account-about-you-edit">Edit</button>
      <AnimatePresence>{open && p && <AboutYouPanel profile={p} onClose={() => setOpen(false)} onDone={np => { setP(np); setOpen(false); }} onSignOut={onSignedOut} />}</AnimatePresence>
    </div>
  );
}
