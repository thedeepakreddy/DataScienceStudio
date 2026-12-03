/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The live owner dashboard at /owner. It reads the engine's owner area through the studio's
// /api/owner proxy (owners only), refreshes every 15 seconds, and sends the owner's decisions
// (suspend, lift, notes, issue status, dismiss, announcement) back. All numbers are counts of
// recorded events; nothing here is estimated.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import {
  AbuseView, ErrorsView, HealthView, IssueSheet, NAV, OverviewView, SalesView, SettingsView, Shell, UsageView, UserSheet, UsersView, Sheet, type Section,
} from './OwnerDashboard';
import { Backdrop, Btn, C, FONT, Glass } from './ui';
import { AiView } from './AiView';
import { LimitsView, type PersonChange } from './LimitsView';
import { fixPrompt } from './fixPrompt';
import { GOOGLE_PAUSED } from '../components/SignInOptions';
import type { AiRoute, AiSettings, AiSpend, Flag, Issue, LogRow, Overview, Reservations, Service, Suspension, UsageOverview, UsagePolicy, UsageRow, UserDetail, UserRow } from './types';
import Orb from '../components/Orb';

const REFRESH_MS = 15_000;
const SECTIONS = NAV.map(n => n[0]);

export class OwnerApiError extends Error {
  constructor(public status: number, message: string, public code?: string) { super(message); }
}

