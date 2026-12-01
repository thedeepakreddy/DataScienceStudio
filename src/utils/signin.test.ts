import { describe, expect, it, vi } from 'vitest';
import { SignJWT, exportJWK, generateKeyPair, createLocalJWKSet } from 'jose';
import { authConfigFromEnv, createGoogle, newAnonSession, parseCookies, workspaceId, userSession, SESSION_COOKIE, unsign, type Session } from '../../auth';
import { createEmailSignIn } from '../../emailSignIn';
import { cleanPath, cleanRef, cleanRepo, createGitHub, openToken, sealToken, GH_COOKIE } from '../../github';

const SECRET = 'y'.repeat(40);
const env = { SESSION_SECRET: SECRET, PUBLIC_URL: 'https://studio.example', GOOGLE_CLIENT_ID: 'g-id', GOOGLE_CLIENT_SECRET: 'g-secret',
  GITHUB_APP_CLIENT_ID: 'gh-id', GITHUB_APP_CLIENT_SECRET: 'gh-secret', GITHUB_APP_SLUG: 'data-science-studio',
  RESEND_API_KEY: 're_test', EMAIL_FROM: 'Studio <signin@studio.example>' };
const cfg = authConfigFromEnv(env as any);

function fakeRes() {
  const headers: Record<string, any> = {};
  return {
    headers, redirected: '', statusCode: 200, body: undefined as any, sent: undefined as any,
    getHeader: (k: string) => headers[k.toLowerCase()],
    setHeader: (k: string, v: any) => { headers[k.toLowerCase()] = v; },
    set(k: string, v: any) { headers[k.toLowerCase()] = v; return this; },
    type() { return this; },
    headersSent: false,
    redirect(_c: number, url: string) { this.redirected = url; return this; },
    status(c: number) { this.statusCode = c; return this; },
    json(b: any) { this.body = b; this.headersSent = true; return this; },
    send(b: any) { this.sent = b; this.headersSent = true; return this; },
  };
}
const cookies = (res: ReturnType<typeof fakeRes>) => Object.fromEntries(([] as string[]).concat(res.headers['set-cookie'] ?? [])
  .map(c => c.split(';')[0]).map(c => [c.slice(0, c.indexOf('=')), decodeURIComponent(c.slice(c.indexOf('=') + 1))]));
const req = (o: Partial<{ query: any; body: any; cookie: string; session: Session }> = {}) => ({
  query: o.query ?? {}, body: o.body ?? {}, headers: { cookie: o.cookie ?? '' }, session: o.session ?? newAnonSession(),
  protocol: 'https', get: () => 'studio.example',
}) as any;

describe('one workspace per verified email, whichever way you sign in', () => {
  it('Google, GitHub and an email link with the same verified address share a workspace; single sign-on keeps its own', () => {
    const a = userSession(cfg, { provider: 'google', iss: 'https://accounts.google.com', sub: '1', email: 'Ana@Example.com', emailVerified: true });
    const b = userSession(cfg, { provider: 'github', iss: 'https://github.com', sub: '99', email: 'ana@example.com', emailVerified: true });
    const c = userSession(cfg, { provider: 'email', iss: 'email', sub: 'ana@example.com', email: 'ana@example.com', emailVerified: true });
    expect(new Set([a, b, c].map(s => workspaceId(cfg, s))).size).toBe(1);
    const unverified = userSession(cfg, { provider: 'github', iss: 'https://github.com', sub: '99', email: 'ana@example.com', emailVerified: false });
    expect(workspaceId(cfg, unverified)).not.toBe(workspaceId(cfg, a));
    const sso = userSession(cfg, { provider: 'oidc', iss: 'https://idp', sub: 'u1', email: 'ana@example.com', emailVerified: true });
    expect(workspaceId(cfg, sso)).toBe(workspaceId(cfg, { ...sso, acct: undefined }));   // as before this change
  });
});

