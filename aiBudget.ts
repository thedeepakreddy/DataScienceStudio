/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The owner's AI settings and the daily spending limits.
//
// The owner chooses, in the owner dashboard, which AI routes the studio uses and in what order
// (Claude, ARC, Gemini), the Claude model and how hard it thinks, and two daily limits in dollars:
// one for everyone together and one per person (with an own limit for anyone who needs one).
// The settings live in the engine's owner state and reach this server every 30 s with the
// suspensions. What Claude has cost today is counted here as calls finish (from the usage Claude
// reports), and merged every minute with the engine's totals so several servers see the same day.
// Days are UTC days. Kept free of side effects so it can be tested on its own.

export type AiRoute = 'claude' | 'arc' | 'gemini';
export const AI_ROUTE_NAMES: AiRoute[] = ['claude', 'arc', 'gemini'];

export interface AiSettings {
  /** The routes in the order they are tried; a route left out is off. */
  routes: AiRoute[];
  model: string;
  effort: 'low' | 'medium' | 'high';
  /** Everyone together, dollars per UTC day (null: no limit). */
  dailyUsd: number | null;
  /** Each person, dollars per UTC day (null: no limit). */
  userDailyUsd: number | null;
  /** A person's own limit, which replaces userDailyUsd for them. */
  users: Record<string, number>;
}

export const DEFAULT_AI_SETTINGS: AiSettings = {
  routes: ['claude', 'arc', 'gemini'], model: 'claude-haiku-5-5', effort: 'low', dailyUsd: null, userDailyUsd: null, users: {},
};

const money = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

/** The settings as the engine sent them, with anything missing or odd replaced by the defaults. */
export function readAiSettings(raw: unknown): AiSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  const routes = Array.isArray(r.routes) ? [...new Set(r.routes.filter((x: unknown): x is AiRoute => AI_ROUTE_NAMES.includes(x as AiRoute)))] : DEFAULT_AI_SETTINGS.routes;
  const users: Record<string, number> = {};
  if (r.users && typeof r.users === 'object') for (const [k, v] of Object.entries(r.users)) { const m = money(v); if (m !== null) users[k] = m; }
  return {
    routes,
    model: typeof r.model === 'string' && /^[a-z0-9.-]{3,60}$/.test(r.model) ? r.model : DEFAULT_AI_SETTINGS.model,
    effort: r.effort === 'medium' || r.effort === 'high' ? r.effort : 'low',
    dailyUsd: money(r.dailyUsd),
    userDailyUsd: money(r.userDailyUsd),
    users,
  };
}

export const utcDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

export type BudgetStop = { scope: 'everyone' | 'person'; limit: number; spent: number };

export function createAiBudget(clock: () => number = Date.now) {
  let day = utcDay(clock());
  let perUser = new Map<string, number>();
  let total = 0;
  let calls = 0;

  const roll = () => {
    const d = utcDay(clock());
    if (d !== day) { day = d; perUser = new Map(); total = 0; calls = 0; }
  };

  return {
    /** A finished call's cost. */
    record(acct: string | undefined, usd: number) {
      roll();
      if (!(usd > 0)) { calls++; return; }
      total += usd;
      calls++;
      const k = acct ?? 'unknown';
      perUser.set(k, (perUser.get(k) ?? 0) + usd);
    },
    /** The engine's totals for `forDay` (every server's calls): keep whichever is higher. */
    sync(forDay: string, spentByUser: Record<string, number>) {
      roll();
      if (forDay !== day) return;
      let sum = 0;
      for (const [k, v] of Object.entries(spentByUser)) {
        if (!(typeof v === 'number' && v >= 0)) continue;
        sum += v;
        if (v > (perUser.get(k) ?? 0)) perUser.set(k, v);
      }
      total = Math.max(total, sum);
    },
    /** Why Claude may not answer for this person right now, or null when it may. */
    check(acct: string | undefined, s: AiSettings): BudgetStop | null {
      roll();
      if (s.dailyUsd !== null && total >= s.dailyUsd) return { scope: 'everyone', limit: s.dailyUsd, spent: total };
      const limit = acct && acct in s.users ? s.users[acct] : s.userDailyUsd;
      const spent = perUser.get(acct ?? 'unknown') ?? 0;
      if (limit !== null && limit !== undefined && spent >= limit) return { scope: 'person', limit, spent };
      return null;
    },
    spentBy(acct: string | undefined) { roll(); return perUser.get(acct ?? 'unknown') ?? 0; },
    get today() { roll(); return { day, usd: total, calls }; },
  };
}

/** What a person is told when a daily limit stops Claude and no other route answered. */
export function describeBudgetStop(stop: BudgetStop): string {
  return stop.scope === 'everyone'
    ? 'The studio has used today’s AI allowance. AI features use their built-in versions until midnight UTC.'
    : 'You have used your AI allowance for today. AI features use their built-in versions until midnight UTC.';
}
