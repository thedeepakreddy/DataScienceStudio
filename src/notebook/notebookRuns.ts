/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import { CAPABILITIES, type CapabilityName, type RunRecord as EngineRun } from '../engine/client';
import { ENGINE_METHODS } from '../components/stats/methods';

/**
 * An engine analysis run from a notebook (`studio.run(...)`), as an entry in the studio's own
 * history: the same headline and view as when the studio runs it, so it reads the same in
 * the run history and the Report, and says it came from a notebook.
 */
export function notebookRunEntry(run: EngineRun & { result?: unknown }) {
  const tag = (k: string) => run.tags?.find(t => t.startsWith(`${k}:`))?.slice(k.length + 1) || null;
  const title = CAPABILITIES[run.capability as CapabilityName]?.title ?? run.capability;
  // A studio method for the same analysis, whose form values are its parameters as they are.
  const method = Object.values(ENGINE_METHODS).find(m => m.cap === run.capability && !m.params);
  let headline = `${title}, run from a notebook${run.dataset?.name ? ` on ${run.dataset.name}` : ''}.`;
  if (method && run.result) {
    try { headline = method.headline(run.result, run.params as never) || headline; } catch { /* keep the plain headline */ }
  }
  return {
    kind: 'engine' as const,
    title: `${title} (from a notebook)`,
    summary: headline,
    status: run.status === 'done' ? 'succeeded' as const : 'failed' as const,
    params: {
      capability: run.capability, params: run.params, runId: run.id, source: 'notebook', table: run.dataset?.name ?? null,
      notebookId: tag('notebook'), cellId: tag('cell'),
      ...(method ? { view: { kind: 'method', methodId: method.id, values: run.params } } : {}),
    },
    result: run.result,
    ...(run.error ? { error: run.error } : {}),
  };
}
