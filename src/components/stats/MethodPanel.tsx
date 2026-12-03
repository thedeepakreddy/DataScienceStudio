/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React, { useEffect, useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Compass, Plus, X } from 'lucide-react';
import { Group, RowSelect } from '../model/theatre/Scenes';
import type { Dataset } from '../../types';
import { useCapability } from '../../engine/useCapability';
import { useLogRun } from '../../contexts/WorkspaceContext';
import RunBar from '../engine/RunBar';
import Provenance from '../engine/Provenance';
import { ResultFooter } from '../pins/PinButton';
import { columnsFor, type Field, type GuideStep, type Method, type Values } from './methodKit';
import { ENGINE_METHODS, GROUP_METHODS, GUIDES, type GroupId } from './methods';

/** A method that is an existing studio panel rather than an engine spec. */
export interface BuiltinMethod { title: string; answers: string; render: () => React.ReactNode }

// ------------------------------------------------------------------ "Help me choose"
const Guide: React.FC<{ guide: GuideStep; onPick: (id: string) => void }> = ({ guide, onPick }) => {
  const [open, setOpen] = useState(false);
  const [path, setPath] = useState<GuideStep[]>([guide]);
  const step = path[path.length - 1];
  if (!open) {
    return (
      <button type="button" className="w-full flex items-center gap-2 rounded-[12px] px-4 py-3 text-[14px] text-blue bg-blue/8 hover:bg-blue/12 transition-colors" onClick={() => setOpen(true)} data-agent="method-guide">
        <Compass className="w-4 h-4 shrink-0" /> <span className="text-left">Not sure which one? Help me choose</span>
      </button>
    );
  }
  return (
    <div className="rounded-[14px] bg-raised p-4 space-y-3 animate-fade-in" style={{ boxShadow: 'var(--elevation-1)' }}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-semibold text-label">{step.question}</p>
        <button type="button" aria-label="Close the guide" className="text-label-3 hover:text-label" onClick={() => { setOpen(false); setPath([guide]); }}><X className="w-4 h-4" /></button>
      </div>
      <div className="flex flex-wrap gap-2">
        {step.options.map(o => (
          <button key={o.label} type="button" className="btn btn-secondary !text-sm"
            onClick={() => { if (o.next) setPath([...path, o.next]); else if (o.method) { onPick(o.method); setOpen(false); setPath([guide]); } }}>
            {o.label}
          </button>
        ))}
      </div>
      {path.length > 1 && <button type="button" className="text-xs text-label-2 inline-flex items-center gap-1" onClick={() => setPath(path.slice(0, -1))}><ChevronLeft className="w-3.5 h-3.5" /> Back</button>}
    </div>
  );
};

// ------------------------------------------------------------------ the form
export function initialValues(fields: Field[], dataset: Dataset): Values {
  const v: Values = {};
  const used = new Set<string>();
  for (const f of fields) {
    if (f.kind === 'column') {
      const first = f.optional ? '' : columnsFor(dataset, f.filter).find(c => !used.has(c)) ?? '';
      if (first) used.add(first);
      v[f.key] = first;
    } else if (f.kind === 'columns') v[f.key] = [];
    else if (f.kind === 'select') v[f.key] = f.default;
    else if (f.kind === 'number') v[f.key] = f.default ?? '';
    else if (f.kind === 'toggle') v[f.key] = f.default;
    else if (f.kind === 'arms') v[f.key] = [{ name: 'A', successes: '', trials: '' }, { name: 'B', successes: '', trials: '' }];
    else if (f.kind === 'custom') v[f.key] = f.initial();
    else v[f.key] = f.default ?? '';
  }
  return v;
}

export const shown = (f: Field, v: Values) => !f.when || f.when(v);

