/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// Dashboard colours. Every chart draws its series from --chart-1…--chart-8, so a palette is just
// those eight values set on the dashboard (and the chart builder's preview). "System" keeps the
// studio's own light and dark colours; your own colours replace the first six.
import type React from 'react';

export interface Palette { id: string; name: string; colors: string[] }

export const PALETTES: Palette[] = [
  { id: 'system', name: 'System', colors: [] },
  { id: 'ocean', name: 'Ocean', colors: ['#0A84FF', '#5AC8FA', '#30B0C7', '#5856D6', '#64D2FF', '#007AFF', '#32ADE6', '#7D7AFF'] },
  { id: 'sunset', name: 'Sunset', colors: ['#FF9500', '#FF2D55', '#FFCC00', '#AF52DE', '#FF6482', '#FF3B30', '#FFB340', '#E86A92'] },
  { id: 'forest', name: 'Forest', colors: ['#34C759', '#30B0C7', '#A2845E', '#00C7BE', '#5E9C3A', '#C7A34B', '#7DB77E', '#8E8E93'] },
  { id: 'vivid', name: 'Vivid', colors: ['#FF375F', '#0A84FF', '#FFD60A', '#30D158', '#BF5AF2', '#FF9F0A', '#64D2FF', '#AC8E68'] },
  { id: 'calm', name: 'Calm', colors: ['#6E8FB5', '#9BB7A0', '#D4A373', '#B392AC', '#7FA7A1', '#C9B07A', '#8D99AE', '#A3A3C2'] },
  { id: 'mono', name: 'Mono', colors: ['#0A84FF', '#8E8E93', '#AEAEB2', '#636366', '#C7C7CC', '#48484A', '#D1D1D6', '#3A3A3C'] },
];

export type PaletteChoice = { id: string; colors?: string[] };

/** The colours a choice stands for (empty = the studio's own). */
export function paletteColors(choice?: PaletteChoice | null): string[] {
  if (!choice || choice.id === 'system') return [];
  if (choice.id === 'custom') return (choice.colors ?? []).filter(c => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 8);
  return PALETTES.find(p => p.id === choice.id)?.colors ?? [];
}

/** CSS variables that recolour every chart inside an element. */
export function paletteStyle(choice?: PaletteChoice | null): React.CSSProperties {
  const cols = paletteColors(choice);
  return Object.fromEntries(cols.map((c, i) => [`--chart-${i + 1}`, c])) as React.CSSProperties;
}
