/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// Usage limits per plan, like Claude's. Two meters, each with a 5-hour window (it starts at a
// person's first use) and a weekly window; whichever runs out first stops them:
//   - AI: what the studio pays, in dollars (Claude's real cost; ARC and Gemini at a fixed cost per
//     call the owner sets). Calls made with a person's own key cost the studio nothing and don't count.
//   - Studio: work units (an analysis or SQL query 1, a forecast 3, training 5, AutoML 10, notebook
//     code 2 a minute, uploads by size). The owner sets the weights.
//
// The owner sets every plan's numbers and each person's own rule in the owner dashboard; the
// engine keeps the shared record (mlops_service/engine/usage.py works the same way). This server
// checks before any work starts and charges at once, so requests sent together can't all slip in;
// it sends what it counted to the engine every few seconds and takes back everyone's totals.
//
// Who is counted: the person (Gmail dots and +tags don't make a new person); for Guest and Free,
// also their device and their network, so new accounts, cleared cookies or a private window don't
// start over. Kept free of side effects so it can be tested on its own.

import { createHash } from 'crypto';

export type Tier = 'guest' | 'free' | 'pro' | 'team' | 'unlimited';
export type PlanTier = Exclude<Tier, 'unlimited'>;
export type Meter = 'ai' | 'studio';
export type Win = 's' | 'w';
export const METERS: Meter[] = ['ai', 'studio'];
export const SESSION_MS = 5 * 3_600_000;
export const WEEK_MS = 7 * 86_400_000;
export const WINDOWS: Record<Win, number> = { s: SESSION_MS, w: WEEK_MS };
export const PLAN_TIERS: PlanTier[] = ['guest', 'free', 'pro', 'team'];
export const TIERS: Tier[] = [...PLAN_TIERS, 'unlimited'];
export const TIER_NAMES: Record<Tier, string> = { guest: 'Guest', free: 'Free', pro: 'Pro', team: 'Team', unlimited: 'Unlimited' };

export interface TierLimits {
  ai5h: number; aiWeek: number; studio5h: number; studioWeek: number;
  /** Python or R notebooks running at once. */
  notebooks: number;
  /** The biggest file one upload may be, in MB. */
  uploadMb: number;
  /** Scheduled pipelines at once. */
  schedules: number;
}
export const LIMIT_FIELDS: (keyof TierLimits)[] = ['ai5h', 'aiWeek', 'studio5h', 'studioWeek', 'notebooks', 'uploadMb', 'schedules'];
export const METER_FIELD: Record<Meter, Record<Win, keyof TierLimits>> = { ai: { s: 'ai5h', w: 'aiWeek' }, studio: { s: 'studio5h', w: 'studioWeek' } };

export type UnitName = 'analysis' | 'sql' | 'forecast' | 'text' | 'train' | 'automl' | 'pipeline' | 'predict' | 'notebookMinute' | 'upload10Mb';
export interface PersonRule { tier?: Tier; scale?: number; limits?: Partial<TierLimits>; until?: number }
export interface UsagePolicy {
  tiers: Record<PlanTier, TierLimits>;
  units: Record<UnitName, number>;
  aiCallUsd: number;
  deviceFactor: number;
  networkFactor: number;
  guestNetworkFactor: number;
  /** A person's own ARC key: their AI calls count this many times less (10: ten times the usage). */
  ownKeyFactor: number;
  /** The plans that may add their own ARC key (an unlimited rule and owners always may). */
  ownKeyTiers: PlanTier[];
  people: Record<string, PersonRule>;
}

