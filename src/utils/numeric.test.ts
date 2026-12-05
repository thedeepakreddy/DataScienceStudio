/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The studio's one meaning of a number, and the statistics built on it (fixtures from the
// Engineering Fix Specification and the 5 Dec 2026 launch brief).
import { describe, expect, it } from 'vitest';
import { cellKind, columnSummary, evenSample, maxOf, medianOf, minOf, quantileOf, sampleStdOf, toNumber } from './numeric';
import { evaluateFormula, parseFormula } from './kpiFormula';
import { alongAxis, byGroup, summarise } from '../components/dashboard/aggregate';
import { profileColumn } from './columnProfile';

describe('what counts as a number', () => {
  it('keeps 0 and negatives, leaves out blanks, words, NaN, Infinity and booleans', () => {
    expect([0, -3, ' 12.5 ', '1e3', '-0.5', '.5'].map(toNumber)).toEqual([0, -3, 12.5, 1000, -0.5, 0.5]);
    expect([null, undefined, '', '   ', 'abc', NaN, Infinity, -Infinity, true, false, {}, '12abc', '0x10'].map(toNumber)).toEqual(Array(13).fill(null));
    expect([null, '', 'x', 0, false].map(cellKind)).toEqual(['missing', 'missing', 'invalid', 'valid', 'invalid']);
  });

  it('min and max work on columns too large for Math.min(...xs)', () => {
    const big = Array.from({ length: 300_000 }, (_, i) => (i * 7919) % 100_003);
    expect(() => Math.min(...big)).toThrow(RangeError);
    expect(minOf(big)).toBe(0);
    expect(maxOf(big)).toBe(100_002);
    expect(minOf([])).toBeNull();
  });

  it('quantiles and spread match pandas (linear quantiles, sample standard deviation)', () => {
    expect(medianOf([1, 2, 3, 4])).toBe(2.5);
    expect(quantileOf([1, 2, 3, 4], 0.25)).toBe(1.75);   // pandas Series.quantile(0.25)
    expect(sampleStdOf([1, 2, 3, 4])).toBeCloseTo(1.290994, 5); // pandas .std(); population would be 1.118
    expect(sampleStdOf([5])).toBeNull();
    expect(medianOf([])).toBeNull();
  });
});

describe('KPIs never count an empty cell as 0', () => {
  const rows = [{ v: 10 }, { v: null }, { v: 20 }, { v: '' }];
  it('the mean of [10, null, 20, ""] is 15 over N = 2', () => {
    const s = columnSummary(rows, 'v');
    expect(s.mean).toBe(15);
    expect(s.n).toBe(2);
    expect(s.missing).toBe(2);
    expect(evaluateFormula(parseFormula('AVG(v)'), rows)).toBe(15);
    expect(evaluateFormula(parseFormula('COUNT(v)'), rows)).toBe(2);
  });
  it('a column with no valid values has no mean (not 0); a real 0 is kept', () => {
    expect(columnSummary([{ v: null }, { v: '' }, { v: 'n/a' }], 'v')).toMatchObject({ n: 0, mean: null, min: null, missing: 2, invalid: 1 });
    expect(columnSummary([{ v: 0 }, { v: null }], 'v')).toMatchObject({ n: 1, mean: 0 });
    expect(evaluateFormula(parseFormula('AVG(v)'), [{ v: null }])).toBeNull();
  });
  it('KPI MIN and MAX work on large columns', () => {
    const big = Array.from({ length: 250_000 }, (_, i) => ({ v: i }));
    expect(evaluateFormula(parseFormula('MAX(v)'), big)).toBe(249_999);
  });
});

describe('dashboard charts', () => {
  it('a group with no valid values has no figure (a gap), not 0; count stays a count', () => {
    expect(summarise([], 'avg')).toBeNull();
    expect(summarise([], 'count', 3)).toBe(3);
    const g = byGroup([{ g: 'a', v: 4 }, { g: 'b', v: null }, { g: 'b', v: '' }], 'g', 'v', 'avg');
    expect(g.find(x => x.name === 'a')!.value).toBe(4);
    expect(g.find(x => x.name === 'b')).toMatchObject({ value: null, n: 2, valid: 0 });
  });
  it('dates come out in time order however the rows are shuffled, and a missing point is a gap', () => {
    const rows = [
      { d: '2024-03-01', v: 3 }, { d: '2024-01-01', v: 1 }, { d: '2024-02-01', v: null }, { d: '2024-01-01', v: 5 }, { d: '2024-04-01', v: 4 },
    ];
    const shuffled = [rows[3], rows[4], rows[0], rows[2], rows[1]];
    const a = alongAxis(rows, 'd', ['v'], 'avg'), b = alongAxis(shuffled, 'd', ['v'], 'avg');
    expect(a.map(p => p.x)).toEqual(['2024-01-01', '2024-02-01', '2024-03-01', '2024-04-01']);
    expect(b).toEqual(a);
    expect(a[0].v).toBe(3);      // the two 2024-01-01 rows (1 and 5) averaged
    expect(a[1].v).toBeNull();   // no valid value that month: a gap, not 0
  });
});

