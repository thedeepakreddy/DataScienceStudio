/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { onGitHubReturn, openGitHubWindow } from '../github/popup';
import { AVATARS, AVATAR_SETS, avatarUrl, setAvatar, useAvatar } from '../utils/avatar';
import { GitHubMark, Icon, type IconName } from './icons/Icon';
import AiIcon from './AiIcon';
import { engine, type WorkspaceInfo } from '../engine/client';
import { setUsageAnalytics, usageAnalyticsAllowed } from '../utils/privacy';
import { github, type GitHubStatus } from '../github/client';
import SignInOptions from './SignInOptions';
import AboutYouPanel from './auth/AboutYouPanel';
import { type PersonProfile } from '../engine/client';
import { ConnectGitHub } from './github/GitHubDialog';
import { UsageSection } from './UsagePanel';
import { useUsage } from '../utils/useUsage';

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

/** The Account sheet's pages, in the order the menu shows them. */
export type AccountSection = 'profile' | 'usage' | 'connections' | 'preferences' | 'privacy';
export const ACCOUNT_SECTIONS: { id: AccountSection; label: string; title: string; sub: string; icon: IconName }[] = [
  { id: 'profile', label: 'Profile', title: 'Profile', sub: 'Who you’re signed in as, and your picture.', icon: 'user' },
  { id: 'usage', label: 'Plan and usage', title: 'Plan and usage', sub: 'Limits start again on their own. Heavier work counts for more.', icon: 'usage' },
  { id: 'connections', label: 'Connections', title: 'Connections', sub: 'Services the studio works with on your behalf.', icon: 'plug' },
  { id: 'preferences', label: 'Preferences', title: 'Preferences', sub: 'How the studio looks and how much it shows.', icon: 'tuning' },
  { id: 'privacy', label: 'Privacy and data', title: 'Privacy and data', sub: 'What the studio keeps for you, and how to remove it.', icon: 'shield' },
];

const PROVIDER = { google: 'Google', github: 'GitHub', email: 'An email link' } as const;
const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])';

/** A titled group of rows, like a settings list. */
function Group({ title, tone, children, agent }: { title: string; tone?: 'danger'; children: React.ReactNode; agent?: string }) {
  return (
    <section className="space-y-2" aria-label={title} data-agent={agent}>
      <h3 className={`px-0.5 font-sans text-[11px] font-semibold uppercase tracking-[0.06em] ${tone === 'danger' ? 'text-red' : 'text-label-3'}`}>{title}</h3>
      <div className="rounded-2xl ring-1 ring-separator divide-y divide-separator">{children}</div>
    </section>
  );
}

function Row({ icon, title, desc, children }: { icon?: React.ReactNode; title: React.ReactNode; desc?: React.ReactNode; children?: React.ReactNode }) {
  return (
    <div className="flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-2 p-3.5">
      {icon}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-label">{title}</p>
        {desc && <p className="mt-0.5 text-xs text-label-2 leading-relaxed">{desc}</p>}
      </div>
      {children && <div className="flex items-center gap-2 shrink-0">{children}</div>}
    </div>
  );
}

/** A label and its value on one line. */
function Pair({ label, value, muted }: { label: string; value: React.ReactNode; muted?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 px-3.5 py-3 text-sm">
      <span className="text-label-2">{label}</span>
      <span className={`min-w-0 truncate text-right ${muted ? 'text-label-3' : 'text-label font-medium'}`}>{value}</span>
    </div>
  );
}

/**
 * The visitor's account, in one place: a menu of pages (Profile, Plan and usage, Connections,
 * Preferences, Privacy and data) on the left on a computer, tabs along the top on a phone. Who
 * they're signed in as (sign in or out), their picture, usage and plan, GitHub and their own AI key,
 * appearance and mode, and privacy: what their engine workspace holds, deleting it, and anonymous
 * usage counts. `section` picks the page it opens on.
 */
