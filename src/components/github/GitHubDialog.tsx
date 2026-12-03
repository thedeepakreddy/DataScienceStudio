/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { motion } from 'motion/react';
import { ChevronRight, ExternalLink, File as FileIcon, Folder, GitBranch, GitPullRequest, Github, Lock } from 'lucide-react';
import Orb from '../Orb';
import { onGitHubReturn, openGitHubWindow } from '../../github/popup';
import { github, slug, type GitHubFile, type GitHubItem, type GitHubRepo, type GitHubSaved, type GitHubStatus } from '../../github/client';

const LAST = 'studio.github.last';
const readLast = (): { repo?: string; branch?: string } => { try { return JSON.parse(localStorage.getItem(LAST) || '{}'); } catch { return {}; } };
const writeLast = (v: { repo: string; branch: string }) => { try { localStorage.setItem(LAST, JSON.stringify(v)); } catch { /* remembered for this visit only */ } };

export type OpenProps = {
  mode: 'open';
  title: string;
  /** Which files can be chosen (others are shown dimmed). */
  accept: RegExp;
  onPick: (file: File, where: { repo: string; branch: string; path: string }) => Promise<void> | void;
};
export type SaveProps = {
  mode: 'save';
  title: string;
  /** A file path ("notebooks/churn.ipynb") or, with `folder`, a folder the files go in. */
  defaultPath: string;
  folder?: boolean;
  defaultMessage: string;
  /** The files to save, for the path chosen. */
  build: (path: string) => Promise<GitHubFile[]> | GitHubFile[];
  /** Extra choices shown above the path (what to include). */
  children?: React.ReactNode;
  onSaved?: (s: GitHubSaved) => void;
};

/**
 * One dialog for the GitHub connector: connect, choose a repository and branch, then open a file
 * from it or save to it (a commit on the branch, or a new branch with a pull request).
 */
