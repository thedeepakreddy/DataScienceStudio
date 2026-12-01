import React from 'react';
import { PipelineStage } from '../contexts/PipelineContext';
import { STAGES, STAGE_ORDER } from '../stages';
import { StepProgress } from './StepProgress';

interface StageHeaderProps {
  activeTab: PipelineStage;
  /** A control on the right, opposite the title (e.g. Remove dataset on Import). */
  action?: React.ReactNode;
}

/** Large-title header for the current stage: where you are, and what it's for. */
export default function StageHeader({ activeTab, action }: StageHeaderProps) {
  const stage = STAGES[activeTab];
  if (!stage) return null;
  const index = STAGE_ORDER.indexOf(activeTab);

  return (
    <header className="mb-8 sm:mb-10">
      <p className="font-eyebrow text-[18px] leading-none text-label-2">
        Step {index + 1} of {STAGE_ORDER.length}
      </p>
      <StepProgress index={index} total={STAGE_ORDER.length} />
      <div className="mt-3 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <h1 className="text-[36px] sm:text-[52px] leading-[1.02] font-semibold tracking-[-0.02em] text-label">
          {stage.title}
        </h1>
        {action && <div className="sm:pt-2">{action}</div>}
      </div>
      <p className="mt-3 text-base sm:text-[19px] sm:leading-[1.42] text-label-2 max-w-2xl">
        {stage.description}
      </p>
    </header>
  );
}
