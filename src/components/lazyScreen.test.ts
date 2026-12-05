// @vitest-environment jsdom
/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The error of 5 Dec 2026: "TypeError: Importing a module script failed." on an iPhone. A tab
// opened before a deploy asked for a screen's file, which the new deploy no longer has; the
// failed load took down the whole app (a blank page).
import React from 'react';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lazyScreen } from './LazyScreen';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const safari = () => new TypeError('Importing a module script failed.');
const Hello = () => React.createElement('p', null, 'Hello screen');
const flush = async (ms = 0) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms); }); };

let host: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement('div'); document.body.append(host); root = createRoot(host, { onUncaughtError: () => {}, onCaughtError: () => {} });
  vi.stubGlobal('fetch', vi.fn(async () => new Response('<script type="module" src="/assets/index-same.js"></script>')));
});
afterEach(() => { act(() => root.unmount()); host.remove(); vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('a screen whose file fails to load', () => {
  it('tries again by itself when the connection blips', async () => {
    const load = vi.fn().mockRejectedValueOnce(safari()).mockResolvedValue({ default: Hello });
    const Screen = lazyScreen(load);
    act(() => root.render(React.createElement(Screen)));
    await flush(5000);
    expect(host.textContent).toContain('Hello screen');
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('keeps the page and explains in plain words when it can\'t load, with a way to try again', async () => {
    let ok = false;
    const load = vi.fn(async () => { if (!ok) throw safari(); return { default: Hello }; });
    const Screen = lazyScreen(load);
    act(() => root.render(React.createElement('main', null, React.createElement('h1', null, 'Studio'), React.createElement(Screen))));
    await flush(30_000);
    expect(host.textContent).toContain('Studio');                       // the rest of the app is still there
    expect(host.textContent).toMatch(/didn.t load/i);
    const again = [...host.querySelectorAll('button')].find(b => /try again/i.test(b.textContent ?? ''))!;
    expect(again).toBeTruthy();
    ok = true;
    act(() => again.click());
    await flush(5000);
    expect(host.textContent).toContain('Hello screen');
  });
});
