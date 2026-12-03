/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

/**
 * Keeps the studio and the workspace catalog in step, so notebooks, agents and other
 * screens always see the studio's current data, and the studio sees theirs.
 *
 * Studio → catalog: whenever the active version changes (a cleaning step, an agent,
 * an import, undo, restore), `syncActiveVersion` records it. A version the catalog
 * already has (undo/redo) just moves the head; a new one is uploaded once (by
 * content) and added as the next version, based on the head the studio last saw.
 *
 * Catalog → studio: `followCatalog` waits on the change feed. A new version of the
 * dataset the studio is working on, made somewhere else (a notebook, another tab, a
 * colleague), is announced so the person can load it; nothing changes under them.
 *
 * No silent overwrites: if the head moved since the studio last saw it, the write is
 * refused by the engine and the person chooses (load theirs, or keep mine).
 */
import type { DatasetVersion } from '../utils/workspaceStore';
import type { AppliedOperation } from '../operations/registry';
import { EngineApiError, engine as defaultEngine, type CatalogEvent, type EngineClient } from './client';
import { syncDataset } from './datasetSync';
import { stepCode } from '../report/pandasCode';
import { fallbackPollMs, liveState, onLive } from './live';

/** This screen's id, so the feed can tell its own changes from everyone else's. */
export const ORIGIN = `studio-${typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().slice(0, 12) : Math.random().toString(36).slice(2, 14)}`;

export type SyncState =
  | { state: 'idle' }
  | { state: 'syncing'; name: string }
  | { state: 'synced'; name: string; version: number }
  | { state: 'offline'; name?: string; message: string }
  | { state: 'conflict'; name: string; head: number; message: string; theirs?: { label: string; surface: string; actor?: string | null };
      /** This screen's own steps the catalog doesn't have yet, oldest first (re-applied on top of theirs to merge). */
      pending?: PendingStep[] };

/** A studio step not yet in the catalog; `operation` is missing for changes that aren't a recorded step. */
export interface PendingStep { label: string; operation?: AppliedOperation }

export type RemoteChange = { name: string; version: number; label: string; surface: string; actor?: string; kind: string };

// ------------------------------------------------------------------ small persistent maps
const mem = new Map<string, string>();
function getItem(key: string): string | null {
  if (mem.has(key)) return mem.get(key)!;
  try { return typeof localStorage === 'undefined' ? null : localStorage.getItem(key); } catch { return null; }
}
function setItem(key: string, value: string) {
  mem.set(key, value);
  try { if (typeof localStorage !== 'undefined') localStorage.setItem(key, value); } catch { /* storage unavailable: memory still works */ }
}
const nameKey = (studioDatasetId: string) => `catalog:name:${studioDatasetId}`;
const versionKey = (studioVersionId: string) => `catalog:ver:${studioVersionId}`;
const headKey = (name: string) => `catalog:head:${name}`;

/** A SQL-, Python- and R-safe table name from a file name ("Q3 Sales.csv" → "q3_sales"). */
export function tableName(filename: string): string {
  let n = filename.replace(/\.[A-Za-z0-9]{1,5}$/, '').toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '');
  if (!n) n = 'dataset';
  if (/^[0-9]/.test(n)) n = `t_${n}`;
  return n.slice(0, 60);
}

/** A step as recorded in the catalog: its settings, without the rows of a joined or appended table. */
export function forCatalog(op: NonNullable<DatasetVersion['operation']>): Record<string, unknown> {
  const params = { ...(op.params as Record<string, unknown>) };
  const right = params.right as { rows?: unknown } | undefined;
  if (right && typeof right === 'object' && 'rows' in right) params.right = { ...right, rows: undefined };
  return JSON.parse(JSON.stringify({ op: op.op, params }));
}

// ------------------------------------------------------------------ status, for the screen
let status: SyncState = { state: 'idle' };
const statusListeners = new Set<(s: SyncState) => void>();
const remoteListeners = new Set<(c: RemoteChange) => void>();
function setStatus(s: SyncState) { status = s; statusListeners.forEach(l => l(s)); }
export function getSyncState(): SyncState { return status; }
export function onSyncState(fn: (s: SyncState) => void): () => void { statusListeners.add(fn); return () => statusListeners.delete(fn); }
export function onRemoteChange(fn: (c: RemoteChange) => void): () => void { remoteListeners.add(fn); return () => remoteListeners.delete(fn); }

