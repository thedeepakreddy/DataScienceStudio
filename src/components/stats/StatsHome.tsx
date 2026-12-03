/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The Statistics home: "What do you want to know?" Questions suggested from the dataset's columns
// (by their kinds only: no numbers are guessed), each a tap away from its answer, then every question
// the studio can answer, grouped the way people ask them.
import React, { useMemo } from 'react';
import { motion } from 'motion/react';
import { ArrowRight, ChevronRight, Clock, FlaskConical, GitCompareArrows, Lightbulb, Shuffle, Sigma, TrendingUp } from 'lucide-react';
import type { Dataset } from '../../types';
import { isIdentifierColumn } from '../../utils/csvParser';
import { useDark } from '../import/studioGlass';
import { SF, sys, type SystemColour } from '../model/theatre/apple';
import { ENGINE_METHODS, GROUP_METHODS, type GroupId } from './methods';

export type Suggestion =
  | { kind: 'groups' | 'together' | 'link'; title: string; note: string; a: string; b: string }
  | { kind: 'drivers'; title: string; note: string; outcome: string; predictors: string[] };

/** Questions worth asking of this dataset, from its column kinds. */
export function suggestQuestions(d: Dataset): Suggestion[] {
  const cols = d.columns.filter(c => c.type !== 'datetime' && !isIdentifierColumn(c, d.rowCount) && c.distinctCount > 1);
  const nums = cols.filter(c => c.type === 'numeric' && c.distinctCount > 12);
  const cats = cols.filter(c => (c.type !== 'numeric' || c.distinctCount <= 12) && c.distinctCount <= 12);
  const binary = cats.filter(c => c.distinctCount === 2);
  const out: Suggestion[] = [];
  const target = binary.find(c => /churn|target|label|outcome|default|fraud|convert|left|win/i.test(c.name)) ?? binary[binary.length - 1];
  const groupCol = cats.find(c => c !== target && c.distinctCount >= 3 && c.distinctCount <= 6) ?? cats.find(c => c !== target);
  if (nums[0] && groupCol) out.push({ kind: 'groups', title: `Does ${nums[0].name} differ by ${groupCol.name}?`, note: `Compares the average ${nums[0].name} across ${groupCol.distinctCount} groups`, a: nums[0].name, b: groupCol.name });
  if (target) {
    const predictors = cols.filter(c => c !== target).slice(0, 4).map(c => c.name);
    if (predictors.length) out.push({ kind: 'drivers', title: `What drives ${target.name}?`, note: `Each of ${predictors.join(', ')} with the others held fixed`, outcome: target.name, predictors });
  }
  if (nums.length >= 2) out.push({ kind: 'together', title: `Do ${nums[0].name} and ${nums[1].name} move together?`, note: 'A correlation with its confidence range', a: nums[0].name, b: nums[1].name });
  const linkA = cats.find(c => c !== target && c !== groupCol && c.distinctCount >= 3 && c.distinctCount <= 8) ?? cats.find(c => c !== target && c.distinctCount <= 8);
  if (linkA && target) out.push({ kind: 'link', title: `Is ${linkA.name} linked to ${target.name}?`, note: 'How each group splits, and whether that is chance', a: linkA.name, b: target.name });
  else if (cats.length >= 2) out.push({ kind: 'link', title: `Are ${cats[0].name} and ${cats[1].name} linked?`, note: 'How each group splits, and whether that is chance', a: cats[0].name, b: cats[1].name });
  return out.slice(0, 4);
}

