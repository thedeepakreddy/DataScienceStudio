/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// A data frame as a living table: every column's type, spread and missing values in its header,
// sort and search over the whole frame (asked of the kernel when it's still in memory), pages,
// and "Chart this", which writes the plotting code for the columns picked.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, BarChart3, Calendar, ChevronLeft, ChevronRight, Hash, Maximize2, Search, ToggleLeft, Type, X } from 'lucide-react';
import type { FrameColumn, FramePage } from '../../notebook/kernelClient';
import type { ChartColumn } from '../../notebook/outputs';

export type FetchPage = (o: { offset: number; limit: number; sort: string | null; desc: boolean; search: string }) => Promise<FramePage | null>;

const KIND_ICON = { number: Hash, text: Type, date: Calendar, boolean: ToggleLeft } as const;

const fmtNum = (n: number) => {
  if (!Number.isFinite(n)) return String(n);
  if (Number.isInteger(n)) return n.toLocaleString();
  const a = Math.abs(n);
  return n.toLocaleString(undefined, { maximumFractionDigits: a >= 100 ? 1 : a >= 1 ? 3 : 4 });
};
/** pandas and R type names, in words. */
const TYPE_WORD: Array<[RegExp, string]> = [[/^(object|string|str|category|character|factor)/, 'text'], [/^u?int|^Int|integer/, 'whole number'], [/^float|^Float|numeric|double/, 'decimal'],
  [/^bool|logical/, 'yes / no'], [/^datetime|^date|^POSIX/, 'date'], [/^timedelta/, 'duration']];
const typeWord = (dtype: string) => TYPE_WORD.find(([re]) => re.test(dtype))?.[1] ?? dtype;
const short = (v: unknown) => typeof v === 'number' ? fmtNum(v) : String(v ?? '');

function Spark({ c }: { c: FrameColumn }) {
  if (c.kind === 'number' && c.bins?.length && !(c.top?.length && (c.distinct ?? 99) <= 10)) {
    const max = Math.max(...c.bins, 1);
    return (
      <svg viewBox={`0 0 ${c.bins.length * 4} 18`} preserveAspectRatio="none" className="w-full h-[18px]" aria-hidden>
        {c.bins.map((b, i) => <rect key={i} x={i * 4 + 0.5} y={18 - (b / max) * 18} width={3} height={Math.max(0.5, (b / max) * 18)} rx={0.8} fill="var(--chart-1)" opacity={0.55} />)}
      </svg>
    );
  }
  if (c.top?.length) {
    const first = c.top[0];
    const total = c.top.reduce((s, t) => s + t.count, 0) || 1;
    return (
      <div className="space-y-0.5" aria-hidden>
        <div className="h-[5px] rounded-full bg-fill overflow-hidden flex">
          {c.top.map((t, i) => <span key={t.value} style={{ width: `${(t.count / total) * 100}%`, background: `var(--chart-${i + 1})`, opacity: 0.8 }} />)}
        </div>
        <p className="text-[10.5px] text-label-3 truncate">{c.distinct != null ? `${c.distinct.toLocaleString()} values · ` : ''}top {first.value}</p>
      </div>
    );
  }
  if (c.kind === 'date' && c.min) return <p className="text-[10.5px] text-label-3 truncate" aria-hidden>{String(c.min).slice(0, 10)} → {String(c.max).slice(0, 10)}</p>;
  return null;
}

function Cell({ v, kind }: { v: unknown; kind: FrameColumn['kind'] }) {
  if (v === null || v === undefined || v === '') return <span className="text-label-3/70">—</span>;
  if (kind === 'boolean' || typeof v === 'boolean') {
    const yes = v === true || v === 'True' || v === 'true';
    return <span className={`inline-flex px-1.5 rounded-md text-[11px] font-semibold ${yes ? 'bg-green/12 text-green' : 'bg-fill text-label-2'}`}>{yes ? 'True' : 'False'}</span>;
  }
  if (typeof v === 'number') return <>{fmtNum(v)}</>;
  const s = String(v);
  return <span title={s.length > 40 ? s : undefined}>{s.length > 80 ? `${s.slice(0, 80)}…` : s}</span>;
}

