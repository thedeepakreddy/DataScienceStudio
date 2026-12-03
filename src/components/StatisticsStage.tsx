/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React, { useMemo, useRef, useState } from 'react';
import { Dataset } from '../types';
import HypothesisLab from './HypothesisLab';
import ABTestInterpreter from './ABTestInterpreter';
import StatsCompare, { SessionTest } from './StatsCompare';
import StatsRegression from './StatsRegression';
import StatsPower from './StatsPower';
import MethodPanel, { type BuiltinMethod } from './stats/MethodPanel';
import type { GroupId } from './stats/methods';
import StatsHome, { BUILTIN_QUESTIONS, GROUP_INFO, type Suggestion } from './stats/StatsHome';
import { ModelToolbar } from './model/theatre/Scenes';

type View = 'home' | GroupId;

// Tab ids "compare", "regression" and "power" are kept: the agent team drives them.
const TOOLS: { id: View; label: string; hint: string }[] = [
  { id: 'home', label: 'All questions', hint: 'What do you want to know? Suggested questions and every test.' },
  ...GROUP_INFO.map(g => ({ id: g.id as View, label: g.title, hint: g.blurb })),
];

const b = (group: GroupId, id: string, render: () => React.ReactNode): BuiltinMethod => ({
  title: BUILTIN_QUESTIONS[`${group}:${id}`].title, answers: BUILTIN_QUESTIONS[`${group}:${id}`].question, render,
});

/** The Statistics step: is a difference, relationship or effect real, or chance? */
export default function StatisticsStage({ dataset }: { dataset: Dataset }) {
  const [view, setView] = useState<View>('home');
  const [visited, setVisited] = useState<Set<View>>(() => new Set(['home']));
  // Tests run in this visit, for multiple-comparison correction.
  const [sessionTests, setSessionTests] = useState<SessionTest[]>([]);
  // A method to open in a group, and questions to ask straight away (a new n asks again).
  const [pick, setPick] = useState<Partial<Record<GroupId, { id: string; n: number }>>>({});
  const [comparePreset, setComparePreset] = useState<{ a: string; b: string; n: number }>();
  const [regPreset, setRegPreset] = useState<{ outcome: string; predictors: string[]; n: number }>();
  const n = useRef(0);
  const top = useRef<HTMLDivElement>(null);

  const go = (v: View) => {
    setView(v);
    setVisited(s => (s.has(v) ? s : new Set([...s, v])));
    requestAnimationFrame(() => top.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  const open = (g: GroupId, id: string) => { setPick(p => ({ ...p, [g]: { id, n: ++n.current } })); go(g); };
  const ask = (s: Suggestion) => {
    if (s.kind === 'drivers') { setRegPreset({ outcome: s.outcome, predictors: s.predictors, n: ++n.current }); open('regression', 'quick'); }
    else { setComparePreset({ a: s.a, b: s.b, n: ++n.current }); open('compare', 'quick'); }
  };

  const builtins = useMemo<Partial<Record<GroupId, Record<string, BuiltinMethod>>>>(() => ({
    compare: { quick: b('compare', 'quick', () => <StatsCompare dataset={dataset} preset={comparePreset} sessionTests={sessionTests} onTestRun={t => setSessionTests(prev => [...prev, t])} />) },
    regression: { quick: b('regression', 'quick', () => <StatsRegression dataset={dataset} preset={regPreset} />) },
    power: {
      quick: b('power', 'quick', () => <StatsPower />),
      interpret: b('power', 'interpret', () => <ABTestInterpreter />),
    },
    causal: {}, survival: {}, bayesian: {},
    hypothesis: { quick: b('hypothesis', 'quick', () => <HypothesisLab dataset={dataset} />) },
  }), [dataset, sessionTests, comparePreset, regPreset]);

  return (
    <div className="space-y-8 scroll-mt-28" ref={top}>
      <ModelToolbar<View> tools={TOOLS} active={view} onOpen={go} label="Statistics tools" agentPrefix="stats-tab" />
      {visited.has('home') && (
        <div hidden={view !== 'home'}><StatsHome dataset={dataset} onAsk={ask} onOpen={open} /></div>
      )}
      {GROUP_INFO.filter(g => visited.has(g.id)).map(g => (
        <div key={g.id} hidden={view !== g.id}>
          <MethodPanel group={g.id} dataset={dataset} builtins={builtins[g.id]} pick={pick[g.id]} />
        </div>
      ))}
    </div>
  );
}
