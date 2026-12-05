/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// One meaning of "a number" for the whole studio (Explore, dashboards, KPIs, cleaning, reports):
//   valid   — a finite number (or text that is exactly one, like " 12.5 "): 0 and -3 are valid;
//   missing — null, undefined or blank text;
//   invalid — anything else (words, NaN, Infinity, true/false, objects).
// Missing and invalid values are left out of every calculation and counted separately; they are
// never turned into 0. Summaries of no valid values are null ("no valid values"), not 0.
// Spread-free helpers (Math.min(...xs) throws on large arrays) and pandas-compatible statistics
// (linear quantiles, sample standard deviation) so the browser agrees with the engine and notebooks.

export type CellKind = 'valid' | 'missing' | 'invalid';

/** Whether a cell is empty. */
export const isMissing = (v: unknown): boolean => v === null || v === undefined || (typeof v === 'string' && v.trim() === '');

/** The number a cell holds, or null when it is missing or not a number. */
export function toNumber(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'bigint') return Number(v);
  if (typeof v === 'string') {
    const t = v.trim();
    if (!t || !/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(t)) return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** What kind of value a cell holds, for counting. */
export const cellKind = (v: unknown): CellKind => (isMissing(v) ? 'missing' : toNumber(v) === null ? 'invalid' : 'valid');

/** The valid numbers of a column and how many cells were missing or invalid. */
export function numericValues(rows: readonly Record<string, unknown>[], column: string): { values: number[]; missing: number; invalid: number } {
  const values: number[] = [];
  let missing = 0, invalid = 0;
  for (const r of rows) {
    const v = r[column];
    if (isMissing(v)) { missing++; continue; }
    const n = toNumber(v);
    if (n === null) invalid++; else values.push(n);
  }
  return { values, missing, invalid };
}

export function minOf(xs: readonly number[]): number | null {
  if (!xs.length) return null;
  let m = xs[0];
  for (let i = 1; i < xs.length; i++) if (xs[i] < m) m = xs[i];
  return m;
}

export function maxOf(xs: readonly number[]): number | null {
  if (!xs.length) return null;
  let m = xs[0];
  for (let i = 1; i < xs.length; i++) if (xs[i] > m) m = xs[i];
  return m;
}

export const sumOf = (xs: readonly number[]): number => { let s = 0; for (const x of xs) s += x; return s; };

export const meanOf = (xs: readonly number[]): number | null => (xs.length ? sumOf(xs) / xs.length : null);

/** Quantile of already-sorted numbers, linear interpolation (pandas' and NumPy's default, R type 7). */
export function quantileSorted(sorted: ArrayLike<number>, p: number): number | null {
  if (!sorted.length) return null;
  const pos = (sorted.length - 1) * Math.min(1, Math.max(0, p));
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (pos - lo) * (sorted[hi] - sorted[lo]);
}

/** Sorted copy (numeric order; a typed array sorts numbers correctly and fast). */
export const sortedCopy = (xs: readonly number[]): Float64Array => Float64Array.from(xs).sort();

export const quantileOf = (xs: readonly number[], p: number): number | null => quantileSorted(sortedCopy(xs), p);

export const medianOf = (xs: readonly number[]): number | null => quantileOf(xs, 0.5);

/** Sample standard deviation (n - 1), as pandas' .std() and R's sd(). Null below two values. */
export function sampleStdOf(xs: readonly number[]): number | null {
  if (xs.length < 2) return null;
  const m = sumOf(xs) / xs.length;
  let ss = 0;
  for (const x of xs) ss += (x - m) * (x - m);
  return Math.sqrt(ss / (xs.length - 1));
}

/** Rounds for display without turning null into 0. */
export const roundOrNull = (v: number | null, digits = 4): number | null => (v === null || !Number.isFinite(v) ? null : parseFloat(v.toFixed(digits)));

/** A column's headline numbers for a KPI card: over valid numbers only, with how many were used. */
export function columnSummary(rows: readonly Record<string, unknown>[], column: string): { n: number; missing: number; invalid: number; mean: number | null; min: number | null; max: number | null; values: number[] } {
  const { values, missing, invalid } = numericValues(rows, column);
  return { n: values.length, missing, invalid, mean: meanOf(values), min: minOf(values), max: maxOf(values), values };
}

/**
 * At most `max` items, evenly spaced across the whole list (first item included), in order.
 * Deterministic (the same input gives the same points) and never over the cap, unlike taking
 * the first rows (biased) or every k-th row with a rounded-down step (can return almost 2x max).
 */
export function evenSample<T>(items: readonly T[], max: number): T[] {
  const n = items.length;
  if (max <= 0) return [];
  if (n <= max) return items.slice();
  const out: T[] = new Array(max);
  for (let i = 0; i < max; i++) out[i] = items[Math.floor((i * n) / max)];
  return out;
}

/**
 * Orders two cells for a sortable table: numbers by value, other values as text with numbers
 * inside them in order ("item 2" before "item 10"); empty cells always last, in both directions.
 */
export function compareCells(a: unknown, b: unknown, desc = false): number {
  const ma = isMissing(a), mb = isMissing(b);
  if (ma || mb) return ma && mb ? 0 : ma ? 1 : -1;
  const na = typeof a === 'number' || typeof a === 'string' ? toNumber(a) : null;
  const nb = typeof b === 'number' || typeof b === 'string' ? toNumber(b) : null;
  const r = na !== null && nb !== null ? na - nb : String(a).localeCompare(String(b), undefined, { numeric: true });
  return desc ? -r : r;
}

export interface HistogramBin { from: number; to: number; count: number }

/** The binning rule, named where a histogram is shown. */
export const HISTOGRAM_RULE = 'NumPy "auto" bins (the larger of Sturges and Freedman–Diaconis)';

/**
 * Equal-width bins by NumPy's "auto" rule (more bins of Sturges' and Freedman–Diaconis'),
 * capped at maxBins and at the number of distinct values. Every value lands in a bin (the
 * largest one included); a column with a single value is one bin. Empty input: no bins.
 */
export function histogramBins(values: readonly number[], maxBins = 30): HistogramBin[] {
  const n = values.length;
  if (!n) return [];
  const sorted = sortedCopy(values);
  const lo = sorted[0], hi = sorted[n - 1];
  if (lo === hi) return [{ from: lo, to: hi, count: n }];
  const sturges = Math.ceil(Math.log2(n)) + 1;
  const iqr = (quantileSorted(sorted, 0.75) as number) - (quantileSorted(sorted, 0.25) as number);
  const fdWidth = 2 * iqr / Math.cbrt(n);
  const fd = fdWidth > 0 ? Math.ceil((hi - lo) / fdWidth) : 0;
  let distinct = 1;
  for (let i = 1; i < n && distinct <= maxBins; i++) if (sorted[i] !== sorted[i - 1]) distinct++;
  const k = Math.max(1, Math.min(maxBins, distinct, Math.max(sturges, fd)));
  const w = (hi - lo) / k;
  const bins: HistogramBin[] = Array.from({ length: k }, (_, i) => ({ from: lo + i * w, to: i === k - 1 ? hi : lo + (i + 1) * w, count: 0 }));
  for (let i = 0; i < n; i++) bins[Math.min(k - 1, Math.max(0, Math.floor((sorted[i] - lo) / w)))].count++;
  return bins;
}

/** Pearson r over the pairs (two passes, stable for large values); null under 3 pairs or without variation. */
export function pearsonOf(xs: readonly number[], ys: readonly number[]): number | null {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) return null;
  let mx = 0, my = 0;
  for (let i = 0; i < n; i++) { mx += xs[i]; my += ys[i]; }
  mx /= n; my /= n;
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < n; i++) { const a = xs[i] - mx, b = ys[i] - my; sxy += a * b; sxx += a * a; syy += b * b; }
  return sxx > 0 && syy > 0 ? Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy))) : null;
}