// The groups, as people ask them.
export const GROUP_INFO: { id: GroupId; title: string; blurb: string; icon: React.ElementType; colour: SystemColour }[] = [
  { id: 'compare', title: 'Compare', blurb: 'Is a difference between columns or groups real, or chance?', icon: GitCompareArrows, colour: 'blue' },
  { id: 'regression', title: 'Relationships', blurb: 'Which factors move an outcome, and by how much?', icon: TrendingUp, colour: 'green' },
  { id: 'causal', title: 'Cause and effect', blurb: 'What did a treatment, change or rule actually cause?', icon: Shuffle, colour: 'orange' },
  { id: 'power', title: 'Experiments', blurb: 'Plan, watch and read A/B tests.', icon: FlaskConical, colour: 'purple' },
  { id: 'survival', title: 'Time until an event', blurb: 'How long until something happens, and what changes it?', icon: Clock, colour: 'teal' },
  { id: 'bayesian', title: 'Probabilities', blurb: 'Answers as chances: how likely is each conclusion?', icon: Sigma, colour: 'indigo' },
  { id: 'hypothesis', title: 'Ideas to test', blurb: 'Questions worth asking of this data.', icon: Lightbulb, colour: 'pink' },
];

/** The built-in panels' questions (the engine methods carry their own). */
export const BUILTIN_QUESTIONS: Record<string, { title: string; question: string }> = {
  'compare:quick': { title: 'Compare two columns', question: 'Is a difference between two columns or groups real?' },
  'regression:quick': { title: 'Linear / logistic regression', question: 'How does each column relate to an outcome, with the others held fixed?' },
  'power:quick': { title: 'Sample size and power', question: 'How many rows do I need to detect an effect?' },
  'power:interpret': { title: 'Explain my test numbers', question: 'What do the numbers from my A/B test mean?' },
  'hypothesis:quick': { title: 'Ideas to test', question: 'What is worth testing in this data?' },
};

/** A small picture of the question's shape (an illustration, not data). */
function Glyph({ kind, dark }: { kind: Suggestion['kind']; dark: boolean }) {
  const b = sys('blue', dark), o = sys('orange', dark), g = sys('green', dark), grey = dark ? 'rgba(235,235,245,0.3)' : 'rgba(60,60,67,0.25)';
  return (
    <svg viewBox="0 0 120 64" className="w-full h-16" aria-hidden>
      {kind === 'groups' && [[22, 34, 18], [60, 22, 14], [98, 40, 16]].map(([x, y, h], i) => (
        <g key={i}><line x1={x} x2={x} y1={y - h} y2={y + h} stroke={i === 1 ? b : grey} strokeWidth={5} strokeLinecap="round" opacity={0.45} /><circle cx={x} cy={y} r={6} fill={i === 1 ? b : grey} /></g>
      ))}
      {kind === 'together' && [[14, 52], [26, 46], [36, 44], [46, 36], [58, 34], [68, 28], [80, 24], [92, 18], [104, 12], [40, 50], [74, 34], [98, 22]].map(([x, y], i) => <circle key={i} cx={x} cy={y} r={3.6} fill={g} opacity={0.75} />)}
      {kind === 'together' && <line x1={10} y1={56} x2={110} y2={10} stroke={g} strokeWidth={2.5} strokeLinecap="round" />}
      {kind === 'drivers' && [[0, 86], [1, 54], [2, 30]].map(([i, w]) => (
        <g key={i}><rect x={10} y={10 + i * 18} width={100} height={10} rx={5} fill={grey} opacity={0.4} /><rect x={10} y={10 + i * 18} width={w} height={10} rx={5} fill={i === 0 ? o : grey} /></g>
      ))}
      {kind === 'link' && [[72, 28], [40, 60], [18, 82]].map(([a], i) => (
        <g key={i}><rect x={10} y={8 + i * 18} width={100} height={11} rx={5.5} fill={o} opacity={0.85} /><rect x={10} y={8 + i * 18} width={a} height={11} rx={5.5} fill={b} /></g>
      ))}
    </svg>
  );
}

