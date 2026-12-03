/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// How a dashboard chart summarises rows: by category (bars, pies) or along an axis (lines, areas).
export type Agg = 'avg' | 'sum' | 'count' | 'median' | 'min' | 'max';
export const AGG_LABEL: Record<Agg, string> = { avg: 'Average', sum: 'Total', count: 'Count', median: 'Median', min: 'Smallest', max: 'Largest' };

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v)) ? Number(v) : null);
const blank = (v: unknown) => v === null || v === undefined || v === '';

export function summarise(xs: number[], agg: Agg, n = xs.length): number {
  if (agg === 'count') return n;
  if (!xs.length) return 0;
  if (agg === 'sum') return xs.reduce((a, b) => a + b, 0);
  if (agg === 'avg') return xs.reduce((a, b) => a + b, 0) / xs.length;
  if (agg === 'min') return xs.reduce((a, b) => (b < a ? b : a), xs[0]);
  if (agg === 'max') return xs.reduce((a, b) => (b > a ? b : a), xs[0]);
  const s = [...xs].sort((a, b) => a - b), m = s.length / 2;
  return s.length % 2 ? s[Math.floor(m)] : (s[m - 1] + s[m]) / 2;
}

/** One value per group (count ignores the value column). Missing values never pull a figure toward zero. */
export function byGroup(rows: Record<string, unknown>[], group: string, value: string | undefined, agg: Agg): { name: string; value: number; n: number }[] {
  const m = new Map<string, { xs: number[]; n: number }>();
  for (const r of rows) {
    const g = blank(r[group]) ? 'Unknown' : String(r[group]);
    const e = m.get(g) ?? { xs: [], n: 0 };
    e.n++;
    if (value) { const x = num(r[value]); if (x !== null) e.xs.push(x); }
    m.set(g, e);
  }
  return [...m.entries()].map(([name, e]) => ({ name, value: summarise(e.xs, agg, e.n), n: e.n }));
}

const timeOf = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'string' && /\d{4}-\d{2}-\d{2}|\d{1,2}\/\d{1,2}\/\d{2,4}/.test(v)) { const t = Date.parse(v); return Number.isFinite(t) ? t : null; }
  return null;
};

/** Points along an axis: rows sharing an x are combined, and x is put in order (dates, numbers, or text). */
export function alongAxis(rows: Record<string, unknown>[], x: string, ys: string[], agg: Agg): Record<string, string | number>[] {
  const m = new Map<string, { key: unknown; vals: Record<string, number[]>; n: number }>();
  for (const r of rows) {
    if (blank(r[x])) continue;
    const k = String(r[x]);
    const e = m.get(k) ?? { key: r[x], vals: Object.fromEntries(ys.map(y => [y, [] as number[]])), n: 0 };
    e.n++;
    for (const y of ys) { const v = num(r[y]); if (v !== null) e.vals[y].push(v); }
    m.set(k, e);
  }
  const entries = [...m.entries()];
  const times = entries.map(([, e]) => timeOf(e.key));
  const allTime = times.every(t => t !== null);
  const order = entries.map((e, i) => ({ e, t: times[i] })).sort((a, b) => (allTime ? (a.t as number) - (b.t as number) : String(a.e[0]).localeCompare(String(b.e[0]), undefined, { numeric: true })));
  return order.map(({ e: [label, e] }) => {
    const pt: Record<string, string | number> = { x: label.length > 10 && /T\d\d:/.test(label) ? label.slice(0, 10) : label };
    for (const y of ys) pt[y] = Math.round(summarise(e.vals[y], agg, e.n) * 100) / 100;
    return pt;
  });
}
