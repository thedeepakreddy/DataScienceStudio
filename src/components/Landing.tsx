/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ArrowUpRight, ChevronDown, ChevronRight, Eye, MessageSquareText, ShieldCheck, Users } from 'lucide-react';
import { AGENTS } from '../swarm/agents';
import { STAGES, STAGE_ORDER } from '../stages';
import { CAPABILITIES as ENGINE_CAPABILITIES } from '../engine/contract.generated';
import { demoResults } from './welcomeDemo';
import AppIcon from './AppIcon';
import { BoardPanel, ChatPanel, CleanPanel, CountUp, DashboardPanel, EnginePanel, Reveal } from './landingPanels';
import { ClaudeInside, FinalCta, Plans, Problems, Standout, type PlanId } from './landingSections';
import { CursorGlyph } from './AgentCursor';
import type { AgentRole } from '../swarm/agents';
import { ThinkingOrb } from 'thinking-orbs';
import { AnimatePresence } from 'motion/react';
import SignInScreen from './auth/SignInScreen';
import { LinkedinLink, SupportLink } from './SupportLink';
import { COPYRIGHT, GUIDES, LEGAL, PRODUCTS } from './footerLinks';
import type { SessionInfo } from './AccountSheet';
import { importWithRetry } from '../utils/chunkLoad';
import type { OrbState } from 'thinking-orbs';

// The front page. A dark, premium page that sells the studio in one scroll: a headline with a
// typed word, the agents at work in live panels, the problems it solves, what sets it apart,
// Claude inside, the agents, the seven steps, big numbers, and the plans (Free now; Pro and Ultra
// can be reserved before payments exist). The selling sections live in landingSections.tsx.
// Every number on it is computed (the 20-row demo in welcomeDemo.ts) or counted
// from the code (agents, steps, engine analyses); nothing is made up.
// "Try for free" signs people in first, then opens the studio; signed in, it reads "Open Studio".

const ENGINE_COUNT = Object.keys(ENGINE_CAPABILITIES).length;
const AGENT_COUNT = Object.keys(AGENTS).length;
const WORDS = ['clean', 'test', 'model', 'forecast', 'explain', 'report'];
const LP_SANS = '"Geist", "Inter", -apple-system, BlinkMacSystemFont, sans-serif';
const still = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const C = {
  bg: '#0a0a0a',
  card: 'rgba(20,20,20,0.82)',
  line: 'rgba(255,255,255,0.07)',
  pill: '#1d1d1d',
  text: '#f5f5f5',
  mute: '#8b8b8b',
  dim: '#5c5c5c',
  green: '#7ee787',
  red: '#ff7b72',
  blue: '#79c0ff',
  amber: '#ffa657',
};

/** The typed word in the headline, on its underline. */
function TypedWord() {
  const [text, setText] = useState(still() ? WORDS[0] : '');
  useEffect(() => {
    if (still()) return;
    let i = 0, k = 0, deleting = false, alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      if (!alive) return;
      const word = WORDS[i];
      if (!deleting) {
        k++;
        setText(word.slice(0, k));
        if (k === word.length) { deleting = true; timer = setTimeout(tick, 1700); return; }
        timer = setTimeout(tick, 95);
      } else {
        k--;
        setText(word.slice(0, k));
        if (k === 0) { deleting = false; i = (i + 1) % WORDS.length; timer = setTimeout(tick, 280); return; }
        timer = setTimeout(tick, 45);
      }
    };
    timer = setTimeout(tick, 600);
    return () => { alive = false; clearTimeout(timer); };
  }, []);
  return (
    <span className="relative inline-block align-baseline text-left" style={{ minWidth: '3.4em' }}>
      <span>{text}</span><span className="lp-caret" aria-hidden="true" />
      <span aria-hidden="true" className="absolute left-0 right-0" style={{ bottom: '-0.04em', height: 3, borderRadius: 2, background: '#4a4a4a' }} />
    </span>
  );
}

/** The Ask AI orb's real states, as the studio uses them (Orb.tsx). */
const ORB_STATES: Array<[OrbState, string]> = [
  ['breathing', 'Waiting for your goal'],
  ['weaving', 'Turning your goal into a plan'],
  ['working', 'Running an analysis'],
  ['solving', 'Training a model'],
  ['composing', 'Writing the report'],
];

function AskOrb() {
  const [k, setK] = useState(0);
  useEffect(() => {
    if (still()) return;
    const t = setInterval(() => setK(i => (i + 1) % ORB_STATES.length), 3200);
    return () => clearInterval(t);
  }, []);
  const [state, caption] = ORB_STATES[k];
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
      <div className="absolute rounded-full" style={{ width: '58%', height: '58%', background: 'radial-gradient(circle, rgba(5,5,8,1) 0%, rgba(5,5,8,0.92) 50%, rgba(5,5,8,0) 74%)' }} />
      <div style={{ transform: 'scale(2.6)', filter: 'drop-shadow(0 0 14px rgba(255,255,255,0.25))' }}>
        <ThinkingOrb state={state} size={64} theme="dark" aria-label={caption} />
      </div>
      <p key={k} className="lp-in absolute bottom-[22%] text-[12.5px] tracking-wide" style={{ color: 'rgba(255,255,255,0.62)' }}>{caption}</p>
    </div>
  );
}

