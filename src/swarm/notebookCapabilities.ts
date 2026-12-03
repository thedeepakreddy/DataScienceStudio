/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import { EngineApiError, engine, type CatalogDataset, type CatalogVersion, type StoredNotebookMeta } from '../engine/client';
import { ORIGIN, activeCatalogName, expectRemoteVersion, getSyncState } from '../engine/catalogSync';
import { mergeOntoLatest } from '../engine/mergeLatest';
import { kernels, type ExecuteResult } from '../notebook/kernelClient';
import {
  fromJupyterIpynb, languageOf, newJupyterCell, toJupyterIpynb, errorText, type JupyterCell, type KernelLanguage,
} from '../notebook/jupyter';
import { fromIpynb, newCell, toIpynb, type NotebookCell } from '../notebook/model';
import { TEMPLATES, guessFields } from '../notebook/templates';
import { jupyterPinResult, outputPinTitle, pinHeadlineFor, pinnableOutputs, pinTitle, type NotebookPinResult } from '../notebook/pins';
import { loadEngineDataset } from '../components/engine/UseEngineDataset';
import { addPin } from '../utils/workspaceStore';
import type { Capability, CapabilityResult, StudioPort } from './catalog';
import { AGENTS, type AgentRole } from './agents';

// The agents in the notebooks. Everything a person does in the Jupyter and SQL Notebooks
// an agent can do too, through the same engine and kernels: SQL over every table, Python
// and R in a real kernel, re-running a notebook, keeping derived tables up to date, what
// changed, restoring a version, opening a table, merging onto a newer version, pinning a
// cell's result. The agent's
// cells are written into a notebook anyone can open ("Agents' work"), marked with the
// agent's name, with their outputs, so the work is visible and can be run again. AI may
// write the code; every number comes from running it.

/** Changes the agents make: the studio's own screens announce them like anyone else's. */
export const AGENT_ORIGIN = `${ORIGIN}-agent`;
const NB_NAME: Record<'sql' | KernelLanguage, string> = { sql: 'Agents’ work (SQL)', python: 'Agents’ work (Python)', r: 'Agents’ work (R)' };

const tableRe = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const isTable = (s: unknown): s is string => typeof s === 'string' && tableRe.test(s);

// ------------------------------------------------------------------ the agents' notebooks
/** Appends cells to the agents' notebook for a language (creating it the first time). Retries when someone saved meanwhile. */
async function appendToAgentsNotebook(lang: 'sql' | KernelLanguage, make: (id: string | null) => Array<NotebookCell | JupyterCell>): Promise<string> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const list = await engine.notebooks.list();
    const meta = list.find(n => n.name === NB_NAME[lang] && (n.language ?? 'sql') === lang);
    try {
      if (!meta) {
        const cells = make(null);
        const doc = lang === 'sql' ? toIpynb(cells as NotebookCell[]) : toJupyterIpynb(lang, cells as JupyterCell[]);
        return (await engine.notebooks.create(NB_NAME[lang], doc, AGENT_ORIGIN)).id;
      }
      const cells = make(meta.id);
      if (!cells.length) return meta.id;                  // only making sure it exists
      const got = await engine.notebooks.get(meta.id);
      const doc = lang === 'sql'
        ? toIpynb([...fromIpynb(got.notebook), ...(cells as NotebookCell[])])
        : toJupyterIpynb(lang, [...fromJupyterIpynb(got.notebook), ...(cells as JupyterCell[])]);
      await engine.notebooks.save(meta.id, meta.name, doc, got.revision, AGENT_ORIGIN);
      return meta.id;
    } catch (err) {
      if (!(err instanceof EngineApiError && (err.code === 'notebook_conflict' || err.code === 'exists'))) throw err;
    }
  }
  throw new Error('The agents’ notebook kept changing; try again.');
}

const agentName = (role: AgentRole) => AGENTS[role]?.name ?? 'Agent';

async function headOf(name: string): Promise<number | null> {
  try { return (await engine.catalog.dataset(name) as CatalogDataset).head; } catch { return null; }
}

