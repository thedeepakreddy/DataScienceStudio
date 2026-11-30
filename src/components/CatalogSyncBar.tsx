/**
 * @license
 * SPDX-License-Identifier: BUSL-1.1
 */

import React, { useContext, useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { AlertTriangle, RefreshCw, X } from 'lucide-react';
import { engine, type CatalogLineage, type CatalogVersion } from '../engine/client';
import { ORIGIN, acknowledge, activeCatalogName, expectRemoteVersion, getSyncState, onRemoteChange, onSyncState, type RemoteChange, type SyncState } from '../engine/catalogSync';
import { onCatalogEvents } from '../engine/live';
import { requestOpenNotebook } from '../notebook/navigation';
import { applyOperation, applyOperations, type AppliedOperation } from '../operations/registry';
import { StudioDataContext, loadEngineDataset } from './engine/UseEngineDataset';
import Orb from './Orb';

const AUTO_KEY = 'studio.catalog.autoload';
const readAuto = () => { try { return localStorage.getItem(AUTO_KEY) === '1'; } catch { return false; } };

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
  const [auto, setAuto] = useState(readAuto);
  const [loaded, setLoaded] = useState<RemoteChange | null>(null);
  // Lineage: the table on screen was made from others that have changed since.
  const [behind, setBehind] = useState<CatalogLineage['tables'][number] | null>(null);
  const [updating, setUpdating] = useState(false);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout> | null = null;
    const check = () => {
      if (t) clearTimeout(t);
      t = setTimeout(async () => {
        const name = activeCatalogName();
        if (!name) { setBehind(null); return; }
        try {
          const lin = await engine.catalog.lineage();
          const mine = lin.tables.find(x => x.name === name);
          setBehind(mine && mine.outOfDate ? mine : null);
        } catch { /* engine away: nothing to say */ }
      }, 400);
    };
    const offEvents = onCatalogEvents(events => { if (events.some(e => e.kind.startsWith('dataset.'))) check(); });
    const offSync = onSyncState(s => { if (s.state === 'synced') check(); });
    return () => { if (t) clearTimeout(t); offEvents(); offSync(); };
  }, []);
  // Merge: their version, with this screen's own steps re-applied on top (each still its own version).
  const [clash, setClash] = useState<string | null>(null);
  const mergeable = conflictSteps(sync);
  const merge = async () => {
    if (sync.state !== 'conflict' || !studio || !mergeable) return;
    const { name, head } = sync;
    setBusy(true); setError(null); setClash(null);
    try {
      const v = await engine.catalog.dataset(name, head) as CatalogVersion;
      const theirs = await loadEngineDataset(v.datasetId, name, v.rows ?? undefined);
      // Try first: nothing changes unless every step fits their version.
      try { applyOperations(theirs, mergeable.map(p => p.operation)); }
      catch (err) {
        const failed = mergeable.find((_, i) => { try { applyOperations(theirs, mergeable.slice(0, i + 1).map(p => p.operation)); return false; } catch { return true; } });
        setClash(`Your step “${failed?.label ?? 'change'}” doesn't fit their version: ${(err as Error).message} Load theirs, or keep yours.`);
        return;
      }
      expectRemoteVersion(name, head);
      studio.replace(theirs, `Loaded version ${head} of ${name}${v.label ? `: ${v.label}` : ''}`);
      acknowledge(name, head);
      let cur = theirs;
      for (const p of mergeable) {
        cur = applyOperation(cur, p.operation.op, p.operation.params as never).dataset;
        studio.replace(cur, `${p.label} (re-applied on version ${head})`, p.operation);
      }
    } catch (err) {
      setError((err as Error)?.message || 'Could not merge.');
    } finally {
      setBusy(false);
    }
  };

  const updateBehind = async () => {
    if (!behind) return;
    if (!behind.refreshable) { if (behind.notebook) requestOpenNotebook({ id: behind.notebook, kind: 'jupyter', runAll: true }); return; }
    setUpdating(true); setError(null);
    try { await engine.catalog.refresh(behind.name, { base: behind.head, origin: `${ORIGIN}-lineage` }); setBehind(null); }
    catch (err) { setError((err as Error).message); }
    finally { setUpdating(false); }
  };

  useEffect(() => onRemoteChange(setRemote), []);
  // A conflict says more than "a newer version exists": it takes the bar's place.
  useEffect(() => onSyncState(s => { setSync(s); if (s.state === 'conflict') setRemote(null); }), []);
  const toggleAuto = (on: boolean) => {
    setAuto(on);
    try { localStorage.setItem(AUTO_KEY, on ? '1' : '0'); } catch { /* remembered for this visit only */ }
  };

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
      if (remote) setLoaded(remote);
      setRemote(null);
    } catch (err) {
      setError((err as Error)?.message || 'Could not load that version.');
    } finally {
      setBusy(false);
    }
  };

  // Load automatically when asked to (never over a conflict: then the person chooses).
  useEffect(() => {
    if (!auto || !remote || conflict || busy) return;
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, remote, conflict]);
  useEffect(() => {
    if (!loaded) return;
    const t = setTimeout(() => setLoaded(null), 8000);
    return () => clearTimeout(t);
  }, [loaded]);

  const autoBox = (
    <label className="inline-flex items-center gap-1.5 text-[13px] text-label-2 cursor-pointer select-none">
      <input type="checkbox" className="accent-[var(--blue)]" checked={auto} onChange={e => toggleAuto(e.target.checked)} data-agent="sync-autoload" />
      Always load automatically
    </label>
  );

  if (behind && !remote && !conflict && !loaded) {
    const changed = behind.staleInputs.map(x => `${x.name} v${x.used} → v${x.now}`).concat(behind.upstreamOutOfDate.map(n => `${n} (out of date itself)`));
    return (
      <div role="status" className="mx-auto max-w-[1400px] px-4 sm:px-6 pt-4">
        <div className="rounded-2xl px-4 py-3 flex flex-wrap items-center gap-3 text-sm bg-orange/10">
          <AlertTriangle className="w-4 h-4 text-orange shrink-0" />
          <span className="text-label flex-1 min-w-[14rem]">
            <b>{behind.name}</b> was made from tables that have changed since: {changed.join(', ')}.
          </span>
          {(behind.refreshable || behind.notebook) && (
            <button type="button" className="btn btn-sm btn-primary" onClick={() => void updateBehind()} disabled={updating} aria-busy={updating} data-agent="sync-update-from-inputs">
              {updating ? <><Orb state="working" onAccent label="Updating" /> Updating…</> : behind.refreshable ? 'Update' : 'Open its notebook'}
            </button>
          )}
          <button type="button" className="btn btn-icon w-8 h-8" aria-label="Not now" onClick={() => setBehind(null)}><X className="w-4 h-4" /></button>
          {error && <p className="w-full text-xs text-red">{error}</p>}
        </div>
      </div>
    );
  }

  if (loaded && !remote && !conflict) {
    return (
      <div role="status" className="mx-auto max-w-[1400px] px-4 sm:px-6 pt-4">
        <div className="rounded-2xl px-4 py-3 flex flex-wrap items-center gap-3 text-sm bg-blue/10">
          <RefreshCw className="w-4 h-4 text-blue shrink-0" />
          <span className="text-label flex-1 min-w-[14rem]">
            Loaded version {loaded.version} of <b>{loaded.name}</b> from {WHERE[loaded.surface] ?? 'another screen'}{loaded.label ? <> · “{loaded.label}”</> : null}. Undo brings back the one before.
          </span>
          {autoBox}
          <button type="button" className="btn btn-icon w-8 h-8" aria-label="Close" onClick={() => setLoaded(null)}><X className="w-4 h-4" /></button>
        </div>
      </div>
    );
  }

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
                : <>
                    <b>{conflict!.name}</b> changed while you worked on it.
                    {conflict!.theirs && <> Theirs: version {conflict!.head} “{conflict!.theirs.label}” ({WHERE[conflict!.theirs.surface] ?? 'another screen'}{conflict!.theirs.actor ? `, ${conflict!.theirs.actor}` : ''}).</>}
                    {conflict!.pending?.length ? <> Yours: {conflict!.pending.map(p => `“${p.label}”`).join(', ')}.</> : null}
                    {(conflict!.pending?.length ?? 0) > 0 && !mergeable ? <> Your change isn’t a recorded step, so it can’t be re-applied on theirs.</> : null}
                  </>}
            </span>
            {conflict && !remote && mergeable && (
              <button type="button" className="btn btn-sm btn-primary" onClick={() => void merge()} disabled={busy} aria-busy={busy} data-agent="sync-merge">
                Apply mine on top
              </button>
            )}
            <button type="button" className="btn btn-sm btn-primary" onClick={load} disabled={busy} aria-busy={busy} data-agent="sync-load-latest">
              {busy ? <><Orb state="connecting" onAccent label="Loading" /> Loading…</> : conflict && !remote ? 'Load theirs' : 'Load it'}
            </button>
            {conflict && !remote && (
              <button type="button" className="btn btn-sm btn-secondary" onClick={onKeepMine} data-agent="sync-keep-mine">Keep mine</button>
            )}
            {remote && autoBox}
            {remote && (
              <button type="button" className="btn btn-icon w-8 h-8" aria-label="Not now" onClick={() => setRemote(null)}><X className="w-4 h-4" /></button>
            )}
            {clash && <p className="w-full text-xs text-orange">{clash}</p>}
            {error && <p className="w-full text-xs text-red">{error}</p>}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** This screen's steps waiting in a conflict, when every one is a recorded step (so it can be re-applied). */
function conflictSteps(sync: SyncState): Array<{ label: string; operation: AppliedOperation }> | null {
  if (sync.state !== 'conflict' || !sync.pending?.length) return null;
  return sync.pending.every(p => p.operation) ? sync.pending as Array<{ label: string; operation: AppliedOperation }> : null;
}
