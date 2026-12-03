/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import { FolderOpen, Brush, Compass, Sigma, Cpu, LayoutGrid, FileText, type LucideIcon } from 'lucide-react';
import type { PipelineStage } from './contexts/PipelineContext';

export interface StageMeta {
  /** Short name used in navigation. */
  label: string;
  /** Large page title. */
  title: string;
  description: string;
  icon: LucideIcon;
  /** Shown when the stage's key action hasn't been done yet. Never blocks. */
  hint?: string;
}

/** The workflow, in order. Single source of truth for navigation and headers. */
export const STAGE_ORDER: PipelineStage[] = ['ingest', 'clean', 'eda', 'stats', 'ml', 'dashboard', 'reports'];

export const STAGES: Record<PipelineStage, StageMeta> = {
  ingest: {
    label: 'Import',
    title: 'Import your data',
    description: 'Your whole workflow starts here: upload a CSV, Excel, JSON or Parquet file, import from a database, or start with a sample. Take each step yourself, or ask the agents (Ask AI) to do it for you.',
    icon: FolderOpen,
    hint: 'Choose a dataset to get started.',
  },
  clean: {
    label: 'Clean',
    title: 'Clean and prepare',
    description: 'Fill gaps, drop what you don’t need, and run a quality audit before you analyze.',
    icon: Brush,
    hint: 'Tip: run the quality audit to catch hidden issues.',
  },
  eda: {
    label: 'Explore',
    title: 'Explore your data',
    description: 'See distributions, correlations and data quality at a glance, query your data with SQL, then ask AI for strategic insights.',
    icon: Compass,
    hint: 'Tip: run the AI advisory for a recommended target and features.',
  },
  stats: {
    label: 'Statistics',
    title: 'Test with statistics',
    description: 'Check whether a difference or relationship in your data is real or could be chance, with proper statistical tests.',
    icon: Sigma,
    hint: 'Tip: test a hypothesis before you rely on a pattern.',
  },
  ml: {
    label: 'Model',
    title: 'Model and decide',
    description: 'Predict an outcome with real machine-learning models, see why they predict what they do, put them to work, and forecast or optimise decisions. No Python needed; export a script or notebook when you want one.',
    icon: Cpu,
    hint: 'Modeling is optional — you can continue without training.',
  },
  dashboard: {
    label: 'Dashboard',
    title: 'Dashboard',
    description: 'Build an interactive dashboard of charts, KPIs, filters and slicers, or open a Tableau or Power BI workbook as one.',
    icon: LayoutGrid,
  },
  reports: {
    label: 'Report',
    title: 'Report',
    description: 'A complete, editable report of everything you did — data, preparation code, analyses, models, KPIs and how to reproduce it. Export it as PDF, HTML or Markdown.',
    icon: FileText,
  },
};
