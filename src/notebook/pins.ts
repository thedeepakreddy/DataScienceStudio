/**
 * @license
 * SPDX-License-Identifier: BUSL-1.1
 */

import type { JupyterCell, JupyterOutput } from './jupyter';
import { stripAnsi } from './jupyter';

/**
 * A notebook cell's result pinned to the Dashboard (and so in the Report): what it showed
 * (charts, tables, text), the code that made it and the table versions it used. When the
 * cell runs again, its pin is updated with the new result.
 */

export type PinnedOutput =
  | { kind: 'image'; mime: 'image/png' | 'image/jpeg'; data: string }
  | { kind: 'table'; columns: string[]; rows: Record<string, unknown>[]; total?: number }
  | { kind: 'text'; text: string };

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

/** What a cell showed, kept small enough to store with the dashboard. */
export function pinnedOutputs(outputs: JupyterOutput[] = []): PinnedOutput[] {
  const out: PinnedOutput[] = [];
  for (const o of outputs) {
    if (o.output_type === 'error') continue;
    if (o.output_type === 'stream') {
      if (o.name === 'stdout' && o.text.trim()) out.push({ kind: 'text', text: stripAnsi(o.text).slice(0, MAX_TEXT) });
      continue;
    }
    const d = o.data;
    const img = (['image/png', 'image/jpeg'] as const).find(m => d[m] && d[m].length <= MAX_IMAGE);
    if (img) { out.push({ kind: 'image', mime: img, data: d[img] }); continue; }
    const t = d['text/html'] ? htmlTable(d['text/html']) : null;
    if (t) { out.push({ kind: 'table', columns: t.columns, rows: t.rows.slice(0, MAX_ROWS), total: t.rows.length }); continue; }
    if (d['text/plain'] && !/^<(Figure|matplotlib|Axes)/.test(d['text/plain'])) out.push({ kind: 'text', text: stripAnsi(d['text/plain']).slice(0, MAX_TEXT) });
  }
  return out.slice(0, 6);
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
  const what = kinds.includes('image') ? 'A chart' : kinds.includes('table') ? 'A table' : 'A result';
  return `${what} from the ${r.language === 'sql' ? 'SQL' : r.language === 'r' ? 'R' : 'Python'} notebook “${r.notebookName}”${used ? `, using ${used}` : ''}.`;
}

export function jupyterPinResult(cell: JupyterCell, language: 'python' | 'r', notebookName: string): NotebookPinResult {
  return {
    outputs: pinnedOutputs(cell.outputs), code: cell.source.slice(0, 8000), language, reads: { ...(cell.kept ?? {}), ...(cell.reads ?? {}) },
    notebookName, cellNo: cell.executionCount ?? null, ranAt: cell.ranAt ?? null,
  };
}
