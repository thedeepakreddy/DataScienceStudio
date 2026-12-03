/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// Statistics results in Apple's chart language: an estimate with its confidence range against the
// line of "no difference", and each group's average with the range it is likely in. Every value is
// the engine's (the group ranges use the engine's mean, spread and count: mean ± 1.96·sd/√n).
import React, { useLayoutEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { useDark } from '../import/studioGlass';
import { SF, ink, niceTicks, sys } from '../model/theatre/apple';

/** The real width of the chart's box, so text and marks keep their size on any screen. */
export function useWidth(initial = 640): [React.RefObject<HTMLElement | null>, number] {
  const ref = useRef<HTMLElement | null>(null);
  const [w, setW] = useState(initial);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.max(280, Math.round(e.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, w];
}

const fmt = (v: number) => (Math.abs(v) >= 1000 ? v.toLocaleString(undefined, { maximumFractionDigits: 0 }) : Math.abs(v) >= 10 ? v.toFixed(1) : Math.abs(v) >= 1 ? v.toFixed(2) : v.toFixed(3));

/** One estimate (a difference, a correlation…) with its confidence interval and the "no effect" line. */
export function EstimateChart({ name, value, lo, hi, level, zero = 0, significant, unitLabel }: {
  name: string; value: number; lo: number; hi: number; level: number; zero?: number; significant: boolean; unitLabel?: string;
}) {
  const dark = useDark(), c = ink(dark), col = significant ? sys('blue', dark) : c.gray;
  const [ref, W] = useWidth();
  const H = 112, L = 16, R = 16, mid = 52;
  const span = Math.max(Math.abs(lo - zero), Math.abs(hi - zero), Math.abs(value - zero)) * 1.25 || 1;
  const ticks = niceTicks(zero - span, zero + span, W < 480 ? 3 : 5);
  const a = Math.min(ticks[0], zero - span), b = Math.max(ticks[ticks.length - 1], zero + span);
  const X = (v: number) => L + ((v - a) / (b - a)) * (W - L - R);
  const crosses = lo <= zero && hi >= zero;
  return (
    <figure ref={ref as React.RefObject<HTMLElement>} className="m-0" style={{ fontFamily: SF }}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block overflow-visible" role="img"
        aria-label={`${name}: ${fmt(value)}, ${Math.round(level * 100)} % range ${fmt(lo)} to ${fmt(hi)}`}>
        {ticks.map(t => (
          <g key={t}>
            <line x1={X(t)} x2={X(t)} y1={18} y2={H - 26} stroke={c.grid} strokeDasharray="2 3" />
            <text x={X(t)} y={H - 8} textAnchor="middle" fontSize={11} fill={c.secondary} style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt(t)}</text>
          </g>
        ))}
        {/* No difference */}
        <line x1={X(zero)} x2={X(zero)} y1={10} y2={H - 26} stroke={c.label} strokeOpacity={0.55} />
        <text x={X(zero) + 6} y={20} fontSize={11} fontWeight={500} fill={c.secondary}>No {unitLabel ?? 'difference'}</text>
        {/* The likely range, as a capsule, then the estimate */}
        <motion.rect y={mid - 7} height={14} rx={7} fill={col} fillOpacity={0.22}
          initial={{ x: X(value), width: 0 }} animate={{ x: X(lo), width: Math.max(2, X(hi) - X(lo)) }} transition={{ duration: 0.7, ease: [0.25, 0.1, 0.25, 1] }} />
        <motion.circle cx={X(value)} cy={mid} r={7} fill={col} stroke={dark ? '#000' : '#fff'} strokeWidth={2.5}
          initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 400, damping: 22, delay: 0.4 }} style={{ transformOrigin: `${X(value)}px ${mid}px` }} />
        {(() => {
          const t = fmt(value), w = t.length * 7.6 + 18, x = Math.max(L + w / 2, Math.min(W - R - w / 2, X(value)));
          return <g><rect x={x - w / 2} y={mid - 38} width={w} height={22} rx={11} fill={col} /><text x={x} y={mid - 23} textAnchor="middle" fontSize={12.5} fontWeight={600} fill="#fff" style={{ fontVariantNumeric: 'tabular-nums' }}>{t}</text></g>;
        })()}
      </svg>
      <figcaption className="mt-1 text-[13px]" style={{ color: c.secondary }}>
        {name}. The band is the {Math.round(level * 100)} % confidence interval, {fmt(lo)} to {fmt(hi)}: {crosses ? `it includes no ${unitLabel ?? 'difference'}, so chance can't be ruled out.` : `it stays clear of no ${unitLabel ?? 'difference'}.`}
      </figcaption>
    </figure>
  );
}

