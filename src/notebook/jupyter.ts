/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

/**
 * The Jupyter Notebook's model, independent of the screen: a Python or R notebook of code
 * and text cells, stored as real Jupyter (nbformat 4) JSON with its outputs, so it opens in
 * Jupyter as it is. Each code cell remembers which version of each table it read and which
 * versions it saved, so it can say when the data moved on since it ran.
 */

export type KernelLanguage = 'python' | 'r';

/** One Jupyter output, as the kernel produced it (nbformat 4). */
export type JupyterOutput =
  | { output_type: 'stream'; name: 'stdout' | 'stderr'; text: string }
  | { output_type: 'display_data'; data: Record<string, string>; metadata?: Record<string, unknown> }
  | { output_type: 'execute_result'; data: Record<string, string>; metadata?: Record<string, unknown>; execution_count?: number | null }
  | { output_type: 'error'; ename: string; evalue: string; traceback: string[] };

export interface TableWrite { name: string; version: number; rows?: number | null }

export interface JupyterCell {
  id: string;
  kind: 'code' | 'text';
  source: string;
  outputs?: JupyterOutput[];
  executionCount?: number | null;
  /** Table versions the cell read through `studio`, and the versions it saved. */
  reads?: Record<string, number>;
  /** Versions the cell asked for by number: kept on purpose, never called out of date. */
  kept?: Record<string, number>;
  writes?: TableWrite[];
  status?: 'ok' | 'error' | 'timeout';
  ms?: number;
  ranAt?: string;
  /** A short fingerprint of the code that produced the outputs, to tell when the code was edited since. */
  ranHash?: string;
  /** Written by an agent; it runs only once a person approves it. */
  author?: { agent: string; approved: boolean };
}

export const KERNELS: Record<KernelLanguage, { name: string; display_name: string; language: string; file_extension: string; label: string }> = {
  python: { name: 'python3', display_name: 'Python 3', language: 'python', file_extension: '.py', label: 'Python' },
  r: { name: 'ir', display_name: 'R', language: 'R', file_extension: '.r', label: 'R' },
};

/** Outputs bigger than this are left out of the saved notebook (they stay on screen). */
export const STORED_OUTPUT_BYTES = 1_500_000;
const STORED_TEXT_CHARS = 20_000;

