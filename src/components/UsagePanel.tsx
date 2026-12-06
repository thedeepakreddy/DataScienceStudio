/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// What a person sees of their usage: the plan, each meter as a percent with when it starts again,
// the plan's caps, the owner's notifications (a toast when one arrives, a list in the Account
// sheet), and a banner when they're close to a limit or have reached it.
import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Icon } from './icons/Icon';
import { clearStopped, fullest, LOW_LEFT_PCT, markNoticesRead, startsAgain, useUsage, type UsageInfo, type UsageNotice, type UsageWindowView } from '../utils/useUsage';
import { reasonOf, size, type UpgradeReason } from '../plans';
import { UpgradeHint } from './UpgradeHint';

const when = (t: number) => {
  const min = Math.round((Date.now() - t) / 60_000);
  return min < 1 ? 'just now' : min < 60 ? `${min} min ago` : min < 1440 ? `${Math.round(min / 60)} h ago` : new Date(t).toLocaleDateString();
};
/** A window is "hot" once 20% or less is left: the same point where the usage ring turns red. */
const hot = (pct: number) => pct >= 100 - LOW_LEFT_PCT;

/** One window of a meter: how much is used, as a bar, and (unless compact) when it starts again. */
export function MeterBar({ label, w, compact = false }: { label: string; w: UsageWindowView; compact?: boolean }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-label-2">{label}</span>
        <span className={`tabular-nums font-medium ${hot(w.pct) ? 'text-red' : 'text-label'}`}>{w.pct}% used</span>
      </div>
      <div className="mt-1.5 h-1.5 rounded-full bg-fill overflow-hidden" role="meter" aria-label={label} aria-valuenow={w.pct} aria-valuemin={0} aria-valuemax={100}>
        <div className={`h-full rounded-full transition-[width] duration-500 ${hot(w.pct) ? 'bg-red' : 'bg-label'}`} style={{ width: `${Math.min(100, w.pct)}%` }} />
      </div>
      {!compact && <p className="mt-1 text-[11px] text-label-3">{w.resetsAt ? `Starts again ${startsAgain(w.resetsAt)}` : 'Starts with your next use'}</p>}
    </div>
  );
}

