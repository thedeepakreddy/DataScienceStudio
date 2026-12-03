/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

/**
 * The studio's work around a table (pinned results, saved dashboards, analysis history),
 * kept on the engine with the table, so it follows you to another device and a teammate
 * opening the project sees it too. The data itself is already in the workspace catalog;
 * this is the work around it. Each side's changes merge item by item (projectMerge.ts); the
 * browser's copy is the working cache.
 */
import { EngineApiError, engine as defaultEngine, type EngineClient } from './client';
import { ORIGIN, activeCatalogName, catalogVersionOf, onSyncState } from './catalogSync';
import { onCatalogEvents } from './live';
import { COLLECTIONS, emptyBase, mergeProject, type Collection, type ProjectBase, type ProjectDoc, type ProjectItem } from './projectMerge';
import {
  DASHBOARDS_CHANGED_EVENT, PINS_CHANGED_EVENT, listDashboards, listPins, listRuns, listVersions, putSynced,
  type PinRecord, type RunRecord, type SavedDashboard,
} from '../utils/workspaceStore';
import { RUN_LOGGED_EVENT } from '../swarm/interaction';

export const PROJECT_ORIGIN = `${ORIGIN}-project`;
const MAX_RUNS = 150;
const MAX_RESULT_CHARS = 300_000;

type Active = { datasetId: string | null; versionId: string | null };
type Synced = { tableVersion?: number | null };

// ------------------------------------------------------------------ last synced (per table)
const baseKey = (name: string) => `project:base:${name}`;
function readBase(name: string): ProjectBase {
  try { return { ...emptyBase(), ...JSON.parse(localStorage.getItem(baseKey(name)) ?? '{}') }; } catch { return emptyBase(); }
}
function writeBase(name: string, base: ProjectBase) {
  try { localStorage.setItem(baseKey(name), JSON.stringify(base)); } catch { /* storage full: the next sync re-merges */ }
}

// ------------------------------------------------------------------ this browser's work, as project items
const tableVersionOf = (r: { versionId?: string | null } & Synced) => r.tableVersion ?? catalogVersionOf(r.versionId) ?? null;

export async function localProject(datasetId: string): Promise<ProjectDoc> {
  const [pins, dashboards, versions, runs] = await Promise.all([listPins(datasetId), listDashboards(datasetId), listVersions(datasetId), listRuns(2000)]);
  const mine = new Set(versions.map(v => v.id));
  const strip = <T extends object>(o: T, ...keys: string[]) => Object.fromEntries(Object.entries(o).filter(([k, v]) => !keys.includes(k) && v !== undefined)) as { id: string };
  return {
    pins: pins.map(p => ({ ...strip(p, 'datasetId', 'versionId'), tableVersion: tableVersionOf(p as PinRecord & Synced), updatedAt: p.computedAt }) as ProjectItem),
    dashboards: dashboards.map(d => ({ ...strip(d, 'datasetId'), updatedAt: d.savedAt }) as ProjectItem),
    runs: runs.filter(r => r.status === 'succeeded' && r.versionId && mine.has(r.versionId)).slice(0, MAX_RUNS).map(r => {
      const big = r.result !== undefined && JSON.stringify(r.result).length > MAX_RESULT_CHARS;
      return { ...strip(r, 'versionId', ...(big ? ['result'] : [])), ...(big ? { resultLeftOut: true } : {}), tableVersion: tableVersionOf(r as RunRecord & Synced), updatedAt: r.createdAt } as ProjectItem;
    }),
  };
}

/** A project item as this browser stores it (on its own copy of the dataset and versions). */
async function toLocal(c: Collection, item: ProjectItem, datasetId: string, active: Active): Promise<object> {
  const { updatedAt: _u, ...rest } = item;
  void _u;
  if (c === 'dashboards') return { ...rest, datasetId } as SavedDashboard;
  // The local version that became that catalog version, or the one on screen.
  const tv = typeof item.tableVersion === 'number' ? item.tableVersion : null;
  const versions = tv ? await listVersions(datasetId) : [];
  const versionId = versions.find(v => catalogVersionOf(v.id) === tv)?.id ?? active.versionId;
  return c === 'pins' ? { ...rest, datasetId, versionId } as PinRecord : { ...rest, versionId } as RunRecord;
}

// ------------------------------------------------------------------ syncing
let queue: Promise<unknown> = Promise.resolve();
let applying = false;

/** Merges this browser's work on the table on screen with the workspace's, and saves the result. */
export function syncProject(active: Active, client: EngineClient = defaultEngine): Promise<{ pulled: number; pushed: boolean } | null> {
  const task = queue.then(() => syncOnce(active, client)).catch(() => null);
  queue = task;
  return task;
}

async function syncOnce(active: Active, client: EngineClient): Promise<{ pulled: number; pushed: boolean } | null> {
  const name = activeCatalogName();
  if (!name || !active.datasetId) return null;
  for (let attempt = 0; attempt < 4; attempt++) {
    const remote = await client.projects.get(name);
    const local = await localProject(active.datasetId);
    const m = mergeProject(readBase(name), local, remote.project as ProjectDoc);
    let pulled = 0;
    applying = true;
    try {
      for (const c of COLLECTIONS) {
        const put = await Promise.all(m.local[c].put.map(i => toLocal(c, i, active.datasetId!, active)));
        pulled += put.length + m.local[c].remove.length;
        await putSynced(c, put, m.local[c].remove, active.datasetId);
      }
    } finally {
      applying = false;
    }
    if (!m.push) { writeBase(name, m.base); return { pulled, pushed: false }; }
    try {
      await client.projects.save(name, m.merged as unknown as Record<string, unknown>, remote.revision, PROJECT_ORIGIN);
      writeBase(name, m.base);
      return { pulled, pushed: true };
    } catch (err) {
      if (!(err instanceof EngineApiError && err.code === 'project_conflict')) throw err;
      // Saved somewhere else meanwhile: merge with that and try again.
    }
  }
  return null;
}

/**
 * Keeps the table on screen's work in step: after any change here (a pin, a dashboard, an
 * analysis), when another device or teammate saves the project, and when a table is opened.
 */
export function startProjectSync(getActive: () => Active, client: EngineClient = defaultEngine): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const soon = (ms = 1500) => {
    if (applying) return;                  // our own writes of their changes: nothing new to send
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => { timer = null; void syncProject(getActive(), client); }, ms);
  };
  const onLocal = () => soon();
  window.addEventListener(PINS_CHANGED_EVENT, onLocal);
  window.addEventListener(DASHBOARDS_CHANGED_EVENT, onLocal);
  window.addEventListener(RUN_LOGGED_EVENT, onLocal);
  const offEvents = onCatalogEvents(events => {
    const name = activeCatalogName();
    if (events.some(e => e.kind === 'project.saved' && e.name === name && e.origin !== PROJECT_ORIGIN)) soon(200);
  });
  // A table opened (or recorded for the first time): bring in its work.
  let lastName: string | null = null;
  const offSync = onSyncState(s => { if (s.state === 'synced' && s.name !== lastName) { lastName = s.name; soon(300); } });
  soon(500);
  return () => {
    offSync();
    if (timer) clearTimeout(timer);
    window.removeEventListener(PINS_CHANGED_EVENT, onLocal);
    window.removeEventListener(DASHBOARDS_CHANGED_EVENT, onLocal);
    window.removeEventListener(RUN_LOGGED_EVENT, onLocal);
    offEvents();
  };
}
