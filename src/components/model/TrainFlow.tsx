/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// Train, in three scenes. Ask: what to predict, and every training setting in one settings panel.
// Train: the live stage (the race moves as each fold's real score arrives from the engine; the best
// model's map, tree and learning curve follow). Understand: the verdict, where it's right and wrong,
// what it relies on, every detail of the run, and every next step. "One algorithm" keeps the
// single-model trainer with all its options.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { ChevronRight, Lightbulb, Play, RotateCcw, Send, SlidersHorizontal } from 'lucide-react';
import type { Dataset } from '../../types';
import { useCapability } from '../../engine/useCapability';
import { useLogRun } from '../../contexts/WorkspaceContext';
import { isIdentifierColumn } from '../../utils/csvParser';
import { BUDGETS, Chips, METRICS, SPLITS, AutoMLResult, automlHeadline, useAutoMLForm } from './AutoMLPanel';
import { metricLabel, metricValue, useModels } from './models';
import PinButton from '../pins/PinButton';
import { num } from '../stats/methodKit';
import { Group, Row, RowSelect, SceneSteps, Seg, Toggle, TrainStage, type MapView, type SceneId, type TreeView } from './theatre/Scenes';
import ConfusionGrid from './theatre/ConfusionGrid';
import ImportanceChart from './theatre/ImportanceChart';
import type { LossHistory, Runner, TreeNode } from './theatre/types';
import { SF, SF_ROUNDED, ink, sys } from './theatre/apple';

type Live = Record<string, any>;
type Tab = 'explain' | 'predict' | 'registry' | 'monitor';

// ------------------------------------------------------------------ turning engine events into the stage
/** The race from the engine's events: each family's fold scores as they finish, then its best tuning try. */
export function runnersFrom(events: Live[]): Runner[] {
  const by = new Map<string, Runner & { order: number }>();
  for (const e of events) {
    if (e.type !== 'fold' && e.type !== 'trial') continue;
    const r: Runner & { order: number } = by.get(e.family) ?? { name: e.label, folds: [], totalFolds: e.folds ?? (e.scores?.length ?? 5), order: by.size };
    if (e.type === 'fold') { r.folds = [...r.folds]; r.folds[e.fold] = e.score; r.totalFolds = e.folds; }
    else r.folds = [...e.scores];
    r.folds = r.folds.filter(v => v != null);
    r.done = r.folds.length >= r.totalFolds;
    by.set(e.family, r);
  }
  return [...by.values()].sort((a, b) => a.order - b.order).map(({ order: _o, ...r }) => r);
}
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const ranking = (rs: Runner[]) => [...rs].sort((a, b) => mean(b.folds) - mean(a.folds)).map(r => r.name);

const toTree = (n: any): TreeNode => (n.leaf
  ? { n: n.n, pos: n.pos, mean: n.mean, leaf: n.leaf }
  : { n: n.n, pos: n.pos, mean: n.mean, rule: n.rule, feature: n.feature, threshold: n.threshold, left: toTree(n.left), right: toTree(n.right) });
const mapView = (m: any): MapView | null => (m ? {
  frame: { grid: m.grid, points: m.points, checkpoint: '' }, x: m.x.name, y: m.y.name, xRange: [m.x.from, m.x.to], yRange: [m.y.from, m.y.to], held: m.heldAt ?? [], positive: m.positive,
} : null);
const treeView = (t: any, positive: string): TreeView | null => (t ? { tree: toTree(t.tree), agreement: t.agreement, agreementKind: t.agreementKind, positive } : null);
const curveView = (c: any): LossHistory | null => (c ? { train: c.train, valid: c.valid, steps: c.steps, unit: c.unit, metric: c.metric } : null);

/** Facts about a column as a target, from its real statistics. */
function targetFacts(c: Dataset['columns'][number], rows: number): string {
  if (c.type === 'numeric' && c.distinctCount > 12) return `Number · ${num(c.statistics.min)} to ${num(c.statistics.max)}`;
  const top = c.statistics.mostCommon?.[0];
  const kind = c.distinctCount === 2 ? 'Yes / no' : `${c.distinctCount} categories`;
  return top ? `${kind} · ${Math.round((top.count / Math.max(1, rows)) * 100)} % “${top.value}”` : kind;
}

