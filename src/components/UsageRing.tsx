/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The usage ring in the top bar, next to the profile picture: a thin circle whose line is how much
// is left of the tightest limit. Green while more than 20% is left, red at 20% or less, an empty red
// ring once a limit is reached. Tapping it shows every meter, when each starts again, and (when it's
// red) what the next plan up gives. Unlimited accounts don't see it. The server counts everything;
// this only shows what /api/usage says.
import React, { useEffect, useId, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Icon } from './icons/Icon';
import { ringView, startsAgain, useUsage, type RingView } from '../utils/useUsage';
import { UpgradeHint } from './UpgradeHint';
import { MeterBar } from './UsagePanel';
import type { AccountSection } from './AccountSheet';

const METER = { studio: 'Studio work', ai: 'AI' } as const;
const WINDOW = { s: 'this 5 hours', w: 'this week' } as const;

/** The ring itself; `size` is the drawn width in pixels. */
export function Ring({ view, size = 22, stroke = 3 }: { view: Pick<RingView, 'left' | 'tone'>; size?: number; stroke?: number }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90 shrink-0" aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} style={{ stroke: 'var(--fill-strong)' }} />
      {view.left > 0 && (
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} strokeLinecap="round"
          strokeDasharray={`${(c * view.left) / 100} ${c}`}
          style={{ stroke: view.tone === 'ok' ? 'var(--green)' : 'var(--red)', transition: 'stroke-dasharray 600ms cubic-bezier(.22,1,.36,1)' }} />
      )}
    </svg>
  );
}

/** One line about the tightest limit, for the ring's details. */
export function ringSummary(v: RingView): string {
  const again = v.resetsAt ? `starts again ${startsAgain(v.resetsAt)}` : 'starts with your next use';
  if (v.left <= 0) return `${METER[v.meter]} limit reached, ${WINDOW[v.win]} · ${again}`;
  if (v.tone === 'low') return `${METER[v.meter]}, ${WINDOW[v.win]} · ${again}`;
  return `Your tightest limit · ${again}`;
}

export default function UsageRing({ onOpenAccount }: { onOpenAccount: (section: AccountSection) => void }) {
  const { usage } = useUsage();
  const view = ringView(usage);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const titleId = useId();

  useEffect(() => {
    if (!open) return;
    panel.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  if (!usage || !view) return null;
  const close = () => setOpen(false);
  const go = (s: AccountSection) => { close(); onOpenAccount(s); };
  const label = view.left <= 0 ? 'Usage: limit reached' : `Usage: ${view.left}% left`;

  return (
    <div className="relative">
      <button ref={button} type="button" data-agent="usage-ring" onClick={() => setOpen(o => !o)}
        className={`btn btn-icon ${open ? 'bg-fill text-label' : ''}`} aria-label={`${label}. Show details`} title={label}
        aria-expanded={open} aria-haspopup="dialog">
        <Ring view={view} />
      </button>
      <AnimatePresence>
        {open && (
          <>
            <motion.div key="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}
              className="fixed inset-0 z-40 bg-[var(--scrim)] sm:bg-transparent" onClick={close} aria-hidden="true" />
            <motion.div key="panel" ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} data-agent="usage-ring-details"
              initial={{ opacity: 0, y: 8, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8, scale: 0.98 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              className="fixed inset-x-0 bottom-0 z-50 max-h-[85vh] overflow-y-auto rounded-t-3xl bg-raised p-4 pb-[max(16px,env(safe-area-inset-bottom))] shadow-xl outline-none
                sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[340px] sm:rounded-2xl sm:pb-4 sm:origin-top-right ring-1 ring-separator">
              <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-fill-strong sm:hidden" aria-hidden="true" />
              <div className="flex items-center justify-between gap-2">
                <p id={titleId} className="text-[13px] font-semibold text-label">Usage</p>
                <span className="rounded-full px-2 py-0.5 text-[11.5px] font-semibold text-[#b4532f] dark:text-[#f0a789]" style={{ background: 'rgba(217,119,87,.14)' }}>
                  {usage.planName} plan{usage.custom ? ' · set for you' : ''}
                </span>
              </div>

              <div className="mt-3 flex items-center gap-3">
                <Ring view={view} size={46} stroke={5} />
                <div className="min-w-0">
                  <p className="font-display text-[26px] font-semibold leading-none tracking-tight text-label tabular-nums">
                    {view.left <= 0 ? 'Limit reached' : `${view.left}% left`}
                  </p>
                  <p className="mt-1 text-xs text-label-2">{ringSummary(view)}</p>
                </div>
              </div>

              <div className="mt-4 space-y-2.5 border-t border-separator pt-3">
                <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-label-3">Studio work</p>
                <MeterBar label="This 5 hours" w={usage.meters!.studio.s} compact />
                <MeterBar label="This week" w={usage.meters!.studio.w} compact />
                {usage.meters!.studio.extra && <p className="flex items-center gap-1.5 text-xs text-green"><Icon name="gift" size={16} /> Extra Studio usage for when these run out.</p>}
                <p className="pt-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-label-3">AI</p>
                {usage.signedIn ? (
                  <>
                    <MeterBar label="This 5 hours" w={usage.meters!.ai.s} compact />
                    <MeterBar label="This week" w={usage.meters!.ai.w} compact />
                    {usage.meters!.ai.extra && <p className="flex items-center gap-1.5 text-xs text-green"><Icon name="gift" size={16} /> Extra AI usage for when these run out.</p>}
                  </>
                ) : (
                  <p className="text-xs text-label-2">AI needs an account. <button type="button" className="text-blue hover:underline" onClick={() => go('profile')}>Sign in, it’s free</button>.</p>
                )}
              </div>

              {view.tone === 'low' && <div className="mt-3"><UpgradeHint plan={usage.plan} reason={view.meter} onSignIn={() => go('profile')} /></div>}

              <div className="mt-3 flex justify-end">
                <button type="button" className="btn btn-plain btn-sm -mr-2" data-agent="usage-ring-open-account" onClick={() => go('usage')}>
                  Plan and usage <Icon name="arrowRight" size={14} />
                </button>
              </div>
            </motion.div>
          </>
        )}
      </AnimatePresence>
    </div>
  );
}
