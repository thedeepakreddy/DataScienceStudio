/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// Ready-made analyses: pick one, pick the table, check the columns it guessed, insert the cells.
import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, Boxes, FlaskConical, GitCompareArrows, LineChart, Search, Target, Users } from 'lucide-react';
import Sheet from '../dashboard/Sheet';
import type { KernelLanguage } from '../../notebook/jupyter';
import { TEMPLATES, guessFields, type NotebookTemplate } from '../../notebook/templates';

const ICON: Record<string, React.ComponentType<{ className?: string }>> = {
  explore: Search, predict: Target, ab: FlaskConical, forecast: LineChart, cohorts: BarChart3, rfm: Users, clusters: Boxes, causal: GitCompareArrows,
};
const TINT: Record<string, string> = {
  explore: 'bg-blue/10 text-blue', predict: 'bg-pink/10 text-pink', ab: 'bg-orange/10 text-orange', forecast: 'bg-teal/10 text-teal',
  cohorts: 'bg-green/10 text-green', rfm: 'bg-purple/10 text-purple', clusters: 'bg-blue/10 text-blue', causal: 'bg-orange/10 text-orange',
};

export default function TemplateGallery({ open, onClose, language, tables, columnsOf, onInsert }: {
  open: boolean; onClose: () => void; language: KernelLanguage;
  tables: string[];
  /** The columns of a table (loaded on demand). */
  columnsOf: (table: string) => Promise<string[]>;
  onInsert: (cells: Array<{ kind: 'code' | 'text'; source: string }>, title: string) => void;
}) {
  const [pick, setPick] = useState<NotebookTemplate | null>(null);
  const [table, setTable] = useState('');
  const [cols, setCols] = useState<string[]>([]);
  const [fields, setFields] = useState<Record<string, string>>({});
  useEffect(() => { if (open) { setPick(null); setTable(t => t || tables[0] || ''); } }, [open, tables]);
  useEffect(() => {
    if (!table) return;
    let on = true;
    void columnsOf(table).then(c => { if (on) setCols(c); });
    return () => { on = false; };
  }, [table, columnsOf]);
  useEffect(() => { if (pick) setFields(guessFields(pick, cols)); }, [pick, cols]);

  const available = useMemo(() => TEMPLATES.filter(t => t.languages.includes(language)), [language]);
  const ready = pick && table && pick.fields.every(f => f.optional || fields[f.key]);

  return (
    <Sheet open={open} onClose={onClose} wide agent="jupyter-templates" title={pick ? pick.title : 'Start from a template'}
      subtitle={pick ? pick.blurb : 'Ready-made analyses that write plain, readable code for your table.'}
      footer={pick ? (
        <div className="flex items-center gap-2">
          <button type="button" className="btn btn-secondary" onClick={() => setPick(null)}>All templates</button>
          <span className="flex-1" />
          <button type="button" className="btn bg-label text-canvas" disabled={!ready} data-agent="jupyter-template-insert"
            onClick={() => { onInsert(pick.cells(language, table, fields), pick.title); onClose(); }}>Insert cells</button>
        </div>
      ) : undefined}>
      {!pick && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {available.map(t => {
            const Icon = ICON[t.id] ?? Search;
            return (
              <button key={t.id} type="button" data-agent={`jupyter-template-${t.id}`} onClick={() => setPick(t)}
                className="text-left rounded-[18px] bg-well hover:bg-fill transition-colors p-4 flex gap-3.5 items-start">
                <span className={`w-10 h-10 rounded-[12px] flex items-center justify-center shrink-0 ${TINT[t.id] ?? 'bg-fill text-label'}`}><Icon className="w-5 h-5" /></span>
                <span className="min-w-0">
                  <span className="block text-[15px] font-semibold text-label">{t.title}</span>
                  <span className="block text-[13px] text-label-2 leading-snug mt-0.5">{t.blurb}</span>
                </span>
              </button>
            );
          })}
          {language === 'r' && <p className="sm:col-span-2 text-[12.5px] text-label-2">Cohorts and customer segments are written in Python; switch the notebook to Python to use them.</p>}
        </div>
      )}
      {pick && (
        <div className="space-y-4">
          {tables.length === 0 && <p className="text-[14px] text-label-2">There are no tables in this project yet. Import data in the studio first.</p>}
          <Field label="Table" hint="The data to analyse">
            <select value={table} onChange={e => setTable(e.target.value)} data-agent="jupyter-template-table" className="nb-select">
              {tables.map(t => <option key={t} value={t}>{t}</option>)}
            </select>
          </Field>
          {pick.fields.map(f => (
            <Field key={f.key} label={f.label} hint={f.hint}>
              {f.key === 'covariates'
                ? <input value={fields[f.key] ?? ''} onChange={e => setFields(x => ({ ...x, [f.key]: e.target.value }))} className="nb-select" data-agent={`jupyter-template-field-${f.key}`} list="nb-template-cols" />
                : <select value={fields[f.key] ?? ''} onChange={e => setFields(x => ({ ...x, [f.key]: e.target.value }))} className="nb-select" data-agent={`jupyter-template-field-${f.key}`}>
                    {cols.map(c => <option key={c} value={c}>{c}</option>)}
                  </select>}
            </Field>
          ))}
          <datalist id="nb-template-cols">{cols.map(c => <option key={c} value={c} />)}</datalist>
          <p className="text-[12.5px] text-label-2">The cells are inserted as code you can read and change; nothing runs until you run it.</p>
        </div>
      )}
    </Sheet>
  );
}

function Field({ label, hint, children }: { label: string; hint: string; children: React.ReactNode }) {
  return (
    <label className="grid grid-cols-1 sm:grid-cols-[180px_1fr] gap-1.5 sm:gap-4 items-center">
      <span>
        <span className="block text-[14px] font-medium text-label">{label}</span>
        <span className="block text-[12px] text-label-2">{hint}</span>
      </span>
      {children}
    </label>
  );
}
