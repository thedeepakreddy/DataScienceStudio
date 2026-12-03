/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React, { useCallback, useState } from 'react';
import { AlertTriangle, Check, Workflow, X } from 'lucide-react';
import { engine, type CatalogLineage } from '../../engine/client';
import { useLiveCatalog } from '../../notebook/useLiveCatalog';
import { requestOpenNotebook, requestOpenStep } from '../../notebook/navigation';
import Orb from '../Orb';

const PRIMARY = 'btn btn-sm bg-label text-canvas hover:opacity-90';
const MADE: Record<string, string> = { studio: 'the studio', notebook: 'a notebook', agent: 'an agent', api: 'the API', schedule: 'a schedule' };

type Table = CatalogLineage['tables'][number];

/**
 * What depends on what in this project, and what is out of date: tables made from other
 * tables, models trained on an older version, notebook cells that read one. "Update all
 * downstream" makes each out-of-date table again, inputs first: SQL-made tables on the
 * engine, notebook-made ones by re-running their notebook (`runNotebook`, in the Jupyter
 * Notebook; elsewhere it opens there).
 */
export default function LineagePanel({ origin, runNotebook, onClose }: {
  origin: string;
  /** Re-runs a stored notebook top to bottom; true when every cell ran. */
  runNotebook?: (id: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [lin, setLin] = useState<CatalogLineage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [log, setLog] = useState<string[]>([]);

  const refresh = useCallback(async () => {
    try { setLin(await engine.catalog.lineage()); setError(null); } catch (err) { setError((err as Error).message); }
  }, []);
  // Notebook saves change which cells are out of date, including this screen's own.
  useLiveCatalog(() => void refresh(), { origin, alsoOn: ['notebook.saved', 'notebook.deleted'] });

  const updateOne = async (t: Table): Promise<boolean> => {
    if (t.refreshable) {
      const r = await engine.catalog.refresh(t.name, { base: t.head, origin });
      setLog(l => [...l, `${t.name} v${r.version}: ${r.label}`]);
      return true;
    }
    if (t.notebook) {
      if (runNotebook) {
        setLog(l => [...l, `Re-running the notebook that makes ${t.name}…`]);
        const ok = await runNotebook(t.notebook);
        setLog(l => [...l, ok ? `${t.name}: its notebook ran.` : `${t.name}: its notebook stopped at an error; fix it there, then update again.`]);
        return ok;
      }
      requestOpenNotebook({ id: t.notebook, kind: 'jupyter', runAll: true });
      return false;
    }
    setLog(l => [...l, `${t.name} was made in ${MADE[t.surface ?? ''] ?? 'another screen'} without code to re-run; make it again there.`]);
    return false;
  };

  const run = async (names: string[]) => {
    setLog([]);
    try {
      for (const name of names) {
        // Re-read between steps: updating one table is what puts the next one's inputs up to date.
        const now = await engine.catalog.lineage();
        setLin(now);
        const t = now.tables.find(x => x.name === name);
        if (!t || !t.outOfDate) continue;
        setBusy(name);
        if (!(await updateOne(t))) break;
      }
    } catch (err) {
      setLog(l => [...l, (err as Error).message]);
    } finally {
      setBusy(null);
      await refresh();
    }
  };

  const stale = lin ? lin.order.filter(n => lin.outOfDate.includes(n)) : [];
  const derived = lin?.tables.filter(t => Object.keys(t.inputs).length > 0) ?? [];

  return (
    <section className="card !rounded-[18px] p-5 space-y-4" aria-label="Lineage" data-agent="notebook-lineage">
      <div className="flex flex-wrap items-center gap-3">
        <Workflow className="w-4 h-4 text-blue" />
        <p className="flex-1 font-display font-semibold text-[19px] text-label">Lineage <span className="text-label-2 font-normal">· what depends on what</span></p>
        {stale.length > 0 && (
          <button type="button" className={PRIMARY} onClick={() => void run(stale)} disabled={!!busy} aria-busy={!!busy} data-agent="lineage-update-all">
            {busy ? <><Orb state="working" onAccent label="Updating" /> Updating {busy}…</> : `Update all downstream (${stale.length})`}
          </button>
        )}
        <button type="button" className="btn btn-icon w-8 h-8" aria-label="Close" onClick={onClose}><X className="w-4 h-4" /></button>
      </div>
      {!lin && !error && <p className="text-sm text-label-2 flex items-center gap-2"><Orb state="connecting" label="Loading" /> Loading…</p>}
      {error && <p className="text-sm text-red">{error}</p>}
      {lin && derived.length === 0 && lin.models.length === 0 && (
        <p className="text-sm text-label-2">No table here is made from another one yet. Save a query or a cell’s result as a table and it shows up with what it was made from.</p>
      )}

      {derived.length > 0 && (
        <ul className="space-y-2">
          {lin!.order.map(n => lin!.tables.find(t => t.name === n)!).filter(t => Object.keys(t.inputs).length > 0).map(t => (
            <li key={t.name} className="rounded-[14px] bg-well px-3.5 py-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm">
              {t.outOfDate ? <AlertTriangle className="w-4 h-4 text-orange shrink-0" /> : <Check className="w-4 h-4 text-green shrink-0" />}
              <span className="font-medium text-label">{t.name} <span className="text-blue font-semibold text-xs">v{t.head}</span></span>
              <span className="text-label-2">
                made from {Object.entries(t.inputs).map(([k, v]) => {
                  const s = t.staleInputs.find(x => x.name === k);
                  return `${k} v${v}${s ? ` (now v${s.now})` : ''}`;
                }).join(', ')} · {t.codeLanguage === 'sql' ? 'SQL' : t.notebook ? `a ${t.codeLanguage === 'r' ? 'R' : 'Python'} notebook cell` : MADE[t.surface ?? ''] ?? 'elsewhere'}
                {t.upstreamOutOfDate.length > 0 && <> · waits for {t.upstreamOutOfDate.join(', ')}</>}
              </span>
              <span className="ml-auto flex gap-2">
                {t.outOfDate && (t.refreshable || t.notebook) && (
                  <button type="button" className="btn btn-sm btn-secondary" disabled={!!busy} onClick={() => void run([...t.upstreamOutOfDate.length ? stale.slice(0, stale.indexOf(t.name)) : [], t.name])}>
                    {t.refreshable ? 'Update' : runNotebook ? 'Re-run its notebook' : 'Open its notebook'}
                  </button>
                )}
                {t.notebook && !t.outOfDate && (
                  <button type="button" className="btn btn-sm btn-secondary" onClick={() => requestOpenNotebook({ id: t.notebook!, kind: 'jupyter', cell: t.cell ?? undefined })}>Open notebook</button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}

      {lin && lin.models.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-semibold tracking-[0.12em] text-label-2">MODELS</p>
          {lin.models.map(m => (
            <div key={m.id} className="rounded-[14px] bg-well px-3.5 py-3 flex flex-wrap items-center gap-3 text-sm">
              {m.outOfDate ? <AlertTriangle className="w-4 h-4 text-orange" /> : <Check className="w-4 h-4 text-green" />}
              <span className="font-medium text-label">{m.name ?? m.id}{m.version ? ` v${m.version}` : ''}</span>
              <span className="text-label-2">trained on {m.table} v{m.trainedOn}{m.outOfDate ? ` (now v${m.now}${lin.outOfDate.includes(m.table) ? ', itself out of date' : ''})` : ''}</span>
              {m.outOfDate && <button type="button" className="btn btn-sm btn-secondary ml-auto" onClick={() => requestOpenStep('ml')}>Retrain in Model</button>}
            </div>
          ))}
        </div>
      )}

      {lin && lin.dashboards?.some(x => x.outOfDate.length > 0) && (
        <div className="space-y-2">
          <p className="text-xs font-semibold tracking-[0.12em] text-label-2">DASHBOARDS</p>
          {lin.dashboards.filter(x => x.outOfDate.length > 0).map(x => (
            <div key={x.table} className="rounded-[14px] bg-well px-3.5 py-3 flex flex-wrap items-center gap-3 text-sm">
              <AlertTriangle className="w-4 h-4 text-orange" />
              <span className="font-medium text-label">{x.table}</span>
              <span className="text-label-2">
                {x.outOfDate.length} pinned result{x.outOfDate.length === 1 ? '' : 's'} built on an older version (now v{x.now}): {x.outOfDate.slice(0, 3).map(i => `“${i.title}” (v${i.builtOn})`).join(', ')}{x.outOfDate.length > 3 ? '…' : ''}
              </span>
              <button type="button" className="btn btn-sm btn-secondary ml-auto" onClick={() => requestOpenStep('dashboard')}>Open Dashboard</button>
            </div>
          ))}
        </div>
      )}

      {lin && lin.notebooks.some(n => n.outOfDateCells > 0) && (
        <div className="space-y-2">
          <p className="text-xs font-semibold tracking-[0.12em] text-label-2">NOTEBOOKS</p>
          {lin.notebooks.filter(n => n.outOfDateCells > 0).map(n => (
            <div key={n.id} className="rounded-[14px] bg-well px-3.5 py-3 flex flex-wrap items-center gap-3 text-sm">
              <AlertTriangle className="w-4 h-4 text-orange" />
              <span className="font-medium text-label">{n.name}</span>
              <span className="text-label-2">{n.outOfDateCells} cell{n.outOfDateCells === 1 ? '' : 's'} read an older version · {n.language === 'sql' ? 'SQL Notebook' : n.language === 'r' ? 'R' : 'Python'}</span>
              <button type="button" className="btn btn-sm btn-secondary ml-auto"
                onClick={() => requestOpenNotebook({ id: n.id, kind: n.language === 'sql' ? 'sql' : 'jupyter', cell: n.cells[0] })}>Open</button>
            </div>
          ))}
        </div>
      )}

      {log.length > 0 && <ul className="text-xs text-label-2 space-y-1" aria-live="polite">{log.map((l, i) => <li key={i}>{l}</li>)}</ul>}
    </section>
  );
}
