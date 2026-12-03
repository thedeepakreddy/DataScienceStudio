/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Database, HardDriveUpload, RotateCw, Trash2 } from 'lucide-react';
import type { Dataset } from '../../types';
import { engine, type DatasetMeta } from '../../engine/client';
import MethodPanel from '../stats/MethodPanel';
import { DataTable, num } from '../stats/methodKit';
import UseEngineDataset from './UseEngineDataset';
import BiImport from './BiImport';
import Orb from '../Orb';
import { ArtFill } from '../AiPanel';
import { RUN_LOGGED_EVENT } from '../../swarm/interaction';

const EMPTY: Dataset = { filename: '', rows: [], columns: [], rowCount: 0, originalRowCount: 0 };
const mb = (b: number) => `${num(b / 1e6, 3)} MB`;

/** Files too big for the browser go straight to the engine's storage, then a sample opens in the studio. */
function LargeUpload({ onUploaded }: { onUploaded: () => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<{ phase: 'idle' | 'uploading' | 'done' | 'error'; message?: string; progress?: number; dataset?: DatasetMeta }>({ phase: 'idle' });
  const upload = async (file: File) => {
    setState({ phase: 'uploading', message: `Uploading ${file.name} (${mb(file.size)})`, progress: 0 });
    try {
      const name = file.name.replace(/\.[^.]+$/, '');
      // Up to ~30 MB goes straight to the engine; bigger files go to Cloud Storage first, then the engine reads them.
      const ds = file.size < 30e6
        ? await engine.datasets.upload(file, name)
        : await engine.datasets.uploadLarge(file, name, { onProgress: (p, m) => setState(s => ({ ...s, progress: p, message: m })) });
      setState({ phase: 'done', dataset: ds });
      onUploaded();
    } catch (err) {
      setState({ phase: 'error', message: (err as Error)?.message || 'The upload failed.' });
    }
  };
  return (
    <div className="relative overflow-hidden rounded-[26px] bg-surface p-2 flex flex-col md:flex-row gap-1 shadow-[0_0_0_0.5px_rgba(0,0,0,0.06),0_1px_2px_rgba(0,0,0,0.04),0_24px_50px_-32px_rgba(30,50,110,0.35)] dark:shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.1)]" data-agent="area-large-upload">
      {/* The artwork: living colour, with a stack of glass rows (a big table) and "GB". */}
      <div aria-hidden="true" className="relative shrink-0 overflow-hidden rounded-[20px] h-[150px] md:h-auto md:min-h-[176px] md:w-[300px]">
        <ArtFill design="threads" />
        <div className="absolute inset-0" style={{ background: 'linear-gradient(180deg, rgba(0,0,0,0) 40%, rgba(0,0,0,0.3))' }} />
        <div className="absolute left-1/2 top-[46%] -translate-x-1/2 -translate-y-1/2 w-[120px] h-[92px]">
          {[[0, 0.55, 0.84], [22, 0.75, 0.92], [44, 0.9, 1], [66, 1, 1]].map(([top, o, sc]) => (
            <span key={top} className="absolute inset-x-0 h-[20px] rounded-[7px]" style={{ top, opacity: o, transform: `scale(${sc})`, background: 'rgba(255,255,255,0.24)', backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)', boxShadow: 'inset 0 0 0 0.5px rgba(255,255,255,0.55)' }} />
          ))}
        </div>
        <span className="absolute right-4 top-3 text-[28px] font-bold tracking-[-0.02em] text-white" style={{ textShadow: '0 2px 10px rgba(0,0,0,0.35)' }}>GB</span>
        <span className="absolute left-4 bottom-3 text-[12px] font-semibold tracking-wide uppercase text-white/90" style={{ textShadow: '0 1px 6px rgba(0,0,0,0.35)' }}>Large file</span>
      </div>
      <div className="relative flex-1 min-w-0 px-3 pt-3 pb-3 sm:px-5 sm:py-5 space-y-3 flex flex-col justify-center">
        <div>
          <h3 className="card-title text-[19px] flex items-center gap-2"><HardDriveUpload className="w-[18px] h-[18px]" /> Too big for the browser? Send it to the engine</h3>
          <p className="mt-1 text-sm text-label-2 max-w-[62ch]">CSV, Excel, JSON or Parquet up to several GB goes straight to the engine (Cloud Storage), not through the browser. You can analyse all of it there and open up to 100,000 rows here.</p>
        </div>
        <input ref={input} type="file" accept=".csv,.tsv,.txt,.json,.jsonl,.parquet,.xlsx,.xls" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) upload(f); e.target.value = ''; }} />
        <button type="button" className="btn bg-label text-canvas hover:opacity-90 self-start" data-agent="large-upload-choose" disabled={state.phase === 'uploading'} onClick={() => input.current?.click()}>
          {state.phase === 'uploading' ? <><Orb state="connecting" onAccent label="Uploading" /> {state.message}{state.progress != null ? ` · ${Math.round(state.progress * 100)}%` : ''}</> : 'Choose a large file'}
        </button>
        {state.phase === 'error' && <p className="text-sm text-red" role="alert">{state.message}</p>}
        {state.phase === 'done' && state.dataset && (
          <div className="space-y-2">
            <p className="text-sm text-label">Uploaded “{state.dataset.name}”: {state.dataset.rows.toLocaleString()} rows × {state.dataset.columns.length} columns.</p>
            <UseEngineDataset dataset={state.dataset} mode="open" />
          </div>
        )}
      </div>
    </div>
  );
}

