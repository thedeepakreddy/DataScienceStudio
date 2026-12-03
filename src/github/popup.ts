/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// Connecting GitHub and choosing repositories happen in a small GitHub window, so the studio
// (and the dialog you were in) stays where it was. When GitHub sends that window back to the
// studio (?github=connected|installed|…), it tells the studio's tabs and closes itself.
const NAME = 'studio-github';
const CHANNEL = 'studio-github';

/** Opens a GitHub page in the small window (or this tab, if pop-ups are blocked). */
export function openGitHubWindow(url: string) {
  const w = Math.min(1020, window.screen.availWidth - 40), h = Math.min(780, window.screen.availHeight - 60);
  const left = Math.max(0, (window.screen.availWidth - w) / 2), top = Math.max(0, (window.screen.availHeight - h) / 2);
  const win = window.open(url, NAME, `popup,width=${w},height=${h},left=${left},top=${top}`);
  if (!win) window.location.href = url;
  else win.focus();
}

/** Calls `cb` when the GitHub window finishes (or when this tab is shown again). */
export function onGitHubReturn(cb: (result: string) => void): () => void {
  let ch: BroadcastChannel | null = null;
  try { ch = new BroadcastChannel(CHANNEL); ch.onmessage = e => cb(String(e.data)); } catch { /* old browser: focus still works */ }
  const onFocus = () => cb('focus');
  const onVisible = () => { if (document.visibilityState === 'visible') cb('focus'); };
  window.addEventListener('focus', onFocus);
  document.addEventListener('visibilitychange', onVisible);
  return () => { ch?.close(); window.removeEventListener('focus', onFocus); document.removeEventListener('visibilitychange', onVisible); };
}

/**
 * In the GitHub window, once GitHub sent it back: tells the studio and closes it. Returns true
 * when this page is that window (so the studio itself shouldn't load here).
 */
export function finishGitHubWindow(): boolean {
  const result = new URLSearchParams(window.location.search).get('github');
  if (!result || (window.name !== NAME && !window.opener)) return false;
  try { const ch = new BroadcastChannel(CHANNEL); ch.postMessage(result); ch.close(); } catch { /* the studio refreshes when it gets focus */ }
  setTimeout(() => window.close(), 150);
  return true;
}
