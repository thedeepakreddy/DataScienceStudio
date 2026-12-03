/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The live table at the centre of Clean. Every column header opens its actions (fill gaps, tidy text,
// change type, rename, encode, transform, remove); the last change is lit up in the cells (green),
// a preview in orange, new columns are marked, and empty cells are visible at a glance. Only the rows
// on screen are drawn (100 at a time), so large tables stay quick.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDown, ArrowUp, Calendar, ChevronDown, Hash, Search, ToggleLeft, Trash2, Type, X } from 'lucide-react';
import type { Dataset } from '../../types';
import type { ColumnType, DeriveTransform, FillStrategy } from '../../operations/registry';
import type { DataChange } from './diff';

export type ColumnAction =
  | { kind: 'fill'; strategy: FillStrategy }
  | { kind: 'tidy' }
  | { kind: 'type'; to: ColumnType }
  | { kind: 'rename'; to: string }
  | { kind: 'onehot' } | { kind: 'label' }
  | { kind: 'derive'; transform: DeriveTransform }
  | { kind: 'drop' }
  | { kind: 'replace' };

const TYPE_ICON: Record<string, React.ElementType> = { numeric: Hash, categorical: Type, boolean: ToggleLeft, datetime: Calendar };
const TYPE_NAME: Record<string, string> = { numeric: 'Number', categorical: 'Text', boolean: 'Yes / no', datetime: 'Date' };
const isEmpty = (v: unknown) => v === null || v === undefined || v === '' || (typeof v === 'number' && Number.isNaN(v));
const show = (v: unknown) => (typeof v === 'boolean' ? (v ? 'True' : 'False') : typeof v === 'number' ? (Number.isInteger(v) ? v.toLocaleString() : Number(v.toPrecision(6)).toLocaleString(undefined, { maximumFractionDigits: 6 })) : String(v));

/** A column's menu, drawn above the page so the table's scrolling never clips it. */
function ColumnMenu({ col, anchor, onClose, onAction, onSort }: {
  col: Dataset['columns'][number]; anchor: DOMRect; onClose: () => void; onAction: (a: ColumnAction) => void; onSort: (dir: 1 | -1) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(col.name);
  useEffect(() => {
    const away = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) onClose(); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    setTimeout(() => document.addEventListener('mousedown', away));
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [onClose]);
  const numeric = col.type === 'numeric';
  const text = col.type === 'categorical';
  const left = Math.max(8, Math.min(anchor.left, window.innerWidth - 292));
  // Open below the header, or above it when there is more room there; scroll inside when long.
  const below = window.innerHeight - anchor.bottom, above = anchor.top;
  const up = below < 360 && above > below;
  const place: React.CSSProperties = up
    ? { bottom: window.innerHeight - anchor.top + 6, maxHeight: above - 16 }
    : { top: anchor.bottom + 6, maxHeight: below - 16 };
  const item = (label: string, a: ColumnAction | (() => void), opts: { danger?: boolean; agent?: string; sub?: string } = {}) => (
    <button type="button" role="menuitem" data-agent={opts.agent}
      onClick={() => { if (typeof a === 'function') a(); else { onAction(a); onClose(); } }}
      className={`w-full text-left px-3 py-2 rounded-[8px] text-[14px] flex items-center justify-between gap-3 hover:bg-blue hover:text-white ${opts.danger ? 'text-red' : 'text-label'}`}>
      <span>{label}</span>{opts.sub && <span className="text-[12px] opacity-60">{opts.sub}</span>}
    </button>
  );
  const sep = <div className="my-1 h-px bg-separator" />;
  const head = (t: string) => <p className="px-3 pt-1.5 pb-0.5 text-[11px] uppercase tracking-[0.04em] text-label-3">{t}</p>;
  return createPortal(
    <div ref={ref} role="menu" aria-label={`${col.name} actions`} className="fixed z-[80] w-[280px] overflow-y-auto rounded-[14px] p-1.5 bg-raised/95 backdrop-blur-xl animate-fade-in"
      style={{ ...place, left, boxShadow: '0 12px 40px rgba(0,0,0,0.22), 0 0 0 0.5px rgba(0,0,0,0.12)' }}>
      <div className="px-3 py-2">
        <p className="text-[15px] font-semibold text-label truncate">{col.name}</p>
        <p className="text-[12px] text-label-2">{TYPE_NAME[col.type] ?? col.type} · {col.distinctCount.toLocaleString()} distinct · {col.missingCount ? `${col.missingCount.toLocaleString()} empty` : 'no gaps'}</p>
      </div>
      {sep}
      {item('Sort smallest first', () => { onSort(1); onClose(); })}
      {item('Sort largest first', () => { onSort(-1); onClose(); })}
      {col.missingCount > 0 && <>{sep}{head('Fill the gaps with')}
        {numeric && item('The median', { kind: 'fill', strategy: 'median' }, { agent: `col-fill-median-${col.name}` })}
        {numeric && item('The average', { kind: 'fill', strategy: 'mean' }, { agent: `col-fill-mean-${col.name}` })}
        {numeric && item('Zero', { kind: 'fill', strategy: 'zero' })}
        {item('The most common value', { kind: 'fill', strategy: 'mode' }, { agent: `col-fill-mode-${col.name}` })}
      </>}
      {sep}{head('Tidy')}
      {text && item('Tidy text', { kind: 'tidy' }, { sub: 'spaces' })}
      {item('Replace a value…', { kind: 'replace' })}
      {renaming ? (
        <form className="flex items-center gap-1.5 px-2 py-1.5" onSubmit={e => { e.preventDefault(); if (name.trim() && name.trim() !== col.name) onAction({ kind: 'rename', to: name.trim() }); onClose(); }}>
          <input autoFocus value={name} onChange={e => setName(e.target.value)} aria-label="New name" className="flex-1 min-w-0 rounded-[8px] bg-fill px-2.5 py-1.5 text-[14px] text-label outline-none" />
          <button type="submit" className="px-3 py-1.5 rounded-[8px] bg-blue text-white text-[13px] font-semibold">Rename</button>
        </form>
      ) : item('Rename…', () => setRenaming(true))}
      {sep}{head('Change type to')}
      <div className="grid grid-cols-2 gap-1 px-1.5 pb-1">
        {(['numeric', 'categorical', 'boolean', 'datetime'] as ColumnType[]).filter(t => t !== col.type).map(t => (
          <button key={t} type="button" onClick={() => { onAction({ kind: 'type', to: t }); onClose(); }} className="px-2 py-1.5 rounded-[8px] bg-fill/70 text-[13px] text-label hover:bg-blue hover:text-white">{TYPE_NAME[t]}</button>
        ))}
      </div>
      {(numeric || text) && <>{sep}{head(numeric ? 'New column from it' : 'Turn into numbers')}</>}
      {numeric && <>
        {item('Log', { kind: 'derive', transform: 'log' }, { sub: 'tames skew' })}
        {item('Square root', { kind: 'derive', transform: 'sqrt' })}
        {item('Standardise', { kind: 'derive', transform: 'standard' }, { sub: 'mean 0, sd 1' })}
        {item('Scale to 0–1', { kind: 'derive', transform: 'minmax' })}
      </>}
      {text && <>
        {item('One column per category', { kind: 'onehot' }, { sub: '1 / 0' })}
        {item('A number per category', { kind: 'label' })}
      </>}
      {sep}
      {item('Remove column', { kind: 'drop' }, { danger: true, agent: `col-drop-${col.name}` })}
    </div>,
    document.body,
  );
}

export default function CleanTable({ dataset, change, preview, onAction, onDeleteRow }: {
  dataset: Dataset;
  /** The last change, lit up in green. */
  change: DataChange | null;
  /** A change not applied yet: the table shows the result, lit up in orange. */
  preview?: { dataset: Dataset; change: DataChange } | null;
  onAction: (column: string, a: ColumnAction) => void;
  onDeleteRow: (index: number) => void;
}) {
  const view = preview?.dataset ?? dataset;
  const lit = preview?.change ?? change;
  const tone = preview ? 'orange' : 'green';
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<{ col: string; dir: 1 | -1 } | null>(null);
  const [limit, setLimit] = useState(100);
  const [menu, setMenu] = useState<{ col: string; rect: DOMRect } | null>(null);
  const scroller = useRef<HTMLDivElement>(null);

  // Rows to show: searched, sorted, keeping each row's position for highlights and deleting.
  const order = useMemo(() => {
    let idx = view.rows.map((_, i) => i);
    const q = query.trim().toLowerCase();
    if (q) idx = idx.filter(i => view.columns.some(c => { const v = view.rows[i][c.name]; return !isEmpty(v) && String(v).toLowerCase().includes(q); }));
    if (sort && view.columns.some(c => c.name === sort.col)) {
      const k = sort.col;
      idx = [...idx].sort((a, b) => {
        const x = view.rows[a][k], y = view.rows[b][k];
        if (isEmpty(x)) return 1; if (isEmpty(y)) return -1;
        return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true })) * sort.dir;
      });
    }
    return idx;
  }, [view, query, sort]);
  useEffect(() => setLimit(100), [query, sort]);
  // Bring the first changed cell into view after a change.
  useLayoutEffect(() => {
    const el = scroller.current?.querySelector('[data-lit="1"]') as HTMLElement | null;
    if (el && scroller.current) scroller.current.scrollTo({ left: Math.max(0, el.offsetLeft - 160), behavior: 'smooth' });
  }, [lit]);

  const added = new Set(lit?.added ?? []);
  const litBg = tone === 'green' ? 'bg-green/15' : 'bg-orange/20';
  const shown = order.slice(0, limit);
  return (
    <div className="flex flex-col min-w-0">
      <div className="flex flex-wrap items-center gap-3 px-4 py-3">
        <label className="flex-1 min-w-[12rem] max-w-sm flex items-center gap-2 rounded-[10px] bg-fill/70 px-3 h-9">
          <Search className="w-4 h-4 text-label-3 shrink-0" />
          <input value={query} onChange={e => setQuery(e.target.value)} placeholder="Find in the table" aria-label="Find in the table" data-agent="clean-find"
            className="flex-1 min-w-0 bg-transparent text-[14px] text-label outline-none placeholder:text-label-3" />
          {query && <button type="button" aria-label="Clear" onClick={() => setQuery('')}><X className="w-3.5 h-3.5 text-label-3" /></button>}
        </label>
        <span className="text-[13px] text-label-2 tabular-nums">
          {query ? `${order.length.toLocaleString()} of ` : ''}{view.rows.length.toLocaleString()} rows · {view.columns.length} columns
          {sort && <button type="button" className="ml-2 text-blue" onClick={() => setSort(null)}>Clear sort</button>}
        </span>
        <span className="ml-auto flex items-center gap-3 text-[12px] text-label-2">
          <span className="flex items-center gap-1.5"><i className="w-3 h-3 rounded-[3px] bg-red/15 ring-1 ring-red/30" /> Empty</span>
          <span className="flex items-center gap-1.5"><i className={`w-3 h-3 rounded-[3px] ${litBg}`} /> {preview ? 'Would change' : 'Just changed'}</span>
        </span>
      </div>
      <div ref={scroller} className="relative overflow-auto max-h-[620px] border-t border-separator" style={{ contain: 'content' }}>
        <table className="w-full text-left text-[13.5px] tabular-nums border-separate border-spacing-0">
          <thead className="sticky top-0 z-20">
            <tr>
              <th className="sticky left-0 z-30 bg-raised px-3 py-2 w-12 text-right text-[11px] font-normal text-label-3 border-b border-separator">#</th>
              {view.columns.map(c => {
                const Icon = TYPE_ICON[c.type] ?? Type;
                const complete = 1 - c.missingCount / Math.max(1, view.rows.length);
                const isNew = added.has(c.name);
                const open = menu?.col === c.name;
                return (
                  <th key={c.name} className={`p-0 min-w-[140px] border-b border-separator ${isNew ? (preview ? 'bg-orange/15' : 'bg-blue/10') : 'bg-raised'}`}>
                    <button type="button" aria-haspopup="menu" aria-expanded={open} data-agent={`col-menu-${c.name}`}
                      onClick={e => setMenu(open ? null : { col: c.name, rect: (e.currentTarget as HTMLElement).getBoundingClientRect() })}
                      className={`w-full text-left px-3 pt-2 pb-1.5 group transition-colors ${open ? 'bg-blue/10' : 'hover:bg-fill/60'}`}>
                      <span className="flex items-center gap-1.5">
                        <Icon className="w-3.5 h-3.5 text-label-3 shrink-0" />
                        <span className="text-[13px] font-semibold text-label truncate max-w-[180px]">{c.name}</span>
                        {isNew && <span className={`text-[10px] font-semibold px-1.5 rounded-full ${preview ? 'bg-orange text-white' : 'bg-blue text-white'}`}>New</span>}
                        {sort?.col === c.name && (sort.dir === 1 ? <ArrowUp className="w-3 h-3 text-blue" /> : <ArrowDown className="w-3 h-3 text-blue" />)}
                        <ChevronDown className="w-3.5 h-3.5 ml-auto text-label-3 opacity-0 group-hover:opacity-100 transition-opacity" />
                      </span>
                      <span className="mt-1.5 block h-[3px] rounded-full bg-fill overflow-hidden" title={`${Math.round(complete * 100)} % filled`}>
                        <span className={`block h-full rounded-full transition-[width] duration-700 ${complete === 1 ? 'bg-green' : complete > 0.8 ? 'bg-orange' : 'bg-red'}`} style={{ width: `${complete * 100}%` }} />
                      </span>
                    </button>
                  </th>
                );
              })}
              <th className="bg-raised border-b border-separator w-10" aria-label="Row actions" />
            </tr>
          </thead>
          <tbody>
            {shown.map(i => {
              const row = view.rows[i];
              return (
                <tr key={i} className="group/row">
                  <td className="sticky left-0 z-10 bg-raised px-3 py-2 text-right text-[11px] text-label-3 border-b border-separator/60">{i + 1}</td>
                  {view.columns.map(c => {
                    const v = row[c.name];
                    const hit = added.has(c.name) || !!lit?.cells.get(c.name)?.has(i);
                    return (
                      <td key={c.name} data-lit={hit ? '1' : undefined}
                        className={`px-3 py-2 max-w-[240px] truncate border-b border-separator/60 transition-colors duration-500 ${hit ? litBg : ''} ${c.type === 'numeric' ? 'text-right' : ''}`}>
                        {isEmpty(v) ? <span className="inline-block w-8 h-4 align-middle rounded-[4px] bg-red/15 ring-1 ring-red/30" aria-label="Empty" />
                          : <span className={typeof v === 'boolean' ? (v ? 'text-green' : 'text-label-2') : 'text-label'}>{show(v)}</span>}
                      </td>
                    );
                  })}
                  <td className="px-1 border-b border-separator/60 text-right">
                    {!preview && (
                      <button type="button" onClick={() => onDeleteRow(i)} aria-label={`Delete row ${i + 1}`} title="Delete this row"
                        className="opacity-0 group-hover/row:opacity-100 focus:opacity-100 w-7 h-7 inline-flex items-center justify-center rounded-full text-label-3 hover:text-red hover:bg-red/10 transition-opacity">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {order.length === 0 && <p className="px-4 py-10 text-center text-[14px] text-label-2">No rows contain “{query}”.</p>}
      </div>
      {order.length > limit && (
        <button type="button" onClick={() => setLimit(l => l + 100)} className="mx-auto my-3 h-9 px-4 rounded-full bg-fill text-[14px] text-label hover:bg-fill-strong">
          Show {Math.min(100, order.length - limit)} more · {(order.length - limit).toLocaleString()} left
        </button>
      )}
      {menu && (() => {
        const col = view.columns.find(c => c.name === menu.col);
        return col ? <ColumnMenu col={col} anchor={menu.rect} onClose={() => setMenu(null)} onAction={a => onAction(col.name, a)} onSort={dir => setSort({ col: col.name, dir })} /> : null;
      })()}
    </div>
  );
}