describe('sampling for charts', () => {
  it('never exceeds the cap, is deterministic, spread across the data and keeps the first row', () => {
    for (const n of [0, 1, 1500, 1501, 2000, 2999, 3000, 250_000]) {
      const xs = Array.from({ length: n }, (_, i) => i);
      const s = evenSample(xs, 1500);
      expect(s.length).toBe(Math.min(n, 1500));
      expect(evenSample(xs, 1500)).toEqual(s);
      if (n) expect(s[0]).toBe(0);
      if (n > 1500) expect(s[s.length - 1]).toBeGreaterThan(n * 0.99);
      for (let i = 1; i < s.length; i++) expect(s[i]).toBeGreaterThan(s[i - 1]);
    }
  });
});

describe('column statistics agree with Explore and pandas', () => {
  it('profileColumn uses the sample standard deviation and the shared number rule', () => {
    const c = profileColumn('v', 'numeric', [{ v: 1 }, { v: 2 }, { v: '3' }, { v: 4 }, { v: true }, { v: null }]);
    expect(c.statistics.stdDev).toBeCloseTo(1.291, 3);
    expect(c.statistics.mean).toBe(2.5);
    expect(c.missingCount).toBe(1);
  });
});

describe('table sorting', () => {
  const vals = [10, null, 2, '', 33, 'n/a'];
  it('numbers by value, text after, empty cells last in both directions', async () => {
    const { compareCells } = await import('./numeric');
    expect([...vals].sort((a, b) => compareCells(a, b))).toEqual([2, 10, 33, 'n/a', null, '']);
    const desc = [...vals].sort((a, b) => compareCells(a, b, true));
    expect(desc.slice(0, 3)).toEqual(['n/a', 33, 10]);
    expect(desc.slice(-2).every(v => v === null || v === '')).toBe(true);
    expect(['item 10', 'item 2', 'item 1'].sort((a, b) => compareCells(a, b))).toEqual(['item 1', 'item 2', 'item 10']);
    expect(['10', '9', '100'].sort((a, b) => compareCells(a, b))).toEqual(['9', '10', '100']);
  });
});

describe('histograms', () => {
  it('count every value, including the largest, even on huge scales', async () => {
    const { histogramBins } = await import('./numeric');
    for (const xs of [[1, 2, 3, 4, 100], Array.from({ length: 5000 }, (_, i) => (i ** 3) * 1e9), [0.1, 0.2, 0.30000000000000004]]) {
      const bins = histogramBins(xs);
      expect(bins.reduce((a, b) => a + b.count, 0)).toBe(xs.length);
      expect(bins[bins.length - 1].to).toBe(Math.max(...xs.slice(0, 5000)));
    }
  });
  it('a single value is one bar; tiny and skewed data stay readable', async () => {
    const { histogramBins } = await import('./numeric');
    expect(histogramBins([7, 7, 7])).toEqual([{ from: 7, to: 7, count: 3 }]);
    expect(histogramBins([1, 2]).length).toBeLessThanOrEqual(2);          // never more bins than distinct values
    expect(histogramBins([])).toEqual([]);
    const skewed = [...Array(990).fill(1), ...Array.from({ length: 10 }, (_, i) => 1000 + i)];
    const b = histogramBins(skewed);
    expect(b.length).toBeGreaterThan(1);
    expect(b[0].count).toBe(990);
  });
});

describe('Explore correlations', () => {
  it('pearsonOf is exact for a line, stable for large values, and null when undefined', async () => {
    const { pearsonOf } = await import('./numeric');
    expect(pearsonOf([1, 2, 3, 4], [2, 4, 6, 8])).toBe(1);
    const big = Array.from({ length: 200 }, (_, i) => 1e9 + i);
    expect(pearsonOf(big, big.map(x => 3 * x))).toBeCloseTo(1, 9);
    expect(pearsonOf([1, 1, 1], [1, 2, 3])).toBeNull();
    expect(pearsonOf([1, 2], [1, 2])).toBeNull();
  });
});
