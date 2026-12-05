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
import { Bell, Gift, X } from 'lucide-react';
import { clearStopped, fullest, markNoticesRead, startsAgain, useUsage, type UsageInfo, type UsageNotice, type UsageWindowView } from '../utils/useUsage';
import { reasonOf, type UpgradeReason } from '../plans';
import { UpgradeHint } from './UpgradeHint';

const tone = (pct: number) => (pct >= 100 ? 'bg-red' : pct >= 80 ? 'bg-orange' : 'bg-blue');
const when = (t: number) => {
  const min = Math.round((Date.now() - t) / 60_000);
  return min < 1 ? 'just now' : min < 60 ? `${min} min ago` : min < 1440 ? `${Math.round(min / 60)} h ago` : new Date(t).toLocaleDateString();
};

function Bar({ label, w }: { label: string; w: UsageWindowView }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-2 text-xs">
        <span className="text-label-2">{label}</span>
        <span className={`tabular-nums ${w.pct >= 100 ? 'text-red' : w.pct >= 80 ? 'text-orange' : 'text-label-2'}`}>{w.pct}% used</span>
      </div>
      <div className="mt-1 h-1.5 rounded-full bg-fill overflow-hidden" role="meter" aria-label={label} aria-valuenow={w.pct} aria-valuemin={0} aria-valuemax={100}>
        <div className={`h-full rounded-full transition-[width] duration-500 ${tone(w.pct)}`} style={{ width: `${Math.min(100, w.pct)}%` }} />
      </div>
      <p className="mt-1 text-[11px] text-label-3">{w.resetsAt ? `Starts again ${startsAgain(w.resetsAt)}` : 'Starts when you next use it'}</p>
    </div>
  );
}

function Notices({ list }: { list: UsageNotice[] }) {
  if (!list.length) return null;
  const unread = list.filter(n => !n.read).length;
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-sm font-medium text-label"><Bell className="w-4 h-4 text-blue" /> Notifications</p>
        {unread > 0 && <button type="button" className="btn btn-plain btn-sm" onClick={() => void markNoticesRead()}>Mark all read</button>}
      </div>
      <ul className="rounded-2xl bg-well divide-y divide-separator">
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
    </div>
  );
}

/** What to suggest in the Account sheet: the fullest meter once it's half used, else more work (AI for guests). */
export function upgradeReason(u: UsageInfo): UpgradeReason {
  const f = fullest(u);
  if (f && f.pct >= 50) return f.meter;
  return u.signedIn ? 'studio' : 'ai';
}

/** The Account sheet's Usage section. */
export function UsageSection() {
  const { usage } = useUsage();
  // Opening the sheet counts as seeing the notifications.
  const seen = useRef(false);
  useEffect(() => {
    if (!seen.current && usage?.unread) { seen.current = true; const t = setTimeout(() => void markNoticesRead(), 2500); return () => clearTimeout(t); }
  }, [usage?.unread]);
  if (!usage) return null;
  return (
    <div className="mt-4 space-y-3" data-agent="account-usage">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium text-label">Usage</p>
        <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-fill text-label">{usage.planName} plan{usage.custom ? ' · set for you' : ''}</span>
      </div>
      {usage.unlimited || !usage.meters ? (
        <p className="rounded-2xl bg-well p-3.5 text-sm text-label-2">Your usage is unlimited.</p>
      ) : (
        <div className="rounded-2xl bg-well p-4 space-y-4">
          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-label">AI</p>
            {usage.signedIn ? (
              <>
                <Bar label="Current 5 hours" w={usage.meters.ai.s} />
                <Bar label="This week" w={usage.meters.ai.w} />
                {usage.meters.ai.extra && <p className="flex items-center gap-1.5 text-xs text-green"><Gift className="w-3.5 h-3.5" /> You have extra AI usage for when these run out.</p>}
              </>
            ) : (
              <p className="text-xs text-label-2">AI needs an account. Sign in above (it’s free) to use it.</p>
            )}
          </div>
          <div className="space-y-2.5">
            <p className="text-xs font-semibold text-label">Studio</p>
            <Bar label="Current 5 hours" w={usage.meters.studio.s} />
            <Bar label="This week" w={usage.meters.studio.w} />
            {usage.meters.studio.extra && <p className="flex items-center gap-1.5 text-xs text-green"><Gift className="w-3.5 h-3.5" /> You have extra Studio usage for when these run out.</p>}
          </div>
          {usage.caps && (
            <p className="text-[11px] text-label-3 leading-relaxed">
              {usage.caps.notebooks ? `${usage.caps.notebooks} notebook${usage.caps.notebooks === 1 ? '' : 's'} at once` : 'No Python or R notebooks'}
              {' · '}uploads up to {usage.caps.uploadMb.toLocaleString()} MB
              {' · '}{usage.caps.schedules ? `${usage.caps.schedules} scheduled pipelines` : 'no scheduled pipelines'}
              {usage.until ? ` · until ${new Date(usage.until).toLocaleDateString()}` : ''}
            </p>
          )}
          <UpgradeHint plan={usage.plan} reason={upgradeReason(usage)} />
          <p className="text-[11px] text-label-3 leading-relaxed">Each window starts with your first use. Heavier work (training, AutoML, forecasts) counts for more than a quick analysis. Using your own AI key doesn’t count.</p>
        </div>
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
export function UsageAlerts({ onOpenAccount }: { onOpenAccount: () => void }) {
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
                <button type="button" className="btn btn-plain btn-sm shrink-0 -mt-1" onClick={onOpenAccount}>See usage</button>
              </div>
              <UpgradeHint plan={usage?.plan} reason={banner.reason} onSignIn={onOpenAccount} tone="inline" />
            </div>
            <button type="button" className="btn btn-plain btn-sm shrink-0 -mr-1 -mt-1" aria-label="Hide" onClick={() => { setHidden(banner.text); if (stopped) clearStopped(); }}><X className="w-4 h-4" /></button>
          </motion.div>
        )}
      </AnimatePresence>
      <div className="fixed top-4 right-4 z-[60] w-[calc(100%-32px)] sm:w-96 space-y-2 pointer-events-none" aria-live="polite">
        <AnimatePresence>
          {toasts.map(n => (
            <motion.div key={n.id} layout initial={{ opacity: 0, y: -12, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: -12 }}
              className="pointer-events-auto rounded-2xl bg-raised shadow-xl p-4 flex gap-3">
              <Bell className="w-5 h-5 text-blue shrink-0 mt-0.5" />
              <button type="button" className="min-w-0 flex-1 text-left" onClick={() => { setToasts(t => t.filter(x => x.id !== n.id)); onOpenAccount(); }}>
                <span className="block text-sm font-semibold text-label">{n.title}</span>
                {n.body && <span className="block text-xs text-label-2 leading-relaxed line-clamp-3">{n.body}</span>}
              </button>
              <button type="button" className="btn btn-plain btn-sm -mr-2 -mt-1 shrink-0" aria-label="Dismiss" onClick={() => setToasts(t => t.filter(x => x.id !== n.id))}><X className="w-4 h-4" /></button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </>
  );
}
