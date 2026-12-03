/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// What the training theatre shows. Every number here comes from the engine as it trains
// (checkpoints: fold scores, error per boosting round, the tree, predictions on a grid,
// holdout outcomes); the visuals only draw them.

export type Runner = {
  /** e.g. "XGBoost". */
  name: string;
  /** Real cross-validation scores of the folds finished so far (0–1). */
  folds: number[];
  /** How many folds there are in all. */
  totalFolds: number;
  /** Finished and measured. */
  done?: boolean;
};

/** Error per boosting round, for training and validation data. */
export type LossHistory = { train: number[]; valid: number[]; /** What each point is (round or number of trees); 1, 2, 3… when left out. */ steps?: number[]; unit?: string; metric?: string };

/** A decision tree from the engine (the first tree of the forest, or the model itself). */
export type TreeNode = { feature?: string; threshold?: number | string; left?: TreeNode; right?: TreeNode; leaf?: { label: string; share: number }; /** Rows that reach this node, and how many of them are positive. */ n?: number; pos?: number | null; /** For a number outcome: the average in this node. */ mean?: number; /** The rule in words for the branch on the left, e.g. "Contract is monthly" (instead of feature < threshold). */ rule?: string };

/** Rows on a 2D map (two principal components of the real data), with the model's predicted probability on a grid behind them. */
export type BoundaryFrame = {
  points: { x: number; y: number; label: 0 | 1 }[];
  /** Predicted probability of class 1 on a grid (rows × cols), at this checkpoint. */
  grid: number[][];
  checkpoint: string;
};

export type Outcome = { truePos: number; trueNeg: number; falsePos: number; falseNeg: number };

export type FeatureWeight = { name: string; importance: number; with?: string[] };
