/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The pieces every studio sheet is built from, so Account, History, Agents and Jobs look and behave
// alike: a side panel on a computer (a sheet from the bottom on a phone) with a serif title and a
// close button, grouped rows under small-caps headings, keyboard focus kept inside, Esc to close and
// focus handed back to the button that opened it.
import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Icon } from '../icons/Icon';

export const FOCUSABLE = 'a[href],button:not([disabled]),input:not([disabled]),select,textarea,[tabindex]:not([tabindex="-1"])';

/**
 * Focus moves into `ref` when it opens and back where it was when it closes; Esc calls `onClose`.
 * Returns the keydown handler that keeps Tab inside.
 */
export function useSheetFocus(ref: React.RefObject<HTMLElement | null>, onClose: () => void) {
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; }, [onClose]);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close.current(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); before?.focus?.(); };
  }, [ref]);
  return (e: React.KeyboardEvent) => {
    if (e.key !== 'Tab' || !ref.current) return;
    const f = [...ref.current.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(el => el.offsetParent !== null);
    if (!f.length) return;
    const [a, z] = [f[0], f[f.length - 1]];
    if (e.shiftKey && (document.activeElement === a || document.activeElement === ref.current)) { e.preventDefault(); z.focus(); }
    else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
  };
}

/** The small-caps heading over a group of rows. */
export function GroupTitle({ children, tone, id, action }: { children: React.ReactNode; tone?: 'danger'; id?: string; action?: React.ReactNode }) {
  return (
    <div className="flex items-end justify-between gap-3 px-0.5">
      <h3 id={id} className={`font-sans text-[11px] font-semibold uppercase tracking-[0.06em] ${tone === 'danger' ? 'text-red' : 'text-label-3'}`}>{children}</h3>
      {action}
    </div>
  );
}

/** Rows that belong together, under a small-caps heading, in one rounded outline. */
export function Group({ title, tone, children, agent, action, bare }: {
  title: string; tone?: 'danger'; children: React.ReactNode; agent?: string;
  /** A small control at the right of the heading (Show all, Clear…). */
  action?: React.ReactNode;
  /** No outline: for content that draws its own (cards, a timeline). */
  bare?: boolean;
}) {
  return (
    <section className="space-y-2" aria-label={title} data-agent={agent}>
      <GroupTitle tone={tone} action={action}>{title}</GroupTitle>
      {bare ? children : <div className="rounded-2xl ring-1 ring-separator divide-y divide-separator">{children}</div>}
    </section>
  );
}

/** One row: an optional icon, a title and a description, and controls on the right. */
export function Row({ icon, title, desc, children, className = '', stack }: {
  icon?: React.ReactNode; title: React.ReactNode; desc?: React.ReactNode; children?: React.ReactNode; className?: string;
  /** On a phone the controls go on their own line under the text (for wide controls). */
  stack?: boolean;
}) {
  return (
    <div className={`flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-2 p-3.5 ${className}`}>
      {icon}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-label">{title}</p>
        {desc && <p className="mt-0.5 text-xs text-label-2 leading-relaxed">{desc}</p>}
      </div>
      {children && <div className={`flex items-center gap-2 shrink-0 ${stack ? `basis-full sm:basis-auto ${icon ? 'pl-[34px] sm:pl-0' : ''}` : ''}`}>{children}</div>}
    </div>
  );
}

/** A label and its value on one line. */
export function Pair({ label, value, muted }: { label: string; value: React.ReactNode; muted?: boolean }) {
  return (
    <div className="flex items-center justify-between gap-3 px-3.5 py-3 text-sm">
      <span className="text-label-2">{label}</span>
      <span className={`min-w-0 truncate text-right ${muted ? 'text-label-3' : 'text-label font-medium'}`}>{value}</span>
    </div>
  );
}

/** A status in a few words: green when done, red when it failed, orange when it needs you. */
export function StatusPill({ tone, children }: { tone: 'ok' | 'bad' | 'warn' | 'live' | 'idle'; children: React.ReactNode }) {
  const c = {
    ok: 'bg-green/12 text-green', bad: 'bg-red/10 text-red', warn: 'bg-orange/12 text-orange',
    live: 'bg-label text-canvas', idle: 'bg-fill text-label-2',
  }[tone];
  return <span className={`inline-flex items-center gap-1 h-[22px] px-2 rounded-full text-[11.5px] font-semibold whitespace-nowrap ${c}`}>{children}</span>;
}

const isPhone = () => typeof window !== 'undefined' && !!window.matchMedia?.('(max-width: 639px)').matches;

/**
 * A side panel on a computer and a sheet from the bottom on a phone, with a serif title, a line
 * under it, an optional bar (tabs) and a scrolling body.
 */
export function SidePanel({ labelId, title, subtitle, onClose, agent, width = 520, bar, children, swarmUi }: {
  labelId: string; title: string; subtitle?: React.ReactNode; onClose: () => void; agent?: string;
  /** The panel's width on a computer, in pixels. */
  width?: number;
  /** Shown under the title and kept in view while the body scrolls (tabs). */
  bar?: React.ReactNode;
  children: React.ReactNode;
  /** Marks the panel as part of the agents' interface (the cursor layer leaves it alone). */
  swarmUi?: boolean;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const trap = useSheetFocus(dialog, onClose);
  const [phone] = useState(isPhone);
  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-stretch sm:justify-end" data-swarm-ui={swarmUi || undefined}>
      <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}
        onClick={onClose} className="absolute inset-0 bg-[var(--scrim)]" aria-hidden="true" />
      <motion.div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelId}
        tabIndex={-1}
        onKeyDown={trap}
        data-agent={agent}
        initial={phone ? { y: 48, opacity: 0 } : { x: 36, opacity: 0 }}
        animate={phone ? { y: 0, opacity: 1 } : { x: 0, opacity: 1 }}
        exit={phone ? { y: 48, opacity: 0 } : { x: 36, opacity: 0 }}
        transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
        style={{ ['--panel-w' as string]: `${width}px` }}
        className="relative z-10 w-full h-[92dvh] flex flex-col overflow-hidden rounded-t-3xl bg-raised shadow-2xl outline-none
          sm:m-3 sm:h-auto sm:w-[var(--panel-w)] sm:max-w-[calc(100vw-24px)] sm:rounded-[26px] sm:ring-1 sm:ring-separator"
      >
        <div className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-fill-strong sm:hidden" aria-hidden="true" />
        <header className="shrink-0 px-5 pt-4 sm:px-6 sm:pt-6">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <h2 id={labelId} className="font-display text-[24px] sm:text-[26px] font-semibold leading-tight tracking-tight text-label">{title}</h2>
              {subtitle && <p className="mt-0.5 text-[13px] text-label-2 leading-relaxed">{subtitle}</p>}
            </div>
            <button type="button" onClick={onClose} className="btn btn-icon w-9 h-9 -mr-1.5 -mt-0.5 shrink-0 text-label-3 hover:text-label" aria-label={`Close ${title}`}>
              <Icon name="close" size={28} />
            </button>
          </div>
          {bar && <div className="mt-4">{bar}</div>}
        </header>
        <div className="mt-4 h-px shrink-0 bg-separator" aria-hidden="true" />
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-5 sm:px-6 pt-5 pb-[max(28px,env(safe-area-inset-bottom))] space-y-7">
          {children}
        </div>
      </motion.div>
    </div>
  );
}
