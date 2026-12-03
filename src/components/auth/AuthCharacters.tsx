/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The studio's six characters (Deepak's designs, drawn as vectors so they can move): an orange
// blob with glasses at a laptop, a sleepy purple block with headphones, a winking robot with an
// orbit ring, a smiling green triangle, a yellow one with a cap and a magnifier, and a dark
// terminal. They breathe, blink, follow the pointer, and react to the sign-in form.
import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';

export type Mood = 'idle' | 'watch' | 'typing' | 'busy' | 'error' | 'success';

type Look = { x: number; y: number };
const clampLook = (v: Look, r: number) => { const d = Math.hypot(v.x, v.y) || 1; const k = Math.min(1, d / 120) * r; return { x: (v.x / d) * k, y: (v.y / d) * k }; };

/** An eye: white, and a pupil that looks where the character looks. Blinks by itself. */
function Eye({ cx, cy, r = 9, pupil = 4.6, look, delay = 0, closed = false, shut = false, wide = false, fill = '#fff', pupilFill = '#1d1b2e' }: {
  cx: number; cy: number; r?: number; pupil?: number; look: Look; delay?: number; closed?: boolean; /** Eyes squeezed shut (no peeking). */ shut?: boolean; wide?: boolean; fill?: string; pupilFill?: string;
}) {
  const p = clampLook(look, r - pupil - 0.8);
  return (
    <g className="ac-blink" style={{ animationDelay: `${delay}s`, transformOrigin: `${cx}px ${cy}px` }}>
      {shut
        ? <path d={`M${cx - r},${cy - 1} Q${cx},${cy + 3} ${cx + r},${cy - 1}`} fill="none" stroke={pupilFill} strokeWidth={3.2} strokeLinecap="round" />
        : closed
        ? <path d={`M${cx - r},${cy} Q${cx},${cy + r * 0.9} ${cx + r},${cy}`} fill="none" stroke={pupilFill} strokeWidth={3.2} strokeLinecap="round" />
        : <>
            <circle cx={cx} cy={cy} r={wide ? r * 1.15 : r} fill={fill} />
            <motion.circle animate={{ cx: cx + p.x, cy: cy + p.y }} transition={{ type: 'spring', stiffness: 220, damping: 18 }} r={wide ? pupil * 0.8 : pupil} fill={pupilFill} />
          </>}
    </g>
  );
}

/** Moves a character gently from side to side, each at its own pace, so the group feels alive. */
function Wander({ children, dx, dur, delay = 0, off, dance = false, step = 0 }: {
  children: React.ReactNode; dx: number; dur: number; delay?: number; off: boolean; /** Celebrating: hop and sway to a beat. */ dance?: boolean; step?: number;
}) {
  const dir = step % 2 ? -1 : 1;
  return (
    <motion.g style={{ transformBox: 'fill-box', transformOrigin: '50% 100%' }}
      animate={dance ? { y: [0, -34, 0, -22, 0, -28, 0, -12, 0], rotate: [0, -9 * dir, 0, 9 * dir, 0, -7 * dir, 0, 5 * dir, 0], x: [0, 6 * dir, 0, -6 * dir, 0, 4 * dir, 0, 0, 0] }
        : off ? { x: 0, y: 0, rotate: 0 } : { x: [0, dx, 0, -dx * 0.6, 0], y: [0, -2, 0, -1, 0], rotate: 0 }}
      transition={dance ? { duration: 2, delay: step * 0.08, ease: 'easeInOut' } : off ? { duration: 0.4 } : { duration: dur, delay, repeat: Infinity, ease: 'easeInOut' }}>
      {children}
    </motion.g>
  );
}

const SPARKS = Array.from({ length: 22 }, (_, i) => {
  const a = (i / 22) * Math.PI * 2 - Math.PI / 2;
  const d = 190 + (i % 3) * 55;
  return { x: Math.cos(a) * d, y: Math.sin(a) * d * 0.7, c: ['#FFD60A', '#5EEAD4', '#A78BFA', '#FF7A2E', '#3CCB8E'][i % 5], star: i % 2 === 0, delay: (i % 4) * 0.04 };
});