/** The project's tables with their columns, for an AI that writes code. */
async function tablesForAi(): Promise<Array<{ name: string; version: number; columns?: string[] }>> {
  const cat = await engine.catalog.get();
  return Promise.all(cat.datasets.slice(0, 30).map(async d => {
    let columns: string[] | undefined;
    try { columns = d.current ? (await engine.datasets.get(d.current.datasetId)).columns.map(c => c.name) : undefined; } catch { /* without columns */ }
    return { name: d.name, version: d.head, columns };
  }));
}

/** What the agent ran, as a short line: status, tables used and saved, and the first printed text. */
function describeRun(r: ExecuteResult): string {
  const used = Object.entries(r.reads).map(([t, v]) => `${t} v${v}`).join(', ');
  const saved = r.writes.map(w => `${w.name} v${w.version}`).join(', ');
  const text = r.outputs.map(o => (o.output_type === 'stream' ? o.text : 'data' in o ? o.data['text/plain'] ?? '' : '')).join('').trim().split('\n').slice(0, 3).join(' ').slice(0, 200);
  return [r.status === 'ok' ? 'Ran' : r.status === 'timeout' ? 'Stopped at the time limit' : 'Failed',
    used && `used ${used}`, saved && `saved ${saved}`, text && `→ ${text}`].filter(Boolean).join('; ') + '.';
}

// ------------------------------------------------------------------ running code in a kernel
/** Runs cells in a fresh kernel of that language, in order, stopping at the first error. The kernel is stopped after. */
async function runInKernel(lang: KernelLanguage, cells: Array<{ id: string; source: string }>, notebook: string | null, signal: AbortSignal) {
  let sid: string;
  try { sid = (await kernels.start(lang)).id; } catch (err) {
    const e = err as { code?: string; message: string };
    throw new Error(e.code === 'too_many_kernels'
      ? 'This workspace already runs its most notebook kernels; stop one in the Jupyter Notebook (Restart / close the other notebook) and try again.'
      : e.message, { cause: err });
  }
  const results: Record<string, ExecuteResult> = {};
  const stop = () => { void kernels.interrupt(sid).catch(() => undefined); };
  signal.addEventListener('abort', stop, { once: true });
  try {
    for (const c of cells) {
      if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
      if (!c.source.trim()) continue;
      const r = await kernels.execute(sid, c.source, { notebook, cell: c.id });
      results[c.id] = r;
      if (r.status !== 'ok') break;
    }
  } finally {
    signal.removeEventListener('abort', stop);
    void kernels.stop(sid).catch(() => undefined);
  }
  return results;
}

/** Re-runs a stored notebook top to bottom (SQL on the engine, Python or R in a kernel) and saves its new outputs. */
export async function rerunNotebook(meta: StoredNotebookMeta, signal: AbortSignal): Promise<{ ok: boolean; summary: string }> {
  const got = await engine.notebooks.get(meta.id);
  const lang = (meta.language ?? 'sql') as 'sql' | KernelLanguage;
  if (lang === 'sql') {
    const cells = fromIpynb(got.notebook);
    let ran = 0, failed: string | null = null;
    for (const c of cells) {
      if (c.kind !== 'sql' || (c.author && !c.author.approved)) continue;
      try {
        const r = await engine.catalog.query({ sql: c.source, limit: 1000, versions: c.pins ?? {}, origin: AGENT_ORIGIN }, signal);
        c.output = { columns: r.columns, types: r.types, rows: r.rows, truncated: r.truncated, read: r.read, ms: r.ms, where: 'cloud', ranAt: new Date().toISOString() };
        c.error = undefined;
        ran++;
      } catch (err) { c.error = (err as Error).message; failed = c.source.split('\n')[0]; break; }
    }
    await saveOutputs(meta, lang, got.revision, cells);
    return { ok: !failed, summary: failed ? `Ran ${ran} cells of “${meta.name}”, then a query failed: ${failed}` : `Re-ran ${ran} queries in “${meta.name}”.` };
  }
  const cells = fromJupyterIpynb(got.notebook);
  const todo = cells.filter(c => c.kind === 'code' && (!c.author || c.author.approved));
  const results = await runInKernel(lang, todo, meta.id, signal);
  let saves = 0;
  for (const c of cells) {
    const r = results[c.id];
    if (!r) continue;
    Object.assign(c, { outputs: r.outputs, executionCount: r.executionCount, status: r.status, ms: r.ms, reads: r.reads, kept: r.kept, writes: r.writes, ranAt: new Date().toISOString() });
    saves += r.writes.length;
  }
  await saveOutputs(meta, lang, got.revision, cells);
  const bad = cells.find(c => results[c.id] && results[c.id].status !== 'ok');
  return {
    ok: !bad,
    summary: bad ? `Re-ran “${meta.name}” until a cell failed: ${errorText(bad).split('\n').slice(-1)[0]}` : `Re-ran ${Object.keys(results).length} cells of “${meta.name}”${saves ? `, saving ${saves} table version${saves === 1 ? '' : 's'}` : ''}.`,
  };
}

