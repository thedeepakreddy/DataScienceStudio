import { describe, expect, it } from 'vitest';
import { SignJWT, exportJWK, generateKeyPair, createLocalJWKSet } from 'jose';
import { authConfigFromEnv, createOidc, newAnonSession, parseCookies, sign, unsign, workspaceId, type Session } from '../../auth';
import { RateLimiter } from '../../security';

const SECRET = 'x'.repeat(40);
const baseEnv = { SESSION_SECRET: SECRET, OIDC_ISSUER: 'https://idp.example', OIDC_CLIENT_ID: 'studio', OIDC_CLIENT_SECRET: 'shh',
  PUBLIC_URL: 'https://studio.example' };

function fakeRes() {
  const headers: Record<string, any> = {};
  return {
    headers, redirected: '' as string,
    getHeader: (k: string) => headers[k.toLowerCase()],
    setHeader: (k: string, v: any) => { headers[k.toLowerCase()] = v; },
    redirect(_code: number, url: string) { this.redirected = url; return this; },
    status() { return this; }, json() { return this; },
  };
}
const cookiesFrom = (res: ReturnType<typeof fakeRes>) => ([] as string[]).concat(res.headers['set-cookie'] ?? [])
  .map(c => c.split(';')[0]).join('; ');

/** A fake OpenID provider: discovery, a token endpoint that mints ID tokens, and its signing key. */
async function fakeIdp(claims: Record<string, unknown>) {
  const { publicKey, privateKey } = await generateKeyPair('RS256');
  const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'RS256' };
  let nonce = '';
  const fetchFn = (async (url: string, init?: RequestInit) => {
    if (url.endsWith('/.well-known/openid-configuration')) {
      return new Response(JSON.stringify({ issuer: 'https://idp.example', authorization_endpoint: 'https://idp.example/auth',
        token_endpoint: 'https://idp.example/token', jwks_uri: 'https://idp.example/jwks' }));
    }
    if (url === 'https://idp.example/token') {
      const body = new URLSearchParams(String(init?.body));
      if (body.get('code') !== 'good-code' || !body.get('code_verifier')) return new Response('{}', { status: 400 });
      const idToken = await new SignJWT({ nonce, ...claims }).setProtectedHeader({ alg: 'RS256', kid: 'k1' })
        .setIssuer('https://idp.example').setAudience('studio').setSubject('user-123').setIssuedAt().setExpirationTime('5m').sign(privateKey);
      return new Response(JSON.stringify({ id_token: idToken }));
    }
    return new Response('not found', { status: 404 });
  }) as typeof fetch;
  return { fetchFn, jwks: () => createLocalJWKSet({ keys: [jwk] }), setNonce: (n: string) => { nonce = n; } };
}

async function signIn(env: Record<string, string>, claims: Record<string, unknown>, code = 'good-code') {
  const cfg = authConfigFromEnv(env as any);
  const idp = await fakeIdp(claims);
  const oidc = createOidc(cfg, { fetch: idp.fetchFn, jwks: idp.jwks });
  const req: any = { query: { returnTo: '/report' }, headers: {}, protocol: 'https', get: () => 'studio.example' };
  const res = fakeRes();
  await oidc.login(req, res as any);
  const auth = new URL(res.redirected);
  expect(auth.origin + auth.pathname).toBe('https://idp.example/auth');
  expect(auth.searchParams.get('code_challenge_method')).toBe('S256');
  expect(auth.searchParams.get('redirect_uri')).toBe('https://studio.example/api/auth/callback');
  idp.setNonce(auth.searchParams.get('nonce')!);
  const cb: any = { query: { code, state: auth.searchParams.get('state') }, headers: { cookie: cookiesFrom(res) }, protocol: 'https', get: () => 'studio.example' };
  return { cfg, out: await oidc.complete(cb), oidc, cb };
}

describe('signed values', () => {
  it('round-trips and rejects tampering', () => {
    const t = sign(SECRET, { a: 1 });
    expect(unsign(SECRET, t)).toEqual({ a: 1 });
    expect(unsign('y'.repeat(40), t)).toBeNull();
    const [body, mac] = t.split('.');
    const forged = Buffer.from(JSON.stringify({ a: 2 })).toString('base64url');
    expect(unsign(SECRET, `${forged}.${mac}`)).toBeNull();
    expect(unsign(SECRET, `${body}.`)).toBeNull();
    expect(unsign(SECRET, undefined)).toBeNull();
  });

  it('parses cookies', () => {
    expect(parseCookies('a=1; dss_session=x%2Ey; bad')).toEqual({ a: '1', dss_session: 'x.y' });
  });
});

