/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import type { JupyterCell, KernelLanguage } from './jupyter';

/**
 * Reactive cells: which cells depend on a table that changed. A cell depends on it when it
 * read the table, or when it uses a variable that a dependent cell before it defines (so
 * `df = studio.table("sales")` in one cell and `df.groupby(...)` two cells later both
 * re-run). Names are found by reading the code, not running it: generous on purpose, since
 * re-running one cell too many is harmless and one too few leaves a stale result.
 */

const PY_KEYWORDS = new Set(('False None True and as assert async await break class continue def del elif else except finally for from global if import in is '
  + 'lambda nonlocal not or pass raise return try while with yield print len range str int float list dict set tuple self').split(' '));
const R_KEYWORDS = new Set('if else repeat while function for next break TRUE FALSE NULL Inf NaN NA NA_integer_ in library require c list print head'.split(' '));

/** Code without strings and comments (so names inside them don't count). */
export function codeOnly(src: string, lang: KernelLanguage): string {
  // Strings (with their f/r/b prefixes in Python), then comments.
  const prefix = lang === 'python' ? '(?<![\\w])[rRbBuUfF]{0,2}' : '';
  return src
    .replace(new RegExp(`${prefix}("""|''')[\\s\\S]*?\\1`, 'g'), ' ')
    .replace(new RegExp(`${prefix}(?:"(?:\\\\.|[^"\\\\\\n])*"|'(?:\\\\.|[^'\\\\\\n])*')`, 'g'), '""')
    .replace(/#[^\n]*/g, ' ');
}

/** Names a cell defines (or changes in place: `df["x"] = …`, `df$x <- …`). */
export function definedNames(src: string, lang: KernelLanguage): Set<string> {
  const code = codeOnly(src, lang);
  const out = new Set<string>();
  const add = (s: string) => s.split(/[\s,()*]+/).map(x => x.trim()).filter(x => /^[A-Za-z_.][\w.]*$/.test(x)).forEach(x => out.add(x));
  for (const line of code.split('\n')) {
    if (lang === 'python') {
      let m = /^\s*([A-Za-z_][\w]*(?:\s*,\s*[A-Za-z_*][\w]*)*)\s*(?:[+\-*/%@&|^]|\/\/|\*\*|>>|<<)?=(?!=)/.exec(line);
      if (m) add(m[1]);
      m = /^\s*([A-Za-z_]\w*)\s*(?:\[|\.)[^=]*?(?:[+\-*/]|)=(?!=)/.exec(line);   // df["x"] = …, df.attr = …
      if (m) out.add(m[1]);
      m = /^\s*(?:async\s+)?(?:def|class)\s+([A-Za-z_]\w*)/.exec(line);
      if (m) out.add(m[1]);
      m = /^\s*import\s+(.+)$/.exec(line);
      if (m) m[1].split(',').forEach(part => { const a = /(\w+)(?:\.\w+)*(?:\s+as\s+(\w+))?/.exec(part.trim()); if (a) out.add(a[2] ?? a[1]); });
      m = /^\s*from\s+\S+\s+import\s+(.+)$/.exec(line);
      if (m) m[1].replace(/[()]/g, '').split(',').forEach(part => { const a = /(\w+)(?:\s+as\s+(\w+))?/.exec(part.trim()); if (a) out.add(a[2] ?? a[1]); });
      m = /^\s*for\s+(.+?)\s+in\s/.exec(line);
      if (m) add(m[1]);
      for (const w of line.matchAll(/\bas\s+([A-Za-z_]\w*)\s*:/g)) out.add(w[1]);
    } else {
      let m = /^\s*([A-Za-z.][\w.]*)\s*(?:\[[^\]]*\]|\$[\w.]+)*\s*(?:<<?-|=(?!=))/.exec(line);
      if (m) out.add(m[1]);
      m = /->>?\s*([A-Za-z.][\w.]*)\s*$/.exec(line);
      if (m) out.add(m[1]);
      m = /^\s*for\s*\(\s*([A-Za-z.][\w.]*)\s+in\s/.exec(line);
      if (m) out.add(m[1]);
    }
  }
  return out;
}

/** Names a cell uses. */
export function usedNames(src: string, lang: KernelLanguage): Set<string> {
  const code = codeOnly(src, lang);
  const re = lang === 'python' ? /(?<![\w.])[A-Za-z_]\w*/g : /(?<![\w.$])[A-Za-z.][\w.]*/g;
  const skip = lang === 'python' ? PY_KEYWORDS : R_KEYWORDS;
  return new Set([...code.matchAll(re)].map(m => m[0]).filter(n => !skip.has(n)));
}

/** Tables a cell names in `studio.table(...)`, `studio.sql(...)` or `studio::…` (for cells not run yet). */
export function tablesNamed(src: string): Set<string> {
  const out = new Set<string>();
  for (const m of src.matchAll(/studio(?:\.|::)table\(\s*["']([A-Za-z_]\w*)["']/g)) out.add(m[1]);
  for (const m of src.matchAll(/studio(?:\.|::)sql\(\s*(?:"""|'''|["'])([\s\S]*?)(?:"""|'''|["'])/g)) {
    for (const t of m[1].matchAll(/\b(?:from|join)\s+([A-Za-z_]\w*)/gi)) out.add(t[1]);
  }
  return out;
}

/**
 * The cells to re-run, in order, when `tables` changed: those that read one (not at a version
 * kept on purpose), and every later cell that uses a variable one of them defines.
 */
export function dependentCells(cells: JupyterCell[], tables: Iterable<string>, lang: KernelLanguage): JupyterCell[] {
  const changed = new Set(tables);
  const out: JupyterCell[] = [];
  const flowing = new Set<string>();
  for (const c of cells) {
    if (c.kind !== 'code' || !c.source.trim()) continue;
    const reads = [...Object.keys(c.reads ?? {}), ...(c.reads ? [] : tablesNamed(c.source))];
    const keptOnly = (t: string) => c.kept?.[t] !== undefined && c.reads?.[t] === undefined;
    const readsChanged = reads.some(t => changed.has(t) && !keptOnly(t));
    const usesFlowing = flowing.size > 0 && [...usedNames(c.source, lang)].some(n => flowing.has(n));
    if (readsChanged || usesFlowing) {
      out.push(c);
      definedNames(c.source, lang).forEach(n => flowing.add(n));
    }
  }
  return out;
}

/**
 * Tables that changed somewhere else since the notebook's cells read them. A version this
 * notebook saved itself doesn't count, so re-running never sets itself off again.
 */
export function changedElsewhere(cells: JupyterCell[], heads: Record<string, number>): Array<{ name: string; from: number; to: number }> {
  const own = new Set(cells.flatMap(c => (c.writes ?? []).map(w => `${w.name}@${w.version}`)));
  const seen = new Map<string, number>();
  for (const c of cells) for (const [t, v] of Object.entries(c.reads ?? {})) seen.set(t, Math.min(seen.get(t) ?? v, v));
  const out: Array<{ name: string; from: number; to: number }> = [];
  for (const [t, v] of seen) {
    const head = heads[t];
    if (head === undefined || head === v || own.has(`${t}@${head}`)) continue;
    // Read at an older version than one this notebook saved later: that save is the newest it knows.
    const ownNewest = Math.max(0, ...cells.flatMap(c => (c.writes ?? []).filter(w => w.name === t).map(w => w.version)));
    if (ownNewest && head <= ownNewest) continue;
    out.push({ name: t, from: Math.max(v, ownNewest), to: head });
  }
  return out;
}
