/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// What a cleaning step changed, so the table can show it: columns added or removed, rows added or
// removed, and (when the rows line up) every cell whose value changed.
import type { Dataset } from '../../types';

export interface DataChange {
  added: string[];
  removed: string[];
  rowsBefore: number;
  rowsAfter: number;
  /** Changed cells per column: row positions (only when the rows line up one to one). */
  cells: Map<string, Set<number>>;
  changedCells: number;
}

const same = (a: unknown, b: unknown) => a === b || ((a === null || a === undefined || a === '') && (b === null || b === undefined || b === '')) || (typeof a === 'number' && typeof b === 'number' && Number.isNaN(a) && Number.isNaN(b));

/** Compares two versions of a table. Cell changes are checked up to `limit` cells, so huge tables stay fast. */
export function diffDatasets(before: Dataset, after: Dataset, limit = 2_000_000): DataChange {
  const was = new Set(before.columns.map(c => c.name));
  const now = new Set(after.columns.map(c => c.name));
  const added = after.columns.map(c => c.name).filter(n => !was.has(n));
  const removed = before.columns.map(c => c.name).filter(n => !now.has(n));
  const cells = new Map<string, Set<number>>();
  let changedCells = 0;
  if (before.rows.length === after.rows.length) {
    const common = after.columns.map(c => c.name).filter(n => was.has(n));
    const rows = Math.min(after.rows.length, Math.floor(limit / Math.max(1, common.length)));
    for (const name of common) {
      let set: Set<number> | undefined;
      for (let i = 0; i < rows; i++) {
        if (!same(before.rows[i][name], after.rows[i][name])) {
          (set ??= new Set()).add(i);
          changedCells++;
        }
      }
      if (set) cells.set(name, set);
    }
  }
  return { added, removed, rowsBefore: before.rows.length, rowsAfter: after.rows.length, cells, changedCells };
}

/** The change in a sentence, e.g. "3 cells changed in PaymentMethod · 1 column added (Age_log)". */
export function describeChange(c: DataChange): string {
  const parts: string[] = [];
  if (c.changedCells) {
    const cols = [...c.cells.keys()];
    parts.push(`${c.changedCells.toLocaleString()} ${c.changedCells === 1 ? 'cell' : 'cells'} changed in ${cols.length <= 2 ? cols.join(' and ') : `${cols.length} columns`}`);
  }
  if (c.added.length) parts.push(`${c.added.length === 1 ? '1 column' : `${c.added.length} columns`} added (${c.added.slice(0, 3).join(', ')}${c.added.length > 3 ? '…' : ''})`);
  if (c.removed.length) parts.push(`${c.removed.length === 1 ? '1 column' : `${c.removed.length} columns`} removed (${c.removed.slice(0, 3).join(', ')}${c.removed.length > 3 ? '…' : ''})`);
  const dr = c.rowsAfter - c.rowsBefore;
  if (dr) parts.push(`${Math.abs(dr).toLocaleString()} ${Math.abs(dr) === 1 ? 'row' : 'rows'} ${dr > 0 ? 'added' : 'removed'}`);
  return parts.join(' · ') || 'No values changed';
}

/** How many rows repeat an earlier row exactly. */
export function countDuplicateRows(d: Dataset, limit = 200_000): number {
  const seen = new Set<string>();
  let dup = 0;
  const names = d.columns.map(c => c.name);
  for (const row of d.rows.slice(0, limit)) {
    const key = JSON.stringify(names.map(n => row[n] ?? null));
    if (seen.has(key)) dup++; else seen.add(key);
  }
  return dup;
}