export function problems(fields: Field[], v: Values): string | null {
  for (const f of fields) {
    if (!shown(f, v)) continue;
    if (f.kind === 'column' && !f.optional && !v[f.key]) return `Choose ${f.label.toLowerCase()}.`;
    if (f.kind === 'columns' && (v[f.key]?.length ?? 0) < (f.min ?? 0)) return `Choose at least ${f.min} for “${f.label}”.`;
    if (f.kind === 'number' && !f.optional && (v[f.key] === '' || Number.isNaN(Number(v[f.key])))) return `Enter ${f.label.toLowerCase()}.`;
    if (f.kind === 'text' && !f.optional && !String(v[f.key]).trim()) return `Enter ${f.label.toLowerCase()}.`;
    if (f.kind === 'custom' && f.check) { const issue = f.check(v[f.key]); if (issue) return issue; }
    if (f.kind === 'arms' && (v[f.key] as any[]).some(a => !a.name || a.trials === '' || a.successes === '' || Number(a.successes) > Number(a.trials))) return 'Fill in each option’s successes and trials (successes ≤ trials).';
  }
  return null;
}

/** Parameters as they may be stored (history, pins): secret fields (passwords) left out. */
export function storedParams(m: Method, params: Record<string, unknown>): Record<string, unknown> {
  const secret = new Set(m.fields.filter(f => f.kind === 'text' && f.secret).map(f => f.key));
  return secret.size ? Object.fromEntries(Object.entries(params).filter(([k]) => !secret.has(k))) : params;
}
const storedValues = (m: Method, v: Values) => storedParams(m, v) as Values;

export function toParams(m: Method, fields: Field[], v: Values): Record<string, unknown> {
  const clean: Values = {};
  for (const f of fields) {
    if (!shown(f, v)) continue;
    const x = v[f.key];
    if (x === '' || x === undefined || (Array.isArray(x) && x.length === 0 && f.kind !== 'columns')) continue;
    if (f.kind === 'number') clean[f.key] = Number(x);
    else if (f.kind === 'arms') clean[f.key] = (x as any[]).map(a => ({ name: a.name, successes: Number(a.successes), trials: Number(a.trials) }));
    else clean[f.key] = x;
  }
  return m.params ? m.params(clean) : clean;
}

/** One setting, as a row of an Apple settings list (single values) or a block (chips, editors). */
const isBlock = (f: Field) => f.kind === 'columns' || f.kind === 'custom' || f.kind === 'arms' || (f.kind === 'text' && !!f.multiline);
const rowLine = (last: boolean) => ({ boxShadow: last ? undefined : 'inset 0 -0.5px 0 var(--separator, rgba(60,60,67,0.18))' });
const inputCls = 'bg-transparent text-right text-[15px] text-label-2 outline-none placeholder:text-label-3 min-w-0';

