/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// Notices a new deploy while the studio is open (a tab left open on a tablet keeps running the
// code it loaded). It reads the page's main script name, which changes with every build, and
// compares it with the one this tab runs. Only in a built studio; the dev server has no hashes.
import { useEffect, useState } from 'react';

/** The built main script named in a page, e.g. "/assets/index-3f9a1c.js". */
export function mainScript(html: string): string | null {
  return html.match(/<script[^>]+type="module"[^>]+src="([^"]*\/assets\/[^"]+\.js)"/)?.[1]
    ?? html.match(/<script[^>]+src="([^"]*\/assets\/[^"]+\.js)"[^>]*type="module"/)?.[1] ?? null;
}

function running(): string | null {
  const el = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/"]');
  return el ? new URL(el.src, location.href).pathname : null;
}

/** True once the server has a newer build than this tab runs. */
export function useNewVersion(everyMs = 5 * 60_000): boolean {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const mine = running();
    if (!mine) return;
    let stop = false;
    const check = async () => {
      if (stop || document.visibilityState !== 'visible') return;
      try {
        const r = await fetch('/', { cache: 'no-store', credentials: 'same-origin' });
        const theirs = r.ok ? mainScript(await r.text()) : null;
        if (theirs && new URL(theirs, location.href).pathname !== mine) setReady(true);
      } catch { /* offline: try again later */ }
    };
    const timer = setInterval(check, everyMs);
    const onShow = () => { if (document.visibilityState === 'visible') void check(); };
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('focus', onShow);
    return () => { stop = true; clearInterval(timer); document.removeEventListener('visibilitychange', onShow); window.removeEventListener('focus', onShow); };
  }, [everyMs]);
  return ready;
}
