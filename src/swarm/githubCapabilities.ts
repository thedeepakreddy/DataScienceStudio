/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import { engine } from '../engine/client';
import { DATA_FILE, github, parseRepo, slug } from '../github/client';
import { readDataFile } from '../utils/fileImport';
import type { Capability, CapabilityResult } from './catalog';
import { findNotebook } from './notebookCapabilities';

// The agents and your GitHub. They work only in the repositories you chose for the studio's
// GitHub App, with your own connection: reading a folder runs at once; opening a file replaces
// the data on screen (its own approval); and every save to GitHub (a commit, or a pull request)
// waits for your approval in every mode, because it writes outside the studio.

const repoOf = (p: any) => (typeof p?.repo === 'string' ? parseRepo(p.repo) : null);
const passthrough = (_p: unknown, _b: unknown, _a: unknown, r: CapabilityResult) => ({ ok: !!r.summary, detail: r.summary });
const NEED_REPO = 'Name the repository as owner/name.';

export const GITHUB_CAPABILITIES: Capability[] = [
  {
    id: 'github.files', studio: 'Data', step: 'ingest', label: p => `List files in ${p?.repo ?? 'a GitHub repository'}${p?.path ? `/${p.path}` : ''}`, defaultRole: 'data_engineer',
    approval: 'autonomous', sideEffect: 'none', backend: false, idempotent: true, timeoutMs: 60_000,
    params: '{ repo: "owner/name", path?: string /* a folder; default the top */, ref?: string /* branch */ }',
    validate: p => (repoOf(p) ? null : NEED_REPO),
    run: async p => {
      const repo = repoOf(p)!;
      const r = await github.contents(repo, p.path ?? '', p.ref);
      const data = r.items.filter(i => i.type === 'file' && DATA_FILE.test(i.name)).map(i => i.path);
      const nbs = r.items.filter(i => i.type === 'file' && /\.ipynb$/i.test(i.name)).map(i => i.path);
      const dirs = r.items.filter(i => i.type === 'dir').map(i => `${i.path}/`);
      return { summary: `${repo}${r.path ? `/${r.path}` : ''}: ${[dirs.length && `folders ${dirs.join(', ')}`, data.length && `data files ${data.join(', ')}`, nbs.length && `notebooks ${nbs.join(', ')}`].filter(Boolean).join('; ') || 'nothing the studio can open'}.`, data: r };
    },
    selfCheck: passthrough,
  },
  {
    id: 'github.import', studio: 'Data', step: 'ingest', label: p => `Open ${p?.path ?? 'a data file'} from ${p?.repo ?? 'GitHub'}`, defaultRole: 'data_engineer',
    // Replaces the data on screen, like loading a sample: its own approval.
    approval: 'separate', sideEffect: 'new-version', backend: false, idempotent: true, timeoutMs: 5 * 60_000,
    params: '{ repo: "owner/name", path: string /* a CSV, Excel, JSON or Parquet file */, ref?: string /* branch */ }',
    validate: p => (!repoOf(p) ? NEED_REPO : typeof p?.path !== 'string' || !DATA_FILE.test(p.path) ? 'Name a CSV, Excel, JSON or Parquet file in the repository.' : null),
    run: async (p, port) => {
      const repo = repoOf(p)!;
      const file = await github.file(repo, p.path, p.ref);
      const { dataset, notes } = await readDataFile(file);
      if (!port.openDataset) throw new Error('The studio can’t open another dataset here.');
      port.openDataset(dataset);
      return { summary: `Opened ${p.path} from ${repo}: ${dataset.rows.length.toLocaleString()} rows, ${dataset.columns.length} columns.${notes.length ? ` ${notes.join(' ')}` : ''}`, data: { repo, path: p.path } };
    },
    selfCheck: (_p, _b, after) => (after ? { ok: true, detail: `${after.rows.length} rows on screen.` } : { ok: false, detail: 'Nothing on screen.' }),
  },
  {
    id: 'github.save_notebook', studio: 'Research', step: 'reports', label: p => `Save the notebook “${p?.notebook ?? ''}” to ${p?.repo ?? 'GitHub'}${p?.pullRequest ? ' as a pull request' : ''}`, defaultRole: 'publishing_agent',
    approval: 'separate', alwaysAsk: true, sideEffect: 'none', backend: false, idempotent: false, timeoutMs: 2 * 60_000,
    params: '{ repo: "owner/name", notebook: string /* name or id */, path?: string /* default notebooks/<name>.ipynb */, branch?: string, pullRequest?: boolean }',
    validate: p => (!repoOf(p) ? NEED_REPO : typeof p?.notebook !== 'string' || !p.notebook.trim() ? 'Name the notebook to save.' : null),
    run: async p => {
      const repo = repoOf(p)!;
      const meta = await findNotebook(p.notebook);
      const got = await engine.notebooks.get(meta.id);
      const path = typeof p.path === 'string' && p.path.trim() ? (/\.ipynb$/i.test(p.path) ? p.path : `${p.path}.ipynb`) : `notebooks/${slug(meta.name, 'notebook')}.ipynb`;
      const message = `Save notebook “${meta.name}”`;
      const out = await github.commit({
        repo, branch: p.branch, message, files: [{ path, content: `${JSON.stringify(got.notebook, null, 1)}\n` }],
        ...(p.pullRequest ? { newBranch: `studio/${slug(meta.name, 'notebook')}-${new Date().toISOString().slice(0, 10)}`, pullRequest: { title: message, body: 'Saved by the Data Science Studio agents.' } } : {}),
      });
      return { summary: `Saved “${meta.name}” to ${repo} as ${path} on ${out.branch}${out.pullRequestUrl ? `, with a pull request: ${out.pullRequestUrl}` : `: ${out.commitUrl}`}.`, data: out };
    },
    selfCheck: passthrough,
  },
  {
    id: 'github.save_report', studio: 'Research', step: 'reports', label: p => `Save the report to ${p?.repo ?? 'GitHub'}${p?.pullRequest ? ' as a pull request' : ''}`, defaultRole: 'publishing_agent',
    approval: 'separate', alwaysAsk: true, sideEffect: 'none', backend: false, idempotent: false, timeoutMs: 3 * 60_000, uiOnly: true,
    params: '{ repo: "owner/name", include?: ("report"|"code"|"data")[] /* default report and code */, folder?: string /* default reports/<dataset> */, pullRequest?: boolean }',
    validate: p => (!repoOf(p) ? NEED_REPO : Array.isArray(p?.include) && p.include.some((x: unknown) => !['report', 'code', 'data'].includes(String(x))) ? 'Include report, code and/or data.' : null),
    run: async () => { throw new Error('The report is saved from the Report step; open the page to run it.'); },
    selfCheck: passthrough,
  },
];
