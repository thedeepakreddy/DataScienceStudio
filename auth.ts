/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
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
 *   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET   "Continue with Google" (an OAuth client of type Web application).
 *   GITHUB_APP_CLIENT_ID, GITHUB_APP_CLIENT_SECRET, GITHUB_APP_SLUG
 *                         "Continue with GitHub" and the GitHub connector: one GitHub App (see github.ts).
 *   GITHUB_URL, GITHUB_API_URL   Only for GitHub Enterprise Server (default github.com).
 *   RESEND_API_KEY, EMAIL_FROM   "Email me a sign-in link" (sent with Resend; see emailSignIn.ts).
 *
 * Google, GitHub and email links sign in the same person to the same workspace when they share
 * a verified email address. People signed in with OIDC_* keep the workspace of that account.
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
  /** How they signed in. Missing on sessions from before there was a choice (single sign-on). */
  provider?: Provider;
  /** The account their workspace belongs to: `email:<address>` for a verified email, else issuer and subject. */
  acct?: string;
  /** Unix seconds. */
  iat: number;
  exp: number;
};

export type Provider = 'oidc' | 'google' | 'github' | 'email';

export type AuthConfig = {
  secret: string;
  secretIsEphemeral: boolean;
  authRequired: boolean;
  oidc: null | { issuer: string; clientId: string; clientSecret: string; providerName: string };
  google: null | { clientId: string; clientSecret: string };
  github: null | { clientId: string; clientSecret: string; slug: string; web: string; api: string };
  email: null | { resendKey: string; from: string };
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
    google: env.GOOGLE_CLIENT_ID?.trim() && env.GOOGLE_CLIENT_SECRET?.trim()
      ? { clientId: env.GOOGLE_CLIENT_ID.trim(), clientSecret: env.GOOGLE_CLIENT_SECRET.trim() } : null,
    github: env.GITHUB_APP_CLIENT_ID?.trim() && env.GITHUB_APP_CLIENT_SECRET?.trim()
      ? githubConfig(env) : null,
    email: env.RESEND_API_KEY?.trim() && env.EMAIL_FROM?.trim()
      ? { resendKey: env.RESEND_API_KEY.trim(), from: env.EMAIL_FROM.trim() } : null,
    publicUrl: (env.PUBLIC_URL || '').trim().replace(/\/+$/, '') || null,
    allowedDomains: (env.AUTH_ALLOWED_DOMAINS || '').split(',').map(d => d.trim().toLowerCase().replace(/^@/, '')).filter(Boolean),
    workspaceMode: env.WORKSPACE_MODE === 'org' ? 'org' : 'user',
    sessionDays: Math.max(1, Math.min(90, Number(env.SESSION_DAYS) || 7)),
    secureCookies: env.NODE_ENV === 'production' || env.COOKIE_SECURE === '1',
  };
}

/** The GitHub App, on github.com or a GitHub Enterprise Server (GITHUB_URL, GITHUB_API_URL). */
function githubConfig(env: NodeJS.ProcessEnv) {
  const web = (env.GITHUB_URL || 'https://github.com').trim().replace(/\/+$/, '');
  const api = (env.GITHUB_API_URL || (web === 'https://github.com' ? 'https://api.github.com' : `${web}/api/v3`)).trim().replace(/\/+$/, '');
  return { clientId: env.GITHUB_APP_CLIENT_ID!.trim(), clientSecret: env.GITHUB_APP_CLIENT_SECRET!.trim(), slug: (env.GITHUB_APP_SLUG || '').trim(), web, api };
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

export function cookie(cfg: AuthConfig, name: string, value: string, maxAgeS: number): string {
  return [`${name}=${encodeURIComponent(value)}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${Math.max(0, Math.floor(maxAgeS))}`,
    ...(cfg.secureCookies ? ['Secure'] : [])].join('; ');
}

export function appendCookie(res: Response, value: string) {
  const prev = res.getHeader('Set-Cookie');
  res.setHeader('Set-Cookie', [...(Array.isArray(prev) ? prev : prev ? [String(prev)] : []), value]);
}

// ------------------------------------------------------------------ sessions and workspaces
export const now = () => Math.floor(Date.now() / 1000);

/** A secret for one purpose (email links, GitHub tokens…), so a value made for one is never accepted as another. */
export const purposeSecret = (cfg: AuthConfig, purpose: string) => createHmac('sha256', cfg.secret).update(`purpose:${purpose}`).digest('hex');

/** Why an email may not sign in here, or null when it may. */
export function emailProblem(cfg: AuthConfig, email: string | undefined): string | null {
  if (cfg.allowedDomains.length && !cfg.allowedDomains.includes(emailDomain(email) ?? '')) return 'domain_not_allowed';
  if (cfg.workspaceMode === 'org' && !email) return 'email_required';
  return null;
}

/** A signed-in session. A verified email decides the workspace, whichever way the person signed in. */
export function userSession(cfg: AuthConfig, who: { provider: Provider; iss: string; sub: string; email?: string; emailVerified: boolean; name?: string }): Session {
  const t = now();
  const email = who.email?.toLowerCase();
  return {
    sid: randomBytes(18).toString('base64url'), kind: 'user', provider: who.provider, iss: who.iss, sub: who.sub, email,
        name: who.name?.slice(0, 120),
    // Single sign-on keeps the workspace it always had (by account); the others share one per verified email.
    acct: who.provider !== 'oidc' && email && who.emailVerified ? `email:${email}` : `${who.iss}|${who.sub}`,
    iat: t, exp: t + cfg.sessionDays * 86400,
  };
}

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
  return `u-${digest(cfg, `user:${s.acct ?? `${s.iss}|${s.sub}`}`)}`;
}