export async function ownerApi<T>(path: string, body?: unknown): Promise<T> {
  const r = await fetch(`/api/owner/${path}`, {
    method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin',
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new OwnerApiError(r.status, String(data?.error ?? data?.detail ?? `The owner area answered ${r.status}.`), data?.code);
  return data as T;
}

/** The section in the address (#users), so reloads and the back button keep it. */
function useSection(): [Section, (s: Section) => void] {
  const read = () => { const h = window.location.hash.slice(1) as Section; return SECTIONS.includes(h) ? h : 'overview'; };
  const [s, set] = useState<Section>(read);
  useEffect(() => { const on = () => set(read()); window.addEventListener('hashchange', on); return () => window.removeEventListener('hashchange', on); }, []);
  return [s, (x: Section) => { window.location.hash = x; set(x); window.scrollTo({ top: 0 }); }];
}

const agoShort = (ms: number) => (ms < 5_000 ? 'just now' : ms < 60_000 ? `${Math.round(ms / 1000)} s ago` : `${Math.round(ms / 60_000)} min ago`);

type Me = { signedIn: boolean; owner?: boolean; user: { email: string | null } | null; signIn?: { google: boolean; github: boolean; email: boolean } };
type Pending = { title: string; detail: string; run: (reason: string) => Promise<void>; noReason?: boolean };

export default function OwnerApp() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  useEffect(() => {
    document.title = 'Owner · Data Science Studio';
    // Black underneath everything (the studio's own page colour is light).
    document.documentElement.dataset.theme = 'dark';
    document.documentElement.style.background = document.body.style.background = '#000';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#000000');
    fetch('/api/auth/me', { credentials: 'same-origin' }).then(r => (r.ok ? r.json() : null)).then(setMe).catch(() => setMe(null));
  }, []);
  if (me === undefined) return <div className="min-h-screen" style={{ background: '#000' }} />;
  if (!me?.owner) return <NotOwner me={me} />;
  return <Dashboard email={me.user?.email ?? 'owner'} />;
}

function NotOwner({ me }: { me: Me | null }) {
  const signedIn = !!me?.signedIn;
  return (
    <div className="min-h-screen flex items-center justify-center p-4" style={{ color: C.text, fontFamily: FONT, colorScheme: 'dark' }}>
      <Backdrop tone="calm" />
      <Glass radius={32} strength="strong" className="relative max-w-md w-full p-8 text-center">
        <span className="mx-auto w-14 h-14 rounded-[18px] flex items-center justify-center" style={{ background: 'linear-gradient(135deg,#0A84FF,#5E5CE6)' }}><ShieldAlert className="w-7 h-7 text-white" /></span>
        <h1 className="mt-5 text-[24px] font-bold tracking-[-0.02em]">Owners only</h1>
        <p className="mt-2 text-[15px] leading-relaxed" style={{ color: C.text2 }}>
          {signedIn ? `You're signed in as ${me?.user?.email ?? 'someone'}, which isn't one of this studio's owners.` : 'Sign in with your owner email to open the owner dashboard.'}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          {!signedIn && me?.signIn?.github && <Btn kind="primary" onClick={() => { window.location.href = '/api/auth/github/login?returnTo=/owner'; }}>Continue with GitHub</Btn>}
          {!signedIn && me?.signIn?.google && !GOOGLE_PAUSED && <Btn onClick={() => { window.location.href = '/api/auth/google/login?returnTo=/owner'; }}>Continue with Google</Btn>}
          <Btn kind={signedIn ? 'primary' : 'plain'} onClick={() => { window.location.href = '/'; }}>Back to the studio</Btn>
        </div>
      </Glass>
    </div>
  );
}

function Dashboard({ email }: { email: string }) {
  const [section, go] = useSection();
  const [days, setDays] = useState('30');
  const [overview, setOverview] = useState<Overview | null>(null);
  const [users, setUsers] = useState<{ total: number; users: UserRow[] } | null>(null);
  const [query, setQuery] = useState('');
  const [issues, setIssues] = useState<{ issues: Issue[]; series: Record<string, number | string>[] } | null>(null);
  const [issueFilter, setIssueFilter] = useState('open');
  const [log, setLog] = useState<LogRow[]>([]);
  const [flags, setFlags] = useState<{ flags: Flag[]; rules: Record<string, number>; heaviest: { who: string; ai: number; runs: number }[] } | null>(null);
  const [state, setState] = useState<{ suspended: Record<string, Suspension>; announcement: { text: string; on: boolean } } | null>(null);
  const [services, setServices] = useState<Service[] | null>(null);
  const [audit, setAudit] = useState<{ t: number; actor: string; action: string; target?: string; reason?: string }[]>([]);
  const [owners, setOwners] = useState<string[]>([email]);
  const [ai, setAi] = useState<AiSpend | null>(null);
  const [sales, setSales] = useState<Reservations | null>(null);
  const [aiKeys, setAiKeys] = useState<Record<AiRoute, boolean>>({ claude: false, arc: false, gemini: false });
  const [aiSaving, setAiSaving] = useState(false);
  const [userOpen, setUserOpen] = useState<UserDetail | null>(null);
  const [limits, setLimits] = useState<UsageOverview | null>(null);
  const [limitsBusy, setLimitsBusy] = useState(false);
  const [userUsage, setUserUsage] = useState<{ row: UsageRow; policy: UsagePolicy } | null>(null);
  const [issueOpen, setIssueOpen] = useState<Issue | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadedAt, setLoadedAt] = useState(0);
  const [, tick] = useState(0);
  const busy = useRef(false);

  const load = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const jobs: Promise<unknown>[] = [ownerApi<Overview>(`overview?days=${days}`).then(setOverview), ownerApi<typeof state>('state').then(setState)];
      if (section === 'users') jobs.push(ownerApi<{ total: number; users: UserRow[] }>(`users?limit=200&sort=last&q=${encodeURIComponent(query)}`).then(setUsers));
      if (section === 'errors') jobs.push(ownerApi<NonNullable<typeof issues>>(`issues?days=14&status=${issueFilter}`).then(setIssues),
        ownerApi<{ log: LogRow[] }>('log?limit=200').then(r => setLog(r.log)));
      if (section === 'abuse' || section === 'overview') jobs.push(ownerApi<NonNullable<typeof flags>>('flags').then(setFlags));
      if (section === 'health') jobs.push(ownerApi<{ services: Service[] }>('health').then(r => setServices(r.services)));
      if (section === 'limits') jobs.push(ownerApi<UsageOverview>('usage?limit=500').then(setLimits));
      if (section === 'sales') jobs.push(ownerApi<Reservations>('reservations?days=30').then(setSales));
      if (section === 'ai') jobs.push(ownerApi<AiSpend>('ai?days=14').then(setAi),
        ownerApi<{ aiKeys?: Record<AiRoute, boolean> }>('whoami').then(r => r.aiKeys && setAiKeys(r.aiKeys)));
      if (section === 'settings') jobs.push(ownerApi<{ audit: typeof audit }>('audit?limit=100').then(r => setAudit(r.audit)),
        ownerApi<{ owners: string[] }>('whoami').then(r => setOwners(r.owners)));
      if (section !== 'errors') jobs.push(ownerApi<NonNullable<typeof issues>>('issues?days=1&status=open').then(setIssues));   // for the alert badge
      await Promise.all(jobs);
      setError(null);
      setLoadedAt(Date.now());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      busy.current = false;
    }
  }, [section, days, query, issueFilter]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { setUserOpen(null); setIssueOpen(null); setPending(null); }, [section]);   // a new section starts clean
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === 'visible') void load(); else tick(x => x + 1); }, REFRESH_MS);
    const s = setInterval(() => tick(x => x + 1), 1000);
    return () => { clearInterval(t); clearInterval(s); };
  }, [load]);

  const act = useCallback(async (action: string, target: string, extra: Record<string, unknown> = {}) => {
    try {
      await ownerApi('actions', { action, target, ...extra });
      setError(null);
    } catch (e) { setError((e as Error).message); }
    await load();
  }, [load]);

  const saveAi = async (settings: Partial<AiSettings>) => {
    setAiSaving(true);
    await act('ai', 'ai', { settings });
    setAiSaving(false);
  };

  const openUser = async (acct: string) => {
    try { setUserOpen(await ownerApi<UserDetail>(`users/${encodeURIComponent(acct)}`)); } catch (e) { setError((e as Error).message); }
    try {
      const [row, st] = await Promise.all([ownerApi<UsageRow>(`usage/person?acct=${encodeURIComponent(acct)}`), ownerApi<{ usage: UsagePolicy }>('state')]);
      setUserUsage({ row, policy: st.usage });
    } catch { setUserUsage(null); }
  };

  // Usage limits: each change goes to the engine, which tells the person; then the page reloads.
  const usageCall = async (path: string, body: unknown) => {
    setLimitsBusy(true);
    try { await ownerApi(path, body); setError(null); } catch (e) { setError((e as Error).message); }
    setLimitsBusy(false);
    await load();
  };
  const onPerson = (acct: string, c: PersonChange) => usageCall('usage/person', { acct, ...c });
  const onUserUsage = async (c: PersonChange) => {
    if (!userOpen) return;
    await usageCall('usage/person', { acct: userOpen.acct, ...c });
    await openUser(userOpen.acct);
  };
  const askResetAll = (c: { meters: ('ai' | 'studio')[]; windows: ('s' | 'w')[]; message: string }) => setPending({
    title: 'Reset everyone’s usage?',
    detail: `${c.meters.length === 2 ? 'AI and Studio' : c.meters[0] === 'ai' ? 'AI' : 'Studio'}, ${c.windows.length === 2 ? 'the 5-hour window and the week' : c.windows[0] === 's' ? 'the 5-hour window' : 'the week'}. Everyone gets a notification. This can’t be undone.`,
    noReason: true,
    run: async () => { await usageCall('usage/reset-all', c); },
  });

  const askSuspend = (accts: string[], label: string, scope: 'all' | 'ai') => setPending({
    title: scope === 'ai' ? `Turn off AI for ${label}?` : `Suspend ${label}?`,
    detail: scope === 'ai' ? 'They can still use everything else. AI requests are refused with a polite message.'
      : 'They can still open the studio and sign out, but every request is refused with a polite message. You can lift it any time.',
    run: async reason => {
      for (const a of accts) await ownerApi('actions', { action: 'suspend', target: a, scope, reason });
      await load();
      if (userOpen && accts.includes(userOpen.acct)) await openUser(userOpen.acct);
    },
  });

  const onUserAction = async (action: string, extra?: Record<string, unknown>) => {
    if (!userOpen) return;
    if (action === 'ai-limit') {
      await act('ai', 'ai', { settings: { users: { [userOpen.acct]: extra?.usd ?? null } } });
      return void openUser(userOpen.acct);
    }
    if (action === 'suspend') return askSuspend([userOpen.acct], userOpen.name || userOpen.email || userOpen.acct, (extra?.scope as 'all' | 'ai') ?? 'all');
    await act(action, userOpen.acct, extra);
    await openUser(userOpen.acct);
  };

  const onFlag = (f: Flag, action: 'suspend' | 'dismiss' | 'review') => {
    if (action === 'dismiss') return void act('dismiss', f.id);
    if (action === 'suspend') return askSuspend(f.accts, f.accts.length === 1 ? f.who : `${f.accts.length} accounts`, 'all');
    if (f.accts.length === 1) return void openUser(f.accts[0]);
    setQuery(''); go('users');
  };

  const openIssues = (issues?.issues ?? []).filter(i => i.status === 'new').length;
  const alerts: Partial<Record<Section, number>> = { errors: openIssues || undefined, abuse: flags?.flags.length || undefined };
  const tone = overview && overview.kpis.errors24h > Math.max(20, overview.kpis.errorsPrev24h * 2) ? 'alert' : (flags?.flags.some(f => f.level === 'high') ? 'warn' : 'calm');
  const updated = loadedAt ? agoShort(Date.now() - loadedAt) : 'loading…';
  const issueSeries = useMemo(() => issues?.series ?? [], [issues]);

  return (
    <Shell section={section} onSection={go} alerts={alerts} owner={email} tone={tone}>
      {error && (
        <Glass radius={20} strength="soft" className="mb-4 px-4 py-3 text-[14px] flex items-center gap-3" style={{ color: C.text }}>
          <span className="w-2 h-2 rounded-full" style={{ background: C.red }} /><span className="flex-1">{error}</span><Btn kind="plain" onClick={() => void load()}>Try again</Btn>
        </Glass>
      )}
      {section === 'overview' && (overview ? <OverviewView data={overview} onGo={go} updated={updated} days={days} onDays={setDays} /> : <Loading />)}
      {section === 'users' && (users ? <UsersView rows={users.users} total={users.total} onOpen={a => void openUser(a)} query={query} onQuery={setQuery} /> : <Loading />)}
      {section === 'errors' && (issues ? <ErrorsView issues={issues.issues} series={issueSeries} log={log} onOpen={id => setIssueOpen(issues.issues.find(i => i.id === id) ?? null)} filter={issueFilter} onFilter={setIssueFilter} /> : <Loading />)}
      {section === 'abuse' && (flags ? <AbuseView flags={flags.flags} rules={flags.rules} heaviest={flags.heaviest} suspendedCount={Object.keys(state?.suspended ?? {}).length} onAct={onFlag} /> : <Loading />)}
      {section === 'ai' && (ai ? <AiView key={`${ai.settings.at ?? 0}`} data={ai} keys={aiKeys} saving={aiSaving} onSave={s => void saveAi(s)} /> : <Loading />)}
      {section === 'limits' && (limits ? <LimitsView data={limits} busy={limitsBusy} onPolicy={p => void usageCall('usage/policy', p)} onPerson={(a, c) => void onPerson(a, c)} onResetAll={askResetAll} /> : <Loading />)}
      {section === 'sales' && <SalesView data={sales} />}
      {section === 'usage' && (overview ? <UsageView mostUsed={overview.mostUsed} series={overview.series} /> : <Loading />)}
      {section === 'health' && (services ? <HealthView services={services} /> : <Loading />)}
      {section === 'settings' && (state ? <SettingsView key={state.announcement.text} owners={owners} announcement={state.announcement} audit={audit} onAnnounce={(text, on) => void act('announce', 'everyone', { text, on })} /> : <Loading />)}
      {userOpen && <UserSheet key={userOpen.acct} u={userOpen} onClose={() => setUserOpen(null)} onAction={(a, x) => void onUserAction(a, x)} usage={userUsage} onUsage={c => void onUserUsage(c)} />}
      {issueOpen && <IssueSheet key={issueOpen.id + issueOpen.status} i={issueOpen} onClose={() => setIssueOpen(null)} fixPrompt={fixPrompt(issueOpen)}
        onStatus={s => { setIssueOpen({ ...issueOpen, status: s as Issue['status'] }); void act('issue', issueOpen.id, { status: s }); }} />}
      {pending && <ReasonSheet p={pending} onClose={() => setPending(null)} onError={setError} />}
    </Shell>
  );
}

