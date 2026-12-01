import React from 'react';
import { PipelineStage } from '../contexts/PipelineContext';
import { STAGES, STAGE_ORDER } from '../stages';
import PageBand, { StepProgress, type BandTone } from './PageBand';

interface StageHeaderProps {
  activeTab: PipelineStage;
}

/** Large-title header for the current stage: where you are, and what it's for, over a living colour band. */
export default function StageHeader({ activeTab }: StageHeaderProps) {
  const stage = STAGES[activeTab];
  if (!stage) return null;
  const index = STAGE_ORDER.indexOf(activeTab);

  return (
    <header className="relative isolate mb-8 sm:mb-10 pt-2">
      <PageBand tone={activeTab as BandTone} />
      <p className="font-eyebrow text-[18px] leading-none text-label-2">
        Step {index + 1} of {STAGE_ORDER.length}
      </p>
      <StepProgress index={index} total={STAGE_ORDER.length} />
      <h1 className="mt-3 text-[36px] sm:text-[52px] leading-[1.02] font-semibold tracking-[-0.02em] text-label">
        {stage.title}
      </h1>
      <p className="mt-3 text-base sm:text-[19px] sm:leading-[1.42] text-label-2 max-w-2xl">
        {stage.description}
      </p>
    </header>
  );
}
