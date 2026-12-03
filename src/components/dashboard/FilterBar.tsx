/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The dashboard's filters in one strip: how many rows are showing, a chip for every active filter
// (tap × to drop it), and + Filter to filter by any column: pick values for a category, or a range
// for a number. Clicking a bar or a slice on a chart adds a filter here too.
import React, { useMemo, useState } from 'react';
import { Filter, Plus, X } from 'lucide-react';
import { useDashboardContext } from '../DashboardContext';
import { isIdentifierColumn } from '../../utils/csvParser';
import Sheet from './Sheet';

const fmt = (v: number) => (Math.abs(v) >= 1000 ? Math.round(v).toLocaleString() : Number(v.toPrecision(4)).toLocaleString());

export default function FilterBar({ dataset }: { dataset: any }) {
  const { filteredData, categoryFilters, setCategoryFilters, numericSlicers, setNumericSlicers } = useDashboardContext();
  const [open, setOpen] = useState(false);
  const [col, setCol] = useState('');
  const columns = useMemo(() => dataset.columns.filter((c: any) => !isIdentifierColumn(c, dataset.rowCount) && c.type !== 'datetime'), [dataset]);
  const cats = Object.entries(categoryFilters as Record<string, string[]>).filter(([, v]) => v.length);
  const ranges = Object.entries(numericSlicers as Record<string, any>).filter(([, s]) => (s.currentMin ?? s.min) > s.min || (s.currentMax ?? s.max) < s.max);
  const total = dataset.rows.length, shown = filteredData.length;
  const any = cats.length + ranges.length > 0;

  const clearAll = () => { setCategoryFilters({}); setNumericSlicers({}); };
  const dropCat = (c: string) => setCategoryFilters(prev => { const n = { ...prev }; delete n[c]; return n; });
  const dropRange = (c: string) => setNumericSlicers(prev => { const n = { ...prev }; delete n[c]; return n; });

  const chosen = columns.find((c: any) => c.name === col) ?? columns[0];
  const values = useMemo(() => {
    if (!chosen || chosen.type === 'numeric') return [];
    const m = new Map<string, number>();
    for (const r of dataset.rows) { const v = r[chosen.name]; const k = v === undefined || v === null || v === '' ? 'Unknown' : String(v); m.set(k, (m.get(k) ?? 0) + 1); }
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 60);
  }, [dataset, chosen]);
  const range = chosen?.type === 'numeric' ? (numericSlicers[chosen.name] ?? { min: chosen.statistics?.min ?? 0, max: chosen.statistics?.max ?? 0 }) : null;
  const setRange = (lo: number, hi: number) => setNumericSlicers(prev => ({ ...prev, [chosen.name]: { min: chosen.statistics?.min ?? 0, max: chosen.statistics?.max ?? 0, currentMin: lo, currentMax: hi } }));

  return (
    <div className="flex flex-wrap items-center gap-2" data-agent="dash-filter-bar">
      <span className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-fill/70 text-[13px] text-label tabular-nums">
        <Filter className="w-3.5 h-3.5 text-label-2" />
        {any ? <>Showing <b className="font-semibold">{shown.toLocaleString()}</b>&nbsp;of {total.toLocaleString()} rows</> : <>All {total.toLocaleString()} rows</>}
      </span>
      {cats.map(([c, v]) => (
        <span key={c} className="inline-flex items-center gap-1 h-8 pl-3 pr-1 rounded-full bg-blue/12 text-[13px] text-blue max-w-full">
          <span className="truncate max-w-[260px]"><span className="opacity-70">{c}:</span> {v.slice(0, 3).join(', ')}{v.length > 3 ? ` +${v.length - 3}` : ''}</span>
          <button type="button" onClick={() => dropCat(c)} aria-label={`Remove the ${c} filter`} className="w-6 h-6 rounded-full hover:bg-blue/15 flex items-center justify-center"><X className="w-3.5 h-3.5" /></button>
        </span>
      ))}
      {ranges.map(([c, s]) => (
        <span key={c} className="inline-flex items-center gap-1 h-8 pl-3 pr-1 rounded-full bg-purple/12 text-[13px] text-purple">
          <span><span className="opacity-70">{c}:</span> {fmt(s.currentMin ?? s.min)} – {fmt(s.currentMax ?? s.max)}</span>
          <button type="button" onClick={() => dropRange(c)} aria-label={`Remove the ${c} range`} className="w-6 h-6 rounded-full hover:bg-purple/15 flex items-center justify-center"><X className="w-3.5 h-3.5" /></button>
        </span>
      ))}
      <button type="button" onClick={() => { setCol(columns[0]?.name ?? ''); setOpen(true); }} data-agent="dash-add-filter"
        className="inline-flex items-center gap-1 h-8 px-3 rounded-full border border-dashed border-label/25 text-[13px] text-label hover:bg-fill/60">
        <Plus className="w-3.5 h-3.5" /> Filter
      </button>
      {any && <button type="button" onClick={clearAll} className="h-8 px-2 text-[13px] text-blue">Clear all</button>}

      <Sheet open={open} onClose={() => setOpen(false)} title="Filter the dashboard" subtitle={`Every chart follows. Showing ${shown.toLocaleString()} of ${total.toLocaleString()} rows.`} agent="dash-filter-sheet"
        footer={<div className="flex justify-end"><button type="button" onClick={() => setOpen(false)} className="h-10 px-5 rounded-full bg-blue text-white text-[15px] font-semibold">Done</button></div>}>
        <div className="space-y-5">
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Column">
            {columns.map((c: any) => {
              const on = c.name === chosen?.name, active = !!categoryFilters[c.name]?.length || ranges.some(([n]) => n === c.name);
              return (
                <button key={c.name} type="button" role="tab" aria-selected={on} onClick={() => setCol(c.name)} data-agent={`dash-filter-col-${c.name}`}
                  className={`h-8 px-3 rounded-full text-[13.5px] ${on ? 'bg-label text-canvas' : 'bg-fill text-label'}`}>{c.name}{active && <span className="ml-1.5 inline-block w-1.5 h-1.5 rounded-full bg-blue align-middle" />}</button>
              );
            })}
          </div>
          {chosen && chosen.type !== 'numeric' && (
            <ul className="rounded-[12px] bg-fill/40 overflow-hidden">
              {values.map(([v, n], i) => {
                const on = (categoryFilters[chosen.name] ?? []).includes(v);
                return (
                  <li key={v}>
                    <label className="flex items-center gap-3 pl-4 pr-4 min-h-[44px] cursor-pointer" style={{ boxShadow: i < values.length - 1 ? 'inset 0 -0.5px 0 var(--separator, rgba(60,60,67,0.18))' : undefined }}>
                      <input type="checkbox" checked={on} onChange={() => setCategoryFilters(prev => { const cur = prev[chosen.name] ?? []; const next = on ? cur.filter(x => x !== v) : [...cur, v]; const c = { ...prev }; if (next.length) c[chosen.name] = next; else delete c[chosen.name]; return c; })}
                        className="w-5 h-5 accent-[var(--color-blue,#007aff)]" data-agent={`dash-filter-value-${v}`} />
                      <span className="flex-1 min-w-0 text-[15px] text-label truncate">{v}</span>
                      <span className="text-[13px] text-label-3 tabular-nums">{n.toLocaleString()}</span>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
          {chosen && range && (
            <div className="rounded-[12px] bg-fill/40 p-4 space-y-4">
              <p className="text-[15px] text-label">Keep rows where {chosen.name} is between</p>
              {(['currentMin', 'currentMax'] as const).map(k => {
                const v = (range as any)[k] ?? (k === 'currentMin' ? range.min : range.max);
                return (
                  <label key={k} className="block space-y-1.5">
                    <span className="flex justify-between text-[13px] text-label-2"><span>{k === 'currentMin' ? 'At least' : 'At most'}</span><span className="tabular-nums text-label font-semibold">{fmt(v)}</span></span>
                    <input type="range" min={range.min} max={range.max} step={(range.max - range.min) / 200 || 1} value={v} className="w-full accent-[var(--color-blue,#007aff)]" data-agent={`dash-range-${k === 'currentMin' ? 'min' : 'max'}`}
                      onChange={e => { const x = Number(e.target.value), lo = k === 'currentMin' ? Math.min(x, (range as any).currentMax ?? range.max) : (range as any).currentMin ?? range.min, hi = k === 'currentMax' ? Math.max(x, (range as any).currentMin ?? range.min) : (range as any).currentMax ?? range.max; setRange(lo, hi); }} />
                  </label>
                );
              })}
              <p className="text-[12px] text-label-3">From {fmt(range.min)} to {fmt(range.max)} in the data.</p>
            </div>
          )}
        </div>
      </Sheet>
    </div>
  );
}
