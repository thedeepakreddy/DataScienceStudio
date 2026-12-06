/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The Agents panel: how the team works (approval and speed), the current run in detail (the
// request, progress, the task map, every step, the completion report, incidents, the run's counts
// and the team's messages), recent runs, and every agent's skill sheet. Requests are made in the
// Ask AI chat; this is where the details live.
import React, { useState } from 'react';
import { AGENTS } from '../swarm/agents';
import { CAPABILITIES } from '../swarm/catalog';
import type { ApprovalMode, RunStatus, SwarmRun, TaskState } from '../swarm/runtime';
import { ApprovalSwitch, SpeedSwitch, STATUS_TEXT, TaskIcon, canUndo, plannedByText, taskLabel } from './swarmBits';
import { SKILLS } from '../swarm/skills';
import type { AgentRole } from '../swarm/agents';
import Orb from './Orb';
import { Icon, type IconName } from './icons/Icon';
import { took } from './ChatRunCard';
import { Group, GroupTitle, Row, SidePanel, StatusPill } from './sheet/SheetKit';

interface SwarmPanelProps {
  onClose: () => void;
  run: SwarmRun | null;
  /** Recent runs, newest first. */
  history: SwarmRun[];
  onApproveAndRun: () => void;
  onApproveTask: (id: string) => void;
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void;
  onCancelTask: (id: string) => void;
  onDiscard: () => void;
  onUndoAll: (versionId: string) => void;
  approvalMode: ApprovalMode;
  onApprovalMode: (m: ApprovalMode) => void;
}

/** Groups tasks into levels: a task sits one level after the last task it waits for. */
export function taskLevels(tasks: TaskState[]): TaskState[][] {
  const level = new Map<string, number>();
  const byId = new Map(tasks.map(t => [t.id, t]));
  const of = (t: TaskState, seen = new Set<string>()): number => {
    if (level.has(t.id)) return level.get(t.id)!;
    if (seen.has(t.id)) return 0;
    seen.add(t.id);
    const deps = t.dependsOn.map(d => byId.get(d)).filter(Boolean) as TaskState[];
    const l = deps.length ? Math.max(...deps.map(d => of(d, seen))) + 1 : 0;
    level.set(t.id, l);
    return l;
  };
  const out: TaskState[][] = [];
  for (const t of tasks) (out[of(t)] ??= []).push(t);
  return out.filter(Boolean);
}

const INCIDENT_TEXT = { detected: 'Detected', diagnosing: 'Diagnosing', repairing: 'Repairing', validating: 'Checking the repair', closed: 'Fixed', escalated: 'Needs you' } as const;

/** How a finished run ended, as an icon. */
const RUN_ICON: Partial<Record<RunStatus, { icon: IconName; tone: string }>> = {
  completed: { icon: 'check', tone: 'text-green' },
  partial: { icon: 'danger', tone: 'text-orange' },
  failed: { icon: 'close', tone: 'text-red' },
  cancelled: { icon: 'forbidden', tone: 'text-label-3' },
};

const dateTime = (t: number) => new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });

/** The team's work in detail: task map, steps, reviews, incidents and messages. Requests are made in the Ask AI chat. */
export default function SwarmPanel(props: SwarmPanelProps) {
  const { run } = props;
  const [view, setView] = useState<'work' | 'team'>('work');
  const teamSize = Object.keys(AGENTS).length;

  const tabs = (
    <div className="segmented w-full" role="tablist" aria-label="Agents view">
      <button type="button" role="tab" className="flex-1" aria-selected={view === 'work'} onClick={() => setView('work')} data-agent="agents-tab-work">Work</button>
      <button type="button" role="tab" className="flex-1" aria-selected={view === 'team'} onClick={() => setView('team')} data-agent="agents-tab-team">Team ({teamSize})</button>
    </div>
  );

  return (
    <SidePanel labelId="swarm-title" title="Agents" agent="agents-panel" swarmUi width={580} onClose={props.onClose} bar={tabs}
      subtitle={`A team of ${teamSize} specialists that works through the studio for you.`}>
      {view === 'team' ? <TeamView /> : (
        <>
          <Group title="How they work" bare agent="agents-settings">
            <ApprovalSwitch mode={props.approvalMode} onChange={props.onApprovalMode} />
            <div className="rounded-2xl ring-1 ring-separator">
              <Row icon={<Icon name="bolt" size={22} className="text-label-2" />} title="Speed on the page" stack
                desc="How fast agents move and type. With reduced motion it is always Instant.">
                <SpeedSwitch />
              </Row>
            </div>
          </Group>
          {run ? <RunDetails {...props} run={run} /> : <NoRun history={props.history} />}
        </>
      )}
    </SidePanel>
  );
}