/** A burst of sparkles and confetti for a success. */
function Celebrate() {
  return (
    <g pointerEvents="none">
      {SPARKS.map((p, i) => (
        <motion.g key={i} initial={{ x: 300, y: 220, scale: 0, opacity: 1, rotate: 0 }}
          animate={{ x: 300 + p.x, y: 200 + p.y, scale: [0, 2.2, 1.6], opacity: [1, 1, 0], rotate: p.star ? 180 : 140 }}
          transition={{ duration: 1.7, delay: p.delay, ease: [0.2, 0.8, 0.3, 1] }}>
          {p.star
            ? <path d="M0,-11 L3,-3 L11,0 L3,3 L0,11 L-3,3 L-11,0 L-3,-3 Z" fill={p.c} />
            : <rect x="-5" y="-3" width="10" height="6" rx="1.5" fill={p.c} />}
        </motion.g>
      ))}
    </g>
  );
}

/** A tear, sliding down from under an eye when something goes wrong. */
const Tear = ({ x, y }: { x: number; y: number }) => (
  <motion.path d={`M${x},${y} q-5,9 0,13 q5,-4 0,-13 Z`} fill="#7DD3FC" initial={{ opacity: 0, y: -4 }} animate={{ opacity: [0, 1, 1, 0], y: [-4, 0, 14, 22] }}
    transition={{ duration: 1.8, repeat: Infinity, repeatDelay: 0.4 }} />
);

/**
 * `progress` (0 to 1) is how far along the email field the typing is: while typing, the eyes
 * follow the letters from left to right.
 */