export default function GitHubDialog(props: (OpenProps | SaveProps) & { onClose: () => void }) {
  const { onClose } = props;
  const [status, setStatus] = useState<GitHubStatus | null>(null);
  const [repos, setRepos] = useState<GitHubRepo[] | null>(null);
  const [repo, setRepo] = useState('');
  // Branches of the repository chosen (an older list is ignored while the new one loads).
  const [branchList, setBranchList] = useState<{ repo: string; list: string[] } | null>(null);
  const branches = branchList?.repo === repo ? branchList.list : [];
  const [branch, setBranch] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const [reloading, setReloading] = useState(false);
  const load = React.useCallback(() => {
    setReloading(true);
    github.status().then(async s => {
      setStatus(s);
      if (!s.connected) return;
      const r = await github.repos();
      setRepos(r.repos);
      setError(null);
      const last = readLast();
      // Keep the one chosen; else the last one used; when saving, one you can write to.
      const usable = props.mode === 'save' ? r.repos.filter(x => x.canWrite) : r.repos;
      setRepo(cur => (cur && r.repos.some(x => x.fullName === cur) ? cur : (usable.find(x => x.fullName === last.repo) ?? usable[0] ?? r.repos[0])?.fullName ?? ''));
    }).catch(e => setError((e as Error).message)).finally(() => setReloading(false));
  }, [props.mode]);
  useEffect(() => { load(); }, [load]);
  // Connecting or choosing repositories happens in a GitHub window: when it finishes (or you come
  // back to this tab), the list updates by itself.
  useEffect(() => onGitHubReturn(() => load()), [load]);
  const chooseRepos = () => { if (status?.installUrl) openGitHubWindow(status.installUrl); };

  useEffect(() => {
    if (!repo) return;
    const info = repos?.find(r => r.fullName === repo);
    github.branches(repo).then(b => {
      setBranchList({ repo, list: b.branches });
      const last = readLast();
      setBranch(last.repo === repo && last.branch && b.branches.includes(last.branch) ? last.branch : info?.defaultBranch ?? b.branches[0] ?? '');
    }).catch(e => setError((e as Error).message));
  }, [repo, repos]);

  const current = repos?.find(r => r.fullName === repo);

  // On the page's top layer, so no step or panel (with its own stacking) can cover it.
  return createPortal(
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4">
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.2 }} onClick={onClose} className="absolute inset-0 bg-[var(--scrim)]" />
      <motion.div role="dialog" aria-modal="true" aria-labelledby="github-title"
        initial={{ opacity: 0, y: 24, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.3, ease: [0.28, 0.11, 0.32, 1] }}
        className="relative z-10 w-full sm:max-w-lg bg-raised rounded-t-3xl sm:rounded-3xl shadow-xl p-5 sm:p-7 max-h-[90vh] overflow-y-auto" data-agent="area-github">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-label flex items-center justify-center shrink-0"><Github className="w-5 h-5" /></span>
            <h2 id="github-title" className="text-xl font-semibold tracking-tight text-label truncate">{props.title}</h2>
          </div>
          <button type="button" onClick={onClose} className="btn btn-plain font-semibold -mr-2 -mt-1">Cancel</button>
        </div>

        {!status && !error && <p className="mt-5 text-sm text-label-2 flex items-center gap-2"><Orb state="connecting" label="Loading" /> Checking GitHub…</p>}
        {status && !status.configured && (
          <p className="mt-5 text-sm text-label-2">GitHub isn’t set up on this studio yet. Whoever runs it can add a GitHub App (see the README, Deploy).</p>
        )}
        {status?.configured && !status.connected && <ConnectGitHub />}

        {status?.connected && (
          <div className="mt-5 space-y-4">
            <p className="text-xs text-label-2">
              Connected as <span className="font-medium text-label">@{status.login}</span>.
              {status.installUrl && <> Not seeing a repository? <button type="button" className="text-blue hover:underline" onClick={chooseRepos} data-agent="github-choose-repos">Choose repositories</button>.</>}
              {reloading && repos && <span className="ml-2 inline-flex items-center gap-1 align-middle"><Orb state="connecting" label="Updating" /> Updating…</span>}
            </p>
            {repos && !repos.length ? (
              <div className="rounded-2xl bg-well p-4 space-y-2.5">
                <p className="text-sm text-label">Choose which repositories the studio may use.</p>
                <p className="text-xs text-label-2">A GitHub window opens. Pick your repositories there and press <b>Save</b> (or <b>Install</b>); the window closes and they appear here.</p>
                {status.installUrl && <button type="button" className="btn btn-sm bg-label text-canvas hover:opacity-90" onClick={chooseRepos} data-agent="github-choose-repos-first"><Github className="w-4 h-4" /> Choose repositories</button>}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-[1.4fr_1fr] gap-3">
                <label className="block min-w-0">
                  <span className="block text-xs font-medium text-label-2 mb-1">Repository</span>
                  <select className="field w-full" value={repo} onChange={e => setRepo(e.target.value)} data-agent="github-repo" disabled={!repos}>
                    {!repos && <option>Loading…</option>}
                    {repos?.map(r => <option key={r.fullName} value={r.fullName}>{r.fullName}{r.private ? ' (private)' : ''}</option>)}
                  </select>
                </label>
                <label className="block min-w-0">
                  <span className="block text-xs font-medium text-label-2 mb-1">Branch</span>
                  <select className="field w-full" value={branch} onChange={e => setBranch(e.target.value)} data-agent="github-branch" disabled={!branches.length}>
                    {!branches.length && <option>Loading…</option>}
                    {branches.map(b => <option key={b} value={b}>{b}</option>)}
                  </select>
                </label>
              </div>
            )}
            {repo && branch && (props.mode === 'open'
              ? <React.Fragment key={`${repo}@${branch}`}><OpenFrom {...props} repo={repo} branch={branch} busy={busy} setBusy={setBusy} setError={setError} /></React.Fragment>
              : <SaveTo {...props} repo={repo} branch={branch} canWrite={current?.canWrite !== false} busy={busy} setBusy={setBusy} setError={setError} />)}
          </div>
        )}
        {error && <p role="alert" className="mt-4 text-sm text-red">{error}</p>}
      </motion.div>
    </div>,
    document.body,
  );
}

