/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React from 'react';
import Orb from './Orb';
import { Icon } from './icons/Icon';
import { CAPABILITIES } from '../swarm/catalog';
import type { ApprovalMode, RunStatus, SwarmRun, TaskState } from '../swarm/runtime';
import { AGENT_SPEED_KEY, agentSpeed, type AgentSpeed } from '../swarm/interaction';

// Shared pieces of the agent views (the chat's run card and the Agents panel).

export const STATUS_TEXT: Record<RunStatus, string> = {
  awaiting_approval: 'Waiting for your approval', running: 'Working', paused: 'Paused', cancelling: 'Cancelling…',
  completed: 'Completed', partial: 'Partly completed', failed: 'Failed', cancelled: 'Cancelled',
};

export const isActive = (run: SwarmRun) => ['running', 'paused', 'cancelling', 'awaiting_approval'].includes(run.status);

export const taskLabel = (t: TaskState) => CAPABILITIES[t.capability]?.label(t.params) ?? t.capability;

export const plannedByText = (run: SwarmRun) =>
  run.plannedBy === 'rules' ? 'built-in rules, no AI call' : run.plannedBy === 'cache' ? 'a saved plan, no AI call' : 'AI, 1 call';

/** Each step's state: the orange orb while an agent works on it, then done, failed, blocked or cancelled. */
export function TaskIcon({ t, size = 20 }: { t: TaskState; size?: number }) {
  if (t.status === 'running' || t.status === 'verifying') return <Orb ai state={t.status === 'verifying' ? 'searching' : 'working'} label={t.status === 'verifying' ? 'Checking' : 'Working'} />;
  if (t.status === 'completed') return <Icon name="check" size={size} className="text-green" label="Done" />;
  if (t.status === 'failed') return <Icon name="close" size={size} className="text-red" label="Failed" />;
  if (t.status === 'blocked' || t.status === 'awaiting_approval') return <Icon name="danger" size={size} className="text-orange" label={t.status === 'blocked' ? 'Blocked' : 'Waiting for approval'} />;
  if (t.status === 'cancelled') return <Icon name="forbidden" size={size} className="text-label-3" label="Cancelled" />;
  const d = Math.round(size * 0.8);
  return <span className="block rounded-full border-[1.5px] border-dashed border-label-3" style={{ width: d, height: d }} aria-label="Waiting" />;
}

/** Whether the run is waiting for the user to start it. */
export const canStart = (run: SwarmRun) =>
  run.status === 'awaiting_approval' && run.tasks.every(x => x.status === 'pending' || x.status === 'awaiting_approval');

/** The data changes made by a finished run can be undone in one step. */
export const canUndo = (run: SwarmRun) =>
  !isActive(run) && !!run.startVersionId && !!run.report && run.report.data.endVersionId !== run.startVersionId;

const APPROVAL: { id: ApprovalMode; title: string; desc: string; icon: 'eye' | 'shield' }[] = [
  { id: 'auto', title: 'Watch them work', desc: 'Agents start at once. Every change is a saved version you can undo; pause or stop them any time.', icon: 'eye' },
  { id: 'ask', title: 'Ask me first', desc: 'Agents plan first. Changes to your data, models and dashboards wait for your approval.', icon: 'shield' },
];

/** Whether agents run on their own (you watch) or wait for your approval before changing anything. */
export function ApprovalSwitch({ mode, onChange, compact = false }: { mode: ApprovalMode; onChange: (m: ApprovalMode) => void; compact?: boolean }) {
  if (compact) {
    return (
      <div className="segmented w-full" role="group" aria-label="Agent approval">
        {APPROVAL.map(o => <button key={o.id} type="button" className="flex-1" aria-pressed={mode === o.id} onClick={e => { e.stopPropagation(); onChange(o.id); }}>{o.title}</button>)}
      </div>
    );
  }
  return (
    <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Agent approval">
      {APPROVAL.map(o => {
        const on = mode === o.id;
        return (
          <button key={o.id} type="button" role="radio" aria-checked={on} data-agent={`agents-approval-${o.id}`}
            onClick={e => { e.stopPropagation(); onChange(o.id); }}
            className={`relative text-left rounded-2xl p-3.5 transition-[box-shadow,background-color] ${on ? 'bg-raised ring-2 ring-label shadow-[0_6px_18px_-12px_rgba(0,0,0,.35)]' : 'ring-1 ring-separator hover:bg-fill/60'}`}>
            <span className="flex items-center gap-2">
              <Icon name={o.icon} size={20} className={on ? 'text-label' : 'text-label-2'} />
              <span className="text-sm font-semibold text-label">{o.title}</span>
              <span className={`ml-auto grid place-items-center w-[18px] h-[18px] rounded-full ${on ? 'bg-label' : 'ring-[1.5px] ring-inset ring-label-3'}`} aria-hidden="true">
                {on && <span className="w-1.5 h-1.5 rounded-full bg-canvas" />}
              </span>
            </span>
            <span className="mt-1.5 block text-xs leading-relaxed text-label-2">{o.desc}</span>
          </button>
        );
      })}
    </div>
  );
}

/** How fast agents move on the page. Reduced motion always means Instant. */
export function SpeedSwitch() {
  const [speed, setSpeed] = React.useState<AgentSpeed>(() => agentSpeed());
  const pick = (v: AgentSpeed) => { setSpeed(v); try { localStorage.setItem(AGENT_SPEED_KEY, v); } catch { /* private window */ } };
  return (
    <div className="flex items-center gap-2">
      <div className="segmented segmented-compact" role="group" aria-label="Agent speed">
        {(['natural', 'fast', 'instant'] as AgentSpeed[]).map(v => (
          <button key={v} type="button" className="flex-1" aria-pressed={speed === v} onClick={() => pick(v)}>{v[0].toUpperCase() + v.slice(1)}</button>
        ))}
      </div>
    </div>
  );
}
