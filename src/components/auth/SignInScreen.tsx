/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The sign-in page: on the left, the studio's characters in a lit, gridded space, reacting to
// what you do; on the right, a calm form. GitHub first (Google while it's paused shows as
// unavailable), or an emailed link: there are no passwords. Signing in and creating an account
// are the same step, so the switch only changes the words, without leaving the page.
import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion, useMotionValue, useReducedMotion, useSpring, useTransform, type MotionValue } from 'motion/react';
import { AlertCircle, ArrowRight, BarChart3, Check, Database, Github, LineChart, LogIn, Terminal, X } from 'lucide-react';
import AppIcon from '../AppIcon';
import AuthCharacters, { type Mood } from './AuthCharacters';
import type { SessionInfo } from '../AccountSheet';
import { GOOGLE_PAUSED, GoogleG } from '../SignInOptions';
import { useDark } from '../import/studioGlass';
import Orb from '../Orb';

type Mode = 'signin' | 'signup';
const EMAIL_RE = /^[^\s@<>()",;:]{1,64}@[A-Za-z0-9.-]{1,253}\.[A-Za-z]{2,63}$/;

/** Pointer position over the art panel, -1..1 each way, smoothed. */
function usePointer() {
  const x = useMotionValue(0), y = useMotionValue(0);
  const sx = useSpring(x, { stiffness: 60, damping: 18 }), sy = useSpring(y, { stiffness: 60, damping: 18 });
  return { x, y, sx, sy };
}

/** Glass tiles floating in the art panel: they drift with the pointer (by `depth`), grow when you
 *  point at them, lean towards the form while you type, shiver on an error and spin on success. */
function Tile({ icon: Icon, className, delay, dark, depth, sx, sy, mood }: {
  icon: React.ComponentType<{ className?: string }>; className: string; delay: number; dark: boolean; depth: number;
  sx: MotionValue<number>; sy: MotionValue<number>; mood: Mood;
}) {
  const reduce = useReducedMotion();
  const px = useTransform(sx, v => v * depth), py = useTransform(sy, v => v * depth);
  const react = reduce ? {} : mood === 'success' ? { rotate: [0, 360], scale: [1, 1.25, 1] }
    : mood === 'error' ? { x: [0, -5, 5, -3, 3, 0] }
    : mood === 'typing' ? { rotate: 8, scale: 1.05 } : { rotate: 0, scale: 1 };
  return (
    <motion.div className={`absolute ${className}`} style={reduce ? undefined : { x: px, y: py }}>
      <motion.div animate={reduce ? undefined : { y: [0, -8, 0] }} transition={{ duration: 6, delay, repeat: Infinity, ease: 'easeInOut' }}>
        <motion.div aria-hidden="true" animate={react} whileHover={reduce ? undefined : { scale: 1.18, rotate: -6 }}
          transition={{ duration: mood === 'success' ? 0.9 : 0.45, delay: mood === 'success' ? delay * 0.1 : 0 }}
          className="w-10 h-10 rounded-xl flex items-center justify-center cursor-default"
          style={{ background: dark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.55)', backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)',
            boxShadow: dark ? 'inset 0 0 0 0.5px rgba(255,255,255,0.18), 0 10px 30px -12px rgba(0,0,0,0.6)' : 'inset 0 0 0 0.5px rgba(255,255,255,0.9), 0 10px 30px -14px rgba(60,40,140,0.35)',
            color: mood === 'error' ? (dark ? '#FCA5A5' : '#E5484D') : mood === 'success' ? (dark ? '#6EE7B7' : '#16A34A') : dark ? '#C4B5FD' : '#6D5BEA', transition: 'color 300ms' }}>
          <Icon className="w-[18px] h-[18px]" />
        </motion.div>
      </motion.div>
    </motion.div>
  );
}