/** Writes a re-run's outputs back, merging with edits saved meanwhile (cells matched by id). */
async function saveOutputs(meta: StoredNotebookMeta, lang: 'sql' | KernelLanguage, revision: number, ran: Array<NotebookCell | JupyterCell>) {
  for (let attempt = 0; attempt < 4; attempt++) {
    try {
      const latest = attempt ? await engine.notebooks.get(meta.id) : null;
      const byId = new Map(ran.map(c => [c.id, c]));
      const base = latest ? (lang === 'sql' ? fromIpynb(latest.notebook) : fromJupyterIpynb(latest.notebook)) : ran;
      const cells = base.map(c => {
        const r = byId.get(c.id);
        return r && r.source === c.source ? r : c;          // keep a cell someone edited meanwhile as they left it
      });
      const doc = lang === 'sql' ? toIpynb(cells as NotebookCell[]) : toJupyterIpynb(lang, cells as JupyterCell[]);
      await engine.notebooks.save(meta.id, meta.name, doc, latest?.revision ?? revision, AGENT_ORIGIN);
      return;
    } catch (err) {
      if (!(err instanceof EngineApiError && err.code === 'notebook_conflict')) throw err;
    }
  }
}

export async function findNotebook(ref: string): Promise<StoredNotebookMeta> {
  const list = await engine.notebooks.list();
  const hit = list.find(n => n.id === ref) ?? list.find(n => n.name.toLowerCase() === ref.trim().toLowerCase())
    ?? list.find(n => n.name.toLowerCase().includes(ref.trim().toLowerCase()));
  if (!hit) throw new Error(`There is no notebook called “${ref}”. Notebooks: ${list.map(n => n.name).join(', ') || 'none yet'}.`);
  return hit;
}

// ------------------------------------------------------------------ the capabilities
const passthrough = (_p: unknown, _b: unknown, _a: unknown, r: CapabilityResult) => ({ ok: !!r.summary, detail: r.summary });
const base = { backend: true, step: 'eda' as const, studio: 'Research' as const };

const codeCapability = (lang: KernelLanguage): Capability => ({
  ...base,
  id: `notebook.${lang}`, studio: 'Data', label: p => `Run ${lang === 'python' ? 'Python' : 'R'} in a notebook${p?.explanation ? `: ${p.explanation}` : p?.question ? `: ${String(p.question).slice(0, 80)}` : ''}`,
  defaultRole: 'code_specialist',
  // Code can save tables and reach the engine, so every run is approved on its own (like custom code in Clean).
  approval: 'separate', sideEffect: 'none', idempotent: false, timeoutMs: 15 * 60_000,
  params: `{ code?: string /* ${lang === 'python' ? 'Python; `studio` is ready: studio.table("name"), studio.sql("…"), studio.save(df, "name", "what changed"), studio.run(capability, table=…, **params)' : 'R; studio::table("name"), studio::sql("…"), studio::save(df, "name", "what changed"), studio::run(…)'} */, question?: string /* plain words, when no code is given: the code assistant writes it */, explanation?: string }`,
  validate: p => (typeof p?.code === 'string' && p.code.trim()) || (typeof p?.question === 'string' && p.question.trim()) ? null : 'Give the code to run, or the question it should answer.',
  run: async (p, port, signal) => {
    let code: string = p.code;
    if (!code?.trim()) {
      const out = await port.api('/api/code-assistant', { language: lang, question: p.question, tables: await tablesForAi(), context: [] }, signal);
      code = String(out.code ?? '');
      if (!code.trim()) throw new Error('The code assistant didn’t write any code for that.');
    }
    const cell = newJupyterCell('code', code);
    // The cell's id is known first, so tables it saves record the notebook cell that made them.
    const nbId = await appendToAgentsNotebook(lang, () => []);
    const r = (await runInKernel(lang, [cell], nbId, signal))[cell.id];
    const ran: JupyterCell = { ...cell, outputs: r.outputs, executionCount: r.executionCount, status: r.status, ms: r.ms, reads: r.reads, kept: r.kept, writes: r.writes, ranAt: new Date().toISOString(), author: { agent: agentName('code_specialist'), approved: true } };
    await appendToAgentsNotebook(lang, () => [ran]);
    if (r.status !== 'ok') throw new Error(`${describeRun(r)} ${errorText(ran).split('\n').slice(-1)[0]}`);
    return { summary: describeRun(r), data: { notebookId: nbId, cellId: cell.id, code, reads: r.reads, writes: r.writes, outputs: r.outputs.slice(0, 4) } };
  },
  selfCheck: (_p, _b, _a, r) => ((r.data as any)?.cellId ? { ok: true, detail: 'The cell ran in a real kernel; its outputs are in the agents’ notebook.' } : { ok: false, detail: 'Nothing ran.' }),
});