export const DEFAULT_TIERS: Record<PlanTier, TierLimits> = {
  guest: { ai5h: 0, aiWeek: 0, studio5h: 15, studioWeek: 30, notebooks: 0, uploadMb: 10, schedules: 0 },
  free: { ai5h: 0.10, aiWeek: 0.50, studio5h: 100, studioWeek: 400, notebooks: 2, uploadMb: 100, schedules: 0 },
  pro: { ai5h: 1.20, aiWeek: 5.00, studio5h: 800, studioWeek: 4000, notebooks: 6, uploadMb: 1000, schedules: 10 },
  team: { ai5h: 2.00, aiWeek: 8.00, studio5h: 1200, studioWeek: 6000, notebooks: 10, uploadMb: 2000, schedules: 20 },
};
export const DEFAULT_UNITS: Record<UnitName, number> = {
  analysis: 1, sql: 1, forecast: 3, text: 3, train: 5, automl: 10, pipeline: 5, predict: 0.2, notebookMinute: 2, upload10Mb: 1,
};
export const DEFAULT_POLICY: UsagePolicy = {
  tiers: DEFAULT_TIERS, units: DEFAULT_UNITS, aiCallUsd: 0.002, deviceFactor: 2, networkFactor: 10, guestNetworkFactor: 4, ownKeyFactor: 10, ownKeyTiers: ['pro', 'team'], people: {},
};
export const DISPOSABLE = new Set(['mailinator.com', 'guerrillamail.com', '10minutemail.com', 'tempmail.com', 'temp-mail.org', 'yopmail.com',
  'trashmail.com', 'sharklasers.com', 'getnada.com', 'dispostable.com', 'maildrop.cc', 'throwawaymail.com', 'fakeinbox.com', 'mintemail.com']);

const num = (v: unknown, lo: number, hi: number): number | null => {
  const f = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  return Number.isFinite(f) ? Math.min(Math.max(f, lo), hi) : null;
};

function readLimits(raw: unknown, base: TierLimits): TierLimits {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const out = { ...base };
  for (const f of LIMIT_FIELDS) { const v = num(r[f], 0, f.startsWith('ai') ? 100_000 : 10_000_000); if (v !== null) out[f] = v; }
  return out;
}

function readRule(raw: unknown): PersonRule | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const out: PersonRule = {};
  if (TIERS.includes(r.tier as Tier)) out.tier = r.tier as Tier;
  const scale = num(r.scale, 0, 1000);
  if (scale !== null && scale !== 1) out.scale = scale;
  if (r.limits && typeof r.limits === 'object') {
    const lim: Partial<TierLimits> = {};
    for (const f of LIMIT_FIELDS) { const v = num((r.limits as any)[f], 0, f.startsWith('ai') ? 100_000 : 10_000_000); if (v !== null) lim[f] = v; }
    if (Object.keys(lim).length) out.limits = lim;
  }
  const until = num(r.until, 0, 4e12);
  if (until) out.until = until;
  return Object.keys(out).length ? out : null;
}

/** The owner's usage policy as the engine sent it, with anything missing or odd replaced by the defaults. */
export function readUsagePolicy(raw: unknown): UsagePolicy {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>;
  const tiers = {} as Record<PlanTier, TierLimits>;
  for (const t of PLAN_TIERS) tiers[t] = readLimits(r.tiers?.[t], DEFAULT_TIERS[t]);
  const units = { ...DEFAULT_UNITS };
  for (const k of Object.keys(units) as UnitName[]) { const v = num(r.units?.[k], 0, 10_000); if (v !== null) units[k] = v; }
  const people: Record<string, PersonRule> = {};
  if (r.people && typeof r.people === 'object') for (const [k, v] of Object.entries(r.people)) { const rule = readRule(v); if (rule) people[k] = rule; }
  const f = (k: 'deviceFactor' | 'networkFactor' | 'guestNetworkFactor') => num(r[k], 1, 1000) ?? DEFAULT_POLICY[k];
  return {
    tiers, units, people, aiCallUsd: num(r.aiCallUsd, 0, 10) ?? DEFAULT_POLICY.aiCallUsd,
    deviceFactor: f('deviceFactor'), networkFactor: f('networkFactor'), guestNetworkFactor: f('guestNetworkFactor'),
    ownKeyFactor: num(r.ownKeyFactor, 1, 1000) ?? DEFAULT_POLICY.ownKeyFactor,
    ownKeyTiers: Array.isArray(r.ownKeyTiers) ? PLAN_TIERS.filter(t => t !== 'guest' && r.ownKeyTiers.includes(t)) : [...DEFAULT_POLICY.ownKeyTiers],
  };
}