function Notices({ list }: { list: UsageNotice[] }) {
  if (!list.length) return null;
  const unread = list.filter(n => !n.read).length;
  return (
    <section className="space-y-2" aria-label="Notifications">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-label-3">Notifications</p>
        {unread > 0 && <button type="button" className="btn btn-plain btn-sm -mr-2" onClick={() => void markNoticesRead()}>Mark all read</button>}
      </div>
      <ul className="rounded-2xl ring-1 ring-separator divide-y divide-separator">
        {list.slice(0, 8).map(n => (
          <li key={n.id} className="p-3.5 flex gap-3">
            <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${n.read ? 'bg-transparent' : 'bg-blue'}`} aria-hidden="true" />
            <span className="min-w-0 flex-1">
              <span className="block text-sm text-label">{n.title}</span>
              {n.body && <span className="block text-xs text-label-2 leading-relaxed whitespace-pre-line">{n.body}</span>}
              <span className="block text-[11px] text-label-3 mt-0.5">{when(n.t)}</span>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** What to suggest in the Account sheet: the fullest meter once it's half used, else more work (AI for guests). */
export function upgradeReason(u: UsageInfo): UpgradeReason {
  const f = fullest(u);
  if (f && f.pct >= 50) return f.meter;
  return u.signedIn ? 'studio' : 'ai';
}

/** One meter (Studio work or AI) as a tile: what's left of its fuller window, then both windows. */
function MeterTile({ name, m }: { name: string; m: NonNullable<UsageInfo['meters']>['ai'] }) {
  const left = Math.max(0, 100 - Math.max(m.s.pct, m.w.pct));
  return (
    <div className="rounded-xl bg-well p-3.5 space-y-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[13px] font-semibold text-label">{name}</p>
        <p className={`font-display text-2xl font-semibold leading-none tabular-nums ${left <= LOW_LEFT_PCT ? 'text-red' : 'text-label'}`}>
          {left}%<span className="ml-1 font-sans text-xs font-normal text-label-2">left</span>
        </p>
      </div>
      <MeterBar label="This 5 hours" w={m.s} />
      <MeterBar label="This week" w={m.w} />
      {m.extra && <p className="flex items-center gap-1.5 text-xs text-green"><Icon name="gift" size={16} /> Extra usage for when these run out.</p>}
    </div>
  );
}

const PLAN_BLURB: Record<UsageInfo['plan'], string> = {
  guest: 'Try the studio without an account. Sign in, free, for AI and a bigger allowance.',
  free: 'The whole studio on the free shared engine, with starter limits.',
  pro: 'Faster Google Cloud engines, for people who analyse data every day.',
  team: 'Much faster Google Cloud engines than Pro, for the biggest workloads.',
  unlimited: 'No limits on this account.',
};

/** The Account sheet's Plan and usage page. */
export function UsageSection({ onSignIn }: { onSignIn?: () => void }) {
  const { usage } = useUsage();
  // Opening this page counts as seeing the notifications.
  const seen = useRef(false);
  useEffect(() => {
    if (!seen.current && usage?.unread) { seen.current = true; const t = setTimeout(() => void markNoticesRead(), 2500); return () => clearTimeout(t); }
  }, [usage?.unread]);
  if (!usage) return <p className="text-sm text-label-2">Loading your usage…</p>;
  const caps = usage.caps;
  return (
    <div className="space-y-5" data-agent="account-usage">
      <div className="rounded-2xl ring-1 ring-separator overflow-hidden">
        <div className="p-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-display text-[22px] font-semibold leading-tight tracking-tight text-label">{usage.planName}{usage.custom ? <span className="ml-2 align-middle font-sans text-xs font-medium text-label-2">set for you</span> : null}</p>
            <p className="mt-0.5 text-xs text-label-2">{usage.unlimited ? PLAN_BLURB.unlimited : PLAN_BLURB[usage.plan]}{usage.until ? ` Until ${new Date(usage.until).toLocaleDateString()}.` : ''}</p>
          </div>
          <a href="/pricing/" target="_blank" rel="noopener" className="shrink-0 inline-flex items-center gap-0.5 text-xs font-medium text-blue hover:underline">
            Compare plans <Icon name="arrowUpRight" size={12} label="(opens in a new tab)" />
          </a>
        </div>
        {usage.unlimited || !usage.meters ? (
          <p className="px-4 pb-4 text-sm text-label-2">Your usage is unlimited.</p>
        ) : (
          <>
            <div className="px-4 pb-4 grid gap-2.5 sm:grid-cols-2">
              <MeterTile name="Studio work" m={usage.meters.studio} />
              {usage.signedIn ? <MeterTile name="AI" m={usage.meters.ai} /> : (
                <div className="rounded-xl bg-well p-3.5 flex flex-col justify-between gap-3">
                  <div>
                    <p className="text-[13px] font-semibold text-label">AI</p>
                    <p className="mt-1 text-xs text-label-2 leading-relaxed">AI needs an account. Signing in is free and gives you your own AI allowance.</p>
                  </div>
                  {onSignIn && <button type="button" className="btn btn-primary btn-sm self-start" onClick={onSignIn}>Sign in</button>}
                </div>
              )}
            </div>
            {caps && (
              <dl className="grid grid-cols-3 border-t border-separator divide-x divide-separator">
                <div className="p-3.5"><dt className="sr-only">Notebooks</dt><dd className="font-display text-lg font-semibold leading-none text-label tabular-nums">{caps.notebooks || '—'}</dd><dd className="mt-1 text-[11px] text-label-2">{caps.notebooks ? 'notebooks at once' : 'no Python or R notebooks'}</dd></div>
                <div className="p-3.5"><dt className="sr-only">Uploads</dt><dd className="font-display text-lg font-semibold leading-none text-label tabular-nums">{size(caps.uploadMb)}</dd><dd className="mt-1 text-[11px] text-label-2">biggest upload</dd></div>
                <div className="p-3.5"><dt className="sr-only">Schedules</dt><dd className="font-display text-lg font-semibold leading-none text-label tabular-nums">{caps.schedules || '—'}</dd><dd className="mt-1 text-[11px] text-label-2">{caps.schedules ? 'scheduled pipelines' : 'no scheduled pipelines'}</dd></div>
              </dl>
            )}
          </>
        )}
      </div>
      {!usage.unlimited && usage.meters && <UpgradeHint plan={usage.plan} reason={upgradeReason(usage)} onSignIn={onSignIn} />}
      {!usage.unlimited && usage.meters && (
        <p className="text-[11px] text-label-3 leading-relaxed">Each window starts with your first use. Heavier work (training, AutoML, forecasts) counts for more than a quick analysis. Using your own AI key doesn’t count. Every plan runs at the same speed.</p>
      )}
      <Notices list={usage.notices} />
    </div>
  );
}

/** The dot on the account button. */
export function useUnread(): number {
  return useUsage().usage?.unread ?? 0;
}

const SHOWN_KEY = 'dss-notices-shown';
function shownIds(): Set<string> {
  try { return new Set(JSON.parse(localStorage.getItem(SHOWN_KEY) || '[]') as string[]); } catch { return new Set(); }
}
function remember(ids: string[]) {
  try { localStorage.setItem(SHOWN_KEY, JSON.stringify(ids.slice(-60))); } catch { /* the toast may show again; that's all */ }
}

/** The server's own one-line upsell, dropped where the upgrade card says it in full. */
const withoutUpsell = (t: string) => t.replace(/\s*(Sign in for a bigger allowance\.|Sign in for your own allowance\.|Pro, coming soon, has much more\.)\s*$/, '');

export function bannerText(u: UsageInfo | null, stopped: string | null, stoppedMeter: string | null = null): { text: string; level: 'warn' | 'stop'; reason: UpgradeReason } | null {
  if (stopped) return { text: withoutUpsell(stopped), level: 'stop', reason: reasonOf(stoppedMeter) };
  const f = fullest(u);
  if (!f || f.pct < 80) return null;
  const what = `${f.win === 's' ? '5-hour' : 'weekly'} ${f.meter === 'ai' ? 'AI' : 'Studio'} limit`;
  return f.pct >= 100
    ? { text: `You’ve reached your ${what}. It starts again ${startsAgain(f.resetsAt)}.`, level: 'stop', reason: f.meter }
    : { text: `You’ve used ${f.pct}% of your ${what}. It starts again ${startsAgain(f.resetsAt)}.`, level: 'warn', reason: f.meter };
}

/** New notifications as toasts, and the banner near or at a limit. Mounted once in the studio. */
export function UsageAlerts({ onOpenAccount }: { onOpenAccount: (section: 'usage' | 'profile') => void }) {
  const { usage, stopped, stoppedMeter } = useUsage();
  const [toasts, setToasts] = useState<UsageNotice[]>([]);
  const [hidden, setHidden] = useState<string | null>(null);

  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  useEffect(() => {
    if (!usage) return;
    const shown = shownIds();
    const fresh = usage.notices.filter(n => !n.read && !shown.has(n.id)).slice(0, 3);
    if (!fresh.length) return;
    remember([...shown, ...fresh.map(n => n.id)]);
    const gone = (x: UsageNotice) => !fresh.some(f => f.id === x.id);
    timers.current.push(setTimeout(() => setToasts(t => [...fresh, ...t.filter(gone)].slice(0, 3)), 0),
      setTimeout(() => setToasts(t => t.filter(gone)), 9000));
  }, [usage]);

  const banner = bannerText(usage, stopped, stoppedMeter);
  const show = banner && hidden !== banner.text;
  return (
    <>
      <AnimatePresence>
        {show && (
          <motion.div key="usage-banner" role="status" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }}
            className="fixed bottom-4 left-1/2 -translate-x-1/2 z-40 w-[calc(100%-32px)] sm:w-auto sm:max-w-lg rounded-2xl bg-raised shadow-xl px-4 py-3 flex items-start gap-3">
            <span className={`mt-1.5 w-2 h-2 rounded-full shrink-0 ${banner.level === 'stop' ? 'bg-red' : 'bg-orange'}`} aria-hidden="true" />
            <div className="min-w-0 flex-1">
              <div className="flex items-start gap-2">
                <span className="flex-1 text-sm text-label">{banner.text}</span>
                <button type="button" className="btn btn-plain btn-sm shrink-0 -mt-1" onClick={() => onOpenAccount('usage')}>See usage</button>
              </div>
              <UpgradeHint plan={usage?.plan} reason={banner.reason} onSignIn={() => onOpenAccount('profile')} tone="inline" />
            </div>
            <button type="button" className="btn btn-plain btn-sm shrink-0 -mr-1 -mt-1" aria-label="Hide" onClick={() => { setHidden(banner.text); if (stopped) clearStopped(); }}><Icon name="close" size={20} /></button>
          </motion.div>
        )}
      </AnimatePresence>
      <div className="fixed top-4 right-4 z-[60] w-[calc(100%-32px)] sm:w-96 space-y-2 pointer-events-none" aria-live="polite">
        <AnimatePresence>
          {toasts.map(n => (
            <motion.div key={n.id} layout initial={{ opacity: 0, y: -12, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -12 }}
              className="pointer-events-auto rounded-2xl bg-raised shadow-xl p-4 flex gap-3">
              <Icon name="bell" size={22} className="text-blue mt-0.5" />
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => { setToasts(t => t.filter(x => x.id !== n.id)); onOpenAccount('usage'); }}>
                <span className="block text-sm font-semibold text-label">{n.title}</span>
                {n.body && <span className="block text-xs text-label-2 leading-relaxed line-clamp-3">{n.body}</span>}
              </button>
              <button type="button" className="btn btn-plain btn-sm -mr-2 -mt-1 shrink-0" aria-label="Dismiss" onClick={() => setToasts(t => t.filter(x => x.id !== n.id))}><Icon name="close" size={20} /></button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </>
  );
}
