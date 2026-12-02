/**
 * @license
 * SPDX-License-Identifier: BUSL-1.1
 */

// The Model step, in Apple's design language, as three scenes: Ask (what to predict, and every
// training option in one settings panel), Train (the live theatre) and Understand (the result,
// every result view, and every next action). All model tools stay one tap away in the tool bar.
import React, { useState } from 'react';
import { motion } from 'motion/react';
import { Check, ChevronRight, Download, FileCode2, Pin, Play, Square } from 'lucide-react';
import Arena from './Arena';
import Boundary, { BoundaryLegend } from './Boundary';
import TreeFlow from './TreeFlow';
import LearningCurve, { LearningLegend } from './LearningCurve';
import ConfusionGrid from './ConfusionGrid';
import ImportanceChart from './ImportanceChart';
import type { BoundaryFrame, FeatureWeight, LossHistory, Outcome, Runner, TreeNode } from './types';
import { SF, SF_ROUNDED, ink, sys } from './apple';

export type SceneId = 'ask' | 'train' | 'understand';

// ------------------------------------------------------------------ the tool bar: every model tool, always visible
export const MODEL_TOOLS = [
  { id: 'train', label: 'Train', hint: 'Pick what to predict and train, one algorithm or all of them (AutoML)' },
  { id: 'registry', label: 'Models', hint: 'Saved models: versions, stages, approvals, model cards' },
  { id: 'explain', label: 'Explain', hint: 'Why a model predicts what it does' },
  { id: 'predict', label: 'Predict', hint: 'Score one case or a whole dataset' },
  { id: 'monitor', label: 'Monitor', hint: 'Is a model still valid on new data?' },
  { id: 'checks', label: 'Checks', hint: 'Useful columns and fairness across groups' },
  { id: 'forecast', label: 'Forecast', hint: 'How a number will move over time' },
  { id: 'decide', label: 'Decide', hint: 'Simulate, optimise and ask what-if' },
  { id: 'automate', label: 'Automate', hint: 'Run again, or on a schedule' },
] as const;