/** The "Connect GitHub" explanation and button (also used in the Account sheet). */
export function ConnectGitHub({ compact = false }: { compact?: boolean }) {
  return (
    <div className={compact ? 'space-y-2' : 'mt-5 rounded-2xl bg-well p-4 space-y-2'}>
      {!compact && <p className="text-sm font-semibold text-label">Connect your GitHub</p>}
      <p className="text-xs text-label-2 leading-relaxed">
        Open data files and notebooks from your repositories, and save notebooks, code and reports to them. You choose which repositories the studio may use, and can remove it on GitHub at any time.
      </p>
      <button type="button" onClick={() => openGitHubWindow(github.connectUrl('/'))} className="btn btn-sm bg-label text-canvas hover:opacity-90" data-agent="github-connect"><Github className="w-4 h-4" /> Connect GitHub</button>
    </div>
  );
}

function OpenFrom({ repo, branch, accept, onPick, onClose, busy, setBusy, setError }: OpenProps & {
  repo: string; branch: string; onClose: () => void; busy: string | null; setBusy: (b: string | null) => void; setError: (e: string | null) => void;
}) {
  // A new repository or branch starts at its top folder (the component is keyed on both).
  const [path, setPathRaw] = useState('');
  const setPath = (p: string) => { setError(null); setPathRaw(p); };
  const [listing, setListing] = useState<{ path: string; items: GitHubItem[] } | null>(null);
  const items = listing?.path === path ? listing.items : null;
  useEffect(() => {
    github.contents(repo, path, branch).then(r => setListing({ path, items: r.items }))
      .catch(e => { setListing({ path, items: [] }); setError((e as Error).message); });
  }, [repo, branch, path, setError]);
  const crumbs = useMemo(() => (path ? path.split('/') : []), [path]);

  const pick = async (it: GitHubItem) => {
    if (it.type === 'dir') { setPath(it.path); return; }
    setBusy(it.path); setError(null);
    try {
      const f = await github.file(repo, it.path, branch);
      writeLast({ repo, branch });
      await onPick(f, { repo, branch, path: it.path });
      onClose();
    } catch (e) {
      setError((e as Error).message);
    } finally { setBusy(null); }
  };

  return (
    <div className="rounded-2xl bg-well overflow-hidden">
      <nav className="flex flex-wrap items-center gap-1 px-3 py-2 text-xs text-label-2 border-b border-separator" aria-label="Folder">
        <button type="button" className="hover:text-label font-medium" onClick={() => setPath('')}>{repo.split('/')[1]}</button>
        {crumbs.map((c, i) => (
          <React.Fragment key={i}><ChevronRight className="w-3 h-3" />
            <button type="button" className="hover:text-label" onClick={() => setPath(crumbs.slice(0, i + 1).join('/'))}>{c}</button></React.Fragment>
        ))}
      </nav>
      <ul className="max-h-[45vh] overflow-y-auto divide-y divide-separator" data-agent="github-files">
        {!items && <li className="px-3 py-3 text-sm text-label-2 flex items-center gap-2"><Orb state="connecting" label="Loading" /> Loading…</li>}
        {items?.length === 0 && <li className="px-3 py-3 text-sm text-label-2">Nothing here.</li>}
        {items?.map(it => {
          const ok = it.type === 'dir' || accept.test(it.name);
          return (
            <li key={it.path}>
              <button type="button" disabled={!ok || !!busy} onClick={() => void pick(it)} data-agent={`github-item-${it.path}`}
                className={`w-full flex items-center gap-2.5 px-3 py-2.5 text-left text-sm ${ok ? 'text-label hover:bg-fill' : 'text-label-3'}`}>
                {it.type === 'dir' ? <Folder className="w-4 h-4 text-blue shrink-0" /> : <FileIcon className="w-4 h-4 text-label-2 shrink-0" />}
                <span className="flex-1 min-w-0 truncate">{it.name}</span>
                {busy === it.path ? <Orb state="connecting" label="Opening" /> : it.type === 'file' && <span className="text-xs text-label-3 tabular-nums shrink-0">{size(it.size)}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

const size = (b: number) => (b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(0)} KB` : `${(b / 1048576).toFixed(1)} MB`);

function SaveTo({ repo, branch, canWrite, defaultPath, folder, defaultMessage, build, children, onSaved, busy, setBusy, setError }: SaveProps & {
  repo: string; branch: string; canWrite: boolean; busy: string | null; setBusy: (b: string | null) => void; setError: (e: string | null) => void;
}) {
  const [path, setPath] = useState(defaultPath);
  const [message, setMessage] = useState(defaultMessage);
  const [asPr, setAsPr] = useState(false);
  const [newBranch, setNewBranch] = useState(() => `studio/${slug(defaultPath.split('/').pop()!.replace(/\.\w+$/, ''))}-${new Date().toISOString().slice(0, 10)}`);
  const [saved, setSaved] = useState<GitHubSaved | null>(null);

  const save = async () => {
    setBusy('save'); setError(null); setSaved(null);
    try {
      const clean = path.trim().replace(/^\/+|\/+$/g, '');
      if (!clean) throw new Error(folder ? 'Name the folder to save in.' : 'Name the file to save.');
      const files = await build(clean);
      const out = await github.commit({
        repo, branch, message: message.trim() || defaultMessage, files,
        ...(asPr ? { newBranch: newBranch.trim(), pullRequest: { title: message.trim() || defaultMessage, body: `Saved from Data Science Studio:\n\n${files.map(f => `- \`${f.path}\``).join('\n')}` } } : {}),
      });
      writeLast({ repo, branch });
      setSaved(out);
      onSaved?.(out);
    } catch (e) {
      setError((e as Error).message);
    } finally { setBusy(null); }
  };

  return (
    <div className="space-y-3">
      {children}
      <label className="block">
        <span className="block text-xs font-medium text-label-2 mb-1">{folder ? 'Folder in the repository' : 'File in the repository'}</span>
        <input className="field w-full font-mono text-[13px]" value={path} onChange={e => setPath(e.target.value)} data-agent="github-path" spellCheck={false} />
      </label>
      <label className="block">
        <span className="block text-xs font-medium text-label-2 mb-1">Commit message</span>
        <input className="field w-full" value={message} onChange={e => setMessage(e.target.value)} data-agent="github-message" />
      </label>
      <div className="segmented w-full" role="group" aria-label="Where to save">
        <button type="button" aria-pressed={!asPr} onClick={() => setAsPr(false)} className="flex-1"><GitBranch className="w-4 h-4 inline -mt-0.5" /> Commit to {branch}</button>
        <button type="button" aria-pressed={asPr} onClick={() => setAsPr(true)} className="flex-1" data-agent="github-mode-pr"><GitPullRequest className="w-4 h-4 inline -mt-0.5" /> Pull request</button>
      </div>
      {asPr && (
        <label className="block">
          <span className="block text-xs font-medium text-label-2 mb-1">New branch (from {branch})</span>
          <input className="field w-full font-mono text-[13px]" value={newBranch} onChange={e => setNewBranch(e.target.value)} data-agent="github-new-branch" spellCheck={false} />
        </label>
      )}
      {!canWrite && <p className="flex items-center gap-1.5 text-xs text-orange"><Lock className="w-3.5 h-3.5" /> You can only read this repository.</p>}
      <button type="button" className="btn btn-sm bg-label text-canvas hover:opacity-90 w-full sm:w-auto" onClick={() => void save()} disabled={!!busy || !canWrite} aria-busy={busy === 'save'} data-agent="github-save-commit">
        {busy === 'save' ? <><Orb state="connecting" onAccent label="Saving" /> Saving…</> : <><Github className="w-4 h-4" /> {asPr ? 'Save and open a pull request' : 'Save to GitHub'}</>}
      </button>
      {saved && (
        <p role="status" className="text-sm text-green" data-agent="github-saved">
          Saved {saved.files.length} file{saved.files.length === 1 ? '' : 's'} to {saved.repo} on {saved.branch}.{' '}
          <a className="text-blue hover:underline inline-flex items-center gap-1" href={saved.pullRequestUrl ?? saved.commitUrl} target="_blank" rel="noreferrer">
            {saved.pullRequestUrl ? 'Open the pull request' : 'See the commit'} <ExternalLink className="w-3 h-3" /></a>
        </p>
      )}
    </div>
  );
}