describe('workspaces', () => {
  const cfg = authConfigFromEnv({ SESSION_SECRET: SECRET } as any);
  const user = (email: string, sub = 's1'): Session => ({ sid: 'z', kind: 'user', sub, iss: 'https://idp', email, iat: 0, exp: 9e9 });

  it('gives every anonymous browser its own opaque workspace', () => {
    const a = workspaceId(cfg, newAnonSession()), b = workspaceId(cfg, newAnonSession());
    expect(a).toMatch(/^anon-[0-9a-f]{24}$/);
    expect(a).not.toBe(b);
  });

  it('per person by default, per email domain in org mode, never revealing the email', () => {
    expect(workspaceId(cfg, user('ana@acme.com'))).not.toBe(workspaceId(cfg, user('bo@acme.com', 's2')));
    const org = authConfigFromEnv({ SESSION_SECRET: SECRET, WORKSPACE_MODE: 'org' } as any);
    const w = workspaceId(org, user('ana@acme.com'));
    expect(w).toMatch(/^org-/);
    expect(w).toBe(workspaceId(org, user('bo@acme.com', 's2')));
    expect(w).not.toBe(workspaceId(org, user('cy@other.com', 's3')));
    expect(w).not.toContain('acme');
  });

  it('depends on the server secret, so ids can’t be guessed', () => {
    const other = authConfigFromEnv({ SESSION_SECRET: 'q'.repeat(40) } as any);
    expect(workspaceId(cfg, user('ana@acme.com'))).not.toBe(workspaceId(other, user('ana@acme.com')));
  });
});

describe('single sign-on (OpenID Connect)', () => {
  it('signs a person in with a verified ID token', async () => {
    const { out } = await signIn(baseEnv, { email: 'Ana@Acme.com', email_verified: true, name: 'Ana' });
    expect('session' in out && out.session.kind).toBe('user');
    if ('session' in out) {
      expect(out.session.email).toBe('ana@acme.com');
      expect(out.session.sub).toBe('user-123');
      expect(out.returnTo).toBe('/report');
    }
  });

  it('enforces allowed email domains and verified emails', async () => {
    expect((await signIn({ ...baseEnv, AUTH_ALLOWED_DOMAINS: 'acme.com' }, { email: 'eve@evil.com' })).out).toEqual({ error: 'domain_not_allowed' });
    expect('session' in (await signIn({ ...baseEnv, AUTH_ALLOWED_DOMAINS: 'acme.com' }, { email: 'ana@acme.com' })).out).toBe(true);
    expect((await signIn(baseEnv, { email: 'ana@acme.com', email_verified: false })).out).toEqual({ error: 'email_unverified' });
  });

  it('refuses a wrong state, a failed code exchange and a token with the wrong nonce', async () => {
    const { oidc, cb } = await signIn(baseEnv, { email: 'a@b.co' });
    expect(await oidc.complete({ ...cb, query: { ...cb.query, state: 'forged' } })).toEqual({ error: 'expired' });
    expect((await signIn(baseEnv, { email: 'a@b.co' }, 'bad-code')).out).toEqual({ error: 'token_exchange_failed' });
    expect((await signIn(baseEnv, { email: 'a@b.co', nonce: 'replayed' })).out).toEqual({ error: 'bad_token' });
  });

  it('refuses an ID token signed by someone else', async () => {
    const cfg = authConfigFromEnv(baseEnv as any);
    const real = await fakeIdp({ email: 'a@b.co' });
    const impostor = await fakeIdp({ email: 'a@b.co' });
    const oidc = createOidc(cfg, { fetch: impostor.fetchFn, jwks: real.jwks });
    const res = fakeRes();
    await oidc.login({ query: {}, headers: {}, protocol: 'https', get: () => 'x' } as any, res as any);
    const auth = new URL(res.redirected);
    impostor.setNonce(auth.searchParams.get('nonce')!);
    const out = await oidc.complete({ query: { code: 'good-code', state: auth.searchParams.get('state') }, headers: { cookie: cookiesFrom(res) },
      protocol: 'https', get: () => 'x' } as any);
    expect(out).toEqual({ error: 'bad_token' });
  });

  it('only returns to paths on this site after signing in', async () => {
    const cfg = authConfigFromEnv(baseEnv as any);
    const idp = await fakeIdp({});
    const oidc = createOidc(cfg, { fetch: idp.fetchFn, jwks: idp.jwks });
    const res = fakeRes();
    await oidc.login({ query: { returnTo: '//evil.example/x' }, headers: {}, protocol: 'https', get: () => 'x' } as any, res as any);
    const flowCookie = cookiesFrom(res).split('; ').find(c => c.startsWith('dss_oidc='))!.slice('dss_oidc='.length);
    expect(unsign<{ returnTo: string }>(SECRET, decodeURIComponent(flowCookie))?.returnTo).toBe('/');
  });
});

describe('rate limits', () => {
  it('allows bursts up to the limit, then asks to wait, then refills', () => {
    let t = 0;
    const lim = new RateLimiter(3, () => t);
    expect([lim.take('a'), lim.take('a'), lim.take('a')]).toEqual([true, true, true]);
    expect(lim.take('a')).toBe(20);
    expect(lim.take('b')).toBe(true); // separate people, separate budgets
    t += 20_000;
    expect(lim.take('a')).toBe(true);
    t += 600_000;
    lim.sweep();
    expect(lim.size).toBe(0);
  });
});
