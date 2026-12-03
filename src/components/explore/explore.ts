/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The numbers behind Explore's Discover view, computed from the rows themselves (no AI, no guesses):
// distributions, correlations on rows where both values exist, group averages and what stands out.
import type { Dataset } from '../../types';
import { isIdentifierColumn } from '../../utils/csvParser';

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
const isEmpty = (v: unknown) => v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v));

/** The numeric values of a column (blanks and text left out). */
export function values(d: Dataset, col: string): number[] {
  const out: number[] = [];
  for (const r of d.rows) { const x = num(r[col]); if (x !== null) out.push(x); }
  return out;
}

export function quantile(sorted: number[], q: number): number {
  if (!sorted.length) return NaN;
  const pos = (sorted.length - 1) * q, lo = Math.floor(pos), hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export interface Distribution {
  n: number; min: number; max: number; mean: number; median: number; sd: number; q1: number; q3: number;
  /** Sample skewness (0 = symmetric, > 1 strongly right-skewed). */
  skew: number;
  bins: { from: number; to: number; count: number }[];
  outliers: number; low: number; high: number;
}

/** Summary, histogram and IQR outliers of a number column. */
export function distribution(xs: number[], maxBins = 24): Distribution | null {
  if (xs.length < 2) return null;
  const s = [...xs].sort((a, b) => a - b);
  const n = s.length, mean = s.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(s.reduce((a, b) => a + (b - mean) ** 2, 0) / (n - 1));
  const m3 = s.reduce((a, b) => a + (b - mean) ** 3, 0) / n;
  const skew = sd > 0 ? m3 / Math.pow(s.reduce((a, b) => a + (b - mean) ** 2, 0) / n, 1.5) : 0;
  const q1 = quantile(s, 0.25), q3 = quantile(s, 0.75), iqr = q3 - q1;
  const low = q1 - 1.5 * iqr, high = q3 + 1.5 * iqr;
  const min = s[0], max = s[n - 1];
  const distinct = new Set(s).size;
  const k = Math.max(1, Math.min(maxBins, distinct, Math.ceil(Math.sqrt(n)) + 2));
  const w = (max - min) / k || 1;
  const bins = Array.from({ length: k }, (_, i) => ({ from: min + i * w, to: min + (i + 1) * w, count: 0 }));
  for (const x of s) bins[Math.min(k - 1, Math.floor((x - min) / w))].count++;
  const outliers = iqr > 0 ? s.filter(x => x < low || x > high).length : 0;
  return { n, min, max, mean, median: quantile(s, 0.5), sd, q1, q3, skew, bins, outliers, low, high };
}

/** Pearson correlation on the rows where both columns have a number. */
export function pearson(d: Dataset, a: string, b: string): { r: number; n: number } {
  let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0;
  for (const row of d.rows) {
    const x = num(row[a]), y = num(row[b]);
    if (x === null || y === null) continue;
    n++; sa += x; sb += y; saa += x * x; sbb += y * y; sab += x * y;
  }
  const cov = sab - (sa * sb) / n, va = saa - (sa * sa) / n, vb = sbb - (sb * sb) / n;
  return { r: n > 2 && va > 0 && vb > 0 ? cov / Math.sqrt(va * vb) : 0, n };
}

/** Number columns worth relating (not IDs). */
export function numberColumns(d: Dataset): string[] {
  return d.columns.filter(c => c.type === 'numeric' && !isIdentifierColumn(c, d.rowCount) && c.distinctCount > 1).map(c => c.name);
}

/** Every pair's correlation, strongest first. */
export function correlations(d: Dataset, cols = numberColumns(d).slice(0, 16)): { a: string; b: string; r: number; n: number }[] {
  const out: { a: string; b: string; r: number; n: number }[] = [];
  for (let i = 0; i < cols.length; i++) for (let j = i + 1; j < cols.length; j++) out.push({ a: cols[i], b: cols[j], ...pearson(d, cols[i], cols[j]) });
  return out.sort((x, y) => Math.abs(y.r) - Math.abs(x.r));
}

/** Least-squares line through the pair (y = slope·x + intercept). */
export function trend(d: Dataset, a: string, b: string): { slope: number; intercept: number } | null {
  let n = 0, sx = 0, sy = 0, sxx = 0, sxy = 0;
  for (const row of d.rows) { const x = num(row[a]), y = num(row[b]); if (x === null || y === null) continue; n++; sx += x; sy += y; sxx += x * x; sxy += x * y; }
  const den = n * sxx - sx * sx;
  if (n < 3 || den === 0) return null;
  const slope = (n * sxy - sx * sy) / den;
  return { slope, intercept: (sy - slope * sx) / n };
}

/** Up to `max` evenly spaced points of a pair, for a scatter plot. */
export function points(d: Dataset, a: string, b: string, max = 400): { x: number; y: number }[] {
  const all: { x: number; y: number }[] = [];
  for (const row of d.rows) { const x = num(row[a]), y = num(row[b]); if (x !== null && y !== null) all.push({ x, y }); }
  if (all.length <= max) return all;
  const step = all.length / max;
  return Array.from({ length: max }, (_, i) => all[Math.floor(i * step)]);
}

/** How often each value of a column appears, commonest first. */
export function frequencies(d: Dataset, col: string): { value: string; count: number }[] {
  const m = new Map<string, number>();
  for (const r of d.rows) { const v = r[col]; if (isEmpty(v)) continue; const k = String(v); m.set(k, (m.get(k) ?? 0) + 1); }
  return [...m.entries()].map(([value, count]) => ({ value, count })).sort((a, b) => b.count - a.count);
}

/** The average of a number column in each group of another column. */
export function groupMeans(d: Dataset, group: string, value: string, maxGroups = 12): { group: string; mean: number; n: number }[] {
  const m = new Map<string, { s: number; n: number }>();
  for (const r of d.rows) {
    const g = r[group], x = num(r[value]);
    if (isEmpty(g) || x === null) continue;
    const k = String(g), e = m.get(k) ?? { s: 0, n: 0 };
    e.s += x; e.n++; m.set(k, e);
  }
  return [...m.entries()].map(([g, e]) => ({ group: g, mean: e.s / e.n, n: e.n })).sort((a, b) => b.n - a.n).slice(0, maxGroups);
}

export type Finding =
  | { kind: 'pair'; title: string; detail: string; a: string; b: string; r: number }
  | { kind: 'skew' | 'outliers'; title: string; detail: string; column: string }
  | { kind: 'dominant'; title: string; detail: string; column: string; share: number }
  | { kind: 'gaps'; title: string; detail: string; column: string; share: number };

const strength = (r: number) => (Math.abs(r) >= 0.7 ? 'strongly' : Math.abs(r) >= 0.4 ? 'clearly' : 'slightly');

/** What stands out in the data, from the computed numbers. */
export function findings(d: Dataset): Finding[] {
  const out: Finding[] = [];
  const pairs = correlations(d);
  const top = pairs[0];
  if (top && Math.abs(top.r) >= 0.3) out.push({ kind: 'pair', title: `${top.a} and ${top.b} move together`, detail: `They rise ${top.r > 0 ? 'together' : 'and fall in opposite directions'} ${strength(top.r)} (r = ${top.r.toFixed(2)}, ${top.n.toLocaleString()} rows).`, a: top.a, b: top.b, r: top.r });
  const dists = numberColumns(d).filter(c => (d.columns.find(x => x.name === c)?.distinctCount ?? 0) > 5).map(c => ({ c, dist: distribution(values(d, c)) })).filter(x => x.dist) as { c: string; dist: Distribution }[];
  const skewed = [...dists].sort((x, y) => Math.abs(y.dist.skew) - Math.abs(x.dist.skew))[0];
  if (skewed && Math.abs(skewed.dist.skew) >= 0.8) out.push({ kind: 'skew', title: `${skewed.c} is lopsided`, detail: `Most values sit ${skewed.dist.skew > 0 ? 'low, with a long tail of high ones' : 'high, with a tail of low ones'}: the average (${fmt(skewed.dist.mean)}) is ${skewed.dist.skew > 0 ? 'above' : 'below'} the median (${fmt(skewed.dist.median)}).`, column: skewed.c });
  const most = [...dists].sort((x, y) => y.dist.outliers - x.dist.outliers)[0];
  if (most && most.dist.outliers > 0) out.push({ kind: 'outliers', title: `${most.dist.outliers.toLocaleString()} unusual ${most.dist.outliers === 1 ? 'value' : 'values'} in ${most.c}`, detail: `${most.dist.low <= most.dist.min ? `Above ${fmt(most.dist.high)}` : most.dist.high >= most.dist.max ? `Below ${fmt(most.dist.low)}` : `Outside ${fmt(most.dist.low)} to ${fmt(most.dist.high)}`}: further from the middle half than 1.5 times its width.`, column: most.c });
  const cats = d.columns.filter(c => c.type !== 'numeric' && c.type !== 'datetime' && !isIdentifierColumn(c, d.rowCount) && c.distinctCount >= 2);
  const dom = cats.map(c => { const f = frequencies(d, c.name); const total = f.reduce((a, b) => a + b.count, 0); return { c: c.name, top: f[0], share: total ? f[0].count / total : 0 }; }).sort((x, y) => y.share - x.share)[0];
  if (dom && dom.share >= 0.6) out.push({ kind: 'dominant', title: `“${dom.top.value}” dominates ${dom.c}`, detail: `${Math.round(dom.share * 100)} % of rows have it, so the other values are rare.`, column: dom.c, share: dom.share });
  const gap = [...d.columns].sort((x, y) => y.missingCount - x.missingCount)[0];
  if (gap && gap.missingCount > 0) out.push({ kind: 'gaps', title: `${gap.name} has gaps`, detail: `${gap.missingCount.toLocaleString()} of ${d.rows.length.toLocaleString()} rows are empty (${((gap.missingCount / Math.max(1, d.rows.length)) * 100).toFixed(1)} %).`, column: gap.name, share: gap.missingCount / Math.max(1, d.rows.length) });
  return out;
}

export function fmt(v: number): string {
  if (!Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  return a >= 10000 ? v.toLocaleString(undefined, { maximumFractionDigits: 0 }) : a >= 100 ? v.toFixed(0) : a >= 10 ? v.toFixed(1) : a >= 1 ? v.toFixed(2) : v.toPrecision(2);
}

const toTime = (v: unknown): number | null => {
  if (v instanceof Date) return Number.isFinite(v.getTime()) ? v.getTime() : null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim()) { const t = Date.parse(v); return Number.isFinite(t) ? t : null; }
  return null;
};

/** Rows per day, month or year (whichever gives a readable number of bars), with an optional average of a number column. */
export function timeline(d: Dataset, col: string, value?: string): { unit: 'day' | 'month' | 'year'; first: number; last: number; buckets: { label: string; count: number; mean: number | null }[] } | null {
  const pts: { t: number; v: number | null }[] = [];
  for (const r of d.rows) { const t = toTime(r[col]); if (t !== null) pts.push({ t, v: value ? num(r[value]) : null }); }
  if (pts.length < 2) return null;
  let first = Infinity, last = -Infinity;
  for (const p of pts) { if (p.t < first) first = p.t; if (p.t > last) last = p.t; }
  const days = (last - first) / 86_400_000;
  const unit = days <= 92 ? 'day' : days <= 365 * 6 ? 'month' : 'year';
  const key = (t: number) => { const x = new Date(t); return unit === 'day' ? x.toISOString().slice(0, 10) : unit === 'month' ? x.toISOString().slice(0, 7) : String(x.getUTCFullYear()); };
  const m = new Map<string, { count: number; s: number; n: number }>();
  for (const p of pts) { const k = key(p.t), e = m.get(k) ?? { count: 0, s: 0, n: 0 }; e.count++; if (p.v !== null) { e.s += p.v; e.n++; } m.set(k, e); }
  const buckets = [...m.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([label, e]) => ({ label, count: e.count, mean: e.n ? e.s / e.n : null }));
  return { unit, first, last, buckets };
}
