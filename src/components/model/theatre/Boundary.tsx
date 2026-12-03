/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// Where the model draws the line, in Apple's chart language: the model's real predicted chance on
// the two columns that matter most (others held at typical values), as soft contour bands at
// 25 / 50 / 75 %, with real held-out rows on top: hollow grey for those who stayed, filled pink
// for those who left. The 50 % line is the decision line.
import React, { useMemo } from 'react';
import { motion } from 'motion/react';
import type { BoundaryFrame } from './types';
import { SF, ink, sys } from './apple';

/** Marching squares: line segments where the grid crosses `level`, in 0–1 coordinates. */
function isoline(grid: number[][], level: number): [number, number, number, number][] {
  const R = grid.length, C = grid[0].length, segs: [number, number, number, number][] = [];
  const lerp = (a: number, b: number) => (level - a) / (b - a || 1e-9);
  for (let r = 0; r < R - 1; r++) for (let c = 0; c < C - 1; c++) {
    const v = [grid[r][c], grid[r][c + 1], grid[r + 1][c + 1], grid[r + 1][c]];
    const pts: [number, number][] = [];
    const edge = (i: number, j: number, p: [number, number], q: [number, number]) => {
      if ((v[i] - level) * (v[j] - level) < 0) { const t = lerp(v[i], v[j]); pts.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); }
    };
    edge(0, 1, [c, r], [c + 1, r]); edge(1, 2, [c + 1, r], [c + 1, r + 1]); edge(2, 3, [c + 1, r + 1], [c, r + 1]); edge(3, 0, [c, r + 1], [c, r]);
    for (let k = 0; k + 1 < pts.length; k += 2) segs.push([pts[k][0] / (C - 1), pts[k][1] / (R - 1), pts[k + 1][0] / (C - 1), pts[k + 1][1] / (R - 1)]);
  }
  return segs;
}

export default function Boundary({ frame, xLabel, yLabel, xRange, yRange, dark = true, height = 230 }: {
  frame: BoundaryFrame; xLabel: string; yLabel: string; xRange: [string, string]; yRange: [string, string]; dark?: boolean; height?: number;
}) {
  const c = ink(dark), pink = sys('pink', dark), blue = sys('blue', dark);
  const W = 440, H = height, L = 6, R = 6, T = 6, B = 24;
  const pw = W - L - R, ph = H - T - B;
  const levels = useMemo(() => [0.25, 0.5, 0.75].map(l => ({ l, segs: isoline(frame.grid, l) })), [frame.grid]);
  // Soft bands: the chance itself, as a smooth image (blue for "stays", pink for "leaves").
  const img = useMemo(() => {
    const R2 = frame.grid.length, C2 = frame.grid[0].length, cv = document.createElement('canvas'); cv.width = C2; cv.height = R2;
    const g = cv.getContext('2d')!, d = g.createImageData(C2, R2);
    const A = blue.match(/\w\w/g)!.map(h => parseInt(h, 16)), P = pink.match(/\w\w/g)!.map(h => parseInt(h, 16));
    frame.grid.forEach((row, r) => row.forEach((p, k) => {
      const i = (r * C2 + k) * 4, w = p >= 0.5 ? P : A, strength = Math.abs(p - 0.5) * 2;
      d.data[i] = w[0]; d.data[i + 1] = w[1]; d.data[i + 2] = w[2]; d.data[i + 3] = Math.round((dark ? 70 : 52) * strength);
    }));
    g.putImageData(d, 0, 0); return cv.toDataURL();
  }, [frame.grid, blue, pink, dark]);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block" style={{ fontFamily: SF }} role="img" aria-label={`Predicted chance of leaving by ${xLabel} and ${yLabel}`}>
      <defs><clipPath id="bd-clip"><rect x={L} y={T} width={pw} height={ph} rx={10} /></clipPath></defs>
      <g clipPath="url(#bd-clip)">
        <rect x={L} y={T} width={pw} height={ph} fill={c.fill} opacity={0.5} />
        <motion.image href={img} x={L} y={T} width={pw} height={ph} preserveAspectRatio="none" style={{ imageRendering: 'auto' }}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8 }} />
        {levels.map(({ l, segs }) => (
          <motion.path key={l} d={segs.map(s => `M${L + s[0] * pw},${T + s[1] * ph}L${L + s[2] * pw},${T + s[3] * ph}`).join('')}
            stroke={l === 0.5 ? c.label : c.secondary} strokeWidth={l === 0.5 ? 1.6 : 0.8} strokeDasharray={l === 0.5 ? undefined : '2 3'} fill="none" strokeLinecap="round"
            initial={{ opacity: 0 }} animate={{ opacity: l === 0.5 ? 0.9 : 0.6 }} transition={{ delay: 0.5 }} />
        ))}
        {frame.points.map((p, i) => p.label
          ? <circle key={i} cx={L + p.x * pw} cy={T + (1 - p.y) * ph} r={2.6} fill={pink} />
          : <circle key={i} cx={L + p.x * pw} cy={T + (1 - p.y) * ph} r={2.4} fill="none" stroke={c.secondary} strokeWidth={1} />)}
      </g>
      <text x={L} y={H - 7} fontSize={10.5} fill={c.secondary}>{xRange[0]}</text>
      <text x={L + pw / 2} y={H - 7} textAnchor="middle" fontSize={10.5} fill={c.secondary}>{xLabel} →</text>
      <text x={L + pw} y={H - 7} textAnchor="end" fontSize={10.5} fill={c.secondary}>{xRange[1]}</text>
      <text x={L + 8} y={T + 16} fontSize={10.5} fill={c.secondary}>↑ {yLabel} · {yRange[1]}</text>
    </svg>
  );
}

export function BoundaryLegend({ dark = true }: { dark?: boolean }) {
  const c = ink(dark);
  return (
    <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px]" style={{ color: c.secondary }}>
      <span className="flex items-center gap-1.5"><i className="w-2 h-2 rounded-full" style={{ background: sys('pink', dark) }} /> Left</span>
      <span className="flex items-center gap-1.5"><i className="w-2 h-2 rounded-full" style={{ boxShadow: `inset 0 0 0 1px ${c.secondary}` }} /> Stayed</span>
      <span className="flex items-center gap-1.5"><i className="w-3.5 h-[1.5px]" style={{ background: c.label }} /> 50 % line</span>
    </span>
  );
}
