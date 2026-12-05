/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import { DatasetColumn } from '../types';
import { isMissing, maxOf, meanOf, minOf, numericValues, quantileSorted, roundOrNull, sampleStdOf, sortedCopy, toNumber } from './numeric';

// Explore's statistics. Missing and invalid cells are never counted as 0 (see ./numeric): a column
// with no valid numbers has null summaries, correlations use only the rows where both columns have
// a value, outliers report their full count with a capped list of examples, and duplicates are
// found across every row.

export interface NumericSummary {
  columnName: string;
  /** Null when the column has no valid numbers (shown as "No valid values", never as 0). */
  min: number | null;
  max: number | null;
  mean: number | null;
  median: number | null;
  /** Sample standard deviation (n - 1), as pandas and R; null below two values. */
  stdDev: number | null;
  q1: number | null;
  q3: number | null;
  /** Valid numbers used. */
  count: number;
  /** Empty cells, and cells that aren't numbers; both left out. */
  missing: number;
  invalid: number;
}

export interface MissingValueDetails {
  columnName: string;
  count: number;
  percent: number;
  locations: number[]; // 1-indexed row numbers for end user readability
}

export interface DuplicateGroup {
  rowString: string;
  indices: number[]; // 1-indexed row numbers
}

/** Duplicates across the whole dataset, and how much of it was checked. */
export interface DuplicateReport {
  groups: DuplicateGroup[];
  /** Rows that repeat an earlier row (the ones removing duplicates would drop). */
  extraRows: number;
  rowsChecked: number;
  totalRows: number;
  /** True when every row was checked. */
  complete: boolean;
}

/** How many outlier rows are listed as examples; the count is always complete. */
export const OUTLIER_EXAMPLE_CAP = 100;

export interface OutlierDetail {
  columnName: string;
  q1: number | null;
  q3: number | null;
  iqr: number | null;
  lowerBound: number | null;
  upperBound: number | null;
  /** Every outlier in the column. */
  totalCount: number;
  /** Valid numbers checked. */
  eligible: number;
  method: 'IQR (1.5 x IQR beyond Q1 and Q3)';
  /** The first OUTLIER_EXAMPLE_CAP outliers, in row order (rowIndex is 1-indexed). */
  outliers: { rowIndex: number; value: number }[];
}

export interface CategoricalValue {
  value: string;
  count: number;
  percent: number;
}

/**
 * Quartiles of a list of numbers (linear interpolation, as pandas). Null when there are none.
 */
export function getQuartiles(values: number[]): { q1: number | null; q2: number | null; q3: number | null } {
  const sorted = sortedCopy(values);
  return { q1: roundOrNull(quantileSorted(sorted, 0.25)), q2: roundOrNull(quantileSorted(sorted, 0.5)), q3: roundOrNull(quantileSorted(sorted, 0.75)) };
}

/**
 * Summary statistics for every numeric column, over its valid numbers only.
 */
export function calculateFullNumericSummaries(rows: any[], columns: DatasetColumn[]): NumericSummary[] {
  return columns.filter(col => col.type === 'numeric').map(col => {
    const { values, missing, invalid } = numericValues(rows, col.name);
    const sorted = sortedCopy(values);
    return {
      columnName: col.name,
      min: roundOrNull(minOf(values)),
      max: roundOrNull(maxOf(values)),
      mean: roundOrNull(meanOf(values)),
      median: roundOrNull(quantileSorted(sorted, 0.5)),
      stdDev: roundOrNull(sampleStdOf(values)),
      q1: roundOrNull(quantileSorted(sorted, 0.25)),
      q3: roundOrNull(quantileSorted(sorted, 0.75)),
      count: values.length,
      missing,
      invalid,
    };
  });
}

/**
 * Maps all missing value percentages and exact cell locations (1-indexed row numbers)
 */