export function ArtPanel({ mood, mode, progress, title, sub }: { mood: Mood; mode: Mode; progress: number; /** Headline and line under it (default: the sign-in ones). */ title?: string; sub?: string }) {
  const dark = useDark();
  const reduce = useReducedMotion();
  const { x, y, sx, sy } = usePointer();
  // The grid slides a little against the pointer; the light follows it.
  const gridPos = useTransform([sx, sy] as MotionValue<number>[], ([a, b]: number[]) => `${-a * 12}px ${-b * 12}px`);
  const glowX = useTransform(sx, v => `${50 + v * 30}%`), glowY = useTransform(sy, v => `${30 + v * 25}%`);
  const glow = useTransform([glowX, glowY] as MotionValue<string>[], ([a, b]: string[]) =>
    `radial-gradient(42% 38% at ${a} ${b}, ${dark ? 'rgba(124,108,240,0.38)' : 'rgba(255,255,255,0.85)'}, transparent 70%)`);
  // A soft grain, drawn once.
  const grain = useMemo(() => `url("data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160"><filter id="n"><feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" stitchTiles="stitch"/></filter><rect width="100%" height="100%" filter="url(#n)" opacity="0.5"/></svg>')}")`, []);
  const tint = mood === 'error' ? (dark ? 'rgba(239,68,68,0.16)' : 'rgba(255,120,120,0.16)') : mood === 'success' ? (dark ? 'rgba(52,211,153,0.16)' : 'rgba(110,231,183,0.22)') : 'rgba(0,0,0,0)';
  return (
    <div className="relative overflow-hidden rounded-[22px] md:min-h-[520px] flex flex-col"
      onPointerMove={e => { if (reduce) return; const r = e.currentTarget.getBoundingClientRect(); x.set(((e.clientX - r.left) / r.width) * 2 - 1); y.set(((e.clientY - r.top) / r.height) * 2 - 1); }}
      onPointerLeave={() => { x.set(0); y.set(0); }}
      style={{ background: dark ? 'radial-gradient(120% 90% at 50% 35%, #2A2160 0%, #120E2A 55%, #07060F 100%)' : 'radial-gradient(120% 90% at 50% 35%, #F1EEFF 0%, #DCD5FB 55%, #C7BEF3 100%)' }}>
      {/* Fine grid, fading at the edges, moving a little with the pointer. */}
      <motion.div aria-hidden="true" className="absolute -inset-4" style={{
        backgroundImage: `linear-gradient(${dark ? 'rgba(255,255,255,0.06)' : 'rgba(90,70,200,0.08)'} 1px, transparent 1px), linear-gradient(90deg, ${dark ? 'rgba(255,255,255,0.06)' : 'rgba(90,70,200,0.08)'} 1px, transparent 1px)`,
        backgroundSize: '28px 28px', backgroundPosition: reduce ? undefined : gridPos,
        maskImage: 'radial-gradient(80% 70% at 50% 45%, #000 40%, transparent 85%)', WebkitMaskImage: 'radial-gradient(80% 70% at 50% 45%, #000 40%, transparent 85%)' }} />
      <motion.div aria-hidden="true" className="absolute inset-0" style={{ background: reduce ? undefined : glow }} />
      <div aria-hidden="true" className="absolute inset-0 transition-colors duration-500" style={{ background: tint }} />
      <div aria-hidden="true" className="absolute inset-0 mix-blend-soft-light opacity-50" style={{ backgroundImage: grain }} />

      <div className="relative px-6 pt-6">
        <p className="text-[11px] font-semibold tracking-[0.18em] uppercase" style={{ color: dark ? '#A5B4FC' : '#6D5BEA' }}>Data Science Studio</p>
        <AnimatePresence mode="wait" initial={false}>
          <motion.h2 key={title ?? mode} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -8 }} transition={{ duration: 0.3 }}
            className="mt-3 text-[24px] sm:text-[30px] leading-[1.02] font-semibold tracking-[-0.03em] max-w-[13ch]" style={{ color: dark ? '#F5F3FF' : '#1B1442' }}>
            {title ?? (mode === 'signup' ? 'Meet your data team.' : 'Your team kept your work.')}
          </motion.h2>
        </AnimatePresence>
        <p className="mt-2 text-[13px] leading-relaxed max-w-[34ch] hidden sm:block" style={{ color: dark ? 'rgba(237,233,254,0.72)' : 'rgba(27,20,66,0.66)' }}>
          {sub ?? 'AI specialists that clean, test, model and report on your data, on your page. Every number comes from a real engine.'}
        </p>
      </div>

      <div className="relative flex-1 flex items-end">
        <Tile icon={Database} className="left-[8%] top-[6%] hidden sm:block" delay={0} dark={dark} depth={14} sx={sx} sy={sy} mood={mood} />
        <Tile icon={BarChart3} className="left-[4%] top-[38%] hidden sm:block" delay={1.2} dark={dark} depth={22} sx={sx} sy={sy} mood={mood} />
        <Tile icon={LineChart} className="right-[6%] top-[30%] hidden sm:block" delay={0.6} dark={dark} depth={18} sx={sx} sy={sy} mood={mood} />
        <Tile icon={Terminal} className="right-[14%] top-[2%] hidden sm:block" delay={1.8} dark={dark} depth={10} sx={sx} sy={sy} mood={mood} />
        <div className="relative w-full max-w-[230px] md:max-w-[420px] mx-auto px-2 pb-2 pt-0 md:pt-2">
          <AuthCharacters mood={mood} progress={progress} />
        </div>
      </div>
    </div>
  );
}

