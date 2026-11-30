/**
 * @license
 * SPDX-License-Identifier: BUSL-1.1
 */

import React, { useContext, useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { AlertTriangle, RefreshCw, X } from 'lucide-react';
import { engine, type CatalogVersion } from '../engine/client';
import { acknowledge, expectRemoteVersion, getSyncState, onRemoteChange, onSyncState, type RemoteChange, type SyncState } from '../engine/catalogSync';
import { StudioDataContext, loadEngineDataset } from './engine/UseEngineDataset';
import Orb from './Orb';

const WHERE: Record<string, string> = { notebook: 'a notebook', agent: 'an agent', studio: 'another studio window', schedule: 'a schedule', api: 'the API' };

/**
 * Shown only when the studio's data and the workspace disagree: another screen (a notebook,
 * an agent, a colleague) made a newer version, or this screen's change was refused because
 * the data had moved on. The person decides; nothing changes under them.
 */
export default function CatalogSyncBar({ onKeepMine }: { onKeepMine: () => void }) {
  const studio = useContext(StudioDataContext);
  const [remote, setRemote] = useState<RemoteChange | null>(null);
  const [sync, setSync] = useState<SyncState>(getSyncState());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => onRemoteChange(setRemote), []);
  useEffect(() => onSyncState(setSync), []);

  const conflict = sync.state === 'conflict' ? sync : null;
  const target = remote ?? (conflict ? { name: conflict.name, version: conflict.head, label: '', surface: '', kind: 'dataset.version' } : null);

  const load = async () => {
    if (!target || !studio) return;
    setBusy(true); setError(null);
    try {
      const v = await engine.catalog.dataset(target.name, target.version) as CatalogVersion;
      const ds = await loadEngineDataset(v.datasetId, target.name, v.rows ?? undefined);
      expectRemoteVersion(target.name, target.version);
      studio.replace(ds, `Loaded version ${target.version} of ${target.name}${v.label ? `: ${v.label}` : ''}`);
      acknowledge(target.name, target.version);
      setRemote(null);
    } catch (err) {
      setError((err as Error)?.message || 'Could not load that version.');
    } finally {
      setBusy(false);
    }
  };

  const show = !!(remote || conflict);
  return (
    <AnimatePresence>
      {show && target && (
        <motion.div
          role="status"
          initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }}
          className="mx-auto max-w-[1400px] px-4 sm:px-6 pt-4"
        >
          <div className={`rounded-2xl px-4 py-3 flex flex-wrap items-center gap-3 text-sm ${conflict && !remote ? 'bg-orange/10' : 'bg-blue/10'}`}>
            {conflict && !remote
              ? <AlertTriangle className="w-4 h-4 text-orange shrink-0" />
              : <RefreshCw className="w-4 h-4 text-blue shrink-0" />}
            <span className="text-label flex-1 min-w-[14rem]">
              {remote
                ? <>A newer version of <b>{remote.name}</b> was made in {WHERE[remote.surface] ?? 'another screen'}{remote.label ? <> · “{remote.label}”</> : null} (version {remote.version}).</>
                : conflict?.message}
            </span>
            <button type="button" className="btn btn-sm btn-primary" onClick={load} disabled={busy} aria-busy={busy} data-agent="sync-load-latest">
              {busy ? <><Orb state="connecting" onAccent label="Loading" /> Loading…</> : 'Load it'}
            </button>
            {conflict && !remote && (
              <button type="button" className="btn btn-sm btn-secondary" onClick={onKeepMine} data-agent="sync-keep-mine">Keep mine</button>
            )}
            {remote && (
              <button type="button" className="btn btn-icon w-8 h-8" aria-label="Not now" onClick={() => setRemote(null)}><X className="w-4 h-4" /></button>
            )}
            {error && <p className="w-full text-xs text-red">{error}</p>}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
