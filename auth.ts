/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 *
 * Sessions, sign-in and workspaces for the studio's server.
 *
 * Every visitor gets a signed, httpOnly session cookie. Without signing in, the
 * session is a private, anonymous workspace tied to that browser. With single
 * sign-on configured (any OpenID Connect provider: Google, Microsoft Entra ID,
 * Okta, Auth0, Keycloak…), people sign in with their work account, and their
 * workspace follows them across browsers and devices.
 *
 * The workspace decides the engine tenant the server sends upstream
 * (X-Engine-Tenant), so one person's or company's datasets, models and runs are
 * never visible to anyone else. The browser never chooses its own tenant.
 *
 * Settings (environment):
 *   SESSION_SECRET        32+ random characters; signs cookies and derives tenant ids. Required in production.
 *   AUTH_REQUIRED=1       Only signed-in people may use the studio (enterprise deployments).
 *   OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET   Turn single sign-on on.
 *   OIDC_PROVIDER_NAME    Shown on the button ("Google", "Microsoft", "Okta"…).
 *   PUBLIC_URL            The studio's public address, for the sign-in callback.
 *   AUTH_ALLOWED_DOMAINS  Comma-separated email domains allowed to sign in (empty = any).
 *   WORKSPACE_MODE        "user" (default: each person their own) or "org" (everyone with the
 *                         same email domain shares one workspace).
 *   SESSION_DAYS          How long a sign-in lasts (default 7).
 */
import { createHmac, randomBytes, timingSafeEqual, createHash } from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from 'jose';

export type Session = {
  /** Random id of this browser session. */
  sid: string;
  kind: 'anon' | 'user';
  /** Signed-in people only. */
  sub?: string;
  iss?: string;
  email?: string;
  name?: string;
  /** Unix seconds. */
  iat: number;
  exp: number;
};

export type AuthConfig = {
  secret: string;
  secretIsEphemeral: boolean;
  authRequired: boolean;
  oidc: null | { issuer: string; clientId: string; clientSecret: string; providerName: string };
  publicUrl: string | null;
  allowedDomains: string[];
  workspaceMode: 'user' | 'org';
  sessionDays: number;
  secureCookies: boolean;
};

export const SESSION_COOKIE = 'dss_session';
const FLOW_COOKIE = 'dss_oidc';
const ANON_DAYS = 365;

export function authConfigFromEnv(env: NodeJS.ProcessEnv = process.env): AuthConfig {
  const fromEnv = (env.SESSION_SECRET || '').trim();
  const issuer = (env.OIDC_ISSUER || '').trim().replace(/\/+$/, '');
  const clientId = (env.OIDC_CLIENT_ID || '').trim();
  const clientSecret = (env.OIDC_CLIENT_SECRET || '').trim();
  return {
    secret: fromEnv.length >= 32 ? fromEnv : randomBytes(32).toString('hex'),
    secretIsEphemeral: fromEnv.length < 32,
    authRequired: env.AUTH_REQUIRED === '1',
    oidc: issuer && clientId && clientSecret
      ? { issuer, clientId, clientSecret, providerName: (env.OIDC_PROVIDER_NAME || '').trim() || 'your work account' }
      : null,
    publicUrl: (env.PUBLIC_URL || '').trim().replace(/\/+$/, '') || null,
    allowedDomains: (env.AUTH_ALLOWED_DOMAINS || '').split(',').map(d => d.trim().toLowerCase().replace(/^@/, '')).filter(Boolean),
    workspaceMode: env.WORKSPACE_MODE === 'org' ? 'org' : 'user',
    sessionDays: Math.max(1, Math.min(90, Number(env.SESSION_DAYS) || 7)),
    secureCookies: env.NODE_ENV === 'production' || env.COOKIE_SECURE === '1',
  };
}

// ------------------------------------------------------------------ signed values
const b64 = (buf: Buffer | string) => Buffer.from(buf).toString('base64url');

