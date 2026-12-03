/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React from 'react';
import { STAGE_ORDER } from '../stages';

// Which way the last step change went: 1 forward (the page comes in from the right), -1 back.
let prevStage: string | null = null;
let stageDir: 1 | -1 = 1;
/** The direction of the latest step change. Safe to call during render: same step, same answer. */
export function stageDirection(active: string): 1 | -1 {
  if (active !== prevStage) {
    if (prevStage) stageDir = STAGE_ORDER.indexOf(active as never) >= STAGE_ORDER.indexOf(prevStage as never) ? 1 : -1;
    prevStage = active;
  }
  return stageDir;
}

/**
 * Keeps a step mounted once it has been opened and only hides it while another
 * step is shown, so analyses, results and form choices are still there when
 * you come back to it. When it is shown, it slides in from the side it comes
 * from, its sections arriving one after another (see .stage-in in index.css).
 */
export default function StageKeep({ tab, active, visited, children }: { tab: string; active: string; visited: Set<string>; children: React.ReactNode }) {
  const dir = stageDirection(active);
  if (tab !== active && !visited.has(tab)) return null;
  return (
    <div hidden={tab !== active} data-stage={tab} className={tab === active ? (dir > 0 ? 'stage-in stage-in-fwd' : 'stage-in stage-in-back') : undefined}>
      {children}
    </div>
  );
}
