// @vitest-environment jsdom
/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { importWithRetry, isChunkLoadError, reloadForUpdate } from './chunkLoad';

describe('isChunkLoadError', () => {
  it('knows each browser\'s words for a module file that failed to load', () => {
    expect(isChunkLoadError(new TypeError('Importing a module script failed.'))).toBe(true);                                   // Safari
    expect(isChunkLoadError(new TypeError('Failed to fetch dynamically imported module: https://x/assets/a-1.js'))).toBe(true); // Chrome
    expect(isChunkLoadError(new TypeError('error loading dynamically imported module: https://x/assets/a-1.js'))).toBe(true);   // Firefox
    expect(isChunkLoadError(new Error('Unable to preload CSS for /assets/a-1.css'))).toBe(true);                                // Vite
    expect(isChunkLoadError(new TypeError("Cannot read properties of undefined (reading 'x')"))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });
});

describe('importWithRetry', () => {
  const failed = () => new TypeError('Importing a module script failed.');
  const noWait = [0, 0];

  it('tries again after a failed fetch, and gives up after three tries', async () => {
    const ok = vi.fn().mockRejectedValueOnce(failed()).mockResolvedValue('module');
    await expect(importWithRetry(ok, noWait, async () => false)).resolves.toBe('module');
    const never = vi.fn().mockRejectedValue(failed());
    await expect(importWithRetry(never, noWait, async () => false)).rejects.toThrow('Importing a module script failed');
    expect(never).toHaveBeenCalledTimes(3);
  });

  it('passes other errors on at once', async () => {
    const bug = vi.fn().mockRejectedValue(new TypeError('x is not a function'));
    await expect(importWithRetry(bug, noWait, async () => false)).rejects.toThrow('x is not a function');
    expect(bug).toHaveBeenCalledTimes(1);
  });

  it('doesn\'t try again when a newer studio is live (the old file is gone)', async () => {
    const gone = vi.fn().mockRejectedValue(failed());
    await expect(importWithRetry(gone, noWait, async () => true)).rejects.toThrow();
    expect(gone).toHaveBeenCalledTimes(1);
  });
});

describe('reloadForUpdate', () => {
  afterEach(() => sessionStorage.clear());
  it('reloads once, then not again within a minute', () => {
    const reload = vi.fn();
    expect(reloadForUpdate(reload, 1_000_000)).toBe(true);
    expect(reloadForUpdate(reload, 1_030_000)).toBe(false);
    expect(reloadForUpdate(reload, 1_070_000)).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });
});
