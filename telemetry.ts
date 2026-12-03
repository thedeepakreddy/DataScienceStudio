/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// What the owner dashboard knows comes from here: the studio's server notes who is using the
// studio (account, sign-in method, browser, device, rough place), what they use, what fails
// (studio, kernels and browsers; the engine records its own) and who hits the rate limits.
// Events are queued and sent to the engine's owner area in batches (POST /v2/owner/events).
//
// It also enforces the owner's decisions: suspended accounts (everything, or AI only) and the
// announcement banner, both read from the engine every 30 s.
//
// Privacy: no data contents, no prompts, no cell code; the IP address is reduced to its
// network (/24 or /48) and a city, never stored whole (geo.ts).
import { randomBytes } from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { maskIp, type GeoLookup } from './geo';
import { AI_ROUTES } from './security';

export type OwnerEvent = { kind: 'seen' | 'use' | 'error' | 'limit' | 'owner' | 'ai'; t: number; [k: string]: unknown };
export type Suspension = { by?: string; at?: number; reason?: string; scope: 'all' | 'ai' };
export type OwnerState = { suspended: Record<string, Suspension>; announcement: { text: string; on: boolean; at?: number }; ai?: unknown; usage?: unknown };

export const DEVICE_COOKIE = 'dss_device';
const SEEN_EVERY_MS = 4 * 60_000;           // "online" on the dashboard means seen in the last 5 minutes
const MAX_QUEUE = 5000;

declare module 'express-serve-static-core' {
  interface Request { device?: string; acct?: string }
}

/** Browser, system and phone-or-not from the user agent (no fingerprinting beyond that). */
export function parseAgent(ua: string | undefined): { browser?: string; os?: string; mobile?: boolean } {
  if (!ua) return {};
  const v = (re: RegExp) => ua.match(re)?.[1]?.split('.')[0];
  const browser = /Edg\//.test(ua) ? `Edge ${v(/Edg\/([\d.]+)/)}`
    : /OPR\//.test(ua) ? `Opera ${v(/OPR\/([\d.]+)/)}`
    : /Firefox\//.test(ua) ? `Firefox ${v(/Firefox\/([\d.]+)/)}`
    : /Chrome\//.test(ua) ? `Chrome ${v(/Chrome\/([\d.]+)/)}`
    : /Safari\//.test(ua) ? `Safari ${v(/Version\/([\d.]+)/) ?? ''}`.trim()
    : undefined;
  const os = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android'
    : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'macOS' : /CrOS/.test(ua) ? 'ChromeOS' : /Linux/.test(ua) ? 'Linux' : undefined;
  return { browser, os, mobile: /Mobi|iPhone|Android.*Mobile/.test(ua) };
}

/** Who did something: the signed-in account, or the anonymous browser's workspace. */
export function acctOf(req: Request): string | undefined {
  const s = req.session;
  if (s?.kind === 'user') return s.acct ?? `${s.iss}|${s.sub}`;
  return req.workspace || undefined;
}

