/**
 * @license
 * SPDX-License-Identifier: BUSL-1.1
 */

import PageBand from '../PageBand';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import GitHubMenu from '../github/GitHubMenu';
import { slug } from '../../github/client';
import { AlertTriangle, ArrowDown, ArrowUp, Check, ChevronDown, ChevronRight, Database, Download, Lock, Play, Plus, RefreshCw, Send, Table as TableIcon, Trash2, Wand2, Workflow, X } from 'lucide-react';
import type { Dataset } from '../../types';
import { EngineApiError, engine, type CatalogDataset, type StoredNotebookMeta } from '../../engine/client';
import { ORIGIN, activeCatalogName, getSyncState } from '../../engine/catalogSync';
import { apiFetch } from '../../utils/api';
import { runBrowserSql } from '../../utils/duckdbBrowser';
import { checkReadOnly, chooseWhere, fromIpynb, newCell, reactiveCells, staleReads, tablesIn, toCsv, toIpynb, type LocalTable, type NotebookCell } from '../../notebook/model';
import Orb from '../Orb';
import WhatChanged from './WhatChanged';
import { mergeCells } from '../../notebook/merge';
import { useCollab, type Peer, peerColor } from '../../notebook/useCollab';
import { PeerChips, PeerTag } from './Presence';
import PinButton, { type PinInput } from '../pins/PinButton';
import { pinHeadlineFor, pinTitle, type NotebookPinResult } from '../../notebook/pins';
import { updateNotebookPins } from '../../utils/workspaceStore';
import LineagePanel from './LineagePanel';
import { OPEN_NOTEBOOK_EVENT, takeOpenRequest } from '../../notebook/navigation';
import { useLiveCatalog } from '../../notebook/useLiveCatalog';

const PRIMARY = 'btn btn-sm bg-label text-canvas hover:opacity-90';
/** The notebook's own origin: its saves are announced to the studio like any other screen's. */
const NB_ORIGIN = `${ORIGIN}-nb`;
const MAX_FIXES = 3;
const SHOWN_ROWS = 100;

type Columns = Record<string, Array<{ name: string; type: string }>>;

/**
 * The notebook: SQL and text cells over every table in the project, in step with the
 * studio. Each SQL cell records which version of each table it read; when the studio,
 * an agent or another notebook moves a table on, the cell says so. Small data the studio
 * already holds runs in the browser (DuckDB), everything else in the cloud engine.
 */