describe('Continue with Google', () => {
  it('signs in with a verified Google ID token, using Google’s own callback', async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const jwk = { ...(await exportJWK(publicKey)), kid: 'k', alg: 'RS256' };
    let nonce = '';
    const fetchFn = (async (url: string, init?: RequestInit) => {
      if (url === 'https://accounts.google.com/.well-known/openid-configuration') {
        return new Response(JSON.stringify({ issuer: 'https://accounts.google.com', authorization_endpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
          token_endpoint: 'https://oauth2.googleapis.com/token', jwks_uri: 'https://www.googleapis.com/oauth2/v3/certs' }));
      }
      if (url === 'https://oauth2.googleapis.com/token') {
        const body = new URLSearchParams(String(init?.body));
        expect(body.get('redirect_uri')).toBe('https://studio.example/api/auth/google/callback');
        const id = await new SignJWT({ nonce, email: 'ana@example.com', email_verified: true, name: 'Ana' }).setProtectedHeader({ alg: 'RS256', kid: 'k' })
          .setIssuer('https://accounts.google.com').setAudience('g-id').setSubject('g-1').setIssuedAt().setExpirationTime('5m').sign(privateKey);
        return new Response(JSON.stringify({ id_token: id }));
      }
      return new Response('', { status: 404 });
    }) as typeof fetch;
    const g = createGoogle(cfg, { fetch: fetchFn, jwks: () => createLocalJWKSet({ keys: [jwk] }) });
    const start = fakeRes();
    await g.login(req({ query: { returnTo: '/x' } }), start as any);
    const url = new URL(start.redirected);
    expect(url.origin).toBe('https://accounts.google.com');
    nonce = url.searchParams.get('nonce')!;
    const flow = cookies(start).dss_oidc;
    const out = await g.complete(req({ query: { code: 'c', state: url.searchParams.get('state') }, cookie: `dss_oidc=${encodeURIComponent(flow)}` }));
    expect('session' in out && out.session).toMatchObject({ provider: 'google', email: 'ana@example.com', acct: 'email:ana@example.com', name: 'Ana' });
  });
});

describe('email sign-in links', () => {
  it('emails a link that shows a button, signs in once, and can’t be used again', async () => {
    const sent: any[] = [];
    const fetchFn = vi.fn(async (_u: string, init?: RequestInit) => { sent.push(JSON.parse(String(init?.body))); return new Response('{}'); }) as any;
    const e = createEmailSignIn(cfg, { fetch: fetchFn });
    const res = fakeRes();
    await e.start(req({ body: { email: ' Ana@Example.com ', returnTo: '/notebooks' } }), res as any);
    expect(res.body).toEqual({ sent: true });
    expect(sent[0]).toMatchObject({ to: ['ana@example.com'], from: 'Studio <signin@studio.example>' });
    const link = new URL(sent[0].text.match(/https:\S+/)[0]);
    expect(link.pathname).toBe('/api/auth/email/verify');
    const t = link.searchParams.get('t')!;

    const page = fakeRes();
    e.confirmPage(req({ query: { t } }), page as any);
    expect(page.sent).toContain('method="post"');           // opening the link signs no one in
    expect(page.headers['set-cookie']).toBeUndefined();

    const ok = fakeRes();
    e.verify(req({ body: { t } }), ok as any);
    expect(ok.redirected).toBe('/notebooks');
    const s = unsign<Session>(cfg.secret, cookies(ok)[SESSION_COOKIE])!;
    expect(s).toMatchObject({ kind: 'user', provider: 'email', email: 'ana@example.com', acct: 'email:ana@example.com' });

    const again = fakeRes();
    e.verify(req({ body: { t } }), again as any);
    expect(again.redirected).toBe('/?signin=link_used');
  });

  it('refuses bad addresses, forged links, and too many links', async () => {
    const e = createEmailSignIn(cfg, { fetch: (async () => new Response('{}')) as any });
    const bad = fakeRes();
    await e.start(req({ body: { email: 'not-an-email' } }), bad as any);
    expect(bad.statusCode).toBe(400);
    const forged = fakeRes();
    e.verify(req({ body: { t: 'eyJlIjoiYUBiLmMifQ.bad' } }), forged as any);
    expect(forged.redirected).toBe('/?signin=link_expired');
    const session = newAnonSession();
    const codes: number[] = [];
    for (let i = 0; i < 4; i++) { const r = fakeRes(); await e.start(req({ body: { email: 'bo@example.com' }, session }), r as any); codes.push(r.statusCode); }
    expect(codes).toEqual([200, 200, 200, 429]);
  });
});

