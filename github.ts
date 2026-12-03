/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 *
 * GitHub: "Continue with GitHub", and the GitHub connector (repos for data, notebooks,
 * code and reports). Both use one GitHub App.
 *
 * - The person chooses which repositories the app may use (on GitHub, when they install it),
 *   and can remove it there at any time. The app sees nothing else.
 * - Their GitHub token is kept only in their browser, in an encrypted, httpOnly cookie tied to
 *   their session (AES-256-GCM, with a key made from SESSION_SECRET). The server keeps no
 *   tokens; signing out forgets it. Tokens that expire are renewed with their refresh token.
 * - Every call is made with the person's own token, so GitHub checks their own permissions.
 *
 * Settings: GITHUB_APP_CLIENT_ID, GITHUB_APP_CLIENT_SECRET (the app's "Client ID" and a client
 * secret), GITHUB_APP_SLUG (the app's name in its URL, github.com/apps/<slug>).
 * The app: callback URL <PUBLIC_URL>/api/github/callback; repository permissions Contents
 * (read and write), Pull requests (read and write), Metadata (read); account permission Email
 * addresses (read). Setup URL <PUBLIC_URL>/?github=installed with "Redirect on update"; leave
 * "Request user authorization (OAuth) during installation" off.
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'crypto';
import type { Request, Response } from 'express';
import {
  appendCookie, cookie, emailProblem, now, parseCookies, purposeSecret, sign, unsign, userSession, writeSession, type AuthConfig, type Session,
} from './auth';

export const GH_COOKIE = 'dss_gh';
const FLOW_COOKIE = 'dss_ghflow';
const MAX_FILE_BYTES = 100 * 1024 * 1024;     // GitHub serves files up to 100 MB
const MAX_COMMIT_BYTES = 45 * 1024 * 1024;    // what one save may send

/** The connection, as kept in the encrypted cookie. */
export type GhToken = { sid: string; at: string; rt?: string; exp?: number; rexp?: number; login: string; id: number };
type Flow = { state: string; verifier: string; mode: 'signin' | 'connect'; returnTo: string; exp: number };
export type GitHubDeps = { fetch: typeof fetch };

export class GitHubError extends Error {
  constructor(message: string, public status = 502, public code = 'github_error') { super(message); }
}

// ------------------------------------------------------------------ the encrypted cookie
function key(cfg: AuthConfig) { return createHash('sha256').update(purposeSecret(cfg, 'github-token')).digest(); }

export function sealToken(cfg: AuthConfig, t: GhToken): string {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', key(cfg), iv);
  const body = Buffer.concat([c.update(JSON.stringify(t), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64url');
}

export function openToken(cfg: AuthConfig, sealed: string | undefined, sid: string | undefined): GhToken | null {
  if (!sealed || !sid || sealed.length > 3000) return null;
  try {
    const raw = Buffer.from(sealed, 'base64url');
    const d = createDecipheriv('aes-256-gcm', key(cfg), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    const t = JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8')) as GhToken;
    return t.sid === sid && typeof t.at === 'string' ? t : null;   // only for the session it was made in
  } catch {
    return null;
  }
}

const REPO_RE = /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/;
const REF_RE = /^[A-Za-z0-9._/-]{1,200}$/;
export function cleanRepo(r: unknown): string {
  if (typeof r !== 'string' || !REPO_RE.test(r) || r.includes('..')) throw new GitHubError('Name the repository as owner/name.', 400, 'bad_repo');
  return r;
}
export function cleanRef(r: unknown): string | undefined {
  if (r == null || r === '') return undefined;
  if (typeof r !== 'string' || !REF_RE.test(r) || r.includes('..') || r.startsWith('/') || r.endsWith('/') || r.endsWith('.lock')) {
    throw new GitHubError('That isn’t a valid branch name.', 400, 'bad_ref');
  }
  return r;
}
export function cleanPath(p: unknown, { allowRoot = false } = {}): string {
  const s = typeof p === 'string' ? p.replace(/^\/+|\/+$/g, '') : '';
  if (!s && allowRoot) return '';
  // eslint-disable-next-line no-control-regex -- refusing control characters is the point
  if (!s || s.length > 400 || s.split('/').some(part => !part || part === '.' || part === '..') || /[\x00-\x1f\\]/.test(s)) {
    throw new GitHubError('That isn’t a valid path in the repository.', 400, 'bad_path');
  }
  return s;
}
const encPath = (p: string) => p.split('/').map(encodeURIComponent).join('/');

// ------------------------------------------------------------------ the service
export function createGitHub(cfg: AuthConfig, deps: GitHubDeps = { fetch }) {
  const app = cfg.github;
  const base = (req: Request) => cfg.publicUrl ?? `${req.protocol}://${req.get('host')}`;
  const installUrl = app?.slug ? `${app.web}/apps/${app.slug}/installations/new` : null;
  const API = app?.api ?? 'https://api.github.com';
  const WEB = app?.web ?? 'https://github.com';
  // Git LFS files (github.com only; GitHub Enterprise Server serves LFS from its own host).
  const MEDIA = WEB === 'https://github.com' ? 'https://media.githubusercontent.com/media' : `${WEB}/media`;

  const saveToken = (res: Response, t: GhToken) => appendCookie(res, cookie(cfg, GH_COOKIE, sealToken(cfg, t), cfg.sessionDays * 86400));
  const forget = (res: Response) => appendCookie(res, cookie(cfg, GH_COOKIE, '', 0));

  async function tokenRequest(params: Record<string, string>) {
    const r = await deps.fetch(`${WEB}/login/oauth/access_token`, {
      method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: app!.clientId, client_secret: app!.clientSecret, ...params }).toString(),
      signal: AbortSignal.timeout(15_000),
    });
    const j = await r.json().catch(() => ({})) as { access_token?: string; refresh_token?: string; expires_in?: number; refresh_token_expires_in?: number; error?: string };
    if (!r.ok || !j.access_token) return null;
    const t = now();
    return { at: j.access_token, rt: j.refresh_token, exp: j.expires_in ? t + j.expires_in : undefined, rexp: j.refresh_token_expires_in ? t + j.refresh_token_expires_in : undefined };
  }

  async function raw(token: string, path: string, init: RequestInit = {}, accept = 'application/vnd.github+json') {
    return deps.fetch(`${API}${path}`, {
      ...init,
      headers: { Accept: accept, Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'data-science-studio',
        ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(init.headers as Record<string, string> | undefined) },
      signal: init.signal ?? AbortSignal.timeout(30_000),
    });
  }

  /** The person's connection, renewed when it has expired (the new one is saved in their cookie). */
  async function connection(req: Request, res: Response): Promise<GhToken | null> {
    const t = openToken(cfg, parseCookies(req.headers.cookie)[GH_COOKIE], req.session?.sid);
    if (!t) return null;
    if (t.exp && t.exp - 60 < now()) {
      if (!t.rt || (t.rexp && t.rexp < now())) { forget(res); return null; }
      const fresh = await tokenRequest({ grant_type: 'refresh_token', refresh_token: t.rt });
      if (!fresh) { forget(res); return null; }
      const next = { ...t, ...fresh };
      saveToken(res, next);
      return next;
    }
    return t;
  }

  async function api<T = any>(token: string, path: string, init: RequestInit = {}): Promise<T> {
    const r = await raw(token, path, init);
    if (r.status === 204) return undefined as T;
    const body = await r.json().catch(() => ({})) as any;
    if (r.ok) return body as T;
    const msg = typeof body?.message === 'string' ? body.message : '';
    if (r.status === 401) throw new GitHubError('Your GitHub connection has expired. Connect GitHub again.', 401, 'github_reconnect');
    if (r.status === 404 || (r.status === 403 && !/rate limit/i.test(msg))) {
      throw new GitHubError(`GitHub didn’t give access to that (${r.status}). Make sure the Data Science Studio app can use this repository${installUrl ? ' (Choose repositories)' : ''}, and that you can write to it.`, 403, 'github_no_access');
    }
    if (r.status === 409 && /empty/i.test(msg)) throw new GitHubError('This repository is empty. Add a first file on GitHub (for example a README), then try again.', 409, 'github_empty_repo');
    if (r.status === 422 || r.status === 409) throw new GitHubError(`GitHub refused it: ${msg || r.status}.`, 409, 'github_conflict');
    if (r.status === 403 || r.status === 429) throw new GitHubError('GitHub’s rate limit was reached. Try again in a few minutes.', 429, 'github_rate_limited');
    throw new GitHubError(`GitHub answered ${r.status}${msg ? `: ${msg}` : ''}.`);
  }

  // -------------------------------------------------------------- sign-in and connecting
  /** GET /api/github/connect (mode=connect) and /api/auth/github/login (mode=signin). */
  function start(mode: Flow['mode']) {
    return (req: Request, res: Response) => {
      if (!app) return res.status(404).json({ error: 'GitHub is not set up on this studio.' });
      const returnTo = typeof req.query.returnTo === 'string' && req.query.returnTo.startsWith('/') && !req.query.returnTo.startsWith('//') ? req.query.returnTo : '/';
      const flow: Flow = { state: randomBytes(16).toString('base64url'), verifier: randomBytes(32).toString('base64url'), mode, returnTo, exp: now() + 600 };
      appendCookie(res, cookie(cfg, FLOW_COOKIE, sign(purposeSecret(cfg, 'github-flow'), flow), 600));
      const url = new URL(`${WEB}/login/oauth/authorize`);
      url.search = new URLSearchParams({
        client_id: app.clientId, redirect_uri: `${base(req)}/api/github/callback`, state: flow.state,
        code_challenge: createHash('sha256').update(flow.verifier).digest('base64url'), code_challenge_method: 'S256',
      }).toString();
      return res.redirect(302, url.toString());
    };
  }

  /** Checks GitHub's answer; returns who they are and their token, or why it was refused. */
  async function complete(req: Request): Promise<{ flow: Flow; token: Omit<GhToken, 'sid'>; email?: string; name?: string } | { error: string; flow?: Flow }> {
    if (!app) return { error: 'not_configured' };
    const flow = unsign<Flow>(purposeSecret(cfg, 'github-flow'), parseCookies(req.headers.cookie)[FLOW_COOKIE]);
    const { code, state, error } = req.query as Record<string, string | undefined>;
    if (error) return { error: 'provider_refused', flow: flow ?? undefined };
    if (!flow || flow.exp < now() || !state || state !== flow.state || !code) return { error: 'expired' };
    const tok = await tokenRequest({ code, redirect_uri: `${base(req)}/api/github/callback`, code_verifier: flow.verifier });
    if (!tok) return { error: 'token_exchange_failed', flow };
    const me = await raw(tok.at, '/user');
    if (!me.ok) return { error: 'token_exchange_failed', flow };
    const user = await me.json() as { login: string; id: number; name?: string | null };
    let email: string | undefined;
    if (flow.mode === 'signin') {
      const r = await raw(tok.at, '/user/emails');
      const emails = r.ok ? await r.json() as Array<{ email: string; primary: boolean; verified: boolean }> : [];
      email = (emails.find(e => e.primary && e.verified) ?? emails.find(e => e.verified))?.email?.toLowerCase();
    }
    return { flow, token: { ...tok, login: user.login, id: user.id }, email, name: user.name ?? user.login };
  }

  /** GET /api/github/callback: signs in (and connects), or only connects. */
  async function callback(req: Request, res: Response) {
    appendCookie(res, cookie(cfg, FLOW_COOKIE, '', 0));
    try {
      const out = await complete(req);
      const back = out.flow?.returnTo ?? '/';
      const sep = back.includes('?') ? '&' : '?';
      if ('error' in out) return res.redirect(302, out.flow?.mode === 'connect' ? `${back}${sep}github=${out.error}` : `/?signin=${out.error}`);
      let session = req.session as Session;
      if (out.flow.mode === 'signin') {
        const problem = emailProblem(cfg, out.email);
        if (problem) return res.redirect(302, `/?signin=${problem}`);
        session = userSession(cfg, { provider: 'github', iss: WEB, sub: String(out.token.id), email: out.email, emailVerified: !!out.email, name: out.name });
        writeSession(cfg, res, session);
      }
      saveToken(res, { sid: session.sid, ...out.token });
      return res.redirect(302, out.flow.mode === 'connect' ? `${back}${sep}github=connected` : back);
    } catch (err: any) {
      console.error('[github] sign-in failed:', err?.message ?? err);
      return res.redirect(302, '/?signin=unavailable');
    }
  }

  // -------------------------------------------------------------- the connector
  const need = async (req: Request, res: Response) => {
    const t = await connection(req, res);
    if (!t) throw new GitHubError('Connect GitHub first.', 401, 'github_not_connected');
    return t;
  };

  async function status(req: Request, res: Response) {
    const t = app ? await connection(req, res) : null;
    return { configured: !!app, connected: !!t, login: t?.login ?? null, installUrl };
  }

  /** Repositories the app may use and the person can see (across their installations). */
  async function repos(req: Request, res: Response) {
    const t = await need(req, res);
    const inst = await api<{ installations: Array<{ id: number; account: { login: string } }> }>(t.at, '/user/installations?per_page=100');
    const out: Array<{ fullName: string; private: boolean; defaultBranch: string; canWrite: boolean }> = [];
    for (const i of inst.installations.slice(0, 20)) {
      for (let page = 1; page <= 10; page++) {
        const r = await api<{ repositories: any[]; total_count: number }>(t.at, `/user/installations/${i.id}/repositories?per_page=100&page=${page}`);
        for (const x of r.repositories) out.push({ fullName: x.full_name, private: !!x.private, defaultBranch: x.default_branch, canWrite: !!(x.permissions?.push || x.permissions?.admin) });
        if (r.repositories.length < 100) break;
      }
    }
    return { repos: out.sort((a, b) => a.fullName.localeCompare(b.fullName)), installUrl };
  }

  async function branches(req: Request, res: Response) {
    const t = await need(req, res);
    const repo = cleanRepo(req.query.repo);
    const list = await api<any[]>(t.at, `/repos/${repo}/branches?per_page=100`);
    return { branches: list.map(b => b.name as string) };
  }

  /** A folder's files and folders (or one file's details). */
  async function contents(req: Request, res: Response) {
    const t = await need(req, res);
    const repo = cleanRepo(req.query.repo);
    const ref = cleanRef(req.query.ref);
    const path = cleanPath(req.query.path, { allowRoot: true });
    const r = await api<any>(t.at, `/repos/${repo}/contents/${encPath(path)}${ref ? `?ref=${encodeURIComponent(ref)}` : ''}`);
    const items = (Array.isArray(r) ? r : [r]).map((x: any) => ({ name: x.name as string, path: x.path as string, type: x.type === 'dir' ? 'dir' : 'file', size: x.size as number }));
    return { path, items: items.sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'dir' ? -1 : 1)) };
  }

  /** GET /api/github/file: a file's bytes, streamed through (up to 100 MB). */
  async function file(req: Request, res: Response) {
    const t = await need(req, res);
    const repo = cleanRepo(req.query.repo);
    const ref = cleanRef(req.query.ref);
    const path = cleanPath(req.query.path);
    const r = await raw(t.at, `/repos/${repo}/contents/${encPath(path)}${ref ? `?ref=${encodeURIComponent(ref)}` : ''}`, { signal: AbortSignal.timeout(120_000) }, 'application/vnd.github.raw');
    if (!r.ok) { await api(t.at, `/repos/${repo}/contents/${encPath(path)}`); throw new GitHubError(`GitHub answered ${r.status}.`); }
    const size = Number(r.headers.get('content-length') || 0);
    if (size > MAX_FILE_BYTES) throw new GitHubError('That file is larger than 100 MB, which GitHub can’t serve.', 413, 'github_too_large');
    let buf = Buffer.from(await r.arrayBuffer());
    // Large data files are often kept with Git LFS: GitHub then sends a small pointer, and the
    // real file comes from GitHub's media server.
    if (buf.length < 1024 && buf.toString('utf8').startsWith('version https://git-lfs.github.com/spec/')) {
      const branch = ref || (await api<{ default_branch: string }>(t.at, `/repos/${repo}`)).default_branch;
      const media = await deps.fetch(`${MEDIA}/${repo}/${encodeURIComponent(branch)}/${encPath(path)}`, {
        headers: { Authorization: `Bearer ${t.at}`, 'User-Agent': 'data-science-studio' }, signal: AbortSignal.timeout(120_000), redirect: 'follow',
      });
      if (!media.ok) throw new GitHubError(`That file is stored with Git LFS, and GitHub’s media server answered ${media.status}.`, 502, 'github_lfs');
      buf = Buffer.from(await media.arrayBuffer());
    }
    if (buf.length > MAX_FILE_BYTES) throw new GitHubError('That file is larger than 100 MB.', 413, 'github_too_large');
    res.set('Content-Type', 'application/octet-stream');
    res.set('Cache-Control', 'no-store');
    res.set('Content-Disposition', `attachment; filename="${path.split('/').pop()!.replace(/[^\w.-]/g, '_')}"`);
    res.send(buf);
  }

  /**
   * POST /api/github/commit: saves several files in one commit, on a branch, or on a new branch
   * with a pull request. { repo, branch?, newBranch?, message, files: [{ path, content, encoding? }], pullRequest?: { title, body? } }
   */
  async function commit(req: Request, res: Response) {
    const t = await need(req, res);
    const b = req.body ?? {};
    const repo = cleanRepo(b.repo);
    const message = String(b.message ?? '').trim().slice(0, 5000);
    if (!message) throw new GitHubError('Write a commit message.', 400, 'bad_message');
    const files = Array.isArray(b.files) ? b.files : [];
    if (!files.length || files.length > 50) throw new GitHubError('Save between 1 and 50 files at a time.', 400, 'bad_files');
    let bytes = 0;
    const clean = files.map((f: any) => {
      const encoding = f?.encoding === 'base64' ? 'base64' : 'utf-8';
      const content = String(f?.content ?? '');
      bytes += encoding === 'base64' ? Math.floor(content.length * 0.75) : Buffer.byteLength(content);
      return { path: cleanPath(f?.path), content, encoding };
    });
    if (bytes > MAX_COMMIT_BYTES) throw new GitHubError('Those files are too large to save at once (45 MB).', 413, 'github_too_large');
    const info = await api<{ default_branch: string }>(t.at, `/repos/${repo}`);
    const branch = cleanRef(b.branch) ?? info.default_branch;
    const newBranch = cleanRef(b.newBranch);
    const head = await api<{ object: { sha: string } }>(t.at, `/repos/${repo}/git/ref/heads/${encPath(branch)}`);
    const parent = await api<{ tree: { sha: string } }>(t.at, `/repos/${repo}/git/commits/${head.object.sha}`);
    const tree = [];
    for (const f of clean) {
      const blob = await api<{ sha: string }>(t.at, `/repos/${repo}/git/blobs`, { method: 'POST', body: JSON.stringify({ content: f.content, encoding: f.encoding }) });
      tree.push({ path: f.path, mode: '100644', type: 'blob', sha: blob.sha });
    }
    const newTree = await api<{ sha: string }>(t.at, `/repos/${repo}/git/trees`, { method: 'POST', body: JSON.stringify({ base_tree: parent.tree.sha, tree }) });
    const made = await api<{ sha: string; html_url: string }>(t.at, `/repos/${repo}/git/commits`, { method: 'POST', body: JSON.stringify({ message, tree: newTree.sha, parents: [head.object.sha] }) });
    if (newBranch) {
      await api(t.at, `/repos/${repo}/git/refs`, { method: 'POST', body: JSON.stringify({ ref: `refs/heads/${newBranch}`, sha: made.sha }) });
    } else {
      try {
        await api(t.at, `/repos/${repo}/git/refs/heads/${encPath(branch)}`, { method: 'PATCH', body: JSON.stringify({ sha: made.sha, force: false }) });
      } catch (err) {
        if (err instanceof GitHubError && err.code === 'github_conflict') throw new GitHubError(`${branch} changed on GitHub while saving. Save again.`, 409, 'github_conflict');
        throw err;
      }
    }
    let pullRequestUrl: string | null = null;
    if (newBranch && b.pullRequest?.title) {
      const pr = await api<{ html_url: string }>(t.at, `/repos/${repo}/pulls`, { method: 'POST',
        body: JSON.stringify({ title: String(b.pullRequest.title).slice(0, 250), body: String(b.pullRequest.body ?? '').slice(0, 60_000), head: newBranch, base: branch }) });
      pullRequestUrl = pr.html_url;
    }
    return { repo, branch: newBranch ?? branch, sha: made.sha, commitUrl: `${WEB}/${repo}/commit/${made.sha}`, pullRequestUrl, files: clean.map(f => f.path) };
  }

  /** Wraps a handler: JSON out, GitHub's problems as plain answers. */
  const route = (fn: (req: Request, res: Response) => Promise<unknown>) => async (req: Request, res: Response) => {
    res.set('Cache-Control', 'no-store');
    try {
      const out = await fn(req, res);
      if (!res.headersSent) res.json(out);
    } catch (err: any) {
      if (err instanceof GitHubError) return res.status(err.status).json({ error: err.message, code: err.code });
      console.error('[github]', err?.message ?? err);
      return res.status(502).json({ error: 'GitHub couldn’t be reached. Try again in a moment.', code: 'github_unreachable' });
    }
  };

  return {
    signIn: start('signin'), connect: start('connect'), callback, complete,
    status: route(status), repos: route(repos), branches: route(branches), contents: route(contents), file: route(file), commit: route(commit),
    disconnect: (_req: Request, res: Response) => { forget(res); res.json({ connected: false }); },
    forget,
  };
}
