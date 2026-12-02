// DESIGN PREVIEW ONLY (dev tool). Delete src/modelPreview/ and model-preview.html before merging to main.
import React from 'react';
import { createRoot } from 'react-dom/client';
import '../index.css';
import { AskScene, ModelToolbar, SceneSteps, TrainStage, UnderstandScene, type SceneId } from '../components/model/theatre/Scenes';
import { COLS, CV, IMPORTANCE, LOSS, MAP_AXES, OUTCOME, ROWS, TREE, WINNER, mapFrame } from './data';

const q = new URLSearchParams(location.search);
const theme = q.get('theme') === 'dark' ? 'dark' : 'light';
document.documentElement.dataset.theme = theme;
const scene = (q.get('scene') ?? 'train') as SceneId;

const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const sd = (xs: number[]) => { const m = mean(xs); return Math.sqrt(mean(xs.map(v => (v - m) ** 2))); };
const pct = (x: number) => `${Math.round(x * 100)} %`;

const targets = [
  { name: 'Churn', kind: 'Yes / no' as const, fit: 0.94, fitLabel: 'Excellent', note: `${Math.round(ROWS.leaveShare * 100)} % left` },
  { name: 'Contract', kind: 'Category' as const, fit: 0.78, fitLabel: 'Good', note: '3 kinds' },
  { name: 'Monthly charges', kind: 'Number' as const, fit: 0.71, fitLabel: 'Good', note: '$18 to $118' },
  { name: 'Tenure', kind: 'Number' as const, fit: 0.66, fitLabel: 'Fair', note: '0 to 72 months' },
  { name: 'Tech support', kind: 'Yes / no' as const, fit: 0.41, fitLabel: 'Weak', note: '35 % yes' },
];

// The race at this moment: how many folds each algorithm has finished (the scores are real CV results).
const finished: Record<string, number> = { 'Gradient boosting': 4, 'Random forest': 5, 'Decision tree': 5, 'Logistic regression': 3, 'k-nearest neighbours': 2 };
const runners = CV.map(c => ({ name: c.name, folds: c.folds.slice(0, finished[c.name]), totalFolds: 5 }));
const before = [...CV].sort((a, b) => mean(b.folds.slice(0, Math.max(1, finished[b.name] - 1))) - mean(a.folds.slice(0, Math.max(1, finished[a.name] - 1)))).map(c => c.name);
const doneFolds = Object.values(finished).reduce((a, b) => a + b, 0);

const o = OUTCOME, held = o.truePos + o.trueNeg + o.falsePos + o.falseNeg;
const ACC = (o.truePos + o.trueNeg) / held, RECALL = o.truePos / (o.truePos + o.falseNeg), PRECISION = o.truePos / (o.truePos + o.falsePos);
const range = (c: typeof COLS[number]): [string, string] => [c.fmt(c.min), c.fmt(c.max)];

function Preview() {
  return (
    <div className="min-h-screen bg-canvas">
      <main className="max-w-[1400px] mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
        <header className="space-y-5">
          <p className="font-eyebrow text-[18px] leading-none text-label-2">Step 5 of 7</p>
          <h1 className="text-[36px] sm:text-[52px] leading-[1.02] font-semibold tracking-[-0.02em] text-label">Model and decide</h1>
          <ModelToolbar />
          <SceneSteps at={scene} />
        </header>
        {scene === 'ask' && <AskScene targets={targets} chosen="Churn" rows={ROWS.total} columns={COLS.length + 1} />}
        {scene === 'train' && <TrainStage target="Churn" runners={runners} previousOrder={before} frame={mapFrame()}
          mapAxes={{ x: MAP_AXES.x.name, y: MAP_AXES.y.name, xRange: range(MAP_AXES.x), yRange: range(MAP_AXES.y), held: MAP_AXES.held }}
          tree={TREE} loss={LOSS} progress={doneFolds / 25} elapsed="0:27 · about 15 s left"
          status={`${doneFolds} of 25 folds done · Gradient boosting on fold 5 of 5`} />}
        {scene === 'understand' && <UnderstandScene winner={WINNER.name} target="churn" dark={theme === 'dark'}
          verdict={`predicts who will leave, and is right ${Math.round(ACC * 100)} times out of 100.`}
          metrics={[
            { label: 'Accuracy', value: pct(ACC), note: `on ${held} rows it never saw` },
            { label: 'Catches leavers', value: pct(RECALL), note: 'of those who really left' },
            { label: 'When it says “leaves”', value: pct(PRECISION), note: 'it is right this often' },
            { label: 'Cross-validation', value: pct(mean(WINNER.folds)), note: `±${(sd(WINNER.folds) * 100).toFixed(1)} across 5 folds` },
          ]}
          outcome={OUTCOME} features={IMPORTANCE}
          comparison={[...CV].map(c => ({ name: c.name, mean: mean(c.folds), sd: sd(c.folds) })).sort((a, b) => b.mean - a.mean)} />}
      </main>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Preview />);