export default function NotebookView({ dataset, active = true }: { dataset: Dataset | null; active?: boolean }) {
  const [catalog, setCatalog] = useState<CatalogDataset[] | null>(null);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [notebooks, setNotebooks] = useState<StoredNotebookMeta[]>([]);
  const [nb, setNb] = useState<{ id: string | null; name: string; revision: number; cells: NotebookCell[]; reactive?: boolean }>({ id: null, name: 'Untitled notebook', revision: 0, cells: [] });
  /** Versions this notebook saved (name → version): never a reason to re-run its own cells. */
  const [ownSaves, setOwnSaves] = useState<Record<string, number>>({});
  const [save, setSave] = useState<'saved' | 'saving' | 'unsaved' | 'conflict' | 'error'>('saved');
  const [columns, setColumns] = useState<Columns>({});
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [running, setRunning] = useState<Record<string, boolean>>({});
  const [ask, setAsk] = useState('');
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [focused, setFocused] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [showLineage, setShowLineage] = useState(false);
  const [changes, setChanges] = useState<{ name: string; from: number | null; to?: number; cell: string | null } | null>(null);
  const dirty = useRef(false);
  // Working together: what a merge starts from, the latest cells and the cell this person is in.
  const baseRef = useRef<NotebookCell[]>([]);
  const cellsRef = useRef<NotebookCell[]>([]);
  const focusedRef = useRef<string | null>(null);

  const heads = useMemo(() => Object.fromEntries((catalog ?? []).map(d => [d.name, d.head])), [catalog]);
  const names = useMemo(() => (catalog ?? []).map(d => d.name), [catalog]);

  // ---- the project's tables, kept current while the notebook is visible ----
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
      setColumns(c => ({ ...c, [d.name]: meta.columns.map(col => ({ name: col.name, type: col.storageType ?? col.type })) }));
    } catch { /* shown without columns */ }
  };

  // ---- open the latest notebook, or start one ----
  /** A .ipynb from GitHub: opened as a new, unsaved notebook (saved here once you change or run it). */
  const openFromFile = async (file: File) => {
    try {
      const doc = JSON.parse(await file.text());
      if (doc?.nbformat !== 4 || !Array.isArray(doc.cells)) throw new Error('That file isn’t a Jupyter notebook (nbformat 4).');
      setNb({ id: null, name: file.name.replace(/\.ipynb$/i, '').slice(0, 120) || 'Imported notebook', revision: 0, cells: fromIpynb(doc), reactive: doc?.metadata?.studio?.reactive === true });
      dirty.current = true;
      setSave('unsaved');
    } catch (err) {
      setNotice((err as Error).message);
    }
  };

  const openNotebook = async (id: string, _quiet = false) => {
    const got = await engine.notebooks.get(id);
    const cells = fromIpynb(got.notebook);
    baseRef.current = cells;
    revisionRef.current = got.revision;
    setNb({ id: got.id, name: got.name, revision: got.revision, cells, reactive: (got.notebook as any)?.metadata?.studio?.reactive === true });
    setSave('saved');
    dirty.current = false;
  };

  // The open notebook, for events that arrive between renders.
  const nbIdRef = useRef<string | null>(null);
  const revisionRef = useRef(0);
  const nbNameRef = useRef('Untitled notebook');
  useEffect(() => { nbIdRef.current = nb.id; revisionRef.current = nb.revision; nbNameRef.current = nb.name; });
  /** "Open this notebook" from elsewhere (Lineage, the studio): open it and show the cell. */
  const handleOpenRequest = async (): Promise<boolean> => {
    const req = takeOpenRequest('sql');
    if (!req) return false;
    await openNotebook(req.id);
    if (req.cell) setTimeout(() => document.getElementById(`sql-${req.cell}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 300);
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
        const list = (await engine.notebooks.list()).filter(n => (n.language ?? 'sql') === 'sql');
        setNotebooks(list);
        if (await handleOpenRequest()) return;
        if (list[0]) { await openNotebook(list[0].id); return; }
      } catch { /* engine away: start a local draft */ }
      const first = activeCatalogName();
      setNb({ id: null, name: 'Untitled notebook', revision: 0, cells: [newCell('sql', first ? `SELECT *\nFROM ${first}\nLIMIT 100` : '')] });
    })();
  }, []);
  // ---- working together: merging saves, live typing, who is here ----
  useEffect(() => { cellsRef.current = nb.cells; focusedRef.current = focused; });
  const [notice, setNotice] = useState<string | null>(null);
  const mergeWithSaved = async (id: string) => {
    try {
      const got = await engine.notebooks.get(id);
      const theirs = fromIpynb(got.notebook);
      const base = baseRef.current;
      const content = (c: NotebookCell) => ({ kind: c.kind, source: c.source, pins: c.pins ?? null, author: c.author ?? null, ran: c.output?.ranAt ?? null });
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
    notebookId: nb.id, kind: 'sql', focusedCell: focused, active,
    onCellEdit: (cellId, source) => {
      if (cellId === focusedRef.current) return;
      setNb(n => ({ ...n, cells: n.cells.map(c => (c.id === cellId ? { ...c, source } : c)) }));
      baseRef.current = baseRef.current.map(c => (c.id === cellId ? { ...c, source } : c));
    },
  });

  useLiveCatalog(() => void refreshCatalog(), {
    origin: NB_ORIGIN,
    onNotebookSaved: e => {
      if (!e.notebookId || e.notebookId !== nbIdRef.current || (e.revision ?? 0) <= revisionRef.current) return;
      if (dirty.current) void mergeWithSaved(e.notebookId);
      else void openNotebook(e.notebookId, true);
    },
  });



  const deleteNotebook = async () => {
    if (!nb.id) { setNb({ id: null, name: 'Untitled notebook', revision: 0, cells: [newCell('sql')] }); setConfirmDelete(false); return; }
    await engine.notebooks.remove(nb.id);
    const rest = notebooks.filter(n => n.id !== nb.id);
    setNotebooks(rest);
    setConfirmDelete(false);
    dirty.current = false;
    if (rest[0]) await openNotebook(rest[0].id);
    else setNb({ id: null, name: 'Untitled notebook', revision: 0, cells: [newCell('sql')] });
  };

  // ---- autosave (revision-checked: never overwrites a save made elsewhere) ----
  const change = (fn: (cells: NotebookCell[]) => NotebookCell[], name?: string) => {
    dirty.current = true;
    setSave('unsaved');
    setNb(n => ({ ...n, cells: fn(n.cells), ...(name !== undefined ? { name } : {}) }));
  };
  useEffect(() => {
    if (!dirty.current || save === 'conflict') return;
    const t = setTimeout(async () => {
      dirty.current = false;
      setSave('saving');
      try {
        const saving = nb.cells;
        const doc = toIpynb(saving, { reactive: nb.reactive });
        const meta = nb.id
          ? await engine.notebooks.save(nb.id, nb.name, doc, nb.revision, NB_ORIGIN)
          : await engine.notebooks.create(nb.name, doc, NB_ORIGIN);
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


  // ---- running ----
  const local = (): LocalTable | null => {
    const s = getSyncState();
    const name = activeCatalogName();
    return dataset && name && s.state === 'synced' && s.name === name ? { name, version: s.version, rows: dataset.rows } : null;
  };

  const runCell = async (cell: NotebookCell) => {
    if (cell.kind !== 'sql') return;
    const problem = checkReadOnly(cell.source);
    if (problem) { change(cs => cs.map(c => c.id === cell.id ? { ...c, error: problem, output: undefined } : c)); return; }
    setRunning(r => ({ ...r, [cell.id]: true }));
    const tables = tablesIn(cell.source, names);
    const pins = cell.pins ?? {};
    let where = chooseWhere(tables, local(), heads, pins);
    try {
      let out;
      if (where === 'browser') {
        try {
          const l = local()!;
          const r = await runBrowserSql(cell.source, { [l.name]: l.rows }, 1000);
          out = { columns: r.columns, types: r.types, rows: r.rows, truncated: r.truncated, total: r.total, read: { [l.name]: l.version }, ms: r.ms, where: 'browser' as const };
        } catch (err) {
          if (/syntax|Binder|Catalog|Parser|Conversion/i.test(String((err as Error)?.message))) throw err;
          console.warn('Browser SQL unavailable, running in the cloud instead:', err);
          where = 'cloud';  // DuckDB couldn't start in this browser: run it in the cloud instead
        }
      }
      if (where === 'cloud') {
        const r = await engine.catalog.query({ sql: cell.source, limit: 1000, versions: pins, origin: NB_ORIGIN });
        out = { columns: r.columns, types: r.types, rows: r.rows, truncated: r.truncated, read: r.read, ms: r.ms, where: 'cloud' as const };
      }
      change(cs => cs.map(c => c.id === cell.id ? { ...c, output: { ...out!, rows: out!.rows.slice(0, 1000), ranAt: new Date().toISOString() }, error: undefined } : c));
      // Pins of this cell on the Dashboard take the new result.
      const res = sqlPinResult({ ...cell, output: { ...out!, ranAt: new Date().toISOString() } }, nbNameRef.current, null);
      if (res) void updateNotebookPins(nbIdRef.current, cell.id, res, pinHeadlineFor(res)).catch(() => undefined);
    } catch (err) {
      const message = String((err as Error)?.message || err).split('\n').slice(0, 4).join('\n');
      change(cs => cs.map(c => c.id === cell.id ? { ...c, error: message } : c));
    } finally {
      setRunning(r => ({ ...r, [cell.id]: false }));
    }
  };

  // ---- reactive cells: re-run the cells that read a table changed elsewhere ----
  const affected = useMemo(() => reactiveCells(nb.cells, heads, ownSaves).filter(c => !c.author || c.author.approved), [nb.cells, heads, ownSaves]);
  const rerunAffected = async () => { for (const c of affected) await runCell(c); };
  const autoTried = useRef<{ at: number[]; tried: Set<string> }>({ at: [], tried: new Set() });
  useEffect(() => {
    if (!nb.reactive || !affected.length || Object.values(running).some(Boolean)) return;
    const key = affected.map(c => `${c.id}:${Object.keys(c.output?.read ?? {}).map(n => heads[n]).join(',')}`).join('|');
    if (autoTried.current.tried.has(key)) return;
    const t = setTimeout(() => {
      const now = Date.now();
      autoTried.current.at = autoTried.current.at.filter(x => now - x < 60_000);
      if (autoTried.current.at.length >= 3) return;          // the tables keep changing: wait for the person
      autoTried.current.at.push(now);
      autoTried.current.tried.add(key);
      void rerunAffected();
    }, 800);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nb.reactive, affected, running]);

  const runAll = async () => {
    for (const c of nb.cells) if (c.kind === 'sql' && (!c.author || c.author.approved)) await runCell(c);
  };

  // ---- the agents: write or fix SQL from plain English (they write SQL; numbers come from running it) ----
  const schemaText = () => (catalog ?? []).map(d => {
    const cols = columns[d.name];
    return `${d.name}${cols ? `(${cols.map(c => `${c.name} ${c.type}`).join(', ')})` : ''}`;
  }).join('\n');

  const askAgents = async (payload: Record<string, unknown>) => {
    await Promise.all((catalog ?? []).map(d => loadColumns(d)));
    const res = await apiFetch('/api/sql-assistant', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ dialect: 'duckdb', schema: schemaText(), ...payload }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.sql) throw new Error(data.error || 'The agents couldn’t write a query for that.');
    return { sql: String(data.sql).trim().replace(/;\s*$/, ''), explanation: String(data.explanation ?? '') };
  };

  const submitAsk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ask.trim()) return;
    setAsking(true); setAskError(null);
    try {
      collab.setAgent('SQL Analyst');
      const { sql } = await askAgents({ question: ask.trim() });
      change(cs => [...cs, { ...newCell('sql', sql), author: { agent: 'SQL Analyst', approved: false } }]);
      setAsk('');
    } catch (err) {
      setAskError((err as Error).message);
    } finally { setAsking(false); collab.setAgent(null); }
  };

  // ---- saving a result as a dataset (a new version, recorded as made in a notebook) ----
  /**
   * Saves a query's full result as a version. If the table moved on meanwhile and the query reads
   * it, it simply runs again on the newest version (that's the merge); if it doesn't read it, saving
   * would replace someone's newer version, so the person chooses (`replace`).
   */
  const saveAs = async (cell: NotebookCell, name: string, label: string, replace = false) => {
    const body = (base: number | null) => ({ sql: cell.source, limit: 1, versions: cell.pins ?? {}, save_as: name, save_base: base,
      save_label: label || 'Saved from a notebook query', origin: NB_ORIGIN, force: replace });
    const existing = catalog?.find(d => d.name === name);
    let r;
    try {
      r = await engine.catalog.query(body(existing ? existing.head : null));
    } catch (err) {
      if (!(err instanceof EngineApiError && err.code === 'version_conflict')) throw err;
      const now = await engine.catalog.dataset(name) as CatalogDataset;
      if (!tablesIn(cell.source, [name]).length || cell.pins?.[name] !== undefined) {
        throw Object.assign(new Error(`${name} was changed elsewhere (now version ${now.head}${now.current ? `, “${now.current.label}”` : ''}). This query doesn’t read it, so saving would replace that version.`), { code: 'replace_needed' });
      }
      r = await engine.catalog.query(body(now.head));
    }
    await refreshCatalog();
    setOwnSaves(o => ({ ...o, [r.saved!.name]: r.saved!.version }));
    return r.saved!;
  };

  if (engineError && !catalog) {
    return (
      <div className="card p-8 text-center space-y-3">
        <Database className="w-8 h-8 mx-auto text-label-3" />
        <p className="text-label font-medium">The notebook needs the analysis engine.</p>
        <p className="text-sm text-label-2">{engineError}</p>
        <button type="button" className="btn btn-secondary" onClick={() => void refreshCatalog()}><RefreshCw className="w-4 h-4" /> Try again</button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header, in the studio's step style, over the living colour band */}
      <div className="relative isolate flex flex-wrap items-end gap-4 pt-2">
        <PageBand tone="sql" />
        <div className="flex-1 min-w-[18rem] space-y-2">
          <p className="text-[13px] font-semibold tracking-[0.12em] text-label-2">SQL NOTEBOOK</p>
          <label htmlFor="nb-name" className="sr-only">Notebook name</label>
          <input id="nb-name" data-agent="notebook-name" value={nb.name} onChange={e => change(cs => cs, e.target.value)}
            className="w-full bg-transparent font-display font-semibold text-[34px] sm:text-[44px] leading-tight tracking-tight text-label outline-none focus:bg-fill rounded-xl px-1 -mx-1" />
          <p className="text-label-2 text-[17px] leading-relaxed max-w-3xl">SQL on every table in this project, always at its latest version. Results you save appear in the studio, and the studio’s changes appear here.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className={`inline-flex items-center gap-1.5 h-[30px] px-3 rounded-full text-[13px] font-medium ${save === 'conflict' || save === 'error' ? 'bg-orange/10 text-orange' : 'bg-blue/10 text-blue'}`}>
            <RefreshCw className="w-3.5 h-3.5" />
            {save === 'saving' ? 'Saving…' : save === 'unsaved' ? 'Unsaved' : save === 'conflict' ? 'Changed elsewhere' : save === 'error' ? 'Not saved' : 'In sync'}
          </span>
          <PeerChips peers={collab.peers} />
          <span className="inline-flex items-center gap-1.5 h-[30px] px-3 rounded-full bg-fill text-[13px] font-medium text-label"><Lock className="w-3.5 h-3.5" /> Read-only · DuckDB</span>
          <label className="sr-only" htmlFor="nb-pick">Open a notebook</label>
          <select id="nb-pick" data-agent="notebook-open" className="h-[30px] rounded-full bg-fill px-3 text-[13px] font-medium text-label"
            value={nb.id ?? ''} onChange={e => { if (e.target.value === '__new') setNb({ id: null, name: 'Untitled notebook', revision: 0, cells: [newCell('sql')] }); else if (e.target.value) void openNotebook(e.target.value); }}>
            {!nb.id && <option value="">{nb.name}</option>}
            {notebooks.map(n => <option key={n.id} value={n.id}>{n.name}</option>)}
            <option value="__new">New notebook</option>
          </select>
          {confirmDelete
            ? <span className="inline-flex items-center gap-1.5">
                <button type="button" className="btn btn-sm bg-red text-white" onClick={() => void deleteNotebook()}>Delete notebook</button>
                <button type="button" className="btn btn-sm btn-secondary" onClick={() => setConfirmDelete(false)}>Cancel</button>
              </span>
            : <button type="button" className="btn btn-icon w-[30px] h-[30px]" aria-label="Delete this notebook" onClick={() => setConfirmDelete(true)}><Trash2 className="w-4 h-4" /></button>}
          <GitHubMenu agent="notebook"
            open={{ title: 'Open a SQL notebook from GitHub', accept: /\.ipynb$/i, onPick: openFromFile }}
            save={{ title: 'Save the notebook to GitHub', defaultPath: `notebooks/${slug(nb.name, 'notebook')}.ipynb`, defaultMessage: `Save SQL notebook “${nb.name}”`,
              build: path => [{ path: /\.ipynb$/i.test(path) ? path : `${path}.ipynb`, content: `${JSON.stringify(toIpynb(nb.cells, { reactive: nb.reactive }), null, 1)}\n` }] }} />
          <button type="button" className="btn btn-sm btn-secondary" data-agent="notebook-add-sql" onClick={() => change(cs => [...cs, newCell('sql')])}><Plus className="w-3.5 h-3.5" /> SQL</button>
          <button type="button" className="btn btn-sm btn-secondary" data-agent="notebook-add-text" onClick={() => change(cs => [...cs, newCell('text')])}><Plus className="w-3.5 h-3.5" /> Text</button>
          <button type="button" className="btn btn-sm btn-secondary" data-agent="notebook-lineage-open" aria-pressed={showLineage} onClick={() => setShowLineage(v => !v)}><Workflow className="w-3.5 h-3.5" /> Lineage</button>
          <button type="button" className={PRIMARY} data-agent="notebook-run-all" onClick={() => void runAll()}><Play className="w-3.5 h-3.5 fill-current" /> Run all</button>
        </div>
      </div>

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
        {/* In this project */}
        <aside className="card p-5 flex-[1_1_260px] max-w-[300px] space-y-4" aria-label="Tables in this project">
          <p className="text-xs font-semibold tracking-[0.12em] text-label-2">TABLES</p>
          {!catalog && <p className="text-sm text-label-2 flex items-center gap-2"><Orb state="connecting" label="Loading" /> Loading…</p>}
          {catalog?.length === 0 && <p className="text-sm text-label-2">No tables yet. Import data in the studio and it appears here.</p>}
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
                    <ul className="space-y-1 font-mono text-[12px]">
                      {(columns[d.name] ?? []).map(c => (
                        <li key={c.name} className="flex justify-between gap-2"><span className="truncate text-label">{c.name}</span><span className="text-label-3">{c.type}</span></li>
                      ))}
                    </ul>
                    <span className="flex flex-wrap gap-2">
                      {focused && (
                        <button type="button" className="btn btn-sm btn-secondary" onClick={() => change(cs => cs.map(c => c.id === focused ? { ...c, source: `${c.source}${c.source && !/\s$/.test(c.source) ? ' ' : ''}${d.name}` } : c))}>Insert name</button>
                      )}
                      <button type="button" className="btn btn-sm btn-secondary" data-agent="notebook-table-history" onClick={() => setChanges({ name: d.name, from: null, cell: null })}>History</button>
                    </span>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </aside>

        {/* Cells */}
        <div className="flex-[999_1_560px] min-w-0 space-y-3.5">
          {showLineage && <LineagePanel origin={NB_ORIGIN} onClose={() => setShowLineage(false)} />}
          {affected.length > 0 && !Object.values(running).some(Boolean) && (
            <div role="status" className="rounded-2xl bg-orange/10 px-4 py-3 flex flex-wrap items-center gap-3 text-sm" data-agent="notebook-reactive">
              <RefreshCw className="w-4 h-4 text-orange shrink-0" />
              <span className="flex-1 min-w-[16rem] text-label">
                {affected.length} cell{affected.length === 1 ? '' : 's'} read{affected.length === 1 ? 's' : ''} a table that changed elsewhere.
              </span>
              <button type="button" className={PRIMARY} data-agent="notebook-rerun-affected" onClick={() => void rerunAffected()}>Re-run {affected.length === 1 ? 'it' : 'them'}</button>
              <label className="inline-flex items-center gap-1.5 text-[13px] text-label-2 cursor-pointer select-none">
                <input type="checkbox" className="accent-[var(--blue)]" checked={!!nb.reactive} data-agent="notebook-reactive-auto"
                  onChange={e => { const on = e.target.checked; dirty.current = true; setSave('unsaved'); setNb(n => ({ ...n, reactive: on })); }} /> Re-run automatically
              </label>
            </div>
          )}
          {changes && changes.cell === null && (
            <WhatChanged name={changes.name} from={changes.from} to={changes.to} language="sql" onClose={() => setChanges(null)} />
          )}
          {nb.cells.map((cell, i) => <React.Fragment key={cell.id}>{cell.kind === 'text'
            ? <TextCell cell={cell} onChange={src => { change(cs => cs.map(c => c.id === cell.id ? { ...c, source: src } : c)); collab.sendEdit(cell.id, src); }}
                onDelete={() => change(cs => cs.filter(c => c.id !== cell.id))} onMove={by => change(cs => move(cs, i, by))} />
            : <SqlCell cell={cell} heads={heads} running={!!running[cell.id]} names={names}
                onFocus={() => setFocused(cell.id)}
                onChange={src => { change(cs => cs.map(c => c.id === cell.id ? { ...c, source: src } : c)); collab.sendEdit(cell.id, src); }}
                peers={collab.inCell(cell.id)}
                onRun={() => void runCell(cell)}
                onApprove={() => { const approved = { ...cell, author: { ...cell.author!, approved: true } }; change(cs => cs.map(c => c.id === cell.id ? approved : c)); void runCell(approved); }}
                onPin={pins => change(cs => cs.map(c => c.id === cell.id ? { ...c, pins: { ...(c.pins ?? {}), ...pins } } : c))}
                onUnpinAndRun={() => { const next = { ...cell, pins: {} }; change(cs => cs.map(c => c.id === cell.id ? next : c)); void runCell(next); }}
                onDelete={() => change(cs => cs.filter(c => c.id !== cell.id))} onMove={by => change(cs => move(cs, i, by))}
                onFix={async () => askAgents({ fix: { sql: cell.source, error: cell.error } })}
                onApplyFix={sql => { const next = { ...cell, source: sql }; change(cs => cs.map(c => c.id === cell.id ? next : c)); void runCell(next); }}
                onSaveAs={(name, label, replace) => saveAs(cell, name, label, replace)}
                pin={(() => {
                  const res = sqlPinResult(cell, nb.name, i + 1);
                  return res ? { title: pinTitle(cell.source, nb.name, i + 1), headline: pinHeadlineFor(res),
                    view: { kind: 'notebook' as const, notebookId: nb.id, cellId: cell.id, language: 'sql' as const }, capability: 'notebook.cell', params: {}, result: res } : null;
                })()}
                onWhatChanged={st => setChanges({ name: st.name, from: st.from, to: st.to, cell: cell.id })} />}
            {changes?.cell === cell.id && (
              <WhatChanged name={changes.name} from={changes.from} to={changes.to} language="sql" onClose={() => setChanges(null)} />
            )}
          </React.Fragment>)}

          {nb.cells.length === 0 && <p className="text-label-2 text-sm text-center py-6">Add a SQL or text cell to begin.</p>}

          <form onSubmit={submitAsk} className="card rounded-full flex items-center gap-2.5 py-2 pr-2 pl-5">
            <label htmlFor="nb-ask" className="sr-only">Ask the agents</label>
            <input id="nb-ask" data-agent="notebook-ask" value={ask} onChange={e => setAsk(e.target.value)} placeholder="Ask the agents to write a query, for example: revenue by region this year"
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

function move(cells: NotebookCell[], i: number, by: -1 | 1): NotebookCell[] {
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

function SqlCell({ cell, heads, running, names, onFocus, onChange, onRun, onApprove, onPin, onUnpinAndRun, onDelete, onMove, onFix, onApplyFix, onSaveAs, onWhatChanged, pin, peers }: {
  key?: React.Key; cell: NotebookCell; heads: Record<string, number>; running: boolean; names: string[];
  onFocus: () => void; onChange: (s: string) => void; onRun: () => void; onApprove: () => void;
  onPin: (pins: Record<string, number>) => void; onUnpinAndRun: () => void; onDelete: () => void; onMove: (by: -1 | 1) => void;
  onFix: () => Promise<{ sql: string; explanation: string }>; onApplyFix: (sql: string) => void;
  onSaveAs: (name: string, label: string, replace?: boolean) => Promise<{ name: string; version: number; rows: number }>;
  onWhatChanged: (s: { name: string; from: number; to: number }) => void;
  pin: PinInput | null;
  peers: Peer[];
}) {
  const stale = staleReads(cell, heads);
  const pending = cell.author && !cell.author.approved;
  const [fix, setFix] = useState<{ sql: string; explanation: string } | null>(null);
  const [fixing, setFixing] = useState(false);
  const [fixError, setFixError] = useState<string | null>(null);
  const [fixes, setFixes] = useState(0);
  const [saving, setSaving] = useState<{ name: string; label: string } | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const out = cell.output;
  const pinned = Object.entries(cell.pins ?? {});

  const askFix = async () => {
    setFixing(true); setFixError(null);
    try { setFix(await onFix()); setFixes(n => n + 1); } catch (err) { setFixError((err as Error).message); } finally { setFixing(false); }
  };

  const [needsReplace, setNeedsReplace] = useState(false);
  const doSave = async (replace = false) => {
    if (!saving) return;
    setSaveError(null); setNeedsReplace(false);
    try {
      const r = await onSaveAs(saving.name.trim(), saving.label.trim(), replace);
      setSaved(`Saved as ${r.name} version ${r.version} (${r.rows.toLocaleString()} rows). It’s now in the studio.`);
      setSaving(null);
    } catch (err) {
      setSaveError((err as Error).message);
      setNeedsReplace((err as { code?: string }).code === 'replace_needed');
    }
  };

  const download = () => {
    if (!out) return;
    const blob = new Blob([toCsv(out.columns, out.rows)], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'query-result.csv'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };

  return (
    <section className={`card !rounded-[18px] overflow-hidden relative ${pending ? 'ring-[1.5px] ring-purple/40' : ''}`} aria-label="SQL cell"
      style={peers.length ? { boxShadow: `0 0 0 1.5px ${peerColor(peers[0].tab)}` } : undefined}>
      {peers.length > 0 && <PeerTag peers={peers} />}
      {stale.length > 0 && (
        <div className="flex flex-wrap items-center gap-2.5 px-4 py-3 bg-orange/10 text-sm">
          <AlertTriangle className="w-4 h-4 text-orange shrink-0" />
          <span className="flex-1 min-w-[14rem] text-label">
            {stale.map(s => <React.Fragment key={s.name}><b>{s.name}</b> changed since this cell ran: v{s.from} → v{s.to}. </React.Fragment>)}
          </span>
          <button type="button" className={PRIMARY} onClick={onRun}>Re-run on the latest</button>
          <button type="button" className="btn btn-sm btn-secondary" onClick={() => onPin(Object.fromEntries(stale.map(s => [s.name, s.from])))}>Keep {stale.map(s => `v${s.from}`).join(', ')}</button>
          {stale.map(st => (
            <button key={st.name} type="button" className="btn btn-sm btn-secondary" data-agent="notebook-what-changed-open" onClick={() => onWhatChanged(st)}>
              What changed{stale.length > 1 ? ` in ${st.name}` : ''}
            </button>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2.5 px-4 py-2.5 border-b border-separator text-[13px] text-label-2">
        <span className="inline-flex items-center h-[22px] px-2.5 rounded-full bg-orange/10 text-orange text-xs font-semibold">SQL</span>
        {pending && <span className="text-purple font-medium">Written by the {cell.author!.agent}</span>}
        {!pending && running && <span className="inline-flex items-center gap-1.5"><Orb state="working" label="Running" /> Running…</span>}
        {!pending && !running && out && !cell.error && (
          <span className="inline-flex items-center gap-1 text-green">
            <Check className="w-3.5 h-3.5" /> {out.ms} ms · ran in {out.where === 'browser' ? 'the browser' : 'the cloud'}
            {Object.keys(out.read).length > 0 && <> · used {Object.entries(out.read).map(([n, v]) => `${n} v${v}`).join(', ')}</>}
          </span>
        )}
        {!running && cell.error && <span className="text-red">Error</span>}
        {pinned.length > 0 && (
          <button type="button" className="text-blue hover:underline" onClick={onUnpinAndRun} title="Use the latest versions again">Kept at {pinned.map(([n, v]) => `${n} v${v}`).join(', ')}</button>
        )}
        <span className="ml-auto flex items-center">
          {pending
            ? <>
                <button type="button" className={PRIMARY} data-agent="notebook-approve" onClick={onApprove}>Approve and run</button>
              </>
            : <button type="button" className="btn btn-icon w-8 h-8" aria-label="Run cell" data-agent="notebook-run-cell" onClick={onRun} disabled={running}><Play className="w-4 h-4 fill-current" /></button>}
          <CellMenu onMove={onMove} onDelete={onDelete} />
        </span>
      </div>
      <label className="sr-only" htmlFor={`sql-${cell.id}`}>SQL</label>
      <textarea id={`sql-${cell.id}`} value={cell.source} onChange={e => onChange(e.target.value)} onFocus={onFocus} spellCheck={false}
        onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); if (!pending) onRun(); } }}
        placeholder={names[0] ? `SELECT * FROM ${names[0]} LIMIT 100` : 'SELECT …'}
        rows={Math.max(3, cell.source.split('\n').length)}
        className="block w-full resize-y bg-transparent px-[18px] py-4 font-mono text-[13px] leading-[1.65] text-label outline-none" />

      {cell.error && !running && (
        <div className="mx-[18px] mb-4 rounded-[18px] bg-well p-3.5 space-y-2.5">
          <p className="text-sm text-red whitespace-pre-wrap">{cell.error}</p>
          {!fix && fixes < MAX_FIXES && (
            <button type="button" className="btn btn-sm btn-secondary" onClick={askFix} disabled={fixing} aria-busy={fixing} data-agent="notebook-fix">
              {fixing ? <><Orb state="working" label="Fixing" /> Looking…</> : <><Wand2 className="w-3.5 h-3.5" /> Fix it</>}
            </button>
          )}
          {fixes >= MAX_FIXES && !fix && <p className="text-xs text-label-2">Three fixes didn’t solve it, so the next step is yours.</p>}
          {fixError && <p className="text-xs text-red">{fixError}</p>}
          {fix && (
            <div className="space-y-2.5">
              {fix.explanation && <p className="text-sm text-label">{fix.explanation}</p>}
              <div className="rounded-xl overflow-hidden bg-raised font-mono text-[12.5px]">
                <pre className="px-3 py-1.5 bg-red/[0.07] text-red whitespace-pre-wrap">{cell.source.split('\n').map(l => `− ${l}`).join('\n')}</pre>
                <pre className="px-3 py-1.5 bg-green/[0.09] text-green whitespace-pre-wrap">{fix.sql.split('\n').map(l => `+ ${l}`).join('\n')}</pre>
              </div>
              <div className="flex gap-2">
                <button type="button" className={PRIMARY} onClick={() => { onApplyFix(fix.sql); setFix(null); }}>Apply and run</button>
                <button type="button" className="btn btn-sm btn-secondary" onClick={() => setFix(null)}>Dismiss</button>
              </div>
            </div>
          )}
        </div>
      )}

      {out && !cell.error && (
        <>
          <div className="px-[18px] pb-3 overflow-x-auto max-h-[420px] overflow-y-auto">
            <table className="min-w-full text-sm">
              <thead className="sticky top-0 bg-raised">
                <tr className="text-left text-[13px] text-label-2">
                  {out.columns.map((c, i) => <th key={c} className="py-2 pr-4 font-medium whitespace-nowrap">{c} <span className="font-normal text-label-3 text-xs">{out.types[i]}</span></th>)}
                </tr>
              </thead>
              <tbody>
                {out.rows.slice(0, SHOWN_ROWS).map((r, i) => (
                  <tr key={i} className="border-t border-separator">
                    {out.columns.map(c => <td key={c} className="py-2 pr-4 whitespace-nowrap tabular-nums text-label">{fmt(r[c])}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center gap-2 px-[18px] py-3 border-t border-separator">
            <span className="text-[13px] text-label-2 mr-auto">
              {out.total != null ? `${out.total.toLocaleString()} row${out.total === 1 ? '' : 's'}` : `${out.rows.length.toLocaleString()}${out.truncated ? '+' : ''} row${out.rows.length === 1 && !out.truncated ? '' : 's'}`}
              {out.rows.length > SHOWN_ROWS ? ` · showing ${SHOWN_ROWS}` : ''}
            </span>
            {pin && <PinButton pin={pin} agent="notebook-pin" />}
            <button type="button" className={PRIMARY} data-agent="notebook-save-dataset" onClick={() => { setSaved(null); setSaving({ name: Object.keys(out.read)[0] ?? 'result', label: '' }); }}>Save as dataset</button>
            <button type="button" className="btn btn-icon w-8 h-8" aria-label="Download CSV" onClick={download}><Download className="w-4 h-4" /></button>
          </div>
          {saving && (
            <div className="mx-[18px] mb-4 rounded-[18px] bg-well p-3.5 flex flex-wrap items-end gap-2.5">
              <div className="space-y-1">
                <label htmlFor={`save-name-${cell.id}`} className="text-xs font-medium text-label-2">Table name</label>
                <input id={`save-name-${cell.id}`} className="field h-9 w-48 font-mono text-sm" value={saving.name} onChange={e => setSaving({ ...saving, name: e.target.value })} />
              </div>
              <div className="space-y-1 flex-1 min-w-[12rem]">
                <label htmlFor={`save-label-${cell.id}`} className="text-xs font-medium text-label-2">What changed</label>
                <input id={`save-label-${cell.id}`} className="field h-9 w-full text-sm" placeholder="Kept customers from 2026" value={saving.label} onChange={e => setSaving({ ...saving, label: e.target.value })} />
              </div>
              <button type="button" className={PRIMARY} onClick={() => void doSave()}>Save</button>
              <button type="button" className="btn btn-icon w-8 h-8" aria-label="Cancel" onClick={() => setSaving(null)}><X className="w-4 h-4" /></button>
              <p className="w-full text-xs text-label-2">An existing name gets a new version (it builds on the latest; nothing is overwritten). The full result is saved, not only the rows shown.</p>
              {saveError && <p className={`w-full text-xs ${needsReplace ? 'text-orange' : 'text-red'}`}>{saveError}</p>}
              {needsReplace && (
                <span className="w-full flex flex-wrap gap-2">
                  <button type="button" className={PRIMARY} data-agent="notebook-save-replace" onClick={() => void doSave(true)}>Replace it</button>
                  <button type="button" className="btn btn-sm btn-secondary" onClick={() => { setSaving({ ...saving, name: `${saving.name}_2` }); setNeedsReplace(false); setSaveError(null); }}>Save as a new name</button>
                </span>
              )}
            </div>
          )}
          {saved && <p role="status" className="mx-[18px] mb-4 text-sm text-green">{saved}</p>}
        </>
      )}
    </section>
  );
}

function TextCell({ cell, onChange, onDelete, onMove }: { key?: React.Key; cell: NotebookCell; onChange: (s: string) => void; onDelete: () => void; onMove: (by: -1 | 1) => void }) {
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

/** A small, safe subset of Markdown: headings, bold, and paragraphs. */
function renderText(src: string) {
  return src.split(/\n{2,}/).map((block, i) => {
    const h = block.match(/^(#{1,3})\s+(.*)$/);
    const inline = (t: string) => t.split(/(\*\*[^*]+\*\*)/g).map((part, j) => part.startsWith('**') && part.endsWith('**') ? <b key={j}>{part.slice(2, -2)}</b> : <React.Fragment key={j}>{part}</React.Fragment>);
    if (h) {
      const size = h[1].length === 1 ? 'text-[26px]' : h[1].length === 2 ? 'text-[21px]' : 'text-[17px]';
      return <p key={i} className={`font-display font-semibold ${size} text-label`}>{inline(h[2])}</p>;
    }
    return <p key={i} className="text-[15px] leading-relaxed text-label-2 whitespace-pre-wrap">{inline(block)}</p>;
  });
}

function fmt(v: unknown): string {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'number') return Number.isInteger(v) ? v.toLocaleString() : v.toLocaleString(undefined, { maximumFractionDigits: 6 });
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
}

/** A SQL cell's result table, ready to pin (null before it has run). */
function sqlPinResult(cell: NotebookCell, notebookName: string, cellNo: number | null): NotebookPinResult | null {
  const out = cell.output;
  if (!out || cell.error || !out.columns.length) return null;
  return { outputs: [{ kind: 'table', columns: out.columns, rows: out.rows.slice(0, 50), total: out.total ?? out.rows.length }],
    code: cell.source, language: 'sql', reads: out.read, notebookName, cellNo, ranAt: out.ranAt };
}