export default function AccountSheet({ session, onClose, onSignedOut, settings, section: first = 'profile' }: {
  session: SessionInfo | null; onClose: () => void; onSignedOut: () => void; settings: AccountSettings; section?: AccountSection;
}) {
  const [section, setSection] = useState<AccountSection>(first);
  const [info, setInfo] = useState<WorkspaceInfo | null>(null);
  const [infoError, setInfoError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [erasing, setErasing] = useState(false);
  const [erased, setErased] = useState<string | null>(null);
  const [analytics, setAnalytics] = useState(() => usageAnalyticsAllowed());
  const [gh, setGh] = useState<GitHubStatus | null>(null);
  const avatar = useAvatar();
  const { usage } = useUsage();
  const dialog = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const signedIn = !!session?.signedIn;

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
  // Focus moves into the sheet when it opens and back to where it was when it closes.
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    return () => { before?.focus?.(); };
  }, []);
  useEffect(() => { scroller.current?.scrollTo({ top: 0 }); }, [section]);

  // Tab stays inside the sheet.
  const trap = (e: React.KeyboardEvent) => {
    if (e.key !== 'Tab' || !dialog.current) return;
    const f = [...dialog.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(el => el.offsetParent !== null);
    if (!f.length) return;
    const [a, z] = [f[0], f[f.length - 1]];
    if (e.shiftKey && (document.activeElement === a || document.activeElement === dialog.current)) { e.preventDefault(); z.focus(); }
    else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
  };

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

  const where = session?.workspace === 'organisation' ? { short: `Shared with ${session.organisation}`, long: `Everyone at ${session.organisation} can see this workspace.` }
    : session?.workspace === 'personal' ? { short: 'Yours alone', long: 'On any device you sign in from. No one else can see your data.' }
      : { short: 'Private to this browser', long: 'Tied to this browser. No one else can see your data. Sign in to use it on other devices.' };
  const name = signedIn ? (session?.user?.name || session?.user?.email || 'Signed in') : 'Guest';
  const sub = signedIn ? (session?.user?.name ? session?.user?.email : null) : 'Not signed in';
  const plan = usage ? (usage.unlimited ? 'Unlimited' : `${usage.planName} plan`) : null;
  const meta = ACCOUNT_SECTIONS.find(x => x.id === section)!;
  const unread = (usage?.unread ?? 0) > 0;

  const planChip = plan && (
    <span className="inline-flex rounded-full px-2 py-0.5 text-[11.5px] font-semibold text-[#b4532f] dark:text-[#f0a789]" style={{ background: 'rgba(217,119,87,.14)' }}>{plan}</span>
  );

  const nav = (phone: boolean) => ACCOUNT_SECTIONS.map(x => {
    const on = x.id === section;
    return phone ? (
      <button key={x.id} type="button" aria-current={on ? 'page' : undefined} data-agent={`account-tab-${x.id}`} onClick={() => setSection(x.id)}
        className={`relative shrink-0 h-8 px-3.5 rounded-full text-[13px] font-medium transition-colors ${on ? 'bg-label text-canvas' : 'bg-fill text-label hover:bg-fill-strong'}`}>
        {x.label}
        {x.id === 'usage' && unread && !on && <span className="absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full bg-blue ring-2 ring-raised" aria-label="new notifications" />}
      </button>
    ) : (
      <button key={x.id} type="button" aria-current={on ? 'page' : undefined} data-agent={`account-nav-${x.id}`} onClick={() => setSection(x.id)}
        className={`w-full flex items-center gap-2.5 h-9 px-2.5 rounded-[10px] text-sm transition-colors ${on ? 'bg-raised text-label font-medium shadow-[0_1px_2px_rgba(0,0,0,.06)] ring-1 ring-separator dark:bg-fill-strong dark:ring-0' : 'text-label-2 hover:bg-fill hover:text-label'}`}>
        <Icon name={x.icon} size={19} className={on ? 'text-label' : 'text-label-2'} />
        <span className="flex-1 text-left truncate">{x.label}</span>
        {x.id === 'usage' && unread && <span className="w-2 h-2 rounded-full bg-blue" aria-label="new notifications" />}
      </button>
    );
  });

  // ---------------------------------------------------------------- pages
  const profile = (
    <div className="space-y-6">
      {!signedIn ? (
        <div className="rounded-2xl ring-1 ring-separator p-4 space-y-3">
          <div>
            <p className="text-sm font-semibold text-label">You’re not signed in</p>
            <p className="mt-0.5 text-xs text-label-2 leading-relaxed">Your work is kept in a private workspace tied to this browser. No one else can see your data. Sign in, free, to use AI and to work from any device.</p>
          </div>
          {session && (session.sso || session.signIn?.google || session.signIn?.github || session.signIn?.email)
            ? <SignInOptions session={session} />
            : <p className="text-xs text-label-3">Sign-in isn’t set up on this server.</p>}
        </div>
      ) : (
        <>
          {session?.suspended && (
            <p role="alert" className="flex items-start gap-2 rounded-2xl bg-red/10 p-3.5 text-xs text-red">
              <Icon name="danger" size={18} />
              <span>{session.suspended.scope === 'ai' ? 'AI features are turned off for this account.' : 'This account is suspended.'} Contact the studio’s owner if you think this is a mistake.</span>
            </p>
          )}
          <Group title="Account">
            {session?.user?.name && <Pair label="Name" value={session.user.name} />}
            {session?.user?.email && <Pair label="Email" value={session.user.email} />}
            {session?.user?.provider && session.user.provider !== 'oidc' && <Pair label="Signed in with" value={PROVIDER[session.user.provider]} />}
            {session?.owner && (
              <Row icon={<Icon name="crown" size={26} className="text-[#c8902a]" />} title="Owner dashboard" desc="People, usage, limits, AI and sales.">
                {/* Only for the studio's owners (OWNER_EMAILS, checked on the server); everyone else never sees it. */}
                <a href="/owner" className="btn btn-sm btn-primary" data-agent="account-owner-dashboard">Open</a>
              </Row>
            )}
          </Group>
          <AboutYou onSignedOut={signOut} />
        </>
      )}
      <AvatarPicker />
      {signedIn && (
        <button type="button" onClick={signOut} className="sm:hidden w-full flex items-center gap-3 rounded-2xl ring-1 ring-separator p-3.5 text-sm font-medium text-red">
          <Icon name="logout" size={19} /> Sign out
        </button>
      )}
    </div>
  );

  const connections = (
    <div className="space-y-6">
      {gh?.configured && (
        <Group title="Code and files" agent="account-github">
          {gh.connected ? (
            <Row icon={<GitHubMark size={24} className="text-label" />} title="GitHub"
              desc={<>Connected as <span className="font-medium text-label">@{gh.login}</span>. Open data and notebooks from your repositories, and save notebooks, code and reports to them.</>}>
              {gh.installUrl && <button type="button" onClick={() => openGitHubWindow(gh.installUrl!)} className="btn btn-sm btn-secondary">Repositories</button>}
              <button type="button" className="btn btn-sm btn-secondary" onClick={() => void disconnectGitHub()}>Disconnect</button>
            </Row>
          ) : (
            <div className="p-3.5 flex gap-3">
              <GitHubMark size={24} className="text-label mt-0.5" />
              <div className="min-w-0 flex-1"><p className="text-sm font-medium text-label">GitHub</p><div className="mt-1"><ConnectGitHub compact /></div></div>
            </div>
          )}
        </Group>
      )}
      <Group title="AI">
        <button type="button" data-agent="account-ai-keys" onClick={settings.onOpenAiKeys} className="w-full text-left rounded-2xl hover:bg-fill/60 transition-colors">
          <Row icon={<AiIcon className="w-[26px] h-[26px] text-[#C15F3C] dark:text-[#E8825F]" />} title="Your own AI key"
            desc="ARC or Gemini. Keeps AI working when your allowance runs out. Saved only in this browser.">
            {settings.hasOwnKey
              ? <span className="inline-flex items-center gap-1.5 rounded-full bg-green/12 px-2 py-0.5 text-[11.5px] font-semibold text-green"><span className="w-1.5 h-1.5 rounded-full bg-green" aria-hidden="true" />Added</span>
              : <span className="text-xs font-medium text-blue">Add</span>}
            <Icon name="chevronRight" size={18} className="text-label-3" />
          </Row>
        </button>
      </Group>
    </div>
  );

  const preferences = (
    <div className="space-y-6">
      <Group title="Display">
        <Row icon={<Icon name={settings.theme === 'dark' ? 'moon' : 'sun'} size={26} className="text-[#5e5ce6] dark:text-[#7d7aff]" />} title="Appearance">
          <div className="segmented" role="group" aria-label="Appearance">
            <button type="button" aria-pressed={settings.theme === 'light'} onClick={() => settings.theme !== 'light' && settings.onToggleTheme()}>Light</button>
            <button type="button" aria-pressed={settings.theme === 'dark'} onClick={() => settings.theme !== 'dark' && settings.onToggleTheme()}>Dark</button>
          </div>
        </Row>
        <Row icon={<Icon name="cap" size={26} className="text-[#0e8fa8] dark:text-[#40c8e0]" />} title="Mode" desc="Beginner explains each step and picks sensible defaults. Expert shows every option.">
          <div className="segmented" role="group" aria-label="Beginner or Expert mode">
            <button type="button" aria-pressed={!settings.expertMode} onClick={() => settings.onExpertMode(false)}>Beginner</button>
            <button type="button" aria-pressed={settings.expertMode} onClick={() => settings.onExpertMode(true)}>Expert</button>
          </div>
        </Row>
      </Group>
    </div>
  );

  const pct = info?.bytesQuota ? Math.min(100, (info.bytesUsed / info.bytesQuota) * 100) : null;
  const privacy = (
    <div className="space-y-6">
      <Group title="Your workspace on the server">
        <Row icon={<Icon name="database" size={26} className="text-blue" />} title={where.short} desc={where.long} />
        {info && (
          <>
            <dl className="grid grid-cols-3 divide-x divide-separator">
              {([['datasets', info.datasets], ['models', info.models], ['saved runs', info.runs]] as const).map(([k, v]) => (
                <div key={k} className="p-3.5"><dd className="font-display text-lg font-semibold leading-none text-label tabular-nums">{v.toLocaleString()}</dd><dt className="mt-1 text-[11px] text-label-2">{k}</dt></div>
              ))}
            </dl>
            <div className="p-3.5 space-y-1.5">
              <div className="flex items-baseline justify-between text-xs"><span className="text-label-2">Storage</span><span className="tabular-nums text-label">{mb(info.bytesUsed)} MB{info.bytesQuota ? ` of ${mb(info.bytesQuota)} MB` : ''}</span></div>
              {pct !== null && <div className="h-1.5 rounded-full bg-fill overflow-hidden" role="meter" aria-label="Storage used" aria-valuenow={Math.round(pct)} aria-valuemin={0} aria-valuemax={100}><div className="h-full rounded-full bg-blue" style={{ width: `${Math.max(pct, 1)}%` }} /></div>}
              {info.anonymousRetentionDays ? <p className="text-[11px] text-label-3">Deleted automatically after {info.anonymousRetentionDays} days without use.</p> : null}
            </div>
          </>
        )}
        {infoError && <p className="p-3.5 text-xs text-label-3">The analysis engine couldn’t be reached: {infoError}</p>}
      </Group>

      <Group title="Usage counts">
        <Row title="Share anonymous usage counts" desc="Which steps and buttons are used, to improve the studio. Never your data, file names or who you are.">
          <button type="button" role="switch" aria-checked={analytics} aria-label="Share anonymous usage counts" data-agent="account-analytics"
            onClick={() => { const v = !analytics; setAnalytics(v); setUsageAnalytics(v); }}
            className={`relative w-[42px] h-[26px] rounded-full transition-colors ${analytics ? 'bg-green' : 'bg-fill-strong'}`}>
            <span className={`absolute top-[3px] left-[3px] w-5 h-5 rounded-full bg-white shadow transition-transform ${analytics ? 'translate-x-4' : ''}`} />
          </button>
        </Row>
      </Group>

      <Group title="Danger zone" tone="danger">
        {!confirming ? (
          <Row title="Delete my data on the server"
            desc={`Every dataset, model, run, schedule and log in this workspace${session?.workspace === 'organisation' ? ', for everyone in your organisation' : ''}. Work saved in this browser stays.`}>
            <button type="button" className="btn btn-sm bg-red/10 text-red hover:bg-red/15" onClick={() => setConfirming(true)} disabled={!info?.tenant} data-agent="account-delete-data">
              <Icon name="trash" size={16} /> Delete…
            </button>
          </Row>
        ) : (
          <div className="p-3.5 space-y-3 bg-red/[0.06] rounded-2xl">
            <p className="flex items-start gap-2 text-xs text-red leading-relaxed">
              <Icon name="danger" size={18} />
              This permanently deletes every dataset, model, run, schedule and log in this workspace on the server
              {session?.workspace === 'organisation' ? ', for everyone in your organisation' : ''}. It can’t be undone. Work saved in this browser stays.
            </p>
            <div className="flex gap-2">
              <button type="button" className="btn btn-sm bg-red text-white" onClick={erase} disabled={erasing} aria-busy={erasing}>{erasing ? 'Deleting…' : 'Delete permanently'}</button>
              <button type="button" className="btn btn-sm btn-secondary" onClick={() => setConfirming(false)}>Cancel</button>
            </div>
          </div>
        )}
      </Group>
      {erased && <p role="status" className="flex items-start gap-2 text-xs text-green"><Icon name="check" size={16} />{erased}</p>}

      <p className="text-xs text-label-3">
        <a href="/privacy.html" target="_blank" rel="noopener" className="text-blue hover:underline">Privacy policy</a>
        {' · '}
        <a href="/terms.html" target="_blank" rel="noopener" className="text-blue hover:underline">Terms of use</a>
      </p>
    </div>
  );

  const page = { profile, usage: <UsageSection onSignIn={() => setSection('profile')} />, connections, preferences, privacy }[section];

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-6">
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} onClick={onClose} className="absolute inset-0 bg-[var(--scrim)]" />
      <motion.div
        ref={dialog} tabIndex={-1} onKeyDown={trap}
        role="dialog" aria-modal="true" aria-labelledby="account-title" data-agent="account-sheet"
        initial={{ opacity: 0, y: 24, scale: 0.985 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 24, scale: 0.985 }}
        transition={{ duration: 0.3, ease: [0.28, 0.11, 0.32, 1] }}
        className="relative z-10 w-full sm:max-w-[880px] h-[92dvh] sm:h-[min(700px,calc(100dvh-48px))] bg-raised rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col sm:flex-row overflow-hidden outline-none"
      >
        {/* Phone: who, then the pages as tabs. */}
        <div className="sm:hidden shrink-0 border-b border-separator">
          <div className="mx-auto mt-2 h-1 w-9 rounded-full bg-fill-strong" aria-hidden="true" />
          <div className="flex items-center gap-3 px-4 pt-3">
            <img src={avatarUrl(avatar)} alt="" className="w-11 h-11 rounded-full object-cover shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-[15px] font-semibold text-label truncate">{name}</p>
              {sub && <p className="text-xs text-label-2 truncate">{sub}</p>}
            </div>
            {planChip}
            <button type="button" onClick={onClose} className="btn btn-icon w-9 h-9 -mr-1.5" aria-label="Close"><Icon name="close" size={26} /></button>
          </div>
          <nav className="flex gap-2 overflow-x-auto px-4 py-3 [scrollbar-width:none]" aria-label="Account pages">{nav(true)}</nav>
        </div>

        {/* Computer: who, the menu, Sign out. */}
        <aside className="hidden sm:flex w-[244px] shrink-0 flex-col bg-well border-r border-separator p-4">
          <button type="button" onClick={() => setSection('profile')} data-agent="account-avatar-change" aria-label="Change your profile picture"
            className="relative self-start rounded-full focus-visible:ring-2 focus-visible:ring-blue">
            <img src={avatarUrl(avatar)} alt="" className="w-14 h-14 rounded-full object-cover" />
            <span className="absolute -bottom-1 -right-1 grid place-items-center w-6 h-6 rounded-full bg-raised ring-2 ring-[var(--well)] text-label shadow-sm" aria-hidden="true"><Icon name="pen" size={13} /></span>
          </button>
          <p className="mt-3 text-[15px] font-semibold text-label truncate">{name}</p>
          {sub && <p className="text-[13px] text-label-2 truncate">{sub}</p>}
          {planChip && <div className="mt-2">{planChip}</div>}
          <nav className="mt-5 space-y-0.5" aria-label="Account pages">{nav(false)}</nav>
          <div className="mt-auto pt-3 border-t border-separator">
            {signedIn ? (
              <button type="button" onClick={signOut} className="w-full flex items-center gap-2.5 h-9 px-2.5 rounded-[10px] text-sm text-label-2 hover:bg-fill hover:text-label">
                <Icon name="logout" size={19} /> Sign out
              </button>
            ) : (
              <button type="button" onClick={() => setSection('profile')} className="btn btn-primary btn-sm w-full">Sign in</button>
            )}
          </div>
        </aside>

        <div className="flex-1 min-w-0 min-h-0 flex flex-col">
          <header className="hidden sm:flex items-start justify-between gap-4 px-7 pt-6 pb-4">
            <div className="min-w-0">
              <h2 id="account-title" className="font-display text-[24px] font-semibold leading-tight tracking-tight text-label">{meta.title}</h2>
              <p className="mt-0.5 text-[13px] text-label-2">{meta.sub}</p>
            </div>
            <button type="button" onClick={onClose} className="btn btn-icon w-9 h-9 -mr-1.5 -mt-0.5 shrink-0" aria-label="Close"><Icon name="close" size={28} /></button>
          </header>
          <div ref={scroller} className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-7 pt-4 sm:pt-0 pb-[max(24px,env(safe-area-inset-bottom))]">
            <AnimatePresence mode="wait" initial={false}>
              <motion.div key={section} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.16 }}>
                {page}
              </motion.div>
            </AnimatePresence>
          </div>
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
        <span className="mx-auto text-blue flex items-center justify-center"><Icon name="shield" size={34} /></span>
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