/** The email field with a floating label, an elegant focus ring and a soft error. */
function EmailField({ value, onChange, onFocus, onBlur, error, disabled }: {
  value: string; onChange: (v: string) => void; onFocus: () => void; onBlur: () => void; error: string | null; disabled: boolean;
}) {
  const [focus, setFocus] = useState(false);
  const up = focus || !!value;
  return (
    <div>
      <div className={`relative rounded-2xl transition-shadow ${focus ? 'shadow-[0_0_0_4px_color-mix(in_srgb,var(--label)_10%,transparent)]' : ''}`}>
        <input id="auth-email" type="email" autoComplete="email" inputMode="email" value={value} disabled={disabled}
          onChange={e => onChange(e.target.value)} onFocus={() => { setFocus(true); onFocus(); }} onBlur={() => { setFocus(false); onBlur(); }}
          aria-invalid={!!error} aria-describedby={error ? 'auth-email-error' : undefined}
          className="peer w-full h-[54px] rounded-2xl px-4 pt-5 pb-1.5 text-[16px] outline-none bg-well text-label transition-colors"
          style={{ boxShadow: `inset 0 0 0 1px ${error ? 'color-mix(in srgb, var(--red) 55%, transparent)' : focus ? 'var(--label)' : 'var(--separator)'}` }} />
        <label htmlFor="auth-email" className="pointer-events-none absolute left-4 transition-all duration-200 ease-out text-label-2"
          style={{ top: up ? 9 : 18, fontSize: up ? 12 : 16 }}>Email</label>
      </div>
      <AnimatePresence initial={false}>
        {error && (
          <motion.p id="auth-email-error" role="alert" initial={{ opacity: 0, height: 0, y: -4 }} animate={{ opacity: 1, height: 'auto', y: 0 }} exit={{ opacity: 0, height: 0 }}
            className="flex items-start gap-1.5 pt-2 text-[13px] overflow-hidden" style={{ color: 'color-mix(in srgb, var(--red) 85%, var(--label))' }}>
            <AlertCircle className="w-4 h-4 shrink-0 mt-px" />{error}
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}

/** The submit button: turns into a progress circle while sending, then a check. */
export function MorphButton({ state, label }: { state: 'idle' | 'sending' | 'sent'; label: string }) {
  const round = state !== 'idle';
  return (
    <div className="flex justify-center">
      <motion.button type="submit" disabled={round} aria-busy={state === 'sending'} layout
        animate={{ width: round ? 46 : '100%', borderRadius: 23 }} transition={{ type: 'spring', stiffness: 320, damping: 30 }}
        className="h-[46px] bg-label text-canvas font-semibold text-[15px] flex items-center justify-center gap-2 overflow-hidden hover:opacity-90 disabled:opacity-100">
        <AnimatePresence mode="wait" initial={false}>
          {state === 'idle' && <motion.span key="l" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="inline-flex items-center gap-2 whitespace-nowrap">{label} <ArrowRight className="w-4 h-4" /></motion.span>}
          {state === 'sending' && <motion.span key="s" initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}
            className="inline-flex"><Orb state="connecting" onAccent label="Signing in" /></motion.span>}
          {state === 'sent' && <motion.span key="c" initial={{ opacity: 0, scale: 0.4 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: 'spring', stiffness: 400, damping: 16 }}><Check className="w-6 h-6" strokeWidth={3} /></motion.span>}
        </AnimatePresence>
      </motion.button>
    </div>
  );
}

export function AuthForm({ session, returnTo, onMood, onProgress, mode, onMode }: {
  session: SessionInfo | null; returnTo: string; onMood: (m: Mood) => void; onProgress?: (p: number) => void; mode: Mode; onMode: (m: Mode) => void;
}) {
  const offers = session?.signIn;
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'sending' | 'sent'>('idle');
  const [leaving, setLeaving] = useState(false);
  // Coming back with the browser's Back button (from GitHub): open their eyes again.
  useEffect(() => {
    const back = (e: PageTransitionEvent) => { if (e.persisted) { setLeaving(false); onMood('idle'); } };
    window.addEventListener('pageshow', back);
    return () => window.removeEventListener('pageshow', back);
  }, [onMood]);
  const back = `returnTo=${encodeURIComponent(returnTo)}`;

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!EMAIL_RE.test(email.trim())) { setError('That doesn’t look like an email address. Check it and try again.'); onMood('error'); return; }
    setError(null); setState('sending'); onMood('busy');
    try {
      const r = await fetch('/api/auth/email/start', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email.trim(), returnTo }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'The link couldn’t be sent. Try again in a moment.');
      setState('sent'); onMood('success');
    } catch (err) {
      setState('idle'); setError((err as Error).message); onMood('error');
    }
  };

  const title = mode === 'signup' ? 'Create your account' : 'Welcome back';
  const sub = mode === 'signup' ? 'Free. Your private workspace follows you to any device.' : 'Sign in to continue where you left off.';
  return (
    <div className="w-full max-w-[340px] mx-auto">
      <AppIcon size={36} />
      <AnimatePresence mode="wait" initial={false}>
        <motion.div key={mode} initial={{ opacity: 0, x: mode === 'signup' ? 16 : -16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: mode === 'signup' ? -16 : 16 }} transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}>
          <h1 id="auth-title" className="mt-4 text-[26px] leading-[1.1] font-semibold tracking-[-0.025em] text-label">{title}</h1>
          <p className="mt-1.5 text-[14px] text-label-2">{sub}</p>
        </motion.div>
      </AnimatePresence>

      <div className="mt-6 space-y-2.5">
        {offers?.github && (
          <a href={`/api/auth/github/login?${back}`} data-agent="sign-in-github" onMouseEnter={() => { if (!leaving) onMood('watch'); }} onMouseLeave={() => { if (!leaving) onMood('idle'); }}
            onClick={() => { setLeaving(true); onMood('busy'); }}
            className="w-full h-[46px] rounded-[23px] bg-label text-canvas font-semibold text-[15px] flex items-center justify-center gap-2.5 hover:opacity-90 active:scale-[0.99] transition">
            <Github className="w-5 h-5" /> Continue with GitHub
          </a>
        )}
        {offers?.google && (GOOGLE_PAUSED
          ? <div aria-disabled="true" className="w-full h-[46px] rounded-[23px] bg-fill text-label-3 font-medium text-[15px] flex items-center justify-center gap-2.5 cursor-not-allowed" title="Currently unavailable">
              <span className="opacity-50"><GoogleG /></span> Google · currently unavailable
            </div>
          : <a href={`/api/auth/google/login?${back}`} className="w-full h-[46px] rounded-[23px] bg-fill text-label font-semibold text-[15px] flex items-center justify-center gap-2.5 hover:bg-fill-strong transition"><GoogleG /> Continue with Google</a>)}
        {session?.sso && <a href={`/api/auth/login?${back}`} className="w-full h-[46px] rounded-[23px] bg-fill text-label font-semibold text-[15px] flex items-center justify-center gap-2.5 hover:bg-fill-strong transition"><LogIn className="w-5 h-5" /> Sign in with {session.sso.provider}</a>}
      </div>

      {offers?.email && (
        <>
          <div className="my-5 flex items-center gap-3 text-[12px] text-label-3"><span className="h-px flex-1 bg-separator" />or with your email<span className="h-px flex-1 bg-separator" /></div>
          <AnimatePresence mode="wait" initial={false}>
            {state === 'sent' ? (
              <motion.div key="sent" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="rounded-2xl bg-well p-4 text-[14px] text-label leading-relaxed" role="status">
                <b>Check your inbox.</b> We sent a link to <b className="break-all">{email.trim()}</b>. Open it on this device within 15 minutes (look in spam too).
                <button type="button" className="mt-2 block text-[13px] text-label-2 underline underline-offset-2" onClick={() => { setState('idle'); onMood('idle'); }}>Use another email</button>
              </motion.div>
            ) : (
              <motion.form key="form" onSubmit={send} noValidate className="space-y-4" exit={{ opacity: 0 }}>
                <EmailField value={email} disabled={state !== 'idle'} error={error}
                  onChange={v => { setEmail(v); onProgress?.(v.length / 30); if (error) setError(null); onMood(v ? 'typing' : 'watch'); }} onFocus={() => onMood(email ? 'typing' : 'watch')} onBlur={() => { if (state === 'idle' && !error) onMood('idle'); }} />
                <MorphButton state={state} label={mode === 'signup' ? 'Create account' : 'Email me a sign-in link'} />
                <p className="text-center text-[12px] text-label-3">No password needed: we email you a link that signs you in.</p>
              </motion.form>
            )}
          </AnimatePresence>
        </>
      )}

      <p className="mt-6 text-center text-[13px] text-label-2">
        {mode === 'signup' ? 'Already have an account?' : 'New here?'}{' '}
        <button type="button" className="font-semibold text-label hover:underline underline-offset-2" onClick={() => onMode(mode === 'signup' ? 'signin' : 'signup')} data-agent="auth-switch">
          {mode === 'signup' ? 'Sign in' : 'Create an account'}
        </button>
      </p>
      <p className="mt-3 text-center text-[11.5px] text-label-3">By continuing you agree to the <a href="/terms.html" className="underline underline-offset-2">terms</a> and the <a href="/privacy.html" className="underline underline-offset-2">privacy policy</a>.</p>
    </div>
  );
}

