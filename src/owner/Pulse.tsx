/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The Overview's living header (ShaderGradient): calm blue when all is well, amber with
// warnings, red during incidents. The live numbers sit on top, on glass.
import React from 'react';
import { ShaderGradient, ShaderGradientCanvas } from '@shadergradient/react';
import { C, Count, Glass, useRichEffects } from './ui';

const TONES = {
  calm: { c1: '#0A3D91', c2: '#3A2C8F', c3: '#000000', dot: '#0A84FF', label: 'All systems normal' },
  warn: { c1: '#7A3E00', c2: '#4A1430', c3: '#000000', dot: '#FF9F0A', label: 'Needs attention' },
  alert: { c1: '#7A0F14', c2: '#3D0F4A', c3: '#000000', dot: '#FF453A', label: 'Incident in progress' },
} as const;

export default function Pulse({ tone, online, activeToday, errors24h, updated }: {
  tone: keyof typeof TONES; online: number; activeToday: number; errors24h: number; updated: string;
}) {
  const t = TONES[tone];
  const rich = useRichEffects();
  return (
    <section className="relative overflow-hidden rounded-[32px] min-h-[260px] sm:min-h-[300px] xl:min-h-full" style={{ background: `radial-gradient(120% 120% at 20% 0%, ${t.c1}, ${t.c3} 70%)`, boxShadow: 'inset 0 0 0 0.5px rgba(255,255,255,0.14), inset 0 1px 0 rgba(255,255,255,0.18)' }}>
      {rich && (
        <div className="absolute inset-0">
          <ShaderGradientCanvas style={{ position: 'absolute', inset: 0 }} pixelDensity={1} fov={45} pointerEvents="none" lazyLoad={false}>
            <ShaderGradient type="waterPlane" animate="on" uSpeed={0.12} uStrength={2.2} uDensity={1.3} uFrequency={5.5} color1={t.c1} color2={t.c2} color3={t.c3}
              cDistance={3.6} cPolarAngle={90} cAzimuthAngle={180} rotationX={50} rotationY={0} rotationZ={-60} positionX={-1.4} positionY={0} positionZ={0}
              lightType="3d" brightness={0.9} grain="off" />
          </ShaderGradientCanvas>
        </div>
      )}
      <div className="absolute inset-0" style={{ background: 'linear-gradient(180deg, rgba(0,0,0,0) 30%, rgba(0,0,0,0.55))' }} />
      {/* A light running slowly around the edge, like a charging ring. */}
      <div aria-hidden="true" className="absolute inset-0 rounded-[32px] pointer-events-none" style={{ padding: 1.2, WebkitMask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)', WebkitMaskComposite: 'xor', maskComposite: 'exclude' } as React.CSSProperties}>
        <div className="absolute -inset-[40%]" style={{ background: `conic-gradient(from 0deg, transparent 0 70%, ${t.dot} 85%, #fff 90%, transparent 95%)`, animation: rich ? 'owner-spin 7s linear infinite' : undefined }} />
      </div>
      <div className="relative p-6 sm:p-8 h-full flex flex-col justify-between gap-8 min-h-[260px] sm:min-h-[300px]">
        <div className="flex items-center gap-2 text-[13px] font-medium" style={{ color: 'rgba(255,255,255,0.85)' }}>
          <span className="relative flex w-2.5 h-2.5"><span className="absolute inset-0 rounded-full animate-ping" style={{ background: t.dot, opacity: 0.7 }} /><span className="relative w-2.5 h-2.5 rounded-full" style={{ background: t.dot }} /></span>
          {t.label} · updated {updated}
        </div>
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="text-[15px]" style={{ color: 'rgba(255,255,255,0.75)' }}>Online now</p>
            <p className="text-[72px] sm:text-[96px] leading-[0.9] font-semibold tracking-[-0.04em] tabular-nums" style={{ color: '#fff' }}><Count value={online} /></p>
          </div>
          <div className="flex gap-3">
            {[['Active today', activeToday, '#fff'], ['Errors · 24 h', errors24h, errors24h ? C.red : '#fff']].map(([l, v, col]) => (
              <Glass key={l as string} radius={22} strength="strong" className="px-4 py-3 min-w-[128px]">
                <p className="text-[12px]" style={{ color: 'rgba(255,255,255,0.7)' }}>{l}</p>
                <p className="text-[26px] font-semibold tabular-nums" style={{ color: col as string }}><Count value={v as number} /></p>
              </Glass>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