/** The catalog version a studio version became (null if it hasn't reached the catalog). */
export function catalogVersionOf(studioVersionId: string | null | undefined): number | null {
  const v = studioVersionId ? getItem(versionKey(studioVersionId)) : null;
  return v ? Number(v) : null;
}

/** The table a studio dataset is recorded as (null before its first sync). */
export function catalogNameOf(studioDatasetId: string | null | undefined): string | null {
  return studioDatasetId ? getItem(nameKey(studioDatasetId)) : null;
}

/** The catalog name of the dataset the studio is working on (null before the first sync). */
let activeName: string | null = null;
export function activeCatalogName(): string | null { return activeName; }

/** A version being loaded from the catalog: when it lands in the studio, it maps to that version instead of uploading again. */
let adopting: { name: string; version: number } | null = null;
export function expectRemoteVersion(name: string, version: number) { adopting = { name, version }; }

// ------------------------------------------------------------------ studio → catalog
let queue: Promise<unknown> = Promise.resolve();

/** Records the studio's active version in the catalog. Calls run one after another. */
export function syncActiveVersion(version: DatasetVersion, opts: { force?: boolean; client?: EngineClient; getVersion?: VersionLookup } = {}): Promise<void> {
  const task = queue.then(() => syncOne(version, opts.force ?? false, opts.client ?? defaultEngine, opts.getVersion ?? lookupVersion)).catch(() => undefined);
  queue = task;
  return task as Promise<void>;
}

type VersionLookup = (id: string) => Promise<DatasetVersion | undefined>;
const lookupVersion: VersionLookup = async id => (await import('../utils/workspaceStore')).getVersion(id);

/** This screen's steps since the last version the catalog has, oldest first. */
export async function pendingSteps(version: DatasetVersion, getVersion: VersionLookup): Promise<PendingStep[]> {
  const out: PendingStep[] = [];
  let v: DatasetVersion | undefined = version;
  for (let i = 0; v && i < 50; i++) {
    if (getItem(versionKey(v.id))) break;            // the catalog has this one: the steps build on it
    out.unshift({ label: v.label, ...(v.operation ? { operation: v.operation } : {}) });
    v = v.parentId ? await getVersion(v.parentId).catch(() => undefined) : undefined;
  }
  return out;
}

async function syncOne(version: DatasetVersion, force: boolean, client: EngineClient, getVersion: VersionLookup): Promise<void> {
  const owned = getItem(nameKey(version.datasetId));
  let name = owned ?? tableName(version.filename);
  activeName = name;
  setStatus({ state: 'syncing', name });
  // Only a dataset that already owns its table name builds on that table's head; a new
  // import (even with the same file name) starts its own table.
  const known = owned ? getItem(headKey(name)) : null;
  const head = known ? Number(known) : null;
  try {
    // Loaded from the catalog: it already is that version.
    if (adopting && adopting.name === name) {
      setItem(versionKey(version.id), String(adopting.version));
      setItem(headKey(name), String(adopting.version));
      setItem(nameKey(version.datasetId), name);
      setStatus({ state: 'synced', name, version: adopting.version });
      adopting = null;
      return;
    }
    // A version the catalog already has (undo, redo, restore): move the head.
    const mapped = getItem(versionKey(version.id));
    if (mapped) {
      const v = Number(mapped);
      if (v !== head) {
        await client.catalog.setHead(name, { version: v, base: head, reason: `Switched to “${version.label}”`, surface: 'studio', origin: ORIGIN, force });
        setItem(headKey(name), String(v));
      }
      setStatus({ state: 'synced', name, version: v });
      return;
    }
    // A new version: upload the data once, then add it after the head the studio last saw.
    const meta = await syncDataset(version.dataset, client);
    const body = {
      dataset_id: meta.id, base: head, label: version.label, surface: 'studio' as const, origin: ORIGIN,
      operation: version.operation ? forCatalog(version.operation) : null, client_ref: version.id, force,
      // The step as pandas code, so a notebook can see (and reuse) exactly what the studio did.
      ...(version.operation ? { code: stepCode(version.operation), code_language: 'python' as const } : {}),
    };
    let added;
    try {
      added = await client.catalog.addVersion(name, body);
    } catch (err) {
      // A brand-new import whose name is taken by a different dataset: use the next free name.
      if (!(err instanceof EngineApiError && err.code === 'version_conflict' && !owned)) throw err;
      for (let i = 2; i < 50 && !added; i++) {
        try {
          added = await client.catalog.addVersion(`${name.slice(0, 56)}_${i}`, body);
          name = `${name.slice(0, 56)}_${i}`;
        } catch (e) {
          if (!(e instanceof EngineApiError && e.code === 'version_conflict')) throw e;
        }
      }
      if (!added) throw err;
    }
    activeName = name;
    setItem(nameKey(version.datasetId), name);
    setItem(versionKey(version.id), String(added.version));
    setItem(headKey(name), String(added.version));
    setStatus({ state: 'synced', name, version: added.version });
  } catch (err) {
    if (err instanceof EngineApiError && err.code === 'version_conflict') {
      const current = await client.catalog.dataset(name).catch(() => null);
      const latest = current && 'head' in current ? current.head : head ?? 0;
      const cur = current && 'current' in current ? current.current : null;
      setStatus({
        state: 'conflict', name, head: latest, message: `“${name}” was changed somewhere else (now version ${latest}) since this screen last saw it.`,
        ...(cur ? { theirs: { label: cur.label, surface: cur.surface, actor: cur.actor } } : {}),
        pending: await pendingSteps(version, getVersion),
      });
      return;
    }
    setStatus({ state: 'offline', name, message: (err as Error)?.message || 'The engine could not be reached.' });
  }
}

