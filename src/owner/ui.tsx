/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The owner dashboard's look: black, Apple's dark colours, and liquid glass.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import LiquidGlass from 'liquid-glass-react';
import { ShaderFitOptions, ShaderMount, defaultObjectSizing, getShaderColorFromString, meshGradientFragmentShader } from '@paper-design/shaders';
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from 'motion/react';

export const C = {
  bg: '#000000',
  text: '#F5F5F7',
  text2: 'rgba(235,235,245,0.62)',
  text3: 'rgba(235,235,245,0.38)',
  line: 'rgba(255,255,255,0.09)',
  fill: 'rgba(120,120,128,0.24)',
  blue: '#0A84FF', green: '#30D158', orange: '#FF9F0A', red: '#FF453A', purple: '#BF5AF2', teal: '#64D2FF', pink: '#FF375F', yellow: '#FFD60A',
};
export const FONT = '-apple-system, BlinkMacSystemFont, "SF Pro Display", "SF Pro Text", "Inter", "Helvetica Neue", sans-serif';
export const ROUNDED = '"SF Pro Rounded", -apple-system, BlinkMacSystemFont, "Inter", sans-serif';

/** Whether the heavy effects (WebGL shaders, displacement glass) should run. */
export function useRichEffects() {
  const reduce = useReducedMotion();
  const [ok] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      const c = document.createElement('canvas');
      const gl = c.getContext('webgl2') || c.getContext('webgl');
      const lowMemory = ((navigator as any).deviceMemory ?? 8) < 4;
      return !!gl && !lowMemory;
    } catch { return false; }
  });
  return ok && !reduce;
}

/** Paper Shaders' mesh gradient, mounted on a div (the core library, without React's extra types). */
export function MeshGradient({ colors, distortion, swirl, speed, grainOverlay, style }: { colors: string[]; distortion: number; swirl: number; speed: number; grainOverlay: number; style?: React.CSSProperties }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const key = colors.join(',');
  useEffect(() => {
    if (!ref.current) return;
    const z = defaultObjectSizing;
    const mount = new ShaderMount(ref.current, meshGradientFragmentShader, {
      u_colors: colors.map(c => getShaderColorFromString(c)), u_colorsCount: colors.length, u_distortion: distortion, u_swirl: swirl, u_grainMixer: 0, u_grainOverlay: grainOverlay,
      u_fit: ShaderFitOptions[z.fit], u_scale: z.scale, u_rotation: z.rotation, u_originX: z.originX, u_originY: z.originY, u_offsetX: z.offsetX, u_offsetY: z.offsetY,
      u_worldWidth: z.worldWidth, u_worldHeight: z.worldHeight,
    } as never, undefined, speed, 0, 1, 1280 * 800);
    return () => mount.dispose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, distortion, swirl, speed, grainOverlay]);
  return <div ref={ref} style={style} />;
}

/** The black, slowly moving background behind the glass (Paper Shaders' mesh gradient). */
/** Stars that twinkle very slowly (a small 2D canvas; still when motion is reduced). */
function Starfield() {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const reduce = useReducedMotion();
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const g = cv.getContext('2d')!;
    let raf = 0;
    const stars: { x: number; y: number; r: number; p: number; s: number }[] = [];
    const size = () => {
      const d = Math.min(window.devicePixelRatio || 1, 2);
      cv.width = innerWidth * d; cv.height = innerHeight * d; g.setTransform(d, 0, 0, d, 0, 0);
      stars.length = 0;
      const n = Math.round((innerWidth * innerHeight) / 4200);
      for (let i = 0; i < n; i++) stars.push({ x: Math.random() * innerWidth, y: Math.random() * innerHeight, r: Math.random() * 1.1 + 0.2, p: Math.random() * 6.28, s: 0.4 + Math.random() * 1.2 });
    };
    const draw = (t: number) => {
      g.clearRect(0, 0, innerWidth, innerHeight);
      for (const st of stars) {
        const a = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(st.p + (reduce ? 0 : t / 1000) * st.s));
        g.fillStyle = `rgba(220,230,255,${a})`;
        g.beginPath(); g.arc(st.x, st.y, st.r, 0, 6.283); g.fill();
      }
      if (!reduce) raf = requestAnimationFrame(draw);
    };
    size(); draw(0);
    addEventListener('resize', size);
    return () => { cancelAnimationFrame(raf); removeEventListener('resize', size); };
  }, [reduce]);
  return <canvas ref={ref} className="absolute inset-0 w-full h-full" />;
}

