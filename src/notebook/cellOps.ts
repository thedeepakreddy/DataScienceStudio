/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The everyday cell actions of a notebook (duplicate, copy, cut, paste, delete and undo, clear an
// output, turn code into text and back) and the notebook as a plain script. Pure, so the screen,
// the keyboard and the agents all do exactly the same thing.
import { KERNELS, newJupyterCell, type JupyterCell, type KernelLanguage } from './jupyter';

/** A cell's text and kind only, as a fresh cell (a copy never carries another cell's results). */
export const copyOf = (c: JupyterCell): JupyterCell => newJupyterCell(c.kind, c.source);

export function insertAfter(cells: JupyterCell[], id: string | null, add: JupyterCell[]): JupyterCell[] {
  const i = id ? cells.findIndex(c => c.id === id) : cells.length - 1;
  const out = cells.slice();
  out.splice(i < 0 ? cells.length : i + 1, 0, ...add);
  return out;
}

export const duplicate = (cells: JupyterCell[], id: string) => {
  const c = cells.find(x => x.id === id);
  return c ? insertAfter(cells, id, [copyOf(c)]) : cells;
};

/** A deleted cell and where it was, so it can come back. */
export type Removed = { cell: JupyterCell; at: number };

export function remove(cells: JupyterCell[], id: string): { cells: JupyterCell[]; removed: Removed | null } {
  const at = cells.findIndex(c => c.id === id);
  if (at < 0) return { cells, removed: null };
  return { cells: cells.filter(c => c.id !== id), removed: { cell: cells[at], at } };
}

/** Puts a deleted cell back where it was (or at the end if the notebook got shorter). */
export function restore(cells: JupyterCell[], r: Removed): JupyterCell[] {
  if (cells.some(c => c.id === r.cell.id)) return cells;
  const out = cells.slice();
  out.splice(Math.min(r.at, out.length), 0, r.cell);
  return out;
}

export const clearOutput = (c: JupyterCell): JupyterCell =>
  ({ ...c, outputs: undefined, status: undefined, executionCount: null, ms: undefined, ranAt: undefined });

/** Code becomes a text cell (its results go) and text becomes code. */
export const toggleKind = (c: JupyterCell): JupyterCell =>
  c.kind === 'code' ? { ...clearOutput(c), kind: 'text' } : { ...c, kind: 'code' };

/**
 * The notebook as a script in the "percent" format (`# %%` between cells) that VS Code, Spyder,
 * PyCharm, RStudio and Jupytext open as cells again. Text cells become comments.
 */
export function toScript(language: KernelLanguage, name: string, cells: JupyterCell[]): string {
  const head = `# ${name}\n# Exported from Data Science Studio (${KERNELS[language].label}).\n`;
  const parts = cells.filter(c => c.source.trim()).map(c => c.kind === 'text'
    ? `# %% [markdown]\n${c.source.trim().split('\n').map(l => (l ? `# ${l}` : '#')).join('\n')}`
    : `# %%\n${c.source.replace(/\s+$/, '')}`);
  return `${head}\n${parts.join('\n\n')}\n`;
}

export const scriptFileName = (language: KernelLanguage, name: string) =>
  `${name.replace(/[^\w .-]+/g, '').trim() || 'notebook'}${language === 'python' ? '.py' : '.R'}`;