export function ModelToolbar({ active = 'train', onOpen }: { active?: string; onOpen?: (id: string) => void }) {
  return (
    <nav aria-label="Model tools" className="-mx-4 px-4 sm:mx-0 sm:px-0 overflow-x-auto scrollbar-none">
      <ul className="flex w-max items-center gap-1 rounded-full p-1 bg-fill">
        {MODEL_TOOLS.map(t => (
          <li key={t.id}>
            <button type="button" title={t.hint} onClick={() => onOpen?.(t.id)} data-agent={`model-tab-${t.id}`} aria-current={active === t.id ? 'page' : undefined}
              className={`h-8 px-3.5 rounded-full text-[13px] font-medium transition-colors ${active === t.id ? 'bg-raised text-label shadow-sm' : 'text-label-2 hover:text-label'}`}>{t.label}</button>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/** Where you are: Ask → Train → Understand. */
export function SceneSteps({ at }: { at: SceneId }) {
  const steps: [SceneId, string][] = [['ask', 'Ask'], ['train', 'Train'], ['understand', 'Understand']];
  const i = steps.findIndex(s => s[0] === at);
  return (
    <ol className="flex items-center gap-2 text-[13px]" aria-label="Model steps" style={{ fontFamily: SF }}>
      {steps.map(([id, label], k) => (
        <li key={id} className="flex items-center gap-2">
          <span className={`flex items-center gap-1.5 font-medium ${k === i ? 'text-label' : k < i ? 'text-label-2' : 'text-label-3'}`}>
            <span className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] ${k === i ? 'bg-label text-canvas' : k < i ? 'bg-label/15 text-label' : 'ring-1 ring-label/20'}`}>
              {k < i ? <Check className="w-3 h-3" /> : k + 1}
            </span>{label}
          </span>
          {k < steps.length - 1 && <span className="w-8 h-px bg-label/15" />}
        </li>
      ))}
    </ol>
  );
}

// ------------------------------------------------------------------ Apple settings-style building blocks
const Group = ({ title, footer, children }: { title?: string; footer?: string; children: React.ReactNode }) => (
  <section>
    {title && <h4 className="px-4 pb-1.5 text-[13px] uppercase tracking-[0.02em] text-label-2">{title}</h4>}
    <div className="rounded-[12px] bg-raised overflow-hidden" style={{ boxShadow: 'var(--elevation-1)' }}>{children}</div>
    {footer && <p className="px-4 pt-1.5 text-[12.5px] leading-snug text-label-2">{footer}</p>}
  </section>
);
const Row = ({ label, value, last, children }: { label: string; value?: React.ReactNode; last?: boolean; children?: React.ReactNode }) => (
  <div className="flex items-center gap-3 pl-4">
    <div className="flex-1 flex items-center gap-3 py-2.5 pr-4 min-h-[44px]" style={{ boxShadow: last ? undefined : 'inset 0 -0.5px 0 var(--separator, rgba(60,60,67,0.18))' }}>
      <span className="flex-1 text-[15px] text-label">{label}</span>
      {value !== undefined && <span className="text-[15px] text-label-2 tabular-nums">{value}</span>}
      {children}
    </div>
  </div>
);
const Seg = ({ options, value }: { options: string[]; value: string }) => (
  <span className="inline-flex p-[2px] rounded-[9px] bg-fill text-[13px]">
    {options.map(o => <span key={o} className={`px-2.5 h-[26px] inline-flex items-center rounded-[7px] ${o === value ? 'bg-raised text-label font-medium shadow-sm' : 'text-label-2'}`}>{o}</span>)}
  </span>
);
const Toggle = ({ on }: { on: boolean }) => (
  <span className={`relative inline-flex w-[46px] h-[28px] rounded-full transition-colors ${on ? 'bg-green' : 'bg-fill'}`}>
    <span className={`absolute top-[2px] w-6 h-6 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-[20px]' : 'translate-x-[2px]'}`} />
  </span>
);

// ------------------------------------------------------------------ 1 · Ask
export type TargetChoice = { name: string; kind: 'Yes / no' | 'Category' | 'Number'; fit: number; fitLabel: string; note: string };

export function AskScene({ targets, chosen, rows, columns }: { targets: TargetChoice[]; chosen: string; rows: number; columns: number }) {
  const [advanced, setAdvanced] = useState(true);
  return (
    <section className="grid grid-cols-1 xl:grid-cols-[1.25fr_1fr] gap-8" style={{ fontFamily: SF }}>
      <div className="space-y-6">
        <div>
          <h2 className="text-[30px] sm:text-[38px] leading-[1.08] font-bold tracking-[-0.02em] text-label">What do you want to predict?</h2>
          <p className="mt-2 text-[17px] text-label-2 max-w-xl">Choose a column. The studio learns it from the other columns of your {rows.toLocaleString()} rows, and shows how well it really works on rows it never saw.</p>
        </div>
        <Group title="Suggested" footer="Suggestions come from the column statistics: how varied the column is and how much the other columns say about it.">
          {targets.map((t, i) => {
            const on = t.name === chosen;
            return (
              <button key={t.name} type="button" className="w-full text-left flex items-center gap-3 pl-4">
                <span className="flex-1 flex items-center gap-4 py-3 pr-4" style={{ boxShadow: i < targets.length - 1 ? 'inset 0 -0.5px 0 var(--separator, rgba(60,60,67,0.18))' : undefined }}>
                  <span className="flex-1 min-w-0">
                    <span className="block text-[16px] text-label">{t.name}</span>
                    <span className="block text-[13px] text-label-2">{t.kind} · {t.note}</span>
                  </span>
                  <span className="hidden sm:flex items-center gap-2 w-[150px]">
                    <span className="flex-1 h-[5px] rounded-full bg-fill overflow-hidden"><motion.span className="block h-full rounded-full" style={{ background: on ? sys('blue', false) : 'var(--color-label-3, #8e8e93)' }} initial={{ width: 0 }} animate={{ width: `${t.fit * 100}%` }} transition={{ type: 'spring', stiffness: 120, damping: 20, delay: i * 0.04 }} /></span>
                    <span className="w-[64px] text-[13px] text-label-2">{t.fitLabel}</span>
                  </span>
                  <span className="w-5 flex justify-center">{on && <Check className="w-[18px] h-[18px] text-blue" strokeWidth={2.6} />}</span>
                </span>
              </button>
            );
          })}
        </Group>
      </div>

      {/* Every training option, in one settings panel (nothing hidden away). */}
      <div className="space-y-6">
        <Group title="How to train" footer="Compare all tries every algorithm with 5-fold cross-validation and keeps the best (AutoML).">
          <Row label="Algorithms"><Seg options={['Compare all', 'One']} value="Compare all" /></Row>
          <Row label="Algorithm" value="Gradient boosting"><ChevronRight className="w-4 h-4 text-label-3" /></Row>
          <Row label="Problem type" last><Seg options={['Yes/no', 'Number', 'Groups']} value="Yes/no" /></Row>
        </Group>
        <Group title="Data">
          <Row label="Columns to use" value={`${columns - 2} of ${columns}`}><ChevronRight className="w-4 h-4 text-label-3" /></Row>
          <Row label="Rows kept for testing" value="20 %" />
          <Row label="How to pick them" last><Seg options={['Random', 'By date', 'By group']} value="Random" /></Row>
        </Group>
        <Group title="Tuning" footer="Tries settings on the training folds only, so test scores stay honest.">
          <Row label="Tune settings"><Toggle on /></Row>
          <Row label="Trials" value="20" last />
        </Group>
        <div>
          <button type="button" onClick={() => setAdvanced(a => !a)} className="px-4 pb-1.5 text-[13px] uppercase tracking-[0.02em] text-label-2 flex items-center gap-1">
            Advanced <ChevronRight className={`w-3.5 h-3.5 transition-transform ${advanced ? 'rotate-90' : ''}`} />
          </button>
          {advanced && (
            <div className="rounded-[12px] bg-raised overflow-hidden" style={{ boxShadow: 'var(--elevation-1)' }}>
              <Row label="Trees" value="200" /><Row label="Maximum depth" value="Automatic" /><Row label="Clusters (for groups)" value="3" />
              <Row label="Neural network iterations" value="300" /><Row label="Random seed" value="42" last />
            </div>
          )}
        </div>
        <button type="button" className="w-full h-[50px] rounded-[14px] bg-label text-canvas text-[17px] font-semibold flex items-center justify-center gap-2 active:scale-[0.99] transition-transform">
          <Play className="w-4 h-4 fill-current" /> Train
        </button>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ 2 · Train (always a dark stage)
export function TrainStage({ target, runners, previousOrder, frame, mapAxes, tree, loss, progress, status, elapsed }: {
  target: string; runners: Runner[]; previousOrder?: string[]; frame: BoundaryFrame;
  mapAxes: { x: string; y: string; xRange: [string, string]; yRange: [string, string]; held: string[] };
  tree: TreeNode; loss: LossHistory; progress: number; status: string; elapsed: string;
}) {
  const c = ink(true);
  const Card = ({ title, sub, foot, children }: { title: string; sub: string; foot?: React.ReactNode; children: React.ReactNode }) => (
    <div className="rounded-[20px] p-4 sm:p-5 min-w-0" style={{ background: '#1C1C1E' }}>
      <h4 className="text-[17px] font-semibold text-white">{title}</h4>
      <p className="mt-0.5 mb-3 text-[13px]" style={{ color: c.secondary }}>{sub}</p>
      {children}
      {foot && <div className="mt-3">{foot}</div>}
    </div>
  );
  return (
    <section className="relative rounded-[28px] p-5 sm:p-8 text-white" style={{ background: '#000', colorScheme: 'dark', fontFamily: SF }} aria-label="Training">
      <header className="flex flex-wrap items-end gap-x-6 gap-y-3">
        <div className="flex-1 min-w-[260px]">
          <p className="text-[13px] font-semibold" style={{ color: sys('green', true) }}>Training</p>
          <h3 className="mt-1 text-[28px] sm:text-[34px] leading-tight font-bold tracking-[-0.02em]">Learning to predict {target}</h3>
        </div>
        <div className="flex items-center gap-4">
          <span className="text-[13px] tabular-nums" style={{ color: c.secondary }}>{elapsed}</span>
          <button type="button" className="h-9 px-4 rounded-full text-[15px] font-medium flex items-center gap-2" style={{ background: 'rgba(118,118,128,0.24)' }}><Square className="w-3 h-3 fill-current" /> Stop</button>
        </div>
      </header>
      {/* Overall progress, Apple-thin. */}
      <div className="mt-5 h-[4px] rounded-full overflow-hidden" style={{ background: 'rgba(118,118,128,0.3)' }}>
        <motion.div className="h-full rounded-full" style={{ background: sys('blue', true) }} initial={{ width: 0 }} animate={{ width: `${progress * 100}%` }} transition={{ type: 'spring', stiffness: 60, damping: 20 }} />
      </div>
      <p className="mt-2 text-[13px] tabular-nums" style={{ color: c.secondary }}>{status}</p>

      <div className="mt-8">
        <h4 className="text-[20px] font-semibold">The race</h4>
        <p className="mt-0.5 mb-4 text-[13px]" style={{ color: c.secondary }}>Five algorithms, each tested on the same 5 folds. Tap one to follow it.</p>
        <Arena runners={runners} previousOrder={previousOrder} dark />
      </div>

      <div className="mt-8 grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card title="Where it draws the line" sub={`The leader’s chance of “leaves”, by ${mapAxes.x.toLowerCase()} and ${mapAxes.y.toLowerCase()}`} foot={<BoundaryLegend />}>
          <Boundary frame={frame} xLabel={mapAxes.x} yLabel={mapAxes.y} xRange={mapAxes.xRange} yRange={mapAxes.yRange} />
        </Card>
        <Card title="Error, round by round" sub="Lower is better. Unseen rows show when it starts to memorise." foot={<LearningLegend />}>
          <LearningCurve loss={loss} />
        </Card>
        <div className="lg:col-span-2">
          <Card title="How rows flow through it" sub="The leading tree’s real splits. Each branch is as wide as the rows that go that way.">
            <TreeFlow tree={tree} positive="leave" />
          </Card>
        </div>
      </div>
      <p className="mt-4 text-[12px]" style={{ color: c.tertiary }}>Map: other columns held at typical values ({mapAxes.held.join(', ')}).</p>
    </section>
  );
}

// ------------------------------------------------------------------ 3 · Understand
export function UnderstandScene({ winner, target, metrics, verdict, outcome, features, comparison, dark }: {
  winner: string; target: string; metrics: { label: string; value: string; note: string }[]; verdict: string; outcome: Outcome;
  features: (FeatureWeight & { lo?: number; hi?: number })[]; comparison: { name: string; mean: number; sd: number }[]; dark: boolean;
}) {
  const c = ink(true);
  const pill = 'h-11 px-5 rounded-full text-[15px] font-semibold flex items-center gap-2';
  return (
    <section className="space-y-6" style={{ fontFamily: SF }}>
      {/* The verdict, on the dark stage. */}
      <div className="rounded-[28px] p-6 sm:p-10 text-white" style={{ background: '#000' }}>
        <p className="text-[13px] font-semibold" style={{ color: sys('green', true) }}>Best of {comparison.length} algorithms · measured on rows it never saw</p>
        <h2 className="mt-2 text-[30px] sm:text-[44px] leading-[1.08] font-bold tracking-[-0.025em] max-w-4xl">{winner} {verdict}</h2>
        <dl className="mt-8 grid grid-cols-2 lg:grid-cols-4 gap-3">
          {metrics.map(m => (
            <div key={m.label} className="rounded-[18px] px-5 py-4" style={{ background: '#1C1C1E' }}>
              <dt className="text-[13px]" style={{ color: c.secondary }}>{m.label}</dt>
              <dd className="mt-1 text-[34px] leading-none font-semibold tabular-nums" style={{ fontFamily: SF_ROUNDED }}>{m.value}</dd>
              <p className="mt-1.5 text-[12px]" style={{ color: c.secondary }}>{m.note}</p>
            </div>
          ))}
        </dl>
        {/* Every next step, in one row. */}
        <div className="mt-8 flex flex-wrap gap-2.5">
          <button type="button" className={`${pill} bg-white text-black`}>Explain its predictions</button>
          <button type="button" className={pill} style={{ background: 'rgba(118,118,128,0.24)' }}>Predict new rows</button>
          <button type="button" className={pill} style={{ background: 'rgba(118,118,128,0.24)' }}>Save to Models</button>
          <button type="button" className={pill} style={{ background: 'rgba(118,118,128,0.24)' }}>Monitor</button>
          <button type="button" className={pill} style={{ background: 'rgba(118,118,128,0.24)' }}><Pin className="w-4 h-4" /> Pin to dashboard</button>
          <button type="button" className={pill} style={{ background: 'rgba(118,118,128,0.24)' }}><Download className="w-4 h-4" /> Download model</button>
          <button type="button" className={pill} style={{ background: 'rgba(118,118,128,0.24)' }}><FileCode2 className="w-4 h-4" /> Notebook or script</button>
          <button type="button" className={pill} style={{ background: 'transparent', color: sys('blue', true) }}><Play className="w-4 h-4 fill-current" /> Replay training</button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="card p-5 sm:p-6">
          <h3 className="text-[20px] font-semibold text-label">On {outcome.truePos + outcome.trueNeg + outcome.falsePos + outcome.falseNeg} rows it never saw</h3>
          <p className="mt-1 mb-4 text-[14px] text-label-2">Each square is one customer.</p>
          <ConfusionGrid outcome={outcome} dark={dark} />
        </div>
        <div className="card p-5 sm:p-6">
          <h3 className="text-[20px] font-semibold text-label">What it relies on to predict {target}</h3>
          <p className="mt-1 mb-5 text-[14px] text-label-2">Accuracy lost when a column is shuffled. The thin line is the range across the 5 folds.</p>
          <ImportanceChart features={features} dark={dark} />
        </div>
      </div>

      {/* The full comparison, and every other result view. */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Group title="All algorithms" footer="Mean accuracy of the 5 folds, ± how much it varied between folds.">
          {comparison.map((m, i) => (
            <Row key={m.name} label={m.name} last={i === comparison.length - 1}
              value={<span><span className="text-label font-semibold" style={{ fontFamily: SF_ROUNDED }}>{m.mean.toFixed(3)}</span> <span className="text-label-3">±{m.sd.toFixed(3)}</span></span>} />
          ))}
        </Group>
        <Group title="More results">
          {['Predictions for every row', 'Actual vs predicted', 'Inside the ensemble', 'Neural network training', 'Groups found (clustering)', 'Agent’s analysis'].map((l, i, a) => (
            <Row key={l} label={l} last={i === a.length - 1}><ChevronRight className="w-4 h-4 text-label-3" /></Row>
          ))}
        </Group>
      </div>
    </section>
  );
}