/** A light inside a glass sphere: points in a slowly turning ball, with a coloured rim. */
function LiquidSphere({ size = 300 }: { size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    cv.width = size * dpr; cv.height = size * dpr;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);
    const R = size / 2;
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const pts = Array.from({ length: 900 }, () => {
      const u = rnd() * 2 - 1, th = rnd() * Math.PI * 2, r = Math.cbrt(rnd()) * 0.98;
      const s = Math.sqrt(1 - u * u);
      return { x: r * s * Math.cos(th), y: r * u, z: r * s * Math.sin(th), b: 0.35 + rnd() * 0.65, hue: rnd() };
    });
    const tint = (h: number) => (h < 0.06 ? '255,120,120' : h < 0.12 ? '120,170,255' : h < 0.16 ? '140,255,170' : '255,255,255');
    let a = 0, raf = 0;
    const draw = () => {
      ctx.clearRect(0, 0, size, size);
      ctx.save();
      ctx.beginPath(); ctx.arc(R, R, R - 2, 0, Math.PI * 2); ctx.clip();
      const bg = ctx.createRadialGradient(R * 0.8, R * 0.7, R * 0.1, R, R, R);
      bg.addColorStop(0, '#11121a'); bg.addColorStop(0.75, '#050507'); bg.addColorStop(1, '#0d0d14');
      ctx.fillStyle = bg; ctx.fillRect(0, 0, size, size);
      const ca = Math.cos(a), sa = Math.sin(a), tilt = 0.35, ct = Math.cos(tilt), st = Math.sin(tilt);
      for (const p of pts) {
        const x = p.x * ca + p.z * sa, z0 = -p.x * sa + p.z * ca;
        const y = p.y * ct - z0 * st, z = p.y * st + z0 * ct;
        const persp = 1 + z * 0.12;
        const px = R + x * R * 0.9 * persp, py = R + y * R * 0.9 * persp;
        const alpha = Math.max(0.06, Math.min(0.85, (z + 1.1) / 2.3)) * p.b;
        const rad = Math.max(0.45, 1.25 * persp * p.b * (p.b > 0.93 ? 1.8 : 1));
        ctx.fillStyle = `rgba(${tint(p.hue)},${alpha})`;
        ctx.beginPath(); ctx.arc(px, py, rad, 0, Math.PI * 2); ctx.fill();
      }
      // A soft highlight, like light caught in glass.
      const hl = ctx.createRadialGradient(R * 1.5, R * 0.55, 0, R * 1.5, R * 0.55, R * 0.35);
      hl.addColorStop(0, 'rgba(255,255,255,0.55)'); hl.addColorStop(0.15, 'rgba(255,240,210,0.18)'); hl.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = hl; ctx.fillRect(0, 0, size, size);
      ctx.restore();
      if (!still()) { a += 0.0026; raf = requestAnimationFrame(draw); }
    };
    draw();
    return () => cancelAnimationFrame(raf);
  }, [size]);
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <canvas ref={ref} style={{ width: size, height: size }} className="absolute inset-0" aria-hidden="true" />
      {/* The rim: a thin ring of split colour, as glass bends light at its edge. */}
      <div aria-hidden="true" className="absolute inset-0 rounded-full pointer-events-none lp-rim" />
      <AskOrb />
      <div aria-hidden="true" className="absolute inset-0 rounded-full pointer-events-none" style={{ boxShadow: 'inset 0 0 40px rgba(255,255,255,0.06), inset 0 0 2px rgba(255,255,255,0.35)' }} />
    </div>
  );
}

function Card({ children, className = "", style }: { children: React.ReactNode; className?: string; style?: React.CSSProperties; key?: React.Key }) {
  return <div className={`relative overflow-hidden rounded-[22px] lp-glass ${className}`} style={{ background: C.card, ...style }}>{children}</div>;
}

function CardFoot({ label, onExplore }: { label: string; onExplore: () => void }) {
  return (
    <div className="absolute left-0 right-0 bottom-0 px-6 pb-5 pt-10 flex items-end justify-between" style={{ background: `linear-gradient(to top, ${C.card} 55%, transparent)` }}>
      <span className="text-[20px] font-semibold" style={{ color: C.text, fontFamily: 'var(--font-display)' }}>{label}</span>
      <button type="button" onClick={onExplore} className="lp-link text-[17px] inline-flex items-center gap-1.5">Explore <ArrowRight className="w-4 h-4" /></button>
    </div>
  );
}

/** Text as separate letters (words kept together), for the scroll motion to move. */
function Split({ text, className = '' }: { text: string; className?: string }) {
  return (
    <span className={className} aria-label={text}>
      {text.split(' ').map((w, wi, arr) => (
        <span key={wi} className="inline-block whitespace-nowrap" aria-hidden="true">
          {[...w].map((ch, ci) => <span key={ci} className="lp-char">{ch}</span>)}
          {wi < arr.length - 1 && <span className="lp-char">&nbsp;</span>}
        </span>
      ))}
    </span>
  );
}

