/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import { useEffect, useRef } from 'react';
import type { CatalogEvent } from '../engine/client';
import { fallbackPollMs, onCatalogEvents, onLive } from '../engine/live';

/**
 * Keeps a screen's view of the project current: `refresh` runs as soon as a table changes
 * anywhere in the workspace (over the live channel), when the tab is shown again, and as a
 * slow safety check by itself. `onNotebookSaved` hears about notebooks saved elsewhere.
 */
export function useLiveCatalog(refresh: () => void, opts: { origin?: string; onNotebookSaved?: (e: CatalogEvent) => void; alsoOn?: string[] } = {}) {
  const latest = useRef({ refresh, ...opts });
  useEffect(() => { latest.current = { refresh, ...opts }; });

  useEffect(() => {
    let pending: ReturnType<typeof setTimeout> | null = null;
    const soon = () => { if (!pending) pending = setTimeout(() => { pending = null; latest.current.refresh(); }, 200); };
    const first = setTimeout(() => latest.current.refresh(), 0);
    let timer: ReturnType<typeof setTimeout>;
    const loop = () => {
      timer = setTimeout(() => { if (document.visibilityState === 'visible') latest.current.refresh(); loop(); }, fallbackPollMs());
    };
    loop();
    const offEvents = onCatalogEvents(events => {
      const also = latest.current.alsoOn ?? [];
      if (events.some(e => e.kind.startsWith('dataset.') || e.kind === 'run.finished' || also.includes(e.kind))) soon();
      for (const e of events) {
        if (e.kind === 'notebook.saved' && e.origin !== latest.current.origin) latest.current.onNotebookSaved?.(e);
      }
    });
    const offResume = onLive('resume', soon);
    return () => { clearTimeout(first); clearTimeout(timer); if (pending) clearTimeout(pending); offEvents(); offResume(); };
  }, []);
}
