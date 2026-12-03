// @vitest-environment jsdom
/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// A chart drawn inside something that is being scaled by an animation (Safari measures a slightly
// different size each time) must not loop. Recharts 3.8 measured its scale again every time the
// scale it had just saved changed, and crashed with React error #185 (maximum update depth).
import { afterEach, describe, expect, it, vi } from 'vitest';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Line, LineChart } from 'recharts';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => { vi.restoreAllMocks(); document.body.innerHTML = ''; });

describe('charts inside an animated (scaled) parent', () => {
  it('measure their scale once instead of looping', async () => {
    // Mid-animation: the on-screen width differs on every read, the layout width doesn't.
    let reads = 0;
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(400);
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(() => {
      reads += 1;
      const w = 400 * (0.99 + (reads % 7) * 0.001);
      return { width: w, height: 200, x: 0, y: 0, top: 0, left: 0, right: w, bottom: 200, toJSON: () => ({}) } as DOMRect;
    });
    const errors: unknown[] = [];
    vi.spyOn(console, 'error').mockImplementation((...a) => { errors.push(a[0]); });

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host, { onUncaughtError: e => { errors.push(e); } });
    const data = [{ x: 1, y: 2 }, { x: 2, y: 5 }, { x: 3, y: 3 }];
    await act(async () => {
      root.render(React.createElement(LineChart, { width: 400, height: 200, data }, React.createElement(Line, { dataKey: 'y', isAnimationActive: false })));
    });
    await act(async () => { root.unmount(); });

    expect(errors.map(String).join('\n')).not.toMatch(/Maximum update depth|#185/);
    expect(reads).toBeLessThan(10);
  });
});
