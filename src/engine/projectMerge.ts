/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

/**
 * Merging the studio's work on a table (pinned results, saved dashboards, analysis history)
 * between devices and teammates. Each collection is merged item by item against what was
 * last synced (a three-way merge on content hashes): an item changed on one side takes that
 * side; changed on both, the newer one; removed on one side and untouched on the other, it
 * goes; new on either side, it stays.
 */

export type Collection = 'pins' | 'dashboards' | 'runs';
export const COLLECTIONS: Collection[] = ['pins', 'dashboards', 'runs'];

export interface ProjectItem { id: string; updatedAt: number; [k: string]: unknown }
export type ProjectDoc = Partial<Record<Collection, ProjectItem[]>>;
/** What was last synced: each item's content hash. */
export type ProjectBase = Record<Collection, Record<string, string>>;

export const emptyBase = (): ProjectBase => ({ pins: {}, dashboards: {}, runs: {} });

/** A short, stable hash of an item's content (key order doesn't matter). */
export function hashItem(item: unknown): string {
  const canon = (v: unknown): unknown => (Array.isArray(v) ? v.map(canon)
    : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v as object).sort().map(k => [k, canon((v as Record<string, unknown>)[k])])) : v);
  const s = JSON.stringify(canon(item));
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619) >>> 0; h2 = Math.imul(h2 + c, 2246822519) >>> 0; }
  return `${h1.toString(36)}${h2.toString(36)}${s.length.toString(36)}`;
}

export interface ProjectMerge {
  merged: Required<ProjectDoc>;
  /** Changes to make here: items to store, and ids to remove. */
  local: Record<Collection, { put: ProjectItem[]; remove: string[] }>;
  /** Whether the server needs the merged result. */
  push: boolean;
  /** The new "last synced" (after the merged result is saved). */
  base: ProjectBase;
}

export function mergeProject(base: ProjectBase, local: ProjectDoc, remote: ProjectDoc): ProjectMerge {
  const merged = { pins: [], dashboards: [], runs: [] } as Required<ProjectDoc>;
  const out = { pins: { put: [], remove: [] }, dashboards: { put: [], remove: [] }, runs: { put: [], remove: [] } } as ProjectMerge['local'];
  const newBase = emptyBase();
  let push = false;
  for (const c of COLLECTIONS) {
    const L = new Map((local[c] ?? []).map(i => [i.id, i]));
    const R = new Map((remote[c] ?? []).map(i => [i.id, i]));
    const B = base[c] ?? {};
    const ids = [...new Set([...R.keys(), ...L.keys()])];
    for (const id of ids) {
      const l = L.get(id), r = R.get(id), b = B[id];
      const lh = l && hashItem(l), rh = r && hashItem(r);
      let keep: ProjectItem | null;
      if (l && r) keep = lh === rh ? r : lh === b ? r : rh === b ? l : (l.updatedAt > r.updatedAt ? l : r);
      else if (l) keep = b !== undefined && lh === b ? null : l;        // gone remotely: keep only if changed here since
      else keep = b !== undefined && rh === b ? null : r!;             // gone here: keep only if changed there since
      if (keep) {
        merged[c].push(keep);
        newBase[c][id] = hashItem(keep);
        if (keep !== l && (!l || hashItem(keep) !== lh)) out[c].put.push(keep);
        if (!r || hashItem(keep) !== rh) push = true;
      } else {
        if (l) out[c].remove.push(id);
        if (r) push = true;
      }
    }
  }
  return { merged, local: out, push, base: newBase };
}
