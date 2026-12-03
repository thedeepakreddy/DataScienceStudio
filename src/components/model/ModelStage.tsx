/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React, { useMemo, useState } from 'react';
import type { Dataset } from '../../types';
import MethodPanel, { type BuiltinMethod } from '../stats/MethodPanel';
import ForecastPanel from '../ForecastPanel';
import TrainFlow from './TrainFlow';
import { ModelToolbar } from './theatre/Scenes';
import ExplainPanel from './ExplainPanel';
import MonitorPanel from './MonitorPanel';
import PredictPanel from './PredictPanel';
import RegistryPanel from './RegistryPanel';
import ScenariosPanel from './ScenariosPanel';
import AutomatePanel from './AutomatePanel';
import { ModelsProvider, useModels } from './models';

export type ModelTab = 'train' | 'registry' | 'explain' | 'predict' | 'monitor' | 'checks' | 'forecast' | 'decide' | 'automate';

// "train" holds both ways to train: compare every algorithm (AutoML) or one algorithm you choose.
const TABS: { id: ModelTab; label: string; hint: string }[] = [
  { id: 'train', label: 'Train', hint: 'Choose what to predict; the engine tries every algorithm and shows the best, on rows it never saw.' },
  { id: 'registry', label: 'Models', hint: 'Your saved models: versions, stages, approvals and model cards.' },
  { id: 'explain', label: 'Explain', hint: 'Why a model predicts what it does.' },
  { id: 'predict', label: 'Predict', hint: 'Score one case or the whole dataset with a saved model.' },
  { id: 'monitor', label: 'Monitor', hint: 'Is a model still valid on new data?' },
  { id: 'checks', label: 'Checks', hint: 'Which columns help predict, and does a model treat groups fairly?' },
  { id: 'forecast', label: 'Forecast', hint: 'Predict how a number will move over time.' },
  { id: 'decide', label: 'Decide', hint: 'Turn uncertainty and limits into a decision: simulate, optimise, ask what-if.' },
  { id: 'automate', label: 'Automate', hint: 'Run analyses again, or on a schedule.' },
];

function Stage({ dataset, train, onUseDataset }: { dataset: Dataset; train: React.ReactNode; onUseDataset?: (d: Dataset, summary: string) => void }) {
  const [tab, setTab] = useState<ModelTab>('train');
  const [visited, setVisited] = useState<Set<ModelTab>>(() => new Set(['train']));
  const { select } = useModels();
  const open = (t: ModelTab, modelId?: string) => {
    if (modelId) select(modelId);
    setTab(t);
    setVisited(v => (v.has(t) ? v : new Set([...v, t])));
  };

  const builtins = useMemo<Record<string, BuiltinMethod>>(() => ({
    quick: { title: 'Quick forecast (in the browser)', answers: '', render: () => <ForecastPanel dataset={dataset} /> },
    scenarios: { title: 'What-if with a model', answers: '', render: () => <ScenariosPanel dataset={dataset} /> },
  }), [dataset]);

  const render = (t: ModelTab) => {
    switch (t) {
      case 'train': return <TrainFlow dataset={dataset} onOpen={open} oneAlgorithm={train} />;
      case 'registry': return <RegistryPanel onOpen={open} />;
      case 'explain': return <ExplainPanel dataset={dataset} />;
      case 'predict': return <PredictPanel dataset={dataset} onUseDataset={onUseDataset} />;
      case 'monitor': return <MonitorPanel dataset={dataset} />;
      case 'forecast': return <MethodPanel group="forecast" dataset={dataset} builtins={builtins} />;
      case 'decide': return <MethodPanel group="decide" dataset={dataset} builtins={builtins} />;
      case 'checks': return <MethodPanel group="checks" dataset={dataset} />;
      case 'automate': return <AutomatePanel dataset={dataset} />;
    }
  };

  return (
    <div className="space-y-6">
      <ModelToolbar tools={TABS} active={tab} onOpen={t => open(t)} agentPrefix="model-tab" />
      {TABS.filter(t => visited.has(t.id)).map(t => (
        <div key={t.id} hidden={tab !== t.id}>{render(t.id)}</div>
      ))}
    </div>
  );
}

/** The Model step: train, compare, explain, deploy, predict, monitor — plus forecasting and decisions. */
export default function ModelStage(props: { dataset: Dataset; train: React.ReactNode; onUseDataset?: (d: Dataset, summary: string) => void }) {
  return <ModelsProvider><Stage {...props} /></ModelsProvider>;
}