/** A fake GitHub: OAuth, the user, and the Git data API, recording what was written. */
function fakeGitHub() {
  const calls: Array<{ method: string; path: string; body?: any }> = [];
  const fetchFn = (async (url: string, init: RequestInit = {}) => {
    const method = init.method ?? 'GET';
    const u = new URL(url);
    const body = init.body && typeof init.body === 'string' && init.body.startsWith('{') ? JSON.parse(init.body) : init.body;
    calls.push({ method, path: u.pathname + u.search, body });
    const j = (x: unknown, status = 200) => new Response(JSON.stringify(x), { status });
    if (u.href === 'https://github.com/login/oauth/access_token') {
      const p = new URLSearchParams(String(init.body));
      if (p.get('grant_type') === 'refresh_token') return j({ access_token: 'ghu_new', refresh_token: 'ghr_new', expires_in: 28800 });
      return p.get('code') === 'good' && p.get('code_verifier') ? j({ access_token: 'ghu_1', refresh_token: 'ghr_1', expires_in: 28800 }) : j({ error: 'bad' }, 400);
    }
    const auth = (init.headers as any)?.Authorization;
    if (!auth?.startsWith('Bearer ghu_')) return j({ message: 'Bad credentials' }, 401);
    const p = u.pathname;
    if (p === '/user') return j({ login: 'ana', id: 7, name: 'Ana' });
    if (p === '/user/emails') return j([{ email: 'ana@example.com', primary: true, verified: true }]);
    if (p === '/user/installations') return j({ installations: [{ id: 1, account: { login: 'ana' } }] });
    if (p === '/user/installations/1/repositories') return j({ total_count: 1, repositories: [{ full_name: 'ana/sales', private: true, default_branch: 'main', permissions: { push: true } }] });
    if (p === '/repos/ana/sales') return j({ default_branch: 'main' });
    if (p === '/repos/ana/sales/contents/data') return j([{ name: 'q3.csv', path: 'data/q3.csv', type: 'file', size: 12 }, { name: 'old', path: 'data/old', type: 'dir', size: 0 }]);
    if (p === '/repos/ana/sales/contents/data/q3.csv') return new Response('a,b\n1,2\n', { status: 200 });
    if (p === '/repos/ana/sales/contents/data/big.csv') return new Response('version https://git-lfs.github.com/spec/v1\noid sha256:abc\nsize 99\n', { status: 200 });
    if (u.href === 'https://media.githubusercontent.com/media/ana/sales/main/data/big.csv') return new Response('a,b\n3,4\n', { status: 200 });
    if (p === '/repos/ana/sales/git/ref/heads/main') return j({ object: { sha: 'base1' } });
    if (p === '/repos/ana/sales/git/commits/base1') return j({ tree: { sha: 'tree1' } });
    if (p === '/repos/ana/sales/git/blobs') return j({ sha: `blob${calls.filter(c => c.path.endsWith('/blobs')).length}` });
    if (p === '/repos/ana/sales/git/trees') return j({ sha: 'tree2' });
    if (p === '/repos/ana/sales/git/commits') return j({ sha: 'c2', html_url: 'x' });
    if (p === '/repos/ana/sales/git/refs' || p === '/repos/ana/sales/git/refs/heads/main') return j({});
    if (p === '/repos/ana/sales/pulls') return j({ html_url: 'https://github.com/ana/sales/pull/3' });
    if (p.startsWith('/repos/ana/private')) return j({ message: 'Not Found' }, 404);
    return j({ message: 'Not Found' }, 404);
  }) as typeof fetch;
  return { calls, fetchFn };
}

async function connected(mode: 'signin' | 'connect') {
  const gh = fakeGitHub();
  const g = createGitHub(cfg, { fetch: gh.fetchFn });
  const session = newAnonSession();
  const start = fakeRes();
  (mode === 'signin' ? g.signIn : g.connect)(req({ query: { returnTo: '/app' }, session }), start as any);
  const url = new URL(start.redirected);
  expect(url.origin + url.pathname).toBe('https://github.com/login/oauth/authorize');
  expect(url.searchParams.get('redirect_uri')).toBe('https://studio.example/api/github/callback');
  const cb = fakeRes();
  await g.callback(req({ query: { code: 'good', state: url.searchParams.get('state') }, cookie: `dss_ghflow=${encodeURIComponent(cookies(start).dss_ghflow)}`, session }), cb as any);
  return { g, gh, cb, session };
}

