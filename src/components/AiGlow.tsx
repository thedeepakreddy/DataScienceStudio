/**
 * @license
 * SPDX-License-Identifier: BUSL-1.1
 */

// The living colour behind panels where AI suggests something (the same colour work as the
// Import page): Paper Shaders' mesh gradient, softened so the text stays readable, with a fine
// light along the top edge. Put it first inside a panel that has `relative isolate overflow-hidden`.
import React from 'react';
import { MeshGradient } from '../owner/ui';
import { useDark, useRichEffects } from './import/studioGlass';

const LIGHT = ['#CFE0FF', '#E6DAFF', '#D4F1FF', '#FFFFFF'];
const DARK = ['#0A2A6B', '#2B1A66', '#06304A', '#05060C'];

export default function AiGlow() {
  const dark = useDark();
  const rich = useRichEffects();
  const colours = dark ? DARK : LIGHT;
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-0 -z-10 overflow-hidden" style={{ borderRadius: 'inherit' }}>
      <span className="absolute inset-0" style={{ background: `linear-gradient(120deg, ${colours[0]}, ${colours[1]} 55%, ${colours[2]})` }} />
      {rich && <MeshGradient colors={colours} distortion={0.85} swirl={0.45} speed={0.14} grainOverlay={0.04} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />}
      {/* A veil so the text reads easily, lighter on the right where the colour can show. */}
      <span className="absolute inset-0" style={{ background: dark
        ? 'linear-gradient(90deg, rgba(8,9,14,0.72), rgba(8,9,14,0.45) 60%, rgba(8,9,14,0.25))'
        : 'linear-gradient(90deg, rgba(255,255,255,0.78), rgba(255,255,255,0.5) 60%, rgba(255,255,255,0.25))' }} />
      <span className="absolute inset-x-0 top-0 h-px" style={{ background: dark ? 'linear-gradient(90deg, transparent, rgba(255,255,255,0.35), transparent)' : 'linear-gradient(90deg, transparent, #fff, transparent)' }} />
    </span>
  );
}