const FieldInput: React.FC<{ field: Field; dataset: Dataset; value: any; onChange: (v: any) => void; taken: string[]; id: string; last: boolean }> = ({ field: f, dataset, value, onChange, taken, id, last }) => {
  const row = (control: React.ReactNode, sub?: React.ReactNode) => (
    <div className="pl-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5 pr-4 min-h-[46px]" style={rowLine(last)}>
        <span className="flex-1 min-w-[8rem]">
          <label htmlFor={id} className="block text-[15px] text-label">{f.label}</label>
          {sub && <span className="block text-[12px] text-label-2">{sub}</span>}
        </span>
        {control}
      </div>
    </div>
  );
  const block = (control: React.ReactNode, labelId?: string) => (
    <div className="pl-4"><div className="py-3 pr-4 space-y-2.5" style={rowLine(last)}>
      <span className="block text-[15px] text-label" id={labelId}>{f.label}{f.kind === 'columns' && f.max ? <span className="text-label-2"> · up to {f.max}</span> : null}</span>
      {control}
    </div></div>
  );
  if (f.kind === 'column') {
    const cols = columnsFor(dataset, f.filter);
    return row(<RowSelect id={id} data-agent={`field-${id}`} value={value} onChange={e => onChange(e.target.value)}>
      {f.optional && <option value="">None</option>}
      {cols.length === 0 && !f.optional && <option value="">No suitable column</option>}
      {cols.map(c => <option key={c} value={c}>{c}</option>)}
    </RowSelect>);
  }
  if (f.kind === 'columns') {
    const cols = columnsFor(dataset, f.filter).filter(c => !taken.includes(c));
    const sel: string[] = value ?? [];
    const toggle = (c: string) => onChange(sel.includes(c) ? sel.filter(x => x !== c) : f.max && sel.length >= f.max ? sel : [...sel, c]);
    return block(
      <div className="flex flex-wrap gap-1.5" role="group" aria-labelledby={id}>
        {cols.map(c => (
          <button key={c} type="button" aria-pressed={sel.includes(c)} onClick={() => toggle(c)} data-agent={`field-${id}-${c}`}
            className={`h-8 px-3 rounded-full text-[14px] transition-colors ${sel.includes(c) ? 'bg-blue text-white' : 'bg-fill text-label hover:bg-fill-strong'}`}>
            {c}
          </button>
        ))}
        {cols.length === 0 && <span className="text-sm text-label-3">No suitable columns.</span>}
      </div>, id);
  }
  if (f.kind === 'select') return row(<RowSelect id={id} data-agent={`field-${id}`} value={value} onChange={e => onChange(e.target.value)}>{f.options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</RowSelect>);
  if (f.kind === 'number') return row(<input id={id} data-agent={`field-${id}`} className={`${inputCls} w-32`} type="number" inputMode="decimal" value={value} min={f.min} max={f.max} step={f.step ?? 'any'} placeholder={f.optional ? 'Optional' : 'Enter'} onChange={e => onChange(e.target.value)} />);
  if (f.kind === 'toggle') return row(
    <input id={id} data-agent={`field-${id}`} type="checkbox" role="switch" checked={!!value} onChange={e => onChange(e.target.checked)}
      className="relative w-[46px] h-[28px] shrink-0 appearance-none rounded-full bg-fill-strong checked:bg-green transition-colors cursor-pointer before:content-[''] before:absolute before:top-[2px] before:left-[2px] before:w-6 before:h-6 before:rounded-full before:bg-white before:shadow before:transition-transform checked:before:translate-x-[18px]" />);
  if (f.kind === 'text' && f.multiline) return block(<textarea id={id} data-agent={`field-${id}`} className="w-full rounded-[10px] bg-fill/60 px-3 py-2 min-h-[5rem] font-mono text-sm text-label outline-none" value={value} placeholder={f.placeholder} onChange={e => onChange(e.target.value)} />);
  if (f.kind === 'text') return row(<input id={id} type={f.secret ? 'password' : 'text'} autoComplete={f.secret ? 'off' : undefined} data-agent={`field-${id}`} className={`${inputCls} w-[55%]`} value={value} placeholder={f.placeholder ?? 'Enter'} onChange={e => onChange(e.target.value)} />);
  if (f.kind === 'custom') { const Editor = f.editor; return block(<Editor value={value} onChange={onChange} id={id} dataset={dataset} />, id); }
  // arms: results so far, one row per option
  const arms: any[] = value;
  const set = (i: number, k: string, x: string) => onChange(arms.map((a, j) => (j === i ? { ...a, [k]: x } : a)));
  return block(<div className="space-y-2">
    <div className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2 text-[12px] text-label-2 px-1"><span>Option</span><span>Successes</span><span>Trials</span><span className="w-4" /></div>
    {arms.map((a, i) => (
      <div key={i} className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2 items-center">
        <input className="input" aria-label="Option name" value={a.name} onChange={e => set(i, 'name', e.target.value)} />
        <input className="input" aria-label="Successes" type="number" inputMode="numeric" placeholder="Successes" value={a.successes} onChange={e => set(i, 'successes', e.target.value)} />
        <input className="input" aria-label="Trials" type="number" inputMode="numeric" placeholder="Trials" value={a.trials} onChange={e => set(i, 'trials', e.target.value)} />
        <button type="button" aria-label="Remove option" className="text-label-3 disabled:opacity-30" disabled={arms.length <= 2} onClick={() => onChange(arms.filter((_, j) => j !== i))}><X className="w-4 h-4" /></button>
      </div>
    ))}
    <button type="button" className="inline-flex items-center gap-1.5 text-[14px] text-blue" onClick={() => onChange([...arms, { name: String.fromCharCode(65 + arms.length), successes: '', trials: '' }])}><Plus className="w-4 h-4" /> Add option</button>
  </div>);
};

const TONE = { good: 'text-green', warn: 'text-orange', plain: 'text-label' };

export const EngineMethod: React.FC<{ method: Method; dataset: Dataset }> = ({ method: m, dataset }) => {
  const run = useCapability(m.cap, dataset);
  const logRun = useLogRun();
  const [values, setValues] = useState<Values>(() => initialValues(m.fields, dataset));
  const [ran, setRan] = useState<Values | null>(null);
  const issue = problems(m.fields, values) ?? m.check?.(values) ?? null;
  const singles = m.fields.filter(f => f.kind === 'column').map(f => values[f.key]).filter(Boolean);
  const r = run.result as any;

  useEffect(() => {
    if (!r || !ran) return;
    let headline = '';
    try { headline = m.headline(r, ran); } catch { headline = m.title; }
    logRun({ kind: 'engine', title: m.title, summary: headline, status: 'succeeded', params: { capability: m.cap, params: storedParams(m, toParams(m, m.fields, ran)), runId: r.runId, view: { kind: 'method', methodId: m.id, values: storedValues(m, ran) } }, result: r });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [r]);

  let headline = '', tone: keyof typeof TONE = 'plain', body: React.ReactNode = null;
  if (r && ran) {
    try { headline = m.headline(r, ran); tone = m.tone?.(r, ran) ?? 'plain'; body = m.render(r, ran); }
    catch { headline = 'The result arrived but couldn’t be displayed fully.'; }
  }
  const visible = m.fields.filter(f => shown(f, values));
  return (
    <div className="space-y-6">
      <div className="space-y-5" data-agent={`area-${m.id}`}>
        <header>
          <p className="text-[13px] font-semibold text-blue">{m.title}</p>
          <h3 className="mt-1 text-[24px] sm:text-[28px] leading-[1.15] font-bold tracking-[-0.02em] text-label">{m.answers}</h3>
        </header>
        {visible.length > 0 && (
          <Group title="Settings" footer={issue && run.phase === 'idle' ? issue : undefined}>
            {visible.map((f, i) => (
              <FieldInput key={f.key} id={`${m.id}-${f.key}`} field={f} dataset={dataset} value={values[f.key]} last={i === visible.length - 1}
                taken={f.kind === 'columns' ? singles : []} onChange={x => setValues(prev => ({ ...prev, [f.key]: x }))} />
            ))}
          </Group>
        )}
        <RunBar run={run} large label="Run" agent={`${m.id}-run`} disabled={!!issue}
          onRun={() => { setRan(values); run.run(toParams(m, m.fields, values), { withDataset: m.fields.some(f => f.kind === 'column' || f.kind === 'columns') }); }} />
      </div>
      {r && ran && (
        <div className="card p-5 sm:p-7 space-y-6 animate-fade-in" role="region" aria-label="Result">
          <div>
            <p className={`text-[13px] font-semibold ${tone === 'good' ? 'text-green' : tone === 'warn' ? 'text-orange' : 'text-label-2'}`}>{tone === 'good' ? 'Clear finding' : tone === 'warn' ? 'Read with care' : 'Result'} · {m.title}</p>
            <p className="mt-1.5 text-[20px] sm:text-[24px] leading-[1.25] font-semibold tracking-[-0.01em] text-label">{headline}</p>
          </div>
          {body}
          <ResultFooter agent={`pin-${m.id}`} provenance={<Provenance manifest={r.manifest} runId={r.runId} notes={r.notes} />}
            pin={{ title: m.title, headline, view: { kind: 'method', methodId: m.id, values: storedValues(m, ran) }, capability: m.cap, params: storedParams(m, toParams(m, m.fields, ran)), result: r }} />
        </div>
      )}
    </div>
  );
};

/** One group of methods: a list of its questions beside the chosen one (stacked on small screens). */
export default function MethodPanel({ group, dataset, builtins = {}, only, pick }: {
  group: GroupId; dataset: Dataset; builtins?: Record<string, BuiltinMethod>; /** Show just this method, without the list (the page has its own). */ only?: string;
  /** Open this method (a new `n` re-opens it). */ pick?: { id: string; n: number };
}) {
  const ids = useMemo(() => GROUP_METHODS[group].filter(id => (!only || id === only) && (builtins[id] || ENGINE_METHODS[id])), [group, builtins, only]);
  const [active, setActive] = useState(ids[0]);
  useEffect(() => { if (pick && ids.includes(pick.id)) setActive(pick.id); }, [pick, ids]);
  const guide = GUIDES[group];
  const title = (id: string) => builtins[id]?.title ?? ENGINE_METHODS[id]?.title ?? id;
  const question = (id: string) => builtins[id]?.answers || ENGINE_METHODS[id]?.answers || '';
  if (ids.length <= 1) return <>{ids.map(id => <div key={id}>{builtins[id] ? builtins[id].render() : <EngineMethod method={ENGINE_METHODS[id]} dataset={dataset} />}</div>)}</>;
  return (
    <div className="grid grid-cols-1 lg:grid-cols-[280px_minmax(0,1fr)] gap-6 lg:gap-8 items-start">
      <nav className="space-y-3 lg:sticky lg:top-24" aria-label="Methods">
        {/* Phones: a row of pills. */}
        <div className="lg:hidden -mx-4 px-4 overflow-x-auto scrollbar-none">
          <div className="flex w-max gap-2" role="tablist">
            {ids.map(id => (
              <button key={id} type="button" role="tab" aria-selected={active === id} data-agent={`method-${id}`} onClick={() => setActive(id)}
                className={`h-9 px-4 rounded-full text-[14px] whitespace-nowrap transition-colors ${active === id ? 'bg-label text-canvas' : 'bg-fill text-label'}`}>{title(id)}</button>
            ))}
          </div>
        </div>
        {/* Wide screens: a settings-style list with each method's question. */}
        <ul className="hidden lg:block rounded-[14px] bg-raised overflow-hidden" style={{ boxShadow: 'var(--elevation-1)' }} role="tablist">
          {ids.map((id, i) => {
            const on = active === id;
            return (
              <li key={id}>
                <button type="button" role="tab" aria-selected={on} data-agent={`method-${id}`} onClick={() => setActive(id)}
                  className={`w-full text-left pl-4 transition-colors ${on ? 'bg-blue text-white' : 'hover:bg-fill/60'}`}>
                  <span className="flex items-center gap-2 py-2.5 pr-3" style={{ boxShadow: i < ids.length - 1 && !on ? 'inset 0 -0.5px 0 var(--separator, rgba(60,60,67,0.18))' : undefined }}>
                    <span className="flex-1 min-w-0">
                      <span className={`block text-[14.5px] leading-snug ${on ? 'text-white font-medium' : 'text-label'}`}>{title(id)}</span>
                      {question(id) && <span className={`block text-[12px] leading-snug line-clamp-2 ${on ? 'text-white/80' : 'text-label-2'}`}>{question(id)}</span>}
                    </span>
                    <ChevronRight className={`w-4 h-4 shrink-0 ${on ? 'text-white/80' : 'text-label-3'}`} />
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
        {guide && <Guide guide={guide} onPick={setActive} />}
      </nav>
      <div className="min-w-0">
        {ids.map(id => (
          <div key={id} hidden={active !== id}>
            {builtins[id] ? builtins[id].render() : <EngineMethod method={ENGINE_METHODS[id]} dataset={dataset} />}
          </div>
        ))}
      </div>
    </div>
  );
}
