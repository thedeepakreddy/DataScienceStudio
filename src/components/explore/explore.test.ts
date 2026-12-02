import { describe, expect, it } from 'vitest';
import { correlations, distribution, findings, frequencies, groupMeans, pearson, trend } from './explore';
import type { Dataset } from '../../types';

const col = (name: string, type: string, distinctCount: number, missingCount = 0) => ({ name, type, distinctCount, missingCount, statistics: { min: 0, max: 0, mean: 0, median: 0, stdDev: 0 } });
const rows = Array.from({ length: 40 }, (_, i) => ({ x: i, y: 2 * i + 1, z: i % 2 ? 100 : 0, g: i < 30 ? 'a' : 'b', s: i === 39 ? 1000 : i % 5, m: i < 4 ? null : i }));
const d = { filename: 't', rowCount: 40, rows, columns: [col('x', 'numeric', 40), col('y', 'numeric', 40), col('z', 'numeric', 2), col('g', 'categorical', 2), col('s', 'numeric', 6), col('m', 'numeric', 36, 4)] } as unknown as Dataset;

describe('explore numbers', () => {
  it('correlates on rows where both values exist', () => {
    expect(pearson(d, 'x', 'y').r).toBeCloseTo(1, 10);
    expect(pearson(d, 'x', 'm').n).toBe(36);
    expect(correlations(d)[0].r).toBeCloseTo(1, 10);
    const t = trend(d, 'x', 'y')!;
    expect(t.slope).toBeCloseTo(2, 10); expect(t.intercept).toBeCloseTo(1, 10);
  });
  it('summarises a distribution with its outliers', () => {
    const dist = distribution(rows.map(r => r.s))!;
    expect(dist.median).toBe(2);
    expect(dist.outliers).toBe(1);
    expect(dist.bins.reduce((a, b) => a + b.count, 0)).toBe(40);
    expect(dist.skew).toBeGreaterThan(3);
  });
  it('counts values and group averages', () => {
    expect(frequencies(d, 'g')).toEqual([{ value: 'a', count: 30 }, { value: 'b', count: 10 }]);
    expect(groupMeans(d, 'g', 'x')).toEqual([{ group: 'a', mean: 14.5, n: 30 }, { group: 'b', mean: 34.5, n: 10 }]);
  });
  it('finds what stands out', () => {
    const kinds = findings(d).map(f => f.kind);
    expect(kinds).toEqual(['pair', 'skew', 'outliers', 'dominant', 'gaps']);
  });
});