// ------------------------------------------------------------------ catalog → studio
/** Applies one batch of feed events; exported for tests. */
export function handleEvents(events: CatalogEvent[]): RemoteChange[] {
  const out: RemoteChange[] = [];
  for (const e of events) {
    if ((e.kind !== 'dataset.version' && e.kind !== 'dataset.head') || !e.name || e.version == null) continue;
    if (e.origin === ORIGIN) continue;                       // our own change, already applied
    if (e.name !== activeName) continue;                      // not the dataset on screen
    if (Number(getItem(headKey(e.name))) === e.version) continue;
    out.push({ name: e.name, version: e.version, label: e.label ?? '', surface: e.surface ?? 'api', actor: e.actor, kind: e.kind });
  }
  out.forEach(c => remoteListeners.forEach(l => l(c)));
  return out;
}

/**
 * Follows the change feed until `signal` aborts. Changes arrive over the live channel
 * within about a second; a quick check by itself (every `everyMs` without the channel,
 * every minute with it, only while the page is visible) is the safety net. Both paths
 * share one position in the feed, so nothing is announced twice.
 */
export async function followCatalog(signal: AbortSignal, client: EngineClient = defaultEngine, everyMs = 10_000): Promise<void> {
  let after = -1;
  const take = (seq: number, events: CatalogEvent[]) => {
    if (after >= 0) handleEvents(events.filter(e => e.seq > after));   // the first answer only learns where "now" is
    after = Math.max(after, seq);
  };
  const stopLive = onLive('catalog', d => { if (after >= 0 && d && Array.isArray(d.events)) take(d.seq, d.events); });
  signal.addEventListener('abort', stopLive, { once: true });
  let delay = everyMs;
  const sleep = (ms: number) => new Promise<void>(res => { const t = setTimeout(res, ms); signal.addEventListener('abort', () => { clearTimeout(t); res(); }, { once: true }); });
  while (!signal.aborted) {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') { await sleep(everyMs); continue; }
    try {
      const r = await client.catalog.changes(Math.max(after, 0), 0, signal);
      take(r.seq, r.events);
      delay = liveState() === 'live' ? Math.max(everyMs, fallbackPollMs()) : everyMs;
    } catch {
      if (signal.aborted) return;
      delay = Math.min(delay * 2, 120_000);            // engine away: back off
    }
    await sleep(delay);
  }
}

/** Accepts the catalog's head for the active dataset as what the studio has seen (after loading it). */
export function acknowledge(name: string, version: number) {
  setItem(headKey(name), String(version));
  if (status.state === 'conflict' && status.name === name) setStatus({ state: 'synced', name, version });
}

/** For tests: forget everything this module remembers. */
export function resetCatalogSync() {
  mem.clear(); status = { state: 'idle' }; activeName = null; adopting = null; queue = Promise.resolve();
}