/** Each group's average, with the 95 % range the true average is likely in. */
export function GroupMeans({ groups, valueName }: { groups: { name: string; n: number; mean: number | null; sd: number | null }[]; valueName: string }) {
  const dark = useDark(), c = ink(dark);
  const [ref, W] = useWidth();
  const rows = groups.filter(g => g.mean != null).map(g => {
    const half = g.sd != null && g.n > 1 ? 1.96 * g.sd / Math.sqrt(g.n) : 0;
    return { ...g, mean: g.mean as number, lo: (g.mean as number) - half, hi: (g.mean as number) + half };
  });
  const all = rows.flatMap(r => [r.lo, r.hi]);
  const ticks = rows.length ? niceTicks(Math.min(...all), Math.max(...all), W < 480 ? 3 : 4) : [0, 1];
  const a = Math.min(ticks[0], ...all), b = Math.max(ticks[ticks.length - 1], ...all);
  const row = 44, T = 6, B = 26, L = W < 480 ? 110 : 170, R = 64, H = T + rows.length * row + B;
  const X = (v: number) => L + ((v - a) / (b - a || 1)) * (W - L - R);
  const top = rows.length ? rows.reduce((m, r, i) => (r.mean > rows[m].mean ? i : m), 0) : -1;
  return (
    <figure ref={ref as React.RefObject<HTMLElement>} className="m-0" hidden={!rows.length} style={{ fontFamily: SF }}>
      <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="block overflow-visible" role="img" aria-label={`Average ${valueName} per group`}>
        {ticks.map(t => (
          <g key={t}>
            <line x1={X(t)} x2={X(t)} y1={T} y2={H - B} stroke={c.grid} strokeDasharray="2 3" />
            <text x={X(t)} y={H - 8} textAnchor="middle" fontSize={11} fill={c.secondary} style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt(t)}</text>
          </g>
        ))}
        {rows.map((r, i) => {
          const y = T + i * row + row / 2, col = i === top ? sys('blue', dark) : c.gray;
          return (
            <g key={r.name}>
              <text x={0} y={y - 2} fontSize={13} fill={c.label}>{r.name.length > (W < 480 ? 12 : 20) ? `${r.name.slice(0, W < 480 ? 11 : 19)}…` : r.name}</text>
              <text x={0} y={y + 13} fontSize={11} fill={c.secondary}>{r.n.toLocaleString()} rows</text>
              <motion.line y1={y} y2={y} stroke={col} strokeWidth={4} strokeLinecap="round" strokeOpacity={0.35}
                initial={{ x1: X(r.mean), x2: X(r.mean) }} animate={{ x1: X(r.lo), x2: X(r.hi) }} transition={{ duration: 0.6, delay: i * 0.05 }} />
              <circle cx={X(r.mean)} cy={y} r={5.5} fill={col} stroke={dark ? '#000' : '#fff'} strokeWidth={2} />
              <text x={X(r.hi) + 8} y={y + 4} fontSize={12} fontWeight={600} fill={c.label} style={{ fontVariantNumeric: 'tabular-nums' }}>{fmt(r.mean)}</text>
            </g>
          );
        })}
      </svg>
      <figcaption className="mt-1 text-[13px]" style={{ color: c.secondary }}>Average {valueName} per group. The bar is the 95 % range the true average is likely in.</figcaption>
    </figure>
  );
}