export default function AuthCharacters({ mood, progress = 0 }: { mood: Mood; progress?: number }) {
  const reduce = useReducedMotion();
  const box = useRef<SVGSVGElement | null>(null);
  const [pointer, setPointer] = useState<Look>({ x: 40, y: 10 });
  useEffect(() => {
    if (reduce) return;
    const move = (e: PointerEvent) => {
      const r = box.current?.getBoundingClientRect();
      if (!r) return;
      setPointer({ x: ((e.clientX - r.left) / r.width) * 600 - 300, y: ((e.clientY - r.top) / r.height) * 420 - 230 });
    };
    window.addEventListener('pointermove', move);
    return () => window.removeEventListener('pointermove', move);
  }, [reduce]);
  // Watching: everyone looks at the form (to the right). Typing: their eyes follow the letters along the
  // field. Otherwise they follow the pointer.
  const look: Look = mood === 'typing' ? { x: 90 + Math.min(1, progress) * 220, y: 70 - Math.min(1, progress) * 30 }
    : mood === 'watch' || mood === 'busy' ? { x: 200, y: 30 } : pointer;
  const happy = mood === 'success';
  // Signing in: they close their eyes (no peeking) until it's done.
  const shut = mood === 'busy';
  const scared = mood === 'error';
  // Success: a happy jump, twice. Error: a small shake, then they slump a little.
  const jump = { y: scared ? 6 : 0 };
  const shake = scared && !reduce ? { x: [0, -7, 7, -5, 5, 0] } : { x: 0 };
  const t = { duration: 0.5, ease: 'easeOut' as const };
  const dance = happy && !reduce;
  const still = !!reduce || happy || scared;

  return (
    <svg ref={box} viewBox="0 0 600 420" className="w-full h-auto select-none" role="img" aria-label="The studio's team of characters">
      <defs>
        <linearGradient id="ac-robot" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#A78BFA" /><stop offset="1" stopColor="#6366F1" /></linearGradient>
        <linearGradient id="ac-orange" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#FFA35C" /><stop offset="1" stopColor="#FF7A2E" /></linearGradient>
        <linearGradient id="ac-yellow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#FFE066" /><stop offset="1" stopColor="#F5C518" /></linearGradient>
        <linearGradient id="ac-green" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#7EE8B5" /><stop offset="1" stopColor="#3CCB8E" /></linearGradient>
        <linearGradient id="ac-purple" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#9B6BFF" /><stop offset="1" stopColor="#7C4DF0" /></linearGradient>
        <radialGradient id="ac-floor" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stopColor="#7C6CF0" stopOpacity="0.35" /><stop offset="1" stopColor="#7C6CF0" stopOpacity="0" /></radialGradient>
        <filter id="ac-soft" x="-20%" y="-20%" width="140%" height="140%"><feDropShadow dx="0" dy="6" stdDeviation="6" floodColor="#2a1f5c" floodOpacity="0.22" /></filter>
      </defs>
      <style>{`
        .ac-breathe { transform-box: fill-box; transform-origin: 50% 100%; animation: ac-breathe 4.2s ease-in-out infinite; }
        .ac-float { animation: ac-float 5.5s ease-in-out infinite; }
        .ac-ring { transform-box: fill-box; transform-origin: 50% 50%; animation: ac-ring 9s linear infinite; }
        .ac-blink { animation: ac-blink 5.2s infinite; }
        @keyframes ac-breathe { 0%,100% { transform: scale(1,1); } 50% { transform: scale(1.015,1.035); } }
        @keyframes ac-float { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-10px); } }
        @keyframes ac-ring { to { stroke-dashoffset: -600; } }
        @keyframes ac-blink { 0%, 93%, 100% { transform: scaleY(1); } 95% { transform: scaleY(0.08); } }
        @media (prefers-reduced-motion: reduce) { .ac-breathe, .ac-float, .ac-ring, .ac-blink { animation: none; } }
      `}</style>

      <ellipse cx="300" cy="384" rx="290" ry="30" fill="url(#ac-floor)" />
      <rect x="40" y="378" width="520" height="12" rx="6" fill="#CFC8F5" opacity="0.55" />

      <motion.g animate={{ ...jump, ...shake }} transition={t}>
        {/* Terminal: tall, dark, pixel eyes. */}
        <Wander dx={4} dur={7} delay={0.5} off={still} dance={dance} step={4}><g className="ac-breathe" style={{ animationDelay: '-1.2s' }} filter="url(#ac-soft)">
          <rect x="468" y="148" width="98" height="232" rx="20" fill="#211A35" />
          <g className="ac-blink" style={{ animationDelay: '1.7s', transformOrigin: '517px 196px' }}>
            {[[492, 186], [530, 186]].map(([x, y]) => <g key={x}>
              <rect x={x + (shut ? 0 : clampLook(look, 3).x)} y={y + (shut ? 6 : clampLook(look, 3).y)} width="14" height={shut ? 3 : 14} rx="1.5" fill="#5EEAD4" />
              {!scared && !shut && <rect x={x + 4 + clampLook(look, 3).x} y={y + 14 + clampLook(look, 3).y} width="6" height="6" fill="#5EEAD4" />}
            </g>)}
          </g>
          <rect x="484" y="244" width="66" height="40" rx="10" fill="#33294F" />
          <text x="495" y="271" fill="#C4B5FD" fontFamily="ui-monospace, Menlo, monospace" fontSize="18" fontWeight="700">{mood === 'typing' ? '>_|' : happy ? ':)' : scared ? ':(' : '>_'}</text>
        </g></Wander>

        {/* Purple block with headphones: sleepy unless something happens. */}
        <Wander dx={5} dur={8.5} delay={1.4} off={still} dance={dance} step={1}><g className="ac-breathe" style={{ animationDelay: '-2.4s' }} filter="url(#ac-soft)">
          <rect x="168" y="172" width="132" height="208" rx="28" fill="url(#ac-purple)" />
          <path d="M160,224 C160,150 308,150 308,224" fill="none" stroke="#2A2140" strokeWidth="12" strokeLinecap="round" />
          <rect x="146" y="208" width="30" height="50" rx="12" fill="#2A2140" />
          <rect x="292" y="208" width="30" height="50" rx="12" fill="#2A2140" />
          <g fill="#C4B5FD">{[[156, 238, 5], [162, 232, 11], [168, 226, 17]].map(([x, y, h]) => <rect key={x} x={x} y={y} width="4" height={h} rx="1" />)}</g>
          {[[214, 238], [258, 238]].map(([cx, cy], i) => (
            <g key={cx}>
              <Eye cx={cx} cy={cy} r={11} pupil={5} look={look} delay={0.6 + i * 0.05} closed={happy} shut={shut} wide={scared} />
              {/* Sleepy lids, lifted when it pays attention. */}
              {!happy && !scared && mood === 'idle' && <path d={`M${cx - 12},${cy - 1} L${cx + 12},${cy - 1} L${cx + 12},${cy - 12} L${cx - 12},${cy - 12} Z`} fill="#8A5CF8" />}
            </g>
          ))}
          <path d={happy ? 'M222,272 q14,12 28,0' : scared ? 'M224,280 q12,-8 24,0' : 'M228,274 q8,4 16,0'} stroke="#2A2140" strokeWidth="3.5" strokeLinecap="round" fill="none" />
          {scared && !reduce && <Tear x={258} y={252} />}
        </g></Wander>

        {/* Robot: floating head with a screen face and an orbit ring. */}
        <Wander dx={0} dur={1} off dance={dance} step={5}><g className="ac-float">
          <path d="M318,190 C318,250 382,250 382,190 L398,380 L302,380 Z" fill="#B9AAF7" opacity="0.45" />
          <g filter="url(#ac-soft)">
            <rect x="262" y="62" width="176" height="132" rx="44" fill="url(#ac-robot)" />
            <rect x="282" y="80" width="136" height="96" rx="30" fill="#17112E" />
            {shut
              ? <g stroke="#F5F3FF" strokeWidth="5" strokeLinecap="round" fill="none"><path d="M312,116 q12,6 24,0" /><path d="M366,116 q12,6 24,0" /><path d="M340,148 h20" /></g>
              : <>
                  <motion.rect animate={{ x: 318 + clampLook(look, 4).x, y: (happy ? 108 : 104) + clampLook(look, 4).y, height: happy ? 8 : 26 }} width="12" rx="6" fill="#F5F3FF" />
                  {scared
                    ? <circle cx={384 + clampLook(look, 4).x} cy={116} r={10} fill="none" stroke="#F5F3FF" strokeWidth="5" />
                    : <motion.path animate={{ d: `M${370 + clampLook(look, 4).x},${116 + clampLook(look, 4).y} q12,-10 24,0` }} stroke="#F5F3FF" strokeWidth="5" strokeLinecap="round" fill="none" />}
                  <path d={scared ? 'M336,152 q14,-8 28,0' : 'M334,146 q16,14 32,0'} stroke="#F5F3FF" strokeWidth="5" strokeLinecap="round" fill="none" />
                </>}
          </g>
          <ellipse cx="350" cy="134" rx="128" ry="26" transform="rotate(-10 350 134)" fill="none" stroke="#E9E5FF" strokeOpacity="0.9" strokeWidth="4" strokeDasharray="420 180" className="ac-ring" />
          <rect x="248" y="96" width="22" height="22" rx="4" fill="#7C6CF0" transform="rotate(20 259 107)" />
          <rect x="434" y="40" width="26" height="26" rx="5" fill="#6D5BEA" transform="rotate(-14 447 53)" />
        </g></Wander>

        {/* Yellow with a cap and a magnifier: leans in when you type. */}
        <Wander dx={6} dur={6.5} delay={0.2} off={still} dance={dance} step={3}><motion.g animate={{ rotate: mood === 'typing' ? -6 : happy ? [0, -10, 8, 0] : 0 }} style={{ transformOrigin: '470px 380px' }} transition={{ type: 'spring', stiffness: 160, damping: 14 }}>
          <g className="ac-breathe" style={{ animationDelay: '-0.6s' }} filter="url(#ac-soft)">
            <rect x="404" y="228" width="112" height="152" rx="56" fill="url(#ac-yellow)" />
            <path d="M408,272 C408,210 512,210 512,272 Z" fill="#E3A90E" />
            <path d="M486,262 L548,268 Q552,276 540,280 L496,276 Z" fill="#C98D06" />
            <Eye cx={440} cy={300} r={9} pupil={4.4} look={look} delay={2.3} closed={happy} shut={shut} wide={scared} />
            <path d={happy ? 'M436,330 q14,12 28,0' : scared ? 'M440,334 q10,-6 20,0' : 'M438,330 q12,8 24,0'} stroke="#3B2A00" strokeWidth="3.5" strokeLinecap="round" fill="none" />
            <g fill="#C98D06" opacity="0.6">{[[452, 350, 8], [462, 344, 14], [472, 338, 20]].map(([x, y, h]) => <rect key={x} x={x} y={y} width="6" height={h} rx="1.5" />)}</g>
          </g>
          <g>
            <line x1="508" y1="320" x2="528" y2="344" stroke="#2A2140" strokeWidth="7" strokeLinecap="round" />
            <circle cx="494" cy="302" r="22" fill="#FFF8DB" fillOpacity="0.55" stroke="#2A2140" strokeWidth="6" />
            <Eye cx={494} cy={302} r={11} pupil={6} look={look} delay={2.3} closed={happy} shut={shut} />
          </g>
        </motion.g></Wander>

        {/* Orange blob with glasses, at a laptop. */}
        <Wander dx={0} dur={1} off dance={dance} step={0}><g className="ac-breathe" style={{ animationDelay: '-3s' }} filter="url(#ac-soft)">
          <path d="M28,380 C28,262 92,222 152,222 C212,222 276,262 276,380 Z" fill="url(#ac-orange)" />
          {[[118, 292], [176, 292]].map(([cx, cy], i) => (
            <g key={cx}>
              <circle cx={cx} cy={cy} r={21} fill="#FFE2CC" fillOpacity="0.4" stroke="#3A2414" strokeWidth="4" />
              <Eye cx={cx} cy={cy} r={8} pupil={4.6} look={look} delay={3.1 + i * 0.04} closed={happy} shut={shut} wide={scared} fill="transparent" pupilFill="#3A2414" />
            </g>
          ))}
          <line x1="139" y1="292" x2="155" y2="292" stroke="#3A2414" strokeWidth="4" />
          {happy
            ? <path d="M132,328 q16,18 32,0 Z" fill="#3A2414" />
            : scared ? <path d="M134,340 q14,-12 28,0" stroke="#3A2414" strokeWidth="4" strokeLinecap="round" fill="none" />
            : <ellipse cx="148" cy={332} rx={7} ry={8} fill="#3A2414" />}
          {scared && !reduce && <Tear x={186} y={314} />}
        </g></Wander>

        {/* Green triangle: the happy one. */}
        <Wander dx={5} dur={7.5} delay={2.2} off={still} dance={dance} step={2}><g className="ac-breathe" style={{ animationDelay: '-1.8s' }}>
          <path d="M290,370 L352,262 L414,370 Z" fill="url(#ac-green)" stroke="url(#ac-green)" strokeWidth="26" strokeLinejoin="round" filter="url(#ac-soft)" />
          {scared
            ? <><Eye cx={336} cy={330} r={6} pupil={3} look={look} wide /><Eye cx={368} cy={330} r={6} pupil={3} look={look} wide /></>
            : <><path d="M328,330 q8,-9 16,0" stroke="#14532D" strokeWidth="4" strokeLinecap="round" fill="none" /><path d="M360,330 q8,-9 16,0" stroke="#14532D" strokeWidth="4" strokeLinecap="round" fill="none" /></>}
          <path d={scared ? 'M342,356 q10,-8 20,0' : happy ? 'M338,348 q14,16 28,0' : 'M342,350 q10,9 20,0'} stroke="#14532D" strokeWidth="4" strokeLinecap="round" fill="none" />
          {scared && !reduce && <Tear x={372} y={338} />}
        </g></Wander>

        {/* The laptop, in front. */}
        <g filter="url(#ac-soft)">
          <path d="M96,334 L222,334 L232,380 L86,380 Z" fill="#3B2F66" />
          <rect x="72" y="376" width="176" height="10" rx="5" fill="#2A2150" />
          <text x="138" y="364" fill="#C4B5FD" fontFamily="ui-monospace, Menlo, monospace" fontSize="17" fontWeight="700">&lt;/&gt;</text>
        </g>
      </motion.g>
      <AnimatePresence>{happy && !reduce && <Celebrate key="yay" />}</AnimatePresence>
    </svg>
  );
}