export function sign(secret: string, value: unknown): string {
  const body = b64(JSON.stringify(value));
  const mac = createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${mac}`;
}

export function unsign<T>(secret: string, token: string | undefined): T | null {
  if (!token || token.length > 4096) return null;
  const dot = token.lastIndexOf('.');
  if (dot < 1) return null;
  const body = token.slice(0, dot);
  const mac = Buffer.from(token.slice(dot + 1));
  const want = Buffer.from(createHmac('sha256', secret).update(body).digest('base64url'));
  if (mac.length !== want.length || !timingSafeEqual(mac, want)) return null;
  try { return JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as T; } catch { return null; }
}

export function parseCookies(header: string | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (header || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) {
      const k = part.slice(0, i).trim();
      try { out[k] = decodeURIComponent(part.slice(i + 1).trim()); } catch { /* malformed cookie */ }
    }
  }
  return out;
}

function cookie(cfg: AuthConfig, name: string, value: string, maxAgeS: number): string {
  return [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${Math.max(0, Math.floor(maxAgeS))}`,
    ...(cfg.secureCookies ? ['Secure'] : [])].join('; ');
}

function appendCookie(res: Response, value: string) {
  const prev = res.getHeader('Set-Cookie');
  res.setHeader('Set-Cookie', [...(Array.isArray(prev) ? prev : prev ? [String(prev)] : []), value]);
}

// ------------------------------------------------------------------ sessions and workspaces
const now = () => Math.floor(Date.now() / 1000);

export function newAnonSession(): Session {
  const t = now();
  return { sid: randomBytes(18).toString('base64url'), kind: 'anon', iat: t, exp: t + ANON_DAYS * 86400 };
}

export function readSession(cfg: AuthConfig, req: Request): Session | null {
  const s = unsign<Session>(cfg.secret, parseCookies(req.headers.cookie)[SESSION_COOKIE]);
  if (!s || typeof s.sid !== 'string' || (s.kind !== 'anon' && s.kind !== 'user') || !(s.exp > now())) return null;
  return s;
}

export function writeSession(cfg: AuthConfig, res: Response, s: Session) {
  appendCookie(res, cookie(cfg, SESSION_COOKIE, sign(cfg.secret, s), s.exp - now()));
}

const digest = (cfg: AuthConfig, value: string) => createHmac('sha256', cfg.secret).update(value).digest('hex').slice(0, 24);

export function emailDomain(email: string | undefined): string | null {
  const at = (email || '').lastIndexOf('@');
  return at > 0 ? email!.slice(at + 1).toLowerCase() : null;
}

/**
 * The engine workspace (tenant) for a session. Opaque hashes, so tenant ids reveal no one's
 * identity: `anon-…` for an anonymous browser, `u-…` per person, `org-…` per email domain.
 */
export function workspaceId(cfg: AuthConfig, s: Session): string {
  if (s.kind === 'anon') return `anon-${digest(cfg, `anon:${s.sid}`)}`;
  if (cfg.workspaceMode === 'org') {
    const domain = emailDomain(s.email);
    if (domain) return `org-${digest(cfg, `org:${domain}`)}`;
  }
  return `u-${digest(cfg, `user:${s.iss}|${s.sub}`)}`;
}

declare module 'express-serve-static-core' {
  interface Request {
    session?: Session;
    workspace?: string;
  }
}