/** The rich black background behind the glass: Paper Shaders' slow mesh gradient, aurora glows, stars and a vignette. */
export function Backdrop({ tone = 'calm' }: { tone?: 'calm' | 'warn' | 'alert' }) {
  const rich = useRichEffects();
  const colors = tone === 'alert' ? ['#000000', '#160205', '#2c0610', '#000000'] : tone === 'warn' ? ['#000000', '#140a00', '#1f1204', '#000000'] : ['#000000', '#030716', '#0a1130', '#000000'];
  const aurora = tone === 'alert' ? ['#FF453A', '#BF5AF2'] : tone === 'warn' ? ['#FF9F0A', '#FF375F'] : ['#0A84FF', '#BF5AF2'];
  return (
    <div aria-hidden="true" className="fixed inset-0 -z-10 overflow-hidden" style={{ background: C.bg }}>
      {rich && <MeshGradient colors={colors} distortion={0.9} swirl={0.4} speed={0.14} grainOverlay={0.05} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />}
      {/* Aurora: two large, very soft glows drifting slowly. */}
      <motion.div className="absolute w-[70vw] h-[70vw] rounded-full" style={{ left: '-15vw', top: '-30vw', background: `radial-gradient(closest-side, ${aurora[0]}2e, transparent)`, filter: 'blur(40px)' }}
        animate={rich ? { x: [0, 80, -40, 0], y: [0, 40, 90, 0] } : undefined} transition={{ duration: 38, repeat: Infinity, ease: 'easeInOut' }} />
      <motion.div className="absolute w-[60vw] h-[60vw] rounded-full" style={{ right: '-20vw', bottom: '-25vw', background: `radial-gradient(closest-side, ${aurora[1]}26, transparent)`, filter: 'blur(50px)' }}
        animate={rich ? { x: [0, -90, 30, 0], y: [0, -60, -20, 0] } : undefined} transition={{ duration: 46, repeat: Infinity, ease: 'easeInOut' }} />
      <Starfield />
      <div className="absolute inset-0" style={{ background: 'radial-gradient(130% 100% at 50% 40%, transparent 55%, rgba(0,0,0,0.85))' }} />
    </div>
  );
}

/**
 * Apple's liquid glass as the material of any box: the glass bends the light behind it
 * (liquid-glass-react; full effect in Chromium, frosted glass elsewhere). The content sits on
 * top in normal layout, so any size or layout works.
 */
