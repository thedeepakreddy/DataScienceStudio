/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import type { Dataset, DatasetColumn } from '../types';
import { quantileSorted, sampleStdOf, sortedCopy, sumOf, toNumber } from './numeric';

export const isEmpty = (v: unknown) => v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v));

/**
 * Column metadata (missing and distinct counts, numeric summary, most common
 * values) computed from the rows. The one implementation used by the importer
 * and by every data operation, so the numbers always agree.
 */
export function profileColumn(name: string, type: DatasetColumn['type'], rows: Record<string, any>[]): DatasetColumn {
  const filled = rows.map(r => r[name]).filter(v => !isEmpty(v));
  const statistics: DatasetColumn['statistics'] = {};

  if (type === 'numeric') {
    // The shared definition of a number (./numeric): text such as "12" counts, true/false and words don't.
    const nums = filled.map(toNumber).filter((v): v is number => v !== null);
    if (nums.length > 0) {
      const sorted = sortedCopy(nums);
      statistics.min = round4(sorted[0]);
      statistics.max = round4(sorted[sorted.length - 1]);
      statistics.mean = round4(sumOf(nums) / nums.length);
      statistics.median = round4(quantileSorted(sorted, 0.5) as number);
      // Sample standard deviation (n - 1), as pandas, R and Explore; a single value has none (0 spread).
      statistics.stdDev = round4(sampleStdOf(nums) ?? 0);
    }
  }

  const counts = new Map<string, number>();
  for (const v of filled) counts.set(String(v), (counts.get(String(v)) ?? 0) + 1);
  statistics.mostCommon = [...counts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([value, count]) => ({ value, count }));

  return {
    name,
    type,
    missingCount: rows.length - filled.length,
    distinctCount: counts.size,
    statistics,
  };
}

const round4 = (n: number) => parseFloat(n.toFixed(4));

/**
 * A dataset with fresh metadata for the given rows. Column types are kept
 * from `typeOf` (existing columns) so an operation never silently retypes data.
 */
export function rebuildDataset(
  base: Dataset,
  rows: Record<string, any>[],
  columns: { name: string; type: DatasetColumn['type'] }[],
): Dataset {
  return {
    ...base,
    rows,
    rowCount: rows.length,
    columns: columns.map(c => profileColumn(c.name, c.type, rows)),
  };
}
