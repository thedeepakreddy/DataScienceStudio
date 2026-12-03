/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The tree as a flow, in Apple's style: rows enter on the left and split by the tree's real
// rules; each branch is as thick as the rows that really go that way. Every split is a capsule
// with its rule; each end shows how many rows arrive and what share of them left.
import React, { useMemo } from 'react';
import { motion } from 'motion/react';
import type { TreeNode } from './types';
import { SF, SF_ROUNDED, ink, sys } from './apple';

type P = { node: TreeNode; x: number; y: number; h: number; id: string; depth: number; parent?: P; side?: 'L' | 'R' };

export default function TreeFlow({ tree, positive = 'left', dark = true, height = 330, width = 1240 }: { tree: TreeNode; positive?: string; dark?: boolean; height?: number; width?: number }) {
  const c = ink(dark), pink = sys('pink', dark);
  const W = width, H = height, L = 4, R = 150, T = 30, B = 10;
  const total = tree.n ?? 1;
  const nodes = useMemo(() => {
    const out: P[] = [];
    const depth = (n?: TreeNode): number => (!n || n.leaf ? 0 : 1 + Math.max(depth(n.left), depth(n.right)));
    const D = Math.max(1, depth(tree));
    const usable = H - T - B - 8 * (2 ** D - 1) * 0.5;
    const walk = (n: TreeNode, top: number, d: number, id: string, parent?: P, side?: 'L' | 'R') => {
      const h = ((n.n ?? 0) / total) * usable;
      const p: P = { node: n, x: L + ((n.leaf ? D : d) / D) * (W - L - R), y: top + h / 2, h, id, depth: d, parent, side };
      out.push(p);
      if (n.left && n.right) {
        const gap = 8 * 0.5 ** d;
        const hl = ((n.left.n ?? 0) / total) * usable;
        walk(n.left, top - gap / 2, d + 1, id + 'L', p, 'L');
        walk(n.right, top + hl + gap / 2, d + 1, id + 'R', p, 'R');
      }
    };
    walk(tree, T + (H - T - B - usable) / 2, 0, 'n');
    return out;
  }, [tree, total, H]);

  // A ribbon from parent to child, as thick as the rows that flow along it.
  const ribbon = (p: P) => {
    const a = p.parent!, x0 = a.x + 2, x1 = p.x - 2, mx = (x0 + x1) / 2;
    const off = p.side === 'L' ? -a.h / 2 + p.h / 2 : a.h / 2 - p.h / 2;
    const y0 = a.y + off, y1 = p.y;
    return `M${x0},${y0 - p.h / 2} C${mx},${y0 - p.h / 2} ${mx},${y1 - p.h / 2} ${x1},${y1 - p.h / 2} L${x1},${y1 + p.h / 2} C${mx},${y1 + p.h / 2} ${mx},${y0 + p.h / 2} ${x0},${y0 + p.h / 2} Z`;
  };
  const share = (n: TreeNode) => (n.n && n.pos != null ? n.pos / n.n : 0);
  const numberOutcome = tree.pos == null && tree.mean != null;
  const fmtMean = (v?: number) => (v == null ? '—' : Math.abs(v) >= 100 ? Math.round(v).toLocaleString() : v.toFixed(2));
  // Leaf labels, nudged apart so none overlap.
  const leaves = nodes.filter(p => p.node.leaf).sort((a, b) => a.y - b.y);
  const labelY: Record<string, number> = {};
  let last = -Infinity;
  for (const p of leaves) { const y = Math.max(p.y, last + 30); labelY[p.id] = y; last = y; }
  const overflow = last - (H - B - 10);
  if (overflow > 0) for (const p of leaves) labelY[p.id] -= overflow;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block overflow-visible" style={{ fontFamily: SF }} role="img" aria-label="How rows flow through the model's decision tree">
      {nodes.filter(p => p.parent).map((p, i) => (
        <motion.path key={'r' + p.id} d={ribbon(p)} fill={share(p.node) >= 0.5 ? pink : c.gray} opacity={0.18 + 0.5 * Math.abs(share(p.node) - 0.5)}
          initial={{ opacity: 0 }} animate={{ opacity: 0.18 + 0.5 * Math.abs(share(p.node) - 0.5) }} transition={{ delay: 0.15 * p.depth + i * 0.02, duration: 0.5 }} />
      ))}
      {nodes.map(p => p.node.leaf ? (
        <motion.g key={p.id} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.5 + 0.1 * p.depth }}>
          <rect x={p.x - 3} y={p.y - p.h / 2} width={3} height={Math.max(2, p.h)} rx={1.5} fill={share(p.node) >= 0.5 ? pink : c.gray} />
          <path d={`M${p.x + 3},${p.y} C${p.x + 14},${p.y} ${p.x + 10},${labelY[p.id]} ${p.x + 22},${labelY[p.id]}`} fill="none" stroke={c.grid} />
          <text x={p.x + 28} y={labelY[p.id] - 1} fontSize={13} fontWeight={600} fill={share(p.node) >= 0.5 ? pink : c.label} style={{ fontFamily: SF_ROUNDED, fontVariantNumeric: 'tabular-nums' }}>{numberOutcome ? `average ${fmtMean(p.node.mean)}` : `${Math.round(share(p.node) * 100)} % ${positive}`}</text>
          <text x={p.x + 28} y={labelY[p.id] + 13} fontSize={11.5} fill={c.secondary} style={{ fontVariantNumeric: 'tabular-nums' }}>{p.node.n} rows</text>
        </motion.g>
      ) : (
        <motion.g key={p.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.12 * p.depth }}>
          <rect x={p.x - 1.5} y={p.y - p.h / 2} width={3} height={Math.max(2, p.h)} rx={1.5} fill={c.label} opacity={0.85} />
          {(() => { const t = p.node.rule ?? `${p.node.feature} < ${p.node.threshold}`, w = t.length * 6.4 + 20, cx = Math.max(L + w / 2, p.x); return (
            <g><rect x={cx - w / 2} y={p.y - p.h / 2 - 26} width={w} height={22} rx={11} fill={dark ? '#2C2C2E' : '#FFFFFF'} stroke={c.grid} />
              <text x={cx} y={p.y - p.h / 2 - 11} textAnchor="middle" fontSize={12} fontWeight={500} fill={c.label}>{t}</text></g>
          ); })()}
        </motion.g>
      ))}
    </svg>
  );
}