export function Glass({ children, radius = 28, className = '', style, strength = 'regular', onClick, as = 'div', tint, thick = false, ...rest }: {
  children?: React.ReactNode; radius?: number; className?: string; style?: React.CSSProperties; strength?: 'soft' | 'regular' | 'strong';
  /** A dark layer on the glass, for surfaces that carry a lot of text over busy content (sheets, the tab bar). */
  tint?: string;
  /** Apple's thick material (frosted, no light bending): for sheets full of text. */
  thick?: boolean;
  onClick?: () => void; as?: 'div' | 'section' | 'aside' | 'nav' | 'header' | 'button'; [k: string]: unknown;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const rich = useRichEffects();
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.offsetWidth, h: el.offsetHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const Tag = as as any;
  const p = { soft: { d: 28, b: 0.06, s: 120, a: 1 }, regular: { d: 48, b: 0.08, s: 140, a: 1.5 }, strong: { d: 72, b: 0.1, s: 160, a: 2 } }[strength];
  return (
    <Tag ref={ref} onClick={onClick} className={`${/\b(fixed|absolute|sticky)\b/.test(className) ? '' : 'relative '}isolate ${className}`} style={{ borderRadius: radius, ...style }} {...rest}>
      <span aria-hidden="true" className="absolute inset-0 -z-10 pointer-events-none overflow-hidden" style={{ borderRadius: radius }}>
        {rich && !thick && size && size.w > 0 && size.h > 0 ? (
          <LiquidGlass mouseContainer={ref} cornerRadius={radius} displacementScale={p.d} blurAmount={p.b} saturation={p.s} aberrationIntensity={p.a}
            elasticity={0} padding="0" mode="standard" style={{ position: 'absolute', top: '50%', left: '50%' }}>
            <span style={{ display: 'block', width: size.w, height: size.h }} />
          </LiquidGlass>
        ) : (
          <span className="absolute inset-0" style={{ background: thick ? 'rgba(22,22,24,0.72)' : 'rgba(28,28,30,0.55)', backdropFilter: `blur(${thick ? 50 : 24}px) saturate(180%)`, WebkitBackdropFilter: `blur(${thick ? 50 : 24}px) saturate(180%)` }} />
        )}
      </span>
      {tint && <span aria-hidden="true" className="absolute inset-0 -z-10 pointer-events-none" style={{ borderRadius: radius, background: tint }} />}
      {/* Apple's rim light: brighter at the top edge, a hairline everywhere. */}
      <span aria-hidden="true" className="absolute inset-0 -z-10 pointer-events-none" style={{
        borderRadius: radius, boxShadow: 'inset 0 0 0 0.5px rgba(255,255,255,0.14), inset 0 1px 0 rgba(255,255,255,0.22), 0 20px 60px -20px rgba(0,0,0,0.8)',
        background: 'linear-gradient(180deg, rgba(255,255,255,0.07), rgba(255,255,255,0.015) 40%, rgba(255,255,255,0.0))',
      }} />
      {children}
    </Tag>
  );
}

/** A large glass card with an Apple-style title. */
export function Panel({ title, action, children, className = '', pad = 'p-5 sm:p-6' }: { title?: string; action?: React.ReactNode; children: React.ReactNode; className?: string; pad?: string; key?: string }) {
  return (
    <motion.div initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ type: 'spring', stiffness: 260, damping: 30 }} className={`owner-spot ${className}`}
      onMouseMove={e => { const r = e.currentTarget.getBoundingClientRect(); e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`); e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`); }}>
      <Glass as="section" radius={28} strength="soft" className={`h-full ${pad}`}>
        <span aria-hidden="true" className="owner-spot-light pointer-events-none absolute inset-0 -z-10 rounded-[28px]" />
        {(title || action) && (
          <div className="flex items-center justify-between gap-3 mb-4">
            {title && <h2 className="text-[17px] font-semibold tracking-[-0.01em]" style={{ color: C.text }}>{title}</h2>}
            {action}
          </div>
        )}
        {children}
      </Glass>
    </motion.div>
  );
}

/** A number that rolls up to its value (Apple-style counters). */
export function Count({ value, format = (n: number) => Math.round(n).toLocaleString() }: { value: number; format?: (n: number) => string }) {
  const reduce = useReducedMotion();
  const mv = useMotionValue(reduce ? value : 0);
  const text = useTransform(mv, v => format(v));
  useEffect(() => {
    if (reduce) { mv.set(value); return; }
    const c = animate(mv, value, { duration: 1.1, ease: [0.22, 1, 0.36, 1] });
    return () => c.stop();
  }, [value, reduce, mv]);
  return <motion.span>{text}</motion.span>;
}

