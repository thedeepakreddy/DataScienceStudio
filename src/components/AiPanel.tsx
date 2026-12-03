/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// Panels where AI suggests something, made like the Import page's sample cards: a living colour
// tile (Paper Shaders) with the AI mark and a label, and the content on the card beside it
// (below it on phones). Each panel has its own design: a different shader and colours.
import React, { useEffect, useRef } from 'react';
import {
  ShaderFitOptions, ShaderMount, defaultObjectSizing, defaultPatternSizing, getShaderColorFromString,
  meshGradientFragmentShader, neuroNoiseFragmentShader, simplexNoiseFragmentShader,
} from '@paper-design/shaders';
import AiIcon from './AiIcon';
import { useDark, useRichEffects } from './import/studioGlass';

export type AiDesign = 'aurora' | 'nebula' | 'ocean' | 'forest' | 'sunset' | 'threads' | 'ember' | 'ice';

type Shader = { kind: 'mesh' | 'simplex' | 'neuro'; light: string[]; dark: string[] };
const DESIGNS: Record<AiDesign, Shader> = {
  aurora: { kind: 'mesh', light: ['#0A84FF', '#64D2FF', '#BF5AF2', '#E8F1FF'], dark: ['#0A84FF', '#0A2A6B', '#BF5AF2', '#02040A'] },
  nebula: { kind: 'simplex', light: ['#BF5AF2', '#FF375F', '#5E5CE6', '#FFD6F0'], dark: ['#BF5AF2', '#3A0F4A', '#FF375F', '#120318'] },
  ocean: { kind: 'mesh', light: ['#64D2FF', '#0A84FF', '#30D158', '#E6F9FF'], dark: ['#0A84FF', '#04324A', '#30D158', '#01070C'] },
  forest: { kind: 'mesh', light: ['#30D158', '#64D2FF', '#0A84FF', '#EAFBF0'], dark: ['#30D158', '#0B3A2A', '#0A84FF', '#020A06'] },
  sunset: { kind: 'simplex', light: ['#FF9F0A', '#FF375F', '#BF5AF2', '#FFE8D6'], dark: ['#FF9F0A', '#4A1414', '#BF5AF2', '#0C0306'] },
  threads: { kind: 'neuro', light: ['#5E5CE6', '#64D2FF', '#0B1A3A'], dark: ['#64D2FF', '#5E5CE6', '#02030A'] },
  ember: { kind: 'mesh', light: ['#FF453A', '#FF9F0A', '#FF375F', '#FFEDE6'], dark: ['#FF453A', '#3A0A06', '#FF9F0A', '#0A0202'] },
  ice: { kind: 'neuro', light: ['#E6F9FF', '#64D2FF', '#0A3D91'], dark: ['#BFF0FF', '#0A84FF', '#010814'] },
};

const sizing = (z: typeof defaultObjectSizing) => ({
  u_fit: ShaderFitOptions[z.fit], u_scale: z.scale, u_rotation: z.rotation, u_originX: z.originX, u_originY: z.originY,
  u_offsetX: z.offsetX, u_offsetY: z.offsetY, u_worldWidth: z.worldWidth, u_worldHeight: z.worldHeight,
});