/** Profile picture: the sets as a switch, and every picture in the set to pick from. */
function AvatarPicker() {
  const avatar = useAvatar();
  const current = AVATARS.find(a => a.id === avatar);
  const [set, setSet] = useState<string>(current?.set ?? AVATAR_SETS[0].id);
  const shown = AVATAR_SETS.find(x => x.id === set) ?? AVATAR_SETS[0];
  return (
    <section className="space-y-2" aria-label="Profile picture" data-agent="account-avatar">
      <h3 className="px-0.5 font-sans text-[11px] font-semibold uppercase tracking-[0.06em] text-label-3">Profile picture</h3>
      <div className="rounded-2xl ring-1 ring-separator p-3">
        <div className="flex p-[3px] rounded-[10px] bg-fill" role="tablist" aria-label="Picture sets">
          {AVATAR_SETS.map(x => (
            <button key={x.id} type="button" role="tab" aria-selected={set === x.id} data-agent={`account-avatar-set-${x.id}`} onClick={() => setSet(x.id)}
              className={`flex-1 h-7 rounded-[7px] text-xs font-medium transition ${set === x.id ? 'bg-raised text-label shadow-[0_1px_3px_rgba(0,0,0,0.12)] dark:bg-fill-strong' : 'text-label-2 hover:text-label'}`}>
              {x.label}
            </button>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-6 sm:grid-cols-8 gap-2.5 p-0.5" role="radiogroup" aria-label={`${shown.label} pictures`}>
          {shown.items.map(([id, label]) => (
            <button key={id} type="button" role="radio" aria-checked={avatar === id} aria-label={label} title={label}
              data-agent={`account-avatar-${id}`} onClick={() => setAvatar(id)}
              className={`relative aspect-square rounded-full transition-transform hover:scale-[1.06] active:scale-95 ${avatar === id ? 'ring-2 ring-label ring-offset-2 ring-offset-[var(--raised)]' : ''}`}>
              <img src={avatarUrl(id)} alt="" loading="lazy" className="w-full h-full rounded-full object-cover" />
            </button>
          ))}
        </div>
        <div className="mt-2.5 flex items-center justify-between gap-2 text-xs">
          <span className="text-label-2 truncate">{current ? current.label : 'The default picture'}</span>
          {avatar && <button type="button" className="text-label-2 hover:text-label underline-offset-2 hover:underline" data-agent="account-avatar-clear" onClick={() => setAvatar(null)}>Use the default picture</button>}
        </div>
      </div>
    </section>
  );
}

/** About you: the age check and phone the person gave (or didn't), with Edit. */
function AboutYou({ onSignedOut }: { onSignedOut: () => void }) {
  const [p, setP] = useState<PersonProfile | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => { engine.workspace.profile().then(setP).catch(() => setFailed(true)); }, []);
  const age = !p ? '' : p.ageConfirmed ? `Age checked${p.birthYear ? ` (born ${p.birthYear})` : ''}` : 'Not added';
  return (
    <section className="space-y-2" aria-label="About you" data-agent="account-about-you">
      <h3 className="px-0.5 font-sans text-[11px] font-semibold uppercase tracking-[0.06em] text-label-3">About you</h3>
      <div className="rounded-2xl ring-1 ring-separator divide-y divide-separator">
        {p ? (
          <>
            <Pair label="Date of birth" value={age} muted={!p.ageConfirmed} />
            <Pair label="Phone" value={p.phone ?? 'Not added'} muted={!p.phone} />
          </>
        ) : <p className="px-3.5 py-3 text-sm text-label-3">{failed ? 'Couldn’t load these just now. Try again in a moment.' : 'Loading…'}</p>}
        {p && (
          <div className="flex justify-end px-3.5 py-2.5">
            <button type="button" className="btn btn-sm btn-secondary" onClick={() => setOpen(true)} data-agent="account-about-you-edit">Edit details</button>
          </div>
        )}
      </div>
      <AnimatePresence>{open && p && <AboutYouPanel profile={p} onClose={() => setOpen(false)} onDone={np => { setP(np); setOpen(false); }} onSignOut={onSignedOut} />}</AnimatePresence>
    </section>
  );
}
