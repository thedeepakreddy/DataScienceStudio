/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React from 'react';
import { AGENTS } from '../swarm/agents';
import { CAPABILITIES } from '../swarm/catalog';
import type { SwarmRun, TaskState } from '../swarm/runtime';
import Orb from './Orb';
import { Icon } from './icons/Icon';
import { STATUS_TEXT, canStart, canUndo, isActive, plannedByText, taskLabel } from './swarmBits';

interface ChatRunCardProps {
  run: SwarmRun;
  /** Only the current run can be controlled; older ones are a record. */
  live: boolean;
  onRun: () => void;
  onApproveTask: (id: string) => void;
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void;
  onDiscard: () => void;
  onUndo?: (versionId: string) => void;
  onDetails: () => void;
}

/** How long a step took: "0.4 s", "12 s", "1 min 5 s". */
export function took(t: Pick<TaskState, 'startedAt' | 'endedAt'>): string | null {
  if (t.startedAt == null || t.endedAt == null || t.endedAt < t.startedAt) return null;
  const s = (t.endedAt - t.startedAt) / 1000;
  if (s < 10) return `${s.toFixed(1)} s`;
  if (s < 60) return `${Math.round(s)} s`;
  const m = Math.floor(s / 60), r = Math.round(s % 60);
  return `${m} min${r ? ` ${r} s` : ''}`;
}

/** Each step's state, drawn for the chat: the orange orb while an agent works on it. */
function StepIcon({ t }: { t: TaskState }) {
  if (t.status === 'running' || t.status === 'verifying') return <Orb ai state={t.status === 'verifying' ? 'searching' : 'working'} label={t.status === 'verifying' ? 'Checking' : 'Working'} />;
  if (t.status === 'completed') return <Icon name="check" size={20} className="text-green" label="Done" />;
  if (t.status === 'failed') return <Icon name="close" size={20} className="text-red" label="Failed" />;
  if (t.status === 'blocked' || t.status === 'awaiting_approval') return <Icon name="danger" size={20} className="text-orange" label={t.status === 'blocked' ? 'Blocked' : 'Waiting for approval'} />;
  if (t.status === 'cancelled') return <Icon name="close" size={20} className="text-label-3" label="Cancelled" />;
  return <span className="block w-4 h-4 m-0.5 rounded-full border-[1.5px] border-dashed border-label-3" aria-label="Waiting" />;
}

