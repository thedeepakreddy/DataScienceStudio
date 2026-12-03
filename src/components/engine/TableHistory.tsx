/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React, { useCallback, useContext, useState } from 'react';
import { engine, type CatalogDataset, type CatalogVersion } from '../../engine/client';
import { ORIGIN, acknowledge, activeCatalogName, expectRemoteVersion } from '../../engine/catalogSync';
import { useLiveCatalog } from '../../notebook/useLiveCatalog';
import { StudioDataContext, loadEngineDataset } from './UseEngineDataset';
import Orb from '../Orb';

const WHERE: Record<string, string> = { studio: 'studio', notebook: 'notebook', agent: 'agent', api: 'API', schedule: 'schedule' };

/**
 * Every version of the table on screen, made on any device, in any notebook, by any agent or
 * teammate. Restoring one makes it the current version for everyone (undo across devices).
 */
export default function TableHistory() {
  const studio = useContext(StudioDataContext);
  const [d, setD] = useState<CatalogDataset | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const name = activeCatalogName();

  const refresh = useCallback(async () => {
    const n = activeCatalogName();
    if (!n) { setD(null); return; }
    try { setD(await engine.catalog.dataset(n) as CatalogDataset); } catch { setD(null); }
  }, []);
  useLiveCatalog(() => void refresh());

  const restore = async (version: number) => {
    if (!d || !studio) return;
    setBusy(version); setError(null);
    try {
      await engine.catalog.setHead(d.name, { version, base: d.head, reason: `Restored version ${version}`, surface: 'studio', origin: ORIGIN });
      const v = await engine.catalog.dataset(d.name, version) as CatalogVersion;
      const ds = await loadEngineDataset(v.datasetId, d.name, v.rows ?? undefined);
      expectRemoteVersion(d.name, version);
      studio.replace(ds, `Restored version ${version} of ${d.name}${v.label ? `: ${v.label}` : ''}`);
      acknowledge(d.name, version);
      await refresh();
    } catch (err) {
      setError((err as Error)?.message || 'Could not restore it.');
    } finally {
      setBusy(null);
    }
  };

  if (!name || !d) return null;
  const versions = [...d.versions].reverse();
  return (
    <section className="mt-6" data-agent="history-all-devices">
      <h3 className="text-[15px] font-semibold text-label">{d.name}: all devices and teammates</h3>
      <p className="mt-1 text-xs text-label-2">Every version in the workspace, wherever it was made. Restoring one makes it current for everyone; nothing is deleted.</p>
      <ul className="mt-3 rounded-2xl bg-well divide-y divide-separator">
        {versions.slice(0, 40).map(v => (
          <li key={v.version} className="flex items-start gap-3 px-4 py-3">
            <span className={`mt-0.5 inline-flex items-center h-[20px] px-2 rounded-full text-[11px] font-semibold ${v.version === d.head ? 'bg-blue text-white' : 'bg-blue/10 text-blue'}`}>v{v.version}</span>
            <div className="min-w-0 flex-1">
              <p className="text-sm text-label break-words">{v.label || 'Saved'}</p>
              <p className="mt-0.5 text-xs text-label-2">
                {WHERE[v.surface] ?? v.surface}{v.actor ? ` · ${v.actor}` : ''} · {new Date(v.createdAt).toLocaleString()}{v.rows != null ? ` · ${v.rows.toLocaleString()} rows` : ''}
                {v.version === d.head ? ' · current' : ''}
              </p>
            </div>
            {v.version !== d.head && (
              <button type="button" className="btn btn-sm btn-secondary shrink-0" onClick={() => void restore(v.version)} disabled={busy !== null} data-agent="history-restore-version">
                {busy === v.version ? <><Orb state="working" label="Restoring" /> Restoring…</> : 'Restore'}
              </button>
            )}
          </li>
        ))}
      </ul>
      {error && <p className="mt-2 text-xs text-red">{error}</p>}
    </section>
  );
}
