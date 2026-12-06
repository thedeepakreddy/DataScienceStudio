/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// History: every saved version of the dataset on screen (as a timeline you can step back along),
// every analysis run, the versions made on other devices, backing up or moving the workspace, and
// clearing it. Everything here is read from this browser's storage and the engine's catalog.
import React, { useEffect, useRef, useState } from 'react';
import Orb, { Loading } from './Orb';
import { Icon } from './icons/Icon';
import { Group, GroupTitle, Row, SidePanel, StatusPill } from './sheet/SheetKit';
import { DatasetVersion, RunRecord, listRuns, listVersions } from '../utils/workspaceStore';
import { requestOpenNotebook } from '../notebook/navigation';
import TableHistory from './engine/TableHistory';

const RUN_KIND_LABEL: Record<RunRecord['kind'], string> = {
  'ai-advisory': 'AI advisory',
  'model-training': 'Model',
  'hypothesis-test': 'Statistics',
  'ab-test': 'A/B test',
  'quality-audit': 'Quality audit',
  'sql-query': 'SQL',
  regression: 'Regression',
  forecast: 'Forecast',
  power: 'Sample size',
  'deep-eda': 'Deep analysis',
  engine: 'Analysis',
  other: 'Run',
};

/** How many versions and runs show before "Show all". */
const FIRST = 8;