export function mapAllMissingValues(rows: any[], columns: DatasetColumn[]): MissingValueDetails[] {
  return columns.map(col => {
    const locations: number[] = [];
    rows.forEach((row, idx) => { if (isMissing(row[col.name])) locations.push(idx + 1); });
    const percent = rows.length > 0 ? (locations.length / rows.length) * 100 : 0;
    return { columnName: col.name, count: locations.length, percent: parseFloat(percent.toFixed(2)), locations };
  });
}

// A row's identity: every key in sorted order, each value tagged with its type, so 1 and "1",
// or null and "null", are different values, while a blank and a missing cell are the same.
function canonicalRow(row: Record<string, unknown>): string {
  const keys = Object.keys(row).sort();
  let out = '';
  for (const k of keys) {
    const v = row[k];
    let c: string;
    if (isMissing(v)) c = 'm';
    else if (typeof v === 'number') c = Number.isNaN(v) ? 'nan' : `n${Object.is(v, -0) ? 0 : v}`;
    else if (typeof v === 'string') c = `s${v}`;
    else if (typeof v === 'boolean') c = `b${v}`;
    else if (v instanceof Date) c = `d${Number.isNaN(v.getTime()) ? 'invalid' : v.toISOString()}`;
    else c = `o${JSON.stringify(v)}`;
    out += `${JSON.stringify(k)}=${JSON.stringify(c)};`;
  }
  return out;
}

// cyrb53: a fast 53-bit string hash. Rows that share a hash are compared in full before they count.
function hash53(str: string): number {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}

/**
 * Finds identical rows across the whole dataset. Only a hash per row is kept while scanning, so
 * large datasets don't run out of memory; candidates are confirmed by comparing the rows in full.
 */
export function findDuplicates(rows: any[]): DuplicateReport {
  const byHash = new Map<number, number[]>();
  for (let i = 0; i < rows.length; i++) {
    const h = hash53(canonicalRow(rows[i] ?? {}));
    const list = byHash.get(h);
    if (list) list.push(i); else byHash.set(h, [i]);
  }
  const groups: DuplicateGroup[] = [];
  for (const idx of byHash.values()) {
    if (idx.length < 2) continue;
    // Confirm: same hash must also be the same row (split true groups apart on a collision).
    const exact = new Map<string, number[]>();
    for (const i of idx) {
      const key = canonicalRow(rows[i] ?? {});
      const g = exact.get(key);
      if (g) g.push(i); else exact.set(key, [i]);
    }
    for (const g of exact.values()) {
      if (g.length < 2) continue;
      const row = rows[g[0]] ?? {};
      const shown = Object.fromEntries(Object.keys(row).sort().map(k => [k, row[k] instanceof Date ? (row[k] as Date).toISOString() : row[k]]));
      groups.push({ rowString: JSON.stringify(shown), indices: g.map(i => i + 1) });
    }
  }
  groups.sort((a, b) => a.indices[0] - b.indices[0]);
  return { groups, extraRows: groups.reduce((a, g) => a + g.indices.length - 1, 0), rowsChecked: rows.length, totalRows: rows.length, complete: true };
}

/** Duplicate groups across every row (see findDuplicates for the counts). */
export function detectDuplicateRecords(rows: any[]): DuplicateGroup[] {
  return findDuplicates(rows).groups;
}

/**
 * Outliers by the IQR rule. The count covers every row; the list of examples is capped.
 */
export function findExtremeOutliers(rows: any[], columns: DatasetColumn[]): OutlierDetail[] {
  return columns.filter(col => col.type === 'numeric').map(col => {
    const { values } = numericValues(rows, col.name);
    const sorted = sortedCopy(values);
    const q1 = quantileSorted(sorted, 0.25), q3 = quantileSorted(sorted, 0.75);
    const base = { columnName: col.name, eligible: values.length, method: 'IQR (1.5 x IQR beyond Q1 and Q3)' as const };
    if (q1 === null || q3 === null) {
      return { ...base, q1: null, q3: null, iqr: null, lowerBound: null, upperBound: null, totalCount: 0, outliers: [] };
    }
    const iqr = q3 - q1, lowerBound = q1 - 1.5 * iqr, upperBound = q3 + 1.5 * iqr;
    const outliers: { rowIndex: number; value: number }[] = [];
    let totalCount = 0;
    rows.forEach((row, idx) => {
      const v = toNumber(row[col.name]);
      if (v === null || (v >= lowerBound && v <= upperBound)) return;
      totalCount++;
      if (outliers.length < OUTLIER_EXAMPLE_CAP) outliers.push({ rowIndex: idx + 1, value: v });
    });
    return { ...base, q1: roundOrNull(q1), q3: roundOrNull(q3), iqr: roundOrNull(iqr), lowerBound: roundOrNull(lowerBound), upperBound: roundOrNull(upperBound), totalCount, outliers };
  });
}