/** One of Paper Shaders' fragment shaders, mounted on a div. */
function PaperTile({ design, dark }: { design: Shader; dark: boolean }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const colours = dark ? design.dark : design.light;
  const key = `${design.kind}:${colours.join(',')}`;
  useEffect(() => {
    if (!ref.current) return;
    const col = colours.map(c => getShaderColorFromString(c));
    const [frag, uniforms, speed] = design.kind === 'mesh'
      ? [meshGradientFragmentShader, { u_colors: col, u_colorsCount: col.length, u_distortion: 0.85, u_swirl: 0.6, u_grainMixer: 0, u_grainOverlay: 0.06, ...sizing(defaultObjectSizing) }, 0.25]
      : design.kind === 'simplex'
        ? [simplexNoiseFragmentShader, { u_colors: col, u_colorsCount: col.length, u_stepsPerColor: 2, u_softness: 0.9, ...sizing({ ...defaultPatternSizing, scale: 0.7 }) }, 0.35]
        : [neuroNoiseFragmentShader, { u_colorFront: col[0], u_colorMid: col[1], u_colorBack: col[2], u_brightness: 0.08, u_contrast: 0.25, ...sizing({ ...defaultPatternSizing, scale: 0.9 }) }, 0.6];
    const mount = new ShaderMount(ref.current, frag as string, uniforms as never, undefined, speed as number, 0, 1, 900 * 400);
    return () => mount.dispose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return <div ref={ref} className="absolute inset-0" />;
}

/** Just the living artwork of a design (no AI mark), filling its parent. Static colours without rich effects. */
export function ArtFill({ design }: { design: AiDesign }) {
  const dark = useDark();
  const rich = useRichEffects();
  const d = DESIGNS[design];
  const c = dark ? d.dark : d.light;
  return (
    <div aria-hidden="true" className="absolute inset-0" style={{ background: `linear-gradient(135deg, ${c[0]}, ${c[1]} 60%, ${c[2] ?? c[0]})` }}>
      {rich && <PaperTile design={d} dark={dark} />}
    </div>
  );
}

/** The colour tile: shader, the AI mark and a label. */
export function AiTile({ design, label, wide = false }: { design: AiDesign; label: string; wide?: boolean }) {
  const dark = useDark();
  const rich = useRichEffects();
  const d = DESIGNS[design];
  const c = dark ? d.dark : d.light;
  return (
    <div aria-hidden="true" className={`relative shrink-0 overflow-hidden rounded-[20px] h-[104px] ${wide ? 'md:h-auto md:min-h-[132px] md:w-[210px]' : ''}`}
      style={{ background: `linear-gradient(135deg, ${c[0]}, ${c[1]} 60%, ${c[2] ?? c[0]})` }}>
      {rich && <PaperTile design={d} dark={dark} />}
      <div className="absolute inset-0" style={{ background: 'linear-gradient(180deg, rgba(0,0,0,0) 40%, rgba(0,0,0,0.28))' }} />
      <span className="absolute left-4 top-4 text-white" style={{ filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.35))' }}><AiIcon className="w-7 h-7" /></span>
      <span className="absolute left-4 bottom-3 text-[12px] font-semibold tracking-wide uppercase text-white/90" style={{ textShadow: '0 1px 6px rgba(0,0,0,0.35)' }}>{label}</span>
    </div>
  );
}

/**
 * An AI panel: like the sample cards. `wide` puts the tile beside the content from medium
 * screens up (for short, wide panels); otherwise the tile sits on top.
 */
export default function AiPanel({ design, label, wide = true, className = '', innerClassName = '', as = 'section', children, ...rest }: {
  design: AiDesign; label: string; wide?: boolean; className?: string; innerClassName?: string; as?: 'section' | 'div';
  children: React.ReactNode; [k: string]: unknown;
}) {
  const dark = useDark();
  const Tag = as as any;
  return (
    <Tag {...rest} className={`relative overflow-hidden rounded-[26px] bg-surface p-2 flex flex-col ${wide ? 'md:flex-row' : ''} gap-1 ${className}`}
      style={{ boxShadow: dark ? 'inset 0 0 0 0.5px rgba(255,255,255,0.1), 0 20px 50px -30px rgba(0,0,0,0.9)' : '0 0 0 0.5px rgba(0,0,0,0.06), 0 1px 2px rgba(0,0,0,0.04), 0 24px 50px -32px rgba(30,50,110,0.35)' }}>
      <AiTile design={design} label={label} wide={wide} />
      <div className={`relative flex-1 min-w-0 px-3 pt-3 pb-3 sm:px-4 sm:py-4 ${innerClassName}`}>{children}</div>
    </Tag>
  );
}