export default function DataTable({ page: first, name, fetchPage, onChart, onOpen, maxHeight = 420, compact = false, agent = 'table' }: {
  page: FramePage;
  /** The variable it shows, when known. */
  name?: string | null;
  /** Pages, sort and search over the whole frame, from the kernel (absent: the rows here only). */
  fetchPage?: FetchPage | null;
  onChart?: (x: ChartColumn, y: ChartColumn | null) => void;
  onOpen?: () => void;
  maxHeight?: number | string;
  compact?: boolean;
  agent?: string;
}) {
  const [page, setPage] = useState(first);
  const [sort, setSort] = useState<{ col: string; desc: boolean } | null>(null);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [stale, setStale] = useState(false);
  const [picking, setPicking] = useState<string[] | null>(null);
  const limit = 100;
  const seq = useRef(0);

  useEffect(() => { setPage(first); setSort(null); setSearch(''); setStale(false); }, [first]);

  const ask = async (offset: number, s = sort, q = search) => {
    if (!fetchPage) return false;
    const n = ++seq.current;
    setLoading(true);
    try {
      const got = await fetchPage({ offset, limit, sort: s?.col ?? null, desc: !!s?.desc, search: q });
      if (n !== seq.current) return true;
      if (got) { setPage(got); setStale(false); } else setStale(true);
      return !!got;
    } finally { if (n === seq.current) setLoading(false); }
  };

  // Without the kernel: sort and search the rows that are here. Each row keeps its label (the frame's index).
  const local = useMemo(() => {
    if (fetchPage && !stale) return page.rows.map((row, i) => ({ row, label: page.index ? page.index[i] : page.offset + i }));
    let rows = first.rows.map((row, i) => ({ row, label: first.index ? first.index[i] : i }));
    const q = search.trim().toLowerCase();
    if (q) rows = rows.filter(r => [r.label, ...r.row].some(v => String(v ?? '').toLowerCase().includes(q)));
    if (sort) {
      const i = first.columns.findIndex(c => c.name === sort.col);
      rows = [...rows].sort((a, b) => {
        const x = a.row[i], y = b.row[i];
        if (x == null) return 1; if (y == null) return -1;
        const r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
        return sort.desc ? -r : r;
      });
    }
    return rows;
  }, [fetchPage, stale, page, first, search, sort]);

  const onSort = (col: string) => {
    const next = !sort || sort.col !== col ? { col, desc: false } : !sort.desc ? { col, desc: true } : null;
    setSort(next);
    void ask(0, next);
  };
  useEffect(() => {
    if (!fetchPage) return;
    const t = setTimeout(() => void ask(0, sort, search), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  const cols = page.columns;
  const remote = !!fetchPage && !stale;
  const hasIndex = !!(remote ? page.index : first.index);
  const total = remote ? page.total : local.length;
  const from = remote ? page.offset : 0;
  const shown = remote ? page.rows.length : local.length;
  const chartCols = (names: string[]) => names.map(n => cols.find(c => c.name === n)!).filter(Boolean).map(c => ({ name: c.name, kind: c.kind }));

  return (
    <div className="nb-table rounded-[16px] bg-raised overflow-hidden" style={{ boxShadow: '0 0 0 0.5px var(--separator-strong)' }} data-agent={`${agent}-table`}>
      <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b border-separator">
        <span className="text-[13px] font-semibold text-label">{name ?? 'Table'}</span>
        <span className="text-[12px] text-label-2 tabular-nums">{page.allRows.toLocaleString()} rows × {cols.length} columns</span>
        <span className="flex-1" />
        <label className="relative">
          <span className="sr-only">Search the table</span>
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-label-3" />
          <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search"
            className="h-7 w-[9.5rem] focus:w-[13rem] transition-[width] rounded-full bg-fill pl-7 pr-2.5 text-[12.5px] text-label outline-none placeholder:text-label-3" data-agent={`${agent}-search`} />
        </label>
        {onChart && (
          <button type="button" className={`btn btn-sm ${picking ? 'bg-blue text-white' : 'btn-secondary'}`} data-agent={`${agent}-chart`} aria-pressed={!!picking}
            onClick={() => setPicking(p => (p ? null : []))}><BarChart3 className="w-3.5 h-3.5" /> Chart this</button>
        )}
        {onOpen && <button type="button" className="btn btn-icon w-7 h-7" aria-label="Open in the data viewer" title="Open in the data viewer" data-agent={`${agent}-open`} onClick={onOpen}><Maximize2 className="w-3.5 h-3.5" /></button>}
      </div>
      {picking && (
        <div className="flex flex-wrap items-center gap-2 px-3 py-2 bg-blue/[0.06] border-b border-separator text-[12.5px]">
          <span className="text-label">{picking.length === 0 ? 'Pick a column to chart (click its header), then a second one to compare it with.' : picking.length === 1 ? <>Charting <b>{picking[0]}</b>. Add a second column, or:</> : <>Charting <b>{picking[1]}</b> by <b>{picking[0]}</b>.</>}</span>
          <span className="flex-1" />
          {picking.length > 0 && (
            <button type="button" className="btn btn-sm bg-blue text-white" data-agent={`${agent}-chart-insert`}
              onClick={() => { const [x, y] = chartCols(picking); onChart!(x, y ?? null); setPicking(null); }}>Insert chart code</button>
          )}
          <button type="button" className="btn btn-icon w-6 h-6" aria-label="Cancel" onClick={() => setPicking(null)}><X className="w-3.5 h-3.5" /></button>
        </div>
      )}
      <div className="overflow-auto overscroll-contain" style={{ maxHeight }} aria-busy={loading}>
        <table className={`w-max min-w-full border-separate border-spacing-0 text-[12.5px] tabular-nums ${loading ? 'opacity-60' : ''} transition-opacity`}>
          <thead className="sticky top-0 z-[1] bg-raised">
            <tr>
              <th className={`sticky left-0 z-[2] bg-raised px-2 border-b border-separator ${hasIndex ? 'text-left align-bottom pb-2 text-[12px] font-semibold text-label' : 'w-10'}`} aria-label={hasIndex ? undefined : 'Row'} scope="col">{hasIndex ? page.indexName ?? first.indexName ?? '' : null}</th>
              {cols.map(c => {
                const Icon = KIND_ICON[c.kind] ?? Type;
                const sorted = sort?.col === c.name;
                const picked = picking?.indexOf(c.name) ?? -1;
                const missingPct = page.allRows ? (c.missing / page.allRows) * 100 : 0;
                return (
                  <th key={c.name} scope="col" className={`text-left align-top px-3 pt-2 pb-2 border-b border-separator font-normal min-w-[7.5rem] max-w-[16rem] ${picked >= 0 ? 'bg-blue/10' : ''}`}
                    aria-sort={sorted ? (sort!.desc ? 'descending' : 'ascending') : 'none'}>
                    <button type="button" className="w-full text-left space-y-1 group" data-agent={`${agent}-col-${c.name}`}
                      onClick={() => {
                        if (picking) setPicking(p => (p!.includes(c.name) ? p!.filter(x => x !== c.name) : [...p!, c.name].slice(-2)));
                        else onSort(c.name);
                      }}>
                      <span className="flex items-center gap-1.5">
                        <Icon className={`w-3 h-3 shrink-0 ${c.kind === 'number' ? 'text-blue' : c.kind === 'date' ? 'text-teal' : 'text-label-3'}`} />
                        <span className="font-semibold text-label truncate">{c.name}</span>
                        {picked >= 0 && <span className="ml-auto w-4 h-4 rounded-full bg-blue text-white text-[10px] font-bold flex items-center justify-center">{picked + 1}</span>}
                        {picked < 0 && sorted && (sort!.desc ? <ArrowDown className="w-3 h-3 ml-auto text-blue" /> : <ArrowUp className="w-3 h-3 ml-auto text-blue" />)}
                      </span>
                      {!compact && <Spark c={c} />}
                      {!compact && (
                        <span className="flex items-center gap-1.5 text-[10.5px] text-label-3">
                          <span className="truncate">{c.kind === 'number' && c.mean != null && (c.distinct ?? 99) > 2 ? `${typeWord(c.dtype)} · avg ${fmtNum(c.mean)}` : typeWord(c.dtype)}</span>
                          {c.missing > 0 && <span className="ml-auto shrink-0 text-orange font-medium">{missingPct < 0.1 ? '<0.1' : missingPct.toFixed(missingPct < 10 ? 1 : 0)}% missing</span>}
                        </span>
                      )}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {local.map(({ row, label }, i) => (
              <tr key={i} className="hover:bg-well">
                <td className={`sticky left-0 bg-raised px-2 py-1.5 border-b border-separator/60 ${hasIndex ? 'text-left text-[12px] text-label-2 font-medium whitespace-nowrap' : 'text-right text-[11px] text-label-3'}`}>
                  {typeof label === 'number' && !hasIndex ? label : short(label)}
                </td>
                {row.map((v, j) => (
                  <td key={j} className={`px-3 py-1.5 border-b border-separator/60 whitespace-nowrap max-w-[22rem] overflow-hidden text-ellipsis text-label ${cols[j]?.kind === 'number' ? 'text-right' : ''}`}>
                    <Cell v={v} kind={cols[j]?.kind ?? 'text'} />
                  </td>
                ))}
              </tr>
            ))}
            {local.length === 0 && <tr><td colSpan={cols.length + 1} className="px-3 py-6 text-center text-label-2">No rows match.</td></tr>}
          </tbody>
        </table>
      </div>
      <div className="flex items-center gap-2 px-3 py-1.5 border-t border-separator text-[12px] text-label-2">
        <span className="tabular-nums">
          {total === 0 ? 'No rows' : remote ? `Rows ${(from + 1).toLocaleString()}–${(from + shown).toLocaleString()} of ${total.toLocaleString()}${search ? ' matching' : ''}`
            : `${shown.toLocaleString()} of ${page.allRows.toLocaleString()} rows${page.allRows > first.rows.length ? ' (the first ones, as the cell ran)' : ''}`}
        </span>
        {stale && <span className="text-orange">Run the cell again to page through all rows.</span>}
        <span className="flex-1" />
        {remote && total > limit && (
          <>
            <button type="button" className="btn btn-icon w-7 h-7" aria-label="Previous rows" disabled={from === 0 || loading} onClick={() => void ask(Math.max(0, from - limit))}><ChevronLeft className="w-4 h-4" /></button>
            <button type="button" className="btn btn-icon w-7 h-7" aria-label="Next rows" disabled={from + shown >= total || loading} onClick={() => void ask(from + limit)} data-agent={`${agent}-next`}><ChevronRight className="w-4 h-4" /></button>
          </>
        )}
      </div>
    </div>
  );
}