/** One person, however their address is written (as usage.usage_key in the engine). */
export function usageKey(acct: string): string {
  const a = String(acct ?? '').trim().slice(0, 300);
  if (!a.startsWith('email:')) return a;
  const email = a.slice(6).toLowerCase();
  const at = email.indexOf('@');
  let local = at >= 0 ? email.slice(0, at) : email;
  let dom = at >= 0 ? email.slice(at + 1) : '';
  local = local.split('+')[0];
  if (dom === 'gmail.com' || dom === 'googlemail.com') { local = local.replace(/\./g, ''); dom = 'gmail.com'; }
  return `email:${local}@${dom}`;
}

/** The plan someone has before any rule: guests and throwaway email addresses get Guest. */
export function baseTier(signedIn: boolean, email?: string | null): PlanTier {
  if (!signedIn) return 'guest';
  const dom = String(email ?? '').toLowerCase().split('@')[1];
  return dom && DISPOSABLE.has(dom) ? 'guest' : 'free';
}

export interface Effective { tier: Tier; limits: TierLimits | null; rule: PersonRule | null }

export function effectiveLimits(p: UsagePolicy, key: string, base: PlanTier, now: number): Effective {
  let rule = p.people[key] ?? null;
  if (rule?.until && rule.until <= now) rule = null;
  const tier = rule?.tier ?? base;
  if (tier === 'unlimited') return { tier, limits: null, rule };
  const limits = { ...p.tiers[tier] };
  if (rule?.scale) for (const f of ['ai5h', 'aiWeek', 'studio5h', 'studioWeek'] as const) limits[f] *= rule.scale;
  if (rule?.limits) Object.assign(limits, rule.limits);
  return { tier, limits, rule };
}

export const scaleLimits = (l: TierLimits, k: number): TierLimits =>
  ({ ...l, ai5h: l.ai5h * k, aiWeek: l.aiWeek * k, studio5h: l.studio5h * k, studioWeek: l.studioWeek * k });

// ------------------------------------------------------------------ the record
export type Window = [number, number] | null;
export interface Entry {
  ai: Record<Win, Window>; studio: Record<Win, Window>;
  x: Record<Meter, number>;
  r: Record<Meter, Record<Win, number>>;
  seen: number;
}
export const newEntry = (): Entry => ({
  ai: { s: null, w: null }, studio: { s: null, w: null }, x: { ai: 0, studio: 0 }, r: { ai: { s: 0, w: 0 }, studio: { s: 0, w: 0 } }, seen: 0,
});

function readEntry(raw: any): Entry {
  const e = newEntry();
  if (!raw || typeof raw !== 'object') return e;
  for (const m of METERS) {
    for (const w of ['s', 'w'] as Win[]) {
      const win = raw[m]?.[w];
      if (Array.isArray(win) && win.length === 2 && win.every((v: unknown) => typeof v === 'number' && Number.isFinite(v))) e[m][w] = [win[0], win[1]];
      const rt = raw.r?.[m]?.[w];
      if (typeof rt === 'number' && Number.isFinite(rt)) e.r[m][w] = rt;
    }
    const x = raw.x?.[m];
    if (typeof x === 'number' && x > 0) e.x[m] = x;
  }
  if (typeof raw.seen === 'number') e.seen = raw.seen;
  return e;
}

/** Adds `amount` to both windows of `meter` at time t (a window that ended starts again at t) and
 *  takes `extra` from the extra usage. Counting from before a reset is ignored. As the engine does. */