/** A ready-made analysis (the notebook's templates), written for a table and run cell by cell in a real kernel. */
const templateCapability: Capability = {
  ...base,
  id: 'notebook.template', studio: 'Research', label: p => `Run the “${TEMPLATES.find(t => t.id === p?.template)?.title ?? p?.template ?? 'notebook'}” template on ${isTable(p?.table) ? `“${p.table}”` : 'a table'}`,
  defaultRole: 'code_specialist',
  approval: 'separate', sideEffect: 'none', idempotent: false, timeoutMs: 20 * 60_000,
  params: `{ template: ${TEMPLATES.map(t => `'${t.id}'`).join(' | ')} /* ${TEMPLATES.map(t => `${t.id}: ${t.title}`).join('; ')} */, table: string, language?: 'python' | 'r', fields?: Record<string, string> /* the columns it needs (guessed from their names when left out): ${TEMPLATES.filter(t => t.fields.length).map(t => `${t.id}: ${t.fields.map(f => f.key).join(', ')}`).join('; ')} */ }`,
  validate: p => {
    const t = TEMPLATES.find(x => x.id === p?.template);
    if (!t) return `Pick a template: ${TEMPLATES.map(x => x.id).join(', ')}.`;
    if (!isTable(p?.table)) return 'Name the table to analyse.';
    if (p?.language && !t.languages.includes(p.language)) return `${t.title} is written for ${t.languages.join(' and ')}.`;
    return null;
  },
  run: async (p, _port, signal) => {
    const t = TEMPLATES.find(x => x.id === p.template)!;
    const lang: KernelLanguage = p.language ?? (t.languages.includes('python') ? 'python' : 'r');
    const columns = (await tablesForAi()).find(x => x.name === p.table)?.columns ?? [];
    const fields = { ...guessFields(t, columns), ...(p.fields ?? {}) };
    const missing = t.fields.filter(f => !f.optional && !fields[f.key]).map(f => f.label);
    if (missing.length) throw new Error(`Say which column to use for: ${missing.join(', ')}.`);
    const cells = t.cells(lang, p.table, fields).map(c => ({ ...newJupyterCell(c.kind, c.source) }));
    const nbId = await appendToAgentsNotebook(lang, () => []);
    const code = cells.filter(c => c.kind === 'code');
    const results = await runInKernel(lang, code, nbId, signal);
    const who = { agent: agentName('code_specialist'), approved: true };
    const ran: JupyterCell[] = cells.map(c => {
      const r = results[c.id];
      return r ? { ...c, outputs: r.outputs, executionCount: r.executionCount, status: r.status, ms: r.ms, reads: r.reads, kept: r.kept, writes: r.writes, ranAt: new Date().toISOString(), author: who } : c.kind === 'code' ? { ...c, author: who } : c;
    });
    await appendToAgentsNotebook(lang, () => ran);
    const failed = code.find(c => results[c.id] && results[c.id].status !== 'ok');
    if (failed) throw new Error(`${describeRun(results[failed.id])} ${errorText(ran.find(c => c.id === failed.id)!).split('\n').slice(-1)[0]}`);
    const last = results[code[code.length - 1].id];
    return { summary: `${t.title} on ${p.table} (${Object.entries(fields).map(([k, v]) => `${k}: ${v}`).join(', ') || 'whole table'}): ${describeRun(last)}`,
      data: { notebookId: nbId, template: t.id, fields, cells: code.length, outputs: last?.outputs.slice(0, 4) } };
  },
  selfCheck: (_p, _b, _a, r) => ((r.data as any)?.cells ? { ok: true, detail: 'Every cell ran in a real kernel; they are in the agents’ notebook with their outputs.' } : { ok: false, detail: 'Nothing ran.' }),
};

