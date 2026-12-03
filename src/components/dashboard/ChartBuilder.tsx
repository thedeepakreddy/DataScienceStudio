/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// Build or edit a dashboard chart the easy way: tap the fields you care about, the studio suggests
// the chart that shows them best (like Tableau's Show Me), every role and summary can be changed,
// and the preview is the real chart on the dashboard's current rows.
import React, { useEffect, useMemo, useState } from 'react';
import { AreaChart, BarChart3, Box, Calendar, Grid3x3, Hash, LineChart, PieChart, ScatterChart, Table2, ToggleLeft, Type } from 'lucide-react';
import type { Dataset } from '../../types';
import { isIdentifierColumn } from '../../utils/csvParser';
import Sheet from './Sheet';
import { AGG_LABEL, type Agg } from './aggregate';

export type ChartType = 'Bar Chart' | 'Line Chart' | 'Area Chart' | 'Pie Chart' | 'Scatter Plot' | 'Histogram' | 'Box Plot' | 'Data Table' | 'Heatmap Correlation Matrix';
export interface ChartSpec { id?: string; type: ChartType; title: string; columnsToUse: string[]; aggregation?: Agg; questionAnswered?: string }

type Role = { key: string; label: string; want: 'dim' | 'measure' | 'any'; optional?: boolean };
const TYPES: { type: ChartType; label: string; icon: React.ElementType; roles: Role[]; multi?: 'any' | 'measure'; agg?: boolean; hint: string }[] = [
  { type: 'Bar Chart', label: 'Bar', icon: BarChart3, agg: true, hint: 'Compare groups', roles: [{ key: 'a', label: 'Group by', want: 'dim' }, { key: 'b', label: 'Value', want: 'measure' }] },
  { type: 'Line Chart', label: 'Line', icon: LineChart, agg: true, hint: 'A trend over time or order', roles: [{ key: 'a', label: 'Along', want: 'any' }, { key: 'b', label: 'Value', want: 'measure' }, { key: 'c', label: 'Second value', want: 'measure', optional: true }] },
  { type: 'Area Chart', label: 'Area', icon: AreaChart, agg: true, hint: 'A trend with its volume', roles: [{ key: 'a', label: 'Along', want: 'any' }, { key: 'b', label: 'Value', want: 'measure' }] },
  { type: 'Pie Chart', label: 'Donut', icon: PieChart, hint: 'Shares of a whole', roles: [{ key: 'a', label: 'Split by', want: 'dim' }] },
  { type: 'Scatter Plot', label: 'Scatter', icon: ScatterChart, hint: 'Two numbers together', roles: [{ key: 'a', label: 'Across', want: 'measure' }, { key: 'b', label: 'Up', want: 'measure' }, { key: 'c', label: 'Colour by', want: 'dim', optional: true }] },
  { type: 'Histogram', label: 'Histogram', icon: BarChart3, hint: 'How one number spreads', roles: [{ key: 'a', label: 'Number', want: 'measure' }] },
  { type: 'Box Plot', label: 'Box', icon: Box, hint: 'Spread in each group', roles: [{ key: 'a', label: 'Number', want: 'measure' }, { key: 'b', label: 'Group by', want: 'dim', optional: true }] },
  { type: 'Heatmap Correlation Matrix', label: 'Correlation', icon: Grid3x3, multi: 'measure', hint: 'How numbers relate', roles: [] },
  { type: 'Data Table', label: 'Table', icon: Table2, multi: 'any', hint: 'The rows themselves', roles: [] },
];
const META = Object.fromEntries(TYPES.map(t => [t.type, t])) as Record<ChartType, typeof TYPES[number]>;
const ICON: Record<string, React.ElementType> = { numeric: Hash, categorical: Type, boolean: ToggleLeft, datetime: Calendar };

/** The chart that best shows the chosen fields. */
export function recommend(fields: { name: string; kind: 'dim' | 'measure'; date: boolean }[]): ChartType {
  const dims = fields.filter(f => f.kind === 'dim'), meas = fields.filter(f => f.kind === 'measure');
  if (dims.some(d => d.date) && meas.length) return 'Line Chart';
  if (dims.length >= 1 && meas.length >= 1) return 'Bar Chart';
  if (meas.length === 2) return 'Scatter Plot';
  if (meas.length > 2) return 'Heatmap Correlation Matrix';
  if (meas.length === 1) return 'Histogram';
  if (dims.length === 1) return 'Pie Chart';
  return dims.length > 1 ? 'Data Table' : 'Bar Chart';
}

