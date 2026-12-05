/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The race, in Apple's chart language. Left to right: cross-validation folds finished; up: score.
// Each algorithm's line is its running mean after every fold it has finished (real numbers),
// with each fold's own score as a small point. One series is in focus (the leader, or the one
// you tap); the others step back to grey. A standings list beside it shows the live order.
import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import type { Runner } from './types';
import { SERIES, SF, SF_ROUNDED, ink, niceTicks, smooth, sys } from './apple';

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const sd = (xs: number[]) => { const m = mean(xs); return xs.length > 1 ? Math.sqrt(mean(xs.map(v => (v - m) ** 2))) : 0; };

export default function Arena({ runners, previousOrder, metric = 'Accuracy', dark = true, height = 300 }: {
  runners: Runner[]; previousOrder?: string[]; metric?: string; dark?: boolean; height?: number;
}) {
  const c = ink(dark);
  const scores = runners.map(r => mean(r.folds));
  const order = [...runners.keys()].sort((a, b) => scores[b] - scores[a]);
  const [focus, setFocus] = useState<number | null>(null);
  const on = focus ?? order[0];
  // Draw lines in while the race runs; a finished race (a result, or a replay's end) shows at once.
  const drawIn = runners.some(r => r.folds.length < r.totalFolds);

  const W = 720, H = height, L = 8, R = 52, T = 14, B = 30;
  const folds = Math.max(...runners.map(r => r.totalFolds));
  const all = runners.flatMap(r => r.folds);
  const ticks = niceTicks(Math.min(...all) - 0.01, Math.max(...all) + 0.01, 4);
  const lo = Math.min(ticks[0], Math.min(...all) - 0.005), hi = Math.max(ticks[ticks.length - 1], Math.max(...all) + 0.005);
  const X = (f: number) => L + ((f - 1) / (folds - 1)) * (W - L - R);
  const Y = (s: number) => T + (1 - (s - lo) / (hi - lo)) * (H - T - B);

  const lines = useMemo(() => runners.map(r => {
    const pts = r.folds.map((_, k) => [X(k + 1), Y(mean(r.folds.slice(0, k + 1)))] as [number, number]);
    return { d: smooth(pts), pts, area: pts.length > 1 ? `${smooth(pts)} L${pts[pts.length - 1][0]},${H - B} L${pts[0][0]},${H - B} Z` : '' };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [runners, lo, hi, H]);

  const colour = (i: number) => sys(SERIES[i % SERIES.length], dark);
  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-6 lg:gap-8" style={{ fontFamily: SF }}>
      <figure className="min-w-0 m-0">
        <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block overflow-visible" role="img" aria-label={`${metric} after each fold, per algorithm`}>
          <defs>
            {runners.map((_, i) => (
              <linearGradient key={i} id={`ar-area-${i}`} x1="0" x2="0" y1="0" y2="1">
                <stop offset="0" stopColor={colour(i)} stopOpacity={0.2} /><stop offset="0.45" stopColor={colour(i)} stopOpacity={0} />
              </linearGradient>
            ))}
          </defs>
          {/* The grid: dashed, quiet; values on the trailing side, like Swift Charts. */}
          {ticks.map(v => (
            <g key={v}>
              <line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} stroke={c.grid} strokeDasharray="2 3" />
              <text x={W - R + 8} y={Y(v) + 4} fontSize={11} fill={c.secondary} style={{ fontVariantNumeric: 'tabular-nums' }}>{v.toFixed(2)}</text>
            </g>
          ))}
          {Array.from({ length: folds }, (_, k) => (
            <text key={k} x={X(k + 1)} y={H - 8} textAnchor="middle" fontSize={11} fill={c.secondary}>Fold {k + 1}</text>
          ))}
          {/* Others first (grey), the one in focus last, in colour with its area. */}
          {[...order].reverse().sort((a, b) => (a === on ? 1 : b === on ? -1 : 0)).map(i => {
            const r = runners[i], ln = lines[i], focused = i === on, col = focused ? colour(i) : c.gray;
            const [hx, hy] = ln.pts[ln.pts.length - 1];
            return (
              <g key={r.name} opacity={focused ? 1 : 0.45} style={{ transition: 'opacity .3s' }}>
                {focused && ln.area && <motion.path d={ln.area} fill={`url(#ar-area-${i})`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.6, delay: 0.5 }} />}
                <motion.path d={ln.d} fill="none" stroke={col} strokeWidth={focused ? 3 : 2} strokeLinecap="round" strokeLinejoin="round"
                  initial={drawIn ? { pathLength: 0 } : false} animate={{ pathLength: 1 }} transition={{ duration: 0.9, ease: [0.25, 0.1, 0.25, 1] }} />
                {r.folds.map((s, k) => <circle key={k} cx={X(k + 1)} cy={Y(s)} r={focused ? 2.6 : 2} fill={col} opacity={0.5} />)}
                <motion.circle cx={hx} cy={hy} r={focused ? 5 : 3.5} fill={col} stroke={dark ? '#000' : '#fff'} strokeWidth={2}
                  initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 400, damping: 22, delay: 0.85 }} style={{ transformOrigin: `${hx}px ${hy}px` }} />
              </g>
            );
          })}
          {/* The value of the series in focus, in a capsule above its latest point (Swift Charts' annotation). */}
          {(() => {
            const [hx, hy] = lines[on].pts[lines[on].pts.length - 1];
            const txt = scores[on].toFixed(3), w = txt.length * 7.6 + 18, x = Math.min(W - R - w / 2, Math.max(L + w / 2, hx));
            return (
              <motion.g key={on} initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.9 }}>
                <rect x={x - w / 2} y={hy - 34} width={w} height={22} rx={11} fill={colour(on)} />
                <text x={x} y={hy - 19} textAnchor="middle" fontSize={12.5} fontWeight={600} fill="#fff" style={{ fontVariantNumeric: 'tabular-nums' }}>{txt}</text>
              </motion.g>
            );
          })()}
        </svg>
        <figcaption className="mt-2 text-[12px]" style={{ color: c.secondary }}>{metric} so far: the mean of the folds each algorithm has finished. Points are single folds.</figcaption>
      </figure>

      {/* Standings, as an Apple inset-grouped list. Tap a row to put that algorithm in focus. */}
      {/* On wide screens the list is no taller than the chart beside it and scrolls inside. */}
      <div className="relative min-w-0">
      <ol className="lg:absolute lg:inset-x-0 lg:top-0 lg:max-h-full overflow-y-auto overscroll-contain rounded-[14px]" style={{ background: dark ? 'rgba(118,118,128,0.18)' : '#fff', scrollbarWidth: 'thin', scrollbarColor: `${c.gray} transparent` }} aria-label="Standings">
        {order.map((i, k) => {
          const r = runners[i], before = previousOrder?.indexOf(r.name) ?? -1, moved = before >= 0 ? before - k : 0, finished = r.folds.length >= r.totalFolds;
          return (
            <motion.li key={r.name} layout="position" transition={{ type: 'spring', stiffness: 380, damping: 34 }}>
              <button type="button" onClick={() => setFocus(i === on && focus !== null ? null : i)} className="w-full flex items-center gap-3 pl-4 text-left"
                style={{ background: i === on ? (dark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.03)') : 'transparent' }}>
                <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: i === on ? colour(i) : c.gray }} />
                <span className="flex-1 min-w-0 flex items-center gap-3 py-3 pr-4" style={{ boxShadow: k < order.length - 1 ? `inset 0 -0.5px 0 ${c.grid}` : undefined }}>
                  <span className="flex-1 min-w-0">
                    <span className="block text-[15px] leading-snug break-words" style={{ color: c.label }}>{r.name}</span>
                    <span className="block text-[12px]" style={{ color: c.secondary }}>
                      {finished ? 'Finished' : `Fold ${r.folds.length} of ${r.totalFolds}`}{r.folds.length > 1 ? ` · ±${sd(r.folds).toFixed(3)}` : ''}
                      {moved > 0 ? ` · up ${moved}` : moved < 0 ? ` · down ${-moved}` : ''}
                    </span>
                  </span>
                  <span className="text-[17px] font-semibold tabular-nums" style={{ color: c.label, fontFamily: SF_ROUNDED }}>{scores[i].toFixed(3)}</span>
                </span>
              </button>
            </motion.li>
          );
        })}
      </ol>
      </div>
    </div>
  );
}