/** What a request uses, for "most used" and per-user counts (null: not counted). */
export function useOf(method: string, path: string, body?: any): string | null {
  if (method === 'GET' || method === 'HEAD') return null;
  if (path === '/api/agent/run' || path.startsWith('/api/swarm/')) return 'ai';
  if (AI_ROUTES.some(r => r.test(path))) return 'ai';
  const m = path.match(/^\/api\/engine\/run\/([A-Za-z0-9_.]+)$/);
  if (m) return `engine:${m[1]}`;
  if (/^\/api\/engine\/catalog\/query$/.test(path)) return 'sql';
  if (/^\/api\/engine\/pipelines\//.test(path)) return 'pipeline';
  if (/^\/api\/engine\/models\/[^/]+\/predict$/.test(path)) return 'model:predict';
  if (/^\/api\/engine\/datasets\/upload$/.test(path)) return 'upload';
  if (/^\/api\/kernel\/sessions\/[^/]+\/execute$/.test(path)) return 'kernel:run';
  if (path === '/api/kernel/sessions') return `kernel:${body?.language === 'r' ? 'r' : 'python'}`;
  if (path === '/api/github/commit') return 'github:save';
  if (/^\/api\/(train|predict|forecast|eda|stats\/)/.test(path)) return `studio:${path.slice(5).split('/')[0]}`;
  return null;
}

const serviceOf = (path: string) => (path.startsWith('/api/kernel/') ? 'kernels' : path.startsWith('/api/engine/') ? 'engine' : 'studio');

export type TelemetryOptions = {
  /** Sends a batch to the engine (POST /v2/owner/events); throws when it couldn't. */
  send: (events: OwnerEvent[]) => Promise<void>;
  /** Reads suspensions and the announcement (GET /v2/owner/state). */
  readState?: () => Promise<OwnerState>;
  geo?: GeoLookup | null;
  secureCookies?: boolean;
  version?: string;
  flushEveryMs?: number;
  stateEveryMs?: number;
  clock?: () => number;
};

export function createTelemetry(opts: TelemetryOptions) {
  const clock = opts.clock ?? Date.now;
  let queue: OwnerEvent[] = [];
  let state: OwnerState = { suspended: {}, announcement: { text: '', on: false } };
  let stateAt = 0;
  const lastSeen = new Map<string, number>();
  let flushing: Promise<void> | null = null;

  const push = (e: Omit<OwnerEvent, 't'> & { t?: number }) => {
    queue.push({ ...e, t: e.t ?? clock() } as OwnerEvent);
    if (queue.length > MAX_QUEUE) queue = queue.slice(-MAX_QUEUE);   // the engine is down for long: keep the newest
  };

  /** Sends what is queued; on failure keeps it for the next try. */
  const flush = async () => {
    if (flushing) return flushing;
    if (!queue.length) return;
    const batch = queue.splice(0, 1000);
    flushing = opts.send(batch).catch(err => {
      queue = [...batch, ...queue].slice(-MAX_QUEUE);
      console.warn(`[owner] could not send ${batch.length} events: ${err?.message || err}`);
    }).finally(() => { flushing = null; });
    return flushing;
  };

  const refreshState = async () => {
    if (!opts.readState) return state;
    try { state = await opts.readState(); stateAt = clock(); } catch (err: any) { console.warn(`[owner] could not read suspensions: ${err?.message || err}`); }
    return state;
  };

  const where = (req: Request) => {
    const place = opts.geo?.(req.ip || '') ?? null;
    return { ...(place ?? {}), net: maskIp(req.ip) ?? undefined };
  };

  const who = (req: Request) => {
    const s = req.session;
    const avatar = cookie(req.headers.cookie, 'dss_avatar');
    return {
      acct: acctOf(req), ws: req.workspace, device: req.device, ...(avatar && /^[a-z-]{2,20}$/.test(avatar) ? { avatar } : {}),
      ...(s?.kind === 'user' ? { name: s.name, email: s.email, provider: s.provider ?? 'oidc' } : {}),
    };
  };

  /** Device cookie, "seen" (at most every 4 minutes per account and device), uses, limits and failures. */
  const middleware = (req: Request, res: Response, next: NextFunction) => {
    if (!req.path.startsWith('/api/')) return next();
    let device = (req as any).cookies?.[DEVICE_COOKIE] ?? cookie(req.headers.cookie, DEVICE_COOKIE);
    if (!device || !/^d-[A-Za-z0-9_-]{10,40}$/.test(device)) {
      device = `d-${randomBytes(12).toString('base64url')}`;
      res.append('Set-Cookie', `${DEVICE_COOKIE}=${device}; Path=/; Max-Age=${2 * 365 * 86400}; HttpOnly; SameSite=Lax${opts.secureCookies ? '; Secure' : ''}`);
    }
    req.device = device;
    const acct = acctOf(req);
    req.acct = acct;
    if (acct && req.path !== '/api/telemetry/error') {
      const key = `${acct}|${device}`;
      const now = clock();
      if (now - (lastSeen.get(key) ?? 0) >= SEEN_EVERY_MS) {
        lastSeen.set(key, now);
        if (lastSeen.size > 50_000) lastSeen.clear();
        push({ kind: 'seen', ...who(req), ...parseAgent(req.get('user-agent')), ...where(req) });
      }
    }
    const started = clock();
    let errorText: string | undefined;
    const json = res.json.bind(res);
    (res as any).json = (body: any) => {
      if (res.statusCode >= 500 && body && typeof body === 'object') errorText = String(body.error ?? body.detail ?? '').slice(0, 400);
      return json(body);
    };
    res.on('finish', () => {
      const ms = clock() - started;
      if (res.statusCode === 429) {
        push({ kind: 'limit', acct, device, service: 'studio', message: `${req.method} ${req.path} refused by the rate limit` });
        return;
      }
      // The engine records its own failures; here only when it couldn't be reached (502–504).
      if (res.statusCode >= 500 && !(req.path.startsWith('/api/engine/') && res.statusCode < 502)) {
        push({ kind: 'error', acct, device, service: serviceOf(req.path), level: 'error', status: res.statusCode,
          message: `${req.method} ${req.path.replace(/\/(k_|nb_|ds_|m_|j_)[A-Za-z0-9]+/g, '/$1…')} ${res.statusCode}${errorText ? ` — ${errorText}` : ''}`,
          request: `${req.method} ${req.path} · ${ms} ms`, version: opts.version, ...parseAgent(req.get('user-agent')) });
      }
      const what = useOf(req.method, req.path, req.body);
      if (what && acct) push({ kind: 'use', acct, what, ok: res.statusCode < 400, ms });
    });
    next();
  };

  /** Refuses what a suspended account may not do (403, code "suspended"). */
  const enforce = (req: Request, res: Response, next: NextFunction) => {
    if (!req.path.startsWith('/api/') || /^\/api\/(auth\/|announcement$|telemetry\/|owner\/)/.test(req.path)) return next();
    const s = suspensionOf(req);
    if (!s) return next();
    const ai = req.method !== 'GET' && (AI_ROUTES.some(r => r.test(req.path)) || req.path === '/api/agent/run');
    if (s.scope === 'ai' && !ai) return next();
    return res.status(403).json({
      error: s.scope === 'ai' ? 'AI features are turned off for this account. Contact the studio’s owner if you think this is a mistake.'
        : 'This account is suspended. Contact the studio’s owner if you think this is a mistake.',
      code: 'suspended', scope: s.scope,
    });
  };

  const suspensionOf = (req: Request): Suspension | null => {
    const acct = req.acct ?? acctOf(req);
    return (acct && state.suspended[acct]) || null;
  };

  /** A browser error the page reported (POST /api/telemetry/error). */
  const browserError = (req: Request, body: any) => {
    const str = (v: unknown, n: number) => (typeof v === 'string' ? v.slice(0, n) : undefined);
    const message = str(body?.message, 600);
    if (!message) return false;
    push({ kind: 'error', service: 'browser', level: 'error', acct: req.acct ?? acctOf(req), device: req.device,
      message, stack: str(body?.stack, 8000), where: str(body?.where, 300), version: str(body?.version, 60) ?? opts.version,
      ...parseAgent(req.get('user-agent')), ...(() => { const p = opts.geo?.(req.ip || ''); return p ? { city: p.city, country: p.country } : {}; })() });
    return true;
  };

  const timers: ReturnType<typeof setInterval>[] = [];
  const start = () => {
    void refreshState();
    timers.push(setInterval(() => { void flush(); }, opts.flushEveryMs ?? 20_000));
    timers.push(setInterval(() => { void refreshState(); }, opts.stateEveryMs ?? 30_000));
    for (const t of timers) (t as any).unref?.();
  };
  const stop = () => { for (const t of timers) clearInterval(t); timers.length = 0; };

  return {
    middleware, enforce, browserError, flush, refreshState, start, stop,
    record: push,
    suspensionOf,
    get state() { return state; },
    get stateAge() { return clock() - stateAt; },
    get queued() { return queue.length; },
  };
}

function cookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return undefined;
}

/** Owners are the signed-in people whose verified email is in OWNER_EMAILS. */
export function ownerEmails(env: NodeJS.ProcessEnv = process.env): Set<string> {
  return new Set((env.OWNER_EMAILS || '').split(/[,\s]+/).map(e => e.trim().toLowerCase()).filter(e => e.includes('@')));
}
export function isOwner(req: Request, owners: Set<string>): boolean {
  const s = req.session;
  if (s?.kind !== 'user' || !s.email) return false;
  const email = s.email.toLowerCase();
  // Only a verified email counts (those sessions' account is "email:<address>").
  return owners.has(email) && s.acct === `email:${email}`;
}
