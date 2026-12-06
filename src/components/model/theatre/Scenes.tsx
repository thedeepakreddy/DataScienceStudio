/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The Model step's building blocks, in Apple's design language: the tool bar, the Ask → Train →
// Understand steps, settings-style groups and rows, and the live training stage. Every number the
// stage draws comes from the engine as it trains (fold scores, the champion's curve, tree and map).
import React from 'react';
import { motion } from 'motion/react';
import { Check, Square } from 'lucide-react';
import Arena from './Arena';
import Boundary, { BoundaryLegend } from './Boundary';
import TreeFlow from './TreeFlow';
import LearningCurve, { LearningLegend } from './LearningCurve';
import type { BoundaryFrame, LossHistory, Runner, TreeNode } from './types';
import { SF, ink, sys } from './apple';

export type SceneId = 'ask' | 'train' | 'understand';

// ------------------------------------------------------------------ the tool bar: every model tool, always visible
export function ModelToolbar<T extends string>({ tools, active, onOpen, label = 'Model tools', agentPrefix = 'model-tab' }: { tools: { id: T; label: string; hint: string }[]; active: T; onOpen: (id: T) => void; label?: string; agentPrefix?: string }) {
  return (
    <nav aria-label={label} className="-mx-4 px-4 sm:mx-0 sm:px-0 overflow-x-auto scrollbar-none">
      <ul className="pill-track w-max" role="tablist">
        {tools.map(t => (
          <li key={t.id}>
            <button type="button" role="tab" title={t.hint} onClick={() => onOpen(t.id)} data-agent={`${agentPrefix}-${t.id}`} aria-selected={active === t.id}
              className="pill-item">
              {active === t.id && <motion.span layoutId={`${agentPrefix}-pill`} aria-hidden="true" className="pill-thumb" transition={{ type: 'spring', stiffness: 420, damping: 36 }} />}
              <span className="relative">{t.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Where you are: Ask → Train → Understand. Finished steps can be tapped to go back. */
export function SceneSteps({ at, onGo, can }: { at: SceneId; onGo?: (s: SceneId) => void; can?: Partial<Record<SceneId, boolean>> }) {
  const steps: [SceneId, string][] = [['ask', 'Ask'], ['train', 'Train'], ['understand', 'Understand']];
  const i = steps.findIndex(s => s[0] === at);
  return (
    <ol className="flex items-center gap-2 text-[13px]" aria-label="Model steps" style={{ fontFamily: SF }}>
      {steps.map(([id, label], k) => {
        const clickable = !!onGo && !!can?.[id] && id !== at;
        return (
          <li key={id} className="flex items-center gap-2">
            <button type="button" disabled={!clickable} onClick={() => onGo?.(id)} data-agent={`model-scene-${id}`}
              className={`flex items-center gap-1.5 font-medium ${k === i ? 'text-label' : clickable ? 'text-label-2 hover:text-label' : 'text-label-3'}`}>
              <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] ${k === i ? 'bg-label text-canvas' : k < i ? 'bg-label/15 text-label' : 'ring-1 ring-label/20'}`}>
                {k < i ? <Check className="w-3 h-3" /> : k + 1}
              </span>{label}
            </button>
            {k < steps.length - 1 && <span className="w-8 h-px bg-label/15" />}
          </li>
        );
      })}
    </ol>
  );
}

// ------------------------------------------------------------------ Apple settings-style building blocks
export const Group = ({ title, footer, children, agent }: { title?: React.ReactNode; footer?: React.ReactNode; children: React.ReactNode; agent?: string }) => (
  <section data-agent={agent}>
    {title && <h4 className="px-4 pb-1.5 text-[13px] uppercase tracking-[0.02em] text-label-2">{title}</h4>}
    <div className="rounded-[12px] bg-raised overflow-hidden" style={{ boxShadow: 'var(--elevation-1)' }}>{children}</div>
    {footer && <p className="px-4 pt-1.5 text-[12.5px] leading-snug text-label-2">{footer}</p>}
  </section>
);

export const Row = ({ label, htmlFor, sub, last, children }: { label: React.ReactNode; htmlFor?: string; sub?: React.ReactNode; last?: boolean; children?: React.ReactNode }) => (
  <div className="pl-4">
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5 pr-4 min-h-[46px]" style={{ boxShadow: last ? undefined : 'inset 0 -0.5px 0 var(--separator, rgba(60,60,67,0.18))' }}>
      <span className="flex-1 min-w-[9rem]">
        {htmlFor ? <label htmlFor={htmlFor} className="block text-[15px] text-label">{label}</label> : <span className="block text-[15px] text-label">{label}</span>}
        {sub && <span className="block text-[12.5px] text-label-2 leading-snug">{sub}</span>}
      </span>
      {children}
    </div>
  </div>
);

/** A select that looks like an Apple settings value: plain text with a chevron. */
export const RowSelect = (props: React.SelectHTMLAttributes<HTMLSelectElement>) => (
  <select {...props} className={`max-w-[60%] bg-transparent text-right text-[15px] text-label-2 outline-none cursor-pointer appearance-none pr-5 bg-no-repeat bg-[right_center] ${props.className ?? ''}`}
    style={{ backgroundImage: 'url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2712%27 height=%2712%27 viewBox=%270 0 24 24%27 fill=%27none%27 stroke=%27%238e8e93%27 stroke-width=%272.5%27%3E%3Cpath d=%27m7 9 5 5 5-5%27/%3E%3C/svg%3E")', backgroundSize: '12px', ...props.style }} />
);

export const Seg = <T extends string>({ options, value, onChange, agent }: { options: { value: T; label: string; agent?: string }[]; value: T; onChange: (v: T) => void; agent?: string }) => (
  <span className="inline-flex p-[2px] rounded-[9px] bg-fill text-[13px]" role="group" data-agent={agent}>
    {options.map(o => (
      <button key={o.value} type="button" aria-pressed={o.value === value} data-agent={o.agent} onClick={() => onChange(o.value)}
        className={`px-3 h-[28px] inline-flex items-center rounded-[7px] transition-colors ${o.value === value ? 'bg-raised text-label font-medium shadow-sm' : 'text-label-2 hover:text-label'}`}>{o.label}</button>
    ))}
  </span>
);

export const Toggle = ({ on, onChange, label, agent }: { on: boolean; onChange: (v: boolean) => void; label: string; agent?: string }) => (
  <button type="button" role="switch" aria-checked={on} aria-label={label} data-agent={agent} onClick={() => onChange(!on)}
    className={`relative inline-flex w-[46px] h-[28px] shrink-0 rounded-full transition-colors ${on ? 'bg-green' : 'bg-fill-strong'}`}>
    <span className={`absolute top-[2px] w-6 h-6 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-[20px]' : 'translate-x-[2px]'}`} />
  </button>
);

// ------------------------------------------------------------------ the training stage (always dark)
export type MapView = { frame: BoundaryFrame; x: string; y: string; xRange: [string, string]; yRange: [string, string]; held: string[]; positive: string };
export type TreeView = { tree: TreeNode; agreement: number; agreementKind: string; positive: string };

const Waiting = ({ text }: { text: string }) => (
  <div className="h-[200px] rounded-[14px] flex items-center justify-center text-center px-6 text-[13px]" style={{ background: 'rgba(118,118,128,0.12)', color: 'rgba(235,235,245,0.6)' }}>{text}</div>
);

function StageCard({ title, sub, foot, children, wide }: { title: string; sub: string; foot?: React.ReactNode; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className={`rounded-[20px] p-4 sm:p-5 min-w-0 ${wide ? 'lg:col-span-2' : ''}`} style={{ background: '#1C1C1E' }}>
      <h4 className="text-[17px] font-semibold text-white">{title}</h4>
      <p className="mt-0.5 mb-3 text-[13px]" style={{ color: 'rgba(235,235,245,0.6)' }}>{sub}</p>
      {children}
      {foot && <div className="mt-3">{foot}</div>}
    </div>
  );
}

/** The live stage: the race while folds finish, then the champion's map, tree and learning curve. */
export function TrainStage({ target, runners, previousOrder, metric, map, tree, curve, progress, status, running, onStop, heading, footer }: {
  target: string; runners: Runner[]; previousOrder?: string[]; metric: string;
  map: MapView | null; tree: TreeView | null; curve: LossHistory | null;
  progress: number | null; status: string; running: boolean; onStop?: () => void;
  /** Overrides the heading (e.g. when replaying). */ heading?: React.ReactNode; footer?: React.ReactNode;
}) {
  const c = ink(true);
  const waitText = running ? 'Appears when the best model is chosen, near the end.' : 'Not available for this kind of model.';
  return (
    <section className="relative rounded-[28px] p-5 sm:p-8 text-white" style={{ background: '#000', colorScheme: 'dark', fontFamily: SF }} aria-label="Training" data-agent="model-train-stage">
      <header className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div className="flex-1 min-w-[240px]">
          <p className="text-[13px] font-semibold" style={{ color: sys(running ? 'green' : 'blue', true) }}>{running ? 'Training' : 'How it learned'}</p>
          <h3 className="mt-1 text-[26px] sm:text-[34px] leading-tight font-bold tracking-[-0.02em]">{heading ?? <>Learning to predict {target}</>}</h3>
        </div>
        {running && onStop && (
          <button type="button" onClick={onStop} data-agent="model-train-stop" className="h-9 px-4 rounded-full text-[15px] font-medium flex items-center gap-2" style={{ background: 'rgba(118,118,128,0.24)' }}>
            <Square className="w-3 h-3 fill-current" /> Stop
          </button>
        )}
      </header>
      {running && (
        <>
          <div className="mt-5 h-[4px] rounded-full overflow-hidden" style={{ background: 'rgba(118,118,128,0.3)' }}>
            <motion.div className="h-full rounded-full" style={{ background: sys('blue', true) }} animate={{ width: `${Math.max(2, (progress ?? 0) * 100)}%` }} transition={{ type: 'spring', stiffness: 60, damping: 20 }} />
          </div>
          <p className="mt-2 text-[13px] tabular-nums" style={{ color: c.secondary }} aria-live="polite">{status}</p>
        </>
      )}

      <div className="mt-8">
        <h4 className="text-[20px] font-semibold">The race</h4>
        <p className="mt-0.5 mb-4 text-[13px]" style={{ color: c.secondary }}>Every algorithm is tested on the same folds of your training rows. Tap one to follow it.</p>
        {runners.length ? <Arena runners={runners} previousOrder={previousOrder} metric={metric} dark />
          : <Waiting text={running ? 'Starting: the first fold scores arrive in a few seconds.' : 'No fold scores were recorded for this run.'} />}
      </div>

      <div className="mt-8 grid grid-cols-1 lg:grid-cols-2 gap-4">
        <StageCard title="Where it draws the line" sub={map ? `The best model’s chance of “${map.positive}”, by ${map.x} and ${map.y}` : 'The best model’s chance, on the two number columns that matter most'}
          foot={map ? <BoundaryLegend /> : undefined}>
          {map ? <Boundary frame={map.frame} xLabel={map.x} yLabel={map.y} xRange={map.xRange} yRange={map.yRange} /> : <Waiting text={running ? waitText : 'Needs a yes/no outcome and two number columns.'} />}
          {map && map.held.length > 0 && <p className="mt-2 text-[11.5px]" style={{ color: c.tertiary }}>Other columns held at typical values: {map.held.join(', ')}.</p>}
        </StageCard>
        <StageCard title="Error as it learns" sub={curve ? `${curve.metric ?? 'Error'} on training rows and on unseen rows. Lower is better.` : 'Error on training rows and on unseen rows'}
          foot={curve ? <LearningLegend /> : undefined}>
          {curve ? <LearningCurve loss={curve} /> : <Waiting text={running ? waitText : 'Shown for boosted trees and forests; this model learns in one go.'} />}
        </StageCard>
        <StageCard wide title="How it splits the rows" sub={tree ? `A small tree that copies the best model: it ${tree.agreementKind} ${tree.agreementKind.startsWith('R²') ? tree.agreement.toFixed(2) : `${Math.round(tree.agreement * 100)} % of the time`}. Each branch is as wide as the rows that go that way.` : 'A small tree that copies the best model'}>
          {tree && tree.tree.leaf ? <Waiting text={`The best model gives almost every row the same answer (“${tree.tree.leaf.label}”), so there is no split to show.`} /> : tree ? <TreeFlow tree={tree.tree} positive={tree.positive} /> : <Waiting text={running ? waitText : 'Not available for this outcome.'} />}
        </StageCard>
      </div>
      {footer}
    </section>
  );
}
