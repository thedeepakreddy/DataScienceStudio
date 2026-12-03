/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

/**
 * Moving between the studio and its notebooks from anywhere: "open this notebook (and run
 * it)", "open the Model step". A request waits until the screen that handles it is shown,
 * so it works even when that screen hasn't been opened yet in this visit.
 */

export type NotebookKind = 'jupyter' | 'sql';
export interface OpenNotebookRequest { id: string; kind: NotebookKind; runAll?: boolean; cell?: string }

import { OPEN_STEP_EVENT } from '../swarm/interaction';

export const OPEN_NOTEBOOK_EVENT = 'studio:open-notebook';

let pending: OpenNotebookRequest | null = null;

/** Asks the studio to show a notebook (switching to the Jupyter or SQL Notebook). */
export function requestOpenNotebook(req: OpenNotebookRequest) {
  pending = req;
  window.dispatchEvent(new CustomEvent(OPEN_NOTEBOOK_EVENT, { detail: req }));
}

/** The waiting request for this kind of notebook, if any (taken once). */
export function takeOpenRequest(kind: NotebookKind): OpenNotebookRequest | null {
  if (!pending || pending.kind !== kind) return null;
  const r = pending;
  pending = null;
  return r;
}

/** Asks the studio to show one of its steps (e.g. "ml" to retrain a model). */
export function requestOpenStep(step: string) {
  window.dispatchEvent(new CustomEvent(OPEN_STEP_EVENT, { detail: { step } }));
}