export default function ChartBuilder({ open, onClose, dataset, initial, render, onSave, previewStyle }: {
  open: boolean; onClose: () => void; dataset: Dataset; initial?: ChartSpec | null;
  /** Draws a spec the way the dashboard does (the preview is the real chart). */
  render: (spec: ChartSpec) => React.ReactNode;
  onSave: (spec: ChartSpec) => void;
  /** The dashboard's colours, so the preview matches. */
  previewStyle?: React.CSSProperties;
}) {
  const usable = useMemo(() => dataset.columns.filter(c => !isIdentifierColumn(c, dataset.rowCount)), [dataset]);
  const kindOf = (name: string): 'dim' | 'measure' => (dataset.columns.find(c => c.name === name)?.type === 'numeric' ? 'measure' : 'dim');
  const dims = usable.filter(c => c.type !== 'numeric').map(c => c.name);
  const measures = usable.filter(c => c.type === 'numeric').map(c => c.name);
  const all = usable.map(c => c.name);

  const [picked, setPicked] = useState<string[]>([]);
  const [type, setType] = useState<ChartType>('Bar Chart');
  const [roles, setRoles] = useState<Record<string, string>>({});
  const [multi, setMulti] = useState<string[]>([]);
  const [agg, setAgg] = useState<Agg>('avg');
  const [title, setTitle] = useState('');
  const [titleEdited, setTitleEdited] = useState(false);

  // Opening: an existing chart's settings, or a fresh start with a sensible first chart.
  useEffect(() => {
    if (!open) return;
    if (initial) {
      const m = META[initial.type];
      setType(initial.type); setAgg(initial.aggregation ?? 'avg'); setTitle(initial.title); setTitleEdited(true);
      if (m.multi) { setMulti(initial.columnsToUse); setRoles({}); } else setRoles(Object.fromEntries(m.roles.map((r, i) => [r.key, initial.columnsToUse[i] ?? ''])));
      setPicked(initial.columnsToUse.filter(Boolean).slice(0, 3));
    } else {
      const first = [dims.find(d => (dataset.columns.find(c => c.name === d)?.distinctCount ?? 99) <= 12), measures[0]].filter(Boolean) as string[];
      setPicked(first); setTitleEdited(false); setAgg('avg');
      fill(recommend(first.map(f => ({ name: f, kind: kindOf(f), date: dataset.columns.find(c => c.name === f)?.type === 'datetime' }))), first);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initial]);

  /** Puts the chosen fields into a chart type's roles (dims to dim roles, numbers to number roles). */
  function fill(t: ChartType, fields: string[]) {
    setType(t);
    const m = META[t];
    if (m.multi) { setMulti(fields.filter(f => m.multi === 'any' || kindOf(f) === 'measure').concat(m.multi === 'measure' && fields.filter(f => kindOf(f) === 'measure').length < 2 ? measures.slice(0, 4) : []).filter((v, i, a) => a.indexOf(v) === i)); return; }
    const left = [...fields];
    const take = (want: Role['want']) => { const i = left.findIndex(f => want === 'any' || kindOf(f) === want); return i >= 0 ? left.splice(i, 1)[0] : ''; };
    const next: Record<string, string> = {};
    for (const r of m.roles) next[r.key] = take(r.want) || (r.optional ? '' : (r.want === 'measure' ? measures[0] : r.want === 'dim' ? dims[0] : all[0]) ?? '');
    setRoles(next);
  }
  const togglePick = (f: string) => {
    const next = picked.includes(f) ? picked.filter(x => x !== f) : [...picked, f].slice(-3);
    setPicked(next);
    if (next.length) fill(recommend(next.map(n => ({ name: n, kind: kindOf(n), date: dataset.columns.find(c => c.name === n)?.type === 'datetime' }))), next);
  };

  const m = META[type];
  const countOnly = type === 'Bar Chart' && agg === 'count';
  const cols = m.multi ? multi : m.roles.map(r => roles[r.key] ?? '');
  // Trailing optional roles left empty are dropped; a required empty role blocks saving.
  const columnsToUse = m.multi ? multi : countOnly ? [cols[0]] : cols.slice(0, m.roles.reduce((n, r, i) => (roles[r.key] ? i + 1 : n), 0));
  const missing = m.multi ? (multi.length < (m.multi === 'measure' ? 2 : 1)) : m.roles.some(r => !r.optional && !roles[r.key] && !(countOnly && r.key === 'b'));
  const auto = useMemo(() => {
    const [a, b, c] = cols;
    switch (type) {
      case 'Bar Chart': return agg === 'count' ? `Rows by ${a}` : `${AGG_LABEL[agg]} ${b} by ${a}`;
      case 'Line Chart': case 'Area Chart': return `${AGG_LABEL[agg]} ${[b, c].filter(Boolean).join(' & ')} over ${a}`;
      case 'Pie Chart': return `Share by ${a}`;
      case 'Scatter Plot': return `${b} vs ${a}${c ? ` by ${c}` : ''}`;
      case 'Histogram': return `Distribution of ${a}`;
      case 'Box Plot': return `Spread of ${a}${b ? ` by ${b}` : ''}`;
      case 'Heatmap Correlation Matrix': return 'How the numbers relate';
      default: return 'Data';
    }
  }, [cols, type, agg]);
  const finalTitle = titleEdited && title.trim() ? title.trim() : auto;
  const spec: ChartSpec = { id: initial?.id, type, title: finalTitle, columnsToUse, aggregation: m.agg ? agg : undefined, questionAnswered: titleEdited && title.trim() ? title.trim() : initial?.questionAnswered };
  const options = (want: Role['want']) => (want === 'measure' ? measures : want === 'dim' ? dims : all);
  const selectCls = 'max-w-[60%] bg-transparent text-right text-[15px] text-label-2 outline-none cursor-pointer';

  return (
    <Sheet open={open} onClose={onClose} wide agent="dash-builder" title={initial ? 'Edit chart' : 'Add a chart'} subtitle="Tap the fields you want to see; the studio picks the chart. Change anything."
      footer={
        <div className="flex items-center justify-end gap-2">
          {missing && <span className="mr-auto text-[13px] text-orange">Choose the fields this chart needs.</span>}
          <button type="button" onClick={onClose} className="h-10 px-4 rounded-full bg-fill text-[15px] text-label">Cancel</button>
          <button type="button" disabled={missing} data-agent="dash-builder-save" onClick={() => { onSave(spec); onClose(); }}
            className="h-10 px-5 rounded-full bg-blue text-white text-[15px] font-semibold disabled:opacity-40">{initial ? 'Save changes' : 'Add to dashboard'}</button>
        </div>
      }>
      <div className="grid grid-cols-1 lg:grid-cols-[230px_minmax(0,1fr)] gap-6">
        {/* Fields */}
        <div className="space-y-4">
          {[['Groups and dates', dims], ['Numbers', measures]].map(([label, list]) => (
            <div key={label as string}>
              <p className="px-1 pb-1.5 text-[12px] uppercase tracking-[0.03em] text-label-2">{label as string}</p>
              <div className="flex flex-wrap lg:flex-col gap-1.5">
                {(list as string[]).map(f => {
                  const Icon = ICON[dataset.columns.find(c => c.name === f)?.type ?? 'categorical'] ?? Type, on = picked.includes(f);
                  return (
                    <button key={f} type="button" aria-pressed={on} onClick={() => togglePick(f)} data-agent={`dash-field-${f}`}
                      className={`flex items-center gap-2 h-9 px-3 rounded-[10px] text-[14px] text-left transition-colors ${on ? 'bg-blue text-white' : 'bg-fill/70 text-label hover:bg-fill'}`}>
                      <Icon className={`w-3.5 h-3.5 shrink-0 ${on ? 'text-white' : 'text-label-3'}`} /><span className="truncate">{f}</span>
                    </button>
                  );
                })}
                {(list as string[]).length === 0 && <span className="text-[13px] text-label-3 px-1">None in this data.</span>}
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-5 min-w-0">
          {/* Chart types */}
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2" role="radiogroup" aria-label="Chart type">
            {TYPES.map(t => {
              const Icon = t.icon, on = t.type === type;
              return (
                <button key={t.type} type="button" role="radio" aria-checked={on} title={t.hint} data-agent={`dash-type-${t.label.toLowerCase()}`}
                  onClick={() => fill(t.type, picked.length ? picked : cols.filter(Boolean))}
                  className={`flex flex-col items-center gap-1 rounded-[12px] py-2.5 text-[12px] transition-colors ${on ? 'bg-blue text-white' : 'bg-fill/60 text-label hover:bg-fill'}`}>
                  <Icon className={`w-5 h-5 ${on ? 'text-white' : 'text-blue'}`} strokeWidth={1.75} />{t.label}
                </button>
              );
            })}
          </div>

          {/* Roles, summary and title */}
          <div className="rounded-[12px] bg-fill/40 overflow-hidden">
            {m.roles.filter(r => !(countOnly && r.key === 'b')).map(r => (
              <label key={r.key} className="flex items-center gap-3 pl-4 pr-3 min-h-[46px] border-b border-separator/70">
                <span className="flex-1 text-[15px] text-label">{r.label}{r.optional && <span className="text-label-3"> · optional</span>}</span>
                <select value={roles[r.key] ?? ''} onChange={e => { const v = e.target.value; setRoles(x => { const n = { ...x, [r.key]: v }; setPicked(Object.values(n).filter(Boolean).slice(0, 3)); return n; }); }} className={selectCls} data-agent={`dash-role-${r.key}`}>
                  {(r.optional || !roles[r.key]) && <option value="">{r.optional ? 'None' : 'Choose…'}</option>}
                  {options(r.want).map(o => <option key={o} value={o}>{o}</option>)}
                </select>
              </label>
            ))}
            {m.multi && (
              <div className="px-4 py-3 border-b border-separator/70 space-y-2">
                <span className="block text-[15px] text-label">{m.multi === 'measure' ? 'Numbers to relate' : 'Columns to show'}</span>
                <div className="flex flex-wrap gap-1.5">
                  {(m.multi === 'measure' ? measures : all).map(o => (
                    <button key={o} type="button" aria-pressed={multi.includes(o)} data-agent={`dash-multi-${o}`} onClick={() => setMulti(v => (v.includes(o) ? v.filter(x => x !== o) : [...v, o]))}
                      className={`h-8 px-3 rounded-full text-[13.5px] ${multi.includes(o) ? 'bg-blue text-white' : 'bg-fill text-label'}`}>{o}</button>
                  ))}
                </div>
              </div>
            )}
            {m.agg && (
              <label className="flex items-center gap-3 pl-4 pr-3 min-h-[46px] border-b border-separator/70">
                <span className="flex-1 text-[15px] text-label">Summarise as</span>
                <select value={agg} onChange={e => setAgg(e.target.value as Agg)} className={selectCls} data-agent="dash-agg">
                  {(Object.keys(AGG_LABEL) as Agg[]).filter(a => type === 'Bar Chart' || a !== 'count').map(a => <option key={a} value={a}>{AGG_LABEL[a]}</option>)}
                </select>
              </label>
            )}
            <label className="flex items-center gap-3 pl-4 pr-3 min-h-[46px]">
              <span className="text-[15px] text-label shrink-0">Title</span>
              <input value={titleEdited ? title : auto} onChange={e => { setTitle(e.target.value); setTitleEdited(true); }} aria-label="Chart title" data-agent="dash-title"
                className="flex-1 min-w-0 bg-transparent text-right text-[15px] text-label-2 outline-none" />
            </label>
          </div>

          {/* The real chart, on the dashboard's current rows */}
          <div>
            <p className="px-1 pb-1.5 text-[12px] uppercase tracking-[0.03em] text-label-2">Preview</p>
            <div className="rounded-[16px] bg-canvas p-2 sm:p-3 min-h-[320px] pointer-events-none select-none" aria-label="Chart preview" style={previewStyle}>
              {missing ? <p className="h-[300px] flex items-center justify-center text-[14px] text-label-3">Choose the fields this chart needs.</p> : render(spec)}
            </div>
          </div>
        </div>
      </div>
    </Sheet>
  );
}
