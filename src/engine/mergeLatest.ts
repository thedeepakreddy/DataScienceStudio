/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import type { Dataset } from '../types';
import { engine, type CatalogVersion } from './client';
import { acknowledge, expectRemoteVersion, type SyncState } from './catalogSync';
import { applyOperation, applyOperations, type AppliedOperation } from '../operations/registry';
import { loadEngineDataset } from '../components/engine/UseEngineDataset';

export type MergeStep = { label: string; operation: AppliedOperation };

/** This screen's steps waiting in a conflict, when every one is a recorded step (so it can be re-applied). */
export function conflictSteps(sync: SyncState): MergeStep[] | null {
  if (sync.state !== 'conflict' || !sync.pending?.length) return null;
  return sync.pending.every(p => p.operation) ? sync.pending as MergeStep[] : null;
}

/** A step of this screen doesn't fit the other version; nothing was changed. */
export class MergeClash extends Error {}

/**
 * Merge: loads their (newer) version, then re-applies this screen's own steps on top,
 * each saved as its own version. Tries every step first, so nothing changes unless all fit.
 * `replace` saves a version the way the studio does (the Clean step's path).
 */
export async function mergeOntoLatest(
  sync: SyncState,
  replace: (ds: Dataset, label: string, operation?: AppliedOperation) => void,
  load: (name: string, version: number) => Promise<{ dataset: Dataset; label?: string }> = defaultLoad,
): Promise<{ name: string; head: number; reapplied: number }> {
  const steps = conflictSteps(sync);
  if (sync.state !== 'conflict') throw new Error('Nothing to merge: the data on screen is up to date.');
  if (!steps) throw new Error('Some changes on this screen are not recorded steps, so they can’t be re-applied. Load theirs, or keep yours.');
  const { name, head } = sync;
  const { dataset: theirs, label } = await load(name, head);
  try { applyOperations(theirs, steps.map(p => p.operation)); }
  catch (err) {
    const failed = steps.find((_, i) => { try { applyOperations(theirs, steps.slice(0, i + 1).map(p => p.operation)); return false; } catch { return true; } });
    throw new MergeClash(`Your step “${failed?.label ?? 'change'}” doesn't fit their version: ${(err as Error).message} Load theirs, or keep yours.`);
  }
  expectRemoteVersion(name, head);
  replace(theirs, `Loaded version ${head} of ${name}${label ? `: ${label}` : ''}`);
  acknowledge(name, head);
  let cur = theirs;
  for (const p of steps) {
    cur = applyOperation(cur, p.operation.op, p.operation.params as never).dataset;
    replace(cur, `${p.label} (re-applied on version ${head})`, p.operation);
  }
  return { name, head, reapplied: steps.length };
}

async function defaultLoad(name: string, version: number) {
  const v = await engine.catalog.dataset(name, version) as CatalogVersion;
  return { dataset: await loadEngineDataset(v.datasetId, name, v.rows ?? undefined), label: v.label };
}
