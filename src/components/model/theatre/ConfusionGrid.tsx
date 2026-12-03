/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// How it did on rows it never saw, in Apple's style: a 2 × 2 grid (what really happened ×
// what the model said), each cell filled with one small rounded square per row, counted in
// large rounded numbers. Right answers in colour, mistakes in grey.
import React from 'react';
import { motion } from 'motion/react';
import type { Outcome } from './types';
import { SF, SF_ROUNDED, ink, sys } from './apple';

export default function ConfusionGrid({ outcome, positive = 'Left', negative = 'Stayed', dark = false }: { outcome: Outcome; positive?: string; negative?: string; dark?: boolean }) {
  const c = ink(dark);
  const total = outcome.truePos + outcome.trueNeg + outcome.falsePos + outcome.falseNeg;
  const cells: { label: string; sub: string; n: number; tint: string; right: boolean }[][] = [
    [{ label: `${positive}, and it said so`, sub: 'Caught', n: outcome.truePos, tint: sys('pink', dark), right: true },
     { label: `${positive}, but it said ${negative.toLowerCase()}`, sub: 'Missed', n: outcome.falseNeg, tint: c.gray, right: false }],
    [{ label: `${negative}, but it said ${positive.toLowerCase()}`, sub: 'False alarm', n: outcome.falsePos, tint: c.gray, right: false },
     { label: `${negative}, and it said so`, sub: 'Correct', n: outcome.trueNeg, tint: sys('blue', dark), right: true }],
  ];
  return (
    <div style={{ fontFamily: SF }}>
      <div className="grid grid-cols-[auto_1fr_1fr] gap-2 text-[12px]" style={{ color: c.secondary }}>
        <span />
        <span className="px-1">It said: {positive.toLowerCase()}</span>
        <span className="px-1">It said: {negative.toLowerCase()}</span>
        {cells.map((row, r) => (
          <React.Fragment key={r}>
            <span className="self-center pr-1 [writing-mode:vertical-rl] rotate-180 text-center">Really {r === 0 ? positive.toLowerCase() : negative.toLowerCase()}</span>
            {(r === 0 ? row : [row[0], row[1]]).map((cell, k) => (
              <div key={k} className="rounded-[16px] p-3.5" style={{ background: c.fill }}>
                <p className="text-[12px] font-medium" style={{ color: cell.right ? cell.tint : c.secondary }}>{cell.sub}</p>
                <p className="mt-0.5 text-[32px] leading-none font-semibold tabular-nums" style={{ color: c.label, fontFamily: SF_ROUNDED }}>{cell.n}</p>
                <p className="mt-1 text-[11.5px] tabular-nums" style={{ color: c.secondary }}>{Math.round((cell.n / total) * 100)} % of {total}</p>
                {/* One small square per row. */}
                <div className="mt-3 flex flex-wrap gap-[3px]">
                  {Array.from({ length: cell.n }, (_, i) => (
                    <motion.span key={i} className="w-[7px] h-[7px] rounded-[2px]" style={{ background: cell.tint, opacity: cell.right ? 0.9 : 0.55 }}
                      initial={{ opacity: 0, scale: 0.4 }} animate={{ opacity: cell.right ? 0.9 : 0.55, scale: 1 }} transition={{ delay: 0.2 + Math.min(i, 120) * 0.006 }} />
                  ))}
                </div>
              </div>
            ))}
          </React.Fragment>
        ))}
      </div>
    </div>
  );
}