/** The sign-in card: medium size, centred over the page (a sheet on phones). `onClose` adds a close button. */
export default function SignInScreen({ session, returnTo, onClose, initialMode = 'signup' }: { session: SessionInfo | null; returnTo: string; onClose?: () => void; initialMode?: Mode }) {
  const [mood, setMood] = useState<Mood>('idle');
  const [mode, setMode] = useState<Mode>(initialMode);
  const [progress, setProgress] = useState(0);
  const dark = useDark();
  return (
    <div className="fixed inset-0 z-[10050] flex items-end sm:items-center justify-center sm:p-6" onKeyDown={e => { if (e.key === 'Escape') onClose?.(); }}
      style={{ fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Inter", "Helvetica Neue", sans-serif', colorScheme: dark ? 'dark' : 'light' }}>
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0" style={{ background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(8px)', WebkitBackdropFilter: 'blur(8px)' }} onClick={onClose} />
      <motion.div role="dialog" aria-modal="true" aria-labelledby="auth-title" data-agent="landing-sign-in"
        initial={{ opacity: 0, y: 24, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 16, scale: 0.98 }} transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
        className="relative w-full sm:max-w-[880px] max-h-[92vh] overflow-y-auto rounded-t-[28px] sm:rounded-[28px] p-2 grid grid-cols-1 md:grid-cols-[1fr_1fr] gap-2 text-label"
        style={{ background: dark ? '#141416' : '#FCFBF8', boxShadow: dark ? 'inset 0 0 0 0.5px rgba(255,255,255,0.1), 0 40px 80px -30px rgba(0,0,0,0.8)' : '0 0 0 0.5px rgba(0,0,0,0.06), 0 40px 80px -30px rgba(20,10,60,0.45)' }}>
        <ArtPanel mood={mood} mode={mode} progress={progress} />
        <div className="relative flex items-center px-5 py-7 sm:px-8 sm:py-9">
          {onClose && <button type="button" onClick={onClose} aria-label="Close" className="absolute right-3 top-3 w-8 h-8 rounded-full bg-fill flex items-center justify-center text-label-2 hover:text-label"><X className="w-4 h-4" /></button>}
          <AuthForm session={session} returnTo={returnTo} onMood={setMood} onProgress={setProgress} mode={mode} onMode={setMode} />
        </div>
      </motion.div>
    </div>
  );
}