/** Paths that work without signing in, even when AUTH_REQUIRED=1. */
const PUBLIC_API = [/^\/api\/auth\//, /^\/api\/ai\/status$/, /^\/api\/ml-service\/status$/];

/**
 * Gives every request a session (creating an anonymous one when needed) and its workspace.
 * With AUTH_REQUIRED=1, /api calls from people who haven't signed in get 401.
 */
export function sessionMiddleware(cfg: AuthConfig) {
  return (req: Request, res: Response, next: NextFunction) => {
    let s = readSession(cfg, req);
    if (!s) {
      s = newAnonSession();
      writeSession(cfg, res, s);
    }
    req.session = s;
    req.workspace = workspaceId(cfg, s);
    if (cfg.authRequired && s.kind !== 'user' && req.path.startsWith('/api/') && !PUBLIC_API.some(r => r.test(req.path))) {
      return res.status(401).json({ error: 'Sign in to use the studio.', code: 'auth_required' });
    }
    next();
  };
}

/**
 * Refuses state-changing /api requests sent from another site (cross-site request forgery).
 * SameSite=Lax cookies already stop most; this also covers older browsers.
 */
export function sameOriginGuard(cfg: AuthConfig) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || !req.path.startsWith('/api/')) return next();
    const origin = req.get('origin');
    if (!origin) return next(); // same-origin fetches from older browsers, curl, server-to-server
    let host: string;
    try { host = new URL(origin).host; } catch { return res.status(403).json({ error: 'Cross-site request refused.', code: 'bad_origin' }); }
    const allowed = new Set([req.get('host'), ...(cfg.publicUrl ? [new URL(cfg.publicUrl).host] : [])]);
    if (!allowed.has(host)) return res.status(403).json({ error: 'Cross-site request refused.', code: 'bad_origin' });
    next();
  };
}

// ------------------------------------------------------------------ OpenID Connect sign-in
type Discovery = { authorization_endpoint: string; token_endpoint: string; jwks_uri: string; issuer: string; end_session_endpoint?: string };
type Flow = { state: string; nonce: string; verifier: string; returnTo: string; exp: number };

export type OidcDeps = { fetch: typeof fetch; jwks?: (uri: string) => JWTVerifyGetKey };

