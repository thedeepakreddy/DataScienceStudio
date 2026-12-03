/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The notebook's side panel: an outline to move around, the variables in the kernel's memory
// (tables open in the data viewer), the project's tables, and a timeline of what ran.
import React, { useMemo } from 'react';
import { Box, Braces, Brackets, Hash, LineChart, ListTree, RefreshCw, Table as TableIcon, ToggleLeft, Type, Variable, Timer, Database, AlertTriangle, Check } from 'lucide-react';
import type { KernelVariable } from '../../notebook/kernelClient';
import type { OutlineItem } from '../../notebook/outputs';
import { fmtMs } from './CellOutput';

export type SideTab = 'outline' | 'variables' | 'tables' | 'runs';
export interface RunRecord { cellId: string; no: number | string; ms: number; status: 'ok' | 'error' | 'timeout'; at: number; memoryMb?: number | null }

const KIND = {
  table: { icon: TableIcon, label: 'Tables', tint: 'text-blue' },
  number: { icon: Hash, label: 'Numbers', tint: 'text-teal' },
  text: { icon: Type, label: 'Text', tint: 'text-orange' },
  boolean: { icon: ToggleLeft, label: 'Yes / no', tint: 'text-green' },
  array: { icon: Brackets, label: 'Arrays', tint: 'text-blue' },
  collection: { icon: Braces, label: 'Lists and dictionaries', tint: 'text-label-2' },
  model: { icon: Box, label: 'Models', tint: 'text-pink' },
  chart: { icon: LineChart, label: 'Charts', tint: 'text-label-2' },
  other: { icon: Variable, label: 'Other', tint: 'text-label-3' },
} as const;

