/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The Import step's drop area, polished: a living colour field (ShaderGradient), a galaxy of
// data points that reacts to a dragged file (React Three Fiber), and a liquid glass panel.
// Without WebGL or with reduced motion, a still gradient stands in.
import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { ShaderGradient, ShaderGradientCanvas } from '@shadergradient/react';
import { StudioGlass, useDark, useRichEffects } from './studioGlass';
import { importWithRetry } from '../../utils/chunkLoad';

// Decoration only: if its file can't be fetched, the hero simply goes without it.
const DataField = lazy(() => importWithRetry(() => import('./DataField')).catch(() => ({ default: () => null })));

const FORMATS = ['CSV', 'Excel', 'JSON', 'Parquet'];

export default function ImportHero({ dragging, reading, maxMb, onOpen, dropHandlers, input, extra, compact = false }: {
  /** Shorter, once a dataset is in (to change it). */
  compact?: boolean;
  dragging: boolean; reading: boolean; maxMb: number; onOpen: () => void;
  dropHandlers: { onDragOver: React.DragEventHandler; onDragLeave: React.DragEventHandler; onDrop: React.DragEventHandler };
  input: React.ReactNode; extra?: React.ReactNode;
}) {
  const dark = useDark();
  const rich = useRichEffects();
  // A pulse runs through the points each time a file starts being read.
  const [pulse, setPulse] = useState(0);
  const wasReading = useRef(false);
  useEffect(() => { if (reading && !wasReading.current) setPulse(p => p + 1); wasReading.current = reading; }, [reading]);

  const colors = dark ? { c1: '#0A2A6B', c2: '#2B1A66', c3: '#000000' } : { c1: '#BBD5FF', c2: '#E3D4FF', c3: '#F7F9FF' };
  return (
    <section
      {...dropHandlers}
      onClick={onOpen}
      onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } }}
      role="button" tabIndex={0} aria-label="Upload a data file" id="file_drop_zone"
      className={`group relative overflow-hidden rounded-[32px] ${compact ? 'min-h-[320px] sm:min-h-[340px]' : 'min-h-[420px] sm:min-h-[460px]'} flex items-center justify-center p-4 sm:p-8 cursor-pointer outline-none focus-visible:ring-4 focus-visible:ring-blue/40`}
      style={{
        background: dark ? 'radial-gradient(120% 120% at 20% 0%, #0A2A6B, #05060c 65%)' : 'radial-gradient(120% 120% at 20% 0%, #CFE0FF, #F7F8FC 65%)',
        boxShadow: dark ? 'inset 0 0 0 0.5px rgba(255,255,255,0.12)' : 'inset 0 0 0 0.5px rgba(0,0,0,0.06), 0 1px 2px rgba(0,0,0,0.04)',
      }}
    >
      {input}
      {rich && (
        <div className="absolute inset-0 pointer-events-none" aria-hidden="true">
          <ShaderGradientCanvas key={dark ? 'd' : 'l'} style={{ position: 'absolute', inset: 0 }} pixelDensity={1} fov={45} pointerEvents="none" lazyLoad={false}>
            <ShaderGradient type="waterPlane" animate="on" uSpeed={dragging ? 0.35 : 0.1} uStrength={dark ? 2.4 : 1.6} uDensity={1.2} uFrequency={5.5}
              color1={colors.c1} color2={colors.c2} color3={colors.c3} cDistance={3.6} cPolarAngle={90} cAzimuthAngle={180}
              rotationX={50} rotationY={0} rotationZ={-60} positionX={-1.4} positionY={0} positionZ={0} lightType="3d" brightness={dark ? 0.9 : 1.25} grain="off" />
          </ShaderGradientCanvas>
          <Suspense fallback={null}><DataField dark={dark} pull={dragging} pulse={pulse} /></Suspense>
        </div>
      )}
      {/* Soft light in the middle, so the glass and its text always read well. */}
      <div aria-hidden="true" className="absolute inset-0 pointer-events-none" style={{ background: dark ? 'radial-gradient(60% 55% at 50% 50%, rgba(0,0,0,0.35), transparent 75%)' : 'radial-gradient(60% 55% at 50% 50%, rgba(255,255,255,0.55), transparent 75%)' }} />
      {/* A light that runs round the edge while a file is over it. */}
      <div aria-hidden="true" className="absolute inset-0 rounded-[32px] pointer-events-none transition-opacity duration-300" style={{ opacity: dragging ? 1 : 0, padding: 1.5, WebkitMask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)', WebkitMaskComposite: 'xor', maskComposite: 'exclude' } as React.CSSProperties}>
        <div className="absolute -inset-[40%]" style={{ background: 'conic-gradient(from 0deg, transparent 0 60%, #0A84FF 78%, #BF5AF2 88%, #fff 92%, transparent 97%)', animation: 'spin 3s linear infinite' }} />
      </div>

      <motion.div initial={{ opacity: 0, y: 16, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: dragging ? 1.03 : 1 }} transition={{ type: 'spring', stiffness: 260, damping: 26 }}
        className="relative w-full max-w-[460px]">
        <StudioGlass radius={30} strength="strong" clear className={`px-6 text-center ${compact ? 'py-6 sm:px-10 sm:py-7' : 'py-8 sm:px-10 sm:py-10'}`}>
          <div className="mx-auto w-fit text-label" style={{ filter: dark ? 'drop-shadow(0 6px 14px rgba(0,0,0,0.6))' : 'drop-shadow(0 6px 12px rgba(30,40,90,0.18))' }}>
            <ImportGlyph lifted={dragging} />
          </div>
          <h3 className="mt-4 text-[26px] sm:text-[30px] leading-tight font-semibold tracking-[-0.025em] text-label">
            {reading ? 'Reading your file…' : dragging ? 'Let go to import' : compact ? 'Drop another file' : 'Drop your data here'}
          </h3>
          <p className="mt-2 text-[15px] text-label-2">Your file is read right here in your browser.</p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
            <span className="btn btn-lg bg-label text-canvas hover:opacity-90 shadow-lg">Choose a file</span>
            {extra}
          </div>
          <ul className="mt-6 flex flex-wrap justify-center gap-1.5" aria-label="File types">
            {FORMATS.map(f => (
              <li key={f} className="px-2.5 py-1 rounded-full text-[12px] font-medium text-label-2"
                style={{ background: dark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.045)', boxShadow: dark ? 'inset 0 0 0 0.5px rgba(255,255,255,0.12)' : 'inset 0 0 0 0.5px rgba(0,0,0,0.06)' }}>{f}</li>
            ))}
            <li className="px-2.5 py-1 text-[12px] text-label-3">up to {maxMb} MB</li>
          </ul>
        </StudioGlass>
      </motion.div>
    </section>
  );
}

/** The import mark: a table sheet dropping into a tray (drawn, not a stock icon). It lowers into the tray while a file is over it. */
function ImportGlyph({ lifted }: { lifted: boolean }) {
  return (
    <svg width="46" height="46" viewBox="0 0 34 34" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <motion.g animate={{ y: lifted ? 4 : 0 }} transition={{ type: 'spring', stiffness: 300, damping: 18 }}>
        <rect x="10" y="4" width="14" height="15" rx="2.2" />
        <path d="M10 9.2h14M10 14h14M15.6 4v15" strokeOpacity="0.55" />
      </motion.g>
      <path d="M4.5 19.5 7 26.2a2 2 0 0 0 1.9 1.3h16.2a2 2 0 0 0 1.9-1.3l2.5-6.7" />
      <path d="M4.5 19.5h6.2l1.6 2.6h9.4l1.6-2.6h6.2" />
    </svg>
  );
}