/** The agent team's work for one chat request: plan, live steps and the report. */
export default function ChatRunCard({ run, live, ...on }: ChatRunCardProps) {
  const active = live && isActive(run);
  const approvalOf = (c: string) => CAPABILITIES[c]?.approval;
  // "Approve and Run" covers the tasks that may be approved together; a task
  // that needs its own approval (custom code, registering a model) gets its own button.
  const batchWaiting = run.tasks.some(t => !t.approved && approvalOf(t.capability) === 'batch');
  const onlySeparate = run.tasks.every(t => t.approved || approvalOf(t.capability) === 'separate');
  const report = run.report;
  const done = run.tasks.filter(t => t.status === 'completed').length;
  const total = run.tasks.length;
  return (
    <div className="mt-3 rounded-2xl bg-raised ring-1 ring-separator shadow-[0_1px_2px_rgba(0,0,0,.04)] overflow-hidden" data-swarm-ui data-agent="chat-run-card">
      <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-xs">
        <p className="text-label-2 min-w-0 truncate"><span className="font-semibold text-label">{STATUS_TEXT[run.status]}</span>{total > 0 && ` · ${done} of ${total} step${total === 1 ? '' : 's'}`}</p>
        <p className="text-label-3 shrink-0" title={`Planned by ${plannedByText(run)}`}>{run.plannedBy === 'ai' ? 'Planned by AI' : run.plannedBy === 'cache' ? 'Saved plan' : 'Built-in plan'}</p>
      </div>
      <div className="h-[3px] bg-fill" role="progressbar" aria-label="Steps done" aria-valuenow={done} aria-valuemin={0} aria-valuemax={total}>
        <div className="h-full transition-[width] duration-500" style={{ width: `${total ? (done / total) * 100 : 0}%`, background: 'linear-gradient(90deg,#C15F3C,#E9C9A8)' }} />
      </div>

      <ol className="divide-y divide-separator">
        {run.tasks.map(t => {
          const agent = AGENTS[t.role];
          const time = t.status === 'completed' ? took(t) : null;
          return (
            <li key={t.id} className="flex items-start gap-2.5 px-3.5 py-2.5">
              <span className="w-5 h-5 grid place-items-center shrink-0 mt-px"><StepIcon t={t} /></span>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-medium text-label leading-snug">{taskLabel(t)}</p>
                <p className="text-xs text-label-2 leading-snug">
                  <span className="font-medium" style={{ color: agent.color }}>{agent.name}</span>
                  {t.status === 'running' && ' · working'}
                  {t.dynamic && ' · added while working'}
                  {CAPABILITIES[t.capability]?.approval === 'separate' && !t.approved && t.status !== 'completed' && ' · needs its own approval'}
                  {t.note?.startsWith('Waiting for step ') && t.status === 'pending' && ` · ${t.note.replace(/\.$/, '').toLowerCase()}`}
                </p>
                {t.result?.summary && t.status === 'completed' && <p className="mt-0.5 text-xs text-label-2 leading-snug">{t.result.summary}</p>}
                {t.capability === 'sql.query' && t.status === 'completed' && <SqlPreview data={t.result?.data} />}
                {(t.error || t.note) && t.status !== 'completed' && !t.note?.startsWith('Waiting for step ') && <p className="mt-0.5 text-xs text-orange leading-snug">{t.error ?? t.note}</p>}
              </div>
              {time && <span className="text-[11px] text-label-3 tabular-nums shrink-0 mt-0.5">{time}</span>}
              {live && !t.approved && !['completed', 'failed', 'cancelled', 'blocked'].includes(t.status) && (approvalOf(t.capability) === 'separate' || (t.status === 'awaiting_approval' && run.status !== 'awaiting_approval')) && (
                <button type="button" className="btn btn-sm btn-primary shrink-0" onClick={() => on.onApproveTask(t.id)}>Approve</button>
              )}
            </li>
          );
        })}
      </ol>

      {report && (
        <div className="border-t border-separator px-3.5 py-3 space-y-1 text-xs">
          <p className="text-[13px] font-semibold text-label">{report.headline}</p>
          {report.bySteps && report.bySteps.length > 1 && (
            <p className="text-label-2">{report.bySteps.map(b => `${b.step} ${b.count}`).join(' · ')}</p>
          )}
          {report.orchestrator && (
            <div className={report.orchestrator.verdict === 'needs_you' ? 'text-orange' : 'text-label-2'}>
              <p><span className="font-medium" style={{ color: AGENTS.orchestrator.color }}>Orchestrator review</span>{report.orchestrator.usedAi ? ' (AI-checked)' : ''}: {report.orchestrator.summary}</p>
              {report.orchestrator.verdict === 'needs_you' && report.orchestrator.issues.slice(0, 4).map((i, k) => <p key={k}>• {i}</p>)}
            </div>
          )}
          {report.reviews.filter(r => !r.agrees).map(r => <p key={r.label} className="text-orange">Contradiction — {r.label}: {r.detail}</p>)}
          {report.incidents.map((i, k) => (
            <p key={k} className={i.state === 'closed' ? 'text-label-2' : 'text-orange'}>
              {i.state === 'closed' ? 'Fixed on its own' : 'Needs you'}: {i.diagnosis}{i.repair ? ` (${i.repair})` : ''}
            </p>
          ))}
          {report.problems.map(p => <p key={p.label} className="text-orange">{p.label}: {p.reason}</p>)}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5 border-t border-separator bg-well px-3 py-2.5">
        {live && canStart(run) && !onlySeparate && (
          <button type="button" className="btn btn-sm btn-primary" onClick={on.onRun}>
            <Icon name="play" size={15} /> {batchWaiting ? 'Approve and Run' : 'Run'}
          </button>
        )}
        {live && canStart(run) && <button type="button" className="btn btn-sm btn-plain text-label-2" onClick={on.onDiscard}>Cancel</button>}
        {active && run.status === 'running' && <button type="button" className="btn btn-sm btn-secondary" onClick={on.onPause}><Icon name="pause" size={15} /> Pause</button>}
        {active && run.status === 'paused' && <button type="button" className="btn btn-sm btn-secondary" onClick={on.onResume}><Icon name="play" size={15} /> Resume</button>}
        {active && !canStart(run) && <button type="button" className="btn btn-sm btn-plain text-label-2" onClick={on.onCancel}><Icon name="stop" size={13} /> Stop</button>}
        {on.onUndo && canUndo(run) && (
          <button type="button" className="btn btn-sm btn-secondary" onClick={() => on.onUndo!(run.startVersionId!)}><Icon name="undo" size={15} /> Undo all</button>
        )}
        {/* Clears the finished workflow (and the panels' glows) so a new run can start, like Clear in the Agents panel. */}
        {live && !active && !canStart(run) && <button type="button" className="btn btn-sm btn-plain text-label-2" onClick={on.onDiscard}>Clear</button>}
        <button type="button" className="btn btn-sm btn-plain ml-auto" onClick={on.onDetails}>Details</button>
      </div>
    </div>
  );
}

/** The first rows of a query result, so the answer is right in the chat. */
function SqlPreview({ data }: { data: unknown }) {
  const r = data as { columns?: string[]; rows?: Record<string, unknown>[]; total?: number } | undefined;
  if (!r?.columns?.length || !r.rows) return null;
  const rows = r.rows.slice(0, 8);
  return (
    <div className="mt-2 overflow-x-auto rounded-xl ring-1 ring-separator">
      <table className="w-full text-xs tabular-nums font-code">
        <thead><tr>{r.columns.map(c => <th key={c} className="px-2.5 py-1.5 text-left font-medium text-label-2 whitespace-nowrap">{c}</th>)}</tr></thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} className="border-t border-separator">
              {r.columns!.map(c => <td key={c} className="px-2.5 py-1.5 text-label whitespace-nowrap">{row[c] == null ? '' : String(row[c])}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      {(r.total ?? rows.length) > rows.length && <p className="px-2.5 py-1.5 text-[11px] text-label-3 font-sans">Showing {rows.length} of {r.total?.toLocaleString()} rows.</p>}
    </div>
  );
}