/** Nothing running: how to start, and the runs before. */
function NoRun({ history }: { history: SwarmRun[] }) {
  return (
    <>
      <div className="rounded-2xl ring-1 ring-separator px-5 py-6 text-center">
        <Icon name="agents" size={34} className="mx-auto text-label-3" />
        <p className="mt-2 font-display text-[19px] font-semibold tracking-tight text-label">Nothing running</p>
        <p className="mx-auto mt-1 max-w-[380px] text-[13px] leading-relaxed text-label-2">
          Ask the team in the <span className="font-medium text-label">Ask AI</span> chat, for example “Clean the data and train a model”.
          You’ll see each agent working on the page, and every detail appears here.
        </p>
      </div>
      {history.length > 0 && (
        <Group title="Recent runs" agent="agents-recent">
          {history.slice(0, 8).map(h => {
            const end = RUN_ICON[h.status];
            return (
              <div key={h.id} className="flex items-start gap-3 px-3.5 py-3">
                {end ? <Icon name={end.icon} size={20} className={`mt-px ${end.tone}`} label={STATUS_TEXT[h.status]} /> : <span className="w-5 h-5 grid place-items-center"><Orb ai state="working" label={STATUS_TEXT[h.status]} /></span>}
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-label line-clamp-2">“{h.request}”</p>
                  <p className="mt-0.5 text-xs text-label-2 tabular-nums">{STATUS_TEXT[h.status]} · {h.tasks.length} step{h.tasks.length === 1 ? '' : 's'} · {dateTime(h.createdAt)}</p>
                  {h.report && <p className="mt-0.5 text-xs text-label-3">{h.report.headline}</p>}
                </div>
              </div>
            );
          })}
        </Group>
      )}
    </>
  );
}

