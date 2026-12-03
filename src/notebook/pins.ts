/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import type { JupyterCell, JupyterOutput } from './jupyter';
import { stripAnsi } from './jupyter';
import { lastExpression, singleValue, stepTitle } from './outputs';

/**
 * A notebook cell's result pinned to the Dashboard (and so in the Report): what it showed
 * (charts, tables, text), the code that made it and the table versions it used. When the
 * cell runs again, its pin is updated with the new result.
 */

export type PinnedOutput =
  | { kind: 'image'; mime: 'image/png' | 'image/jpeg'; data: string; /** Its width on screen (sharp charts are drawn at twice their size). */ width?: number }
  | { kind: 'table'; columns: string[]; rows: Record<string, unknown>[]; total?: number }
  | { kind: 'text'; text: string }
  /** One number or answer, shown large (labelled with the expression that made it). */
  | { kind: 'value'; label: string | null; value: string };

export interface NotebookPinResult {
  outputs: PinnedOutput[];
  code: string;
  language: 'python' | 'r' | 'sql';
  reads: Record<string, number>;
  notebookName: string;
  cellNo: number | null;
  ranAt: string | null;
}

const MAX_IMAGE = 1_500_000;
const MAX_ROWS = 50;
const MAX_TEXT = 4000;

/** Reads an HTML table (a pandas or R data frame) into rows, without running any of it. */
export function htmlTable(html: string): { columns: string[]; rows: Record<string, unknown>[] } | null {
  if (typeof DOMParser === 'undefined' || !/<table[\s>]/i.test(html)) return null;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const table = doc.querySelector('table');
  if (!table) return null;
  const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
  const headRows = [...table.querySelectorAll('thead tr')];
  const header = headRows.length ? [...headRows[0].querySelectorAll('th,td')].map(text) : [];
  const bodyRows = [...table.querySelectorAll('tbody tr')].length ? [...table.querySelectorAll('tbody tr')] : [...table.querySelectorAll('tr')].slice(header.length ? 0 : 1);
  const cells = bodyRows.map(tr => [...tr.querySelectorAll('th,td')].map(text));
  const width = Math.max(header.length, ...cells.map(r => r.length), 0);
  if (!width) return null;
  // pandas puts the index name on a second header row and the index in each row's <th>.
  const indexName = headRows[1] ? text(headRows[1].querySelector('th,td') ?? doc.createElement('th')) : '';
  const columns = Array.from({ length: width }, (_, i) => header[i] || (i === 0 ? indexName : `column ${i + 1}`));
  const unique = columns.map((c, i) => (columns.indexOf(c) === i ? c : `${c} (${i + 1})`));
  const rows = cells.filter(r => r.some(Boolean)).map(r => Object.fromEntries(unique.map((c, i) => [c, numberish(r[i])])));
  return { columns: unique, rows };
}

const numberish = (s: string | undefined): unknown => (s !== undefined && /^-?\d+(\.\d+)?(e[+-]?\d+)?$/i.test(s.replace(/,/g, '')) ? Number(s.replace(/,/g, '')) : s ?? null);

