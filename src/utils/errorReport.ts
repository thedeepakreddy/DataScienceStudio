/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// Errors this page hits are sent to the studio's server for the owner's Errors page: the
// message, the stack and the page (no data, no inputs). At most 20 per page load, each once.
const sent = new Set<string>();

export function reportError(message: string, stack?: string, where = window.location.pathname) {
  const key = message.slice(0, 200);
  if (!message || sent.has(key) || sent.size >= 20) return;
  sent.add(key);
  try {
    void fetch('/api/telemetry/error', {
      method: 'POST', credentials: 'same-origin', keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: message.slice(0, 600), stack: stack?.slice(0, 8000), where }),
    }).catch(() => {});
  } catch { /* never let reporting break the page */ }
}

export function installErrorReporting() {
  window.addEventListener('error', e => {
    // Ignore failed loads of images or scripts from extensions, and errors without a message.
    if (!e.message || /^Script error\.?$/.test(e.message)) return;
    reportError(e.message, e.error?.stack ?? `at ${e.filename}:${e.lineno}:${e.colno}`);
  });
  window.addEventListener('unhandledrejection', e => {
    const r: any = e.reason;
    const message = r instanceof Error ? `${r.name}: ${r.message}` : typeof r === 'string' ? r : '';
    // Network failures the app already shows to the person aren't bugs.
    if (!message || /Failed to fetch|NetworkError|Load failed|AbortError|aborted/i.test(message)) return;
    reportError(`Unhandled: ${message}`, r?.stack);
  });
}
