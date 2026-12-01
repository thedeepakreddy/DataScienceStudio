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

const LIGHT = ['#8DB8FF', '#C9AEFF', '#94E0FF', '#F4F7FF'];
const DARK = ['#0E3A9A', '#3B1F8F', '#07507A', '#05060C'];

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
        ? 'linear-gradient(90deg, rgba(8,9,14,0.62), rgba(8,9,14,0.35) 60%, rgba(8,9,14,0.12))'
        : 'linear-gradient(90deg, rgba(255,255,255,0.6), rgba(255,255,255,0.32) 60%, rgba(255,255,255,0.08))' }} />
      <span className="absolute inset-x-0 top-0 h-px" style={{ background: dark ? 'linear-gradient(90deg, transparent, rgba(255,255,255,0.35), transparent)' : 'linear-gradient(90deg, transparent, #fff, transparent)' }} />
    </span>
  );
}