function Loading() {
  return <div className="grid place-items-center py-24" role="status"><Orb state="connecting" size={64} ink="light" label="Loading" /></div>;
}

/** Asks why before suspending: the reason is kept in the owner log (never shown to the person). */
function ReasonSheet({ p, onClose, onError }: { p: Pending; onClose: () => void; onError: (m: string) => void }) {
  const [reason, setReason] = useState('');
  const [working, setWorking] = useState(false);
  const go = async () => {
    setWorking(true);
    try { await p.run(reason.trim()); onClose(); } catch (e) { onError((e as Error).message); setWorking(false); }
  };
  return (
    <Sheet onClose={onClose}>
      <h2 className="pr-10 text-[22px] font-bold tracking-[-0.02em]">{p.title}</h2>
      <p className="text-[14px]" style={{ color: C.text2 }}>{p.detail}</p>
      {!p.noReason && <label className="block text-[13px]" style={{ color: C.text2 }}>Why? (only owners see this)
        <textarea autoFocus value={reason} onChange={e => setReason(e.target.value)} rows={3} className="mt-1.5 w-full rounded-2xl p-3 text-[14px] outline-none resize-none" style={{ background: 'rgba(255,255,255,0.06)', color: C.text }} placeholder="For example: automated sign-ups from one network" />
      </label>}
      <div className="flex gap-2">
        <Btn kind="danger" onClick={() => { if (!working && (p.noReason || reason.trim())) void go(); }}>{working ? <><Orb state="working" ink="light" label="Working" /> Working…</> : 'Confirm'}</Btn>
        <Btn kind="plain" onClick={onClose}>Cancel</Btn>
      </div>
      {!p.noReason && !reason.trim() && <p className="text-[12px]" style={{ color: C.text3 }}>Write a short reason to confirm.</p>}
    </Sheet>
  );
}
