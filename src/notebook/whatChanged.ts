/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import type { CatalogHistory, CatalogVersion } from '../engine/client';
import type { AppliedOperation } from '../operations/registry';
import { stepCode } from '../report/pandasCode';
import { stepCodeR } from '../report/rCode';

/**
 * "What changed" between two versions of a table, as a notebook cell. Studio steps are
 * written out in the notebook's language and replay exactly. A step that can't be replayed
 * on its own (a notebook cell that used its notebook's variables, SQL, an import) is shown
 * as comments, and the cell then loads the version that step made, so what follows stays
 * correct.
 */

const WHERE: Record<string, string> = { studio: 'the studio', notebook: 'a notebook', agent: 'an agent', api: 'the API', schedule: 'a schedule' };

export function where(v: CatalogVersion): string {
  const op = v.operation as { kind?: string } | null | undefined;
  if (v.surface === 'notebook' && v.codeLanguage === 'sql') return 'the SQL Notebook';
  if (op?.kind === 'notebook-cell') return `a ${v.codeLanguage === 'r' ? 'R' : 'Python'} notebook cell`;
  return WHERE[v.surface] ?? v.surface;
}

/** The studio step behind a version, when it was one. */
export function studioStep(v: CatalogVersion): AppliedOperation | null {
  const op = v.operation as { op?: string; params?: unknown } | null | undefined;
  return op && typeof op.op === 'string' && op.params && typeof op.params === 'object' ? (op as AppliedOperation) : null;
}

/** A version's code in the notebook's language, when there is one that replays on its own. */
export function replayable(v: CatalogVersion, lang: 'python' | 'r'): string | null {
  const step = studioStep(v);
  if (!step) return null;
  const code = lang === 'python' ? stepCode(step) : stepCodeR(step);
  return code.startsWith('# (') ? null : code;
}

const comment = (text: string) => text.split('\n').map(l => `# ${l}`.trimEnd()).join('\n');

export function changesAsCode(h: CatalogHistory, lang: 'python' | 'r'): { code: string; replayed: number; loaded: number } {
  const q = JSON.stringify(h.name);
  const load = (v: number) => (lang === 'python' ? `df = studio.table(${q}, version=${v})` : `df <- studio::table(${q}, version = ${v})`);
  const lines: string[] = [`# What changed in ${h.name}: ${h.from ? `v${h.from} → ` : ''}v${h.to}`];
  if (lang === 'python') lines.push('import numpy as np', 'import pandas as pd', 'import studio');
  for (const u of h.undone) lines.push(`# v${u.version} “${u.label}” was undone on the way (made in ${where(u)})`);
  let replayed = 0, loaded = 0;
  if (h.common) lines.push(load(h.common));
  for (const v of h.steps) {
    lines.push('', `# v${v.version} · ${v.label} · made in ${where(v)}${v.actor ? ` by ${v.actor}` : ''}`);
    const code = replayable(v, lang);
    // The first step has nothing to build on, and a step without its own code is loaded as it was saved.
    if (code && (h.common || replayed + loaded > 0)) {
      lines.push(code);
      replayed++;
    } else {
      if (v.code) lines.push(comment(`${v.codeLanguage === 'sql' ? 'SQL' : v.codeLanguage === 'r' ? 'R' : 'Python'} that made it:\n${v.code}`));
      lines.push(load(v.version));
      loaded++;
    }
  }
  lines.push('', lang === 'python' ? 'df.head()' : 'head(df)');
  return { code: lines.join('\n'), replayed, loaded };
}
