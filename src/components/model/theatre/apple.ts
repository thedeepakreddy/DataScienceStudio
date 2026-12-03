/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// Apple's chart language for the training theatre: system colours (light and dark variants),
// San Francisco type, and the quiet grid and labels of Swift Charts.

export const SF = '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Helvetica Neue", sans-serif';
export const SF_ROUNDED = '"SF Pro Rounded", ui-rounded, -apple-system, BlinkMacSystemFont, "Inter", sans-serif';

const SYSTEM = {
  blue: ['#007AFF', '#0A84FF'], green: ['#34C759', '#30D158'], orange: ['#FF9500', '#FF9F0A'], purple: ['#AF52DE', '#BF5AF2'],
  pink: ['#FF2D55', '#FF375F'], teal: ['#30B0C7', '#40C8E0'], indigo: ['#5856D6', '#5E5CE6'], red: ['#FF3B30', '#FF453A'], yellow: ['#FFCC00', '#FFD60A'],
} as const;
export type SystemColour = keyof typeof SYSTEM;
export const sys = (c: SystemColour, dark: boolean) => SYSTEM[c][dark ? 1 : 0];
/** The order Swift Charts gives series. */
export const SERIES: SystemColour[] = ['blue', 'green', 'orange', 'purple', 'pink', 'teal', 'indigo'];

export const ink = (dark: boolean) => ({
  label: dark ? '#FFFFFF' : '#000000',
  secondary: dark ? 'rgba(235,235,245,0.6)' : 'rgba(60,60,67,0.6)',
  tertiary: dark ? 'rgba(235,235,245,0.3)' : 'rgba(60,60,67,0.3)',
  grid: dark ? 'rgba(235,235,245,0.14)' : 'rgba(60,60,67,0.14)',
  fill: dark ? 'rgba(120,120,128,0.24)' : 'rgba(120,120,128,0.12)',
  gray: dark ? '#8E8E93' : '#8E8E93',
  card: dark ? '#1C1C1E' : '#FFFFFF',
});

/** A smooth line through points (Catmull-Rom as cubic Béziers), like Swift Charts' .catmullRom. */
export function smooth(pts: [number, number][], t = 0.5): string {
  if (pts.length < 2) return pts.length ? `M${pts[0][0]},${pts[0][1]}` : '';
  let d = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    const c1 = [p1[0] + ((p2[0] - p0[0]) / 6) * t * 2, p1[1] + ((p2[1] - p0[1]) / 6) * t * 2];
    const c2 = [p2[0] - ((p3[0] - p1[0]) / 6) * t * 2, p2[1] - ((p3[1] - p1[1]) / 6) * t * 2];
    d += ` C${c1[0]},${c1[1]} ${c2[0]},${c2[1]} ${p2[0]},${p2[1]}`;
  }
  return d;
}

/** Round, readable axis steps (1, 2, 2.5, 5 × 10ⁿ). */
export function niceTicks(lo: number, hi: number, count = 4): number[] {
  const span = hi - lo || 1, raw = span / count, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw) ?? raw;
  const out: number[] = []; for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(Math.round(v / step) * step);
  return out;
}
