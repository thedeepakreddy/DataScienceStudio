/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React, { useCallback, useContext, useState } from 'react';
import { FolderOpen } from 'lucide-react';
import { engine, type CatalogDataset, type CatalogVersion } from '../../engine/client';
import { activeCatalogName, expectRemoteVersion } from '../../engine/catalogSync';
import { useLiveCatalog } from '../../notebook/useLiveCatalog';
import { StudioDataContext, loadEngineDataset } from './UseEngineDataset';
import Orb from '../Orb';

const WHERE: Record<string, string> = { studio: 'the studio', notebook: 'a notebook', agent: 'an agent', api: 'the API', schedule: 'a schedule' };
const ago = (iso?: string) => {
  if (!iso) return '';
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  return s < 90 ? 'just now' : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 129600 ? `${Math.round(s / 3600)} h ago` : new Date(iso).toLocaleDateString();
};

/**
 * Projects in this workspace: every table, with its latest change and the work around it.
 * Opening one on another device (or as a teammate) brings its data and its pinned results,
 * dashboards and analyses into the studio.
 */
export default function WorkspaceProjects() {
  const studio = useContext(StudioDataContext);
  const [tables, setTables] = useState<CatalogDataset[] | null>(null);
  const [work, setWork] = useState<Record<string, { pins: number; dashboards: number; runs: number; updatedBy?: string | null }>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const [cat, projects] = await Promise.all([engine.catalog.get(), engine.projects.list().catch(() => [])]);
      setTables(cat.datasets);
      setWork(Object.fromEntries(projects.map(p => [p.name, p])));
    } catch { setTables([]); }
  }, []);
  useLiveCatalog(() => void refresh(), { alsoOn: ['project.saved'] });

  const open = async (d: CatalogDataset) => {
    if (!studio || !d.current) return;
    setBusy(d.name); setError(null);
    try {
      const v = await engine.catalog.dataset(d.name, d.head) as CatalogVersion;
      const ds = await loadEngineDataset(v.datasetId, d.name, v.rows ?? undefined);
      expectRemoteVersion(d.name, d.head);
      studio.open(ds);
    } catch (err) {
      setError((err as Error)?.message || 'Could not open it.');
    } finally {
      setBusy(null);
    }
  };

  if (!tables?.length) return null;
  const onScreen = activeCatalogName();
  return (
    <section className="card p-5 sm:p-6 space-y-4" aria-labelledby="ws-projects" data-agent="area-workspace-projects">
      <div className="flex items-center gap-2.5">
        <FolderOpen className="w-5 h-5 text-blue" />
        <h2 id="ws-projects" className="card-title">Continue a project from your workspace</h2>
      </div>
      <p className="text-sm text-label-2">Tables in this workspace, from any device, notebook, agent or teammate. Opening one brings its latest data and the work around it: pinned results, dashboards and analyses.</p>
      <ul className="divide-y divide-separator rounded-2xl bg-well">
        {tables.map(d => {
          const w = work[d.name];
          const bits = w ? [w.pins && `${w.pins} pinned`, w.dashboards && `${w.dashboards} dashboard${w.dashboards === 1 ? '' : 's'}`, w.runs && `${w.runs} analys${w.runs === 1 ? 'is' : 'es'}`].filter(Boolean) : [];
          return (
            <li key={d.name} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="font-medium text-label">{d.name} <span className="text-xs font-semibold text-blue">v{d.head}</span>
                  {d.name === onScreen && <span className="ml-2 text-xs font-normal text-green">open now</span>}</p>
                <p className="text-xs text-label-2">
                  {d.current?.rows != null ? `${d.current.rows.toLocaleString()} rows · ` : ''}
                  “{d.current?.label}” in {WHERE[d.current?.surface ?? ''] ?? 'another screen'}{d.current?.actor ? ` by ${d.current.actor}` : ''} · {ago(d.current?.createdAt)}
                  {bits.length ? ` · ${bits.join(', ')}` : ''}
                </p>
              </div>
              {d.name !== onScreen && (
                <button type="button" className="btn btn-sm btn-secondary" onClick={() => void open(d)} disabled={!!busy} aria-busy={busy === d.name} data-agent="workspace-open-project">
                  {busy === d.name ? <><Orb state="connecting" label="Opening" /> Opening…</> : 'Open'}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {error && <p className="text-sm text-red">{error}</p>}
    </section>
  );
}
