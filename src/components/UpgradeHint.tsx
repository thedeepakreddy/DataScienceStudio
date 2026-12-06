/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The studio's upgrade suggestion: when a limit stops the work, a limit is nearly used, or the plan
// leaves a feature out, it says what the next plan up would give, in real numbers (src/plans.ts),
// with one button. Guests sign in (Free is free); Pro and Ultra aren't on sale yet, so people reserve
// them, free, and the owner sees the reservation under Sales. Nothing here charges anyone.
import React, { useEffect, useState } from 'react';
import { Icon } from './icons/Icon';
import AiIcon from './AiIcon';
import { upgradeFor, type UpgradeReason } from '../plans';
import { usePlanPolicy } from '../utils/usePlanPolicy';

let reservedPlan: string | null | undefined;          // undefined: not asked yet
let asking: Promise<void> | null = null;
const heard = new Set<() => void>();

function loadReservation() {
  if (reservedPlan !== undefined || asking) return;
  asking = fetch('/api/plans/reservation', { credentials: 'same-origin', cache: 'no-store' })
    .then(r => (r.ok ? r.json() : null))
    .then(j => { reservedPlan = j?.plan ?? null; heard.forEach(f => f()); })
    .catch(() => { reservedPlan = null; })
    .finally(() => { asking = null; });
}

export function UpgradeHint({ plan, reason, onSignIn, tone = 'card' }: {
  plan: string | null | undefined; reason: UpgradeReason;
  /** Opens sign-in; without it a guest is told where to sign in. */
  onSignIn?: () => void;
  /** 'card': a panel of its own; 'inline': inside the usage banner. */
  tone?: 'card' | 'inline';
}) {
  const policy = usePlanPolicy();
  const up = upgradeFor(plan, reason, policy);
  const [, rerender] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (up?.action !== 'reserve') return;
    const f = () => rerender(x => x + 1);
    heard.add(f);
    loadReservation();
    return () => { heard.delete(f); };
  }, [up?.action]);
  if (!up) return null;

  const name = up.to === 'pro' ? 'Pro' : up.to === 'team' ? 'Ultra' : 'Free';
  const reserved = up.action === 'reserve' && reservedPlan === up.to;
  const reserve = async () => {
    setBusy(true); setError(null);
    try {
      const r = await fetch('/api/plans/reserve', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plan: up.to }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j?.error || 'Reserving didn’t work. Please try again in a minute.');
      reservedPlan = j?.plan ?? up.to;
      heard.forEach(f => f());
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  };

  const text = reserved ? `You’ve reserved ${name}. We’ll let you know when it’s available; nothing to pay until then.` : up.text;
  return (
    <div data-agent="upgrade-hint" className={tone === 'card' ? 'rounded-2xl p-3.5 flex gap-3 bg-[linear-gradient(135deg,rgba(233,215,184,.32),rgba(217,119,87,.12))] dark:bg-[linear-gradient(135deg,rgba(233,215,184,.10),rgba(217,119,87,.14))]' : 'mt-2 pt-2 border-t border-separator flex gap-2.5'}>
      {/* AI limits show the studio's AI mark; everything else, the plan's crown. Orange is for AI only. */}
      {reserved ? <Icon name="check" size={tone === 'card' ? 24 : 18} className={`${tone === 'card' ? '' : 'mt-0.5'} text-green`} />
        : reason === 'ai' ? <AiIcon className={`${tone === 'card' ? 'w-6 h-6' : 'w-[18px] h-[18px] mt-0.5'} shrink-0 text-[#C15F3C] dark:text-[#E8825F]`} />
        : <Icon name="crownStar" size={tone === 'card' ? 24 : 18} className={`${tone === 'card' ? '' : 'mt-0.5'} text-[#c8902a]`} />}
      <div className="min-w-0 flex-1">
        <p className="text-xs leading-relaxed text-label-2">
          {text}
          {up.action === 'signin' && !onSignIn && ' Sign in above to get it.'}
        </p>
        {error && <p className="mt-1 text-xs text-red">{error}</p>}
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {up.action === 'signin' && onSignIn && <button type="button" className="btn btn-primary btn-sm" onClick={onSignIn}>{up.button}</button>}
          {up.action === 'reserve' && !reserved && (
            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={() => void reserve()}>{busy ? 'Reserving…' : up.button}</button>
          )}
          <a href="/pricing/" target="_blank" rel="noopener" className="inline-flex items-center gap-0.5 text-xs text-blue hover:underline">
            Compare plans <Icon name="arrowUpRight" size={12} label="(opens in a new tab)" />
          </a>
        </div>
      </div>
    </div>
  );
}
