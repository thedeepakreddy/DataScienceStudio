/**
 * @license
 * SPDX-License-Identifier: BUSL-1.1
 */

import PageBand from '../PageBand';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import GitHubMenu from '../github/GitHubMenu';
import { slug } from '../../github/client';
import {
  AlertTriangle, ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, Cpu, Download, FileUp, Play, Plus, RefreshCw, RotateCcw, Send, Square,
  Table as TableIcon, Trash2, Wand2, Workflow, X,
} from 'lucide-react';
import type { Dataset } from '../../types';
import { EngineApiError, engine, type CatalogDataset, type StoredNotebookMeta } from '../../engine/client';
import { ORIGIN, activeCatalogName } from '../../engine/catalogSync';
import { apiFetch } from '../../utils/api';
import {
  KERNELS, cellsToReplay, errorText, fromJupyterIpynb, reactiveOf, saveConflict, languageOf, loadLine, newJupyterCell, staleCell, starterCells, stripAnsi, toJupyterIpynb,
  type JupyterCell, type JupyterOutput, type KernelLanguage, type Staleness,
} from '../../notebook/jupyter';
import { KernelApiError, kernels } from '../../notebook/kernelClient';
import Orb from '../Orb';
import WhatChanged from './WhatChanged';
import LineagePanel from './LineagePanel';
import { OPEN_NOTEBOOK_EVENT, takeOpenRequest } from '../../notebook/navigation';
import { useLiveCatalog } from '../../notebook/useLiveCatalog';
import { changedElsewhere, dependentCells } from '../../notebook/reactive';
import { mergeCells } from '../../notebook/merge';
import { useCollab, type Peer, peerColor } from '../../notebook/useCollab';
import { PeerChips, PeerTag } from './Presence';
import { jupyterPinResult, pinHeadlineFor, pinTitle } from '../../notebook/pins';
import PinButton, { type PinInput } from '../pins/PinButton';
import { updateNotebookPins } from '../../utils/workspaceStore';

const PRIMARY = 'btn btn-sm bg-label text-canvas hover:opacity-90';
/** The notebook's own origin: its saves are announced to the studio like any other screen's. */
const NB_ORIGIN = `${ORIGIN}-nb`;
const MAX_FIXES = 3;
const KERNEL_KEY = 'studio.kernel.'; // sessionStorage: which kernel a notebook was using, across reloads

type KernelState =
  | { state: 'none' } | { state: 'starting' } | { state: 'idle' | 'busy'; id: string }
  | { state: 'unavailable'; message: string; code?: string };
type Nb = { id: string | null; name: string; revision: number; language: KernelLanguage; cells: JupyterCell[]; reactive?: boolean };

const untitled = (language: KernelLanguage, table: string | null): Nb =>
  ({ id: null, name: 'Untitled notebook', revision: 0, language, cells: starterCells(language, table) });

const ssGet = (k: string) => { try { return sessionStorage.getItem(k); } catch { return null; } };
const ssSet = (k: string, v: string | null) => { try { if (v) sessionStorage.setItem(k, v); else sessionStorage.removeItem(k); } catch { /* private mode */ } };

/**
 * The Jupyter Notebook: Python or R on real Jupyter kernels in the cloud, with every table in
 * the project. `studio.table("sales")` reads the latest version; `studio.save(df, "sales")`
 * saves a new one that the studio, the SQL Notebook and the agents see at once. Each cell
 * remembers the versions it read, and says when the data moved on since it ran.
 */
