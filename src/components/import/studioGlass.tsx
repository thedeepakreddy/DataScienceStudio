/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The studio's polished materials: liquid glass that follows the light or dark appearance,
// the appearance itself as a hook, and whether rich effects (WebGL, motion) should run.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import LiquidGlass from 'liquid-glass-react';
import { useRichEffects } from '../../owner/ui';

export { useRichEffects };

/** True in the dark appearance (follows the switch at the top of the studio). */
export function useDark() {
  const read = () => document.documentElement.dataset.theme === 'dark';
  const [dark, setDark] = useState(read);
  useEffect(() => {
    const o = new MutationObserver(() => setDark(read()));
    o.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
    return () => o.disconnect();
  }, []);
  return dark;
}

/** Apple-style liquid glass for the studio, in both appearances. */
export function StudioGlass({ children, radius = 28, className = '', style, strength = 'regular', clear = false }: {
  children?: React.ReactNode; radius?: number; className?: string; style?: React.CSSProperties; strength?: 'soft' | 'regular' | 'strong';
  /** Clear, glossy glass (no frost): light bends through it, with a specular sheen and layered edges. */
  clear?: boolean;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const rich = useRichEffects();
  const dark = useDark();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.offsetWidth, h: el.offsetHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const p = clear
    ? { d: 90, b: 0, s: 140, a: 2.6 }
    : { soft: { d: 26, b: 0.05, s: 130, a: 1 }, regular: { d: 44, b: 0.07, s: 150, a: 1.4 }, strong: { d: 64, b: 0.09, s: 170, a: 2 } }[strength];
  return (
    <div ref={ref} className={`relative isolate ${className}`} style={{ borderRadius: radius, ...style }}>
      <span aria-hidden="true" className="absolute inset-0 -z-10 pointer-events-none overflow-hidden" style={{ borderRadius: radius }}>
        {rich && size && size.w > 0 && size.h > 0 ? (
          <LiquidGlass mouseContainer={ref} cornerRadius={radius} displacementScale={p.d} blurAmount={p.b} saturation={p.s} aberrationIntensity={p.a}
            elasticity={0} padding="0" mode="standard" style={{ position: 'absolute', top: '50%', left: '50%' }}>
            <span style={{ display: 'block', width: size.w, height: size.h }} />
          </LiquidGlass>
        ) : <span className="absolute inset-0" style={{ backdropFilter: 'blur(24px) saturate(180%)', WebkitBackdropFilter: 'blur(24px) saturate(180%)' }} />}
      </span>
      {clear ? <ClearGlassLayers radius={radius} dark={dark} /> : (
      <span aria-hidden="true" className="absolute inset-0 -z-10 pointer-events-none" style={{
        borderRadius: radius,
        background: dark ? 'linear-gradient(180deg, rgba(40,40,46,0.55), rgba(18,18,22,0.62))' : 'linear-gradient(180deg, rgba(255,255,255,0.82), rgba(255,255,255,0.66))',
        boxShadow: dark
          ? 'inset 0 0 0 0.5px rgba(255,255,255,0.16), inset 0 1px 0 rgba(255,255,255,0.22), 0 30px 80px -30px rgba(0,0,0,0.8)'
          : 'inset 0 0 0 0.5px rgba(255,255,255,0.9), inset 0 1px 0 #fff, 0 0 0 0.5px rgba(0,0,0,0.06), 0 30px 80px -30px rgba(40,60,120,0.35)',
      }} />)}
      {children}
    </div>
  );
}

/**
 * The layers of clear glass, back to front: a faint body tint (just enough for text), a thick
 * edge that catches light (bright at the top, darker at the bottom), a glossy sheen across the
 * top, a soft caustic glow at the bottom, a hairline rim, and the shadow it casts.
 */
function ClearGlassLayers({ radius, dark }: { radius: number; dark: boolean }) {
  const r = { borderRadius: radius };
  return (
    <>
      {/* The glass body: almost clear. */}
      <span aria-hidden="true" className="absolute inset-0 -z-10 pointer-events-none" style={{ ...r,
        background: dark ? 'linear-gradient(180deg, rgba(255,255,255,0.07), rgba(255,255,255,0.02) 45%, rgba(10,12,20,0.28))'
          : 'linear-gradient(180deg, rgba(255,255,255,0.42), rgba(255,255,255,0.18) 45%, rgba(255,255,255,0.32))',
        boxShadow: dark ? '0 40px 90px -30px rgba(0,0,0,0.85), 0 8px 20px -10px rgba(0,0,0,0.6)' : '0 40px 90px -36px rgba(30,45,110,0.45), 0 8px 18px -10px rgba(30,45,110,0.18)',
      }} />
      {/* Thickness: the edge catches light at the top and falls into shadow at the bottom. */}
      <span aria-hidden="true" className="absolute inset-0 -z-10 pointer-events-none" style={{ ...r,
        boxShadow: dark
          ? 'inset 0 1.5px 0 rgba(255,255,255,0.55), inset 0 0 0 1px rgba(255,255,255,0.14), inset 0 -1.5px 0 rgba(255,255,255,0.12), inset 0 -18px 30px -18px rgba(120,150,255,0.25), inset 0 14px 24px -16px rgba(255,255,255,0.18)'
          : 'inset 0 1.5px 0 #fff, inset 0 0 0 1px rgba(255,255,255,0.75), inset 0 -1.5px 0 rgba(255,255,255,0.6), inset 0 -18px 30px -18px rgba(90,110,255,0.22), inset 0 14px 24px -16px rgba(255,255,255,0.9)',
      }} />
      {/* The glossy sheen: a curved highlight across the upper part, like light on a lens. */}
      <span aria-hidden="true" className="absolute -z-10 pointer-events-none overflow-hidden" style={{ ...r, inset: 0 }}>
        <span className="absolute" style={{ left: '-20%', right: '-20%', top: '-62%', height: '100%', borderRadius: '50%',
          background: dark ? 'linear-gradient(180deg, rgba(255,255,255,0.16), rgba(255,255,255,0.02) 70%, transparent)'
            : 'linear-gradient(180deg, rgba(255,255,255,0.7), rgba(255,255,255,0.12) 70%, transparent)' }} />
        {/* A small bright glint near the top-left corner. */}
        <span className="absolute" style={{ left: 18, top: 10, width: 90, height: 26, borderRadius: 999, filter: 'blur(8px)',
          background: dark ? 'rgba(255,255,255,0.22)' : 'rgba(255,255,255,0.95)' }} />
      </span>
    </>
  );
}
