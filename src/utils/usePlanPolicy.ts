/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The plans' limits as the owner set them (GET /api/plans/limits), so the pages that describe the
// plans show what the server enforces right now. Until it answers, and if it can't, the defaults
// in src/plans.ts are shown (they are what the server starts from). The AI allowance arrives as a
// share of Free's (Free = 1); only the ratios between plans are ever shown.
import { useEffect, useState } from 'react';
import { DEFAULT_PLAN_POLICY, type PlanLimits, type PlanPolicy, type PlanTier, type WorkUnit } from '../plans';

const TIERS: PlanTier[] = ['guest', 'free', 'pro', 'team'];
let cached: PlanPolicy | null = null;
let loading: Promise<PlanPolicy> | null = null;

/** The answer, checked: anything missing or odd keeps its default. */
export function readPlanPolicy(raw: unknown): PlanPolicy {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d);
  const tiers = {} as Record<PlanTier, PlanLimits>;
  for (const t of TIERS) {
    const d = DEFAULT_PLAN_POLICY.tiers[t], x = r.tiers?.[t] ?? {};
    tiers[t] = Object.fromEntries(Object.entries(d).map(([k, v]) => [k, num(x[k], v)])) as unknown as PlanLimits;
  }
  const units = Object.fromEntries(Object.entries(DEFAULT_PLAN_POLICY.units).map(([k, v]) => [k, num(r.units?.[k], v)])) as Record<WorkUnit, number>;
  const ownKeyTiers = Array.isArray(r.ownKeyTiers) ? (r.ownKeyTiers as unknown[]).filter((t): t is PlanTier => TIERS.includes(t as PlanTier)) : DEFAULT_PLAN_POLICY.ownKeyTiers;
  return { tiers, units, ownKeyFactor: num(r.ownKeyFactor, DEFAULT_PLAN_POLICY.ownKeyFactor) || DEFAULT_PLAN_POLICY.ownKeyFactor, ownKeyTiers };
}

export function loadPlanPolicy(): Promise<PlanPolicy> {
  if (cached) return Promise.resolve(cached);
  loading ??= fetch('/api/plans/limits', { credentials: 'same-origin' })
    .then(r => (r.ok ? r.json() : null))
    .then(j => (cached = j ? readPlanPolicy(j) : DEFAULT_PLAN_POLICY))
    .catch(() => DEFAULT_PLAN_POLICY)
    .finally(() => { loading = null; });
  return loading;
}

export function usePlanPolicy(): PlanPolicy {
  const [p, setP] = useState<PlanPolicy>(cached ?? DEFAULT_PLAN_POLICY);
  useEffect(() => { let on = true; void loadPlanPolicy().then(x => { if (on) setP(x); }); return () => { on = false; }; }, []);
  return p;
}