function RunDetails(props: SwarmPanelProps & { run: SwarmRun }) {
  const { run } = props;
  const [showMessages, setShowMessages] = useState(false);
  const active = !['completed', 'partial', 'failed', 'cancelled'].includes(run.status);
  const t = run.telemetry;
  const done = run.tasks.filter(x => x.status === 'completed').length;
  const total = run.tasks.length;
  const end = RUN_ICON[run.status];

  return (
    <>
      {/* The request, where it stands, and the controls. */}
      <section className="rounded-2xl ring-1 ring-separator overflow-hidden" aria-label="Current run" data-agent="agents-run">
        <div className="p-4 space-y-2">
          <div className="flex items-center justify-between gap-3 text-xs">
            <p className="flex items-center gap-1.5 font-semibold text-label min-w-0">
              {end ? <Icon name={end.icon} size={18} className={end.tone} /> : run.status === 'running' ? <Orb ai state="working" label="Working" /> : null}
              <span className="truncate">{STATUS_TEXT[run.status]}</span>
            </p>
            <p className="text-label-3 shrink-0">Planned by {plannedByText(run)}</p>
          </div>
          <p className="font-display text-[19px] font-semibold leading-snug tracking-tight text-label break-words">“{run.request}”</p>
          {run.reply && <p className="text-[13.5px] leading-relaxed text-label-2">{run.reply}</p>}
          <div className="pt-1">
            <div className="flex items-center justify-between text-[11.5px] text-label-2 tabular-nums">
              <span>{done} of {total} step{total === 1 ? '' : 's'} done</span>
              <span className="text-label-3">Started {dateTime(run.createdAt)}</span>
            </div>
            <div className="mt-1.5 h-1.5 rounded-full bg-fill overflow-hidden" role="progressbar" aria-label="Steps done" aria-valuenow={done} aria-valuemin={0} aria-valuemax={total}>
              <div className="h-full rounded-full transition-[width] duration-500" style={{ width: `${total ? (done / total) * 100 : 0}%`, background: 'linear-gradient(90deg,#C15F3C,#E9C9A8)' }} />
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-separator bg-well px-4 py-3">
          {run.status === 'awaiting_approval' && run.tasks.some(x => !x.approved && CAPABILITIES[x.capability]?.approval === 'batch') && (
            <button type="button" className="btn btn-sm btn-primary" onClick={props.onApproveAndRun}><Icon name="play" size={15} /> Approve and Run</button>
          )}
          {run.status === 'awaiting_approval' && run.tasks.every(x => x.approved) && run.tasks.every(x => x.status === 'pending') && (
            <button type="button" className="btn btn-sm btn-primary" onClick={props.onApproveAndRun}><Icon name="play" size={15} /> Run</button>
          )}
          {run.status === 'running' && <button type="button" className="btn btn-sm btn-secondary" onClick={props.onPause}><Icon name="pause" size={15} /> Pause</button>}
          {run.status === 'paused' && <button type="button" className="btn btn-sm btn-secondary" onClick={props.onResume}><Icon name="play" size={15} /> Resume</button>}
          {active && <button type="button" className="btn btn-sm btn-secondary" onClick={props.onCancel}><Icon name="stop" size={12} /> Cancel all</button>}
          {!active && <button type="button" className="btn btn-sm btn-secondary" onClick={props.onDiscard}>Clear</button>}
          {run.status === 'awaiting_approval' && run.tasks.every(x => x.status === 'pending' || x.status === 'awaiting_approval') && (
            <button type="button" className="btn btn-sm btn-plain text-label-2" onClick={props.onDiscard}>Discard plan</button>
          )}
        </div>
      </section>

      {/* Which steps run together, and which wait for others. */}
      <Group title="Task map" bare agent="agents-task-map">
        <div className="-mx-5 sm:-mx-6 px-5 sm:px-6 flex items-stretch gap-1.5 overflow-x-auto pb-1 [scrollbar-width:thin]">
          {taskLevels(run.tasks).map((lvl, i) => (
            <React.Fragment key={i}>
              {i > 0 && <Icon name="chevronRight" size={16} className="self-center shrink-0 text-label-3" />}
              <div className="flex flex-col gap-1.5 w-[200px] shrink-0">
                <span className="px-0.5 text-[11px] font-medium text-label-3">{i === 0 ? 'First' : `Then (${i + 1})`}</span>
                {lvl.map(x => (
                  <div key={x.id} className="flex items-start gap-2 rounded-xl bg-raised ring-1 ring-separator px-2.5 py-2">
                    <span className="grid place-items-center w-4 h-4 shrink-0 mt-px"><TaskIcon t={x} size={16} /></span>
                    <span className="min-w-0">
                      <span className="block text-xs font-medium text-label leading-snug">{taskLabel(x)}</span>
                      <span className="mt-0.5 flex items-center gap-1 text-[11px] leading-snug" style={{ color: AGENTS[x.role].color }}>
                        <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: AGENTS[x.role].color }} aria-hidden="true" />{AGENTS[x.role].name}
                      </span>
                    </span>
                  </div>
                ))}
              </div>
            </React.Fragment>
          ))}
        </div>
      </Group>

      {/* Every step, with who does it, what it found and how it was checked. */}
      <Group title={`Steps (${total})`} agent="agents-steps">
        {run.tasks.map(task => {
          const cap = CAPABILITIES[task.capability];
          const agent = AGENTS[task.role];
          const time = task.status === 'completed' ? took(task) : null;
          return (
            <div key={task.id} className="flex items-start gap-3 px-3.5 py-3">
              <span className="grid place-items-center w-5 h-5 shrink-0 mt-px"><TaskIcon t={task} /></span>
              <div className="min-w-0 flex-1">
                <p className="text-[13.5px] font-medium text-label leading-snug">{taskLabel(task)}</p>
                <p className="mt-0.5 text-xs text-label-2 leading-snug">
                  <span className="font-medium" style={{ color: agent.color }}>{agent.name}</span>
                  {task.status === 'running' && ' · working'}
                  {task.dynamic && ' · added while running'}
                  {task.dependsOn.length > 0 && ` · after ${task.dependsOn.join(', ')}`}
                  {cap?.approval === 'separate' && !task.approved && ' · needs its own approval'}
                  {task.note?.startsWith('Waiting for step ') && ` · ${task.note.replace(/\.$/, '').toLowerCase()}`}
                </p>
                {task.why && task.status === 'pending' && <p className="mt-1 text-xs text-label-3 leading-relaxed">{task.why}</p>}
                {task.result?.summary && <p className="mt-1 text-xs text-label leading-relaxed">{task.result.summary}</p>}
                {task.check && (
                  <p className={`mt-1 flex items-start gap-1.5 text-xs leading-relaxed ${task.check.ok ? 'text-label-2' : 'text-red'}`}>
                    <Icon name={task.check.ok ? 'shield' : 'danger'} size={14} className={`mt-px ${task.check.ok ? 'text-green' : ''}`} />
                    <span>{task.check.kind === 'independent' ? 'Independent review' : 'Self-check'}: {task.check.detail}</span>
                  </p>
                )}
                {task.usedPage && <p className="mt-0.5 text-xs text-label-3">Done through the controls on the page.</p>}
                {(task.error || task.note) && task.status !== 'completed' && !task.note?.startsWith('Waiting for step ') && <p className="mt-1 text-xs text-orange leading-relaxed">{task.error ?? task.note}</p>}
              </div>
              <div className="flex flex-col items-end gap-1 shrink-0">
                {time && <span className="text-[11px] text-label-3 tabular-nums">{time}</span>}
                {task.status === 'awaiting_approval' && run.status !== 'awaiting_approval' && (
                  <button type="button" className="btn btn-sm btn-primary" onClick={() => props.onApproveTask(task.id)}>Approve</button>
                )}
                {['pending', 'ready', 'awaiting_approval', 'running'].includes(task.status) && active && (
                  <button type="button" className="btn btn-sm btn-plain text-label-2" onClick={() => props.onCancelTask(task.id)}>{task.cancelRequested ? 'Stopping…' : 'Cancel'}</button>
                )}
              </div>
            </div>
          );
        })}
      </Group>

      {run.report && (
        <Group title="Completion report" bare agent="agents-report">
          <div className="rounded-2xl ring-1 ring-separator p-4 space-y-3">
            <p className="flex items-start gap-2">
              <Icon name="report" size={22} className="mt-px text-label-2" />
              <span className="font-display text-[17px] font-semibold leading-snug tracking-tight text-label">{run.report.headline}</span>
            </p>
            {run.report.done.length > 0 && (
              <ul className="space-y-1.5">
                {run.report.done.map(d => (
                  <li key={d.label} className="flex items-start gap-2 text-[13px] leading-relaxed">
                    <Icon name="check" size={16} className="mt-0.5 text-green" />
                    <span className="text-label-2"><span className="font-medium text-label">{d.label}</span>: {d.summary}</span>
                  </li>
                ))}
              </ul>
            )}
            {run.report.problems.length > 0 && (
              <ul className="space-y-1.5">
                {run.report.problems.map(p => (
                  <li key={p.label} className="flex items-start gap-2 text-[13px] leading-relaxed text-orange">
                    <Icon name="danger" size={16} className="mt-0.5" />
                    <span><span className="font-medium">{p.label}</span> ({p.status}): {p.reason}</span>
                  </li>
                ))}
              </ul>
            )}
            {run.report.orchestrator && (
              <div className={`rounded-xl px-3.5 py-3 text-[13px] leading-relaxed space-y-1 ${run.report.orchestrator.verdict === 'needs_you' ? 'bg-orange/10' : 'bg-fill'}`}>
                <p className="text-label"><span className="font-semibold" style={{ color: AGENTS.orchestrator.color }}>Orchestrator review</span>{run.report.orchestrator.usedAi ? ' (AI-checked)' : ''}: {run.report.orchestrator.summary}</p>
                {run.report.orchestrator.issues.map((i, k) => <p key={k} className="text-xs text-label-2">• {i}</p>)}
                {run.report.orchestrator.fixes.length > 0 && <p className="text-xs text-label-2">Redone: {run.report.orchestrator.fixes.join('; ')}.</p>}
              </div>
            )}
            {run.report.reviews.length > 0 && (
              <ul className="space-y-1">
                {run.report.reviews.map(r => (
                  <li key={r.label} className={`flex items-start gap-2 text-xs leading-relaxed ${r.agrees ? 'text-label-2' : 'text-orange'}`}>
                    <Icon name={r.agrees ? 'shield' : 'danger'} size={14} className={`mt-px ${r.agrees ? 'text-green' : ''}`} />
                    <span>{r.agrees ? 'Review agrees' : 'Contradiction'}: {r.label}: {r.detail}</span>
                  </li>
                ))}
              </ul>
            )}
            {run.report.limitations.map(l => <p key={l} className="text-xs text-label-3 leading-relaxed">{l}</p>)}
            {canUndo(run) && (
              <button type="button" className="btn btn-sm btn-secondary" onClick={() => props.onUndoAll(run.startVersionId!)} data-agent="agents-undo-all">
                <Icon name="undo" size={15} /> Undo all data changes
              </button>
            )}
          </div>
        </Group>
      )}

      {(run.incidents?.length ?? 0) > 0 && (
        <Group title="Incidents" agent="agents-incidents">
          {run.incidents!.map(i => (
            <div key={i.id} className="px-3.5 py-3 space-y-1.5">
              <div className="flex items-start gap-2">
                <StatusPill tone={i.state === 'closed' ? 'ok' : i.state === 'escalated' ? 'warn' : 'idle'}>{INCIDENT_TEXT[i.state]}</StatusPill>
                <p className="text-[13px] leading-snug text-label">{i.diagnosis}</p>
              </div>
              {i.repairLabel && <p className="text-xs text-label-2">Repair: {i.repairLabel}</p>}
              {i.log.length > 0 && (
                <ul className="space-y-0.5 font-code text-[11px] leading-relaxed text-label-3">
                  {i.log.map((l, k) => <li key={k}>{l}</li>)}
                </ul>
              )}
            </div>
          ))}
        </Group>
      )}

      {t && (
        <Group title="This run in numbers" bare agent="agents-telemetry">
          <dl className="grid grid-cols-3 gap-px overflow-hidden rounded-2xl bg-separator ring-1 ring-separator">
            <Stat label="AI calls" value={t.aiCalls} sub={t.aiCalls ? `${(t.inputTokens + t.outputTokens).toLocaleString()} tokens` : 'none needed'} />
            <Stat label="Studio operations" value={t.deterministicOps} />
            <Stat label="Saved plans used" value={t.cacheHits} />
            <Stat label="Retries" value={t.retries} />
            <Stat label="Failures" value={t.failures} bad={t.failures > 0} />
            <Stat label="Messages" value={run.messages.length} />
          </dl>
        </Group>
      )}

      <section className="space-y-2" aria-label="Team messages" data-agent="agents-messages">
        <GroupTitle action={
          <button type="button" className="text-xs font-medium text-blue hover:underline" onClick={() => setShowMessages(s => !s)} aria-expanded={showMessages} data-agent="agents-messages-toggle">
            {showMessages ? 'Hide' : `Show ${run.messages.length}`}
          </button>
        }>Team messages</GroupTitle>
        {showMessages && (
          <ol className="rounded-2xl ring-1 ring-separator divide-y divide-separator max-h-[360px] overflow-y-auto">
            {run.messages.map(m => (
              <li key={m.id} className="flex gap-3 px-3.5 py-2.5 text-xs leading-relaxed">
                <span className="shrink-0 font-code text-[11px] text-label-3 tabular-nums pt-px">{new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</span>
                <span className="min-w-0 text-label-2">
                  <span className="font-medium" style={{ color: AGENTS[m.from].color }}>{AGENTS[m.from].name}</span>
                  <span className="text-label-3"> to </span>
                  <span className="font-medium text-label">{m.to === 'user' ? 'you' : AGENTS[m.to].name}</span>: {m.text}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}

function Stat({ label, value, sub, bad }: { label: string; value: number; sub?: string; bad?: boolean }) {
  return (
    <div className="bg-raised p-3.5">
      <dt className="text-[11px] text-label-2">{label}</dt>
      <dd className={`mt-0.5 font-display text-[22px] font-semibold leading-none tabular-nums ${bad ? 'text-red' : 'text-label'}`}>{value.toLocaleString()}</dd>
      {sub && <dd className="mt-1 text-[11px] text-label-3 tabular-nums">{sub}</dd>}
    </div>
  );
}

/** Every agent with what it knows, how it decides and what it can do. */
function TeamView() {
  const owns = (role: AgentRole) => Object.values(CAPABILITIES).filter(c => c.defaultRole === role);
  return (
    <Group title="The team" agent="agents-team">
      {(Object.keys(AGENTS) as AgentRole[]).map(role => {
        const a = AGENTS[role];
        const s = SKILLS[role];
        const skills = owns(role);
        return (
          <details key={role} className="group">
            <summary className="list-none cursor-pointer flex items-start gap-3 px-3.5 py-3 hover:bg-fill/50 transition-colors [&::-webkit-details-marker]:hidden" data-agent={`agents-team-${role}`}>
              <span className="w-2.5 h-2.5 rounded-full mt-[7px] shrink-0" style={{ background: a.color }} aria-hidden="true" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold text-label">{a.name}</span>
                <span className="block text-xs text-label-2 leading-relaxed">{s.mission}</span>
              </span>
              <span className="flex items-center gap-1 shrink-0 mt-0.5 text-xs text-label-3 tabular-nums">
                {skills.length} skill{skills.length === 1 ? '' : 's'}
                <Icon name="chevronRight" size={16} className="transition-transform group-open:rotate-90" />
              </span>
            </summary>
            <div className="px-3.5 pb-4 pl-[38px] space-y-3 text-xs">
              <SkillList title="Knows" items={s.knows} />
              <SkillList title="How it decides" items={s.playbook} />
              <SkillList title="Quality bar" items={s.qualityBar} />
              {skills.length > 0 && (
                <div>
                  <p className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-label-3">Can do</p>
                  <div className="flex flex-wrap gap-1">
                    {skills.map(c => <span key={c.id} className="inline-flex h-[20px] items-center rounded-md bg-fill px-1.5 font-code text-[11px] text-label-2">{c.id}</span>)}
                  </div>
                </div>
              )}
              {s.handsOffTo.length > 0 && (
                <p className="text-label-3">Hands off to {s.handsOffTo.map(r => AGENTS[r].name).join(', ')}.</p>
              )}
            </div>
          </details>
        );
      })}
    </Group>
  );
}

function SkillList({ title, items }: { title: string; items: string[] }) {
  return (
    <div>
      <p className="mb-1 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-label-3">{title}</p>
      <ul className="space-y-1 text-label leading-relaxed">
        {items.map(i => (
          <li key={i} className="flex items-start gap-2">
            <span className="mt-[7px] w-1 h-1 rounded-full bg-label-3 shrink-0" aria-hidden="true" />
            <span>{i}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