/** Everything the engine holds: imports, scored and masked copies, recipe outputs. */
function EngineDatasets({ refreshKey }: { refreshKey: number }) {
  const [list, setList] = useState<DatasetMeta[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ id: string; rows: Record<string, unknown>[]; columns: string[] } | null>(null);
  const load = useCallback(() => {
    engine.datasets.list().then(l => { setList([...l].sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1))); setError(null); }).catch(e => setError((e as Error).message));
  }, []);
  useEffect(load, [load, refreshKey]);
  // An import (or any engine run that saves data) finished: show it.
  useEffect(() => {
    const onRun = (e: Event) => { if ((e as CustomEvent).detail?.kind === 'engine') load(); };
    window.addEventListener(RUN_LOGGED_EVENT, onRun);
    return () => window.removeEventListener(RUN_LOGGED_EVENT, onRun);
  }, [load]);
  const remove = async (id: string) => { await engine.datasets.remove(id).catch(e => setError((e as Error).message)); setPreview(p => (p?.id === id ? null : p)); load(); };
  const show = async (id: string) => {
    if (preview?.id === id) { setPreview(null); return; }
    const p = await engine.datasets.preview(id, 10).catch(e => { setError((e as Error).message); return null; });
    if (p) setPreview({ id, ...p });
  };
  return (
    <div className="card p-4 sm:p-5 space-y-3" data-agent="area-engine-datasets">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="card-title flex items-center gap-2"><Database className="w-4 h-4" /> Data already in the engine</h3>
          <p className="mt-1 text-sm text-label-2">Imports, uploads and every dataset the engine made (scored, masked, prepared, segmented).</p>
        </div>
        <button type="button" className="btn btn-icon w-9 h-9" aria-label="Reload" onClick={load}><RotateCw className="w-4 h-4" /></button>
      </div>
      {error && <p className="text-sm text-red">{error}</p>}
      {list && !list.length && <p className="text-sm text-label-2">Nothing yet.</p>}
      {list && list.length > 0 && (
        <ul className="divide-y divide-separator">
          {list.slice(0, 30).map(d => (
            <li key={d.id} className="py-2.5 space-y-2">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-label truncate">{d.name}</p>
                  <p className="text-xs text-label-3">{d.rows.toLocaleString()} rows × {d.columns.length} columns · {mb(d.bytes ?? 0)} · {String((d as any).source?.kind ?? 'upload')} · {new Date(d.createdAt).toLocaleString()}</p>
                </div>
                <button type="button" className="btn btn-sm btn-plain" onClick={() => show(d.id)}>{preview?.id === d.id ? 'Hide' : 'Preview'}</button>
                <UseEngineDataset dataset={d} mode="open" label="Open" />
                <button type="button" className="btn btn-icon w-8 h-8 text-red" aria-label={`Delete ${d.name}`} onClick={() => remove(d.id)}><Trash2 className="w-4 h-4" /></button>
              </div>
              {preview?.id === d.id && <DataTable rows={preview.rows} limit={10} columns={preview.columns.slice(0, 10).map(c => ({ key: c, label: c, format: (v: any) => (v == null ? '—' : String(v)) }))} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Every way to bring data in, as one row of tabs: the first shows `upload` (the drop area), with the large-file panel under it. */
const SOURCES = [
  ['upload', 'Upload a file'], ['large', 'Large file'], ['from-url', 'Web address'], ['from-api', 'API'], ['from-sql', 'Database'],
  ['from-bigquery', 'BigQuery'], ['from-gcs', 'Cloud Storage'], ['bi', 'Tableau / Power BI'], ['engine', 'In the engine'],
] as const;
type Source = (typeof SOURCES)[number][0];

export default function ImportSources({ upload }: { upload: React.ReactNode }) {
  const [source, setSource] = useState<Source>('upload');
  // Each form keeps what you typed while you look at another tab; it's only built once you open it.
  const [seen, setSeen] = useState<Set<Source>>(() => new Set(['upload']));
  const [refresh, setRefresh] = useState(0);
  const pick = (s: Source) => { setSource(s); setSeen(v => (v.has(s) ? v : new Set(v).add(s))); };
  const connectors = SOURCES.map(([id]) => id).filter((id): id is Extract<Source, `from-${string}`> => id.startsWith('from-'));
  return (
    <div className="space-y-5" data-agent="area-engine-import">
      <div className="-mx-4 px-4 sm:mx-0 sm:px-0 flex flex-nowrap sm:flex-wrap gap-2 overflow-x-auto scrollbar-none" role="tablist" aria-label="Ways to bring in data">
        {SOURCES.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={source === id} onClick={() => pick(id)}
            data-agent={id.startsWith('from-') ? `method-${id}` : `import-source-${id}`}
            className={`shrink-0 h-9 px-4 rounded-full text-[13px] font-medium transition-colors ${source === id ? 'bg-label text-canvas' : 'bg-fill text-label hover:bg-fill-strong'}`}>
            {label}
          </button>
        ))}
      </div>
      <div hidden={source !== 'upload'}>{upload}</div>
      <div hidden={source !== 'upload' && source !== 'large'}><LargeUpload onUploaded={() => setRefresh(n => n + 1)} /></div>
      {connectors.map(id => seen.has(id) && (
        <div key={id} hidden={source !== id}><MethodPanel group="import" dataset={EMPTY} only={id} /></div>
      ))}
      {seen.has('bi') && <div hidden={source !== 'bi'}><BiImport onImported={() => setRefresh(n => n + 1)} /></div>}
      {seen.has('engine') && <div hidden={source !== 'engine'}><EngineDatasets refreshKey={refresh} /></div>}
    </div>
  );
}