// ------------------------------------------------------------------ the flow
export default function TrainFlow({ dataset, onOpen, oneAlgorithm }: {
  dataset: Dataset; onOpen: (tab: Tab, modelId?: string) => void;
  /** The single-model trainer (all its options and results), shown for “One algorithm”. */
  oneAlgorithm: React.ReactNode;
}) {
  const f = useAutoMLForm(dataset);
  const run = useCapability('ml.automl', dataset);
  const logRun = useLogRun();
  const { refresh, select } = useModels();
  const [mode, setMode] = useState<'all' | 'one'>('all');
  const [ranParams, setRanParams] = useState<Record<string, unknown>>({});
  const [editing, setEditing] = useState(false);
  const [showAllTargets, setShowAllTargets] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [pickColumns, setPickColumns] = useState(false);
  const r = run.result as any;
  const running = run.phase === 'syncing' || run.phase === 'running';
  const scene: SceneId = running ? 'train' : r && !editing ? 'understand' : 'ask';
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => { top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, [scene]);

  // Log the run once it finishes, refresh the registry, and work with the new model from here on.
  useEffect(() => {
    if (!r) return;
    const champ = r.champion?.label ?? 'a model';
    const primary = r.task === 'classification' ? (r.test?.rocAuc != null ? `ROC AUC ${num(r.test.rocAuc)}` : `accuracy ${num(r.test?.accuracy)}`) : `R² ${num(r.test?.r2)}`;
    logRun({ kind: 'engine', title: `AutoML: predict ${r.target}`, summary: `${champ} won (${primary} on held-out test data)${r.model?.name ? `, saved as ${r.model.name} v${r.model.version}` : ''}.`, status: 'succeeded', params: { capability: 'ml.automl', params: ranParams, runId: r.runId, view: { kind: 'automl' } }, result: r });
    if (r.model?.id) { select(r.model.id); refresh(); }
    setEditing(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r]);

  const start = () => { const p = f.params(); setRanParams(p); setEditing(false); void run.run(p, { job: true }); };

  // The stage's data: live events while running, the result afterwards (with its recorded events, or the leaderboard).
  const events = run.live as Live[];
  const liveRunners = useMemo(() => runnersFrom(events), [events]);
  const runners = liveRunners.length || !r ? liveRunners
    : (r.leaderboard ?? []).filter((b: any) => b.foldScores).map((b: any) => ({ name: b.label, folds: b.foldScores, totalFolds: b.foldScores.length, done: true }));
  const previousOrder = useMemo(() => ranking(runnersFrom(events.slice(0, -1))), [events]);
  const lastLive = (type: string) => [...events].reverse().find(e => e.type === type) ?? null;
  const positive = String(r?.positiveClass ?? lastLive('map')?.positive ?? 'yes');
  const scoring = (r?.scoring as string) ?? f.scoring;
  const stageProps = {
    target: f.target, runners, previousOrder, metric: metricLabel(scoring),
    map: mapView(r?.live?.map ?? lastLive('map')), tree: treeView(r?.live?.tree ?? lastLive('tree'), positive), curve: curveView(r?.live?.curve ?? lastLive('curve')),
  };
  const done = runners.reduce((a, x) => a + x.folds.length, 0), total = runners.reduce((a, x) => a + x.totalFolds, 0);
  const status = run.phase === 'syncing' ? 'Sending your data to the engine…'
    : `${run.message || 'Training'}${total ? ` · ${done} of ${total} first-try folds scored` : ''}`;

  return (
    <div ref={top} className="space-y-6 scroll-mt-24" style={{ fontFamily: SF }} data-agent="area-automl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {mode === 'all' ? <SceneSteps at={scene} can={{ ask: !running, understand: !!r && !running }} onGo={s => setEditing(s === 'ask')} /> : <span />}
        <Seg value={mode} onChange={v => setMode(v)} agent="train-mode" options={[
          { value: 'all', label: 'Compare all algorithms', agent: 'train-mode-all' },
          { value: 'one', label: 'One algorithm', agent: 'train-mode-one' },
        ]} />
      </div>

      {mode === 'one' && <div className="animate-fade-in">{oneAlgorithm}</div>}

      {mode === 'all' && scene === 'ask' && <AskScene f={f} dataset={dataset} advanced={advanced} setAdvanced={setAdvanced} showAll={showAllTargets} setShowAll={setShowAllTargets}
        pickColumns={pickColumns} setPickColumns={setPickColumns} onStart={start} error={run.error} hasResult={!!r} onBack={() => setEditing(false)} />}

      {mode === 'all' && scene === 'train' && (
        <TrainStage {...stageProps} running progress={run.progress} status={status} onStop={run.cancel} />
      )}

      {mode === 'all' && scene === 'understand' && r && (
        <UnderstandScene r={r} params={ranParams} stage={stageProps} events={events} onOpen={onOpen} onChange={() => setEditing(true)} onAgain={start} />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ 1 · Ask
function AskScene({ f, dataset, advanced, setAdvanced, showAll, setShowAll, pickColumns, setPickColumns, onStart, error, hasResult, onBack }: {
  f: ReturnType<typeof useAutoMLForm>; dataset: Dataset; advanced: boolean; setAdvanced: (v: boolean) => void; showAll: boolean; setShowAll: (v: boolean) => void;
  pickColumns: boolean; setPickColumns: (v: boolean) => void; onStart: () => void; error: string | null; hasResult: boolean; onBack: () => void;
}) {
  // Columns that can be predicted: not IDs, not dates; the chosen one first, then yes/no, categories, numbers.
  const candidates = useMemo(() => {
    const rank = (c: Dataset['columns'][number]) => (c.distinctCount === 2 ? 0 : c.type !== 'numeric' || c.distinctCount <= 12 ? 1 : 2);
    return dataset.columns.filter(c => c.type !== 'datetime' && !isIdentifierColumn(c, dataset.rowCount) && c.distinctCount > 1)
      .sort((a, b) => rank(a) - rank(b));
  }, [dataset]);
  const shown = showAll ? candidates : [candidates.find(c => c.name === f.target), ...candidates.filter(c => c.name !== f.target)].filter(Boolean).slice(0, 6) as typeof candidates;
  const kind = f.task === 'regression' ? 'An amount (regression)' : f.binary ? 'Yes / no (binary classification)' : 'A category (classification)';
  return (
    <section className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] gap-8 animate-fade-in">
      <div className="space-y-6 min-w-0">
        <div>
          <h2 className="text-[30px] sm:text-[38px] leading-[1.08] font-bold tracking-[-0.02em] text-label">What do you want to predict?</h2>
          <p className="mt-2 text-[17px] text-label-2 max-w-xl">Choose a column. The studio tries every suitable algorithm on your {dataset.rowCount.toLocaleString()} rows, tunes each one, and shows how well the best really works on rows it never saw.</p>
        </div>
        <Group title="Columns you can predict" footer={candidates.length > 6 && <button type="button" className="text-blue" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show fewer' : `Show all ${candidates.length} columns`}</button>}>
          {shown.map((c, i) => {
            const on = c.name === f.target;
            return (
              <button key={c.name} type="button" onClick={() => f.setTarget(c.name)} aria-pressed={on} data-agent={`automl-target-${c.name}`} className="w-full text-left pl-4 hover:bg-fill/40 transition-colors">
                <span className="flex items-center gap-4 py-3 pr-4" style={{ boxShadow: i < shown.length - 1 ? 'inset 0 -0.5px 0 var(--separator, rgba(60,60,67,0.18))' : undefined }}>
                  <span className="flex-1 min-w-0">
                    <span className="block text-[16px] text-label truncate">{c.name}</span>
                    <span className="block text-[13px] text-label-2 truncate">{targetFacts(c, dataset.rowCount)}{c.missingCount ? ` · ${c.missingCount.toLocaleString()} missing` : ''}</span>
                  </span>
                  <span className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 ${on ? 'bg-blue text-white' : 'ring-1 ring-label/20'}`}>{on && <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="3"><path d="M5 12.5 10 17 19 7" /></svg>}</span>
                </span>
              </button>
            );
          })}
        </Group>
      </div>

      {/* Every training setting, in one settings panel. */}
      <div className="space-y-6 min-w-0">
        <Group title="What to predict" footer={kind}>
          <Row label="Predict" htmlFor="automl-target" last>
            <RowSelect id="automl-target" data-agent="automl-target" value={f.target} onChange={e => f.setTarget(e.target.value)}>
              {f.cols.map(c => <option key={c} value={c}>{c}</option>)}
            </RowSelect>
          </Row>
        </Group>
        <Group title="How to search" footer="Each algorithm is tuned with cross-validation on the training rows; the test rows judge only the winner.">
          <Row label="Search time" htmlFor="automl-budget">
            <RowSelect id="automl-budget" data-agent="automl-budget" value={f.budget} onChange={e => f.setBudget(Number(e.target.value))}>
              {BUDGETS.map(b => <option key={b.s} value={b.s}>{b.label}</option>)}
            </RowSelect>
          </Row>
          <Row label="Judge models by" htmlFor="automl-metric" last>
            <RowSelect id="automl-metric" data-agent="automl-metric" value={f.metric} onChange={e => f.setMetric(e.target.value)}>
              {METRICS[f.task].map(m => <option key={m.value} value={m.value}>{m.label}</option>)}
            </RowSelect>
          </Row>
        </Group>
        <Group title="Data">
          <Row label="Columns to use" sub={f.features.length ? f.features.join(', ') : `All ${f.others.length} other columns`}>
            <button type="button" className="text-[15px] text-blue" onClick={() => setPickColumns(!pickColumns)} data-agent="automl-features-open">{pickColumns ? 'Done' : 'Choose'}</button>
          </Row>
          {pickColumns && <div className="px-4 py-3" style={{ boxShadow: 'inset 0 -0.5px 0 var(--separator, rgba(60,60,67,0.18))' }}>
            <Chips id="automl-features" label="Use these columns (all others when none are chosen)" options={f.others} value={f.features} onChange={f.setFeatures} />
          </div>}
          <Row label="Split the rows" htmlFor="automl-holdout" sub={f.holdout === '80-0-20' ? 'Cross-validation picks the model; the test rows judge it.' : 'Validation rows give a second, independent check.'}>
            <RowSelect id="automl-holdout" data-agent="automl-holdout" value={f.holdout} onChange={e => f.setHoldout(e.target.value)}>
              {SPLITS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
            </RowSelect>
          </Row>
          <Row label="How to hold out test rows" htmlFor="automl-split" last={f.split !== 'time' && f.split !== 'group'}>
            <RowSelect id="automl-split" data-agent="automl-split" value={f.split} onChange={e => { f.setSplit(e.target.value as typeof f.split); f.setSplitCol(''); }}>
              <option value="auto">Automatic</option><option value="random">Random rows</option><option value="time">Latest rows (by date)</option><option value="group">Whole groups (e.g. customers)</option>
            </RowSelect>
          </Row>
          {(f.split === 'time' || f.split === 'group') && (
            <Row label={f.split === 'time' ? 'Date column' : 'Group column'} htmlFor="automl-splitcol" last>
              <RowSelect id="automl-splitcol" data-agent="automl-splitcol" value={f.splitCol} onChange={e => f.setSplitCol(e.target.value)}>
                <option value="">Choose…</option>
                {f.others.map(c => <option key={c} value={c}>{c}</option>)}
              </RowSelect>
            </Row>
          )}
        </Group>
        <Group title="Save as">
          <Row label="Model name" htmlFor="automl-name" last>
            <input id="automl-name" data-agent="automl-name" value={f.name} onChange={e => f.setName(e.target.value)} placeholder={`${f.target.toLowerCase().replace(/\W+/g, '-')}-model`}
              className="bg-transparent text-right text-[15px] text-label outline-none placeholder:text-label-3 min-w-0 w-[55%]" />
          </Row>
        </Group>
        <div>
          <button type="button" onClick={() => setAdvanced(!advanced)} aria-expanded={advanced} data-agent="automl-advanced" className="px-4 pb-1.5 text-[13px] uppercase tracking-[0.02em] text-label-2 flex items-center gap-1">
            <SlidersHorizontal className="w-3.5 h-3.5" /> More options <ChevronRight className={`w-3.5 h-3.5 transition-transform ${advanced ? 'rotate-90' : ''}`} />
          </button>
          {advanced && (
            <div className="space-y-6 animate-fade-in">
              <Group footer="Nested cross-validation scores the whole search fairly (slower). Interactions let simple models use pairs of columns together.">
                {f.task === 'classification' && (
                  <Row label="Calibrate probabilities" htmlFor="automl-calibrate">
                    <RowSelect id="automl-calibrate" value={f.calibrate} onChange={e => f.setCalibrate(e.target.value as typeof f.calibrate)}>
                      <option value="none">No</option><option value="sigmoid">Platt (small data)</option><option value="isotonic">Isotonic (large data)</option>
                    </RowSelect>
                  </Row>
                )}
                {f.texts.length > 0 && (
                  <Row label="Free-text columns" sub={f.texts.join(', ')} htmlFor="automl-encoder">
                    <RowSelect id="automl-encoder" value={f.encoder} onChange={e => f.setEncoder(e.target.value as typeof f.encoder)}>
                      <option value="tfidf">Word statistics (fast)</option><option value="minilm-en">Meaning, English</option><option value="minilm-multilingual">Meaning, 50+ languages</option>
                    </RowSelect>
                  </Row>
                )}
                <Row label="Nested cross-validation"><Toggle on={f.nested} onChange={f.setNested} label="Nested cross-validation" agent="automl-nested" /></Row>
                <Row label="Add interaction features" last={!f.binary}><Toggle on={f.interactions} onChange={f.setInteractions} label="Add interaction features" agent="automl-interactions" /></Row>
                {f.binary && (
                  <>
                    <Row label="Cost of a false alarm" htmlFor="automl-fp">
                      <input id="automl-fp" type="number" inputMode="decimal" min={0} step="any" placeholder="Optional" value={f.costFp} onChange={e => f.setCostFp(e.target.value)} className="bg-transparent text-right text-[15px] text-label outline-none w-28" />
                    </Row>
                    <Row label="Cost of a miss" htmlFor="automl-fn" last>
                      <input id="automl-fn" type="number" inputMode="decimal" min={0} step="any" placeholder="Optional" value={f.costFn} onChange={e => f.setCostFn(e.target.value)} className="bg-transparent text-right text-[15px] text-label outline-none w-28" />
                    </Row>
                  </>
                )}
              </Group>
              <Group title="Fairness">
                <div className="px-4 py-3">
                  <Chips id="automl-sensitive" label="Check fairness across (e.g. gender, age band)" options={f.others.filter(c => (dataset.columns.find(x => x.name === c)?.distinctCount ?? 99) <= 20)} value={f.sensitive} onChange={f.setSensitive} empty="No columns with few enough groups." />
                </div>
              </Group>
            </div>
          )}
        </div>
        <div className="space-y-2">
          <button type="button" onClick={onStart} disabled={!!f.issue} data-agent="automl-run"
            className="w-full h-[52px] rounded-[14px] bg-label text-canvas text-[17px] font-semibold flex items-center justify-center gap-2 active:scale-[0.99] transition-transform disabled:opacity-40">
            <Play className="w-4 h-4 fill-current" /> Train
          </button>
          {f.issue && <p className="text-[13px] text-label-2 text-center">{f.issue}</p>}
          {error && <p className="text-[13px] text-red text-center" role="alert">{error}</p>}
          {hasResult && <button type="button" onClick={onBack} className="w-full text-[15px] text-blue">Back to the last result</button>}
        </div>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------ 3 · Understand
function UnderstandScene({ r, params, stage, events, onOpen, onChange, onAgain }: {
  r: any; params: Record<string, unknown>; stage: Omit<React.ComponentProps<typeof TrainStage>, 'running' | 'progress' | 'status'>; events: Live[];
  onOpen: (tab: Tab, modelId?: string) => void; onChange: () => void; onAgain: () => void;
}) {
  const c = ink(true);
  const cls = r.task === 'classification';
  const test = r.test ?? {};
  const key = cls ? (test.rocAuc != null ? 'rocAuc' : 'accuracy') : 'r2';
  const pct = (v?: number | null) => (v == null ? '—' : `${Math.round(v * 100)} %`);
  const binary = cls && r.classes?.length === 2 && r.confusionMatrix;
  const outcome = binary ? (() => {
    const m: number[][] = r.confusionMatrix.matrix, labels: string[] = r.confusionMatrix.labels.map(String);
    const p = labels.indexOf(String(r.positiveClass)), n = 1 - p;
    return { truePos: m[p][p], falseNeg: m[p][n], falsePos: m[n][p], trueNeg: m[n][n] };
  })() : null;
  const verdict = cls
    ? `predicts ${r.target}${test.accuracy != null ? `, and is right ${Math.round(test.accuracy * 100)} times out of 100` : ''} on rows it never saw.`
    : `predicts ${r.target}, explaining ${Math.round((test.r2 ?? 0) * 100)} % of its variation on rows it never saw.`;
  const metrics: [string, string, string][] = cls
    ? [['Accuracy', pct(test.accuracy), `on ${r.rows?.test?.toLocaleString()} test rows`], ['ROC AUC', test.rocAuc != null ? num(test.rocAuc) : '—', `a no-skill guess scores ${num(r.baseline?.test?.rocAuc ?? 0.5)}`],
      ['Catches', pct(test.recall), `of the real “${r.positiveClass ?? 'positives'}”`], ['When it says so', pct(test.precision), 'it is right this often']]
    : [['R²', num(test.r2), `on ${r.rows?.test?.toLocaleString()} test rows`], ['Typical error', num(test.mae), 'mean absolute error'], ['RMSE', num(test.rmse), 'large misses count more'],
      ['Cross-validated', num(metricValue(r.scoring, r.champion?.cvMean)), metricLabel(r.scoring)]];
  // Replay: the recorded events again, one at a time.
  const [replay, setReplay] = useState<number | null>(null);
  useEffect(() => {
    if (replay == null) return;
    if (replay >= events.length) { setReplay(null); return; }
    const t = setTimeout(() => setReplay(i => (i == null ? null : i + 1)), 90);
    return () => clearTimeout(t);
  }, [replay, events.length]);
  const replayRunners = replay != null ? runnersFrom(events.slice(0, replay)) : null;
  const pill = 'h-11 px-5 rounded-full text-[15px] font-semibold flex items-center gap-2';
  const glass = { background: 'rgba(118,118,128,0.24)' };
  return (
    <section className="space-y-6 animate-fade-in">
      <div className="rounded-[28px] p-6 sm:p-10 text-white" style={{ background: '#000' }}>
        <p className="text-[13px] font-semibold" style={{ color: sys('green', true) }}>Best of {(r.leaderboard ?? []).filter((b: any) => 'cvMean' in b).length} algorithms · measured on rows it never saw</p>
        <h2 className="mt-2 text-[28px] sm:text-[44px] leading-[1.08] font-bold tracking-[-0.025em] max-w-4xl">{r.champion?.label} {verdict}</h2>
        {outcome && outcome.truePos + outcome.falsePos === 0 && (
          <p className="mt-3 text-[15px] max-w-3xl" style={{ color: sys('orange', true) }}>It never says “{String(r.positiveClass)}” at a 50 % cut-off, so it catches none of them. Try a lower cut-off (Every detail → cut-offs), more rows, or judge models by a different metric.</p>
        )}
        {r.comparison && <p className="mt-3 text-[15px] max-w-3xl" style={{ color: c.secondary }}>{r.comparison.significant ? `Reliably better than the runner-up, ${r.comparison.runnerUp}.` : `Not reliably better than ${r.comparison.runnerUp}: either is a sound choice.`}</p>}
        <dl className="mt-8 grid grid-cols-2 lg:grid-cols-4 gap-3">
          {metrics.map(([label, value, note]) => (
            <div key={label} className="rounded-[18px] px-5 py-4" style={{ background: '#1C1C1E' }}>
              <dt className="text-[13px]" style={{ color: c.secondary }}>{label}</dt>
              <dd className="mt-1 text-[32px] leading-none font-semibold tabular-nums" style={{ fontFamily: SF_ROUNDED }}>{value}</dd>
              <p className="mt-1.5 text-[12px]" style={{ color: c.secondary }}>{note}</p>
            </div>
          ))}
        </dl>
        <div className="mt-8 flex flex-wrap gap-2.5">
          {r.model?.id && <>
            <button type="button" className={`${pill} bg-white text-black`} data-agent="automl-explain" onClick={() => onOpen('explain', r.model.id)}><Lightbulb className="w-4 h-4" /> Why it predicts that</button>
            <button type="button" className={pill} style={glass} data-agent="automl-predict" onClick={() => onOpen('predict', r.model.id)}><Send className="w-4 h-4" /> Predict new rows</button>
            <button type="button" className={pill} style={glass} data-agent="automl-models" onClick={() => onOpen('registry', r.model.id)}>Open in Models</button>
            <button type="button" className={pill} style={glass} data-agent="automl-monitor" onClick={() => onOpen('monitor', r.model.id)}>Monitor</button>
          </>}
          <span className="[&_.btn]:h-11 [&_.btn]:px-5 [&_.btn]:rounded-full [&_.btn]:text-[15px] [&_.btn]:text-white [&_.btn]:bg-[rgba(118,118,128,0.24)]">
            <PinButton agent="pin-automl-hero" pin={{ title: `AutoML: predict ${r.target}`, headline: automlHeadline(r), view: { kind: 'automl' }, capability: 'ml.automl', params, result: r }} />
          </span>
          <button type="button" className={pill} style={{ color: sys('blue', true) }} onClick={onChange} data-agent="automl-change"><RotateCcw className="w-4 h-4" /> Change settings</button>
          <button type="button" className={pill} style={{ color: sys('blue', true) }} onClick={onAgain} data-agent="automl-again"><Play className="w-4 h-4 fill-current" /> Train again</button>
        </div>
        {r.model?.name && <p className="mt-4 text-[13px]" style={{ color: c.secondary }}>Saved as {r.model.name} v{r.model.version}.</p>}
      </div>

      <TrainStage {...stage} runners={replayRunners ?? stage.runners} previousOrder={replayRunners ? ranking(runnersFrom(events.slice(0, Math.max(0, (replay ?? 1) - 1)))) : stage.previousOrder}
        running={false} progress={null} status=""
        heading={replay != null ? `Replaying the training (${replay} of ${events.length})` : undefined}
        footer={events.length > 0 && (
          <div className="mt-5 flex justify-end">
            <button type="button" onClick={() => setReplay(replay == null ? 0 : null)} data-agent="automl-replay" className="h-9 px-4 rounded-full text-[15px] font-medium flex items-center gap-2" style={glass}>
              <Play className="w-3.5 h-3.5 fill-current" /> {replay == null ? 'Replay the training' : 'Stop the replay'}
            </button>
          </div>
        )} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {outcome && (
          <motion.div className="card p-5 sm:p-6" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
            <h3 className="text-[20px] font-semibold text-label">On {r.rows?.test?.toLocaleString()} rows it never saw</h3>
            <p className="mt-1 mb-4 text-[14px] text-label-2">Each square is one row of the test set, at a 50 % cut-off.</p>
            <ConfusionGrid outcome={outcome} positive={String(r.positiveClass)} negative={String(r.classes.find((x: unknown) => String(x) !== String(r.positiveClass)))} dark={document.documentElement.dataset.theme === 'dark'} />
          </motion.div>
        )}
        {r.importance?.length > 0 && (
          <motion.div className={`card p-5 sm:p-6 ${outcome ? '' : 'lg:col-span-2'}`} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 }}>
            <h3 className="text-[20px] font-semibold text-label">What it relies on</h3>
            <p className="mt-1 mb-5 text-[14px] text-label-2">How much the score drops when a column is shuffled. The thin line is the 95 % range.</p>
            <ImportanceChart features={r.importance.slice(0, 10).map((i: any) => ({ name: i.feature, importance: i.importance, lo: i.ci?.[0], hi: i.ci?.[1] }))} dark={document.documentElement.dataset.theme === 'dark'} />
          </motion.div>
        )}
      </div>

      <details className="group" data-agent="automl-details">
        <summary className="cursor-pointer list-none card px-5 py-4 flex items-center gap-3 text-[15px] text-label">
          Every detail of this run
          <span className="text-label-3 text-[14px] hidden sm:inline">All models tried · ROC and precision · lift · calibration · cut-offs · fairness · prediction ranges · leakage checks</span>
          <ChevronRight className="w-4 h-4 ml-auto text-label-3 transition-transform group-open:rotate-90" />
        </summary>
        <div className="mt-4"><AutoMLResult r={r} params={params} onOpen={(tab, id) => onOpen(tab, id)} /></div>
      </details>
    </section>
  );
}
