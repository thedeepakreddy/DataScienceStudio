/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The studio's side of the GitHub connector (server: github.ts). The browser never sees the
// GitHub token: it stays encrypted in an httpOnly cookie, and the server calls GitHub with it.

export type GitHubStatus = { configured: boolean; connected: boolean; login: string | null; installUrl: string | null };
export type GitHubRepo = { fullName: string; private: boolean; defaultBranch: string; canWrite: boolean };
export type GitHubItem = { name: string; path: string; type: 'file' | 'dir'; size: number };
export type GitHubFile = { path: string; content: string; encoding?: 'utf-8' | 'base64' };
export type GitHubSaved = { repo: string; branch: string; sha: string; commitUrl: string; pullRequestUrl: string | null; files: string[] };
export type CommitRequest = { repo: string; branch?: string; newBranch?: string; message: string; files: GitHubFile[]; pullRequest?: { title: string; body?: string } };

export class GitHubApiError extends Error {
  constructor(message: string, public code: string, public status: number) { super(message); }
}

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api/github${path}`, { credentials: 'same-origin', ...init, headers: { ...(init?.body ? { 'Content-Type': 'application/json' } : {}) } });
  if (r.ok) return r.json() as Promise<T>;
  const j = await r.json().catch(() => ({})) as { error?: string; code?: string };
  throw new GitHubApiError(j.error || `GitHub request failed (${r.status}).`, j.code || 'github_error', r.status);
}

const q = (o: Record<string, string | undefined>) => new URLSearchParams(Object.entries(o).filter(([, v]) => v != null && v !== '') as [string, string][]).toString();

export const github = {
  status: () => call<GitHubStatus>('/status'),
  repos: () => call<{ repos: GitHubRepo[]; installUrl: string | null }>('/repos'),
  branches: (repo: string) => call<{ branches: string[] }>(`/branches?${q({ repo })}`),
  contents: (repo: string, path = '', ref?: string) => call<{ path: string; items: GitHubItem[] }>(`/contents?${q({ repo, path, ref })}`),
  /** A file from the repo, as a File (so it goes through the same import as one from the computer). */
  async file(repo: string, path: string, ref?: string): Promise<File> {
    const r = await fetch(`/api/github/file?${q({ repo, path, ref })}`, { credentials: 'same-origin' });
    if (!r.ok) {
      const j = await r.json().catch(() => ({})) as { error?: string; code?: string };
      throw new GitHubApiError(j.error || `Couldn’t read ${path} (${r.status}).`, j.code || 'github_error', r.status);
    }
    return new File([await r.blob()], path.split('/').pop() || 'file');
  },
  commit: (body: CommitRequest) => call<GitHubSaved>('/commit', { method: 'POST', body: JSON.stringify(body) }),
  disconnect: () => call<{ connected: false }>('/disconnect', { method: 'POST' }),
  /** Where "Connect GitHub" goes; GitHub sends the person back to this page. */
  connectUrl: (returnTo = typeof window !== 'undefined' ? window.location.pathname : '/') => `/api/github/connect?returnTo=${encodeURIComponent(returnTo || '/')}`,
};

/** "owner/name" from what someone typed: owner/name, a github.com address, or with .git at the end. */
export function parseRepo(text: string): string | null {
  const m = text.trim().replace(/\.git$/, '').match(/^(?:https?:\/\/github\.com\/)?([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)\/?$/);
  return m && !m[1].includes('..') && !m[2].includes('..') ? `${m[1]}/${m[2]}` : null;
}

/** A file name safe in a repo path ("Q3 sales (final)" → "q3-sales-final"). */
export const slug = (s: string, fallback = 'untitled') =>
  s.toLowerCase().normalize('NFKD').replace(/[^\w\s.-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 80) || fallback;

/** Text or binary (ZIP entries) for a commit. */
export function toGitHubFile(path: string, data: string | ArrayBuffer | Uint8Array): GitHubFile {
  if (typeof data === 'string') return { path, content: data };
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { path, content: btoa(bin), encoding: 'base64' };
}

/** Data files the studio can open. */
export const DATA_FILE = /\.(csv|tsv|txt|xlsx|xls|json|jsonl|ndjson|parquet)$/i;
