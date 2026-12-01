/**
 * @license
 * SPDX-License-Identifier: BUSL-1.1
 */

// The living colour band behind every page's title (Paper Shaders' mesh gradient), with its
// own colours per page. It fades into the page, so the title always reads cleanly; without
// WebGL or with reduced motion, a still gradient stands in.
import React from 'react';
import { MeshGradient } from '../owner/ui';
import { useDark, useRichEffects } from './import/studioGlass';

export type BandTone = 'ingest' | 'clean' | 'eda' | 'stats' | 'ml' | 'dashboard' | 'reports' | 'sql' | 'jupyter';

const TONES: Record<BandTone, { light: string[]; dark: string[] }> = {
  ingest: { light: ['#CFE0FF', '#E6DAFF', '#DDF3FF', '#F5F5F7'], dark: ['#0A2A6B', '#2B1A66', '#06223A', '#000000'] },
  clean: { light: ['#CFF5E6', '#D8ECFF', '#E8FFF4', '#F5F5F7'], dark: ['#06392B', '#0A2A4A', '#0B2A22', '#000000'] },
  eda: { light: ['#D6DCFF', '#CDEFFF', '#EDE3FF', '#F5F5F7'], dark: ['#1B1F6B', '#05304A', '#2A145A', '#000000'] },
  stats: { light: ['#EBD9FF', '#FFDCEB', '#E0E4FF', '#F5F5F7'], dark: ['#33125A', '#4A0F2E', '#1B1F5A', '#000000'] },
  ml: { light: ['#FFE2CC', '#FFD6E2', '#E8DEFF', '#F5F5F7'], dark: ['#4A2208', '#4A0F2A', '#24154F', '#000000'] },
  dashboard: { light: ['#D3F5DD', '#D3E7FF', '#E3FBF6', '#F5F5F7'], dark: ['#0B3A1F', '#0A2A55', '#06302C', '#000000'] },
  reports: { light: ['#FFEFC9', '#FFDCD6', '#F1E3FF', '#F5F5F7'], dark: ['#4A3405', '#4A140F', '#2E1550', '#000000'] },
  sql: { light: ['#FFE7CC', '#DDE6FF', '#FFF2DD', '#F5F5F7'], dark: ['#4A2A06', '#0F2350', '#3A2405', '#000000'] },
  jupyter: { light: ['#FFE0C7', '#E2E0FF', '#FFEEDD', '#F5F5F7'], dark: ['#4D2405', '#1F1A5C', '#3D2006', '#000000'] },
};

/** Put inside a `relative` header: it sits behind the content and spills a little past it. */
export default function PageBand({ tone }: { tone: BandTone }) {
  const dark = useDark();
  const rich = useRichEffects();
  const colours = dark ? TONES[tone].dark : TONES[tone].light;
  const mask = 'radial-gradient(75% 70% at 28% 45%, #000 25%, transparent 72%)';
  return (
    <div aria-hidden="true" className="pointer-events-none absolute -z-10 -top-16 -left-4 -right-4 sm:-left-8 sm:-right-8 bottom-[-72px] overflow-hidden"
      style={{ WebkitMaskImage: mask, maskImage: mask, opacity: dark ? 0.9 : 1 }}>
      <div className="absolute inset-0" style={{ background: `linear-gradient(120deg, ${colours[0]}, ${colours[1]} 55%, ${colours[2]})` }} />
      {rich && <MeshGradient colors={colours} distortion={0.8} swirl={0.35} speed={0.12} grainOverlay={0.04} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />}
    </div>
  );
}

/** How far through the seven steps you are: done, here, and to come. */
export function StepProgress({ index, total }: { index: number; total: number }) {
  return (
    <div className="mt-3 flex gap-1.5 max-w-[220px]" aria-hidden="true">
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={`h-[3px] flex-1 rounded-full transition-colors ${i < index ? 'bg-label/70' : i === index ? 'bg-blue' : 'bg-label/12'}`} />
      ))}
    </div>
  );
}
