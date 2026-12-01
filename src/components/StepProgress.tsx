/**
 * @license
 * SPDX-License-Identifier: BUSL-1.1
 */

import React from 'react';

/** How far through the seven steps you are: done, here, and to come. */
export function StepProgress({ index, total }: { index: number; total: number }) {
  return (
    <div className="mt-3 flex gap-1.5 max-w-[220px]" aria-hidden="true">
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={`h-[3px] flex-1 rounded-full transition-colors ${i < index ? 'bg-label/70' : i === index ? 'bg-blue' : 'bg-label/12'}`} />
      ))}
    </div>
  );
}
