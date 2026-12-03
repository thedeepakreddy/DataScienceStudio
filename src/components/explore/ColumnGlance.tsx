/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// Explore's overview in Apple's language: the dataset at a glance, then every column as a row with a
// small picture of its real values (range and median for numbers, the commonest value's share for
// categories) and how complete it is. Every value comes from the column statistics.
import React from 'react';
import { motion } from 'motion/react';
import type { Dataset } from '../../types';
import { SF, SF_ROUNDED } from '../model/theatre/apple';

const KIND: Record<string, string> = { numeric: 'Number', categorical: 'Category', boolean: 'Yes / no', datetime: 'Date' };
const short = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '—' : Math.abs(v) >= 1000 ? v.toLocaleString(undefined, { maximumFractionDigits: 0 }) : Math.abs(v) >= 10 ? v.toFixed(1).replace(/\.0$/, '') : v.toFixed(2).replace(/\.?0+$/, ''));

export function DatasetGlance({ rows, columns, missingPct, missingCells, duplicates }: { rows: number; columns: number; missingPct: string; missingCells: number; duplicates: number }) {
  const items: [string, string, string, string?][] = [
    ['Rows', rows.toLocaleString(), 'in this version'],
    ['Columns', String(columns), 'to explore'],
    ['Missing', `${missingPct} %`, `${missingCells.toLocaleString()} empty ${missingCells === 1 ? 'cell' : 'cells'}`, missingCells > 0 ? 'text-orange' : undefined],
    ['Duplicates', String(duplicates), duplicates === 0 ? 'every row is unique' : duplicates === 1 ? 'group of identical rows' : 'groups of identical rows', duplicates > 0 ? 'text-red' : undefined],
  ];
  return (
    <dl className="card grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-separator overflow-hidden" style={{ fontFamily: SF }}>
      {items.map(([k, v, note, tone]) => (
        <div key={k} className="px-5 py-4 sm:px-6 sm:py-5">
          <dt className="text-[13px] text-label-2">{k}</dt>
          <dd className={`mt-1 text-[34px] leading-none font-semibold tabular-nums ${tone ?? 'text-label'}`} style={{ fontFamily: SF_ROUNDED }}>{v}</dd>
          <dd className="mt-1.5 text-[12px] text-label-3">{note}</dd>
        </div>
      ))}
    </dl>
  );
}

/** One picture per column, drawn from its statistics. */
function Glimpse({ c, rows }: { c: Dataset['columns'][number]; rows: number }) {
  const s = c.statistics;
  if (c.type === 'numeric' && Number.isFinite(s.min) && Number.isFinite(s.max) && s.max > s.min) {
    const at = (v: number) => `${((v - s.min) / (s.max - s.min)) * 100}%`;
    const lo = Math.max(s.min, s.mean - s.stdDev), hi = Math.min(s.max, s.mean + s.stdDev);
    return (
      <span className="block" aria-label={`From ${short(s.min)} to ${short(s.max)}, median ${short(s.median)}`} role="img">
        <span className="relative block h-2 rounded-full bg-fill">
          <motion.span className="absolute inset-y-0 rounded-full bg-blue/30" initial={{ opacity: 0 }} animate={{ opacity: 1 }} style={{ left: at(lo), width: `calc(${at(hi)} - ${at(lo)})` }} />
          <span className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-blue ring-2 ring-surface" style={{ left: at(s.median) }} />
        </span>
        <span className="mt-1 flex justify-between text-[11px] text-label-3 tabular-nums"><span>{short(s.min)}</span><span className="text-label-2">median {short(s.median)}</span><span>{short(s.max)}</span></span>
      </span>
    );
  }
  const top = s.mostCommon?.[0];
  if (top) {
    const share = top.count / Math.max(1, rows - c.missingCount);
    return (
      <span className="block" role="img" aria-label={`Most common: ${top.value}, ${Math.round(share * 100)} %`}>
        <span className="relative block h-2 rounded-full bg-fill overflow-hidden">
          <motion.span className="absolute inset-y-0 left-0 rounded-full bg-purple" initial={{ width: 0 }} animate={{ width: `${share * 100}%` }} transition={{ duration: 0.6 }} />
        </span>
        <span className="mt-1 flex justify-between gap-2 text-[11px] text-label-3"><span className="truncate text-label-2">“{String(top.value)}” {Math.round(share * 100)} %</span><span className="shrink-0">{c.distinctCount.toLocaleString()} values</span></span>
      </span>
    );
  }
  return <span className="text-[12px] text-label-3">{c.distinctCount.toLocaleString()} distinct values</span>;
}

export function ColumnGlance({ dataset }: { dataset: Dataset }) {
  const rows = dataset.rowCount;
  return (
    <section style={{ fontFamily: SF }}>
      <h4 className="px-4 pb-1.5 text-[13px] uppercase tracking-[0.02em] text-label-2">Columns</h4>
      <ol className="card overflow-hidden">
        {dataset.columns.map((c, i) => {
          const complete = 1 - c.missingCount / Math.max(1, rows);
          return (
            <li key={c.name} className="grid grid-cols-[1fr_auto] sm:grid-cols-[minmax(140px,1fr)_minmax(180px,1.6fr)_96px] items-center gap-x-6 gap-y-2 px-5 py-3.5"
              style={{ boxShadow: i < dataset.columns.length - 1 ? 'inset 0 -0.5px 0 var(--separator, rgba(60,60,67,0.18))' : undefined }}>
              <span className="min-w-0">
                <span className="block text-[15px] font-medium text-label truncate" title={c.name}>{c.name}</span>
                <span className="block text-[12px] text-label-2">{KIND[c.type] ?? c.type} · {c.distinctCount.toLocaleString()} distinct</span>
              </span>
              <span className="hidden sm:block min-w-0"><Glimpse c={c} rows={rows} /></span>
              <span className="text-right tabular-nums">
                <span className={`block text-[15px] font-semibold ${complete < 1 ? (complete > 0.8 ? 'text-orange' : 'text-red') : 'text-label'}`}>{(complete * 100).toFixed(complete < 1 ? 1 : 0)} %</span>
                <span className="block text-[11px] text-label-3">{c.missingCount ? `${c.missingCount.toLocaleString()} missing` : 'complete'}</span>
              </span>
              <span className="sm:hidden col-span-2"><Glimpse c={c} rows={rows} /></span>
            </li>
          );
        })}
      </ol>
      <p className="px-4 pt-1.5 text-[12px] text-label-3">Number columns: the dot is the median and the band spans one standard deviation either side of the average. Category columns: the share of the commonest value.</p>
    </section>
  );
}
