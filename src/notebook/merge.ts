/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

/**
 * Merging two people's edits to one notebook, cell by cell, against the version both started
 * from (a three-way merge). Each side keeps its own changes; cells added on either side are
 * kept in place, cells removed on either side go (unless the other side changed them), and
 * the order follows theirs with our new cells after the cell they followed. Only a cell both
 * changed differently is a clash: ours is kept, and it is reported.
 */

export interface MergeCell { id: string }

export interface MergeResult<C> { cells: C[]; clashes: string[]; theirsChanged: number }

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export function mergeCells<C extends MergeCell>(base: C[], ours: C[], theirs: C[], content: (c: C) => unknown = c => c): MergeResult<C> {
  const B = new Map(base.map(c => [c.id, c]));
  const O = new Map(ours.map(c => [c.id, c]));
  const T = new Map(theirs.map(c => [c.id, c]));
  const clashes: string[] = [];
  let theirsChanged = 0;

  const pick = (id: string): C | null => {
    const b = B.get(id), o = O.get(id), t = T.get(id);
    if (!b) { if (t && !o) theirsChanged++; return o ?? t ?? null; }   // new on one side (ids are unique)
    if (!o && !t) return null;                                       // removed on both
    if (!o) return t && !same(content(t), content(b)) ? (theirsChanged++, t) : null;   // we removed it; keep it only if they changed it
    if (!t) { theirsChanged++; return !same(content(o), content(b)) ? o : null; }     // they removed it; keep it only if we changed it
    const oc = !same(content(o), content(b)), tc = !same(content(t), content(b));
    if (tc && !oc) { theirsChanged++; return t; }
    if (oc && tc && !same(content(o), content(t))) clashes.push(id);
    return o;
  };

  // Their order, then our new cells after the cell they followed in ours.
  const out: C[] = [];
  const placed = new Set<string>();
  const push = (id: string) => { if (placed.has(id)) return; placed.add(id); const c = pick(id); if (c) out.push(c); };
  const oursNew = ours.filter(c => !B.has(c.id) && !T.has(c.id));
  const after = new Map<string | null, C[]>();
  ours.forEach((c, i) => {
    if (!oursNew.includes(c)) return;
    let j = i - 1;
    while (j >= 0 && oursNew.includes(ours[j])) j--;
    const key = j >= 0 ? ours[j].id : null;
    after.set(key, [...(after.get(key) ?? []), c]);
  });
  (after.get(null) ?? []).forEach(c => push(c.id));
  for (const c of theirs) {
    push(c.id);
    (after.get(c.id) ?? []).forEach(n => push(n.id));
  }
  // Cells we kept that they removed (we changed them), and new cells whose anchor is gone.
  for (const c of ours) if (!placed.has(c.id)) push(c.id);
  return { cells: out, clashes, theirsChanged };
}