const fmtBytes = (b?: number) => b == null ? '' : b > 1e9 ? `${(b / 1e9).toFixed(1)} GB` : b > 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} kB`;

export default function NotebookSide({ tab, onTab, outline, onJump, currentCell, variables, variablesNote, onRefreshVariables, onOpenVariable, onInsertName, tables, runs, onClearRuns, memoryMb, memoryLimitMb }: {
  tab: SideTab; onTab: (t: SideTab) => void;
  outline: OutlineItem[]; onJump: (cellId: string) => void; currentCell: string | null;
  variables: KernelVariable[] | null; variablesNote: string | null; onRefreshVariables: () => void;
  onOpenVariable: (name: string) => void; onInsertName: (name: string) => void;
  tables: React.ReactNode;
  runs: RunRecord[]; onClearRuns: () => void;
  memoryMb?: number | null; memoryLimitMb?: number | null;
}) {
  const groups = useMemo(() => {
    const g = new Map<KernelVariable['kind'], KernelVariable[]>();
    for (const v of variables ?? []) g.set(v.kind, [...(g.get(v.kind) ?? []), v]);
    return (Object.keys(KIND) as Array<KernelVariable['kind']>).filter(k => g.has(k)).map(k => [k, g.get(k)!] as const);
  }, [variables]);
  const slowest = Math.max(1, ...runs.map(r => r.ms));
  const totalMs = runs.reduce((s, r) => s + r.ms, 0);

  const TABS: Array<[SideTab, string, React.ComponentType<{ className?: string }>]> = [
    ['outline', 'Outline', ListTree], ['variables', 'Variables', Variable], ['tables', 'Tables', Database], ['runs', 'Runs', Timer],
  ];

  return (
    <aside className="nb-side card !rounded-[20px] flex flex-col min-h-0 overflow-hidden" aria-label="Notebook panel">
      <div className="p-2 border-b border-separator">
        <div className="grid grid-cols-4 gap-1" role="tablist" aria-label="Panel">
          {TABS.map(([id, label, Icon]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} data-agent={`jupyter-side-${id}`} onClick={() => onTab(id)}
              className={`flex flex-col items-center gap-0.5 rounded-[10px] py-1.5 text-[11px] font-medium transition-colors ${tab === id ? 'bg-blue/10 text-blue' : 'text-label-2 hover:bg-fill'}`}>
              <Icon className="w-4 h-4" />{label}
            </button>
          ))}
        </div>
      </div>
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3" role="tabpanel">
        {tab === 'outline' && (
          outline.length === 0
            ? <p className="text-[13px] text-label-2 px-1">Headings in text cells, and the first comment of each code cell, appear here.</p>
            : <nav aria-label="Outline"><ul className="space-y-0.5">
                {outline.map((o, i) => (
                  <li key={`${o.cellId}-${i}`}>
                    <button type="button" onClick={() => onJump(o.cellId)}
                      className={`w-full text-left rounded-[9px] px-2 py-1.5 hover:bg-fill truncate ${o.cellId === currentCell ? 'bg-fill' : ''} ${o.kind === 'heading' ? (o.level === 1 ? 'text-[14px] font-semibold text-label' : o.level === 2 ? 'pl-4 text-[13px] font-medium text-label' : 'pl-6 text-[13px] text-label') : 'pl-4 font-mono text-[11.5px] text-label-2'}`}
                      style={o.kind === 'code' ? { paddingLeft: 16 + (Math.max(0, (outline.slice(0, i).reverse().find(x => x.kind === 'heading')?.level ?? 0) - 1)) * 8 } : undefined}>
                      {o.text}
                    </button>
                  </li>
                ))}
              </ul></nav>
        )}

        {tab === 'variables' && (
          <div className="space-y-3">
            <div className="flex items-center gap-2 px-1">
              <p className="flex-1 text-[12px] text-label-2">{variables ? `${variables.length} in memory` : 'In the kernel’s memory'}</p>
              <button type="button" className="btn btn-icon w-7 h-7" aria-label="Refresh variables" data-agent="jupyter-variables-refresh" onClick={onRefreshVariables}><RefreshCw className="w-3.5 h-3.5" /></button>
            </div>
            {variablesNote && <p className="text-[13px] text-label-2 px-1">{variablesNote}</p>}
            {variables?.length === 0 && !variablesNote && <p className="text-[13px] text-label-2 px-1">Nothing yet. Run a cell that makes a variable.</p>}
            {groups.map(([kind, list]) => {
              const K = KIND[kind];
              return (
                <section key={kind} aria-label={K.label}>
                  <p className="px-1 pb-1 text-[11px] font-semibold tracking-[0.08em] text-label-3 uppercase">{K.label}</p>
                  <ul className="space-y-0.5">
                    {list.map(v => (
                      <li key={v.name}>
                        <button type="button" className="w-full flex items-start gap-2 rounded-[10px] px-2 py-1.5 text-left hover:bg-fill group" data-agent={`jupyter-var-${v.name}`}
                          title={kind === 'table' ? 'Open in the data viewer' : 'Insert the name into the cell'}
                          onClick={() => (kind === 'table' ? onOpenVariable(v.name) : onInsertName(v.name))}>
                          <K.icon className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${K.tint}`} />
                          <span className="flex-1 min-w-0">
                            <span className="flex items-baseline gap-1.5">
                              <span className="font-mono text-[12.5px] font-semibold text-label truncate">{v.name}</span>
                              <span className="text-[11px] text-label-3 truncate">{v.type}</span>
                            </span>
                            <span className="block text-[11.5px] text-label-2 truncate tabular-nums">
                              {kind === 'table' && v.shape ? `${v.shape[0].toLocaleString()} rows × ${v.shape[1]}${v.memory ? ` · ${fmtBytes(v.memory)}` : ''}` : v.shape ? `${v.shape.join(' × ')} · ${v.preview ?? ''}` : v.preview}
                            </span>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        )}

        {tab === 'tables' && tables}

        {tab === 'runs' && (
          <div className="space-y-3">
            {memoryMb != null && (
              <div className="rounded-[12px] bg-well px-3 py-2.5 space-y-1.5">
                <p className="flex items-center text-[12px] text-label-2"><span className="flex-1">Kernel memory</span><b className="text-label tabular-nums">{memoryMb >= 1024 ? `${(memoryMb / 1024).toFixed(2)} GB` : `${Math.round(memoryMb)} MB`}</b>{memoryLimitMb ? <span className="tabular-nums">&nbsp;of {memoryLimitMb >= 1024 ? `${(memoryLimitMb / 1024).toFixed(0)} GB` : `${memoryLimitMb} MB`}</span> : null}</p>
                {memoryLimitMb ? <div className="h-1.5 rounded-full bg-fill overflow-hidden"><span className={`block h-full rounded-full ${memoryMb / memoryLimitMb > 0.8 ? 'bg-orange' : 'bg-blue'}`} style={{ width: `${Math.min(100, (memoryMb / memoryLimitMb) * 100)}%` }} /></div> : null}
              </div>
            )}
            {runs.length === 0
              ? <p className="text-[13px] text-label-2 px-1">Each run appears here with how long it took, so slow cells stand out.</p>
              : <>
                  <div className="flex items-center px-1 text-[12px] text-label-2">
                    <span className="flex-1">{runs.length} run{runs.length === 1 ? '' : 's'} · {fmtMs(totalMs)} in all</span>
                    <button type="button" className="text-blue font-medium" onClick={onClearRuns}>Clear</button>
                  </div>
                  <ol className="space-y-1" aria-label="Runs, newest first">
                    {[...runs].reverse().map((r, i) => (
                      <li key={`${r.at}-${i}`}>
                        <button type="button" className="w-full rounded-[10px] px-2 py-1.5 hover:bg-fill text-left space-y-1" onClick={() => onJump(r.cellId)}>
                          <span className="flex items-center gap-2 text-[12px]">
                            {r.status === 'ok' ? <Check className="w-3 h-3 text-green" /> : <AlertTriangle className="w-3 h-3 text-red" />}
                            <span className="font-mono text-label">[{r.no}]</span>
                            <span className="flex-1 text-label-3">{new Date(r.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
                            <span className="tabular-nums text-label font-medium">{fmtMs(r.ms)}</span>
                          </span>
                          <span className="block h-1 rounded-full bg-fill overflow-hidden">
                            <span className={`block h-full rounded-full ${r.status === 'ok' ? 'bg-blue' : 'bg-red'}`} style={{ width: `${Math.max(2, (r.ms / slowest) * 100)}%` }} />
                          </span>
                        </button>
                      </li>
                    ))}
                  </ol>
                </>}
          </div>
        )}
      </div>
    </aside>
  );
}


