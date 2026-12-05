/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// This person's usage (percent of each window and when it starts again) and their notifications,
// shared by the account button, the Account sheet and the banner. The server counts and enforces
// everything; this only shows it. It refreshes on open, every minute, when the tab comes back,
// when the owner changes something (the live "usage" event), and right after any request the
// server stopped for a usage limit.
import { useEffect, useState } from 'react';
import { onLive } from '../engine/live';

export type UsageWindowView = { pct: number; resetsAt: number | null };
export type UsageNotice = { id: string; t: number; kind: string; title: string; body: string; read: boolean };
export type UsageInfo = {
  plan: 'guest' | 'free' | 'pro' | 'team' | 'unlimited'; planName: string; signedIn: boolean; unlimited: boolean; ready: boolean;
  meters: Record<'ai' | 'studio', { s: UsageWindowView; w: UsageWindowView; extra: boolean }> | null;
  caps: { notebooks: number; uploadMb: number; schedules: number } | null;
  custom: boolean; until: number | null; notices: UsageNotice[]; unread: number;
  /** May add their own ARC key, and how many times further the AI meter goes with it. */
  ownKeys?: boolean; ownKeyFactor?: number;
};

let info: UsageInfo | null = null;
let stopped: string | null = null;          // the last "you've reached your limit" message, until the next refresh clears it
let stoppedMeter: string | null = null;     // which limit stopped it (studio, ai, notebooks, upload, schedules)
let loading: Promise<void> | null = null;
let started = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());

export async function refreshUsage(): Promise<void> {
  if (loading) return loading;
  loading = (async () => {
    try {
      const r = await fetch('/api/usage', { credentials: 'same-origin', cache: 'no-store' });
      if (r.ok) {
        info = await r.json();
        if (stopped && (stoppedMeter === 'studio' || stoppedMeter === 'ai') && info?.meters && !Object.values(info.meters).some(m => m.s.pct >= 100 || m.w.pct >= 100)) { stopped = null; stoppedMeter = null; }
        emit();
      }
    } catch { /* tried again on the next refresh */ } finally { loading = null; }
  })();
  return loading;
}

export async function markNoticesRead(ids?: string[]): Promise<void> {
  if (info) {
    info = { ...info, notices: info.notices.map(n => (!ids || ids.includes(n.id) ? { ...n, read: true } : n)) };
    info.unread = info.notices.filter(n => !n.read).length;
    emit();
  }
  try { await fetch('/api/notices/read', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(ids ? { ids } : {}) }); } catch { /* next refresh shows the truth */ }
}

/** Watches the studio's own requests: one the server stopped for a usage limit refreshes the meters at once. */
function watchRequests() {
  if (typeof window === 'undefined' || (window.fetch as { usageWatched?: boolean }).usageWatched) return;
  const base = window.fetch.bind(window);
  const watched = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const res = await base(input, init);
    if (res.status === 429 || res.status === 413) {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/api/') && !url.includes('/api/usage')) {
        res.clone().json().then((b: { code?: string; error?: string; meter?: string }) => {
          if (b?.code === 'usage_limit') { stopped = b.error ?? null; stoppedMeter = b.meter ?? (res.status === 413 ? 'upload' : 'studio'); emit(); void refreshUsage(); }
        }).catch(() => null);
      }
    }
    return res;
  }) as typeof fetch & { usageWatched?: boolean };
  watched.usageWatched = true;
  window.fetch = watched;
}

function start() {
  if (started || typeof window === 'undefined') return;
  started = true;
  watchRequests();
  void refreshUsage();
  setInterval(() => { if (document.visibilityState === 'visible') void refreshUsage(); }, 60_000);
  window.addEventListener('focus', () => void refreshUsage());
  // Everyone hears the owner's change at once; a short random wait keeps them from all asking together.
  onLive('usage', () => { setTimeout(() => void refreshUsage(), Math.random() * 4000); });
  onLive('resume', () => void refreshUsage());
}

/** Clears the "stopped" message once the person has seen it (a feature limit doesn't clear on its own). */
export function clearStopped() { stopped = null; stoppedMeter = null; emit(); }

export function useUsage(): { usage: UsageInfo | null; stopped: string | null; stoppedMeter: string | null } {
  const [, set] = useState(0);
  useEffect(() => {
    start();
    const l = () => set(x => x + 1);
    listeners.add(l);
    return () => { listeners.delete(l); };
  }, []);
  return { usage: info, stopped, stoppedMeter };
}

/** "in 3 h 20 min", "in 2 days" */
export function startsAgain(t: number | null, now = Date.now()): string {
  if (!t) return '';
  const min = Math.max(1, Math.ceil((t - now) / 60_000));
  if (min < 60) return `in ${min} min`;
  if (min < 24 * 60) { const h = Math.floor(min / 60), m = min % 60; return `in ${h} h${m ? ` ${m} min` : ''}`; }
  const d = Math.round(min / 1440);
  return `in ${d} day${d === 1 ? '' : 's'}`;
}

/** The fullest window, for the banner. */
export function fullest(u: UsageInfo | null): { meter: 'ai' | 'studio'; win: 's' | 'w'; pct: number; resetsAt: number | null } | null {
  if (!u?.meters) return null;
  let best: { meter: 'ai' | 'studio'; win: 's' | 'w'; pct: number; resetsAt: number | null } | null = null;
  for (const meter of ['ai', 'studio'] as const) {
    if (meter === 'ai' && !u.signedIn) continue;            // guests have no AI allowance; they're asked to sign in instead
    for (const win of ['s', 'w'] as const) {
      const w = u.meters[meter][win];
      if (!best || w.pct > best.pct) best = { meter, win, pct: w.pct, resetsAt: w.resetsAt };
    }
  }
  return best;
}

/** At or under this much left, the usage ring turns red. */
export const LOW_LEFT_PCT = 20;
export type RingView = { left: number; tone: 'ok' | 'low'; meter: 'ai' | 'studio'; win: 's' | 'w'; resetsAt: number | null };

/**
 * The usage ring in the top bar: how much is left of the tightest limit (the fullest window of
 * either meter). Green while more than 20% is left, red at 20% or less. None for unlimited
 * accounts, or before the server has answered.
 */
export function ringView(u: UsageInfo | null): RingView | null {
  if (!u || u.unlimited || !u.meters) return null;
  const f = fullest(u);
  if (!f) return null;
  const left = Math.max(0, Math.min(100, Math.round(100 - f.pct)));
  return { left, tone: left > LOW_LEFT_PCT ? 'ok' : 'low', meter: f.meter, win: f.win, resetsAt: f.resetsAt };
}
