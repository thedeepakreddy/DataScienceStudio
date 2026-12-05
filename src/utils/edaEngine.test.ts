/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// Explore's statistics on the audit's adversarial fixtures.
import { describe, expect, it } from 'vitest';
import type { DatasetColumn } from '../types';
import { OUTLIER_EXAMPLE_CAP, calculateFullNumericSummaries, computeCorrelationMatrix, findDuplicates, findExtremeOutliers } from './edaEngine';

const col = (name: string): DatasetColumn => ({ name, type: 'numeric', missingCount: 0, distinctCount: 0, statistics: {} } as DatasetColumn);

describe('outliers', () => {
  it('counts all 137 outliers and lists the first 100 as examples', () => {
    const rows = [
      ...Array.from({ length: 1000 }, (_, i) => ({ x: i % 10 })),
      ...Array.from({ length: 137 }, (_, i) => ({ x: 1000 + i })),
      { x: null }, { x: '' },
    ];
    const [o] = findExtremeOutliers(rows, [col('x')]);
    expect(o.totalCount).toBe(137);
    expect(o.outliers).toHaveLength(OUTLIER_EXAMPLE_CAP);
    expect(o.eligible).toBe(1137);
    expect(o.outliers[0]).toEqual({ rowIndex: 1001, value: 1000 });
  });
  it('a column with no values has no bounds (not 0 to 0)', () => {
    const [o] = findExtremeOutliers([{ x: null }, { x: '' }], [col('x')]);
    expect(o).toMatchObject({ totalCount: 0, eligible: 0, lowerBound: null, upperBound: null });
  });
});

describe('duplicates', () => {
  it('finds a duplicate beyond row 20,000 and says every row was checked', () => {
    const rows = Array.from({ length: 25_000 }, (_, i) => ({ id: i, v: `r${i}` }));
    rows.push({ id: 7, v: 'r7' });          // row 25,001 repeats row 8
    const r = findDuplicates(rows);
    expect(r.groups).toEqual([{ rowString: JSON.stringify({ id: 7, v: 'r7' }), indices: [8, 25_001] }]);
    expect(r).toMatchObject({ extraRows: 1, rowsChecked: 25_001, totalRows: 25_001, complete: true });
  });
  it('compares values with their types: 1 is not "1", 0 is not false, a blank equals a missing cell', () => {
    expect(findDuplicates([{ a: 1 }, { a: '1' }]).groups).toEqual([]);
    expect(findDuplicates([{ a: 0 }, { a: false }]).groups).toEqual([]);
    expect(findDuplicates([{ a: null, b: 2 }, { b: 2, a: '' }]).groups[0].indices).toEqual([1, 2]);
  });
});

describe('correlation', () => {
  it('uses only rows where both columns have a value (no zero imputation) and reports N', () => {
    const rows = [{ a: 1, b: 2 }, { a: 2, b: 4 }, { a: 3, b: 6 }, { a: 4, b: 8 }, { a: null, b: 100 }];
    const m = computeCorrelationMatrix(rows, [col('a'), col('b')]);
    expect(m.matrix.a.b).toBe(1);       // with the empty cell as 0 it would be about -0.36
    expect(m.n.a.b).toBe(4);
    expect(m).toMatchObject({ method: 'pearson', sampled: false, rowsUsed: 5, totalRows: 5 });
  });
  it('a constant column or too few shared rows gives no value, not 0', () => {
    const m = computeCorrelationMatrix([{ a: 1, c: 5 }, { a: 2, c: 5 }, { a: 3, c: 5 }], [col('a'), col('c')]);
    expect(m.matrix.a.c).toBeNull();
    expect(m.matrix.c.c).toBeNull();
    const few = computeCorrelationMatrix([{ a: 1, b: 1 }, { a: 2, b: 3 }], [col('a'), col('b')]);
    expect(few.matrix.a.b).toBeNull();
    expect(few.n.a.b).toBe(2);
  });
});

describe('summaries', () => {
  it('a column with no valid numbers has null statistics, with what was left out', () => {
    const [s] = calculateFullNumericSummaries([{ x: null }, { x: '' }, { x: 'abc' }], [col('x')]);
    expect(s).toMatchObject({ count: 0, missing: 2, invalid: 1, min: null, max: null, mean: null, median: null, stdDev: null });
  });
  it('keeps zeros and uses the sample standard deviation', () => {
    const [s] = calculateFullNumericSummaries([{ x: 0 }, { x: 0 }, { x: 3 }, { x: 5 }, { x: null }], [col('x')]);
    expect(s).toMatchObject({ count: 4, missing: 1, min: 0, max: 5, mean: 2, median: 1.5 });
    expect(s.stdDev).toBeCloseTo(2.4495, 4);
  });
});