/** Above this many rows, correlations use evenly spaced rows (and say so). */
export const CORRELATION_ROW_CAP = 20000;

export interface CorrelationMatrix {
  features: string[];
  /** Pearson r for each pair; null when it can't be computed (under 3 shared rows, or a column that doesn't vary). */
  matrix: Record<string, Record<string, number | null>>;
  /** Rows where both columns have a valid number (pairwise-complete). */
  n: Record<string, Record<string, number>>;
  method: 'pearson';
  /** Rows the matrix was computed on, out of all rows. */
  rowsUsed: number;
  totalRows: number;
  sampled: boolean;
}

/**
 * Pearson correlations between numeric columns, each pair over the rows where both have a value.
 */
export function computeCorrelationMatrix(rows: any[], columns: DatasetColumn[]): CorrelationMatrix {
  const features = columns.filter(col => col.type === 'numeric').map(col => col.name);
  const step = Math.max(1, Math.ceil(rows.length / CORRELATION_ROW_CAP));
  const used = step === 1 ? rows : rows.filter((_, i) => i % step === 0);
  const data: Record<string, (number | null)[]> = {};
  for (const f of features) data[f] = used.map(r => toNumber(r[f]));
  const matrix: CorrelationMatrix['matrix'] = {}, n: CorrelationMatrix['n'] = {};
  for (const a of features) { matrix[a] = {}; n[a] = {}; }
  for (let i = 0; i < features.length; i++) {
    for (let j = i; j < features.length; j++) {
      const a = features[i], b = features[j], xa = data[a], xb = data[b];
      let cnt = 0, sa = 0, sb = 0;
      for (let k = 0; k < xa.length; k++) { const u = xa[k], v = xb[k]; if (u !== null && v !== null) { cnt++; sa += u; sb += v; } }
      let r: number | null = null;
      if (cnt >= 3) {
        const ma = sa / cnt, mb = sb / cnt;
        let num = 0, da = 0, db = 0;
        for (let k = 0; k < xa.length; k++) {
          const u = xa[k], v = xb[k];
          if (u === null || v === null) continue;
          num += (u - ma) * (v - mb); da += (u - ma) ** 2; db += (v - mb) ** 2;
        }
        r = da > 0 && db > 0 ? Math.max(-1, Math.min(1, num / Math.sqrt(da * db))) : null;
      }
      matrix[a][b] = matrix[b][a] = r === null ? null : parseFloat(r.toFixed(4));
      n[a][b] = n[b][a] = cnt;
    }
  }
  return { features, matrix, n, method: 'pearson', rowsUsed: used.length, totalRows: rows.length, sampled: step > 1 };
}

/**
 * Computes categorical frequencies and unique values
 */
export function computeCategoricalFrequencies(rows: any[], columnName: string): CategoricalValue[] {
  const values = rows
    .map(r => r[columnName])
    .filter(v => v !== undefined && v !== null && v !== '');

  const counts: Record<string, number> = {};
  values.forEach(v => {
    const str = String(v);
    counts[str] = (counts[str] || 0) + 1;
  });

  const total = values.length;

  return Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .map(([value, count]) => ({
      value,
      count,
      percent: total > 0 ? parseFloat(((count / total) * 100).toFixed(2)) : 0
    }));
}
