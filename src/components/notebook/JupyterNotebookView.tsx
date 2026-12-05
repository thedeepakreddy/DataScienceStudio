/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import GitHubMenu from '../github/GitHubMenu';
import { slug } from '../../github/client';
import {
  AlertTriangle, ArrowDown, ArrowUp, ChevronDown, ChevronRight, Cpu, Download, FileUp, Keyboard, LayoutTemplate, PanelLeft, Play, Plus, RefreshCw,
  RotateCcw, Send, Square, Table as TableIcon, Trash2, Type, Workflow, Wrench, X, Code2, Variable, Save, Pencil,
  Copy, CopyPlus, Scissors, ClipboardPaste, Eraser, Undo2, MoreHorizontal, FileCode,
} from 'lucide-react';
import type { Dataset } from '../../types';
import { EngineApiError, engine, type CatalogDataset, type StoredNotebookMeta } from '../../engine/client';
import { ORIGIN, activeCatalogName } from '../../engine/catalogSync';
import { apiFetch } from '../../utils/api';
import {
  KERNELS, cellsToReplay, errorText, fromJupyterIpynb, reactiveOf, saveConflict, languageOf, loadLine, newJupyterCell, staleCell, starterCells, toJupyterIpynb,
  type JupyterCell, type KernelLanguage, type Staleness,
} from '../../notebook/jupyter';
import { KernelApiError, kernels, type FramePage, type KernelVariable } from '../../notebook/kernelClient';
import CodeEditor, { focusEditor, insertAtCursor, type EditorKernel } from './CodeEditor';
import CellOutputs, { RunFacts, fmtMs, type OutputContext } from './CellOutput';
import DataTable from './DataTable';
import NotebookSide, { type RunRecord, type SideTab } from './NotebookSide';
import CommandPalette, { ShortcutList, type Command } from './CommandPalette';
import TemplateGallery from './TemplateGallery';
import Sheet from '../dashboard/Sheet';
import { chartCode, diffVariables, editedSinceRun, errorLine, ranCell, withError, lastExpression, outline as outlineOf, shownVariable, stepTitle, type VariableChange } from '../../notebook/outputs';
import { Dock, Inserter, Node, StoryMap, type InsertKind, type MapStep, type NodeDrag, type NodeState } from './NotebookFlow';
import WhatChanged from './WhatChanged';
import LineagePanel from './LineagePanel';
import { OPEN_NOTEBOOK_EVENT, takeOpenRequest } from '../../notebook/navigation';
import { useLiveCatalog } from '../../notebook/useLiveCatalog';
import { changedElsewhere, dependentCells } from '../../notebook/reactive';
import { mergeCells } from '../../notebook/merge';
import { useCollab, type Peer, peerColor } from '../../notebook/useCollab';
import { PeerChips, PeerTag } from './Presence';
import { jupyterPinResult, outputPinTitle, pinHeadlineFor, pinnableOutputs, pinTitle } from '../../notebook/pins';
import PinButton, { type PinInput } from '../pins/PinButton';
import { updateNotebookPins } from '../../utils/workspaceStore';
import Orb, { Loading } from '../Orb';
import Markdown from './Markdown';
import { clearOutput, copyOf, duplicate, insertAfter, remove, restore, scriptFileName, toScript, toggleKind, type Removed } from '../../notebook/cellOps';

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
  // The notebook as a workspace: side panel, memory, runs, keyboard and menus.
  const [sideTab, setSideTab] = useState<SideTab>('outline');
  const [sideOpen, setSideOpen] = useState(true);
  const [variables, setVariables] = useState<KernelVariable[] | null>(null);
  const [varsNote, setVarsNote] = useState<string | null>(null);
  const [cellChanges, setCellChanges] = useState<Record<string, VariableChange[]>>({});
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [memoryMb, setMemoryMb] = useState<number | null>(null);
  const [memoryLimit, setMemoryLimit] = useState<number | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  /** ⌘K (every action), or the insert menu at a position (replacing an empty cell when it came from "/"). */
  const [palette, setPalette] = useState<null | { mode: 'all' } | { mode: 'insert'; at: number; replace?: string; tables?: boolean }>(null);
  const [codeShown, setCodeShown] = useState(true);
  // A step being pulled along the thread: where it was, and where it would land (insert before that index).
  const [dragging, setDragging] = useState<{ from: number; to: number } | null>(null);
  const flowRef = useRef<HTMLDivElement>(null);
  const dragScroll = useRef<{ y: number; timer: ReturnType<typeof setInterval> } | null>(null);
  useEffect(() => () => { if (dragScroll.current) clearInterval(dragScroll.current.timer); }, []);
  const [shortcuts, setShortcuts] = useState(false);
  const [templatesAt, setTemplatesAt] = useState<{ at: number; replace?: string } | null>(null);
  const [viewer, setViewer] = useState<{ name: string | null; page: FramePage } | null>(null);
  const varsRef = useRef<KernelVariable[] | null>(null);
  /** The kernel each cell last ran on: its table output pages from that kernel only. */
  const [ranOn, setRanOn] = useState<Record<string, string>>({});
  const rootRef = useRef<HTMLDivElement>(null);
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
    varsRef.current = null; setVariables(null); setMemoryMb(null); setCellChanges({});
  };

  const ensureKernel = async (language: KernelLanguage, notebookId: string | null): Promise<string> => {
    const cur = kernelRef.current;
    if (cur.state === 'idle' || cur.state === 'busy') return cur.id;
    setKernel({ state: 'starting' });
    try {
      const s = await kernels.start(language);
      varsRef.current = []; setVariables([]); setCellChanges({});   // a new kernel holds nothing yet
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
      if (alive) { setKernel({ state: alive.status, id: alive.id }); setMemoryMb(alive.memoryMb ?? null); void refreshVariables(alive.id, language); }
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

  // ---- cell actions: duplicate, copy, cut, paste, delete (with undo), clear output, code ↔ text ----
  const [trash, setTrash] = useState<Removed[]>([]);
  /** Cells that couldn't start (too many kernels, kernel busy, kernels not set up), and why. */
  const [notRun, setNotRun] = useState<Record<string, string>>({});
  const [clip, setClip] = useState<JupyterCell | null>(null);
  const [undoShown, setUndoShown] = useState(false);
  const deleteCell = (id: string) => {
    const { removed } = remove(cellsRef.current, id);
    if (!removed) return;
    change(cs => remove(cs, id).cells);
    setTrash(t => [...t, removed].slice(-20));
    setUndoShown(true);
    if (selectedRef.current === id) setSelected(null);
  };
  const undoDelete = () => {
    const last = trash[trash.length - 1];
    if (!last) return;
    change(cs => restore(cs, last));
    setTrash(t => t.slice(0, -1));
    setSelected(last.cell.id);
    if (trash.length <= 1) setUndoShown(false);
  };
  const copyCell = (id: string) => { const c = cellsRef.current.find(x => x.id === id); if (c) { setClip(c); setNotice('Cell copied. Press V (or use ⋯ → Paste below) to paste it.'); } };
  const cutCell = (id: string) => { const c = cellsRef.current.find(x => x.id === id); if (c) { setClip(c); deleteCell(id); } };
  const pasteBelow = (id: string | null) => { if (!clip) return; const add = copyOf(clip); change(cs => insertAfter(cs, id, [add])); setSelected(add.id); };
  const duplicateCell = (id: string) => change(cs => duplicate(cs, id));
  const clearCellOutput = (id: string) => setCell(id, clearOutput);
  const toggleCellKind = (id: string) => setCell(id, toggleKind);
  /** The ⋯ menu of a cell. */
  const moreFor = (cell: JupyterCell): MoreAction[] => [
    { label: 'Duplicate', icon: CopyPlus, agent: 'jupyter-cell-duplicate', run: () => duplicateCell(cell.id) },
    { label: 'Copy', keys: 'C', icon: Copy, agent: 'jupyter-cell-copy', run: () => copyCell(cell.id) },
    { label: 'Cut', keys: 'X', icon: Scissors, agent: 'jupyter-cell-cut', run: () => cutCell(cell.id) },
    ...(clip ? [{ label: 'Paste below', keys: 'V', icon: ClipboardPaste, agent: 'jupyter-cell-paste', run: () => pasteBelow(cell.id) }] : []),
    ...(cell.kind === 'code' && (cell.outputs?.length || cell.status) ? [{ label: 'Clear output', icon: Eraser, agent: 'jupyter-cell-clear', run: () => clearCellOutput(cell.id) }] : []),
    { label: cell.kind === 'code' ? 'Turn into text' : 'Turn into code', keys: cell.kind === 'code' ? 'M' : 'Y', icon: cell.kind === 'code' ? Type : Code2, agent: 'jupyter-cell-kind', run: () => toggleCellKind(cell.id) },
  ];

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
    setNotRun(m => { if (!(cell.id in m)) return m; const { [cell.id]: _drop, ...rest } = m; return rest; });
    setRunning(cell.id);
    setNotice(null);
    try {
      const id = await ensureKernel(langRef.current, nbIdRef.current);
      setKernel({ state: 'busy', id });
      setStartedAt(Date.now());
      const r = await kernels.execute(id, cell.source, { notebook: nbIdRef.current, cell: cell.id });
      setRanOn(m => ({ ...m, [cell.id]: id }));
      setRuns(list => [...list, { cellId: cell.id, no: r.executionCount ?? '?', ms: r.ms, status: r.status, at: Date.now() }].slice(-200));
      const now = kernelRef.current;
      if (now.state === 'busy' && now.id === id) setKernel({ state: 'idle', id });
      // A failed run always shows why: a timeout or a stopped kernel reports its error outside the outputs.
      const result = ranCell(r, cell.source);
      const { outputs } = result;
      setCell(cell.id, c => ({ ...c, ...result }));
      if (r.writes.length || Object.keys(r.reads).length) void refreshCatalog();
      await afterRun(id, cell.id);
      // Pins of this cell on the Dashboard take the new result.
      if (r.status === 'ok') {
        const ran = { ...cell, outputs, executionCount: r.executionCount, reads: r.reads, kept: r.kept, ranAt: new Date().toISOString() };
        const res = jupyterPinResult(ran, langRef.current, nbNameRef.current);
        void updateNotebookPins(nbIdRef.current, cell.id, res, pinHeadlineFor(res), i => {
          const one = jupyterPinResult(ran, langRef.current, nbNameRef.current, i);
          return one.outputs.length ? { result: one, headline: pinHeadlineFor(one) } : null;
        }).catch(() => undefined);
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
      } else {
        // It never ran: say so on the cell, so an older result isn't taken for this code's.
        setNotRun(m => ({ ...m, [cell.id]: e.code === 'too_many_kernels' ? 'too many kernels are running (see above)' : e.code === 'busy' ? 'the kernel is busy' : 'notebook kernels aren’t set up on this server' }));
      }
      return false;
    } finally {
      setRunning(null);
      setStartedAt(null);
    }
  };

  /** After a run: the kernel's memory, and what the run made or changed (the kernel's own variable list, before and after). */
  const afterRun = async (kid: string, cellId: string) => {
    const [list, vars] = await Promise.all([
      kernels.list().catch(() => null),
      langRef.current === 'python' ? kernels.variables(kid).catch(() => null) : Promise.resolve(null),
    ]);
    const me = list?.find(x => x.id === kid);
    if (me?.memoryMb != null) setMemoryMb(me.memoryMb);
    if (langRef.current !== 'python') { setVarsNote('The variables list shows Python variables; it comes to R notebooks next.'); return; }
    if (vars && vars.ok) {
      const d = diffVariables(varsRef.current, vars.variables);
      varsRef.current = vars.variables;
      setVariables(vars.variables);
      setVarsNote(null);
      setCellChanges(c => ({ ...c, [cellId]: d }));
    }
  };

  const refreshVariables = async (kid?: string, language: KernelLanguage = langRef.current) => {
    const k = kernelRef.current;
    const id = kid ?? (k.state === 'idle' || k.state === 'busy' ? k.id : null);
    if (!id) { setVarsNote('The kernel starts when you run a cell; its variables appear here.'); return; }
    if (language !== 'python') { setVarsNote('The variables list shows Python variables; it comes to R notebooks next.'); return; }
    const r = await kernels.variables(id).catch(() => null);
    if (r?.ok) { varsRef.current = r.variables; setVariables(r.variables); setVarsNote(null); }
    else if (r && 'busy' in r && r.busy) setVarsNote('A cell is running; the list updates when it finishes.');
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
      varsRef.current = []; setVariables([]); setCellChanges({}); setMemoryMb(s.memoryMb ?? null);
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
  const downloadScript = () => {
    const blob = new Blob([toScript(nb.language, nb.name, nb.cells)], { type: 'text/plain' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = scriptFileName(nb.language, nb.name);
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

  // ---- the editor's helpers: completions and help from the kernel, the project's tables and columns ----
  const editorKernel: EditorKernel = useMemo(() => ({
    complete: async (code, cursor) => {
      const cur = kernelRef.current;
      return cur.state === 'idle' ? kernels.complete(cur.id, code, cursor) : { matches: [], from: cursor, to: cursor };
    },
    inspect: async (code, cursor) => {
      const cur = kernelRef.current;
      return cur.state === 'idle' ? kernels.inspect(cur.id, code, cursor) : { found: false, text: '' };
    },
  }), []);
  useEffect(() => { for (const d of (catalog ?? []).slice(0, 40)) void loadColumns(d); /* for completions */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog]);
  const editorTables = useMemo(() => Object.fromEntries((catalog ?? []).map(d => [d.name, columns[d.name] ?? []])), [catalog, columns]);
  const knownNames = useMemo(() => [...new Set([...Object.values(editorTables).flat(), ...(variables ?? []).map(v => v.name), ...(catalog ?? []).map(d => d.name)])], [editorTables, variables, catalog]);
  const columnsOf = useCallback(async (name: string) => {
    if (columns[name]) return columns[name];
    const d = catalog?.find(x => x.name === name);
    if (!d?.current) return [];
    try { const meta = await engine.datasets.get(d.current.datasetId); const cols = meta.columns.map(c => c.name); setColumns(c => ({ ...c, [name]: cols })); return cols; } catch { return []; }
  }, [catalog, columns]);

  // ---- cells: insert, move between, convert ----
  const focusCell = (id: string) => setTimeout(() => {
    const el = document.getElementById(`cell-${id}`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    if (el?.querySelector('.cm-content')) focusEditor(el);
    else (el?.querySelector('[data-edit-text]') as HTMLElement | null)?.click();
  }, 40);
  const insertCells = (at: number, cells: Array<{ kind: 'code' | 'text'; source: string }>, replace?: string) => {
    const made = cells.map(c => newJupyterCell(c.kind, c.source));
    change(cs => {
      const out = replace ? cs.filter(c => c.id !== replace) : cs.slice();
      const i = replace ? Math.min(at, out.length) : Math.min(at, out.length);
      out.splice(i, 0, ...made);
      return out;
    });
    if (made[0]) { setSelected(made[0].id); if (made.length === 1) focusCell(made[0].id); else setTimeout(() => document.getElementById(`cell-${made[0].id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60); }
    return made;
  };
  const indexOf = (id: string | null) => (id ? cellsRef.current.findIndex(c => c.id === id) : -1);
  const runAndMove = async (cell: JupyterCell, then: 'next' | 'stay' | 'insert') => {
    const i = indexOf(cell.id);
    if (then === 'insert') insertCells(i + 1, [{ kind: 'code', source: '' }]);
    else if (then === 'next') {
      const next = cellsRef.current[i + 1];
      if (next) { setSelected(next.id); if (next.kind === 'code') focusCell(next.id); } else insertCells(i + 1, [{ kind: 'code', source: '' }]);
    }
    await runMany([cell]);
  };
  const chartInto = (cell: JupyterCell) => (x: { name: string; kind: 'number' | 'text' | 'date' | 'boolean' }, y: { name: string; kind: 'number' | 'text' | 'date' | 'boolean' } | null) => {
    const frame = shownVariable(cell.source) ?? 'df';
    insertCells(indexOf(cell.id) + 1, [{ kind: 'code', source: `# Chart of ${frame}\n${chartCode(frame, x, y)}` }]);
  };
  const fetchFor = (cell: JupyterCell) => {
    const name = shownVariable(cell.source);
    const cur = kernel;
    if (!name || nb.language !== 'python' || !(cur.state === 'idle' || cur.state === 'busy') || ranOn[cell.id] !== cur.id) return null;
    const kid = cur.id;
    return async (o: { offset: number; limit: number; sort: string | null; desc: boolean; search: string }) => {
      const r = await kernels.frame(kid, name, o).catch(() => null);
      return r && r.ok ? r : null;
    };
  };
  const openVariable = async (name: string) => {
    const cur = kernelRef.current;
    if (!(cur.state === 'idle' || cur.state === 'busy')) return;
    const r = await kernels.frame(cur.id, name, { limit: 100 }).catch(() => null);
    if (r?.ok) setViewer({ name, page: r });
    else setNotice(r && !r.ok ? r.error : 'The kernel didn’t answer.');
  };
  const insertName = (name: string) => {
    const target = selected ?? focused;
    if (!target || !insertAtCursor(document.getElementById(`cell-${target}`), name)) void navigator.clipboard?.writeText(name).then(() => setNotice(`Copied ${name}.`));
  };

  // ---- the keyboard: ⌘K anywhere, Jupyter's keys between cells ----
  const lastD = useRef(0);
  useEffect(() => {
    if (!active) return;
    const on = (e: KeyboardEvent) => {
      if (!rootRef.current || rootRef.current.offsetParent === null) return;   // this notebook isn't on screen
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key.toLowerCase();
      if (mod && key === 'k') { e.preventDefault(); setPalette(p => (p ? null : { mode: 'all' })); return; }
      if (mod && e.shiftKey && e.key === 'Enter') { e.preventDefault(); void runMany(cellsRef.current); return; }
      if (mod && key === 's') { e.preventDefault(); dirty.current = true; setSave('unsaved'); setNb(n => ({ ...n })); return; }
      const t = e.target as HTMLElement | null;
      if (mod || e.altKey || t?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="listbox"]')) return;
      if (e.key === '?') { e.preventDefault(); setShortcuts(true); return; }
      const cells = cellsRef.current;
      const i = indexOf(selectedRef.current);
      if (i < 0) return;
      const cell = cells[i];
      const pick = (j: number) => { const c = cells[Math.max(0, Math.min(cells.length - 1, j))]; if (c) { setSelected(c.id); document.getElementById(`cell-${c.id}`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } };
      if (e.key === 'Enter' && e.shiftKey) { e.preventDefault(); pick(i + 1); void runMany([cell]); }
      else if (e.key === 'Enter') { e.preventDefault(); focusCell(cell.id); }
      else if (e.key === 'ArrowDown' || key === 'j') { e.preventDefault(); pick(i + 1); }
      else if (e.key === 'ArrowUp' || key === 'k') { e.preventDefault(); pick(i - 1); }
      else if (key === 'a') { e.preventDefault(); insertCells(i, [{ kind: 'code', source: '' }]); }
      else if (key === 'b') { e.preventDefault(); insertCells(i + 1, [{ kind: 'code', source: '' }]); }
      else if (key === 'm' && cell.kind === 'code') { e.preventDefault(); setCell(cell.id, toggleKind); }
      else if (key === 'y' && cell.kind === 'text') { e.preventDefault(); setCell(cell.id, c => ({ ...c, kind: 'code' })); }
      else if (key === 'd') {
        e.preventDefault();
        if (Date.now() - lastD.current < 600) { lastD.current = 0; pick(i < cells.length - 1 ? i + 1 : i - 1); deleteCell(cell.id); }
        else lastD.current = Date.now();
      } else if (key === 'c') { e.preventDefault(); copyCell(cell.id); }
      else if (key === 'x') { e.preventDefault(); cutCell(cell.id); }
      else if (key === 'v') { e.preventDefault(); pasteBelow(cell.id); }
      else if (key === 'z') { e.preventDefault(); undoDelete(); }
      else if (e.key === 'Escape') setSelected(null);
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  });
  const selectedRef = useRef<string | null>(null);
  useEffect(() => { selectedRef.current = selected; });

  // ---- every action, for ⌘K; the insert actions, for "/" and "+" ----
  const insertCommands = (at: number, replace?: string): Command[] => [
    { id: 'insert-code', group: 'Insert', label: 'Code cell', hint: k.label, icon: Code2, run: () => insertCells(at, [{ kind: 'code', source: '' }], replace) },
    { id: 'insert-text', group: 'Insert', label: 'Text cell', hint: 'Headings and notes', icon: Type, run: () => insertCells(at, [{ kind: 'text', source: '' }], replace) },
    { id: 'insert-template', group: 'Insert', label: 'From a template…', hint: 'Explore, predict, A/B test, forecast, cohorts, segments…', icon: LayoutTemplate, run: () => setTemplatesAt({ at, replace }) },
    ...(catalog ?? []).map(d => ({ id: `insert-load-${d.name}`, group: 'Load a table', label: d.name, hint: `${d.current?.rows != null ? `${d.current.rows.toLocaleString()} rows · ` : ''}version ${d.head}`, icon: TableIcon,
      run: () => insertCells(at, [{ kind: 'code' as const, source: nb.language === 'python' && !cellsRef.current.some(c => /import studio/.test(c.source)) ? `import studio\n${loadLine(nb.language, d.name)}` : loadLine(nb.language, d.name) }], replace) })),
  ];
  const allCommands = (): Command[] => {
    const at = selected ? indexOf(selected) + 1 : nb.cells.length;
    const sel = nb.cells.find(c => c.id === selected);
    return [
      { id: 'run-all', group: 'Run', label: 'Run all cells', keys: 'Mod+Shift+Enter', icon: Play, run: () => void runMany(nb.cells) },
      ...(sel?.kind === 'code' ? [{ id: 'run-selected', group: 'Run', label: 'Run the selected cell', keys: 'Shift+Enter', icon: Play, run: () => void runMany([sel]) },
        { id: 'run-above', group: 'Run', label: 'Run every cell above the selected one', icon: Play, run: () => void runMany(nb.cells.slice(0, indexOf(sel.id))) },
        { id: 'run-below', group: 'Run', label: 'Run the selected cell and every cell below', icon: Play, run: () => void runMany(nb.cells.slice(indexOf(sel.id))) }] : []),
      { id: 'stop', group: 'Run', label: 'Stop running', icon: Square, run: () => void interrupt() },
      { id: 'restart', group: 'Run', label: 'Restart the kernel', hint: 'Clears every variable', icon: RotateCcw, run: () => void restart() },
      { id: 'restart-run', group: 'Run', label: 'Restart the kernel and run all', icon: RotateCcw, run: () => void restart().then(() => runMany(cellsRef.current)) },
      { id: 'clear-outputs', group: 'Run', label: 'Clear every output', icon: X, run: () => change(cs => cs.map(c => ({ ...c, outputs: undefined, status: undefined, executionCount: null }))) },
      ...insertCommands(at).map(c => ({ ...c, id: `add-${c.id}` })),
      { id: 'show-outline', group: 'Panel', label: 'Show the outline', icon: PanelLeft, run: () => { setSideOpen(true); setSideTab('outline'); } },
      { id: 'show-variables', group: 'Panel', label: 'Show the variables', icon: Variable, run: () => { setSideOpen(true); setSideTab('variables'); void refreshVariables(); } },
      { id: 'show-tables', group: 'Panel', label: 'Show the tables', icon: TableIcon, run: () => { setSideOpen(true); setSideTab('tables'); } },
      { id: 'show-runs', group: 'Panel', label: 'Show the run timeline', icon: PanelLeft, run: () => { setSideOpen(true); setSideTab('runs'); } },
      ...(variables ?? []).filter(v => v.kind === 'table').map(v => ({ id: `view-${v.name}`, group: 'Open in the data viewer', label: v.name, hint: v.shape ? `${v.shape[0].toLocaleString()} rows × ${v.shape[1]}` : v.type, icon: TableIcon, run: () => void openVariable(v.name) })),
      { id: 'toggle-code', group: 'Notebook', label: codeShown ? 'Hide the code (results only)' : 'Show the code', icon: Code2, run: () => setCodeShown(v => !v) },
      { id: 'lineage', group: 'Notebook', label: 'Show lineage', icon: Workflow, run: () => setShowLineage(true) },
      { id: 'save', group: 'Notebook', label: 'Save now', keys: 'Mod+S', icon: Save, run: () => { dirty.current = true; setSave('unsaved'); setNb(n => ({ ...n })); } },
      ...(sel ? [
        { id: 'cell-duplicate', group: 'Cell', label: 'Duplicate the selected cell', icon: CopyPlus, run: () => duplicateCell(sel.id) },
        { id: 'cell-copy', group: 'Cell', label: 'Copy the selected cell', keys: 'C', icon: Copy, run: () => copyCell(sel.id) },
        { id: 'cell-cut', group: 'Cell', label: 'Cut the selected cell', keys: 'X', icon: Scissors, run: () => cutCell(sel.id) },
        { id: 'cell-delete', group: 'Cell', label: 'Delete the selected cell', keys: 'D D', icon: Trash2, run: () => deleteCell(sel.id) },
        { id: 'cell-kind', group: 'Cell', label: sel.kind === 'code' ? 'Turn the selected cell into text' : 'Turn the selected cell into code', keys: sel.kind === 'code' ? 'M' : 'Y', icon: Type, run: () => toggleCellKind(sel.id) },
        ...(sel.kind === 'code' ? [{ id: 'cell-clear', group: 'Cell', label: 'Clear the selected cell’s output', icon: Eraser, run: () => clearCellOutput(sel.id) }] : []),
      ] : []),
      ...(clip ? [{ id: 'cell-paste', group: 'Cell', label: 'Paste the copied cell below', keys: 'V', icon: ClipboardPaste, run: () => pasteBelow(sel?.id ?? null) }] : []),
      ...(trash.length ? [{ id: 'cell-undo', group: 'Cell', label: 'Undo delete', keys: 'Z', icon: Undo2, run: undoDelete }] : []),
      { id: 'download', group: 'Notebook', label: 'Download as .ipynb', icon: Download, run: download },
      { id: 'download-script', group: 'Notebook', label: `Download as a ${nb.language === 'python' ? 'Python (.py)' : 'R (.R)'} script`, hint: 'Cells kept as # %% blocks', icon: FileCode, run: downloadScript },
      { id: 'import', group: 'Notebook', label: 'Open a .ipynb file', icon: FileUp, run: () => fileInput.current?.click() },
      { id: 'new-python', group: 'Notebook', label: 'New Python notebook', icon: Plus, run: () => void newNotebook('python') },
      { id: 'new-r', group: 'Notebook', label: 'New R notebook', icon: Plus, run: () => void newNotebook('r') },
      ...notebooks.filter(n => n.id !== nb.id).map(n => ({ id: `open-${n.id}`, group: 'Open a notebook', label: n.name, hint: n.language === 'r' ? 'R' : 'Python', icon: FileUp, run: () => void openNotebook(n.id) })),
      { id: 'shortcuts', group: 'Help', label: 'Keyboard shortcuts', keys: '?', icon: Keyboard, run: () => setShortcuts(true) },
    ];
  };
  useEffect(() => { void kernels.info().then(i => setMemoryLimit(i.limits?.memoryMb ?? null)).catch(() => undefined); }, []);
  const nbOutline = useMemo(() => outlineOf(nb.cells), [nb.cells]);
  const jump = (id: string) => { setSelected(id); document.getElementById(`cell-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); };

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
  const stepState = (c: JupyterCell): NodeState => c.kind === 'text' ? 'idle'
    : running === c.id ? 'running' : queue.includes(c.id) ? 'queued' : c.author && !c.author.approved ? 'pending'
    : notRun[c.id] || editedSinceRun(c) ? 'idle'
    : c.status === 'error' || c.status === 'timeout' ? 'error' : c.status === 'ok' ? 'ok' : 'idle';
  const landingIndex = (clientY: number) => {
    let to = 0;
    flowRef.current?.querySelectorAll(':scope > .nb-step').forEach((el, j) => { const r = el.getBoundingClientRect(); if (r.top + r.height / 2 < clientY) to = j + 1; });
    return to;
  };
  // While a step is pulled near the top or bottom of the window, the page scrolls so any place can be reached.
  const stopDragScroll = () => { if (dragScroll.current) clearInterval(dragScroll.current.timer); dragScroll.current = null; };
  const dragFor = (from: number): NodeDrag => ({
    start: () => {
      setDragging({ from, to: from });
      stopDragScroll();
      const state = { y: -1, timer: setInterval(() => {
        const y = state.y, edge = 90;
        const by = y < 0 ? 0 : y < edge ? -(edge - y) / 4 : y > window.innerHeight - edge ? (y - window.innerHeight + edge) / 4 : 0;
        if (by) { window.scrollBy(0, by); const to = landingIndex(y); setDragging(d => (d && d.to !== to ? { ...d, to } : d)); }
      }, 16) };
      dragScroll.current = state;
    },
    move: y => { if (dragScroll.current) dragScroll.current.y = y; const to = landingIndex(y); setDragging(d => (d && d.to !== to ? { ...d, to } : d)); },
    end: y => {
      stopDragScroll();
      const to = landingIndex(y);
      setDragging(null);
      if (to !== from && to !== from + 1) change(cs => { const out = cs.slice(); const [c] = out.splice(from, 1); out.splice(to > from ? to - 1 : to, 0, c); return out; });
    },
    cancel: () => { stopDragScroll(); setDragging(null); },
  });
  const landsAt = (at: number) => !!dragging && dragging.to === at && at !== dragging.from && at !== dragging.from + 1;
  const mapSteps: MapStep[] = nb.cells.filter(c => c.kind === 'code').map(c => {
    const st = stepState(c);
    const err = st === 'error' ? c.outputs?.find(o => o.output_type === 'error') as { traceback: string[] } | undefined : undefined;
    return { id: c.id, title: stepTitle(c.source) ?? '', state: st, ms: c.ms ?? null, line: err ? errorLine(err.traceback) : null };
  });
  const pickAt = (at: number) => (kind: InsertKind) => {
    if (kind === 'code' || kind === 'text') insertCells(at, [{ kind, source: '' }]);
    else if (kind === 'template') setTemplatesAt({ at });
    else setPalette({ mode: 'insert', at, tables: true });
  };
  const cellNo = (c: JupyterCell) => c.executionCount ?? nb.cells.indexOf(c) + 1;
  const live = kernel.state === 'idle' || kernel.state === 'busy';

  return (
    <div ref={rootRef} className="nb-root space-y-6">
      {/* Header, in the studio's step style */}
      <div className="flex flex-wrap items-end gap-4">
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
            {save === 'saving' ? <Orb state="connecting" label="Saving" /> : <RefreshCw className="w-3.5 h-3.5" />}
            {save === 'saving' ? 'Saving…' : save === 'unsaved' ? 'Unsaved' : save === 'conflict' ? 'Changed elsewhere' : save === 'error' ? 'Not saved' : 'In sync'}
          </span>
          <PeerChips peers={collab.peers} />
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
      {undoShown && trash.length > 0 && (
        <div role="status" className="rounded-2xl bg-fill px-4 py-2.5 flex items-center gap-3 text-sm" data-agent="jupyter-undo-bar">
          <span className="flex-1 text-label">{trash.length === 1 ? 'Cell deleted.' : `${trash.length} cells deleted.`}</span>
          <button type="button" className={PRIMARY} data-agent="jupyter-undo-delete" onClick={undoDelete}><Undo2 className="w-3.5 h-3.5" /> Undo</button>
          <button type="button" className="btn btn-icon w-7 h-7" aria-label="Dismiss" onClick={() => setUndoShown(false)}><X className="w-4 h-4" /></button>
        </div>
      )}
      {save === 'conflict' && nb.id && (
        <div role="alert" className="rounded-2xl bg-orange/10 px-4 py-3 flex flex-wrap items-center gap-3 text-sm">
          <AlertTriangle className="w-4 h-4 text-orange" />
          <span className="flex-1 text-label">This notebook was saved somewhere else since you opened it. Reload to see that version; your unsaved changes here will be replaced.</span>
          <button type="button" className={PRIMARY} onClick={() => void openNotebook(nb.id!)}>Reload</button>
        </div>
      )}

      <div className={`nb-layout ${sideOpen ? 'nb-layout-side' : ''}`}>
        {sideOpen && (
          <NotebookSide tab={sideTab} onTab={t => { setSideTab(t); if (t === 'variables') void refreshVariables(); }}
            outline={nbOutline} onJump={jump} currentCell={selected}
            variables={variables} variablesNote={varsNote} onRefreshVariables={() => void refreshVariables()} onOpenVariable={n => void openVariable(n)} onInsertName={insertName}
            runs={runs} onClearRuns={() => setRuns([])} memoryMb={memoryMb} memoryLimitMb={memoryLimit}
            tables={(
              <div className="space-y-3">
                {!catalog && <Loading />}
                {catalog?.length === 0 && <p className="text-sm text-label-2">No tables yet. Import data in the studio, or save one from a cell with {nb.language === 'python' ? 'studio.save(df, "name")' : 'studio::save(df, "name")'}.</p>}
                <ul className="space-y-0.5" aria-label="Tables in this project">
                  {catalog?.map(d => (
                    <li key={d.name}>
                      <button type="button" className="w-full flex items-center gap-2 rounded-[10px] px-2 py-1.5 text-left hover:bg-fill"
                        onClick={() => { setOpen(o => ({ ...o, [d.name]: !o[d.name] })); void loadColumns(d); }} aria-expanded={!!open[d.name]}>
                        {open[d.name] ? <ChevronDown className="w-3.5 h-3.5 text-label-3" /> : <ChevronRight className="w-3.5 h-3.5 text-label-3" />}
                        <TableIcon className="w-3.5 h-3.5 text-blue" />
                        <span className="flex-1 text-[13px] font-medium text-label truncate">{d.name}</span>
                        <span className="text-[11px] font-semibold text-blue">v{d.head}</span>
                      </button>
                      {open[d.name] && (
                        <div className="ml-7 mr-1 mb-2 space-y-2">
                          {d.current && <p className="text-[11.5px] text-label-2">{d.current.label} · {d.current.surface}{d.current.rows != null ? ` · ${d.current.rows.toLocaleString()} rows` : ''}</p>}
                          <ul className="font-mono text-[11.5px] text-label space-y-0.5">
                            {(columns[d.name] ?? []).map(c => <li key={c}><button type="button" className="truncate hover:text-blue text-left w-full" title="Insert the column name" onClick={() => insertName(JSON.stringify(c))}>{c}</button></li>)}
                          </ul>
                          <span className="flex flex-wrap gap-1.5">
                            <button type="button" className="btn btn-sm btn-secondary" data-agent="jupyter-insert-table" onClick={() => insertLoad(d.name)}>Insert</button>
                            <button type="button" className="btn btn-sm btn-secondary" data-agent="jupyter-table-history" onClick={() => setChanges({ name: d.name, from: null, cell: null })}>History</button>
                            <a className="btn btn-sm btn-secondary" href={engine.catalog.downloadUrl(d.name, { format: 'csv' })} download={`${d.name}.csv`}><Download className="w-3.5 h-3.5" /> CSV</a>
                          </span>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
                {dataset && !catalog?.some(d => d.name === activeCatalogName()) && (
                  <p className="text-xs text-label-2">The studio’s current data appears here once it has been saved to the project.</p>
                )}
              </div>
            )} />
        )}

        <div className="min-w-0 space-y-3">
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
          <StoryMap steps={mapSteps} onJump={jump} />
          <div ref={flowRef} className="nb-flow" data-agent="jupyter-flow">
            {nb.cells.length > 0 && <Inserter agent="jupyter-insert-top" onPick={pickAt(0)} target={landsAt(0)} />}
            {nb.cells.map((cell, i) => {
              const st = stepState(cell);
              return <React.Fragment key={cell.id}>
                <div className={`nb-step nb-step-${st} ${dragging?.from === i ? 'nb-step-dragging' : ''}`}>
                  <div className="nb-step-rail">
                    <Node kind={cell.kind === 'text' ? 'text' : 'code'} state={st} label={cell.executionCount ?? nb.cells.slice(0, i + 1).filter(c => c.kind === 'code').length}
                      startedAt={running === cell.id ? startedAt : null} disabled={!!(cell.author && !cell.author.approved)}
                      onRun={() => void runAndMove(cell, 'stay')} onStop={() => void interrupt()} drag={nb.cells.length > 1 ? dragFor(i) : undefined} />
                  </div>
                  <div className="nb-step-body space-y-3">
                      {cell.kind === 'text'
                      ? <TextCell cell={cell} selected={selected === cell.id} onSelect={() => setSelected(cell.id)} onChange={src => { setCell(cell.id, c => ({ ...c, source: src })); collab.sendEdit(cell.id, src); }}
                          onDelete={() => deleteCell(cell.id)} onMove={by => change(cs => move(cs, i, by))} more={moreFor(cell)} />
                      : <CodeCell cell={cell} language={nb.language} heads={heads}
                          running={running === cell.id} queued={queue.includes(cell.id) && running !== cell.id}
                          selected={selected === cell.id} startedAt={running === cell.id ? startedAt : null}
                          tables={editorTables} kernel={editorKernel} changes={cellChanges[cell.id]}
                          outputCtx={{
                            names: knownNames, shown: shownVariable(cell.source), computed: lastExpression(cell.source), fetchPage: fetchFor(cell), onChart: nb.language === 'python' ? chartInto(cell) : undefined,
                            onOpenTable: (name, page) => setViewer({ name, page }),
                  pinFor: cell.status === 'ok' ? (index => {
                    const res = jupyterPinResult(cell, nb.language, nb.name, index);
                    const out = res.outputs[0];
                    if (!out) return null;
                    const nth = (cell.outputs ?? []).slice(0, index + 1).filter(o => jupyterPinResult({ ...cell, outputs: [o] }, nb.language, nb.name).outputs[0]?.kind === out.kind).length;
                    return { title: outputPinTitle(cell, nb.name, out, nth), headline: pinHeadlineFor(res),
                      view: { kind: 'notebook' as const, notebookId: nb.id, cellId: cell.id, language: nb.language, output: index }, capability: 'notebook.cell', params: {}, result: res };
                  }) : undefined,
                            onUseName: (wrong, right) => {
                              const fixed = cell.source.split(wrong).join(right);
                              const next = { ...cell, source: fixed };
                              setCell(cell.id, () => next); void runMany([next]);
                            },
                          } satisfies OutputContext}
                          onSelect={() => setSelected(cell.id)}
                          onFocus={() => { setFocused(cell.id); setSelected(cell.id); }}
                          onEscape={() => setSelected(cell.id)}
                          onSlash={() => setPalette({ mode: 'insert', at: i, replace: cell.id })}
                          codeShown={codeShown}
                          onChange={src => { setCell(cell.id, c => ({ ...c, source: src })); collab.sendEdit(cell.id, src); }}
                          peers={collab.inCell(cell.id)}
                          onRun={(then = 'stay') => void runAndMove(cell, then)}
                          onApprove={() => { const approved = { ...cell, author: { ...cell.author!, approved: true } }; setCell(cell.id, () => approved); void runMany([approved]); }}
                          onDelete={() => deleteCell(cell.id)} onMove={by => change(cs => move(cs, i, by))} more={moreFor(cell)} notRun={notRun[cell.id]}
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
                  </div>
                </div>
                <Inserter agent={i === nb.cells.length - 1 ? 'jupyter-add' : 'jupyter-insert-here'} always={i === nb.cells.length - 1} onPick={pickAt(i + 1)} target={landsAt(i + 1)} />
              </React.Fragment>;
            })}
            {nb.cells.length === 0 && (
              <div className="nb-step">
                <div className="nb-step-rail"><span className="nb-node nb-node-idle" aria-hidden><span className="nb-node-face"><Plus className="w-3.5 h-3.5" /></span></span></div>
                <div className="nb-step-body pt-2.5 pb-3 space-y-1">
                  <p className="font-display text-[24px] font-semibold text-label">Start the story.</p>
                  <p className="text-[15px] text-label-2">Each step runs on the thread to the left. Add code, a note, a table, or a ready-made analysis.</p>
                </div>
              </div>
            )}
            {nb.cells.length === 0 && <Inserter agent="jupyter-add" always onPick={pickAt(0)} />}
          </div>

          <form onSubmit={submitAsk} className="card rounded-full flex items-center gap-2.5 py-2 pr-2 pl-5">
            <label htmlFor="jnb-ask" className="sr-only">Ask the agents</label>
            <input id="jnb-ask" data-agent="jupyter-ask" value={ask} onChange={e => setAsk(e.target.value)}
              placeholder={`Describe code to write in ${k.label}, for example: a histogram of amount by region`}
              className="flex-1 min-w-0 bg-transparent outline-none text-[15px] text-label placeholder:text-label-3" />
            <button type="submit" className={`${PRIMARY} w-9 h-9 !p-0 !min-h-0`} disabled={asking || !ask.trim()} aria-label="Send" aria-busy={asking}>
              {asking ? <Orb ai state="composing" onAccent label="Writing" /> : <Send className="w-4 h-4" />}
            </button>
          </form>
          {askError && <p className="text-sm text-red px-2">{askError}</p>}
        </div>
      </div>

      <Dock kernelLabel={k.display_name} kernelState={kernel.state} memoryMb={memoryMb} busy={busy} live={live} sideOpen={sideOpen} lineage={showLineage}
        codeShown={codeShown} onCode={() => setCodeShown(v => !v)}
        onRunAll={() => void runMany(nb.cells)} onStop={() => void interrupt()} onRestart={() => void restart()}
        onAdd={() => setPalette({ mode: 'insert', at: selected ? indexOf(selected) + 1 : nb.cells.length })}
        onTemplates={() => setTemplatesAt({ at: selected ? indexOf(selected) + 1 : nb.cells.length })}
        onPalette={() => setPalette({ mode: 'all' })} onShortcuts={() => setShortcuts(true)} onSide={() => setSideOpen(o => !o)} onLineage={() => setShowLineage(v => !v)} />

      <CommandPalette open={palette !== null} onClose={() => setPalette(null)}
        title={palette?.mode === 'insert' ? (palette.tables ? 'Load a table' : 'Insert') : 'Actions'} placeholder={palette?.mode === 'insert' ? (palette.tables ? 'Find a table' : 'Insert a cell, a table or a template') : 'Search every action'}
        agent={palette?.mode === 'insert' ? 'jupyter-insert' : 'jupyter-palette'}
        commands={palette?.mode === 'insert' ? insertCommands(palette.at, palette.replace).filter(c => !palette.tables || c.group === 'Load a table') : palette ? allCommands() : []} />
      <Sheet open={shortcuts} onClose={() => setShortcuts(false)} title="Keyboard shortcuts" subtitle="Jupyter’s keys work here too." agent="jupyter-shortcuts-sheet"><ShortcutList /></Sheet>
      <TemplateGallery open={templatesAt !== null} onClose={() => setTemplatesAt(null)} language={nb.language} tables={(catalog ?? []).map(d => d.name)} columnsOf={columnsOf}
        onInsert={cells => templatesAt && insertCells(templatesAt.at, cells, templatesAt.replace)} />
      <Sheet open={viewer !== null} onClose={() => setViewer(null)} wide agent="jupyter-viewer" title={viewer?.name ?? 'Table'}
        subtitle={viewer ? `${viewer.page.allRows.toLocaleString()} rows × ${viewer.page.columns.length} columns, from the kernel’s memory` : undefined}>
        {viewer && (() => {
          const cur = kernel;
          const live = viewer.name && (cur.state === 'idle' || cur.state === 'busy') ? cur.id : null;
          return <DataTable page={viewer.page} name={viewer.name} maxHeight="calc(100dvh - 230px)" agent="jupyter-viewer"
            fetchPage={live ? async o => { const r = await kernels.frame(live, viewer.name!, o).catch(() => null); return r && r.ok ? r : null; } : null} />;
        })()}
      </Sheet>
    </div>
  );
}

function move(cells: JupyterCell[], i: number, by: -1 | 1): JupyterCell[] {
  const j = i + by;
  if (j < 0 || j >= cells.length) return cells;
  const out = cells.slice();
  [out[i], out[j]] = [out[j], out[i]];
  return out;
}

type MoreAction = { label: string; icon: React.ComponentType<{ className?: string }>; run: () => void; keys?: string; agent: string };

/** A cell's ⋯ menu: duplicate, copy, cut, paste, clear output, code ↔ text. */
function MoreMenu({ items }: { items: MoreAction[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close); };
  }, [open]);
  return (
    <span ref={ref} className="relative">
      <button type="button" className="btn btn-icon w-8 h-8" aria-label="More cell actions" aria-haspopup="menu" aria-expanded={open} data-agent="jupyter-cell-more" onClick={() => setOpen(o => !o)}>
        <MoreHorizontal className="w-4 h-4" />
      </button>
      {open && (
        <span role="menu" className="absolute right-0 top-9 z-20 min-w-[200px] rounded-2xl bg-raised shadow-xl p-1.5 flex flex-col">
          {items.map(it => (
            <button key={it.label} type="button" role="menuitem" data-agent={it.agent} className="flex items-center gap-2.5 px-3 h-9 rounded-xl text-left text-[14px] text-label hover:bg-fill"
              onClick={() => { setOpen(false); it.run(); }}>
              <it.icon className="w-4 h-4 text-label-2" /><span className="flex-1">{it.label}</span>
              {it.keys && <kbd className="text-[11px] text-label-3 font-sans">{it.keys}</kbd>}
            </button>
          ))}
        </span>
      )}
    </span>
  );
}

function CellMenu({ onMove, onDelete, more }: { onMove: (by: -1 | 1) => void; onDelete: () => void; more?: MoreAction[] }) {
  return (
    <span className="flex">
      {more && more.length > 0 && <MoreMenu items={more} />}
      <button type="button" className="btn btn-icon w-8 h-8" aria-label="Move up" onClick={() => onMove(-1)}><ArrowUp className="w-4 h-4" /></button>
      <button type="button" className="btn btn-icon w-8 h-8" aria-label="Move down" onClick={() => onMove(1)}><ArrowDown className="w-4 h-4" /></button>
      <button type="button" className="btn btn-icon w-8 h-8" aria-label="Delete cell" onClick={onDelete}><Trash2 className="w-4 h-4" /></button>
    </span>
  );
}

/** Seconds since a run started, ticking. */
function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 100); return () => clearInterval(t); }, []);
  return <span className="tabular-nums">{fmtMs(Math.max(0, now - since))}</span>;
}

function CodeCell({ cell, language, heads, running, queued, selected, startedAt, tables, kernel, changes, outputCtx, codeShown, onSelect, onFocus, onChange, onRun, onEscape, onSlash,
  onApprove, onDelete, onMove, more, notRun, onFix, onApplyFix, onWhatChanged, onMerge, replayFrom, pin, peers }: {
  key?: React.Key; cell: JupyterCell; language: KernelLanguage; heads: Record<string, number>; running: boolean; queued: boolean;
  /** Picked for the keyboard (after Escape). */
  selected: boolean; startedAt: number | null;
  tables: Record<string, string[]>; kernel: EditorKernel;
  /** What the last run made or changed in memory. */
  changes?: VariableChange[];
  outputCtx: OutputContext;
  /** The notebook-wide choice: code shown, or results only. */
  codeShown: boolean;
  onSelect: () => void; onFocus: () => void; onChange: (s: string) => void; onRun: (then?: 'next' | 'stay' | 'insert') => void;
  onEscape: () => void; onSlash: () => void; onApprove: () => void;
  onDelete: () => void; onMove: (by: -1 | 1) => void; more?: MoreAction[];
  /** Why the last try to run this cell never started. */
  notRun?: string;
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
  const edited = !running && editedSinceRun(cell);
  // A saved cell that failed always shows an error card, even if its error wasn't kept in the outputs.
  const shownOutputs = failed ? withError(cell.outputs, cell.status ?? 'error', null) : (cell.outputs ?? []);
  const err = shownOutputs.find(o => o.output_type === 'error') as { traceback: string[] } | undefined;
  const line = failed && err ? errorLine(err.traceback) : null;
  const ref = useRef<HTMLElement>(null);
  const title = stepTitle(cell.source);
  // This cell's own choice to show or hide its code, until the notebook-wide choice changes.
  const [own, setOwn] = useState<{ shown: boolean; under: boolean } | null>(null);
  const ownCode = own && own.under === codeShown ? own.shown : null;
  const setOwnCode = (shown: boolean) => setOwn({ shown, under: codeShown });
  const canFold = !!cell.source.trim();
  const showCode = !canFold || failed || !!pending || (ownCode ?? codeShown);
  const codeLines = cell.source.split('\n').filter(l => l.trim());
  const lines = codeLines.length;
  const peek = codeLines.find(l => !/^\s*#/.test(l) && !/^\s*(import|from|library)\b/.test(l)) ?? codeLines[0] ?? '';

  const askFix = async () => {
    setFixing(true); setFixError(null);
    try { setFix(await onFix()); setFixes(n => n + 1); } catch (e) { setFixError((e as Error).message); } finally { setFixing(false); }
  };
  const fixButton = !fix && fixes < MAX_FIXES && !saveConflict(cell)
    ? <button type="button" className="btn btn-sm btn-secondary" onClick={askFix} disabled={fixing} aria-busy={fixing} data-agent="jupyter-fix">
        {fixing ? <><Orb state="searching" label="Looking for a fix" /> Looking for a fix…</> : <><Wrench className="w-3.5 h-3.5" /> Suggest a fix</>}
      </button>
    : null;

  return (
    <section ref={ref} id={`cell-${cell.id}`} data-cell={cell.id} onMouseDown={onSelect}
      className={`nb-cell card !rounded-[20px] overflow-hidden relative transition-shadow ${selected ? 'nb-cell-selected' : ''} ${failed ? 'nb-cell-failed' : ''}`} aria-label={`${KERNELS[language].label} cell`}
      style={peers.length ? { boxShadow: `0 0 0 1.5px ${peerColor(peers[0].tab)}` } : undefined}>
      {peers.length > 0 && <PeerTag peers={peers} />}
      {stale.length > 0 && !running && (
        <div className="flex flex-wrap items-center gap-2.5 px-4 py-3 bg-orange/10 text-sm">
          <AlertTriangle className="w-4 h-4 text-orange shrink-0" />
          <span className="flex-1 min-w-[14rem] text-label">
            {stale.map(s => <React.Fragment key={s.name}><b>{s.name}</b> changed since this cell ran: v{s.from} → v{s.to}. </React.Fragment>)}
          </span>
          <button type="button" className={PRIMARY} onClick={() => onRun('stay')}>Re-run on the latest</button>
          {stale.map(st => (
            <button key={st.name} type="button" className="btn btn-sm btn-secondary" data-agent="jupyter-what-changed" onClick={() => onWhatChanged(st)}>
              What changed{stale.length > 1 ? ` in ${st.name}` : ''}
            </button>
          ))}
        </div>
      )}
      <header className="nb-code-head">
        <span className="flex-1 min-w-0 flex items-baseline gap-2.5 flex-wrap">
          {title
            ? <span className="nb-code-title truncate max-w-full">{title}</span>
            : <span className="text-[13px] font-medium text-label-3">{KERNELS[language].label}</span>}
          <span className="text-[12.5px] text-label-2 min-w-0 truncate">
            {pending && <span className="text-orange font-medium">Written by the {cell.author!.agent}. Read it, then approve.</span>}
            {!pending && running && startedAt && <span className="text-blue font-medium">Running · <Elapsed since={startedAt} /></span>}
            {!pending && queued && <span className="text-blue">Waiting for the steps above</span>}
            {!pending && !running && !queued && notRun && <span className="text-orange font-medium" data-agent="jupyter-not-run">Didn’t run: {notRun}</span>}
            {!pending && !running && !queued && !notRun && failed && <span className="text-red font-medium">{cell.status === 'timeout' ? 'Stopped at the time limit' : line ? `Stopped at line ${line}` : 'Stopped with an error'}{edited ? ' · edited since' : ''}</span>}
            {!pending && !running && !queued && !notRun && !failed && edited && <span className="text-label-2" data-agent="jupyter-edited">Edited since it ran: run it to update the result</span>}
          </span>
        </span>
        {pending && <button type="button" className={PRIMARY} data-agent="jupyter-approve" onClick={onApprove}>Approve and run</button>}
        <span className="nb-cell-actions">
          {canFold && (
            <button type="button" className="btn btn-icon w-8 h-8" aria-expanded={showCode} data-agent="jupyter-cell-code"
              aria-label={showCode ? 'Hide this code' : 'Show this code'} title={showCode ? 'Hide this code' : 'Show this code'} onClick={() => setOwnCode(!showCode)}>
              {showCode ? <ChevronDown className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
            </button>
          )}
          <CellMenu onMove={onMove} onDelete={onDelete} more={more} />
        </span>
      </header>
      {showCode
        ? <div className="nb-code-body">
            <CodeEditor id={`code-${cell.id}`} value={cell.source} onChange={onChange} language={language} tables={tables} kernel={kernel}
              onRun={then => { if (!pending) onRun(then); }} onEscape={onEscape} onFocus={onFocus} onSlash={onSlash} errorLine={line}
              placeholder={language === 'python' ? 'Type code, or / for templates and tables' : 'Type R code, or / for templates and tables'} label={`${KERNELS[language].label} code`} />
          </div>
        : <button type="button" className="nb-code-peek" onClick={() => setOwnCode(true)} data-agent="jupyter-cell-peek" aria-label="Show the code">
            <Code2 className="w-3.5 h-3.5 shrink-0 text-label-3" />
            <span className="flex-1 min-w-0 truncate">{peek}</span>
            <span className="shrink-0 font-sans text-[12px] text-label-3">{lines} line{lines === 1 ? '' : 's'}</span>
          </button>}

      {((!running && (cell.status === 'ok' || failed)) || (cell.outputs?.length ?? 0) > 0) && (
        <div className={`nb-code-out space-y-3 ${running ? 'opacity-50' : ''} transition-opacity`} aria-label="Output">
          {!running && cell.status === 'ok' && !edited && !notRun && <RunFacts ms={cell.ms} reads={cell.reads} kept={cell.kept} writes={cell.writes} changes={changes} />}
          {(shownOutputs.length > 0) && <CellOutputs outputs={shownOutputs} ctx={{ ...outputCtx, onShowLine: n => { setOwnCode(true); setTimeout(() => focusLine(ref.current, n), 30); }, fix: failed ? fixButton : null }} />}
          {pin && !running && <div className="flex justify-end"><PinButton pin={pin} agent="jupyter-pin" label={pinnableOutputs(cell.outputs).length > 1 ? 'Pin the whole step' : 'Pin to Dashboard'} /></div>}
        </div>
      )}

      {failed && saveConflict(cell) && (() => {
        const c = saveConflict(cell)!;
        const from = replayFrom(c.name);
        return (
          <div className="mx-4 mb-3 rounded-[14px] bg-orange/10 px-3.5 py-3 flex flex-wrap items-center gap-3 text-sm">
            <span className="flex-1 min-w-[14rem] text-label">
              <b>{c.name}</b> was changed elsewhere (now version {c.now}) while this notebook worked on it. Merge by running your cells again on version {c.now}{from ? `, from cell [${from}]` : ''}: your change is made again on top of theirs.
            </span>
            <button type="button" className={PRIMARY} data-agent="jupyter-merge" onClick={() => onMerge(c.name)}>Re-run on version {c.now}</button>
          </div>
        );
      })()}
      {failed && (fix || fixError || fixes >= MAX_FIXES) && (
        <div className="mx-4 mb-4 space-y-2.5">
          {fixes >= MAX_FIXES && !fix && <p className="text-xs text-label-2">Three suggested fixes didn’t solve it, so the next step is yours.</p>}
          {fixError && <p className="text-xs text-red">{fixError}</p>}
          {fix && (
            <div className="rounded-[16px] bg-well p-3.5 space-y-2.5">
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

/** Scrolls to a line of a cell's code and puts the cursor there. */
function focusLine(cell: HTMLElement | null, line: number) {
  const lines = cell?.querySelectorAll('.cm-line');
  const el = lines?.[line - 1] as HTMLElement | undefined;
  el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  focusEditor(cell, 'end');
}

function TextCell({ cell, selected, onSelect, onChange, onDelete, onMove, more }: { key?: React.Key; more?: MoreAction[]; cell: JupyterCell; selected: boolean; onSelect: () => void; onChange: (s: string) => void; onDelete: () => void; onMove: (by: -1 | 1) => void }) {
  const [editing, setEditing] = useState(!cell.source);
  const done = (el: HTMLElement) => { if (cell.source.trim()) setEditing(false); el.blur(); };
  return (
    <section id={`cell-${cell.id}`} data-cell={cell.id} onMouseDown={onSelect} className={`nb-cell group relative rounded-[18px] ${selected && !editing ? 'nb-cell-selected' : ''}`} aria-label="Text cell">
      <span className="nb-cell-actions absolute right-0 top-0 z-[1] rounded-full bg-canvas/80">
        {!editing && <button type="button" className="btn btn-icon w-8 h-8" aria-label="Edit text" title="Edit" onClick={() => setEditing(true)}><Pencil className="w-4 h-4" /></button>}
        <CellMenu onMove={onMove} onDelete={onDelete} more={more} />
      </span>
      {editing
        ? <div className="space-y-1.5 pt-1.5">
            <textarea autoFocus value={cell.source} onChange={e => onChange(e.target.value)} onBlur={() => cell.source.trim() && setEditing(false)}
              onKeyDown={e => { if ((e.key === 'Enter' && (e.shiftKey || e.metaKey || e.ctrlKey)) || e.key === 'Escape') { e.preventDefault(); done(e.target as HTMLElement); } e.stopPropagation(); }}
              rows={Math.max(3, cell.source.split('\n').length + 1)} placeholder={'# A heading\n\nWhat this part of the analysis shows, in your words.'}
              aria-label="Text" className="nb-prose-edit" />
            <p className="px-1 text-[12px] text-label-3"># heading · ## smaller heading · **bold** · `code` · - list. Shift+Enter to finish.</p>
          </div>
        : <button type="button" className="nb-prose w-full text-left block" data-edit-text onClick={() => setEditing(true)} aria-label="Edit text"><Markdown source={cell.source} /></button>}
    </section>
  );
}