describe('GitHub: sign-in and the connector', () => {
  it('Continue with GitHub signs in with the primary verified email and connects in the same step', async () => {
    const { cb } = await connected('signin');
    expect(cb.redirected).toBe('/app');
    const c = cookies(cb);
    const s = unsign<Session>(cfg.secret, c[SESSION_COOKIE])!;
    expect(s).toMatchObject({ provider: 'github', email: 'ana@example.com', acct: 'email:ana@example.com', name: 'Ana' });
    expect(openToken(cfg, c[GH_COOKIE], s.sid)).toMatchObject({ at: 'ghu_1', login: 'ana' });
    expect(openToken(cfg, c[GH_COOKIE], 'someone-else')).toBeNull();            // only for this session
    expect(c[GH_COOKIE]).not.toContain('ghu_1');                                  // encrypted
  });

  it('connecting keeps the session as it is, and lists repos, folders and files', async () => {
    const { g, cb, session } = await connected('connect');
    expect(cb.redirected).toBe('/app?github=connected');
    expect(cookies(cb)[SESSION_COOKIE]).toBeUndefined();
    const cookie = `${GH_COOKIE}=${encodeURIComponent(cookies(cb)[GH_COOKIE])}`;
    const st = fakeRes(); await g.status(req({ cookie, session }), st as any);
    expect(st.body).toEqual({ configured: true, connected: true, login: 'ana', installUrl: 'https://github.com/apps/data-science-studio/installations/new' });
    const r = fakeRes(); await g.repos(req({ cookie, session }), r as any);
    expect(r.body.repos).toEqual([{ fullName: 'ana/sales', private: true, defaultBranch: 'main', canWrite: true }]);
    const d = fakeRes(); await g.contents(req({ cookie, session, query: { repo: 'ana/sales', path: 'data' } }), d as any);
    expect(d.body.items.map((x: any) => x.name)).toEqual(['old', 'q3.csv']);   // folders first
    const f = fakeRes(); await g.file(req({ cookie, session, query: { repo: 'ana/sales', path: 'data/q3.csv' } }), f as any);
    expect(String(f.sent)).toBe('a,b\n1,2\n');
    const lfs = fakeRes(); await g.file(req({ cookie, session, query: { repo: 'ana/sales', path: 'data/big.csv' } }), lfs as any);
    expect(String(lfs.sent)).toBe('a,b\n3,4\n');   // a Git LFS file: the real data, not the pointer
    const no = fakeRes(); await g.contents(req({ cookie, session, query: { repo: 'ana/private', path: '' } }), no as any);
    expect(no.statusCode).toBe(403);
    expect(no.body.code).toBe('github_no_access');
  });

  it('saves several files in one commit, or on a new branch with a pull request', async () => {
    const { g, gh, cb, session } = await connected('connect');
    const cookie = `${GH_COOKIE}=${encodeURIComponent(cookies(cb)[GH_COOKIE])}`;
    const direct = fakeRes();
    await g.commit(req({ cookie, session, body: { repo: 'ana/sales', message: 'Save notebook', files: [{ path: 'notebooks/a.ipynb', content: '{}' }, { path: 'report.md', content: '# R' }] } }), direct as any);
    expect(direct.body).toMatchObject({ branch: 'main', sha: 'c2', pullRequestUrl: null, files: ['notebooks/a.ipynb', 'report.md'] });
    expect(gh.calls.find(c => c.path.endsWith('/git/trees'))!.body).toMatchObject({ base_tree: 'tree1', tree: [{ path: 'notebooks/a.ipynb' }, { path: 'report.md' }] });
    expect(gh.calls.find(c => c.method === 'PATCH')!.body).toEqual({ sha: 'c2', force: false });

    const pr = fakeRes();
    await g.commit(req({ cookie, session, body: { repo: 'ana/sales', newBranch: 'studio/report', message: 'Report', files: [{ path: 'r.md', content: 'x' }], pullRequest: { title: 'Add report' } } }), pr as any);
    expect(pr.body).toMatchObject({ branch: 'studio/report', pullRequestUrl: 'https://github.com/ana/sales/pull/3' });
    expect(gh.calls.find(c => c.path.endsWith('/git/refs') && c.method === 'POST')!.body).toEqual({ ref: 'refs/heads/studio/report', sha: 'c2' });
    expect(gh.calls.find(c => c.path.endsWith('/pulls'))!.body).toMatchObject({ head: 'studio/report', base: 'main', title: 'Add report' });
  });

  it('renews an expired token with its refresh token, and refuses bad names and paths', async () => {
    const gh = fakeGitHub();
    const g = createGitHub(cfg, { fetch: gh.fetchFn });
    const session = newAnonSession();
    const sealed = sealToken(cfg, { sid: session.sid, at: 'ghu_old', rt: 'ghr_1', exp: Math.floor(Date.now() / 1000) - 10, login: 'ana', id: 7 });
    const res = fakeRes();
    await g.status(req({ cookie: `${GH_COOKIE}=${encodeURIComponent(sealed)}`, session }), res as any);
    expect(res.body.connected).toBe(true);
    expect(openToken(cfg, cookies(res)[GH_COOKIE], session.sid)?.at).toBe('ghu_new');
    expect(() => cleanRepo('ana/../x')).toThrow();
    expect(() => cleanRepo('https://github.com/a/b')).toThrow();
    expect(() => cleanPath('../etc/passwd')).toThrow();
    expect(() => cleanPath('a//b')).toThrow();
    expect(cleanPath('/data/q3.csv')).toBe('data/q3.csv');
    expect(() => cleanRef('a..b')).toThrow();
    expect(cleanRef('studio/report')).toBe('studio/report');
    const out = fakeRes();
    await g.repos(req({ session: newAnonSession() }), out as any);
    expect(out.statusCode).toBe(401);
  });
});

// parseCookies is used by the fakes above; keep the import honest.
void parseCookies;