declare module 'express-serve-static-core' {
  interface Request {
    session?: Session;
    workspace?: string;
  }
}

/** Paths that work without signing in, even when AUTH_REQUIRED=1. */
const PUBLIC_API = [/^\/api\/auth\//, /^\/api\/github\/callback$/, /^\/api\/ai\/status$/, /^\/api\/ml-service\/status$/];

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

type OidcProvider = { id: 'oidc' | 'google'; issuer: string; clientId: string; clientSecret: string; callbackPath: string };

/** Single sign-on with the provider in OIDC_* (the callback is /api/auth/callback). */
export function createOidc(cfg: AuthConfig, deps: OidcDeps = { fetch }) {
  return createOidcClient(cfg, cfg.oidc ? { id: 'oidc', ...cfg.oidc, callbackPath: '/api/auth/callback' } : null, deps);
}

/** "Continue with Google": Google is an OpenID Connect provider too (callback /api/auth/google/callback). */
export function createGoogle(cfg: AuthConfig, deps: OidcDeps = { fetch }) {
  return createOidcClient(cfg, cfg.google
    ? { id: 'google', issuer: 'https://accounts.google.com', ...cfg.google, callbackPath: '/api/auth/google/callback' } : null, deps);
}

function createOidcClient(cfg: AuthConfig, provider: OidcProvider | null, deps: OidcDeps) {
  let discovery: { at: number; doc: Discovery } | null = null;
  let jwks: { uri: string; get: JWTVerifyGetKey } | null = null;

  async function discover(): Promise<Discovery> {
    if (!provider) throw new Error('This sign-in is not configured.');
    if (discovery && Date.now() - discovery.at < 3600_000) return discovery.doc;
    const r = await deps.fetch(`${provider.issuer}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(10_000) });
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
    return `${base}${provider!.callbackPath}`;
  }

  /** GET /api/auth/login → the provider's sign-in page. */
  async function login(req: Request, res: Response) {
    if (!provider) return res.status(404).json({ error: 'This sign-in is not configured on this studio.' });
    try {
      const doc = await discover();
      const returnTo = typeof req.query.returnTo === 'string' && req.query.returnTo.startsWith('/') && !req.query.returnTo.startsWith('//')
        ? req.query.returnTo : '/';
      const flow: Flow = { state: randomBytes(16).toString('base64url'), nonce: randomBytes(16).toString('base64url'),
        verifier: randomBytes(32).toString('base64url'), returnTo, exp: now() + 600 };
      appendCookie(res, cookie(cfg, FLOW_COOKIE, sign(cfg.secret, flow), 600));
      const url = new URL(doc.authorization_endpoint);
      url.search = new URLSearchParams({
        response_type: 'code', client_id: provider.clientId, redirect_uri: callbackUrl(req), scope: 'openid email profile',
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
    if (!provider) return { error: 'not_configured' };
    const flow = unsign<Flow>(cfg.secret, parseCookies(req.headers.cookie)[FLOW_COOKIE]);
    const { code, state, error } = req.query as Record<string, string | undefined>;
    if (error) return { error: 'provider_refused' };
    if (!flow || flow.exp < now() || !state || state !== flow.state || !code) return { error: 'expired' };
    const doc = await discover();
    const tokenRes = await deps.fetch(doc.token_endpoint, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: callbackUrl(req), client_id: provider.clientId,
        client_secret: provider.clientSecret, code_verifier: flow.verifier }).toString(),
      signal: AbortSignal.timeout(15_000),
    });
    if (!tokenRes.ok) {
      // Log only Google's short machine-readable error code; never log the response body,
      // which could contain sensitive authentication data.
      const body = await tokenRes.json().catch(() => ({})) as { error?: unknown };
      const errorCode = typeof body.error === 'string' && /^[a-z0-9_]{1,80}$/i.test(body.error)
        ? body.error : `http_${tokenRes.status}`;
      console.error(`[auth] ${provider.id} token exchange rejected: ${errorCode}`);
      return { error: 'token_exchange_failed' };
    }
    const tokens = await tokenRes.json() as { id_token?: string };
    if (!tokens.id_token) return { error: 'no_id_token' };
    let claims: Record<string, unknown>;
    try {
      ({ payload: claims } = await jwtVerify(tokens.id_token, keys(doc.jwks_uri), { issuer: doc.issuer || provider.issuer, audience: provider.clientId }));
    } catch {
      return { error: 'bad_token' };
    }
    if (claims.nonce !== flow.nonce) return { error: 'bad_token' };
    const email = typeof claims.email === 'string' ? claims.email.toLowerCase() : undefined;
    if (claims.email_verified === false) return { error: 'email_unverified' };
    const problem = emailProblem(cfg, email);
    if (problem) return { error: problem };
    return {
      returnTo: flow.returnTo,
      session: userSession(cfg, { provider: provider.id, iss: String(claims.iss), sub: String(claims.sub), email,
        emailVerified: claims.email_verified === true, name: typeof claims.name === 'string' ? claims.name : undefined }),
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
    user: s?.kind === 'user' ? { email: s.email ?? null, name: s.name ?? null, provider: s.provider ?? 'oidc' } : null,
    workspace: s ? (s.kind === 'anon' ? 'browser' : cfg.workspaceMode === 'org' && emailDomain(s.email) ? 'organisation' : 'personal') : null,
    organisation: s?.kind === 'user' && cfg.workspaceMode === 'org' ? emailDomain(s.email) : null,
    authRequired: cfg.authRequired,
    sso: cfg.oidc ? { provider: cfg.oidc.providerName } : null,
    /** The other ways to sign in that this studio offers. */
    signIn: { google: !!cfg.google, github: !!cfg.github, email: !!cfg.email },
  };
}
