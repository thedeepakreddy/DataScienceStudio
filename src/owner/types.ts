/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// What the engine's owner area returns (mlops_service/engine/owner.py).
import type { GlobePoint } from './Globe';

export type Overview = {
  kpis: { users: number; signedIn: number; activeToday: number; online: number; active: number; activePrev: number; errors24h: number; errorsPrev24h: number; newUsers: number };
  series: { day: string; active: number; signups: number; errors: number; uses: number }[];
  countries: [string, number][];
  methods: Record<string, number>;
  mostUsed: [string, number][];
  attention: { level: string; text: string; where: string }[];
  points?: GlobePoint[];
};
export type Suspension = { by: string; at: number; reason: string; scope: 'all' | 'ai' };
export type UserRow = {
  acct: string; name?: string | null; email?: string | null; avatar?: string | null; provider: string; city?: string | null; country?: string | null;
  first: number; last: number; runs: number; ai: number; errors: number; devices: number; risk: 'low' | 'medium' | 'high'; suspended?: Suspension | null;
};
export type UserDetail = {
  acct: string; name?: string | null; email?: string | null; avatar?: string | null; provider?: string | null; ws?: string | null; city?: string | null; country?: string | null; first: number; last: number;
  devices: { id: string; browser?: string; os?: string; mobile?: boolean; city?: string; country?: string; first: number; last: number }[];
  places: { city?: string | null; country: string; last: number }[];
  counts: { runs: number; ai: number; errors: number; limited: number };
  sharedDeviceWith: string[];
  activity: { t: number; kind: string; what?: string; ok?: boolean; ms?: number; service?: string; message?: string; city?: string; country?: string }[];
  suspended?: Suspension | null; note: string; flags: Flag[];
  aiToday?: { usd: number; calls: number; limit?: number | null; defaultLimit?: number | null };
};
export type Issue = {
  id: string; service: string; level: string; message: string; count: number; users: number; names: string[]; first: number; last: number;
  status: 'new' | 'investigating' | 'known' | 'resolved'; version?: string;
  sample: { stack?: string; path?: string; status?: number; acct?: string; browser?: string; os?: string; city?: string; country?: string; request?: string; where?: string; t: number };
};
export type LogRow = { t: number; kind: string; service?: string; level?: string; message?: string; what?: string; who?: string; ok?: boolean; ms?: number; action?: string; target?: string };
export type Flag = { id: string; kind: string; level: 'high' | 'medium' | 'low'; who: string; detail: string; accts: string[] };
export type Service = { name: string; id: string; status: 'up' | 'degraded' | 'down'; ms: number | null; version?: string | null; detail?: string };
export type AiRoute = 'claude' | 'arc' | 'gemini';
export type AiSettings = {
  routes: AiRoute[]; model: string; effort: 'low' | 'medium' | 'high';
  dailyUsd: number | null; userDailyUsd: number | null; users: Record<string, number>; at?: number; by?: string;
};
export type AiRow = { key: string; usd: number; calls: number };
export type AiSpend = {
  day: string;
  today: { usd: number; calls: number; failed: number; in: number; out: number; cacheRead: number; cacheWrite: number; cacheShare: number };
  users: { acct: string; who: string; usd: number; calls: number }[];
  routes: AiRow[]; features: AiRow[];
  series: { day: string; usd: number; calls: number }[];
  settings: AiSettings;
};
export type Reservations = {
  total: number; plans: Record<'pro' | 'team', number>; prices: Record<'pro' | 'team', number>; monthlyUsd: number;
  series: { day: string; reserved: number }[];
  rows: { acct: string; plan: 'pro' | 'team'; at: number; first: number; name?: string | null; email?: string | null; country?: string | null }[];
};
