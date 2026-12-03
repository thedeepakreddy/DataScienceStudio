/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

/**
 * Anonymous usage analytics (which step and control was used, never data or file names)
 * help improve the studio. People can turn them off; browsers that send Global Privacy
 * Control or Do Not Track are never counted.
 */
const KEY = 'dss-usage-analytics';

export function usageAnalyticsAllowed(): boolean {
  try {
    if (typeof navigator !== 'undefined' && ((navigator as any).globalPrivacyControl === true || navigator.doNotTrack === '1')) return false;
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return false;
  }
}

export function setUsageAnalytics(on: boolean) {
  try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* storage unavailable */ }
}
