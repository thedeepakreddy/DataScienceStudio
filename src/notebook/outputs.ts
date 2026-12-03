/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// What a cell's run means, in plain words, from facts only: the line an error points at and
// what that kind of error usually means, a close name that may have been meant, what the run
// made or changed in memory, and long text folded. Nothing here is guessed by a model.
import type { ExecuteResult, KernelVariable } from './kernelClient';
import type { JupyterOutput } from './jupyter';

export const TABLE_MIME = 'application/vnd.dss.table+json';

// ---- errors ----

/** The line of the cell an error points at (IPython: "Cell In[3], line 4" / "----> 4"; R: none). */
export function errorLine(traceback: string[]): number | null {
  const text = traceback.join('\n');
  const cell = /Cell In\s*\[\d*\],\s*line (\d+)/.exec(text) || /<ipython-input-[^>]*>.*?line (\d+)/.exec(text) || /File "<[^>]*>", line (\d+)/.exec(text);
  if (cell) return Number(cell[1]);
  const arrow = /^-+>\s*(\d+)/m.exec(text);
  return arrow ? Number(arrow[1]) : null;
}

const MEANING: Array<[RegExp, string]> = [
  [/^NameError$/, 'A name was used before anything was saved under it. Run the cell that makes it first, or check the spelling.'],
  [/^KeyError$/, 'A key or column name that isn’t there was asked for.'],
  [/^AttributeError$/, 'The object has no attribute or method with that name.'],
  [/^(ModuleNotFoundError|ImportError)$/, 'That package isn’t installed on the kernel.'],
  [/^TypeError$/, 'A value of the wrong type was used, such as text where a number was expected, or a function given the wrong arguments.'],
  [/^ValueError$/, 'A value has the right type but can’t be used, such as text that isn’t a number, or shapes that don’t match.'],
  [/^IndexError$/, 'A position past the end of a list or array was asked for.'],
  [/^ZeroDivisionError$/, 'A number was divided by zero.'],
  [/^(SyntaxError|IndentationError|TabError)$/, 'The code can’t be read as written: look for a missing bracket, quote, colon or indent on that line.'],
  [/^FileNotFoundError$/, 'There’s no file at that path on the kernel. Use studio.table("…") to read a project table.'],
  [/^MemoryError$/, 'The kernel ran out of memory. Work on fewer rows or columns, or restart the kernel.'],
  [/^KernelDied$/, 'The kernel stopped, usually from running out of memory. Restart it and run the cells again.'],
  [/^Timeout$/, 'The cell ran past the time limit and was stopped.'],
  [/^StudioError$/, 'The studio couldn’t do what was asked: the message says why.'],
  [/^(SettingWithCopyWarning|FutureWarning|DeprecationWarning)$/, 'A warning, not an error.'],
  [/^KeyboardInterrupt$/, 'The run was stopped.'],
];

/** The R error kinds: R reports them in its message. */
const R_MEANING: Array<[RegExp, string, string]> = [
  [/object '([^']+)' not found/, 'NameError', 'A name was used before anything was saved under it. Run the cell that makes it first, or check the spelling.'],
  [/could not find function "([^"]+)"/, 'NameError', 'That function doesn’t exist, or its package isn’t loaded (library(…)).'],
  [/there is no package called ‘?'?([^’']+)/, 'ModuleNotFoundError', 'That package isn’t installed on the kernel.'],
  [/non-numeric argument/, 'TypeError', 'Text was used where a number was expected.'],
  [/subscript out of bounds/, 'IndexError', 'A position past the end was asked for.'],
  [/unexpected (symbol|'\)'|'\}'|string constant|numeric constant|end of input)/, 'SyntaxError', 'The code can’t be read as written: look for a missing bracket, quote or comma.'],
  [/undefined columns selected|Column `([^`]+)` doesn't exist|object '([^']+)' not found/, 'KeyError', 'A column that isn’t there was asked for.'],
];

/** The name an error is about, when it says ("name 'df2' is not defined", KeyError: 'amout', no attribute 'amout'). */
export function missingName(ename: string, evalue: string): string | null {
  const m = /name '([^']+)' is not defined/.exec(evalue) || /has no attribute '([^']+)'/.exec(evalue) || /object '([^']+)' not found/.exec(evalue)
    || /could not find function "([^"]+)"/.exec(evalue) || /Column `([^`]+)` doesn't exist/.exec(evalue)
    || (ename === 'KeyError' ? /^\s*["']?(.+?)["']?\s*$/.exec(evalue.replace(/^\[|\]$/g, '').replace(/ not in index$/, '').replace(/^None of \[Index\(\['([^']+)'.*$/, '$1')) : null)
    || /No module named '([^']+)'/.exec(evalue);
  return m ? m[1] : null;
}