/** One output, kept small enough to store with the dashboard (null when there's nothing to pin: errors, warnings). */
export function pinnedOutput(o: JupyterOutput, label: string | null = null): PinnedOutput | null {
  if (o.output_type === 'error') return null;
  if (o.output_type === 'stream') return o.name === 'stdout' && o.text.trim() ? { kind: 'text', text: stripAnsi(o.text).slice(0, MAX_TEXT) } : null;
  const d = o.data;
  const img = (['image/png', 'image/jpeg'] as const).find(m => d[m] && d[m].length <= MAX_IMAGE);
  if (img) {
    const width = ((o as { metadata?: Record<string, { width?: number }> }).metadata ?? {})[img]?.width;
    return { kind: 'image', mime: img, data: d[img], ...(typeof width === 'number' && width > 0 ? { width } : {}) };
  }
  const frame = (d as Record<string, unknown>)['application/vnd.dss.table+json'] as { columns?: Array<{ name: string }>; rows?: unknown[][]; allRows?: number; index?: unknown[] | null; indexName?: string | null } | undefined;
  if (frame?.columns && frame.rows) {
    // A named or non-numeric index (a group-by's groups) is a column worth keeping.
    const names = frame.columns.map(c => c.name);
    const label = frame.index ? (frame.indexName && !names.includes(frame.indexName) ? frame.indexName : names.includes('index') ? ' ' : 'index') : null;
    const columns = label !== null ? [label, ...names] : names;
    const rows = frame.rows.slice(0, MAX_ROWS).map((r, k) => Object.fromEntries([
      ...(label !== null ? [[label, frame.index![k] ?? null] as [string, unknown]] : []),
      ...names.map((c, i) => [c, r[i] ?? null] as [string, unknown]),
    ]));
    return { kind: 'table', columns, rows, total: frame.allRows ?? frame.rows.length };
  }
  const t = d['text/html'] ? htmlTable(d['text/html']) : null;
  if (t) return { kind: 'table', columns: t.columns, rows: t.rows.slice(0, MAX_ROWS), total: t.rows.length };
  const one = singleValue(o);
  if (one !== null) return { kind: 'value', label, value: one };
  if (d['text/plain'] && !/^<(Figure|matplotlib|Axes)/.test(d['text/plain'])) return { kind: 'text', text: stripAnsi(d['text/plain']).slice(0, MAX_TEXT) };
  return null;
}

/** What a cell showed, kept small enough to store with the dashboard. */
export function pinnedOutputs(outputs: JupyterOutput[] = [], label: string | null = null): PinnedOutput[] {
  return outputs.map(o => pinnedOutput(o, label)).filter((o): o is PinnedOutput => o !== null).slice(0, 6);
}

/** Indexes (into the cell's outputs) of the outputs that can be pinned one by one. */
export function pinnableOutputs(outputs: JupyterOutput[] = []): number[] {
  return outputs.flatMap((o, i) => (pinnedOutput(o) ? [i] : []));
}

const KIND_WORD: Record<PinnedOutput['kind'], string> = { image: 'chart', table: 'table', text: 'printout', value: 'value' };

/** The title of one pinned output: the step's title (or the notebook and cell) and what it is. */
export function outputPinTitle(cell: Pick<JupyterCell, 'source' | 'executionCount'>, notebookName: string, out: PinnedOutput, nth: number): string {
  const base = stepTitle(cell.source) ?? `${notebookName}${cell.executionCount ? `, cell [${cell.executionCount}]` : ''}`;
  const what = out.kind === 'value' && out.label ? out.label : `${KIND_WORD[out.kind]}${nth > 1 ? ` ${nth}` : ''}`;
  return `${base} · ${what}`.slice(0, 120);
}

/** A first `# comment` line makes a good title; otherwise the notebook and cell. */
export function pinTitle(code: string, notebookName: string, cellNo: number | null): string {
  const first = code.split('\n').find(l => l.trim());
  const comment = first && /^\s*(#|--)\s*(.+)$/.exec(first)?.[2]?.trim();
  return comment && comment.length <= 90 ? comment : `${notebookName}${cellNo ? `, cell [${cellNo}]` : ''}`;
}

export function pinHeadlineFor(r: NotebookPinResult): string {
  const kinds = r.outputs.map(o => o.kind);
  const used = Object.entries(r.reads).map(([t, v]) => `${t} v${v}`).join(', ');
  const what = kinds.includes('image') ? 'A chart' : kinds.includes('table') ? 'A table' : kinds.length === 1 && kinds[0] === 'value' ? 'A value' : 'A result';
  return `${what} from the ${r.language === 'sql' ? 'SQL' : r.language === 'r' ? 'R' : 'Python'} notebook “${r.notebookName}”${used ? `, using ${used}` : ''}.`;
}

export function jupyterPinResult(cell: JupyterCell, language: 'python' | 'r', notebookName: string, output?: number): NotebookPinResult {
  const label = lastExpression(cell.source);
  const one = output != null && cell.outputs?.[output] ? pinnedOutput(cell.outputs[output], label) : null;
  return {
    outputs: output != null ? (one ? [one] : []) : pinnedOutputs(cell.outputs, label), code: cell.source.slice(0, 8000), language, reads: { ...(cell.kept ?? {}), ...(cell.reads ?? {}) },
    notebookName, cellNo: cell.executionCount ?? null, ranAt: cell.ranAt ?? null,
  };
}
