/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 *
 * Request limits and security headers for the studio's server.
 *
 * Limits are per signed-in person, or per network address for anonymous visitors (so
 * clearing cookies doesn't reset them). They are kept in this process: with several
 * server instances each enforces its own share. Every number is adjustable:
 *   RATE_LIMIT_API_PER_MIN     all /api requests          (default 600)
 *   RATE_LIMIT_AI_PER_MIN      requests that call an AI    (default 30)
 *   RATE_LIMIT_HEAVY_PER_MIN   engine analyses and training (default 20)
 *   RATE_LIMIT=0               turns limits off (local development)
 */
import type { Request, Response, NextFunction } from 'express';

type Bucket = { tokens: number; at: number };

/** A token bucket per key: `perMin` requests a minute, with bursts up to the same number. */
export class RateLimiter {
  private buckets = new Map<string, Bucket>();
  constructor(private perMin: number, private clock: () => number = Date.now) {}

  /** True when the request may go ahead; otherwise the seconds to wait. */
  take(key: string): true | number {
    const t = this.clock();
    const rate = this.perMin / 60_000;
    const b = this.buckets.get(key) ?? { tokens: this.perMin, at: t };
    b.tokens = Math.min(this.perMin, b.tokens + (t - b.at) * rate);
    b.at = t;
    if (b.tokens >= 1) {
      b.tokens -= 1;
      this.buckets.set(key, b);
      return true;
    }
    this.buckets.set(key, b);
    return Math.ceil((1 - b.tokens) / rate / 1000);
  }

  /** Forgets keys whose buckets have refilled (keeps memory bounded). */
  sweep() {
    const t = this.clock();
    for (const [k, b] of this.buckets) if (b.tokens + (t - b.at) * (this.perMin / 60_000) >= this.perMin) this.buckets.delete(k);
  }

  get size() { return this.buckets.size; }
}

/** Routes that call an AI model (each one costs a model call). */
export const AI_ROUTES = [
  /^\/api\/analyze-dataset$/, /^\/api\/pipeline-intelligence$/, /^\/api\/model-narrative$/, /^\/api\/eda\/narrative$/,
  /^\/api\/sql-assistant$/, /^\/api\/code-assistant$/, /^\/api\/deep-quality-audit$/, /^\/api\/hypothesis-lab\/(generate|interpret)$/, /^\/api\/swarm\//,
  /^\/api\/agent\/run$/, /^\/api\/ab-test-interpreter$/, /^\/api\/model-explainer$/, /^\/api\/executive-pdf-report$/,
  /^\/api\/etl-script-generator$/, /^\/api\/dashboard\//, /^\/api\/ai\/(test-key|refresh-models)$/,
];
/** Routes that start real computation on the engine. */
export const HEAVY_ROUTES = [/^\/api\/engine\/(run|pipelines)\//, /^\/api\/engine\/pipelines\/run$/, /^\/api\/train$/, /^\/api\/engine\/datasets\/upload$/,
  /^\/api\/engine\/models\/[^/]+\/predict$/, /^\/api\/kernel\/sessions(\/[^/]+\/restart)?$/];
/** Polling a job's progress doesn't count against the limits. */
const EXEMPT = [/^\/api\/jobs\//, /^\/api\/engine\/jobs\/[^/]+$/, /^\/api\/auth\//];

export function limitsFromEnv(env: NodeJS.ProcessEnv = process.env) {
  const n = (v: string | undefined, d: number) => { const x = Number(v); return Number.isFinite(x) && x > 0 ? x : d; };
  return {
    enabled: env.RATE_LIMIT !== '0',
    api: n(env.RATE_LIMIT_API_PER_MIN, 600),
    ai: n(env.RATE_LIMIT_AI_PER_MIN, 30),
    heavy: n(env.RATE_LIMIT_HEAVY_PER_MIN, 20),
    live: n(env.RATE_LIMIT_LIVE_PER_MIN, 1200),
  };
}

export function rateLimitMiddleware(limits = limitsFromEnv(), clock: () => number = Date.now, exempt?: (req: Request) => boolean) {
  const api = new RateLimiter(limits.api, clock);
  const ai = new RateLimiter(limits.ai, clock);
  const heavy = new RateLimiter(limits.heavy, clock);
  const live = new RateLimiter(limits.live ?? 1200, clock);
  setInterval(() => { api.sweep(); ai.sweep(); heavy.sweep(); live.sweep(); }, 5 * 60_000).unref?.();
  return (req: Request, res: Response, next: NextFunction) => {
    if (!limits.enabled || !req.path.startsWith('/api/') || EXEMPT.some(r => r.test(req.path)) || exempt?.(req)) return next();
    const s = req.session;
    const who = s?.kind === 'user' ? `u:${s.iss}|${s.sub}` : `ip:${req.ip}`;
    // Live signals (presence, typing in a shared cell) are small and frequent: their own bucket.
    // So is the notebook editor asking for completions and help as someone types.
    const quick = req.path === '/api/live/publish' || /^\/api\/kernel\/sessions\/[^/]+\/(complete|inspect)$/.test(req.path);
    const checks: Array<[RateLimiter, string]> = quick ? [[live, 'live updates']] : [[api, 'requests']];
    if (req.method !== 'GET' && AI_ROUTES.some(r => r.test(req.path))) checks.push([ai, 'AI requests']);
    if (req.method !== 'GET' && HEAVY_ROUTES.some(r => r.test(req.path))) checks.push([heavy, 'analyses']);
    for (const [limiter, what] of checks) {
      const ok = limiter.take(who);
      if (ok !== true) {
        res.setHeader('Retry-After', String(ok));
        return res.status(429).json({ error: `Too many ${what} in a short time. Try again in ${ok} s.`, code: 'rate_limited', retryAfter: ok });
      }
    }
    next();
  };
}

/**
 * Browser security headers. The content security policy only locks down framing, plugins
 * and the base URL, so it can't break the app's scripts, styles or workers.
 */
export function securityHeaders(opts: { hsts: boolean }) {
  return (_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Content-Security-Policy', "frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'");
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), payment=(), usb=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    if (opts.hsts) res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    next();
  };
}

/**
 * Which proxies to believe about the visitor's address (Express's `trust proxy`). Cloud Run's
 * front end is always one hop and is always believed. A Google Cloud load balancer in front of
 * it (scripts/setup_lb_cloudrun.sh) adds its own address to X-Forwarded-For; that address is
 * believed only when it is listed in TRUSTED_PROXY_IPS (comma-separated). Without the list, a
 * visitor behind the load balancer would look like the load balancer, and everyone would share
 * one rate limit. A forged X-Forwarded-For can't use this: only the listed addresses are skipped.
 */
export function trustProxy(env: NodeJS.ProcessEnv = process.env): (addr: string, hop: number) => boolean {
  const listed = new Set((env.TRUSTED_PROXY_IPS || '').split(/[,\s]+/).map(s => s.trim()).filter(Boolean));
  return (addr, hop) => hop === 0 || listed.has(addr);
}