export function applyDelta(e: Entry, meter: Meter, amount: number, extra: number, t: number) {
  for (const win of ['s', 'w'] as Win[]) {
    if (t < (e.r[meter][win] || 0)) continue;
    const w = e[meter][win];
    if (!w || t >= w[0] + WINDOWS[win]) { if (amount > 0) e[meter][win] = [t, amount]; }
    else w[1] = Math.max(0, w[1] + amount);
  }
  if (extra) e.x[meter] = Math.max(0, (e.x[meter] || 0) - extra);
  e.seen = Math.max(e.seen, t);
}

/** Used and when it resets, for one window (nothing used once the window has ended). */
export function usedIn(e: Entry | undefined, meter: Meter, win: Win, now: number): { used: number; resetsAt: number | null } {
  const w = e?.[meter][win];
  if (!w || now >= w[0] + WINDOWS[win]) return { used: 0, resetsAt: null };
  return { used: w[1], resetsAt: w[0] + WINDOWS[win] };
}

export interface Subject { key: string; limits: TierLimits | null; scope: 'person' | 'device' | 'network' }
export interface Stop { meter: Meter; window: Win; resetsAt: number | null; scope: Subject['scope']; tier: Tier; never: boolean }
export interface Ticket { keys: string[]; meter: Meter; amount: number; extraFrom: string | null; t: number }
export type Delta = { k: string; m: Meter; a: number; x: number; t: number };
/** Either a ticket (charged) or what stopped it. */
export type Reservation = { ok: true; ticket: Ticket; stop: null } | { ok: false; ticket: null; stop: Stop };

export function createUsageLedger(clock: () => number = Date.now) {
  let entries = new Map<string, Entry>();
  let pending: Delta[] = [];
  let globalReset: Record<Meter, Record<Win, number>> | null = null;

  const entry = (k: string) => {
    let e = entries.get(k);
    if (!e) {
      e = newEntry();
      if (globalReset) e.r = JSON.parse(JSON.stringify(globalReset));
      entries.set(k, e);
    }
    return e;
  };
  const add = (d: Delta) => { applyDelta(entry(d.k), d.m, d.a, d.x, d.t); pending.push(d); };

  return {
    /** Checks every subject's windows and charges them at once, or says what stopped it.
     *  A window that still has room lets one more action through (so the last bit isn't wasted);
     *  a full one stops it, unless the person has extra usage the owner gave them. */
    reserve(subjects: Subject[], meter: Meter, amount: number, tier: Tier): Reservation {
      const t = clock();
      const limited = subjects.filter(s => s.limits);
      if (!(amount > 0) || !limited.length) return { ok: true, ticket: { keys: [], meter, amount: 0, extraFrom: null, t }, stop: null };
      const over: Array<{ s: Subject; win: Win; resetsAt: number | null; never: boolean }> = [];
      for (const s of limited) {
        for (const win of ['w', 's'] as Win[]) {
          const lim = s.limits![METER_FIELD[meter][win]];
          const { used, resetsAt } = usedIn(entries.get(s.key), meter, win, t);
          if (lim <= 0 || used >= lim) over.push({ s, win, resetsAt, never: lim <= 0 });
        }
      }
      let extraFrom: string | null = null;
      if (over.length) {
        const person = subjects.find(s => s.scope === 'person');
        const onlyPerson = over.every(o => o.s.scope === 'person' && !o.never);
        if (person && onlyPerson && (entries.get(person.key)?.x[meter] ?? 0) >= amount) extraFrom = person.key;
        else {
          const pick = over.find(o => o.never) ?? over.find(o => o.s.scope === 'person' && o.win === 'w') ?? over.find(o => o.s.scope === 'person') ?? over[0];
          return { ok: false, ticket: null, stop: { meter, window: pick.win, resetsAt: pick.resetsAt, scope: pick.s.scope, tier, never: pick.never } };
        }
      }
      for (const s of limited) add({ k: s.key, m: meter, a: amount, x: s.key === extraFrom ? amount : 0, t });
      return { ok: true, ticket: { keys: limited.map(s => s.key), meter, amount, extraFrom, t }, stop: null };
    },
    /** The real amount, once known (AI's cost, a notebook cell's minutes): charges the difference. */
    settle(ticket: Ticket, actual: number) {
      const diff = actual - ticket.amount;
      if (!ticket.keys.length || Math.abs(diff) < 1e-9) return;
      for (const k of ticket.keys) add({ k, m: ticket.meter, a: diff, x: k === ticket.extraFrom && diff > 0 ? diff : 0, t: ticket.t });
    },
    /** Charges after the fact, without checking (work that already ran). */
    charge(subjects: Subject[], meter: Meter, amount: number) {
      const t = clock();
      if (amount > 0) for (const s of subjects) if (s.limits) add({ k: s.key, m: meter, a: amount, x: 0, t });
    },
    entry: (k: string) => entries.get(k),
    /** What to send to the engine (and forget, unless sending fails: then give it back). */
    takePending(): Delta[] { const out = pending; pending = []; return out; },
    restorePending(ds: Delta[]) { pending = [...ds, ...pending]; },
    /** The engine's merged record replaces ours; what we counted since we sent is added again. */
    load(ledger: Record<string, unknown>) {
      const next = new Map<string, Entry>();
      for (const [k, v] of Object.entries(ledger ?? {})) {
        if (k === '__all__') { globalReset = readEntry({ r: (v as any)?.r }).r; continue; }
        if (!k.startsWith('__')) next.set(k, readEntry(v));
      }
      entries = next;
      for (const d of pending) applyDelta(entry(d.k), d.m, d.a, d.x, d.t);
    },
    get size() { return entries.size; },
  };
}
export type UsageLedger = ReturnType<typeof createUsageLedger>;