export default function StatsHome({ dataset, onAsk, onOpen }: {
  dataset: Dataset;
  onAsk: (s: Suggestion) => void;
  onOpen: (group: GroupId, methodId: string) => void;
}) {
  const dark = useDark();
  const suggestions = useMemo(() => suggestQuestions(dataset), [dataset]);
  const question = (g: GroupId, id: string) => BUILTIN_QUESTIONS[`${g}:${id}`] ?? (ENGINE_METHODS[id] ? { title: ENGINE_METHODS[id].title, question: ENGINE_METHODS[id].answers } : null);
  return (
    <div className="space-y-12" style={{ fontFamily: SF }} data-agent="area-stats-home">
      <section className="space-y-5">
        <div>
          <h2 className="text-[30px] sm:text-[40px] leading-[1.05] font-bold tracking-[-0.025em] text-label">What do you want to know?</h2>
          <p className="mt-2 text-[17px] text-label-2 max-w-2xl">Ask in plain words. Every answer is computed by a real statistical test on your {dataset.rowCount.toLocaleString()} rows, with how sure it is and what it assumes.</p>
        </div>
        {suggestions.length > 0 && (
          <div>
            <p className="px-1 pb-2 text-[13px] uppercase tracking-[0.02em] text-label-2">Suggested for this data</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
              {suggestions.map((s, i) => (
                <motion.button key={s.title} type="button" onClick={() => onAsk(s)} data-agent={`stats-suggest-${i}`}
                  initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.06, duration: 0.4 }}
                  whileHover={{ y: -3 }} whileTap={{ scale: 0.98 }}
                  className="group text-left rounded-[22px] bg-raised p-5 flex flex-col gap-3 min-h-[220px]" style={{ boxShadow: 'var(--elevation-2, var(--elevation-1))' }}>
                  <Glyph kind={s.kind} dark={dark} />
                  <span className="text-[19px] leading-[1.2] font-semibold tracking-[-0.01em] text-label">{s.title}</span>
                  <span className="text-[13px] leading-snug text-label-2 flex-1">{s.note}</span>
                  <span className="inline-flex items-center gap-1.5 text-[14px] font-semibold text-blue">Get the answer <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" /></span>
                </motion.button>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="space-y-8">
        <div>
          <h3 className="text-[24px] sm:text-[28px] font-bold tracking-[-0.02em] text-label">Every question</h3>
          <p className="mt-1 text-[15px] text-label-2">Pick the one closest to yours. You can change the columns and settings before it runs.</p>
        </div>
        {GROUP_INFO.map(g => {
          const Icon = g.icon;
          const items = GROUP_METHODS[g.id].map(id => ({ id, q: question(g.id, id) })).filter(x => x.q) as { id: string; q: { title: string; question: string } }[];
          if (!items.length) return null;
          return (
            <div key={g.id} className="grid grid-cols-1 lg:grid-cols-[260px_minmax(0,1fr)] gap-4 lg:gap-8">
              <div className="flex lg:flex-col items-start gap-3 lg:pt-2">
                <Icon className="w-7 h-7 shrink-0" style={{ color: sys(g.colour, dark) }} strokeWidth={1.75} />
                <div>
                  <p className="text-[19px] font-semibold text-label">{g.title}</p>
                  <p className="text-[13px] text-label-2 leading-snug">{g.blurb}</p>
                </div>
              </div>
              <ul className="rounded-[14px] bg-raised overflow-hidden" style={{ boxShadow: 'var(--elevation-1)' }}>
                {items.map(({ id, q }, i) => (
                  <li key={id}>
                    <button type="button" onClick={() => onOpen(g.id, id)} data-agent={`stats-question-${g.id}-${id}`} className="w-full text-left pl-5 hover:bg-fill/50 transition-colors">
                      <span className="flex items-center gap-3 py-3 pr-4" style={{ boxShadow: i < items.length - 1 ? 'inset 0 -0.5px 0 var(--separator, rgba(60,60,67,0.18))' : undefined }}>
                        <span className="flex-1 min-w-0">
                          <span className="block text-[15.5px] text-label leading-snug">{q.question}</span>
                          <span className="block text-[12px] text-label-2">{q.title}</span>
                        </span>
                        <ChevronRight className="w-4 h-4 text-label-3 shrink-0" />
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </section>
    </div>
  );
}