export default function JupyterNotebookView({ dataset, active = true }: { dataset: Dataset | null; active?: boolean }) {
  const [catalog, setCatalog] = useState<CatalogDataset[] | null>(null);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [notebooks, setNotebooks] = useState<StoredNotebookMeta[]>([]);
  const [nb, setNb] = useState<Nb>(() => untitled('python', null));
  const [save, setSave] = useState<'saved' | 'saving' | 'unsaved' | 'conflict' | 'error'>('saved');
  const [kernel, setKernelState] = useState<KernelState>({ state: 'none' });
  const [notice, setNotice] = useState<string | null>(null);
  const [running, setRunning] = useState<string | null>(null);
  const [queue, setQueue] = useState<string[]>([]);
  const [columns, setColumns] = useState<Record<string, string[]>>({});
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [focused, setFocused] = useState<string | null>(null);
  const [ask, setAsk] = useState('');
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  /** "What changed" open for a table (below a cell, or at the top from the tables list). */
  const [showLineage, setShowLineage] = useState(false);
  const [changes, setChanges] = useState<{ name: string; from: number | null; to?: number; cell: string | null } | null>(null);
  const dirty = useRef(false);
  // Working together: what a merge starts from, the latest cells and the cell this person is in.
  const baseRef = useRef<JupyterCell[]>([]);
  const cellsRef = useRef<JupyterCell[]>([]);
  const focusedRef = useRef<string | null>(null);
  // The kernel as of now (state updates land later), for the async run loop.
  const kernelRef = useRef<KernelState>({ state: 'none' });
  const setKernel = (next: KernelState) => { kernelRef.current = next; setKernelState(next); };
  const stopAll = useRef(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const heads = useMemo(() => Object.fromEntries((catalog ?? []).map(d => [d.name, d.head])), [catalog]);
  const k = KERNELS[nb.language];

  // ---- the project's tables, kept current while the notebook is open ----
  const refreshCatalog = useCallback(async () => {
    try {
      const c = await engine.catalog.get();
      setCatalog(c.datasets);
      setEngineError(null);
    } catch (err) {
      setEngineError((err as Error)?.message || 'The analysis engine could not be reached.');
    }
  }, []);

  const loadColumns = async (d: CatalogDataset) => {
    if (columns[d.name] || !d.current) return;
    try {
      const meta = await engine.datasets.get(d.current.datasetId);
      setColumns(c => ({ ...c, [d.name]: meta.columns.map(col => col.name) }));
    } catch { /* listed without columns */ }
  };

  // ---- kernels: started on the first run, one per open notebook ----
  const forgetKernel = (notebookId: string | null) => { if (notebookId) ssSet(KERNEL_KEY + notebookId, null); };

  const stopKernel = async () => {
    const cur = kernelRef.current;
    if (cur.state === 'idle' || cur.state === 'busy') {
      setKernel({ state: 'none' });
      await kernels.stop(cur.id).catch(() => undefined);
    }
  };

  const ensureKernel = async (language: KernelLanguage, notebookId: string | null): Promise<string> => {
    const cur = kernelRef.current;
    if (cur.state === 'idle' || cur.state === 'busy') return cur.id;
    setKernel({ state: 'starting' });
    try {
      const s = await kernels.start(language);
      setKernel({ state: 'idle', id: s.id });
      if (notebookId) ssSet(KERNEL_KEY + notebookId, s.id);
      return s.id;
    } catch (err) {
      const e = err as KernelApiError;
      setKernel({ state: 'unavailable', message: e.message, code: e.code });
      throw err;
    }
  };

  /** Frees this workspace's other kernels (when it hit its limit), then starts this one. */
  const stopOtherKernels = async () => {
    const list = await kernels.list().catch(() => []);
    await Promise.all(list.map(s => kernels.stop(s.id).catch(() => undefined)));
    setKernel({ state: 'none' });
  };

  // ---- open the latest Python or R notebook, or start one ----
  /** Opens a notebook. `quiet`: the same notebook, saved elsewhere, reloaded in place (the kernel keeps running). */
  const openNotebook = async (id: string, quiet = false): Promise<JupyterCell[]> => {
    if (!quiet) await stopKernel();
    const got = await engine.notebooks.get(id);
    const cells = fromJupyterIpynb(got.notebook);
    const language = languageOf(got.notebook);
    // Set at once (not after the next render), so a run started right after opening uses this notebook.
    nbIdRef.current = got.id; revisionRef.current = got.revision; langRef.current = language;
    baseRef.current = cells;
    setNb({ id: got.id, name: got.name, revision: got.revision, language, cells, reactive: reactiveOf(got.notebook) });
    setSave('saved');
    dirty.current = false;
    if (quiet) return cells;
    // Reconnect to the kernel this notebook was using before a reload, if it's still running.
    const prev = ssGet(KERNEL_KEY + id);
    if (prev) {
      const alive = await kernels.list().then(l => l.find(s => s.id === prev)).catch(() => undefined);
      if (alive) setKernel({ state: alive.status, id: alive.id });
      else forgetKernel(id);
    }
    return cells;
  };

  // The open notebook, for events that arrive between renders.
  const nbIdRef = useRef<string | null>(null);
  const revisionRef = useRef(0);
  const langRef = useRef<KernelLanguage>('python');
  const nbNameRef = useRef('Untitled notebook');
  useEffect(() => { nbIdRef.current = nb.id; revisionRef.current = nb.revision; langRef.current = nb.language; nbNameRef.current = nb.name; });
  // ---- working together: merging saves, live typing, who is here ----
  useEffect(() => { focusedRef.current = focused; });
  /** Someone else saved this notebook while it had unsaved edits here: merge, cell by cell. */
  useEffect(() => { cellsRef.current = nb.cells; });
  const mergeWithSaved = async (id: string) => {
    try {
      const got = await engine.notebooks.get(id);
      const theirs = fromJupyterIpynb(got.notebook);
      const base = baseRef.current;
      const content = (c: JupyterCell) => ({ kind: c.kind, source: c.source, author: c.author, ran: c.ranAt ?? null });
      const preview = mergeCells(base, cellsRef.current, theirs, content);
      const clashes = preview.clashes.filter(cid => cellsRef.current.find(c => c.id === cid)?.source !== theirs.find(c => c.id === cid)?.source);
      setNb(n => ({ ...n, cells: mergeCells(base, n.cells, theirs, content).cells, revision: got.revision }));
      baseRef.current = theirs;
      dirty.current = true;
      setSave('unsaved');
      if (preview.theirsChanged || clashes.length) {
        setNotice(`Merged ${preview.theirsChanged} change${preview.theirsChanged === 1 ? '' : 's'} saved elsewhere with yours.${clashes.length ? ` ${clashes.length} cell${clashes.length === 1 ? ' was' : 's were'} also changed there; yours ${clashes.length === 1 ? 'was' : 'were'} kept.` : ''}`);
      }
    } catch {
      setSave('conflict');
    }
  };
  const collab = useCollab({
    notebookId: nb.id, kind: 'jupyter', focusedCell: focused, active,
    onCellEdit: (cellId, source) => {
      if (cellId === focusedRef.current) return;               // never type over the cell this person is in
      setNb(n => ({ ...n, cells: n.cells.map(c => (c.id === cellId ? { ...c, source } : c)) }));
      baseRef.current = baseRef.current.map(c => (c.id === cellId ? { ...c, source } : c));   // theirs to save, not ours
    },
  });

  useLiveCatalog(() => void refreshCatalog(), {
    origin: NB_ORIGIN,
    onNotebookSaved: e => {
      if (!e.notebookId || e.notebookId !== nbIdRef.current || (e.revision ?? 0) <= revisionRef.current) return;
      // Saved by someone else: take it as it is, or merge it with the edits not saved here yet.
      if (dirty.current) void mergeWithSaved(e.notebookId);
      else void openNotebook(e.notebookId, true);
    },
  });

  const newNotebook = async (language: KernelLanguage) => {
    await stopKernel();
    setNb(untitled(language, activeCatalogName()));
    setSave('saved');
    dirty.current = true; // saved once something is in it
  };


  const deleteNotebook = async () => {
    await stopKernel();
    forgetKernel(nb.id);
    if (nb.id) await engine.notebooks.remove(nb.id);
    const rest = notebooks.filter(n => n.id !== nb.id);
    setNotebooks(rest);
    setConfirmDelete(false);
    dirty.current = false;
    if (rest[0]) await openNotebook(rest[0].id);
    else setNb(untitled(nb.language, activeCatalogName()));
  };

  // ---- autosave (revision-checked: never overwrites a save made elsewhere) ----
  const change = (fn: (cells: JupyterCell[]) => JupyterCell[], patch: Partial<Pick<Nb, 'name' | 'language' | 'reactive'>> = {}) => {
    dirty.current = true;
    setSave('unsaved');
    setNb(n => ({ ...n, ...patch, cells: fn(n.cells) }));
  };
  const setCell = (id: string, fn: (c: JupyterCell) => JupyterCell) => change(cs => cs.map(c => c.id === id ? fn(c) : c));

  useEffect(() => {
    if (!dirty.current || save === 'conflict') return;
    const t = setTimeout(async () => {
      dirty.current = false;
      setSave('saving');
      try {
        const saving = nb.cells;
        const doc = toJupyterIpynb(nb.language, saving, { reactive: nb.reactive });
        const meta = nb.id
          ? await engine.notebooks.save(nb.id, nb.name, doc, nb.revision, NB_ORIGIN)
          : await engine.notebooks.create(nb.name, doc, NB_ORIGIN);
        if (!nb.id) {
          const cur = kernelRef.current;
          if (cur.state === 'idle' || cur.state === 'busy') ssSet(KERNEL_KEY + meta.id, cur.id);
        }
        baseRef.current = saving;
        revisionRef.current = meta.revision;
        setNb(n => ({ ...n, id: meta.id, revision: meta.revision }));
        setNotebooks(list => [meta, ...list.filter(x => x.id !== meta.id)]);
        setSave('saved');
      } catch (err) {
        if (err instanceof EngineApiError && err.code === 'notebook_conflict' && nb.id) { dirty.current = true; void mergeWithSaved(nb.id); return; }
        setSave('error');
      }
    }, 1200);
    return () => clearTimeout(t);
  }, [nb, save]);


  // ---- running cells on the kernel ----
  const runCell = async (cell: JupyterCell, retried = false): Promise<boolean> => {
    if (cell.kind !== 'code' || !cell.source.trim()) return true;
    setRunning(cell.id);
    setNotice(null);
    try {
      const id = await ensureKernel(langRef.current, nbIdRef.current);
      setKernel({ state: 'busy', id });
      const r = await kernels.execute(id, cell.source, { notebook: nbIdRef.current, cell: cell.id });
      const now = kernelRef.current;
      if (now.state === 'busy' && now.id === id) setKernel({ state: 'idle', id });
      setCell(cell.id, c => ({
        ...c, outputs: r.outputs, executionCount: r.executionCount, status: r.status, ms: r.ms, ranAt: new Date().toISOString(),
        reads: r.reads, kept: r.kept && Object.keys(r.kept).length ? r.kept : undefined, writes: r.writes,
      }));
      if (r.writes.length || Object.keys(r.reads).length) void refreshCatalog();
      // Pins of this cell on the Dashboard take the new result.
      if (r.status === 'ok') {
        const ran = { ...cell, outputs: r.outputs, executionCount: r.executionCount, reads: r.reads, kept: r.kept, ranAt: new Date().toISOString() };
        const res = jupyterPinResult(ran, langRef.current, nbNameRef.current);
        void updateNotebookPins(nbIdRef.current, cell.id, res, pinHeadlineFor(res)).catch(() => undefined);
      }
      return r.status === 'ok';
    } catch (err) {
      const e = err as KernelApiError;
      if (e.code === 'not_found' && !retried) {
        // The kernel stopped (idle, or the server restarted): start a fresh one and run again.
        setKernel({ state: 'none' });
        forgetKernel(nbIdRef.current);
        setNotice('The previous kernel had stopped, so a new one started. Variables from earlier cells are gone: run them again if this cell needs them.');
        return runCell(cell, true);
      }
      if (e.code !== 'kernels_not_configured' && e.code !== 'too_many_kernels' && e.code !== 'busy') {
        setCell(cell.id, c => ({ ...c, status: 'error', outputs: [{ output_type: 'error', ename: 'Kernel', evalue: e.message, traceback: [] }] }));
      }
      return false;
    } finally {
      setRunning(null);
    }
  };

  /** Runs cells in order; true when every one ran without an error. */
  const runMany = async (cells: JupyterCell[]): Promise<boolean> => {
    stopAll.current = false;
    const todo = cells.filter(c => c.kind === 'code' && (!c.author || c.author.approved));
    setQueue(todo.map(c => c.id));
    let all = true;
    for (const c of todo) {
      if (stopAll.current) { all = false; break; }
      const ok = await runCell(c);
      setQueue(q => q.filter(x => x !== c.id));
      if (!ok) { all = false; break; } // as in Jupyter: stop at the first error
    }
    setQueue([]);
    return all;
  };

  /** Opens a stored notebook and runs it top to bottom (Lineage's "Update all downstream"). */
  const runNotebook = async (id: string): Promise<boolean> => runMany(await openNotebook(id));

  /** "Open this notebook" from elsewhere (Lineage, the studio): open it, then run it or show the cell. */
  const handleOpenRequest = async (): Promise<boolean> => {
    const req = takeOpenRequest('jupyter');
    if (!req) return false;
    const cells = await openNotebook(req.id);
    if (req.runAll) void runMany(cells);
    else if (req.cell) setTimeout(() => document.getElementById(`code-${req.cell}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 300);
    return true;
  };
  useEffect(() => {
    const on = () => { void handleOpenRequest(); };
    window.addEventListener(OPEN_NOTEBOOK_EVENT, on);
    return () => window.removeEventListener(OPEN_NOTEBOOK_EVENT, on);
  });

  // Open the latest notebook (or the one asked for), or start one.
  useEffect(() => {
    (async () => {
      try {
        const list = (await engine.notebooks.list()).filter(n => n.language === 'python' || n.language === 'r');
        setNotebooks(list);
        if (await handleOpenRequest()) return;
        if (list[0]) { await openNotebook(list[0].id); return; }
      } catch { /* engine away: a local draft */ }
      setNb(untitled('python', activeCatalogName()));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- reactive cells: re-run the cells that use a table changed elsewhere ----
  const elsewhere = useMemo(() => changedElsewhere(nb.cells, heads), [nb.cells, heads]);
  const affected = useMemo(() => dependentCells(nb.cells, elsewhere.map(e => e.name), nb.language), [nb.cells, elsewhere, nb.language]);
  const rerunAffected = async () => {
    const k = kernelRef.current;
    if (k.state === 'idle' || k.state === 'busy') return runMany(affected);
    // A new kernel has none of the earlier variables: run from the top to the last affected cell.
    const last = nb.cells.findIndex(c => c.id === affected[affected.length - 1]?.id);
    return runMany(nb.cells.slice(0, last + 1));
  };
  const autoRuns = useRef<{ at: number[]; tried: Set<string> }>({ at: [], tried: new Set() });
  useEffect(() => {
    if (!nb.reactive || !elsewhere.length || !affected.length || running !== null || queue.length || kernel.state === 'unavailable' || kernel.state === 'starting') return;
    const key = `${nb.id}:${elsewhere.map(e => `${e.name}@${e.to}`).join(',')}`;
    if (autoRuns.current.tried.has(key)) return;            // tried once for this change: never loop on a failing cell
    const t = setTimeout(() => {
      const now = Date.now();
      autoRuns.current.at = autoRuns.current.at.filter(x => now - x < 60_000);
      if (autoRuns.current.at.length >= 3) {
        setNotice('Automatic re-runs paused: the tables kept changing (three times in a minute). Use “Re-run them” when ready.');
        return;
      }
      autoRuns.current.at.push(now);
      autoRuns.current.tried.add(key);
      void rerunAffected();
    }, 800);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nb.reactive, nb.id, elsewhere, affected, running, queue.length, kernel.state]);

  const interrupt = async () => {
    stopAll.current = true;
    const cur = kernelRef.current;
    if (cur.state === 'busy' || cur.state === 'idle') await kernels.interrupt(cur.id).catch(() => undefined);
  };

  const restart = async () => {
    const cur = kernelRef.current;
    if (cur.state !== 'busy' && cur.state !== 'idle') return;
    stopAll.current = true;
    setKernel({ state: 'starting' });
    try {
      const s = await kernels.restart(cur.id);
      setKernel({ state: 'idle', id: s.id });
      setNotice('Kernel restarted: every variable was cleared.');
    } catch (err) {
      setKernel({ state: 'none' });
      setNotice((err as Error).message);
    }
  };

  /** A notebook has one language, as in Jupyter. Switching an empty one changes it; a notebook
   * with work in it stays as it is (saved), and a new one opens in the other language. */
  const switchLanguage = async (language: KernelLanguage) => {
    if (language === nb.language) return;
    const empty = nb.cells.every(c => !c.outputs?.length) && nb.cells.filter(c => c.source.trim()).length <= 1;
    if (!empty) {
      await newNotebook(language);
      setNotice(`Opened a new ${KERNELS[language].label} notebook. “${nb.name}” stays in ${KERNELS[nb.language].label}; open it again from the list.`);
      return;
    }
    await stopKernel();
    forgetKernel(nb.id);
    change(() => starterCells(language, activeCatalogName()), { language });
  };

  // ---- the agents: write or fix a cell (they write code; numbers come from running it) ----
  const assistant = async (payload: Record<string, unknown>) => {
    await Promise.all((catalog ?? []).map(d => loadColumns(d)));
    const tables = (catalog ?? []).map(d => ({ name: d.name, version: d.head, columns: columns[d.name] }));
    const context = nb.cells.filter(c => c.kind === 'code' && c.source.trim()).map(c => c.source);
    const res = await apiFetch('/api/code-assistant', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ language: nb.language, tables, context, ...payload }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.code) throw new Error(data.error || 'The agents couldn’t write code for that.');
    return { code: String(data.code).trim(), explanation: String(data.explanation ?? '') };
  };

  const submitAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ask.trim()) return;
    setAsking(true); setAskError(null);
    try {
      collab.setAgent('Data Scientist');
      const { code } = await assistant({ question: ask.trim() });
      change(cs => [...cs, { ...newJupyterCell('code', code), author: { agent: 'Data Scientist', approved: false } }]);
      setAsk('');
    } catch (err) {
      setAskError((err as Error).message);
    } finally { setAsking(false); collab.setAgent(null); }
  };

  // ---- Jupyter files in and out ----
  const download = () => {
    const blob = new Blob([JSON.stringify(toJupyterIpynb(nb.language, nb.cells, { reactive: nb.reactive }), null, 1)], { type: 'application/x-ipynb+json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${nb.name.replace(/[^\w .-]+/g, '').trim() || 'notebook'}.ipynb`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  const importFile = async (file: File) => {
    try {
      const doc = JSON.parse(await file.text());
      if (doc?.nbformat !== 4 || !Array.isArray(doc.cells)) throw new Error('That file isn’t a Jupyter notebook (nbformat 4).');
      await stopKernel();
      setNb({ id: null, name: file.name.replace(/\.ipynb$/i, '').slice(0, 120) || 'Imported notebook', revision: 0, language: languageOf(doc), cells: fromJupyterIpynb(doc) });
      dirty.current = true;
      setSave('unsaved');
    } catch (err) {
      setNotice((err as Error).message);
    }
  };

  const insertLoad = (name: string) => {
    const line = loadLine(nb.language, name);
    if (focused && nb.cells.some(c => c.id === focused && c.kind === 'code')) {
      setCell(focused, c => ({ ...c, source: c.source ? `${c.source.replace(/\s*$/, '')}\n${line}` : line }));
    } else {
      change(cs => [...cs, newJupyterCell('code', nb.language === 'python' && !cs.some(c => /import studio/.test(c.source)) ? `import studio\n${line}` : line)]);
    }
  };

  if (engineError && !catalog) {
    return (
      <div className="card p-8 text-center space-y-3">
        <Cpu className="w-8 h-8 mx-auto text-label-3" />
        <p className="text-label font-medium">The notebook needs the analysis engine.</p>
        <p className="text-sm text-label-2">{engineError}</p>
        <button type="button" className="btn btn-secondary" onClick={() => void refreshCatalog()}><RefreshCw className="w-4 h-4" /> Try again</button>
      </div>
    );
  }

  const busy = running !== null || queue.length > 0;
  const cellNo = (c: JupyterCell) => c.executionCount ?? nb.cells.indexOf(c) + 1;
  const live = kernel.state === 'idle' || kernel.state === 'busy';

  return (
    <div className="space-y-6">
      {/* Header, in the studio's step style, over the living colour band */}
      <div className="relative isolate flex flex-wrap items-end gap-4 pt-2">
        <PageBand tone="jupyter" />
        <div className="flex-1 min-w-[18rem] space-y-2">
          <p className="text-[13px] font-semibold tracking-[0.12em] text-label-2">JUPYTER NOTEBOOK</p>
          <label htmlFor="jnb-name" className="sr-only">Notebook name</label>
          <input id="jnb-name" data-agent="jupyter-name" value={nb.name} onChange={e => change(cs => cs, { name: e.target.value })}
            className="w-full bg-transparent font-display font-semibold text-[34px] sm:text-[44px] leading-tight tracking-tight text-label outline-none focus:bg-fill rounded-xl px-1 -mx-1" />
          <p className="text-label-2 text-[17px] leading-relaxed max-w-3xl">
            {k.label} on every table in this project. <code className="font-mono text-[15px]">{nb.language === 'python' ? 'studio.table("…")' : 'studio::table("…")'}</code> reads the latest version; what you save appears in the studio at once.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center gap-1.5 h-[30px] px-3 rounded-full text-[13px] font-medium ${save === 'conflict' || save === 'error' ? 'bg-orange/10 text-orange' : 'bg-blue/10 text-blue'}`}>
            <RefreshCw className="w-3.5 h-3.5" />
            {save === 'saving' ? 'Saving…' : save === 'unsaved' ? 'Unsaved' : save === 'conflict' ? 'Changed elsewhere' : save === 'error' ? 'Not saved' : 'In sync'}
          </span>
          <PeerChips peers={collab.peers} />
          <KernelPill kernel={kernel} label={k.display_name} />
          <div className="segmented" role="group" aria-label="Language">
            {(['python', 'r'] as const).map(l => (
              <button key={l} type="button" aria-pressed={nb.language === l} data-agent={`jupyter-language-${l}`}
                onClick={() => void switchLanguage(l)}>{KERNELS[l].label}</button>
            ))}
          </div>
          <label className="sr-only" htmlFor="jnb-pick">Open a notebook</label>
          <select id="jnb-pick" data-agent="jupyter-open" className="h-[30px] rounded-full bg-fill px-3 text-[13px] font-medium text-label max-w-[14rem]"
            value={nb.id ?? ''} onChange={e => {
              const v = e.target.value;
              if (v === '__new_python' || v === '__new_r') void newNotebook(v === '__new_r' ? 'r' : 'python');
              else if (v) void openNotebook(v);
            }}>
            {!nb.id && <option value="">{nb.name}</option>}
            {notebooks.map(n => <option key={n.id} value={n.id}>{n.name} · {n.language === 'r' ? 'R' : 'Python'}</option>)}
            <option value="__new_python">New Python notebook</option>
            <option value="__new_r">New R notebook</option>
          </select>
          <input ref={fileInput} type="file" accept=".ipynb,application/x-ipynb+json,application/json" className="hidden"
            onChange={e => { const f = e.target.files?.[0]; if (f) void importFile(f); e.target.value = ''; }} />
          <button type="button" className="btn btn-icon w-[30px] h-[30px]" aria-label="Open a .ipynb file" title="Open a .ipynb file" onClick={() => fileInput.current?.click()}><FileUp className="w-4 h-4" /></button>
          <button type="button" className="btn btn-icon w-[30px] h-[30px]" aria-label="Download as .ipynb" title="Download as .ipynb" data-agent="jupyter-download" onClick={download}><Download className="w-4 h-4" /></button>
          <GitHubMenu agent="jupyter"
            open={{ title: 'Open a notebook from GitHub', accept: /\.ipynb$/i, onPick: f => importFile(f) }}
            save={{ title: 'Save the notebook to GitHub', defaultPath: `notebooks/${slug(nb.name, 'notebook')}.ipynb`, defaultMessage: `Save notebook “${nb.name}”`,
              build: path => [{ path: /\.ipynb$/i.test(path) ? path : `${path}.ipynb`, content: `${JSON.stringify(toJupyterIpynb(nb.language, nb.cells, { reactive: nb.reactive }), null, 1)}\n` }] }} />
          {confirmDelete
            ? <span className="inline-flex items-center gap-1.5">
                <button type="button" className="btn btn-sm bg-red text-white" onClick={() => void deleteNotebook()}>Delete notebook</button>
                <button type="button" className="btn btn-sm btn-secondary" onClick={() => setConfirmDelete(false)}>Cancel</button>
              </span>
            : <button type="button" className="btn btn-icon w-[30px] h-[30px]" aria-label="Delete this notebook" onClick={() => setConfirmDelete(true)}><Trash2 className="w-4 h-4" /></button>}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-sm btn-secondary" data-agent="jupyter-add-code" onClick={() => change(cs => [...cs, newJupyterCell('code')])}><Plus className="w-3.5 h-3.5" /> Code</button>
        <button type="button" className="btn btn-sm btn-secondary" data-agent="jupyter-add-text" onClick={() => change(cs => [...cs, newJupyterCell('text')])}><Plus className="w-3.5 h-3.5" /> Text</button>
        <span className="flex-1" />
        {busy && <button type="button" className="btn btn-sm btn-secondary" data-agent="jupyter-interrupt" onClick={() => void interrupt()}><Square className="w-3.5 h-3.5 fill-current" /> Stop</button>}
        <button type="button" className="btn btn-sm btn-secondary" data-agent="jupyter-lineage" aria-pressed={showLineage} onClick={() => setShowLineage(v => !v)}><Workflow className="w-3.5 h-3.5" /> Lineage</button>
        <button type="button" className="btn btn-sm btn-secondary" data-agent="jupyter-restart" onClick={() => void restart()} disabled={!live}><RotateCcw className="w-3.5 h-3.5" /> Restart</button>
        <button type="button" className={PRIMARY} data-agent="jupyter-run-all" onClick={() => void runMany(nb.cells)} disabled={busy}><Play className="w-3.5 h-3.5 fill-current" /> Run all</button>
      </div>

      {kernel.state === 'unavailable' && (
        <div role="alert" className="rounded-2xl bg-orange/10 px-4 py-3 flex flex-wrap items-center gap-3 text-sm">
          <AlertTriangle className="w-4 h-4 text-orange shrink-0" />
          <span className="flex-1 min-w-[14rem] text-label">{kernel.message}</span>
          {kernel.code === 'too_many_kernels'
            ? <button type="button" className={PRIMARY} onClick={() => void stopOtherKernels()}>Stop the other kernels</button>
            : kernel.code !== 'kernels_not_configured' && <button type="button" className="btn btn-sm btn-secondary" onClick={() => setKernel({ state: 'none' })}>Try again</button>}
        </div>
      )}
      {notice && (
        <div role="status" className="rounded-2xl bg-blue/10 px-4 py-3 flex items-center gap-3 text-sm">
          <span className="flex-1 text-label">{notice}</span>
          <button type="button" className="btn btn-icon w-7 h-7" aria-label="Dismiss" onClick={() => setNotice(null)}><X className="w-4 h-4" /></button>
        </div>
      )}
      {save === 'conflict' && nb.id && (
        <div role="alert" className="rounded-2xl bg-orange/10 px-4 py-3 flex flex-wrap items-center gap-3 text-sm">
          <AlertTriangle className="w-4 h-4 text-orange" />
          <span className="flex-1 text-label">This notebook was saved somewhere else since you opened it. Reload to see that version; your unsaved changes here will be replaced.</span>
          <button type="button" className={PRIMARY} onClick={() => void openNotebook(nb.id!)}>Reload</button>
        </div>
      )}

      <div className="flex flex-wrap gap-6 items-start">
        <aside className="card p-5 flex-[1_1_260px] max-w-[300px] space-y-4" aria-label="Tables in this project">
          <p className="text-xs font-semibold tracking-[0.12em] text-label-2">TABLES</p>
          {!catalog && <p className="text-sm text-label-2 flex items-center gap-2"><Orb state="connecting" label="Loading" /> Loading…</p>}
          {catalog?.length === 0 && <p className="text-sm text-label-2">No tables yet. Import data in the studio, or save one from a cell with {nb.language === 'python' ? 'studio.save(df, "name")' : 'studio::save(df, "name")'}.</p>}
          <ul className="space-y-1">
            {catalog?.map(d => (
              <li key={d.name}>
                <button type="button" className="w-full flex items-center gap-2 rounded-xl px-2 py-2 text-left hover:bg-fill"
                  onClick={() => { setOpen(o => ({ ...o, [d.name]: !o[d.name] })); void loadColumns(d); }} aria-expanded={!!open[d.name]}>
                  {open[d.name] ? <ChevronDown className="w-4 h-4 text-label-3" /> : <ChevronRight className="w-4 h-4 text-label-3" />}
                  <TableIcon className="w-4 h-4 text-blue" />
                  <span className="flex-1 font-medium text-label truncate">{d.name}</span>
                  <span className="text-xs font-semibold text-blue">v{d.head}</span>
                </button>
                {open[d.name] && (
                  <div className="ml-8 mr-2 mb-2 space-y-2">
                    {d.current && <p className="text-xs text-label-2">{d.current.label} · {d.current.surface}{d.current.rows != null ? ` · ${d.current.rows.toLocaleString()} rows` : ''}</p>}
                    <ul className="space-y-1 font-mono text-[12px] text-label">
                      {(columns[d.name] ?? []).map(c => <li key={c} className="truncate">{c}</li>)}
                    </ul>
                    <span className="flex gap-2">
                      <button type="button" className="btn btn-sm btn-secondary" data-agent="jupyter-insert-table" onClick={() => insertLoad(d.name)}>Insert</button>
                      <button type="button" className="btn btn-sm btn-secondary" data-agent="jupyter-table-history" onClick={() => setChanges({ name: d.name, from: null, cell: null })}>History</button>
                      <a className="btn btn-sm btn-secondary" href={engine.catalog.downloadUrl(d.name, { format: 'csv' })} download={`${d.name}.csv`}>
                        <Download className="w-3.5 h-3.5" /> CSV
                      </a>
                    </span>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {dataset && !catalog?.some(d => d.name === activeCatalogName()) && (
            <p className="text-xs text-label-2">The studio’s current data appears here once it has been saved to the project.</p>
          )}
        </aside>

        <div className="flex-[999_1_560px] min-w-0 space-y-3.5">
          {showLineage && <LineagePanel origin={NB_ORIGIN} runNotebook={runNotebook} onClose={() => setShowLineage(false)} />}
          {elsewhere.length > 0 && affected.length > 0 && !busy && (
            <div role="status" className="rounded-2xl bg-orange/10 px-4 py-3 flex flex-wrap items-center gap-3 text-sm" data-agent="jupyter-reactive">
              <RefreshCw className="w-4 h-4 text-orange shrink-0" />
              <span className="flex-1 min-w-[16rem] text-label">
                {elsewhere.map(e => `${e.name} v${e.from} → v${e.to}`).join(', ')} changed elsewhere. {affected.length} cell{affected.length === 1 ? '' : 's'} use{affected.length === 1 ? 's' : ''} it, directly or through {affected.length === 1 ? 'its' : 'their'} variables: {affected.map(c => `[${cellNo(c)}]`).join(' ')}.
              </span>
              <button type="button" className={PRIMARY} data-agent="jupyter-rerun-affected" onClick={() => void rerunAffected()}>Re-run them</button>
              <label className="inline-flex items-center gap-1.5 text-[13px] text-label-2 cursor-pointer select-none">
                <input type="checkbox" className="accent-[var(--blue)]" checked={!!nb.reactive} data-agent="jupyter-reactive-auto"
                  onChange={e => change(cs => cs, { reactive: e.target.checked })} /> Re-run automatically
              </label>
            </div>
          )}
          {changes && changes.cell === null && (
            <WhatChanged name={changes.name} from={changes.from} to={changes.to} language={nb.language}
              onInsert={code => { change(cs => [newJupyterCell('code', code), ...cs]); setChanges(null); }} onClose={() => setChanges(null)} />
          )}
          {nb.cells.map((cell, i) => <React.Fragment key={cell.id}>{cell.kind === 'text'
            ? <TextCell cell={cell} onChange={src => { setCell(cell.id, c => ({ ...c, source: src })); collab.sendEdit(cell.id, src); }}
                onDelete={() => change(cs => cs.filter(c => c.id !== cell.id))} onMove={by => change(cs => move(cs, i, by))} />
            : <CodeCell cell={cell} language={nb.language} heads={heads}
                running={running === cell.id} queued={queue.includes(cell.id) && running !== cell.id}
                onFocus={() => setFocused(cell.id)}
                onChange={src => { setCell(cell.id, c => ({ ...c, source: src })); collab.sendEdit(cell.id, src); }}
                peers={collab.inCell(cell.id)}
                onRun={() => void runMany([cell])}
                onApprove={() => { const approved = { ...cell, author: { ...cell.author!, approved: true } }; setCell(cell.id, () => approved); void runMany([approved]); }}
                onDelete={() => change(cs => cs.filter(c => c.id !== cell.id))} onMove={by => change(cs => move(cs, i, by))}
                onFix={() => assistant({ fix: { code: cell.source, error: errorText(cell) } })}
                onApplyFix={code => { const next = { ...cell, source: code }; setCell(cell.id, () => next); void runMany([next]); }}
                onWhatChanged={st => setChanges({ name: st.name, from: st.from, to: st.to, cell: cell.id })}
                onMerge={(table) => void runMany(cellsToReplay(nb.cells, cell.id, table))}
                pin={cell.status === 'ok' && cell.outputs?.length ? (() => {
                  const res = jupyterPinResult(cell, nb.language, nb.name);
                  return res.outputs.length ? { title: pinTitle(cell.source, nb.name, cell.executionCount ?? null), headline: pinHeadlineFor(res),
                    view: { kind: 'notebook' as const, notebookId: nb.id, cellId: cell.id, language: nb.language }, capability: 'notebook.cell', params: {}, result: res } : null;
                })() : null}
                replayFrom={(table) => { const r = cellsToReplay(nb.cells, cell.id, table)[0]; return r ? r.executionCount ?? nb.cells.indexOf(r) + 1 : null; }} />}
            {changes?.cell === cell.id && (
              <WhatChanged name={changes.name} from={changes.from} to={changes.to} language={nb.language}
                onInsert={code => { change(cs => { const j = cs.findIndex(c => c.id === cell.id); const out = cs.slice(); out.splice(j + 1, 0, newJupyterCell('code', code)); return out; }); setChanges(null); }}
                onClose={() => setChanges(null)} />
            )}
          </React.Fragment>)}

          {nb.cells.length === 0 && <p className="text-label-2 text-sm text-center py-6">Add a code or text cell to begin.</p>}

          <form onSubmit={submitAsk} className="card rounded-full flex items-center gap-2.5 py-2 pr-2 pl-5">
            <label htmlFor="jnb-ask" className="sr-only">Ask the agents</label>
            <input id="jnb-ask" data-agent="jupyter-ask" value={ask} onChange={e => setAsk(e.target.value)}
              placeholder={`Ask the agents to write ${k.label} code, for example: a histogram of amount by region`}
              className="flex-1 min-w-0 bg-transparent outline-none text-[15px] text-label placeholder:text-label-3" />
            <button type="submit" className={`${PRIMARY} w-9 h-9 !p-0 !min-h-0`} disabled={asking || !ask.trim()} aria-label="Send" aria-busy={asking}>
              {asking ? <Orb state="working" onAccent label="Writing" /> : <Send className="w-4 h-4" />}
            </button>
          </form>
          {askError && <p className="text-sm text-red px-2">{askError}</p>}
        </div>
      </div>
    </div>
  );
}

function KernelPill({ kernel, label }: { kernel: KernelState; label: string }) {
  const [text, dot] = kernel.state === 'busy' ? ['Busy', 'bg-orange']
    : kernel.state === 'idle' ? ['Idle', 'bg-green']
    : kernel.state === 'starting' ? ['Starting…', 'bg-blue']
    : kernel.state === 'unavailable' ? ['Unavailable', 'bg-red']
    : ['Starts when you run', 'bg-label-3'];
  return (
    <span className="inline-flex items-center gap-2 h-[30px] px-3 rounded-full bg-fill text-[13px] font-medium text-label" data-agent="jupyter-kernel" aria-live="polite">
      <Cpu className="w-3.5 h-3.5" /> {label}
      <span className="inline-flex items-center gap-1.5 text-label-2"><span className={`w-1.5 h-1.5 rounded-full ${dot}`} />{text}</span>
    </span>
  );
}

function move(cells: JupyterCell[], i: number, by: -1 | 1): JupyterCell[] {
  const j = i + by;
  if (j < 0 || j >= cells.length) return cells;
  const out = cells.slice();
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

function CellMenu({ onMove, onDelete }: { onMove: (by: -1 | 1) => void; onDelete: () => void }) {
  return (
    <span className="flex">
      <button type="button" className="btn btn-icon w-8 h-8" aria-label="Move up" onClick={() => onMove(-1)}><ArrowUp className="w-4 h-4" /></button>
      <button type="button" className="btn btn-icon w-8 h-8" aria-label="Move down" onClick={() => onMove(1)}><ArrowDown className="w-4 h-4" /></button>
      <button type="button" className="btn btn-icon w-8 h-8" aria-label="Delete cell" onClick={onDelete}><Trash2 className="w-4 h-4" /></button>
    </span>
  );
}

function CodeCell({ cell, language, heads, running, queued, onFocus, onChange, onRun, onApprove, onDelete, onMove, onFix, onApplyFix, onWhatChanged, onMerge, replayFrom, pin, peers }: {
  key?: React.Key; cell: JupyterCell; language: KernelLanguage; heads: Record<string, number>; running: boolean; queued: boolean;
  onFocus: () => void; onChange: (s: string) => void; onRun: () => void; onApprove: () => void;
  onDelete: () => void; onMove: (by: -1 | 1) => void;
  onFix: () => Promise<{ code: string; explanation: string }>; onApplyFix: (code: string) => void;
  onWhatChanged: (s: Staleness) => void;
  onMerge: (table: string) => void; replayFrom: (table: string) => number | null;
  /** The cell's result, ready to pin to the Dashboard (null when there's nothing to pin). */
  pin: PinInput | null;
  /** Others (people or agents) in this cell now. */
  peers: Peer[];
}) {
  const stale = staleCell(cell, heads);
  const pending = cell.author && !cell.author.approved;
  const [fix, setFix] = useState<{ code: string; explanation: string } | null>(null);
  const [fixing, setFixing] = useState(false);
  const [fixError, setFixError] = useState<string | null>(null);
  const [fixes, setFixes] = useState(0);
  const failed = !running && (cell.status === 'error' || cell.status === 'timeout');
  const reads = Object.entries(cell.reads ?? {});

  const askFix = async () => {
    setFixing(true); setFixError(null);
    try { setFix(await onFix()); setFixes(n => n + 1); } catch (err) { setFixError((err as Error).message); } finally { setFixing(false); }
  };

  return (
    <section className={`card !rounded-[18px] overflow-hidden relative ${pending ? 'ring-[1.5px] ring-purple/40' : ''}`} aria-label={`${KERNELS[language].label} cell`}
      style={peers.length ? { boxShadow: `0 0 0 1.5px ${peerColor(peers[0].tab)}` } : undefined}>
      {peers.length > 0 && <PeerTag peers={peers} />}
      {stale.length > 0 && !running && (
        <div className="flex flex-wrap items-center gap-2.5 px-4 py-3 bg-orange/10 text-sm">
          <AlertTriangle className="w-4 h-4 text-orange shrink-0" />
          <span className="flex-1 min-w-[14rem] text-label">
            {stale.map(s => <React.Fragment key={s.name}><b>{s.name}</b> changed since this cell ran: v{s.from} → v{s.to}. </React.Fragment>)}
          </span>
          <button type="button" className={PRIMARY} onClick={onRun}>Re-run on the latest</button>
          {stale.map(st => (
            <button key={st.name} type="button" className="btn btn-sm btn-secondary" data-agent="jupyter-what-changed" onClick={() => onWhatChanged(st)}>
              What changed{stale.length > 1 ? ` in ${st.name}` : ''}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2.5 px-4 py-2.5 border-b border-separator text-[13px] text-label-2">
        <span className="font-mono text-xs text-label-3 w-9">[{running ? '*' : cell.executionCount ?? ' '}]</span>
        <span className={`inline-flex items-center h-[22px] px-2.5 rounded-full text-xs font-semibold ${language === 'python' ? 'bg-blue/10 text-blue' : 'bg-teal/10 text-teal'}`}>{KERNELS[language].label}</span>
        {pending && <span className="text-purple font-medium">Written by the {cell.author!.agent}</span>}
        {!pending && running && <span className="inline-flex items-center gap-1.5"><Orb state="working" label="Running" /> Running…</span>}
        {!pending && queued && <span>Waiting…</span>}
        {!pending && !running && !queued && cell.status === 'ok' && (
          <span className="inline-flex items-center gap-1 text-green">
            <Check className="w-3.5 h-3.5" /> {fmtMs(cell.ms)}
            {reads.length > 0 && <> · used {reads.map(([n, v]) => `${n} v${v}`).join(', ')}</>}
            {Object.keys(cell.kept ?? {}).length > 0 && <> · kept {Object.entries(cell.kept!).map(([n, v]) => `${n} v${v}`).join(', ')}</>}
            {cell.writes?.length ? <> · saved {cell.writes.map(w => `${w.name} v${w.version}`).join(', ')}</> : null}
          </span>
        )}
        {failed && <span className="text-red">{cell.status === 'timeout' ? 'Stopped at the time limit' : 'Error'}</span>}
        <span className="ml-auto flex items-center">
          {pending
            ? <button type="button" className={PRIMARY} data-agent="jupyter-approve" onClick={onApprove}>Approve and run</button>
            : <button type="button" className="btn btn-icon w-8 h-8" aria-label="Run cell" data-agent="jupyter-run-cell" onClick={onRun} disabled={running || queued}><Play className="w-4 h-4 fill-current" /></button>}
          <CellMenu onMove={onMove} onDelete={onDelete} />
        </span>
      </div>
      <label className="sr-only" htmlFor={`code-${cell.id}`}>Code</label>
      <textarea id={`code-${cell.id}`} value={cell.source} onChange={e => onChange(e.target.value)} onFocus={onFocus} spellCheck={false}
        onKeyDown={e => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey || e.shiftKey)) { e.preventDefault(); if (!pending) onRun(); }
          if (e.key === 'Tab' && !e.shiftKey) {
            e.preventDefault();
            const t = e.currentTarget, s = t.selectionStart;
            onChange(`${cell.source.slice(0, s)}    ${cell.source.slice(t.selectionEnd)}`);
            requestAnimationFrame(() => { t.selectionStart = t.selectionEnd = s + 4; });
          }
        }}
        placeholder={language === 'python' ? 'df = studio.table("sales")' : 'df <- studio::table("sales")'}
        rows={Math.max(2, cell.source.split('\n').length)}
        className="block w-full resize-y bg-transparent px-[18px] py-4 font-mono text-[13px] leading-[1.65] text-label outline-none" />

      {(cell.outputs?.length ?? 0) > 0 && (
        <div className="px-[18px] pb-4 space-y-2.5" aria-label="Output">
          {cell.outputs!.map((o, i) => <Output key={i} output={o} />)}
          {pin && !running && <div className="flex justify-end"><PinButton pin={pin} agent="jupyter-pin" /></div>}
        </div>
      )}

      {failed && saveConflict(cell) && (() => {
        const c = saveConflict(cell)!;
        const from = replayFrom(c.name);
        return (
          <div className="mx-[18px] mb-3 rounded-[14px] bg-orange/10 px-3.5 py-3 flex flex-wrap items-center gap-3 text-sm">
            <span className="flex-1 min-w-[14rem] text-label">
              <b>{c.name}</b> was changed elsewhere (now version {c.now}) while this notebook worked on it. Merge by running your cells again on version {c.now}{from ? `, from cell [${from}]` : ''}: your change is made again on top of theirs.
            </span>
            <button type="button" className={PRIMARY} data-agent="jupyter-merge" onClick={() => onMerge(c.name)}>Re-run on version {c.now}</button>
          </div>
        );
      })()}
      {failed && (
        <div className="mx-[18px] mb-4 space-y-2.5">
          {!fix && fixes < MAX_FIXES && !saveConflict(cell) && (
            <button type="button" className="btn btn-sm btn-secondary" onClick={askFix} disabled={fixing} aria-busy={fixing} data-agent="jupyter-fix">
              {fixing ? <><Orb state="working" label="Fixing" /> Looking…</> : <><Wand2 className="w-3.5 h-3.5" /> Fix it</>}
            </button>
          )}
          {fixes >= MAX_FIXES && !fix && <p className="text-xs text-label-2">Three fixes didn’t solve it, so the next step is yours.</p>}
          {fixError && <p className="text-xs text-red">{fixError}</p>}
          {fix && (
            <div className="rounded-[18px] bg-well p-3.5 space-y-2.5">
              {fix.explanation && <p className="text-sm text-label">{fix.explanation}</p>}
              <div className="rounded-xl overflow-hidden bg-raised font-mono text-[12.5px]">
                <pre className="px-3 py-1.5 bg-red/[0.07] text-red whitespace-pre-wrap">{cell.source.split('\n').map(l => `− ${l}`).join('\n')}</pre>
                <pre className="px-3 py-1.5 bg-green/[0.09] text-green whitespace-pre-wrap">{fix.code.split('\n').map(l => `+ ${l}`).join('\n')}</pre>
              </div>
              <div className="flex gap-2">
                <button type="button" className={PRIMARY} onClick={() => { onApplyFix(fix.code); setFix(null); }}>Apply and run</button>
                <button type="button" className="btn btn-sm btn-secondary" onClick={() => setFix(null)}>Dismiss</button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** One kernel output: text, a picture, a table (HTML, in a sandbox) or an error. */
function Output({ output: o }: { key?: React.Key; output: JupyterOutput }) {
  if (o.output_type === 'stream') {
    return <pre className={`whitespace-pre-wrap font-mono text-[12.5px] leading-relaxed ${o.name === 'stderr' ? 'text-orange' : 'text-label'}`}>{stripAnsi(o.text)}</pre>;
  }
  if (o.output_type === 'error') {
    return (
      <div className="rounded-[14px] bg-red/[0.06] p-3 space-y-1">
        <p className="text-sm font-medium text-red">{o.ename}{o.evalue ? `: ${o.evalue}` : ''}</p>
        {o.traceback.length > 0 && <pre className="whitespace-pre-wrap font-mono text-[12px] leading-relaxed text-label-2 max-h-72 overflow-auto">{stripAnsi(o.traceback.join('\n'))}</pre>}
      </div>
    );
  }
  const d = o.data;
  if (d['image/png']) return <img alt="Cell output" className="max-w-full rounded-xl bg-white" src={`data:image/png;base64,${d['image/png']}`} />;
  if (d['image/jpeg']) return <img alt="Cell output" className="max-w-full rounded-xl" src={`data:image/jpeg;base64,${d['image/jpeg']}`} />;
  if (d['text/html']) return <HtmlOutput html={d['text/html']} />;
  if (d['text/plain'] !== undefined) return <pre className="whitespace-pre-wrap font-mono text-[12.5px] leading-relaxed text-label">{stripAnsi(d['text/plain'])}</pre>;
  return null;
}

/**
 * HTML from a cell (a pandas or R table, a chart) in a sandboxed frame: it can't reach the
 * studio, its cookies or its data. It reports its height so the frame fits its content.
 */
function HtmlOutput({ html }: { html: string }) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(80);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source === ref.current?.contentWindow && typeof e.data?.studioHeight === 'number') setHeight(Math.min(Math.max(e.data.studioHeight, 40), 1200));
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);
  const doc = `<!doctype html><html><head><meta charset="utf-8"><style>
    body{margin:0;font:13px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#1d1d1f;background:transparent}
    table{border-collapse:collapse;border:0;font-variant-numeric:tabular-nums}th,td{padding:6px 12px;text-align:right;border:0;border-bottom:1px solid #e5e5ea;white-space:nowrap}
    th{font-weight:600;color:#6e6e73}thead th{border-bottom:1px solid #d2d2d7}
    @media (prefers-color-scheme: dark){body{color:#f5f5f7}th{color:#a1a1a6}th,td{border-color:#38383a}}
  </style></head><body>${html}<script>
    const post=()=>parent.postMessage({studioHeight:document.documentElement.scrollHeight},'*');
    new ResizeObserver(post).observe(document.body);post();
  </script></body></html>`;
  return <iframe ref={ref} title="Cell output" sandbox="allow-scripts" srcDoc={doc} className="w-full border-0 bg-transparent" style={{ height }} />;
}

function TextCell({ cell, onChange, onDelete, onMove }: { key?: React.Key; cell: JupyterCell; onChange: (s: string) => void; onDelete: () => void; onMove: (by: -1 | 1) => void }) {
  const [editing, setEditing] = useState(!cell.source);
  return (
    <section className="group relative rounded-[18px] px-1" aria-label="Text cell">
      <span className="absolute right-0 -top-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity"><CellMenu onMove={onMove} onDelete={onDelete} /></span>
      {editing
        ? <textarea autoFocus value={cell.source} onChange={e => onChange(e.target.value)} onBlur={() => cell.source && setEditing(false)}
            rows={Math.max(2, cell.source.split('\n').length)} placeholder="# A heading, or notes about the analysis"
            aria-label="Text" className="w-full card !rounded-[18px] px-4 py-3 text-[15px] leading-relaxed text-label outline-none resize-y" />
        : <button type="button" className="w-full text-left space-y-1.5" onClick={() => setEditing(true)} aria-label="Edit text">{renderText(cell.source)}</button>}
    </section>
  );
}

/** A small, safe subset of Markdown: headings, bold, inline code and paragraphs. */
function renderText(src: string) {
  return src.split(/\n{2,}/).map((block, i) => {
    const h = block.match(/^(#{1,3})\s+(.*)$/);
    const inline = (t: string) => t.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((part, j) => part.startsWith('**') && part.endsWith('**')
      ? <b key={j}>{part.slice(2, -2)}</b>
      : part.startsWith('`') && part.endsWith('`') && part.length > 1 ? <code key={j} className="font-mono text-[0.9em] bg-fill rounded px-1">{part.slice(1, -1)}</code>
      : <React.Fragment key={j}>{part}</React.Fragment>);
    if (h) {
      const size = h[1].length === 1 ? 'text-[26px]' : h[1].length === 2 ? 'text-[21px]' : 'text-[17px]';
      return <p key={i} className={`font-display font-semibold ${size} text-label`}>{inline(h[2])}</p>;
    }
    return <p key={i} className="text-[15px] leading-relaxed text-label-2 whitespace-pre-wrap">{inline(block)}</p>;
  });
}

function fmtMs(ms?: number) {
  if (ms == null) return 'Done';
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`;
}
