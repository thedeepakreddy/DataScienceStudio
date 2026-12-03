/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

/**
 * The notebook's model, independent of the screen: cells, the Jupyter (nbformat 4)
 * format it is stored in, which tables a query reads, where a query runs (the browser
 * for small data the studio already holds, the cloud otherwise) and which cells are
 * stale because the data changed since they ran.
 */

export type CellKind = 'sql' | 'text';

export interface CellOutput {
  columns: string[];
  types: string[];
  /** The first rows only (the screen shows these; the full result stays in the engine). */
  rows: Record<string, unknown>[];
  truncated: boolean;
  total?: number;
  /** Which version of each table the query read. */
  read: Record<string, number>;
  ms: number;
  where: 'browser' | 'cloud';
  ranAt: string;
}

export interface NotebookCell {
  id: string;
  kind: CellKind;
  source: string;
  output?: CellOutput;
  error?: string;
  /** Tables kept at a version on purpose ("Keep v4"), instead of the latest. */
  pins?: Record<string, number>;
  /** Written by an agent; it runs only once a person approves it. */
  author?: { agent: string; approved: boolean };
}

export const BROWSER_MAX_ROWS = 200_000;
export const STORED_ROWS = 50;
export const KERNEL = { name: 'duckdb-sql', display_name: 'SQL (DuckDB)', language: 'sql' };

export const newCellId = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

export function newCell(kind: CellKind, source = ''): NotebookCell {
  return { id: newCellId(), kind, source };
}

// ------------------------------------------------------------------ Jupyter format
type IpynbCell = { cell_type: 'code' | 'markdown'; source: string | string[]; metadata?: Record<string, any>; outputs?: unknown[]; execution_count?: number | null; id?: string };

export function toIpynb(cells: NotebookCell[], opts: { reactive?: boolean } = {}): Record<string, unknown> {
  return {
    nbformat: 4,
    nbformat_minor: 5,
    metadata: { kernelspec: KERNEL, language_info: { name: 'sql' }, studio: { format: 1, ...(opts.reactive ? { reactive: true } : {}) } },
    cells: cells.map(c => c.kind === 'text'
      ? { cell_type: 'markdown', id: c.id, source: c.source, metadata: {} }
      : {
          cell_type: 'code', id: c.id, source: c.source, execution_count: null, outputs: [],
          metadata: {
            language: 'sql',
            studio: {
              ...(c.pins && Object.keys(c.pins).length ? { pins: c.pins } : {}),
              ...(c.author ? { author: c.author } : {}),
              ...(c.output ? { output: { ...c.output, rows: c.output.rows.slice(0, STORED_ROWS) } } : {}),
              ...(c.error ? { error: c.error.slice(0, 2000) } : {}),
            },
          },
        }),
  };
}

export function fromIpynb(nb: Record<string, any>): NotebookCell[] {
  const cells: IpynbCell[] = Array.isArray(nb?.cells) ? nb.cells : [];
  return cells.map(c => {
    const source = Array.isArray(c.source) ? c.source.join('') : String(c.source ?? '');
    const id = typeof c.id === 'string' && c.id ? c.id : newCellId();
    if (c.cell_type === 'markdown') return { id, kind: 'text' as const, source };
    const st = c.metadata?.studio ?? {};
    return {
      id, kind: 'sql' as const, source,
      ...(st.pins ? { pins: st.pins } : {}),
      ...(st.author ? { author: st.author } : {}),
      ...(st.output ? { output: st.output } : {}),
      ...(st.error ? { error: st.error } : {}),
    };
  });
}

// ------------------------------------------------------------------ queries
/** Catalog tables a query mentions (whole-word, case-insensitive). */
export function tablesIn(sql: string, names: string[]): string[] {
  const code = stripSqlComments(sql);
  return names.filter(n => new RegExp(`(?<![A-Za-z0-9_])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Za-z0-9_])`, 'i').test(code));
}

export function stripSqlComments(sql: string): string {
  return sql.replace(/--[^\n]*/g, ' ').replace(/\/\*[\s\S]*?\*\//g, ' ');
}

/** A quick read-only check before sending (the engine checks again). */
export function checkReadOnly(sql: string): string | null {
  const code = stripSqlComments(sql).trim().replace(/;\s*$/, '');
  if (!code) return 'Write a query first.';
  if (code.includes(';')) return 'Run one query at a time.';
  if (!/^(SELECT|WITH|FROM)\b/i.test(code)) return 'Notebook SQL is read-only: start with SELECT or WITH.';
  return null;
}

/** The studio's in-memory copy of a catalog table, when it has one. */
export interface LocalTable { name: string; version: number; rows: Record<string, unknown>[] }

/**
 * Where a query runs: in the browser when every table it reads is the studio's own
 * copy, at the version it wants and small enough; otherwise in the cloud, where every
 * table and version is available.
 */
export function chooseWhere(tables: string[], local: LocalTable | null, heads: Record<string, number>, pins: Record<string, number> = {}): 'browser' | 'cloud' {
  if (!local || tables.length === 0) return 'cloud';
  if (local.rows.length > BROWSER_MAX_ROWS) return 'cloud';
  return tables.every(t => t === local.name && (pins[t] ?? heads[t]) === local.version) ? 'browser' : 'cloud';
}

export interface Staleness { name: string; from: number; to: number }

/**
 * Reactive SQL cells: the cells to run again because a table they read changed elsewhere.
 * Versions this notebook saved itself (`own`, name → version) don't count, so a cell that
 * reads the table another cell saves to never sets itself off.
 */
export function reactiveCells(cells: NotebookCell[], heads: Record<string, number>, own: Record<string, number> = {}): NotebookCell[] {
  return cells.filter(c => c.kind === 'sql' && staleReads(c, heads).some(s => own[s.name] !== s.to));
}

/** Tables whose current version moved on since the cell read them (pinned tables never go stale). */
export function staleReads(cell: NotebookCell, heads: Record<string, number>): Staleness[] {
  if (!cell.output) return [];
  return Object.entries(cell.output.read)
    .filter(([name, v]) => cell.pins?.[name] === undefined && heads[name] !== undefined && heads[name] !== v)
    .map(([name, v]) => ({ name, from: v, to: heads[name] }));
}

/** Rows as CSV, for download. */
export function toCsv(columns: string[], rows: Record<string, unknown>[]): string {
  const esc = (v: unknown) => {
    if (v === null || v === undefined) return '';
    const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns.map(esc).join(','), ...rows.map(r => columns.map(c => esc(r[c])).join(','))].join('\n');
}
