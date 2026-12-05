/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// Parts of the studio (its screens, the front page's 3D field) are separate files, fetched when
// needed. Such a fetch can fail: the connection drops (often on a phone), or the studio was
// deployed again while this tab was open, and the new deploy no longer has the old files (Safari
// then says "Importing a module script failed."). These helpers try again, and reload once when
// a newer studio is live, so a missing file never takes the whole page down.
import { serverHasNewBuild } from './newVersion';

/** The browsers' words for a module file that couldn't be fetched or run. */
const CHUNK_FAILED = /Importing a module script failed|Failed to fetch dynamically imported module|error loading dynamically imported module|Unable to preload CSS|Loading (CSS )?chunk \S+ failed|ChunkLoadError/i;

export function isChunkLoadError(e: unknown): boolean {
  const text = e instanceof Error ? `${e.name}: ${e.message}` : typeof e === 'string' ? e : '';
  return CHUNK_FAILED.test(text);
}

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

/**
 * Loads a module, trying again after a short wait if its file couldn't be fetched (three tries
 * in all, about four seconds). Any other error, or a newer studio being live (its files have
 * other names, so trying again can't help), is passed on at once.
 */
export async function importWithRetry<T>(load: () => Promise<T>, waits: number[] = [1000, 3000], newBuild: () => Promise<boolean> = serverHasNewBuild): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await load();
    } catch (e) {
      if (!isChunkLoadError(e) || attempt >= waits.length || await newBuild()) throw e;
      await sleep(waits[attempt]);
    }
  }
}

const RELOADED = 'dss-reloaded-for-update';

/**
 * Reloads the page to get the newer studio, at most once a minute (so a studio that keeps
 * failing to load shows its message instead of reloading for ever). True when it reloads.
 * The workspace is kept in this browser, so a reload loses nothing saved.
 */
export function reloadForUpdate(reload: () => void = () => location.reload(), now = Date.now()): boolean {
  try {
    const last = Number(sessionStorage.getItem(RELOADED)) || 0;
    if (now - last < 60_000) return false;
    sessionStorage.setItem(RELOADED, String(now));
  } catch { return false; }   // no session storage: don't risk a reload loop
  reload();
  return true;
}