export function createOidc(cfg: AuthConfig, deps: OidcDeps = { fetch }) {
  let discovery: { at: number; doc: Discovery } | null = null;
  let jwks: { uri: string; get: JWTVerifyGetKey } | null = null;

  async function discover(): Promise<Discovery> {
    if (!cfg.oidc) throw new Error('Single sign-on is not configured.');
    if (discovery && Date.now() - discovery.at < 3600_000) return discovery.doc;
    const r = await deps.fetch(`${cfg.oidc.issuer}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(10_000) });
    if (!r.ok) throw new Error(`The sign-in provider's discovery document answered ${r.status}.`);
    const doc = await r.json() as Discovery;
    if (!doc.authorization_endpoint || !doc.token_endpoint || !doc.jwks_uri) throw new Error('The sign-in provider is missing required endpoints.');
    discovery = { at: Date.now(), doc };
    return doc;
  }

  function keys(uri: string): JWTVerifyGetKey {
    if (!jwks || jwks.uri !== uri) jwks = { uri, get: (deps.jwks ?? (u => createRemoteJWKSet(new URL(u))))(uri) };
    return jwks.get;
  }

  function callbackUrl(req: Request): string {
    const base = cfg.publicUrl ?? `${req.protocol}://${req.get('host')}`;
    return `${base}/api/auth/callback`;
  }

  /** GET /api/auth/login → the provider's sign-in page. */
  async function login(req: Request, res: Response) {
    if (!cfg.oidc) return res.status(404).json({ error: 'Single sign-on is not configured on this studio.' });
    try {
      const doc = await discover();
      const returnTo = typeof req.query.returnTo === 'string' && req.query.returnTo.startsWith('/') && !req.query.returnTo.startsWith('//')
        ? req.query.returnTo : '/';
      const flow: Flow = { state: randomBytes(16).toString('base64url'), nonce: randomBytes(16).toString('base64url'),
        verifier: randomBytes(32).toString('base64url'), returnTo, exp: now() + 600 };
      appendCookie(res, cookie(cfg, FLOW_COOKIE, sign(cfg.secret, flow), 600));
      const url = new URL(doc.authorization_endpoint);
      url.search = new URLSearchParams({
        response_type: 'code', client_id: cfg.oidc.clientId, redirect_uri: callbackUrl(req), scope: 'openid email profile',
        state: flow.state, nonce: flow.nonce, code_challenge: b64(createHash('sha256').update(flow.verifier).digest()), code_challenge_method: 'S256',
      }).toString();
      return res.redirect(302, url.toString());
    } catch (err: any) {
      console.error('[auth] sign-in start failed:', err?.message ?? err);
      return res.redirect(302, '/?signin=unavailable');
    }
  }

  /** Checks the provider's answer; returns the signed-in session, or a reason it was refused. */
  async function complete(req: Request): Promise<{ session: Session; returnTo: string } | { error: string }> {
    if (!cfg.oidc) return { error: 'not_configured' };
    const flow = unsign<Flow>(cfg.secret, parseCookies(req.headers.cookie)[FLOW_COOKIE]);
    const { code, state, error } = req.query as Record<string, string | undefined>;
    if (error) return { error: 'provider_refused' };
    if (!flow || flow.exp < now() || !state || state !== flow.state || !code) return { error: 'expired' };
    const doc = await discover();
    const tokenRes = await deps.fetch(doc.token_endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: callbackUrl(req), client_id: cfg.oidc.clientId,
        client_secret: cfg.oidc.clientSecret, code_verifier: flow.verifier }).toString(),
      signal: AbortSignal.timeout(15_000),
    });
    if (!tokenRes.ok) return { error: 'token_exchange_failed' };
    const tokens = await tokenRes.json() as { id_token?: string };
    if (!tokens.id_token) return { error: 'no_id_token' };
    let claims: Record<string, unknown>;
    try {
      ({ payload: claims } = await jwtVerify(tokens.id_token, keys(doc.jwks_uri), { issuer: doc.issuer || cfg.oidc.issuer, audience: cfg.oidc.clientId }));
    } catch {
      return { error: 'bad_token' };
    }
    if (claims.nonce !== flow.nonce) return { error: 'bad_token' };
    const email = typeof claims.email === 'string' ? claims.email.toLowerCase() : undefined;
    if (claims.email_verified === false) return { error: 'email_unverified' };
    if (cfg.allowedDomains.length && !cfg.allowedDomains.includes(emailDomain(email) ?? '')) return { error: 'domain_not_allowed' };
    if (cfg.workspaceMode === 'org' && !email) return { error: 'email_required' };
    const t = now();
    return {
      returnTo: flow.returnTo,
      session: { sid: randomBytes(18).toString('base64url'), kind: 'user', sub: String(claims.sub), iss: String(claims.iss), email,
        name: typeof claims.name === 'string' ? claims.name.slice(0, 120) : undefined, iat: t, exp: t + cfg.sessionDays * 86400 },
    };
  }

  /** GET /api/auth/callback. */
  async function callback(req: Request, res: Response) {
    appendCookie(res, cookie(cfg, FLOW_COOKIE, '', 0));
    try {
      const out = await complete(req);
      if ('error' in out) return res.redirect(302, `/?signin=${encodeURIComponent(out.error)}`);
      writeSession(cfg, res, out.session);
      return res.redirect(302, out.returnTo);
    } catch (err: any) {
      console.error('[auth] sign-in failed:', err?.message ?? err);
      return res.redirect(302, '/?signin=unavailable');
    }
  }

  return { login, callback, complete, discover };
}

/** What the browser may know about its own session (never the cookie or tenant secret). */
export function describeSession(cfg: AuthConfig, req: Request) {
  const s = req.session;
  return {
    signedIn: s?.kind === 'user',
    user: s?.kind === 'user' ? { email: s.email ?? null, name: s.name ?? null } : null,
    workspace: s ? (s.kind === 'anon' ? 'browser' : cfg.workspaceMode === 'org' && emailDomain(s.email) ? 'organisation' : 'personal') : null,
    organisation: s?.kind === 'user' && cfg.workspaceMode === 'org' ? emailDomain(s.email) : null,
    authRequired: cfg.authRequired,
    sso: cfg.oidc ? { provider: cfg.oidc.providerName } : null,
  };
}
