/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// What it relies on, in Apple's chart language: permutation importance per column (how much
// accuracy drops when that column is shuffled), as rounded bars, with a thin line for the range
// across the folds. Real numbers, largest first.
import React from 'react';
import { motion } from 'motion/react';
import type { FeatureWeight } from './types';
import { SF, ink, sys } from './apple';

export default function ImportanceChart({ features, dark = false }: { features: (FeatureWeight & { lo?: number; hi?: number })[]; dark?: boolean }) {
  const c = ink(dark), blue = sys('blue', dark);
  const max = Math.max(...features.map(f => Math.max(f.importance, f.hi ?? 0)), 0.001);
  return (
    <ul className="space-y-3.5" style={{ fontFamily: SF }} aria-label="Accuracy lost when each column is shuffled">
      {features.map((f, i) => {
        const w = Math.max(0, f.importance) / max, lo = Math.max(0, f.lo ?? f.importance) / max, hi = Math.max(0, f.hi ?? f.importance) / max;
        return (
          <li key={f.name} className="grid grid-cols-[130px_1fr_56px] sm:grid-cols-[150px_1fr_60px] items-center gap-3">
            <span className="text-[14px] truncate" style={{ color: c.label }}>{f.name}</span>
            <span className="relative h-[18px]">
              <span className="absolute inset-y-0 left-0 right-0 rounded-[6px]" style={{ background: c.fill, opacity: 0.6 }} />
              <motion.span className="absolute inset-y-0 left-0 rounded-[6px]" style={{ background: i === 0 ? blue : c.gray, opacity: i === 0 ? 1 : 0.55 }}
                initial={{ width: 0 }} animate={{ width: `${w * 100}%` }} transition={{ type: 'spring', stiffness: 120, damping: 20, delay: i * 0.06 }} />
              {/* The range across the folds. */}
              {hi > lo && <span className="absolute top-1/2 h-px" style={{ left: `${lo * 100}%`, width: `${(hi - lo) * 100}%`, background: c.label, opacity: 0.55 }} />}
            </span>
            <span className="text-[13px] text-right tabular-nums" style={{ color: c.secondary }}>{f.importance > 0 ? `−${(f.importance * 100).toFixed(1)}` : '0.0'} pt</span>
          </li>
        );
      })}
    </ul>
  );
}
