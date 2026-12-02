/**
 * @license
 * SPDX-License-Identifier: BUSL-1.1
 */

// A small glass chart on each sample card's colour tile, hinting at what the dataset is about:
// churn draws a retention curve with customers leaving, SaaS grows revenue bars under a rising
// trend, maintenance runs a live sensor line that spikes over its warning level. Shapes only, no
// numbers: they are pictures of the idea, not results. Draws again when the card is pointed at.
import React from 'react';
import { motion, useReducedMotion } from 'motion/react';

const W = 160, H = 84;
const glass: React.CSSProperties = {
  background: 'rgba(255,255,255,0.16)', backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)',
  boxShadow: 'inset 0 0 0 0.5px rgba(255,255,255,0.55), 0 12px 30px -14px rgba(0,0,0,0.45)',
};
const draw = (reduce: boolean | null, delay = 0) => reduce ? {} : {
  initial: { pathLength: 0, opacity: 0 }, animate: { pathLength: 1, opacity: 1 },
  transition: { pathLength: { duration: 1.4, delay, ease: [0.22, 1, 0.36, 1] as [number, number, number, number] }, opacity: { duration: 0.3, delay } },
};

function Churn({ reduce }: { reduce: boolean | null }) {
  // Retention: steep at first, then levelling off; dots are customers, the fading ones leave.
  const curve = 'M8,14 C34,16 46,40 70,48 S120,58 152,60';
  return (
    <>
      <path d="M8,72 H152" stroke="rgba(255,255,255,0.35)" strokeWidth="1" />
      <motion.path d={`${curve} L152,72 L8,72 Z`} fill="rgba(255,255,255,0.16)" initial={reduce ? undefined : { opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.9, duration: 0.6 }} />
      <motion.path d={curve} fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" {...draw(reduce)} />
      {[[24, 20], [46, 34], [70, 48], [104, 55], [138, 59]].map(([x, y], i) => (
        <motion.circle key={x} cx={x} cy={y} r={3.2} fill="#fff" initial={reduce ? undefined : { scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.3 + i * 0.18, type: 'spring', stiffness: 400, damping: 14 }} />
      ))}
      {/* Customers leaving: dots that drift down and fade, again and again. */}
      {!reduce && [[40, 28, 0], [62, 42, 1.2], [88, 50, 2.4]].map(([x, y, d]) => (
        <motion.circle key={x} cx={x} r={2.4} fill="rgba(255,255,255,0.9)" initial={{ cy: y, opacity: 0 }} animate={{ cy: [y, y + 18], opacity: [0, 0.9, 0] }}
          transition={{ duration: 2.2, delay: 1.4 + d, repeat: Infinity, repeatDelay: 1.4, ease: 'easeIn' }} />
      ))}
    </>
  );
}

function Saas({ reduce }: { reduce: boolean | null }) {
  const bars = [22, 28, 26, 36, 42, 40, 52, 60];
  const step = (W - 24) / bars.length;
  const tops = bars.map((h, i) => [12 + i * step + step / 2, 74 - h] as const);
  const line = tops.map(([x, y], i) => `${i ? 'L' : 'M'}${x},${y - 8}`).join(' ');
  return (
    <>
      {bars.map((h, i) => (
        <motion.rect key={i} x={12 + i * step + 3} width={step - 6} rx={3} fill={i === bars.length - 1 ? '#fff' : 'rgba(255,255,255,0.55)'}
          initial={reduce ? { y: 74 - h, height: h } : { y: 74, height: 0 }} animate={{ y: 74 - h, height: h }}
          transition={{ delay: 0.1 + i * 0.07, type: 'spring', stiffness: 220, damping: 20 }} />
      ))}
      <motion.path d={line} fill="none" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" strokeDasharray="0" {...draw(reduce, 0.6)} />
      {!reduce && (
        <motion.circle cx={tops[tops.length - 1][0]} cy={tops[tops.length - 1][1] - 8} r={4} fill="#fff"
          animate={{ r: [4, 7, 4], opacity: [1, 0.5, 1] }} transition={{ duration: 1.8, repeat: Infinity, delay: 1.8 }} />
      )}
    </>
  );
}

function Hardware({ reduce }: { reduce: boolean | null }) {
  // A sensor reading: calm wobble, then a spike past the warning line, over and over (the line scrolls).
  const seg = 'M0,52 Q10,46 20,52 T40,52 T60,52 L68,50 L74,22 L80,54 Q90,48 100,52 T120,52 T140,52 T160,52';
  return (
    <>
      <line x1="6" x2="154" y1="32" y2="32" stroke="rgba(255,255,255,0.75)" strokeWidth="1.2" strokeDasharray="4 4" />
      <svg x="0" y="0" width={W} height={H} overflow="hidden">
        <motion.g animate={reduce ? undefined : { x: [0, -W] }} transition={{ duration: 6, repeat: Infinity, ease: 'linear' }}>
          <path d={seg} fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
          <path d={seg} transform={`translate(${W},0)`} fill="none" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
        </motion.g>
      </svg>
      {/* The alert light. */}
      <motion.circle cx={146} cy={16} r={5} fill="#FFD60A" animate={reduce ? undefined : { opacity: [1, 0.25, 1] }} transition={{ duration: 1.2, repeat: Infinity }} />
      <circle cx={146} cy={16} r={9} fill="none" stroke="rgba(255,214,10,0.5)" strokeWidth="1.5" />
    </>
  );
}

export default function SampleGraph({ id, replay }: { id: string; /** Changes to draw it again (on pointer enter). */ replay: number }) {
  const reduce = useReducedMotion();
  const Chart = id === 'saas' ? Saas : id === 'hardware' ? Hardware : Churn;
  return (
    <span aria-hidden="true" className="absolute right-3 bottom-3 w-[60%] max-w-[200px] rounded-2xl p-1.5" style={glass}>
      <svg key={replay} viewBox={`0 0 ${W} ${H}`} className="block w-full h-auto">
        <Chart reduce={reduce} />
      </svg>
    </span>
  );
}