export function when(ts: number, today = new Date()) {
  const d = new Date(ts);
  const sameDay = d.toDateString() === today.toDateString();
  return sameDay
    ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

interface HistorySheetProps {
  onClose: () => void;
  datasetId: string | null;
  activeVersionId: string | null;
  onUseVersion: (version: DatasetVersion) => void;
  onClear: () => Promise<void>;
  onExport: () => Promise<void>;
  onImport: (file: File) => Promise<{ versions: number; runs: number; models: number }>;
  storageError: string | null;
}

type NotebookParams = { source?: string; notebookId?: string | null; cellId?: string | null };

/** Saved versions of the current dataset and the history of analysis runs. */
export default function HistorySheet({ onClose, datasetId, activeVersionId, onUseVersion, onClear, onExport, onImport, storageError }: HistorySheetProps) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [transfer, setTransfer] = useState<{ busy?: 'export' | 'import'; message?: string; error?: string }>({});
  const [pendingImport, setPendingImport] = useState<File | null>(null);
  const [versions, setVersions] = useState<DatasetVersion[] | null>(null);
  const [runs, setRuns] = useState<RunRecord[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [allVersions, setAllVersions] = useState(false);
  const [allRuns, setAllRuns] = useState(false);

  useEffect(() => {
    let cancelled = false;
    Promise.all([datasetId ? listVersions(datasetId) : Promise.resolve([]), listRuns(50)])
      .then(([v, r]) => { if (!cancelled) { setVersions(v.reverse()); setRuns(r); } })
      .catch(err => { if (!cancelled) setLoadError(err?.message || 'Could not read saved work.'); });
    return () => { cancelled = true; };
  }, [datasetId, activeVersionId]);

  const runExport = async () => {
    setTransfer({ busy: 'export' });
    try {
      await onExport();
      setTransfer({ message: 'Workspace exported.' });
    } catch (err: any) {
      setTransfer({ error: `Export failed: ${err?.message || err}` });
    }
  };

  // Importing replaces everything saved in this browser, so it is confirmed here first.
  const runImport = async (file: File) => {
    setPendingImport(null);
    setTransfer({ busy: 'import' });
    try {
      const c = await onImport(file);
      const n = (k: number, w: string) => `${k} ${w}${k === 1 ? '' : 's'}`;
      setTransfer({ message: `Imported ${n(c.versions, 'version')}, ${n(c.runs, 'run')} and ${n(c.models, 'model file')}.` });
    } catch (err: any) {
      setTransfer({ error: err?.message || String(err) });
    } finally {
      if (fileInput.current) fileInput.current.value = '';
    }
  };
  const cancelImport = () => { setPendingImport(null); if (fileInput.current) fileInput.current.value = ''; };

  const versionNumber = (id: string | null) => {
    if (!id || !versions) return null;
    const i = versions.length - versions.findIndex(v => v.id === id);
    return i > versions.length ? null : i;
  };

  const error = storageError || loadError;
  const shownVersions = allVersions ? versions ?? [] : (versions ?? []).slice(0, FIRST);
  const shownRuns = allRuns ? runs ?? [] : (runs ?? []).slice(0, FIRST);
  const showAll = (n: number, on: boolean, set: (v: boolean) => void, agent: string) => n > FIRST && (
    <button type="button" className="text-xs font-medium text-blue hover:underline" onClick={() => set(!on)} data-agent={agent}>
      {on ? 'Show fewer' : `Show all ${n}`}
    </button>
  );

  return (
    <SidePanel labelId="history-title" title="History" agent="history-panel" onClose={onClose}
      subtitle="Every version of your data and every analysis, saved in this browser.">
      {error && (
        <p role="alert" className="flex items-start gap-2 rounded-2xl bg-red/10 px-4 py-3 text-sm text-red">
          <Icon name="danger" size={18} className="mt-px" /> {error}
        </p>
      )}

      <Group title="Versions of this dataset" bare agent="history-versions" action={showAll(versions?.length ?? 0, allVersions, setAllVersions, 'history-show-all-versions')}>
        <p className="px-0.5 -mt-1 text-xs text-label-2">Every change is saved as a new version. Step back to any of them.</p>
        {!datasetId ? (
          <p className="rounded-2xl ring-1 ring-separator px-4 py-5 text-center text-sm text-label-2">Import a dataset to start its history.</p>
        ) : versions === null && !error ? (
          <Loading className="mt-2" />
        ) : (
          <ol className="space-y-1.5">
            {shownVersions.map((v, i) => {
              const isActive = v.id === activeVersionId;
              const no = versionNumber(v.id);
              const parentNo = versionNumber(v.parentId);
              const last = i === shownVersions.length - 1;
              return (
                <li key={v.id} className="relative pl-7">
                  {!last && <span className="absolute left-[9px] top-[30px] -bottom-[18px] w-px bg-separator" aria-hidden="true" />}
                  <span className={`absolute left-[4px] top-[19px] w-[11px] h-[11px] rounded-full ${isActive ? 'bg-label ring-4 ring-[color-mix(in_srgb,var(--label)_12%,transparent)]' : 'bg-raised ring-[1.5px] ring-inset ring-label-3'}`} aria-hidden="true" />
                  <div className={`flex items-center gap-3 rounded-2xl px-3.5 py-3 transition-colors ${isActive ? 'bg-fill' : 'hover:bg-fill/60'}`}>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-label break-words">
                        <span className="mr-1.5 font-code text-[12px] text-label-3 tabular-nums">v{no}</span>{v.label}
                      </p>
                      <p className="mt-0.5 text-xs text-label-2 tabular-nums">
                        {v.rowCount.toLocaleString()} rows × {v.columnCount} columns · {when(v.createdAt)}
                        {v.parentId && parentNo && parentNo !== (no ?? 0) - 1 ? ` · from v${parentNo}` : ''}
                      </p>
                    </div>
                    {isActive ? (
                      <StatusPill tone="live">Current</StatusPill>
                    ) : (
                      <button type="button" onClick={() => onUseVersion(v)} className="btn btn-sm btn-secondary shrink-0" data-agent="history-use-version">
                        Use this
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </Group>

      <Group title="Runs" bare agent="history-runs" action={showAll(runs?.length ?? 0, allRuns, setAllRuns, 'history-show-all-runs')}>
        {runs === null && !error ? (
          <Loading className="mt-2" />
        ) : (runs ?? []).length === 0 ? (
          <p className="rounded-2xl ring-1 ring-separator px-4 py-5 text-center text-sm text-label-2">No analyses run yet. Each one you run is listed here.</p>
        ) : (
          <ul className="rounded-2xl ring-1 ring-separator divide-y divide-separator">
            {shownRuns.map(r => {
              const p = r.params as NotebookParams | undefined;
              return (
                <li key={r.id} className="flex items-start gap-3 px-3.5 py-3">
                  {r.status === 'succeeded'
                    ? <Icon name="check" size={20} className="text-green mt-px" label="Succeeded" />
                    : <Icon name="close" size={20} className="text-red mt-px" label="Failed" />}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-label break-words">{r.title}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs text-label-2">
                      <span className="inline-flex h-[18px] items-center rounded-md bg-fill px-1.5 text-[11px] font-medium text-label-2">{RUN_KIND_LABEL[r.kind]}</span>
                      <span className="tabular-nums text-label-3">{when(r.createdAt)}</span>
                    </p>
                    <p className={`mt-1 text-xs leading-relaxed break-words ${r.status === 'failed' ? 'text-red' : 'text-label-2'}`}>
                      {r.status === 'failed' ? (r.error || 'Failed') : r.summary}
                    </p>
                  </div>
                  {p?.source === 'notebook' && p.notebookId && (
                    <button type="button" className="btn btn-sm btn-secondary shrink-0" data-agent="history-open-notebook"
                      onClick={() => requestOpenNotebook({ id: p.notebookId!, kind: 'jupyter', cell: p.cellId ?? undefined })}>
                      <Icon name="notebook" size={15} /> Open in notebook
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Group>

      <TableHistory />

      <Group title="Back up or move your work" agent="history-backup">
        <Row icon={<Icon name="download" size={24} className="text-label-2" />} title="Export workspace"
          desc="Every version, run and model file, in one file you can keep or open in another browser.">
          <button type="button" onClick={runExport} disabled={!!transfer.busy} aria-busy={transfer.busy === 'export'} className="btn btn-sm btn-secondary" data-agent="history-export">
            {transfer.busy === 'export' ? <><Orb state="composing" label="Exporting" /> Exporting…</> : 'Export'}
          </button>
        </Row>
        {pendingImport ? (
          <div className="p-3.5 space-y-2.5" role="alertdialog" aria-label="Replace saved work?">
            <p className="text-sm text-label">Replace everything saved in this browser with <span className="font-medium break-all">{pendingImport.name}</span>?</p>
            <p className="text-xs text-label-2">Your current versions, runs and model files are removed first. Export them before if you want to keep them.</p>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-sm btn-primary" onClick={() => void runImport(pendingImport)} data-agent="history-import-confirm">Replace and import</button>
              <button type="button" className="btn btn-sm btn-secondary" onClick={cancelImport}>Cancel</button>
            </div>
          </div>
        ) : (
          <Row icon={<Icon name="upload" size={24} className="text-label-2" />} title="Import a workspace"
            desc="Opens an exported file. It replaces what is saved in this browser.">
            <button type="button" onClick={() => fileInput.current?.click()} disabled={!!transfer.busy} aria-busy={transfer.busy === 'import'} className="btn btn-sm btn-secondary" data-agent="history-import">
              {transfer.busy === 'import' ? <><Orb state="working" label="Importing" /> Importing…</> : 'Import…'}
            </button>
          </Row>
        )}
        {(transfer.message || transfer.error) && (
          <p role={transfer.error ? 'alert' : 'status'} className={`flex items-start gap-2 px-3.5 py-3 text-sm ${transfer.error ? 'text-red' : 'text-green'}`}>
            <Icon name={transfer.error ? 'danger' : 'check'} size={18} className="mt-px" />
            {transfer.error ?? transfer.message}
          </p>
        )}
      </Group>

      <input
        ref={fileInput}
        type="file"
        accept="application/json,.json"
        className="hidden"
        aria-label="Workspace file to import"
        onChange={e => { const f = e.target.files?.[0]; if (f) setPendingImport(f); }}
      />

      <section className="space-y-2" aria-label="Danger zone" data-agent="history-danger">
        <GroupTitle tone="danger">Danger zone</GroupTitle>
        <div className="rounded-2xl ring-1 ring-red/25">
          {confirmClear ? (
            <div className="p-3.5 space-y-2.5">
              <p className="text-sm font-medium text-label">Delete all saved versions and runs?</p>
              <p className="text-xs text-label-2">They are removed from this browser and can't be brought back unless you exported them.</p>
              <div className="flex flex-wrap gap-2">
                <button type="button" disabled={clearing} data-agent="history-clear-confirm"
                  onClick={async () => { setClearing(true); try { await onClear(); setConfirmClear(false); onClose(); } finally { setClearing(false); } }}
                  className="btn btn-sm bg-red text-white hover:bg-red/90">
                  {clearing ? <><Orb state="working" label="Deleting" onAccent /> Deleting…</> : 'Delete'}
                </button>
                <button type="button" onClick={() => setConfirmClear(false)} className="btn btn-sm btn-secondary">Cancel</button>
              </div>
            </div>
          ) : (
            <Row icon={<Icon name="trash" size={24} className="text-red" />} title="Clear saved work"
              desc="Deletes every saved version and run in this browser.">
              <button type="button" onClick={() => setConfirmClear(true)} className="btn btn-sm bg-red/10 text-red hover:bg-red/15" data-agent="history-clear">Clear…</button>
            </Row>
          )}
        </div>
      </section>

      <p className="flex items-start gap-2 text-xs text-label-3 leading-relaxed">
        <Icon name="lock" size={16} className="mt-px" />
        Saved only in this browser, on this device. Nothing here is kept on the server. Clearing your browser data removes it, so export a copy of anything you want to keep.
      </p>
    </SidePanel>
  );
}
