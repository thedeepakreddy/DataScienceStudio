/**
 * @license
 * SPDX-License-Identifier: BUSL-1.1
 */

// A sample dataset as a card: a living colour tile (Paper Shaders), a light that follows the
// pointer, and a gentle lift. Each sample has its own colours.
import React from 'react';
import { motion } from 'motion/react';
import { ArrowRight, type LucideIcon } from 'lucide-react';
import { MeshGradient } from '../../owner/ui';
import { useDark, useRichEffects } from './studioGlass';

export const SAMPLE_COLOURS: Record<string, { light: string[]; dark: string[] }> = {
  churn: { light: ['#0A84FF', '#64D2FF', '#5E5CE6', '#E8F1FF'], dark: ['#0A84FF', '#0A2A6B', '#5E5CE6', '#02040A'] },
  saas: { light: ['#BF5AF2', '#FF375F', '#FF9F0A', '#FFF0F6'], dark: ['#BF5AF2', '#3A0F4A', '#FF375F', '#07020A'] },
  hardware: { light: ['#30D158', '#64D2FF', '#0A84FF', '#EAFBF0'], dark: ['#30D158', '#0B3A2A', '#0A84FF', '#020A06'] },
};

export default function SampleCard({ id, title, description, icon: Icon, active, onClick }: {
  id: string; title: string; description: string; icon: LucideIcon; active: boolean; onClick: () => void; key?: string;
}) {
  const dark = useDark();
  const rich = useRichEffects();
  const c = SAMPLE_COLOURS[id] ?? SAMPLE_COLOURS.churn;
  const colours = dark ? c.dark : c.light;
  return (
    <motion.button type="button" data-agent={`sample-${id}`} onClick={onClick} aria-pressed={active}
      whileHover={{ y: -4 }} whileTap={{ scale: 0.985 }} transition={{ type: 'spring', stiffness: 380, damping: 28 }}
      onMouseMove={e => { const r = e.currentTarget.getBoundingClientRect(); e.currentTarget.style.setProperty('--mx', `${e.clientX - r.left}px`); e.currentTarget.style.setProperty('--my', `${e.clientY - r.top}px`); }}
      className={`group relative overflow-hidden text-left rounded-[26px] bg-surface p-2 flex flex-col ${active ? 'ring-2 ring-blue' : ''}`}
      style={{ boxShadow: dark ? 'inset 0 0 0 0.5px rgba(255,255,255,0.1), 0 20px 50px -30px rgba(0,0,0,0.9)' : '0 0 0 0.5px rgba(0,0,0,0.06), 0 1px 2px rgba(0,0,0,0.04), 0 24px 50px -32px rgba(30,50,110,0.35)' }}>
      {/* The colour tile. */}
      <span className="relative block h-[132px] rounded-[20px] overflow-hidden" style={{ background: `linear-gradient(135deg, ${colours[0]}, ${colours[2]})` }}>
        {rich && <MeshGradient colors={colours} distortion={0.85} swirl={0.6} speed={0.25} grainOverlay={0.06} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%' }} />}
        <span className="absolute left-3 top-3 w-11 h-11 rounded-[14px] flex items-center justify-center text-white"
          style={{ background: dark ? 'rgba(255,255,255,0.2)' : 'rgba(20,24,40,0.32)', backdropFilter: 'blur(14px) saturate(160%)', WebkitBackdropFilter: 'blur(14px) saturate(160%)', boxShadow: 'inset 0 0 0 0.5px rgba(255,255,255,0.45), inset 0 1px 0 rgba(255,255,255,0.5)' }}>
          <Icon className="w-5 h-5" />
        </span>
        {active && <span className="absolute right-3 top-3 px-2.5 py-1 rounded-full text-[12px] font-semibold bg-white/90 text-black">In use</span>}
      </span>
      <span className="px-3 pt-3.5 pb-3 flex-1 flex flex-col">
        <span className="text-[17px] font-semibold tracking-[-0.015em] text-label">{title}</span>
        <span className="mt-1 text-[14px] text-label-2 leading-snug flex-1">{description}</span>
        <span className="mt-3 inline-flex items-center gap-1.5 text-[14px] font-medium text-blue">
          Try it <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-1" />
        </span>
      </span>
      {/* A soft light that follows the pointer. */}
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
        style={{ background: `radial-gradient(360px circle at var(--mx, 50%) var(--my, 50%), ${dark ? 'rgba(255,255,255,0.07)' : 'rgba(10,132,255,0.07)'}, transparent 45%)` }} />
    </motion.button>
  );
}