/** How much of each window is used, in percent, and when it resets (what people see). */
export function meterView(e: Entry | undefined, limits: TierLimits | null, now: number) {
  const out = {} as Record<Meter, { s: { pct: number; resetsAt: number | null }; w: { pct: number; resetsAt: number | null }; extra: boolean }>;
  for (const m of METERS) {
    const row = { extra: (e?.x[m] ?? 0) > 0 } as any;
    for (const win of ['s', 'w'] as Win[]) {
      const { used, resetsAt } = usedIn(e, m, win, now);
      const lim = limits ? limits[METER_FIELD[m][win]] : null;
      row[win] = { pct: lim === null ? 0 : lim <= 0 ? 100 : Math.min(100, Math.floor((used / lim) * 100 + 1e-9)), resetsAt };
    }
    out[m] = row;
  }
  return out;
}

// ------------------------------------------------------------------ what a request costs
export type Charge =
  | { meter: 'studio'; amount: number; what: string; kind: 'run' | 'upload' | 'kernel' }
  | { meter: null; what: 'notebooks' | 'schedules' | 'upload-url' };

const RUN_WEIGHT = (name: string): UnitName =>
  name === 'ml.automl' || name === 'mlops.retrain_if_drift' ? 'automl'
    : name === 'ml.predict' ? 'predict'
      : name.startsWith('ts.') ? 'forecast'
        : name.startsWith('text.') ? 'text'
          : name.startsWith('bayes.') || name.startsWith('ml.') ? 'train'
            : 'analysis';

const STUDIO_ROUTES: Array<[RegExp, UnitName]> = [
  [/^\/api\/engine\/(catalog\/query|datasets\/[^/]+\/query)$/, 'sql'],
  [/^\/api\/engine\/pipelines\/run$/, 'pipeline'],
  [/^\/api\/engine\/models\/[^/]+\/predict$/, 'predict'],
  [/^\/api\/(train|run-ml-prediction|agent\/(retrain-with-transform|drop-feature))$/, 'train'],
  [/^\/api\/agent\/run$/, 'automl'],   // the agent's loop trains several models
  [/^\/api\/forecast$/, 'forecast'],
  [/^\/api\/(predict)$/, 'predict'],
  [/^\/api\/(eda|stats\/[a-z-]+|hypothesis-lab\/run-test|monitor\/drift|drift-metrics|agent\/check-multicollinearity|deep-quality-audit)$/, 'analysis'],
  [/^\/api\/db-connections$/, 'sql'],
];
const UPLOAD_ROUTES = [/^\/api\/engine\/(datasets|files)\/upload$/, /^\/api\/engine\/catalog\/datasets\/[^/]+\/versions$/, /^\/api\/engine\/datasets$/];