/** What the agents do (formerly the separate welcome). */
const TEAM_POINTS = [
  { Icon: MessageSquareText, text: 'Give them a goal in plain words: “find why customers leave and build a dashboard”.' },
  { Icon: Users, text: 'They plan it, split it across specialists and do the work in your studio, step by step, in order.' },
  { Icon: Eye, text: 'You watch every step, and can pause, stop or undo any of it.' },
  { Icon: ShieldCheck, text: 'They check each other: a verifier recomputes the results, so nothing is made up.' },
];

/** The team: what they do, and every specialist in their colour. */
function Team({ demo }: { demo: ReturnType<typeof demoResults> }) {
  return (
    <section id="lp-team" data-scene="2" data-cursor-scene="team" className="relative z-10 mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8 mt-40 grid grid-cols-1 lg:grid-cols-[1fr_1.15fr] gap-12 items-start scroll-mt-24">
      <div data-reveal>
        <p className="font-eyebrow text-[15px] sm:text-[16px] tracking-[0.22em] uppercase" style={{ color: C.mute }}>Your AI team, powered by <span style={{ color: '#F0A27F' }}>Claude</span></p>
        <h2 data-skew className="mt-6 font-semibold leading-[1.0]" style={{ fontSize: 'clamp(40px, 5.4vw, 80px)', letterSpacing: '-0.03em' }}>{AGENT_COUNT} specialists, <em className="font-normal italic" style={{ fontFamily: 'var(--font-display)', color: '#E9D7B8' }}>right on your page</em>.</h2>
        <ul className="mt-9 space-y-5">
          {TEAM_POINTS.map(({ Icon, text }) => (
            <li key={text} className="flex items-start gap-4 text-[17px] sm:text-[18px] leading-relaxed" style={{ color: '#d6d6d6' }}>
              <Icon className="mt-1 w-6 h-6 shrink-0" style={{ color: '#E9D7B8' }} strokeWidth={1.6} />
              <span>{text}</span>
            </li>
          ))}
        </ul>
        <p className="mt-8 text-[16px]" style={{ color: C.mute }}>To give them a task in the studio, tap <span style={{ color: '#E9D7B8' }}>Ask AI</span>, the floating button.</p>
      </div>
      <div data-tilt style={{ perspective: 1400 }}><BoardPanel demo={demo} /></div>
      <div className="lg:col-span-2 flex flex-wrap gap-2.5" style={{ perspective: 1200 }}>
        {(Object.keys(AGENTS) as AgentRole[]).map(role => (
          <div key={role} data-burst data-agent-chip={AGENTS[role].name} title={AGENTS[role].focus}
            className="lp-chip lp-glass rounded-full pl-2.5 pr-4 py-2 flex items-center gap-2.5 text-[15px]" style={{ background: C.card }}>
            <span className="w-3 h-3 rounded-full shrink-0" style={{ background: AGENTS[role].color, boxShadow: `0 0 14px ${AGENTS[role].color}` }} />
            <span>{AGENTS[role].name}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

const PAGE_CURSORS: AgentRole[] = ['orchestrator', 'statistician', 'ml_engineer', 'verifier', 'data_engineer'];

/** The agents' cursors on the page itself; the scroll motion sends them to each section. */
function PageCursors() {
  return (
    <div aria-hidden="true" className="fixed inset-0 z-[35] pointer-events-none overflow-hidden">
      {PAGE_CURSORS.map(role => (
        <div key={role} data-page-cursor={role} className="fixed left-0 top-0 will-change-transform" style={{ transform: 'translate3d(-120px,-120px,0)' }}>
          <CursorGlyph color={AGENTS[role].color} variant="solid" size={22} />
          <span className="lp-tag" style={{ '--c': AGENTS[role].color } as React.CSSProperties}><span className="lp-tag-name">{AGENTS[role].name}</span><span className="lp-tag-say" data-say /></span>
        </div>
      ))}
    </div>
  );
}

export default function Landing({ onStart, session }: { onStart: () => void; /** Who is here (undefined while it loads). */ session?: SessionInfo | null }) {
  // Signed in: straight to the studio. Otherwise sign in first (when this studio offers a way to).
  const signedIn = !!session?.signedIn;
  const canSignIn = !!(session && (session.signIn?.google || session.signIn?.github || session.signIn?.email || session.sso));
  const cta = signedIn ? 'Open Studio' : 'Try for free';
  // Sign-in sheet: where to come back to afterwards (the studio, or the plans to finish a reservation).
  const [signInTo, setSignInTo] = useState<string | null>(null);
  const [returningPlan] = useState<PlanId | null>(() => {
    const p = new URLSearchParams(window.location.search).get('reserve');
    return p === 'pro' || p === 'team' ? p : null;
  });
  const [reserved, setReserved] = useState<PlanId | null>(null);
  const [planBusy, setPlanBusy] = useState(false);
  const [planNote, setPlanNote] = useState<string | null>(null);
  const demo = useMemo(() => demoResults(), []);
  const [menu, setMenu] = useState(false);
  const [leaving, setLeaving] = useState(false);
  // The opening: the 3D field gathers and bursts behind the page, which is visible from the first
  // moment (content never waits for the intro: crawlers, slow phones and failed WebGL all see it).
  // 'done' only tells the motion that the burst is over (the hero's agents arrive then).
  const [intro, setIntro] = useState<'playing' | 'done'>(() => (still() ? 'done' : 'playing'));
  const skipRef = useRef<() => void>(() => setIntro('done'));
  const scroller = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  // The 3D field and the scroll choreography load on their own (three.js and GSAP).
  useEffect(() => {
    const root = scroller.current, cv = canvas.current;
    if (!root || !cv) return;
    let cancelled = false, cleanup = () => {};
    const css = getComputedStyle(document.documentElement);
    const colors = Object.values(AGENTS).map(a => css.getPropertyValue(a.color.replace(/^var\((--[^,)]+).*$/, '$1')).trim()).filter(Boolean);
    const phone = window.innerWidth < 768;
    // ?lpintro=0.2 plays the intro in slow motion (for checking it frame by frame).
    const introSpeed = Math.min(1, Math.max(0.05, Number(new URLSearchParams(window.location.search).get('lpintro')) || 1));
    const reveal = () => { if (!cancelled) setIntro('done'); };
    // If anything goes wrong or is slow, the burst is marked over anyway: 12 s to start,
    // then at most 9.5 s (the page itself is visible all along).
    let safety = setTimeout(reveal, 12000);
    Promise.all([importWithRetry(() => import('./landingScene')), importWithRetry(() => import('./landingMotion')), importWithRetry(() => import('./landingGpu'))]).then(async ([{ createDataField }, { initLandingMotion }, gpuMod]) => {
      if (cancelled) return;
      const calm = still();
      let field: import('./landingScene').DataField | null = null;
      let gpu: import('./landingGpu').GpuField | null = null;
      if (!calm && gpuMod.gpuFieldSupported()) {
        try {
          const tier = gpuMod.gpuTier();
          const forced = Number(new URLSearchParams(window.location.search).get('lpsize')) || 0;
          gpu = await gpuMod.createGpuField(cv, { size: forced ? Math.min(256, Math.max(32, forced)) : tier === 'high' ? 256 : tier === 'low' ? 128 : 72, r: demo.r, agentColors: colors, intro: true, bloom: tier === 'high' || new URLSearchParams(window.location.search).get('lpbloom') === '1', onIntroDone: reveal, introSpeed });
          field = gpu;
        } catch (err) { console.warn('GPU field unavailable, using the simple field.', err); gpu = null; }
      }
      if (cancelled) { gpu?.dispose(); return; }
      clearTimeout(safety);
      safety = setTimeout(reveal, 9500 / introSpeed);
      if (!field) {
        try { field = createDataField(cv, { count: phone ? 2600 : 6000, r: demo.r, agentColors: colors, still: calm }); } catch { field = null; }
        reveal();
      }
      root.dataset.engine = gpu ? 'gpu' : field ? 'simple' : 'none';
      skipRef.current = () => { if (gpu) gpu.skipIntro(); else reveal(); };
      if (returningPlan) skipRef.current();   // back from signing in to reserve a plan: no intro
      const ndc = (e: PointerEvent) => [(e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1] as const;
      const onResize = () => field?.resize();
      const onMove = (e: PointerEvent) => { const [x, y] = ndc(e); field?.setPointer(x, y); };
      const onLeave = () => { field?.setPointer(null, null); gpu?.hold(false); };
      // Click anywhere on the page (not on a control): a shockwave. Hold: a black hole that explodes on release.
      let downAt = 0, holdTimer: ReturnType<typeof setTimeout> | null = null, holding = false;
      const interactive = (e: Event) => !!(e.target as HTMLElement | null)?.closest('a,button,input,textarea,select,[role=tab],[role=menu],pre');
      const onDown = (e: PointerEvent) => {
        if (!gpu || interactive(e) || e.button > 0) return;
        downAt = performance.now();
        const [x, y] = ndc(e);
        holdTimer = setTimeout(() => { holding = true; gpu?.hold(true, x, y); }, 180);
      };
      const onUp = (e: PointerEvent) => {
        if (!gpu || !downAt) return;
        if (holdTimer) clearTimeout(holdTimer);
        const [x, y] = ndc(e);
        if (holding) gpu.hold(false, x, y);
        else if (performance.now() - downAt < 400) gpu.shock(x, y, 1.4);
        holding = false; downAt = 0;
      };
      // Full brightness in the hero; calmer behind the rest of the page so text stays readable.
      const onScroll = () => gpu?.setDim(root.scrollTop < window.innerHeight * 0.5 ? 1 : 0.8);
      root.addEventListener('scroll', onScroll, { passive: true });
      window.addEventListener('resize', onResize);
      root.addEventListener('pointermove', onMove);
      root.addEventListener('pointerleave', onLeave);
      root.addEventListener('pointerdown', onDown);
      window.addEventListener('pointerup', onUp);
      // Panels pull streams of particles to trace their borders: the three most on screen.
      gpu?.setRects(() => {
        const vh = window.innerHeight;
        return [...root.querySelectorAll<HTMLElement>('[data-stream]')]
          .map(el => el.getBoundingClientRect())
          .filter(r => r.bottom > 0 && r.top < vh && r.width > 0)
          .sort((a, b) => Math.abs(a.top + a.height / 2 - vh / 2) - Math.abs(b.top + b.height / 2 - vh / 2))
          .slice(0, 3);
      });
      const stopMotion = calm ? () => {} : initLandingMotion(root, field, { cursors: window.innerWidth >= 900, gpu });
      cleanup = () => {
        clearTimeout(safety);
        stopMotion();
        window.removeEventListener('resize', onResize); window.removeEventListener('pointerup', onUp);
        root.removeEventListener('scroll', onScroll); root.removeEventListener('pointermove', onMove); root.removeEventListener('pointerleave', onLeave); root.removeEventListener('pointerdown', onDown);
        field?.dispose();
      };
    }).catch(err => { console.error('Front page motion failed', err); reveal(); });
    return () => { cancelled = true; clearTimeout(safety); cleanup(); };
    // Set up once for the page's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const enter = useCallback(() => { setLeaving(true); setTimeout(onStart, 380); }, [onStart]);
  const start = useCallback(() => { if (!signedIn && canSignIn) setSignInTo('/?studio=1'); else enter(); }, [signedIn, canSignIn, enter]);
  const goTo = useCallback((id: string) => scroller.current?.querySelector(`#${id}`)?.scrollIntoView({ behavior: still() ? 'auto' : 'smooth', block: 'start' }), []);

  // Plans: what this person reserved, and reserving or cancelling (signed in; otherwise sign in first and come back).
  useEffect(() => {
    if (!signedIn) return;
    let live = true;
    fetch('/api/plans/reservation', { credentials: 'same-origin' }).then(r => r.json()).then(r => { if (live && (r?.plan === 'pro' || r?.plan === 'team')) setReserved(r.plan); }).catch(() => undefined);
    return () => { live = false; };
  }, [signedIn]);
  const sendReservation = useCallback(async (plan: PlanId | null) => {
    setPlanBusy(true);
    try {
      const r = await fetch('/api/plans/reserve', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ plan }) });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body?.error || 'That didn’t work. Please try again.');
      setReserved(body.plan ?? null);
      setPlanNote(plan ? `You’re on the list for ${plan === 'pro' ? 'Pro' : 'Ultra'}. Nothing to pay now.` : 'Your reservation is cancelled.');
    } catch (err) {
      setPlanNote((err as Error).message);
    } finally {
      setPlanBusy(false);
    }
  }, []);
  const reserve = useCallback((plan: PlanId) => {
    if (signedIn) return void sendReservation(plan);
    if (canSignIn) return setSignInTo(`/?reserve=${plan}`);
    setPlanNote('Reserving a plan needs a sign-in, which isn’t set up on this studio.');
  }, [signedIn, canSignIn, sendReservation]);
  // Back from signing in to reserve: finish it, tidy the address and show the plans.
  useEffect(() => {
    if (!returningPlan || !signedIn) return;
    window.history.replaceState(null, '', window.location.pathname);
    const send = setTimeout(() => void sendReservation(returningPlan), 0);
    const show = setTimeout(() => goTo('lp-plans'), 600);
    return () => { clearTimeout(send); clearTimeout(show); };
  }, [returningPlan, signedIn, sendReservation, goTo]);

  useEffect(() => {
    if (intro !== 'playing') return;
    const skip = () => skipRef.current();
    window.addEventListener('keydown', skip);
    window.addEventListener('wheel', skip, { passive: true });
    window.addEventListener('touchmove', skip, { passive: true });
    return () => { window.removeEventListener('keydown', skip); window.removeEventListener('wheel', skip); window.removeEventListener('touchmove', skip); };
  }, [intro]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setMenu(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const navItems: Array<[string, string]> = [['Why', 'lp-problems'], ['Features', 'lp-standout'], ['Claude', 'lp-claude'], ['Agents', 'lp-team'], ['How it works', 'lp-steps'], ['Pricing', 'lp-plans']];

  return (
    <div ref={scroller} role="dialog" aria-modal="true" aria-label="Data Science Studio" data-landing data-intro={intro}
      className="fixed inset-0 z-[10000] overflow-x-hidden overflow-y-auto"
      style={{ background: C.bg, color: C.text, opacity: leaving ? 0 : 1, transition: 'opacity 380ms ease', fontFamily: LP_SANS, colorScheme: 'dark', fontFeatureSettings: '"ss01", "cv11"', WebkitFontSmoothing: 'antialiased' }}>

      {/* Try for free: sign in first, then straight into the studio. */}
      <AnimatePresence>{signInTo && <SignInScreen key="signin" session={session ?? null} returnTo={signInTo} onClose={() => setSignInTo(null)} />}</AnimatePresence>

      {/* The 3D data field behind everything, and the agents' cursors above it. */}
      <canvas ref={canvas} aria-hidden="true" className="fixed inset-0 w-full h-full pointer-events-none" style={{ zIndex: 0 }} />
      <PageCursors />


      {/* Header */}
      <header className="sticky top-0 z-30" style={{ background: 'rgba(10,10,10,0.82)', backdropFilter: 'blur(14px)', WebkitBackdropFilter: 'blur(14px)', borderBottom: `1px solid ${C.line}` }}>
        <div className="mx-auto max-w-[1400px] h-[68px] px-4 sm:px-6 lg:px-8 flex items-center gap-6 xl:gap-10">
          <button type="button" onClick={() => scroller.current?.scrollTo({ top: 0, behavior: 'smooth' })} className="flex items-center gap-2.5 shrink-0" aria-label="Back to the top">
            <AppIcon size={30} tone="onDark" />
            <span className="hidden sm:inline lg:hidden xl:inline font-brand text-[20px] leading-none">Data Science Studio</span>
          </button>
          <nav className="hidden lg:flex items-center gap-6 xl:gap-8 text-[15.5px]" aria-label="Sections">
            {navItems.map(([label, id]) => <button key={id} type="button" className="lp-nav" onClick={() => goTo(id)}>{label}</button>)}
          </nav>
          <div className="ml-auto flex items-center gap-2.5">
            <button type="button" onClick={() => goTo('lp-plans')} className="hidden md:inline-flex lg:hidden min-[90rem]:inline-flex h-11 items-center px-5 rounded-full text-[15.5px] lp-dark-btn">See plans</button>
            <div className="relative flex items-stretch h-11 rounded-full bg-white text-black text-[15.5px]">
              <button type="button" onClick={start} className="px-5 rounded-l-full hover:bg-black/5 transition-colors" data-landing-start>{cta}</button>
              <span className="w-px my-0 bg-black/15" aria-hidden="true" />
              <button type="button" onClick={() => setMenu(m => !m)} aria-label="More ways to start" aria-expanded={menu} className="px-3 rounded-r-full hover:bg-black/5 transition-colors"><ChevronDown className="w-4 h-4" /></button>
              {menu && (
                <div className="absolute right-0 top-[calc(100%+8px)] w-64 rounded-2xl p-1.5 text-[14.5px] shadow-2xl" style={{ background: '#181818', color: C.text, border: `1px solid ${C.line}` }} role="menu">
                  <button type="button" role="menuitem" onClick={start} className="w-full text-left px-3.5 py-2.5 rounded-xl hover:bg-white/5">Open the studio<span className="block text-[12.5px]" style={{ color: C.mute }}>Import a file or try a sample</span></button>
                  <button type="button" role="menuitem" onClick={() => { setMenu(false); goTo('lp-plans'); }} className="w-full text-left px-3.5 py-2.5 rounded-xl hover:bg-white/5">Plans<span className="block text-[12.5px]" style={{ color: C.mute }}>Free, Pro and Ultra</span></button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* Hero */}
      <section data-hero data-cursor-scene="hero" className="relative z-10 mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8 pt-20 sm:pt-28 pb-[14vh] text-center min-h-[86vh]">
        {/* A soft dark veil behind the headline, so it reads over the brightest part of the field. */}
        <div aria-hidden="true" className="absolute inset-x-0 top-[6%] h-[82%] pointer-events-none -z-10" style={{ background: 'radial-gradient(60% 55% at 50% 48%, rgba(10,10,10,0.62), rgba(10,10,10,0.25) 55%, transparent 78%)' }} />
        <button type="button" onClick={() => goTo('lp-claude')} data-hero-fade style={{ animationDelay: '80ms' }} className="lp-rise inline-flex items-center gap-2 sm:gap-3 h-11 pl-2 pr-2 rounded-full text-[13.5px] sm:text-[15px] lp-badge max-w-full">
          <span className="px-2.5 py-0.5 rounded-full text-[13px]" style={{ background: 'rgba(217,119,87,0.16)', color: '#D97757' }}>New</span>
          <span className="whitespace-nowrap">Powered by <span style={{ color: '#F0A27F' }}>Claude</span></span>
          <span className="hidden md:inline" style={{ color: C.mute }}>· frontier AI inside every agent</span>
          <span className="w-7 h-7 rounded-full flex items-center justify-center" style={{ background: C.pill }}><ArrowUpRight className="w-3.5 h-3.5" /></span>
        </button>
        <h1 className="mt-10 mx-auto max-w-[1150px] font-semibold leading-[1.0]" style={{ fontSize: 'clamp(36px, 6.6vw, 100px)', letterSpacing: '-0.028em' }}>
          <span className="lp-rise block" data-split style={{ animationDelay: '200ms' }}><Split text="A data science team" /></span>
          <span className="lp-rise block sm:whitespace-nowrap" data-split style={{ animationDelay: '340ms' }}><Split text="for everything you" /> <span data-cur="typed"><TypedWord /></span>.</span>
        </h1>
        <p data-hero-fade className="lp-rise mt-8 mx-auto max-w-[860px] text-[17px] sm:text-[21px] leading-relaxed" style={{ color: '#d6d6d6', animationDelay: '480ms' }}>
          Clean, explore, test, model, forecast, build dashboards and write reports in one studio, with Python, R and SQL
          notebooks. Do each step yourself, or hand the whole job to {AGENT_COUNT} agents powered by <span style={{ color: '#F0A27F' }}>Claude</span>. Every number comes from a real engine.
        </p>
        <div data-hero-fade className="lp-rise mt-10 flex flex-wrap items-center justify-center gap-4" style={{ animationDelay: '600ms' }}>
          <button type="button" onClick={start} data-cur="try" className="h-[60px] px-8 rounded-full bg-white text-black text-[17px] inline-flex items-center gap-2 hover:bg-white/90 transition-colors">{cta} <ChevronRight className="w-4 h-4" /></button>
          <button type="button" onClick={() => goTo('lp-plans')} className="h-[60px] px-8 rounded-full text-[17px] lp-dark-btn">See plans</button>
        </div>
        <p data-hero-fade className="lp-rise mt-7 text-[14px] tracking-wide" style={{ color: C.mute, animationDelay: '700ms' }}>Free to start · No credit card · Nothing to install</p>
      </section>

      {/* Live panels: the agents at work */}
      <section id="lp-products" className="relative z-10 mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8 -mt-[14vh] grid grid-cols-1 md:grid-cols-3 gap-5 scroll-mt-24" style={{ perspective: 1400 }}>
        <div data-tilt data-stream><ChatPanel demo={demo} onExplore={start} /></div>
        <div data-tilt data-stream><EnginePanel demo={demo} onExplore={() => goTo('lp-engine')} /></div>
        <div data-tilt data-stream><DashboardPanel demo={demo} onExplore={start} /></div>
      </section>

      <section className="relative z-10 mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8 mt-5 grid grid-cols-1 lg:grid-cols-2 gap-5" style={{ perspective: 1400 }}>
        <div data-tilt data-stream><CleanPanel demo={demo} onExplore={start} /></div>
        <div data-tilt data-stream>
          <Card className="h-[480px] flex items-center justify-center">
            <div className="-mt-6"><LiquidSphere size={330} /></div>
            <CardFoot label="Ask AI" onExplore={start} />
          </Card>
        </div>
      </section>

      <Problems />

      <Standout />

      <ClaudeInside />

      <Team demo={demo} />

      {/* How it works: the seven steps */}
      <section id="lp-steps" data-scene="3" data-hscroll data-cursor-scene="steps" className="relative z-10 mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8 mt-40 scroll-mt-24 lg:overflow-hidden" style={{ perspective: 1600 }}>
        <Reveal as="div">
          <p className="font-eyebrow text-[15px] sm:text-[16px] tracking-[0.22em] uppercase" style={{ color: C.mute }}>How it works</p>
          <h2 className="mt-6 font-semibold leading-[1.0]" style={{ fontSize: 'clamp(40px, 5.4vw, 80px)', letterSpacing: '-0.03em' }}>Seven steps, <em className="font-normal italic" style={{ fontFamily: 'var(--font-display)', color: '#E9D7B8' }}>in order</em>.</h2>
        </Reveal>
        <div data-track className="mt-12 grid grid-cols-1 sm:grid-cols-2 gap-5 lg:flex lg:w-max lg:pr-8">
          {STAGE_ORDER.map((s, i) => {
            const st = STAGES[s];
            const Icon = st.icon;
            return (
              <div key={s} data-step={i + 1} className="lg:w-[360px] lg:shrink-0"><button type="button" onClick={start} className="w-full h-full lp-step lp-lux lp-glass text-left rounded-[26px] p-7 flex flex-col min-h-[220px] lg:min-h-[340px]">
                <span className="flex items-center justify-between"><span className="font-numeral text-[22px]" style={{ color: C.dim }}>0{i + 1}</span><Icon className="w-6 h-6" style={{ color: '#E9D7B8' }} strokeWidth={1.6} /></span>
                <span className="mt-auto pt-8 block min-h-[118px]">
                  <span className="block text-[28px] font-semibold" style={{ fontFamily: 'var(--font-display)' }}>{st.label}</span>
                  <span className="block mt-2 text-[15px] leading-relaxed" style={{ color: C.mute }}>{st.description}</span>
                </span>
              </button></div>
            );
          })}
          <div className="lg:w-[360px] lg:shrink-0"><button type="button" onClick={start} className="w-full h-full lp-step rounded-[26px] p-7 flex flex-col min-h-[220px] lg:min-h-[340px] text-left bg-white text-black">
            <span className="text-[13px] opacity-60">Start</span>
            <span className="mt-auto pt-8 block min-h-[118px]">
              <span className="text-[28px] font-semibold inline-flex items-center gap-2" style={{ fontFamily: 'var(--font-display)' }}>Open the studio <ArrowRight className="w-5 h-5" /></span>
              <span className="block mt-2 text-[15px] opacity-60">Import a file, or try a sample.</span>
            </span>
          </button></div>
        </div>
      </section>

      {/* Big numbers */}
      <section id="lp-numbers" data-cursor-scene="numbers" className="relative z-10 mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8 mt-36 scroll-mt-24">
        <div style={{ borderTop: `1px solid ${C.line}` }} className="grid grid-cols-1 md:grid-cols-3">
          {([[ENGINE_COUNT, 'analyses on a real engine: tests, models, forecasts, causal methods and more'],
            [AGENT_COUNT, 'specialists who plan, do and check the work, step by step'],
            [STAGE_ORDER.length, 'steps from a raw file to the final report, all in one place']] as const).map(([v, l], i) => (
            <Reveal key={l} className={`pt-14 pb-6 ${i ? 'md:pl-16' : ''} ${i < 2 ? 'md:border-r' : ''}`} style={{ borderColor: C.line }}>
              <p data-bignum className="font-numeral leading-none" style={{ fontSize: 'clamp(80px, 10vw, 150px)', letterSpacing: '-0.04em' }}><CountUp to={v} duration={1800} /></p>
              <p className="mt-6 max-w-[340px] text-[17px] leading-relaxed" style={{ color: C.mute }}>{l}</p>
            </Reveal>
          ))}
        </div>
      </section>

      <Plans cta={cta} onStart={start} reserved={reserved} busy={planBusy} note={planNote} onReserve={reserve} onCancel={() => void sendReservation(null)} />

      <FinalCta cta={cta} onStart={start} onPlans={() => goTo('lp-plans')} />

      {/* Footer */}
      <div data-wordmark aria-hidden="true" className="relative z-10 mt-40 px-4 sm:px-6 lg:px-8 overflow-hidden">
        <p className="mx-auto max-w-[1400px] font-brand leading-[0.9] whitespace-nowrap" style={{ fontSize: 'clamp(40px, 10.4vw, 180px)', letterSpacing: '-0.02em' }}><Split text="Data Science Studio" /></p>
      </div>
      <footer className="relative z-10 mt-10" style={{ borderTop: `1px solid ${C.line}`, background: 'rgba(11,11,11,0.92)' }}>
        <div className="mx-auto max-w-[1400px] px-4 sm:px-6 lg:px-8 py-16 grid grid-cols-1 lg:grid-cols-[1fr_2.2fr] gap-12">
          <div className="lg:border-r lg:border-dashed pr-8" style={{ borderColor: C.line }}>
            <div className="flex items-center gap-2.5"><AppIcon size={28} tone="onDark" /><span className="font-brand text-[20px] leading-none">Data Science Studio</span></div>
            <p className="mt-4 text-[14px]" style={{ color: C.mute }}>{COPYRIGHT}</p>
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <LinkedinLink tone="dark" />
              <SupportLink tone="dark" />
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-6 gap-8 text-[16px]">
            <div>
              <p>Studio</p>
              <ul className="mt-4 space-y-3">{STAGE_ORDER.map(s => <li key={s}><button type="button" onClick={start} className="lp-foot">{STAGES[s].label}</button></li>)}</ul>
            </div>
            <div>
              <p>Agents</p>
              <ul className="mt-4 space-y-3">{(['orchestrator', 'data_engineer', 'statistician', 'ml_engineer', 'dashboard_designer', 'verifier'] as const).map(r => <li key={r}><span className="lp-foot">{AGENTS[r].name}</span></li>)}</ul>
            </div>
            <div>
              <p>Guides</p>
              {/* Normal links to the feature pages in public/, so search engines can follow them. */}
              <ul className="mt-4 space-y-3">
                {GUIDES.map(l => <li key={l.href}><a className="lp-foot" href={l.href}>{l.label}</a></li>)}
              </ul>
            </div>
            <div>
              <p>Explore</p>
              <ul className="mt-4 space-y-3">
                <li><button type="button" className="lp-foot" onClick={() => goTo('lp-problems')}>Why</button></li>
                <li><button type="button" className="lp-foot" onClick={() => goTo('lp-standout')}>Features</button></li>
                <li><button type="button" className="lp-foot" onClick={() => goTo('lp-claude')}>Claude</button></li>
              </ul>
            </div>
            <div>
              <p>Products</p>
              <ul className="mt-4 space-y-3">
                {PRODUCTS.map(l => (
                  <li key={l.href}>
                    <a className="lp-foot block" href={l.href} {...(l.external ? { target: '_blank', rel: 'noopener' } : {})}>
                      <span className="inline-flex items-center gap-1">
                        {l.label}{l.external && <ArrowUpRight className="w-3.5 h-3.5" aria-label="(opens in a new tab)" />}
                      </span>
                      {l.note && <span className="mt-1 block text-[13px] leading-snug opacity-60">{l.note}</span>}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
            <div>
              <p>Company</p>
              <ul className="mt-4 space-y-3">
                <li><button type="button" className="lp-foot" onClick={() => goTo('lp-plans')}>Pricing</button></li>
                {LEGAL.map(l => <li key={l.href}><a className="lp-foot" href={l.href}>{l.label}</a></li>)}
              </ul>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