export const NOTEBOOK_CAPABILITIES: Capability[] = [
  templateCapability,
  {
    ...base,
    id: 'notebook.sql', studio: 'Explore', label: p => `Query the project's tables${p?.explanation ? `: ${p.explanation}` : ''}`, defaultRole: 'sql_analyst',
    approval: 'autonomous', sideEffect: 'none', idempotent: true, timeoutMs: 5 * 60_000,
    params: '{ sql: string /* one read-only DuckDB SELECT; every table in the project is a table by its name */, explanation?: string }',
    validate: p => (typeof p?.sql === 'string' && /^\s*(select|with|from)\b/i.test(p.sql) ? null : 'Give one read-only query (SELECT or WITH).'),
    run: async (p, _port, signal) => {
      const r = await engine.catalog.query({ sql: p.sql, limit: 200, origin: AGENT_ORIGIN }, signal);
      const cell: NotebookCell = { ...newCell('sql', p.sql), author: { agent: agentName('sql_analyst'), approved: true },
        output: { columns: r.columns, types: r.types, rows: r.rows, truncated: r.truncated, read: r.read, ms: r.ms, where: 'cloud', ranAt: new Date().toISOString() } };
      const nbId = await appendToAgentsNotebook('sql', () => [cell]);
      const used = Object.entries(r.read).map(([t, v]) => `${t} v${v}`).join(', ');
      return { summary: `${r.rows.length.toLocaleString()}${r.truncated ? '+' : ''} rows from ${used || 'the project'} (${r.ms} ms, in the cloud).`, data: { ...r, rows: r.rows.slice(0, 50), notebookId: nbId, cellId: cell.id } };
    },
    selfCheck: (_p, _b, _a, r) => (Array.isArray((r.data as any)?.columns) ? { ok: true, detail: 'The query ran on the engine.' } : { ok: false, detail: 'No result.' }),
  },
  {
    ...base,
    id: 'notebook.sql_save', studio: 'Data', label: p => `Save a query's result as ${isTable(p?.name) ? `“${p.name}”` : 'a table'}`, defaultRole: 'sql_analyst',
    // A new table version others see at once: approved with the plan's other changes.
    approval: 'batch', sideEffect: 'none', idempotent: false, timeoutMs: 10 * 60_000,
    params: '{ sql: string /* one read-only SELECT over the project\'s tables */, name: string /* the table to save (new, or a new version) */, label?: string }',
    validate: p => (typeof p?.sql !== 'string' || !/^\s*(select|with|from)\b/i.test(p.sql) ? 'Give one read-only query (SELECT or WITH).' : !isTable(p?.name) ? 'Name the table: letters, digits and _, starting with a letter.' : null),
    run: async (p, _port, signal) => {
      const r = await engine.catalog.query({ sql: p.sql, limit: 1, save_as: p.name, save_base: await headOf(p.name), save_label: p.label || 'Saved by an agent from SQL', origin: AGENT_ORIGIN }, signal);
      const cell: NotebookCell = { ...newCell('sql', `-- Saved as ${p.name} version ${r.saved!.version}\n${p.sql}`), author: { agent: agentName('sql_analyst'), approved: true } };
      await appendToAgentsNotebook('sql', () => [cell]);
      return { summary: `Saved ${p.name} version ${r.saved!.version} (${(r.saved!.rows ?? 0).toLocaleString()} rows), made from ${Object.entries(r.read).map(([t, v]) => `${t} v${v}`).join(', ')}.`, data: r.saved };
    },
    selfCheck: (_p, _b, _a, r) => ((r.data as any)?.version ? { ok: true, detail: `Version ${(r.data as any).version} recorded with its SQL and inputs.` } : { ok: false, detail: 'Nothing was saved.' }),
  },
  codeCapability('python'),
  codeCapability('r'),
  {
    ...base,
    id: 'notebook.run', studio: 'Data', label: p => `Re-run the notebook “${p?.notebook ?? ''}”`, defaultRole: 'automation_engineer',
    approval: 'batch', sideEffect: 'none', idempotent: false, timeoutMs: 30 * 60_000,
    params: '{ notebook: string /* its name or id */ }',
    validate: p => (typeof p?.notebook === 'string' && p.notebook.trim() ? null : 'Name the notebook to run.'),
    run: async (p, _port, signal) => {
      const r = await rerunNotebook(await findNotebook(p.notebook), signal);
      if (!r.ok) throw new Error(r.summary);
      return { summary: r.summary };
    },
    selfCheck: passthrough,
  },
  {
    ...base,
    id: 'lineage.check', studio: 'Data', label: () => 'Check what is out of date', defaultRole: 'data_steward',
    approval: 'autonomous', sideEffect: 'none', idempotent: true, timeoutMs: 60_000, params: '{}',
    validate: () => null,
    run: async () => {
      const lin = await engine.catalog.lineage();
      const models = lin.models.filter(m => m.outOfDate);
      const cells = lin.notebooks.reduce((n, x) => n + x.outOfDateCells, 0);
      const pins = (lin.dashboards ?? []).reduce((n, x) => n + x.outOfDate.length, 0);
      const parts = [lin.outOfDate.length && `${lin.outOfDate.length} table${lin.outOfDate.length === 1 ? '' : 's'} (${lin.outOfDate.join(', ')})`,
        models.length && `${models.length} model${models.length === 1 ? '' : 's'}`, cells && `${cells} notebook cell${cells === 1 ? '' : 's'}`, pins && `${pins} pinned result${pins === 1 ? '' : 's'}`].filter(Boolean);
      return {
        summary: parts.length ? `Out of date: ${parts.join(', ')}.` : 'Everything is up to date.',
        data: lin,
        followUps: lin.outOfDate.length ? [{ capability: 'lineage.update', params: {}, reason: 'Make the out-of-date tables again from their latest inputs.' }] : [],
      };
    },
    selfCheck: passthrough,
  },
  {
    ...base,
    id: 'lineage.update', studio: 'Data', label: () => 'Update everything downstream', defaultRole: 'data_steward',
    approval: 'batch', sideEffect: 'none', idempotent: true, timeoutMs: 30 * 60_000, params: '{}',
    validate: () => null,
    run: async (_p, _port, signal) => {
      const done: string[] = [];
      const ranNotebooks = new Set<string>();
      for (let i = 0; i < 50; i++) {
        const lin = await engine.catalog.lineage();
        const next = lin.order.map(n => lin.tables.find(t => t.name === n)!).find(t => t.outOfDate && !done.includes(t.name) && !(t.notebook && ranNotebooks.has(t.notebook)));
        if (!next) break;
        if (next.refreshable) {
          const r = await engine.catalog.refresh(next.name, { base: next.head, origin: AGENT_ORIGIN });
          done.push(`${next.name} v${r.version}`);
        } else if (next.notebook) {
          const list = await engine.notebooks.list();
          const meta = list.find(n => n.id === next.notebook);
          if (!meta) throw new Error(`${next.name} was made in a notebook that no longer exists; make it again there.`);
          ranNotebooks.add(meta.id);
          const r = await rerunNotebook(meta, signal);
          if (!r.ok) throw new Error(`${done.length ? `Updated ${done.join(', ')}; then ` : ''}${r.summary}`);
          done.push(`${next.name} (its notebook “${meta.name}” ran)`);
        } else {
          throw new Error(`${next.name} was made in ${next.surface ?? 'another screen'} without code to run again; make it again there.`);
        }
      }
      return { summary: done.length ? `Updated ${done.join(', ')}.` : 'Everything was already up to date.' };
    },
    selfCheck: passthrough,
  },
  {
    ...base,
    id: 'catalog.history', studio: 'Data', label: p => `See what changed in “${p?.table ?? ''}”`, defaultRole: 'data_steward',
    approval: 'autonomous', sideEffect: 'none', idempotent: true, timeoutMs: 60_000,
    params: '{ table: string, from?: number /* version */, to?: number }',
    validate: p => (isTable(p?.table) ? null : 'Name the table.'),
    run: async p => {
      const h = await engine.catalog.history(p.table, p.from ?? null, p.to);
      const steps = h.steps.map(v => `v${v.version} “${v.label}” (${v.surface}${v.actor ? `, ${v.actor}` : ''})`);
      return { summary: `${p.table}: ${steps.length ? steps.join('; ') : 'no changes'}${h.undone.length ? `; undone on the way: ${h.undone.map(u => `v${u.version}`).join(', ')}` : ''}.`, data: h };
    },
    selfCheck: passthrough,
  },
  {
    ...base,
    id: 'catalog.restore', studio: 'Data', label: p => `Restore “${p?.table ?? ''}” to version ${p?.version ?? ''}`, defaultRole: 'data_engineer',
    // Everyone working on the table gets the older version: its own approval.
    approval: 'separate', sideEffect: 'none', idempotent: true, timeoutMs: 60_000,
    params: '{ table: string, version: number }',
    validate: p => (!isTable(p?.table) ? 'Name the table.' : !Number.isInteger(p?.version) || p.version < 1 ? 'Give the version number to restore.' : null),
    run: async p => {
      const d = await engine.catalog.dataset(p.table) as CatalogDataset;
      if (d.head === p.version) return { summary: `${p.table} is already at version ${p.version}.` };
      await engine.catalog.setHead(p.table, { version: p.version, base: d.head, reason: `Restored version ${p.version}`, surface: 'agent', origin: AGENT_ORIGIN });
      return { summary: `${p.table} is back at version ${p.version} (it was at ${d.head}); nothing was deleted.` };
    },
    selfCheck: passthrough,
  },
  {
    ...base,
    id: 'catalog.load', studio: 'Data', step: 'ingest', label: p => `Open “${p?.table ?? ''}”${p?.version ? ` version ${p.version}` : ''} in the studio`, defaultRole: 'data_engineer',
    // Replaces the data on screen, so it is approved on its own (like loading a sample).
    approval: 'separate', sideEffect: 'new-version', idempotent: true, timeoutMs: 5 * 60_000,
    params: '{ table: string /* a table in the project: from a notebook, an agent or another device */, version?: number }',
    validate: p => (isTable(p?.table) ? null : 'Name the table to open.'),
    run: async (p, port: StudioPort) => {
      const d = await engine.catalog.dataset(p.table) as CatalogDataset;
      const version = p.version ?? d.head;
      const v = await engine.catalog.dataset(p.table, version) as CatalogVersion;
      const ds = await loadEngineDataset(v.datasetId, p.table, v.rows ?? undefined);
      expectRemoteVersion(p.table, version);
      if (activeCatalogName() === p.table) port.commitDataset(ds, undefined, `Loaded version ${version} of ${p.table}${v.label ? `: ${v.label}` : ''}`);
      else if (port.openDataset) port.openDataset(ds);
      else throw new Error('The studio can’t open another table here.');
      return { summary: `Opened ${p.table} version ${version} (${ds.rows.length.toLocaleString()} rows).`, data: { table: p.table, version } };
    },
    selfCheck: (_p, _b, after) => (after ? { ok: true, detail: `${after.rows.length} rows on screen.` } : { ok: false, detail: 'Nothing on screen.' }),
  },
  {
    ...base,
    id: 'catalog.merge', studio: 'Data', step: 'clean', label: () => 'Merge my steps onto the newer version', defaultRole: 'data_engineer',
    // Same as the Merge button: loads the other screen's newer version and re-applies this
    // screen's steps on top, each its own version. Changes the data on screen: approved on its own.
    approval: 'separate', sideEffect: 'new-version', idempotent: false, timeoutMs: 5 * 60_000,
    params: '{} /* only when the table was changed somewhere else while this screen had unsaved steps */',
    validate: () => (getSyncState().state === 'conflict' ? null : 'Nothing to merge: the data on screen is up to date.'),
    run: async (_p, port: StudioPort) => {
      const r = await mergeOntoLatest(getSyncState(), (ds, label, op) => port.commitDataset(ds, op, label));
      return { summary: `Merged: loaded version ${r.head} of ${r.name} and re-applied ${r.reapplied} step${r.reapplied === 1 ? '' : 's'} on top.`, data: r };
    },
    selfCheck: (_p, _b, after) => (after ? { ok: true, detail: `${after.rows.length} rows on screen.` } : { ok: false, detail: 'Nothing on screen.' }),
  },
  {
    ...base,
    id: 'notebook.pin', studio: 'Research', step: 'dashboard', label: p => `Pin a notebook result to the dashboard${p?.notebook ? ` (“${p.notebook}”)` : ''}`, defaultRole: 'bi_analyst',
    approval: 'autonomous', sideEffect: 'none', idempotent: false, timeoutMs: 60_000,
    params: '{ notebook?: string /* name or id; default: the agents\' Python notebook */, cell?: string /* cell id; default: the last cell with a result */, output?: "chart" | "table" | "value" | "text" | number /* pin just one output: the first of that kind, or its index; default: the whole cell */ }',
    validate: () => null,
    run: async (p, port) => {
      const target = port.getPinTarget?.();
      if (!target?.datasetId) throw new Error('Open a dataset in the studio first: pins go on its dashboard.');
      const meta = await findNotebook(p.notebook ?? NB_NAME.python);
      const got = await engine.notebooks.get(meta.id);
      let result: NotebookPinResult | null = null;
      let title = '';
      let cellId = '';
      let output: number | undefined;
      if ((meta.language ?? 'sql') === 'sql') {
        const cells = fromIpynb(got.notebook).filter(c => c.output && !c.error);
        const c = (p.cell ? cells.find(x => x.id === p.cell) : cells.at(-1));
        if (c?.output) {
          cellId = c.id;
          title = pinTitle(c.source, meta.name, null);
          result = { outputs: [{ kind: 'table', columns: c.output.columns, rows: c.output.rows.slice(0, 50), total: c.output.total ?? c.output.rows.length }], code: c.source, language: 'sql', reads: c.output.read, notebookName: meta.name, cellNo: null, ranAt: c.output.ranAt };
        }
      } else {
        const lang = languageOf(got.notebook);
        const cells = fromJupyterIpynb(got.notebook).filter(c => c.kind === 'code' && c.status === 'ok' && c.outputs?.length);
        const c = (p.cell ? cells.find(x => x.id === p.cell) : cells.at(-1));
        if (c) {
          cellId = c.id;
          title = pinTitle(c.source, meta.name, c.executionCount ?? null);
          result = jupyterPinResult(c, lang, meta.name);
          if (p.output != null) {
            const want = p.output === 'chart' ? 'image' : p.output;
            const index = typeof want === 'number' ? want
              : pinnableOutputs(c.outputs).find(i => jupyterPinResult(c, lang, meta.name, i).outputs[0]?.kind === want);
            const one = index != null ? jupyterPinResult(c, lang, meta.name, index) : null;
            if (!one?.outputs.length) throw new Error(`That cell shows no ${typeof p.output === 'number' ? `output ${p.output}` : p.output} to pin.`);
            const nth = pinnableOutputs(c.outputs).filter(i => i <= index! && jupyterPinResult(c, lang, meta.name, i).outputs[0]?.kind === one.outputs[0].kind).length;
            result = one;
            output = index!;
            title = outputPinTitle(c, meta.name, one.outputs[0], nth);
          }
        }
      }
      if (!result || !result.outputs.length) throw new Error(`“${meta.name}” has no cell result to pin yet; run a cell first.`);
      await addPin({ title, headline: pinHeadlineFor(result), view: { kind: 'notebook', notebookId: meta.id, cellId, language: result.language, ...(output != null ? { output } : {}) }, capability: 'notebook.cell', params: {}, result, datasetId: target.datasetId, versionId: target.versionId });
      return { summary: `Pinned “${title}” to the dashboard.` };
    },
    selfCheck: passthrough,
  },
];
