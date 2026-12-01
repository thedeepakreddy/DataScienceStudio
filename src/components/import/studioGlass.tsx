/**
 * @license
 * SPDX-License-Identifier: BUSL-1.1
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
export function StudioGlass({ children, radius = 28, className = '', style, strength = 'regular' }: {
  children?: React.ReactNode; radius?: number; className?: string; style?: React.CSSProperties; strength?: 'soft' | 'regular' | 'strong';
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
  const p = { soft: { d: 26, b: 0.05, s: 130, a: 1 }, regular: { d: 44, b: 0.07, s: 150, a: 1.4 }, strong: { d: 64, b: 0.09, s: 170, a: 2 } }[strength];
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
      {/* The tint that keeps text readable, and Apple's rim light. */}
      <span aria-hidden="true" className="absolute inset-0 -z-10 pointer-events-none" style={{
        borderRadius: radius,
        background: dark ? 'linear-gradient(180deg, rgba(40,40,46,0.55), rgba(18,18,22,0.62))' : 'linear-gradient(180deg, rgba(255,255,255,0.82), rgba(255,255,255,0.66))',
        boxShadow: dark
          ? 'inset 0 0 0 0.5px rgba(255,255,255,0.16), inset 0 1px 0 rgba(255,255,255,0.22), 0 30px 80px -30px rgba(0,0,0,0.8)'
          : 'inset 0 0 0 0.5px rgba(255,255,255,0.9), inset 0 1px 0 #fff, 0 0 0 0.5px rgba(0,0,0,0.06), 0 30px 80px -30px rgba(40,60,120,0.35)',
      }} />
      {children}
    </div>
  );
}