/** For two category columns: each row group's split across the other column, as 100 % bars (from the real counts). */
export function ShareBars({ rows, columns, counts, rowName, columnName }: { rows: string[]; columns: string[]; counts: number[][]; rowName: string; columnName: string }) {
  const dark = useDark(), c = ink(dark);
  const colours = ['blue', 'orange', 'green', 'purple', 'pink', 'teal', 'indigo'] as const;
  const col = (j: number) => (j < colours.length ? sys(colours[j], dark) : c.gray);
  return (
    <figure className="m-0 space-y-3" style={{ fontFamily: SF }}>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-[12px]" style={{ color: c.secondary }}>
        {columns.map((name, j) => <span key={name} className="flex items-center gap-1.5"><i className="w-2.5 h-2.5 rounded-full" style={{ background: col(j) }} />{columnName} {name}</span>)}
      </div>
      {rows.map((r, i) => {
        const total = counts[i].reduce((a, b) => a + b, 0) || 1;
        return (
          <div key={r} className="grid grid-cols-[minmax(90px,170px)_1fr] items-center gap-3">
            <div className="min-w-0"><p className="text-[13px] truncate" style={{ color: c.label }}>{r}</p><p className="text-[11px]" style={{ color: c.secondary }}>{total.toLocaleString()} rows</p></div>
            <div className="flex h-7 rounded-full overflow-hidden" role="img" aria-label={`${rowName} ${r}: ${columns.map((n, j) => `${n} ${Math.round((counts[i][j] / total) * 100)} %`).join(', ')}`}>
              {counts[i].map((n, j) => n > 0 && (
                <motion.div key={j} className="h-full flex items-center justify-center text-[12px] font-semibold text-white overflow-hidden" style={{ background: col(j) }}
                  initial={{ width: 0 }} animate={{ width: `${(n / total) * 100}%` }} transition={{ duration: 0.6, delay: i * 0.05 }}>
                  {n / total >= 0.12 ? `${Math.round((n / total) * 100)} %` : ''}
                </motion.div>
              ))}
            </div>
          </div>
        );
      })}
      <figcaption className="text-[13px]" style={{ color: c.secondary }}>How each {rowName} splits by {columnName}. If the columns weren't linked, the bars would look alike.</figcaption>
    </figure>
  );
}

/** Each column's effect with its confidence range against zero. Each row has its own scale (columns are in different units). */
export function EffectRows({ terms, noEffect = 0, unitNote }: { terms: { name: string; value: number; lo: number; hi: number; significant: boolean; label: string }[]; noEffect?: number; unitNote: string }) {
  const dark = useDark(), c = ink(dark);
  return (
    <figure className="m-0" style={{ fontFamily: SF }}>
      <ul className="space-y-2.5">
        {terms.map((t, i) => {
          const span = Math.max(Math.abs(t.lo - noEffect), Math.abs(t.hi - noEffect), 1e-12) * 1.15;
          const P = (v: number) => 50 + ((v - noEffect) / span) * 50;
          const col = t.significant ? sys('blue', dark) : c.gray;
          return (
            <li key={t.name} className="grid grid-cols-[minmax(100px,190px)_1fr_auto] items-center gap-3">
              <span className="text-[14px] truncate" style={{ color: c.label }} title={t.name}>{t.name}</span>
              <span className="relative h-6" aria-label={`${t.name}: ${t.label}, range ${fmt(t.lo)} to ${fmt(t.hi)}`} role="img">
                <span className="absolute inset-y-0 left-1/2 w-px" style={{ background: c.label, opacity: 0.4 }} />
                <motion.span className="absolute top-1/2 -translate-y-1/2 h-2.5 rounded-full" style={{ background: col, opacity: 0.3 }}
                  initial={{ left: `${P(t.value)}%`, width: 0 }} animate={{ left: `${P(t.lo)}%`, width: `${P(t.hi) - P(t.lo)}%` }} transition={{ duration: 0.6, delay: i * 0.04 }} />
                <span className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full" style={{ left: `${P(t.value)}%`, background: col, boxShadow: `0 0 0 2px ${dark ? '#1c1c1e' : '#fff'}` }} />
              </span>
              <span className="text-[14px] font-semibold tabular-nums text-right min-w-[64px]" style={{ color: t.significant ? c.label : c.secondary }}>{t.label}</span>
            </li>
          );
        })}
      </ul>
      <figcaption className="mt-3 text-[13px]" style={{ color: c.secondary }}>{unitNote} The line is no effect; the band is the confidence interval. Blue: clear of no effect. Each row has its own scale.</figcaption>
    </figure>
  );
}
