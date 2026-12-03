/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The learning curve, in Apple's chart language: the real error after every boosting round on
// the training rows (grey) and on rows the model hasn't seen (blue, with a soft area). A rule
// marks the round with the lowest validation error; after it, a quiet band notes where the
// model starts to memorise. The line draws itself in as rounds arrive.
import React from 'react';
import { motion } from 'motion/react';
import type { LossHistory } from './types';
import { SF, ink, niceTicks, smooth, sys } from './apple';

export default function LearningCurve({ loss, dark = true, height = 230 }: { loss: LossHistory; dark?: boolean; height?: number }) {
  const c = ink(dark), blue = sys('blue', dark), orange = sys('orange', dark);
  const W = 440, H = height, L = 6, R = 40, T = 30, B = 26;
  const n = loss.train.length;
  const vals = [...loss.train, ...loss.valid];
  const ticks = niceTicks(Math.min(...vals), Math.max(...vals), 4);
  const lo = Math.min(ticks[0], Math.min(...vals)), hi = Math.max(ticks[ticks.length - 1], Math.max(...vals));
  const X = (i: number) => L + (i / Math.max(1, n - 1)) * (W - L - R);
  const Y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  // Thin the points for drawing (every ~2 px), keeping the real values.
  const stepPts = (a: number[]) => a.map((v, i) => [X(i), Y(v)] as [number, number]).filter((_, i) => i % Math.max(1, Math.floor(n / 160)) === 0 || i === n - 1);
  const best = loss.valid.indexOf(Math.min(...loss.valid));
  const tr = smooth(stepPts(loss.train), 0.3), va = smooth(stepPts(loss.valid), 0.3);
  const area = `${va} L${X(n - 1)},${H - B} L${X(0)},${H - B} Z`;
  const stepAt = (i: number) => loss.steps?.[i] ?? i + 1;
  const lastStep = stepAt(n - 1);
  const xTicks = niceTicks(stepAt(0), lastStep, 4).filter(v => v >= stepAt(0) && v <= lastStep).map(v => ({ v, i: loss.steps ? loss.steps.reduce((bi, s, k) => (Math.abs(s - v) < Math.abs(loss.steps![bi] - v) ? k : bi), 0) : v - 1 }));
  const id = dark ? 'lc-d' : 'lc-l';
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block overflow-visible" style={{ fontFamily: SF }} role="img"
      aria-label={`Error for ${n} steps; lowest on unseen rows at ${stepAt(best)}`}>
      <defs>
        <linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={blue} stopOpacity={0.26} /><stop offset="1" stopColor={blue} stopOpacity={0} /></linearGradient>
      </defs>
      {/* Where it starts to memorise: after the best round. */}
      {best < n - 3 && (
        <g>
          <rect x={X(best)} y={T} width={X(n - 1) - X(best)} height={H - T - B} fill={orange} opacity={dark ? 0.08 : 0.07} />
          <text x={X(n - 1) - 6} y={T + 14} textAnchor="end" fontSize={11} fontWeight={500} fill={orange}>Memorising</text>
        </g>
      )}
      {ticks.map(v => (
        <g key={v}>
          <line x1={L} x2={W - R} y1={Y(v)} y2={Y(v)} stroke={c.grid} strokeDasharray="2 3" />
          <text x={W - R + 6} y={Y(v) + 4} fontSize={10.5} fill={c.secondary} style={{ fontVariantNumeric: 'tabular-nums' }}>{v.toFixed(2)}</text>
        </g>
      ))}
      {xTicks.map(t => <text key={t.v} x={X(t.i)} y={H - 7} textAnchor="middle" fontSize={10.5} fill={c.secondary}>{t.v}</text>)}
      <motion.path d={area} fill={`url(#${id})`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.8, duration: 0.6 }} />
      <motion.path d={tr} fill="none" stroke={c.gray} strokeWidth={2} strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.2, ease: [0.25, 0.1, 0.25, 1] }} />
      <motion.path d={va} fill="none" stroke={blue} strokeWidth={2.5} strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.2, ease: [0.25, 0.1, 0.25, 1] }} />
      {/* The best round: a rule, a point and a capsule. */}
      <motion.g initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 1.2 }}>
        <line x1={X(best)} x2={X(best)} y1={T - 4} y2={H - B} stroke={c.label} strokeOpacity={0.5} strokeWidth={1} />
        <circle cx={X(best)} cy={Y(loss.valid[best])} r={4.5} fill={blue} stroke={dark ? '#000' : '#fff'} strokeWidth={2} />
        {(() => { const t = `Best · ${(loss.unit ?? 'Round').toLowerCase()} ${stepAt(best)}`, w = t.length * 6.4 + 18, x = Math.max(L + w / 2, Math.min(W - R - w / 2, X(best))); return (
          <g><rect x={x - w / 2} y={T - 26} width={w} height={20} rx={10} fill={c.label} /><text x={x} y={T - 12} textAnchor="middle" fontSize={11.5} fontWeight={600} fill={dark ? '#000' : '#fff'}>{t}</text></g>
        ); })()}
      </motion.g>
      <text x={L} y={H - B - 6} fontSize={10.5} fill={c.secondary}>{loss.unit ?? 'Round'}</text>
    </svg>
  );
}

/** The legend under the curve. */
export function LearningLegend({ dark = true }: { dark?: boolean }) {
  const c = ink(dark);
  return (
    <span className="flex items-center gap-4 text-[12px]" style={{ color: c.secondary }}>
      <span className="flex items-center gap-1.5"><i className="w-3 h-[3px] rounded-full" style={{ background: c.gray }} /> Training rows</span>
      <span className="flex items-center gap-1.5"><i className="w-3 h-[3px] rounded-full" style={{ background: sys('blue', dark) }} /> Unseen rows</span>
    </span>
  );
}