/** What a request costs on the Studio meter (or which plan cap it needs checked), or null when it's free. */
export function chargeOf(method: string, path: string, bytes: number, units: Record<UnitName, number>): Charge | null {
  if (method !== 'POST' && method !== 'PUT') return null;
  const run = path.match(/^\/api\/engine\/run\/([A-Za-z0-9_.]+)$/);
  if (run) return { meter: 'studio', amount: units[RUN_WEIGHT(run[1])], what: `engine:${run[1]}`, kind: 'run' };
  if (/^\/api\/kernel\/sessions$/.test(path)) return { meter: null, what: 'notebooks' };
  if (/^\/api\/kernel\/sessions\/[^/]+\/execute$/.test(path)) return { meter: 'studio', amount: units.notebookMinute * 0.5, what: 'kernel:run', kind: 'kernel' };
  if (/^\/api\/engine\/schedules$/.test(path) && method === 'POST') return { meter: null, what: 'schedules' };
  if (/^\/api\/engine\/datasets\/upload-url$/.test(path)) return { meter: null, what: 'upload-url' };
  if (UPLOAD_ROUTES.some(r => r.test(path))) {
    return { meter: 'studio', amount: Math.max(0.05, (bytes / (10 * 1024 * 1024)) * units.upload10Mb), what: 'upload', kind: 'upload' };
  }
  for (const [re, unit] of STUDIO_ROUTES) if (re.test(path)) return { meter: 'studio', amount: units[unit], what: unit, kind: 'run' };
  return null;
}

/** A short, private id for a device or network (the record never holds the address itself). */
export const hashId = (s: string) => createHash('sha256').update(`usage:${s}`).digest('hex').slice(0, 20);

/** "in 2 h 10 min" / "in 3 days" - how long until a window starts again. */
export function untilText(resetsAt: number | null, now: number): string {
  if (!resetsAt) return '';
  const min = Math.max(1, Math.ceil((resetsAt - now) / 60_000));
  if (min < 60) return `in ${min} min`;
  const h = Math.floor(min / 60), m = min % 60;
  if (h < 48) return `in ${h} h${m ? ` ${m} min` : ''}`;
  return `in ${Math.round(h / 24)} days`;
}

/** What a person is told when a limit stops them. */
export function describeStop(stop: Stop, now: number): string {
  const what = stop.meter === 'ai' ? 'AI' : 'Studio';
  if (stop.never) {
    return stop.meter === 'ai' && stop.tier === 'guest'
      ? 'AI needs an account. Sign in (it’s free) to use Ask AI and the agents.'
      : `Your plan doesn’t include ${what} usage. Ask the studio’s owner if you need it.`;
  }
  const when = untilText(stop.resetsAt, now);
  const which = stop.window === 's' ? '5-hour' : 'weekly';
  if (stop.scope !== 'person') {
    return `This ${stop.scope} has used its ${which} ${what} allowance${stop.tier === 'guest' ? ' for guests' : ''}${when ? `; it starts again ${when}` : ''}.`
      + (stop.tier === 'guest' ? ' Sign in for your own allowance.' : '');
  }
  return `You’ve reached your ${which} ${what} limit${when ? `. It starts again ${when}` : ''}.`
    + (stop.tier === 'guest' ? ' Sign in for a bigger allowance.' : stop.tier === 'free' ? ' Pro, coming soon, has much more.' : '');
}

/** Whether this plan may use its own ARC key (guests never; owners and unlimited rules always). */
export function ownKeysAllowed(p: UsagePolicy, tier: Tier): boolean {
  return tier === 'unlimited' || (tier !== 'guest' && p.ownKeyTiers.includes(tier));
}