export const newCellId = () => `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
export function newJupyterCell(kind: 'code' | 'text', source = ''): JupyterCell {
  return { id: newCellId(), kind, source };
}

/** How a notebook starts: load the current table, then look at it. */
export function starterCells(language: KernelLanguage, table: string | null): JupyterCell[] {
  if (!table) return [newJupyterCell('code', language === 'python' ? 'import studio\nstudio.tables()' : 'studio::tables()')];
  const name = JSON.stringify(table);
  return [newJupyterCell('code', language === 'python'
    ? `import studio\n\ndf = studio.table(${name})\ndf.head()`
    : `df <- studio::table(${name})\nhead(df)`)];
}

/** The line that loads a table, for "Insert" in the tables list. */
export function loadLine(language: KernelLanguage, table: string): string {
  const v = table.replace(/[^A-Za-z0-9_]/g, '_').replace(/^(\d)/, '_$1');
  return language === 'python' ? `${v} = studio.table(${JSON.stringify(table)})` : `${v} <- studio::table(${JSON.stringify(table)})`;
}

// ------------------------------------------------------------------ Jupyter format
const textOf = (s: unknown) => (Array.isArray(s) ? s.join('') : String(s ?? ''));

function storedOutputs(outputs: JupyterOutput[] = []): JupyterOutput[] {
  let budget = STORED_OUTPUT_BYTES;
  const out: JupyterOutput[] = [];
  for (const o of outputs) {
    if (o.output_type === 'stream') {
      const text = o.text.length > STORED_TEXT_CHARS ? `${o.text.slice(0, STORED_TEXT_CHARS)}\n… (output shortened)` : o.text;
      budget -= text.length;
      out.push({ ...o, text });
      continue;
    }
    if (o.output_type === 'error') { out.push({ ...o, traceback: o.traceback.slice(-40) }); continue; }
    const size = Object.values(o.data).reduce((n, v) => n + (typeof v === 'string' ? v.length : JSON.stringify(v).length), 0);
    if (size > budget) {
      out.push({ output_type: 'display_data', data: { 'text/plain': '(A large output was left out of the saved notebook. Run the cell to see it again.)' } });
      continue;
    }
    budget -= size;
    out.push(o);
  }
  return out;
}

export function toJupyterIpynb(language: KernelLanguage, cells: JupyterCell[], opts: { reactive?: boolean } = {}): Record<string, unknown> {
  const k = KERNELS[language];
  return {
    nbformat: 4,
    nbformat_minor: 5,
    metadata: {
      kernelspec: { name: k.name, display_name: k.display_name, language: k.language },
      language_info: { name: language === 'python' ? 'python' : 'R', file_extension: k.file_extension },
      studio: { format: 1, ...(opts.reactive ? { reactive: true } : {}) },
    },
    cells: cells.map(c => c.kind === 'text'
      ? { cell_type: 'markdown', id: c.id, source: c.source, metadata: {} }
      : {
          cell_type: 'code', id: c.id, source: c.source, execution_count: c.executionCount ?? null,
          outputs: storedOutputs(c.outputs),
          metadata: {
            studio: {
              ...(c.reads && Object.keys(c.reads).length ? { reads: c.reads } : {}),
              ...(c.kept && Object.keys(c.kept).length ? { kept: c.kept } : {}),
              ...(c.writes?.length ? { writes: c.writes } : {}),
              ...(c.status ? { status: c.status } : {}),
              ...(c.ms != null ? { ms: c.ms } : {}),
              ...(c.ranAt ? { ranAt: c.ranAt } : {}),
              ...(c.ranHash ? { ranHash: c.ranHash } : {}),
              ...(c.author ? { author: c.author } : {}),
            },
          },
        }),
  };
}

/** The notebook's language from its kernel (anything not R is Python). */
/** Whether the notebook re-runs its cells by itself when a table they use changes. */
export const reactiveOf = (nb: Record<string, any>): boolean => nb?.metadata?.studio?.reactive === true;

export function languageOf(nb: Record<string, any>): KernelLanguage {
  const lang = String(nb?.metadata?.kernelspec?.language ?? nb?.metadata?.language_info?.name ?? '').toLowerCase();
  return lang === 'r' ? 'r' : 'python';
}

/** Reads any nbformat 4 notebook, including ones made in Jupyter itself. */
export function fromJupyterIpynb(nb: Record<string, any>): JupyterCell[] {
  const cells: any[] = Array.isArray(nb?.cells) ? nb.cells : [];
  return cells.filter(c => c?.cell_type === 'code' || c?.cell_type === 'markdown').map(c => {
    const id = typeof c.id === 'string' && c.id ? c.id : newCellId();
    const source = textOf(c.source);
    if (c.cell_type === 'markdown') return { id, kind: 'text' as const, source };
    const st = c.metadata?.studio ?? {};
    const outputs: JupyterOutput[] = (Array.isArray(c.outputs) ? c.outputs : []).map((o: any) => {
      if (o.output_type === 'stream') return { output_type: 'stream', name: o.name === 'stderr' ? 'stderr' : 'stdout', text: textOf(o.text) };
      if (o.output_type === 'error') return { output_type: 'error', ename: String(o.ename ?? ''), evalue: String(o.evalue ?? ''), traceback: (o.traceback ?? []).map(String) };
      // Structured outputs (the interactive table, "+json" types) stay as they are; the rest is text.
      const data = Object.fromEntries(Object.entries(o.data ?? {}).map(([k, v]) => [k, /\+json$/.test(k) && v && typeof v === 'object' && !Array.isArray(v) ? v
        : typeof v === 'string' || Array.isArray(v) ? textOf(v) : JSON.stringify(v)]));
      // Only an image's display size is kept (a sharp image shows at half its pixels).
      const meta = o.metadata && typeof o.metadata === 'object' && Object.keys(o.metadata).length ? { metadata: o.metadata } : {};
      return o.output_type === 'execute_result'
        ? { output_type: 'execute_result', data, ...meta, execution_count: o.execution_count ?? null }
        : { output_type: 'display_data', data, ...meta };
    });
    return {
      id, kind: 'code' as const, source, outputs, executionCount: c.execution_count ?? null,
      ...(st.reads ? { reads: st.reads } : {}),
      ...(st.kept ? { kept: st.kept } : {}),
      ...(st.writes ? { writes: st.writes } : {}),
      ...(st.status ? { status: st.status } : {}),
      ...(st.ms != null ? { ms: st.ms } : {}),
      ...(st.ranAt ? { ranAt: st.ranAt } : {}),
      ...(typeof st.ranHash === 'string' ? { ranHash: st.ranHash } : {}),
      ...(st.author ? { author: st.author } : {}),
    };
  });
}

// ------------------------------------------------------------------ in step with the data
export interface Staleness { name: string; from: number; to: number }

/**
 * Tables the cell read that moved on since it ran. A table it also saved counts at the
 * version it saved, so a cell that reads v1 and saves v2 isn't stale at v2; a cell that only
 * saved a table never is (running it again would save another version, not refresh it).
 */
export function staleCell(cell: JupyterCell, heads: Record<string, number>): Staleness[] {
  const seen: Record<string, number> = { ...(cell.reads ?? {}) };
  for (const w of cell.writes ?? []) if (w.name in seen) seen[w.name] = Math.max(seen[w.name], w.version);
  return Object.entries(seen)
    .filter(([name, v]) => heads[name] !== undefined && heads[name] !== v)
    .map(([name, v]) => ({ name, from: v, to: heads[name] }));
}

/** A save refused because the table moved on: which table, and its version now. */
export function saveConflict(cell: JupyterCell): { name: string; now: number } | null {
  const err = cell.outputs?.find(o => o.output_type === 'error') as Extract<JupyterOutput, { output_type: 'error' }> | undefined;
  const m = err && /[“"]([A-Za-z_][A-Za-z0-9_]*)[”"] changed since your version \d+: it is now at version (\d+)/.exec(`${err.evalue}`);
  return m ? { name: m[1], now: Number(m[2]) } : null;
}

/**
 * Merging a refused save: the cells to run again, from the first one that read the table up to
 * the one that saved it. Re-running them reads the newer version, so the notebook's change is
 * made again on top of it.
 */
export function cellsToReplay(cells: JupyterCell[], saving: string, table: string): JupyterCell[] {
  const end = cells.findIndex(c => c.id === saving);
  if (end < 0) return [];
  const start = cells.slice(0, end + 1).findIndex(c => c.kind === 'code' && (c.reads?.[table] !== undefined || /studio(\.|::)(table|sql)\(/.test(c.source) && c.source.includes(table)));
  return cells.slice(start < 0 ? end : start, end + 1).filter(c => c.kind === 'code');
}

/** Terminal colour codes, removed from tracebacks for the screen. */
export function stripAnsi(s: string): string {
  // eslint-disable-next-line no-control-regex
  return s.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '');
}

/** A short error for the agents and the screen: the error line and the last traceback lines. */
export function errorText(cell: JupyterCell): string {
  const err = cell.outputs?.find(o => o.output_type === 'error') as Extract<JupyterOutput, { output_type: 'error' }> | undefined;
  if (err) return stripAnsi([...err.traceback.slice(-8), `${err.ename}: ${err.evalue}`].join('\n')).slice(-3000);
  if (cell.status === 'timeout') return 'The cell ran past its time limit and was stopped.';
  return '';
}
