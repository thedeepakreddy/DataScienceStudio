/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The notebook as a story: a thread down the left with a node for every step (its run number and
// state), a "+" on the thread after every step that opens into a capsule of what to add, and a
// floating dock with the kernel, Run all and the menus, always within reach.
import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, Check, Code2, Command as CommandIcon, Cpu, Keyboard, LayoutTemplate, PanelLeft, Play, Plus, RotateCcw, Square, Table as TableIcon, Type, Workflow } from 'lucide-react';
import { fmtMs } from './CellOutput';

export type InsertKind = 'code' | 'text' | 'table' | 'template';

export type NodeState = 'idle' | 'queued' | 'running' | 'ok' | 'error' | 'pending';

/** A step's node on the thread: its run number and state, and the button that runs it. */
export interface NodeDrag { start: () => void; move: (clientY: number) => void; end: (clientY: number) => void; cancel: () => void }

export function Node({ state, label, startedAt, kind = 'code', onRun, onStop, disabled, drag }: {
  state: NodeState; label: string | number; startedAt?: number | null; kind?: 'code' | 'text';
  onRun?: () => void; onStop?: () => void; disabled?: boolean;
  /** Pull the node along the thread to move the step. */
  drag?: NodeDrag;
}) {
  const [now, setNow] = useState(() => Date.now());
  const [dy, setDy] = useState(0);
  const pull = useRef<{ y: number; id: number; on: boolean } | null>(null);
  const justDragged = useRef(false);
  const handlers = drag ? {
    onPointerDown: (e: React.PointerEvent) => { if (e.button === 0) pull.current = { y: e.clientY, id: e.pointerId, on: false }; },
    onPointerMove: (e: React.PointerEvent) => {
      const p = pull.current;
      if (!p) return;
      const d = e.clientY - p.y;
      if (!p.on && Math.abs(d) > 6) { p.on = true; (e.currentTarget as HTMLElement).setPointerCapture(p.id); drag.start(); }
      if (p.on) { setDy(d); drag.move(e.clientY); }
    },
    onPointerUp: (e: React.PointerEvent) => {
      const p = pull.current;
      pull.current = null;
      if (p?.on) { setDy(0); justDragged.current = true; drag.end(e.clientY); }
    },
    onPointerCancel: () => { if (pull.current?.on) { setDy(0); drag.cancel(); } pull.current = null; },
  } : {};
  const style = dy ? { transform: `translateY(${dy}px) scale(1.12)` } : undefined;
  useEffect(() => {
    if (state !== 'running') return;
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, [state]);
  if (kind === 'text') {
    return <span className={`nb-node nb-node-text ${dy ? 'nb-node-dragging' : ''}`} style={dy ? { transform: `translateY(${dy}px) rotate(45deg) scale(1.2)` } : undefined}
      title={drag ? 'Drag along the thread to move this note' : undefined} {...handlers}><span className="nb-node-face" /></span>;
  }
  const running = state === 'running';
  const title = running ? 'Stop' : state === 'pending' ? 'Approve it first' : state === 'ok' ? `Ran as step ${label}. Run again (Shift+Enter)` : 'Run (Shift+Enter)';
  return (
    <button type="button" className={`nb-node nb-node-${state} ${dy ? 'nb-node-dragging' : ''}`} data-agent="jupyter-run-cell" title={drag ? `${title}. Drag to move the step` : title} style={style} {...handlers}
      aria-label={running ? 'Stop the run' : state === 'error' ? 'Stopped with an error. Run again' : state === 'ok' ? `Step ${label} ran. Run again` : 'Run cell'}
      disabled={disabled || (running ? !onStop : !onRun)}
      onClick={e => { e.stopPropagation(); if (justDragged.current) { justDragged.current = false; return; } if (running) onStop?.(); else onRun?.(); }}>
      {running && <span className="nb-node-ring" aria-hidden />}
      <span className="nb-node-face">
        <span className="nb-node-label">
          {state === 'ok' ? <span className="tabular-nums">{label}</span>
            : state === 'error' ? <AlertTriangle className="w-3.5 h-3.5" />
            : running ? <span className="tabular-nums text-[9.5px] font-semibold">{fmtMs(Math.max(0, now - (startedAt ?? now))).replace(' ', '')}</span>
            : state === 'queued' ? <span className="nb-node-dots" aria-hidden><i /><i /><i /></span>
            : <span className="tabular-nums">{label}</span>}
        </span>
        <span className="nb-node-hover" aria-hidden>{running ? <Square className="w-3 h-3 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current ml-0.5" />}</span>
      </span>
      {state === 'ok' && <span className="nb-node-check" aria-hidden><Check className="w-2.5 h-2.5" strokeWidth={3.5} /></span>}
    </button>
  );
}

const OPTIONS: Array<[InsertKind, string, React.ComponentType<{ className?: string }>, string]> = [
  ['code', 'Code', Code2, 'text-blue'], ['text', 'Text', Type, 'text-orange'], ['table', 'Table', TableIcon, 'text-teal'], ['template', 'Template', LayoutTemplate, 'text-pink'],
];

/** The "+" on the thread: a dot that opens into a capsule of what to add here. */
export function Inserter({ onPick, agent, always = false, target = false }: { onPick: (k: InsertKind) => void; agent: string; always?: boolean; /** Where a dragged step will land. */ target?: boolean }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const close = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Opened by pointing at it: the click that follows keeps it open instead of closing it.
  const byHover = useRef(false);
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => { if (!ref.current?.contains(e.target as HTMLElement)) setOpen(false); };
    document.addEventListener('pointerdown', out);
    return () => document.removeEventListener('pointerdown', out);
  }, [open]);
  const pick = (k: InsertKind) => { setOpen(false); byHover.current = false; onPick(k); };
  return (
    <div ref={ref} className={`nb-insert ${always ? 'nb-insert-always' : ''} ${open ? 'is-open' : ''} ${target ? 'is-target' : ''}`}
      onMouseEnter={() => { if (close.current) clearTimeout(close.current); }}
      onMouseLeave={() => { close.current = setTimeout(() => { setOpen(false); byHover.current = false; }, 380); }}>
      <span className="nb-insert-line" aria-hidden />
      <button type="button" className="nb-insert-dot" aria-label="Add here" aria-expanded={open} data-agent={agent}
        onClick={() => { if (byHover.current) { byHover.current = false; setOpen(true); } else setOpen(o => !o); }}
        onMouseEnter={() => { byHover.current = true; setOpen(true); }}>
        <Plus className="w-3.5 h-3.5" strokeWidth={2.5} />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div className="nb-insert-capsule" role="menu" aria-label="Add"
            initial={{ opacity: 0, x: -8, scale: 0.94 }} animate={{ opacity: 1, x: 0, scale: 1 }} exit={{ opacity: 0, x: -6, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 520, damping: 34 }}>
            {OPTIONS.map(([k, label, Icon, tint], i) => (
              <motion.button key={k} type="button" role="menuitem" data-agent={`${agent}-${k}`} onClick={() => pick(k)}
                initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.025 * i }}
                className="nb-insert-option">
                <Icon className={`w-3.5 h-3.5 ${tint}`} /> {label}
              </motion.button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export interface MapStep { id: string; title: string; state: NodeState; ms?: number | null; line?: number | null }

/** What happened, in one sentence, over a bar with a segment per step (wider when it took longer). */
export function StoryMap({ steps, onJump }: { steps: MapStep[]; onJump: (id: string) => void }) {
  if (!steps.length) return null;
  const ran = steps.filter(s => s.state === 'ok');
  const failed = steps.find(s => s.state === 'error');
  const runningAt = steps.findIndex(s => s.state === 'running');
  const total = ran.reduce((a, s) => a + (s.ms ?? 0), 0);
  const n = steps.length;
  const name = (i: number) => `step ${i + 1}${steps[i].title ? ` (“${steps[i].title}”)` : ''}`;
  const sentence = runningAt >= 0 ? <>Running {name(runningAt)} of {n}…</>
    : failed ? <>{ran.length} of {n} step{n === 1 ? '' : 's'} ran. <span className="text-red">{name(steps.indexOf(failed)).replace(/^s/, 'S')} stopped{failed.line ? ` at line ${failed.line}` : ''}.</span></>
    : ran.length === n ? <>All {n === 1 ? 'one step' : `${n} steps`} ran, in {fmtMs(total)}.</>
    : ran.length === 0 ? <>Nothing has run yet. Press <b className="font-semibold text-label">Run all</b>, or a step’s number on the thread.</>
    : <>{ran.length} of {n} steps ran, in {fmtMs(total)}. {n - ran.length} still to run.</>;
  const weight = (s: MapStep) => Math.max(1, Math.log10(1 + (s.ms ?? 0)) * 2 + 1);
  return (
    <div className="nb-map" data-agent="jupyter-story-map" aria-live="polite">
      <p className="nb-map-sentence">{sentence}</p>
      <div className="nb-map-bar" role="list" aria-label="Steps">
        {steps.map((s, i) => (
          <button key={s.id} type="button" role="listitem" className={`nb-map-seg nb-map-${s.state}`} style={{ flexGrow: weight(s) }}
            onClick={() => onJump(s.id)} data-agent={`jupyter-story-step-${i + 1}`}
            title={`Step ${i + 1}${s.title ? ` · ${s.title}` : ''}${s.state === 'ok' && s.ms != null ? ` · ${fmtMs(s.ms)}` : s.state === 'error' ? ' · stopped' : s.state === 'running' ? ' · running' : s.state === 'queued' ? ' · waiting' : ' · not run yet'}`}
            aria-label={`Go to step ${i + 1}`} />
        ))}
      </div>
    </div>
  );
}

/** The floating dock at the bottom of the notebook. */
export function Dock({ kernelLabel, kernelState, memoryMb, busy, live, sideOpen, codeShown, onCode, onRunAll, onStop, onRestart, onAdd, onTemplates, onPalette, onShortcuts, onSide, onLineage, lineage }: {
  kernelLabel: string; kernelState: 'none' | 'starting' | 'idle' | 'busy' | 'unavailable'; memoryMb: number | null;
  busy: boolean; live: boolean; sideOpen: boolean; lineage: boolean; codeShown: boolean; onCode: () => void;
  onRunAll: () => void; onStop: () => void; onRestart: () => void; onAdd: () => void; onTemplates: () => void; onPalette: () => void; onShortcuts: () => void; onSide: () => void; onLineage: () => void;
}) {
  const dot = kernelState === 'busy' ? 'bg-orange nb-pulse' : kernelState === 'idle' ? 'bg-green' : kernelState === 'starting' ? 'bg-blue nb-pulse' : kernelState === 'unavailable' ? 'bg-red' : 'bg-label-3';
  const word = kernelState === 'busy' ? 'Running' : kernelState === 'idle' ? 'Ready' : kernelState === 'starting' ? 'Starting' : kernelState === 'unavailable' ? 'Unavailable' : 'Starts on run';
  const btn = 'nb-dock-btn';
  return (
    <div className="nb-dock-wrap">
      <div className="nb-dock" role="toolbar" aria-label="Notebook">
        <span className="nb-dock-kernel" data-agent="jupyter-kernel" aria-live="polite" title={`${kernelLabel} kernel: ${word}`}>
          <Cpu className="w-3.5 h-3.5 text-label-2" />
          <span className="hidden sm:inline font-medium text-label">{kernelLabel}</span>
          <span className={`w-2 h-2 rounded-full ${dot}`} />
          <span className="hidden sm:inline text-label-2">{word}</span>
          {memoryMb != null && <span className="hidden md:inline text-label-3 tabular-nums">· {memoryMb >= 1024 ? `${(memoryMb / 1024).toFixed(1)} GB` : `${Math.round(memoryMb)} MB`}</span>}
        </span>
        <span className="nb-dock-sep" />
        <button type="button" className={btn} aria-pressed={sideOpen} onClick={onSide} title="Panel" aria-label="Show or hide the panel" data-agent="jupyter-side-toggle"><PanelLeft className="w-4 h-4" /></button>
        <button type="button" className={btn} aria-pressed={codeShown} onClick={onCode} title={codeShown ? 'Hide the code: results only' : 'Show the code'} aria-label={codeShown ? 'Hide the code' : 'Show the code'} data-agent="jupyter-code-toggle"><Code2 className="w-4 h-4" /></button>
        <button type="button" className={btn} onClick={onAdd} title="Add a cell, a table or a template" aria-label="Add" data-agent="jupyter-dock-add"><Plus className="w-4 h-4" /></button>
        <button type="button" className={`${btn} hidden sm:inline-flex`} onClick={onTemplates} title="Templates" aria-label="Templates" data-agent="jupyter-templates-open"><LayoutTemplate className="w-4 h-4" /></button>
        <button type="button" className={`${btn} hidden sm:inline-flex`} onClick={onLineage} aria-pressed={lineage} title="Lineage" aria-label="Lineage" data-agent="jupyter-lineage"><Workflow className="w-4 h-4" /></button>
        <button type="button" className={btn} onClick={onRestart} disabled={!live} title="Restart the kernel" aria-label="Restart the kernel" data-agent="jupyter-restart"><RotateCcw className="w-4 h-4" /></button>
        <button type="button" className={`${btn} hidden sm:inline-flex`} onClick={onPalette} title="Every action (⌘K)" aria-label="Search actions" data-agent="jupyter-command"><CommandIcon className="w-4 h-4" /></button>
        <button type="button" className={`${btn} hidden md:inline-flex`} onClick={onShortcuts} title="Keyboard shortcuts (?)" aria-label="Keyboard shortcuts" data-agent="jupyter-shortcuts"><Keyboard className="w-4 h-4" /></button>
        <span className="nb-dock-sep" />
        {busy
          ? <button type="button" className="nb-dock-primary nb-dock-stop" onClick={onStop} data-agent="jupyter-interrupt"><Square className="w-3 h-3 fill-current" /> Stop</button>
          : <button type="button" className="nb-dock-primary" onClick={onRunAll} data-agent="jupyter-run-all"><Play className="w-3.5 h-3.5 fill-current" /> Run all</button>}
      </div>
    </div>
  );
}