/** Edit distance, small and exact: enough to find "amount" for "amout". */
export function distance(a: string, b: string): number {
  const x = a.toLowerCase(), y = b.toLowerCase();
  const row = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= y.length; j++) {
      const cur = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (x[i - 1] === y[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[y.length];
}

/** The closest of `names` to `wanted`, if it's close enough to be a likely typo. */
export function closest(wanted: string, names: Iterable<string>): string | null {
  let best: string | null = null, bestD = Infinity;
  for (const n of names) {
    if (n === wanted) continue;
    const d = n.toLowerCase() === wanted.toLowerCase() ? 0.5 : distance(wanted, n);
    if (d < bestD) { best = n; bestD = d; }
  }
  const limit = Math.max(1, Math.min(3, Math.floor(wanted.length / 3)));
  return best !== null && bestD <= limit ? best : null;
}

export interface ExplainedError {
  /** "KeyError" → "Column or key not found". */
  title: string;
  /** What this kind of error usually means. */
  meaning: string;
  /** The exact message from the kernel. */
  message: string;
  line: number | null;
  /** A known name close to the one that failed. */
  didYouMean: string | null;
  missing: string | null;
}

const TITLE: Record<string, string> = {
  NameError: 'Name not found', KeyError: 'Column or key not found', AttributeError: 'No such attribute',
  ModuleNotFoundError: 'Package not installed', ImportError: 'Package not installed', TypeError: 'Wrong type of value',
  ValueError: 'Value can’t be used', IndexError: 'Position out of range', ZeroDivisionError: 'Division by zero',
  SyntaxError: 'Code can’t be read', IndentationError: 'Indentation problem', TabError: 'Indentation problem',
  FileNotFoundError: 'File not found', MemoryError: 'Out of memory', KernelDied: 'Kernel stopped', Timeout: 'Time limit reached',
  KeyboardInterrupt: 'Stopped', StudioError: 'The studio couldn’t do that', Kernel: 'Kernel problem',
};

/** An error in plain words. `names`: columns and variables it might have meant. */
/** What the kernels have installed (kernel_service/requirements.txt and its Dockerfile). */
export const PY_PACKAGES = ['pandas', 'numpy', 'scipy', 'statsmodels', 'scikit-learn (sklearn)', 'lightgbm', 'matplotlib', 'seaborn', 'plotly', 'duckdb', 'pyarrow', 'studio'];
export const R_PACKAGES = ['ggplot2', 'dplyr', 'tidyr', 'readr', 'data.table', 'jsonlite', 'httr', 'studio'];

export function explainError(o: { ename: string; evalue: string; traceback: string[] }, names: Iterable<string> = []): ExplainedError {
  let ename = o.ename || 'Error';
  let meaning = MEANING.find(([re]) => re.test(ename))?.[1] ?? '';
  if (!meaning) {
    const r = R_MEANING.find(([re]) => re.test(o.evalue));
    if (r) { ename = r[1]; meaning = r[2]; }
  }
  if (ename === 'ModuleNotFoundError' || ename === 'ImportError') {
    const r = /there is no package called/.test(o.evalue);
    meaning = `That package isn’t installed on the kernel, and packages can’t be added from a notebook here. Ready to use: ${(r ? R_PACKAGES : PY_PACKAGES).join(', ')}.`;
  }
  const missing = missingName(ename, o.evalue);
  const didYouMean = missing && ename !== 'ModuleNotFoundError' ? closest(missing, names) : null;
  return {
    title: TITLE[ename] ?? (ename === 'Error' ? 'Error' : ename.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/ Error$/, ' error')),
    meaning, message: o.evalue, line: errorLine(o.traceback), didYouMean, missing,
  };
}

// ---- what a run made or changed ----

export interface VariableChange { name: string; kind: KernelVariable['kind']; what: 'new' | 'changed' | 'removed'; detail?: string }

const shapeText = (v: KernelVariable) =>
  v.kind === 'table' && v.shape ? `${v.shape[0].toLocaleString()} × ${v.shape[1]}`
    : v.shape?.length ? v.shape.map(n => n.toLocaleString()).join(' × ')
    : (v.preview ?? '').slice(0, 24);

/** The variables a run made, changed or removed (from the kernel's own lists before and after). */
export function diffVariables(before: KernelVariable[] | null, after: KernelVariable[]): VariableChange[] {
  if (!before) return [];
  const old = new Map(before.map(v => [v.name, v]));
  const out: VariableChange[] = [];
  for (const v of after) {
    const p = old.get(v.name);
    if (!p) out.push({ name: v.name, kind: v.kind, what: 'new', detail: shapeText(v) });
    else if (p.type !== v.type || JSON.stringify(p.shape) !== JSON.stringify(v.shape) || p.preview !== v.preview || p.memory !== v.memory) {
      const from = shapeText(p), to = shapeText(v);
      out.push({ name: v.name, kind: v.kind, what: 'changed', detail: from !== to ? `${from} → ${to}` : undefined });
    }
    old.delete(v.name);
  }
  for (const v of old.values()) out.push({ name: v.name, kind: v.kind, what: 'removed' });
  return out;
}

// ---- text ----

/** Long text shown folded: the first lines, and how many more there are. */
export function fold(text: string, lines = 24): { head: string; hidden: number } {
  const all = text.replace(/\n$/, '').split('\n');
  if (all.length <= lines + 4) return { head: text.replace(/\n$/, ''), hidden: 0 };
  return { head: all.slice(0, lines).join('\n'), hidden: all.length - lines };
}

/** A single value (a number, a short string) shown large, from an execute_result's plain text. */
export function singleValue(o: JupyterOutput): string | null {
  if (o.output_type !== 'execute_result') return null;
  const d = o.data as Record<string, unknown>;
  if (d[TABLE_MIME] || d['text/html'] || d['image/png']) return null;
  const t = typeof d['text/plain'] === 'string' ? (d['text/plain'] as string).trim() : '';
  if (!t || t.includes('\n') || t.length > 40) return null;
  if (/^(\[1\]\s*)?-?[\d,.]+(e[+-]?\d+)?%?$/i.test(t) || /^(np\.)?(float|int)\d*\(-?[\d.e+-]+\)$/.test(t) || /^(True|False|TRUE|FALSE|None|NULL)$/.test(t)) {
    const v = t.replace(/^\[1\]\s*/, '').replace(/^(np\.)?(float|int)\d*\((.*)\)$/, '$3');
    // Long decimals read better rounded (the exact value stays in the cell's text output).
    const n = Number(v);
    return /^-?\d+\.\d{7,}$/.test(v) && Number.isFinite(n) ? String(Number(n.toPrecision(7))) : v;
  }
  return null;
}

/** The variable a cell's last line shows, when it's a bare name ("sales", "df"): its table can be paged from the kernel. */
export function shownVariable(source: string): string | null {
  const last = source.split('\n').map(l => l.replace(/#.*$/, '').trim()).filter(Boolean).pop() ?? '';
  return /^[A-Za-z_]\w*$/.test(last) && !/^(True|False|None|print|pass)$/.test(last) ? last : null;
}

/** A code cell's title: its first comment ("# Load the orders" → "Load the orders"), or null. */
export function stepTitle(source: string): string | null {
  for (const raw of source.split('\n')) {
    const l = raw.trim();
    if (!l) continue;
    const m = /^#+\s*(.+)$/.exec(l);
    if (m && !/^!|^-\*-|^%/.test(m[1])) return m[1].trim().slice(0, 90);
    if (!/^(import|from|library|require)\b/.test(l)) return null;
  }
  return null;
}

/** The expression a cell's single value came from (its last line), shown above the value. */
export function lastExpression(source: string): string | null {
  const last = source.split('\n').map(l => l.replace(/\s#.*$/, '').trimEnd()).filter(l => l.trim() && !l.trim().startsWith('#')).pop()?.trim() ?? '';
  if (!last || /^(\w+(\[.*\])?\s*(=|<-|\+=|-=)(?!=)|print\(|cat\(|import |from |def |class |for |if |while |return\b|library\()/.test(last)) return null;
  return last.length > 64 ? `${last.slice(0, 61)}…` : last;
}

// ---- the outline ----

export interface OutlineItem { cellId: string; level: number; text: string; kind: 'heading' | 'code' }

/** Headings of text cells, and each code cell's first comment or first line, in order. */
export function outline(cells: Array<{ id: string; kind: 'code' | 'text'; source: string }>): OutlineItem[] {
  const out: OutlineItem[] = [];
  for (const c of cells) {
    if (c.kind === 'text') {
      for (const line of c.source.split('\n')) {
        const m = /^(#{1,3})\s+(.+)$/.exec(line.trim());
        if (m) out.push({ cellId: c.id, level: m[1].length, text: m[2].replace(/[*_`]/g, ''), kind: 'heading' });
      }
    } else {
      const lines = c.source.split('\n').map(l => l.trim()).filter(Boolean);
      const comment = lines.find(l => /^#\s*\S/.test(l));
      const first = comment ? comment.replace(/^#+\s*/, '') : (lines.find(l => !/^(import|library|from)\b/.test(l)) ?? lines[0] ?? '');
      if (first) out.push({ cellId: c.id, level: 4, text: first.slice(0, 80), kind: 'code' });
    }
  }
  return out;
}

// ---- "Chart this" ----

export interface ChartColumn { name: string; kind: 'number' | 'text' | 'date' | 'boolean' }

/** Python code that draws a clear chart of a data frame's columns (real code, run on the kernel; the kernel styles it). */
export function chartCode(frame: string, x: ChartColumn, y?: ChartColumn | null): string {
  const q = (s: string) => JSON.stringify(s);
  const draw = (expr: string, title: string) => `import matplotlib.pyplot as plt\n\nax = ${expr}\nax.set_title(${q(title)})\nplt.show()`;
  if (!y) {
    if (x.kind === 'number') return draw(`${frame}[${q(x.name)}].plot.hist(bins=30, edgecolor="white")`, `Distribution of ${x.name}`);
    if (x.kind === 'date') return draw(`${frame}.groupby(${frame}[${q(x.name)}].dt.to_period("M")).size().plot(marker="o")`, 'Rows per month');
    return draw(`${frame}[${q(x.name)}].value_counts().head(20).sort_values().plot.barh()`, `Rows by ${x.name}`);
  }
  if (x.kind === 'date' && y.kind === 'number') return draw(`${frame}.groupby(${frame}[${q(x.name)}].dt.to_period("M"))[${q(y.name)}].mean().plot(marker="o")`, `Average ${y.name} by month`);
  if (x.kind === 'number' && y.kind === 'number') return draw(`${frame}.plot.scatter(x=${q(x.name)}, y=${q(y.name)}, alpha=0.5)`, `${y.name} against ${x.name}`);
  const [cat, num] = x.kind === 'number' ? [y, x] : [x, y];
  if (num.kind === 'number') return draw(`${frame}.groupby(${q(cat.name)})[${q(num.name)}].mean().sort_values().tail(20).plot.barh()`, `Average ${num.name} by ${cat.name}`);
  return `import pandas as pd\n${draw(`pd.crosstab(${frame}[${q(x.name)}], ${frame}[${q(y.name)}]).head(20).plot.barh(stacked=True)`, `${x.name} by ${y.name}`)}`;
}

/**
 * The outputs to show for a run: a run that failed always carries its error card, even when the
 * kernel reported the error only beside the outputs (a timeout, a kernel that stopped) or not at all.
 */
export function withError<T extends { output_type: string }>(
  outputs: T[] | null | undefined, status: string, error: { ename: string; evalue: string; traceback?: string[] } | null | undefined,
): T[] {
  const list = Array.isArray(outputs) ? outputs : [];
  if (status === 'ok' || list.some(o => o.output_type === 'error')) return list;
  const e = error ?? { ename: status === 'timeout' ? 'Timeout' : 'Error', evalue: status === 'timeout' ? 'The cell ran too long and was stopped.' : 'The cell stopped without saying why. Run it again, or restart the kernel.' };
  return [...list, { output_type: 'error', ename: e.ename || 'Error', evalue: e.evalue ?? '', traceback: e.traceback ?? [] } as unknown as T];
}

/**
 * What a run leaves on its cell, the same however the cell was run (by you, Run all, an agent,
 * a template or a scheduled re-run): a failure always carries its error, and a timeout is a failure.
 */
export function ranCell(r: ExecuteResult, source: string, at = new Date()) {
  return {
    ranHash: codeHash(source),
    outputs: withError(r.outputs, r.status, r.error), executionCount: r.executionCount,
    status: (r.status === 'ok' ? 'ok' : 'error') as 'ok' | 'error', ms: r.ms,
    reads: r.reads, kept: r.kept && Object.keys(r.kept).length ? r.kept : undefined, writes: r.writes, ranAt: at.toISOString(),
  };
}

/** A short fingerprint of a cell's code (not for security: only to notice an edit). */
export function codeHash(source: string): string {
  let h = 5381;
  const t = source.replace(/\s+$/, '');
  for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

/** The code was changed after the outputs on screen were made. */
export const editedSinceRun = (c: { source: string; ranHash?: string; status?: string }) =>
  !!c.status && !!c.ranHash && c.ranHash !== codeHash(c.source);