export function Kpi({ label, value, format, delta, deltaNote = 'vs previous', good = true, icon: Icon, tint = C.blue, spark }: {
  spark?: number[]; deltaNote?: string;
  key?: string; label: string; value: number; format?: (n: number) => string; delta?: string; good?: boolean; icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>; tint?: string;
}) {
  return (
    <motion.div whileHover={{ y: -3, scale: 1.015 }} transition={{ type: 'spring', stiffness: 400, damping: 26 }} className="h-full">
    <Glass radius={24} strength="regular" className="p-4 h-full overflow-hidden" style={{ boxShadow: `0 18px 50px -28px ${tint}` }}>
      {spark && spark.length > 1 && <Sparkline values={spark} tint={tint} />}
      <div className="relative flex items-center justify-between text-[13px]" style={{ color: C.text2 }}>
        <span>{label}</span>
        <span className="w-7 h-7 rounded-full flex items-center justify-center" style={{ background: `${tint}26`, color: tint }}><Icon className="w-[15px] h-[15px]" /></span>
      </div>
      <p className="relative mt-2.5 text-[30px] leading-none font-semibold tabular-nums tracking-[-0.02em]" style={{ color: C.text, fontFamily: ROUNDED }}><Count value={value} format={format} /></p>
      {delta && <p className="relative mt-2 text-[12px]" style={{ color: good ? C.green : C.red }}>{delta} <span style={{ color: C.text3 }}>{deltaNote}</span></p>}
    </Glass>
    </motion.div>
  );
}

/** A soft line of the last days behind a number. */
function Sparkline({ values, tint }: { values: number[]; tint: string }) {
  const max = Math.max(...values), min = Math.min(...values), w = 100, h = 34;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * w},${h - ((v - min) / (max - min || 1)) * h}`).join(' ');
  const id = `sp${tint.slice(1)}`;
  return (
    <svg aria-hidden="true" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none" className="absolute left-0 right-0 bottom-0 h-11 w-full opacity-70 pointer-events-none">
      <defs><linearGradient id={id} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={tint} stopOpacity={0.35} /><stop offset="1" stopColor={tint} stopOpacity={0} /></linearGradient></defs>
      <polygon points={`0,${h} ${pts} ${w},${h}`} fill={`url(#${id})`} />
      <polyline points={pts} fill="none" stroke={tint} strokeWidth={1.4} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

export function Pill({ children, tint = C.text2, solid = false }: { children: React.ReactNode; tint?: string; solid?: boolean }) {
  return <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-[3px] text-[12px] font-medium whitespace-nowrap" style={{ color: solid ? '#000' : tint, background: solid ? tint : `${tint}24` }}>{children}</span>;
}
export const levelTint = (l: string) => (l === 'high' || l === 'error' ? C.red : l === 'medium' || l === 'warn' ? C.orange : C.text2);

/** Apple's segmented control, on glass. */
export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange?: (v: T) => void }) {
  return (
    <div className="inline-flex p-[3px] rounded-full" style={{ background: C.fill }}>
      {options.map(([v, l]) => (
        <button key={v} type="button" onClick={() => onChange?.(v)} className="px-3 h-7 rounded-full text-[13px] font-medium transition-colors"
          style={{ color: v === value ? '#000' : C.text2, background: v === value ? C.text : 'transparent' }}>{l}</button>
      ))}
    </div>
  );
}

/** Buttons: white (primary on black), glass (secondary), red (destructive). */
export function Btn({ children, kind = 'glass', onClick, className = '' }: { children: React.ReactNode; kind?: 'primary' | 'glass' | 'danger' | 'plain'; onClick?: () => void; className?: string }) {
  const base = 'inline-flex items-center justify-center gap-1.5 h-9 px-4 rounded-full text-[14px] font-medium transition-transform active:scale-[0.97]';
  if (kind === 'glass') return <Glass as="button" radius={999} strength="soft" onClick={onClick} className={`${base} ${className}`} style={{ color: C.text }}>{children}</Glass>;
  const style = kind === 'primary' ? { background: C.text, color: '#000' } : kind === 'danger' ? { background: C.red, color: '#fff' } : { color: C.blue };
  return <button type="button" onClick={onClick} className={`${base} ${className}`} style={style}>{children}</button>;
}

export const Flag = ({ c }: { c?: string | null }) => (c && /^[A-Z]{2}$/.test(c) ? <span className="text-[15px] leading-none">{String.fromCodePoint(...[...c].map(x => 127397 + x.charCodeAt(0)))}</span> : null);
