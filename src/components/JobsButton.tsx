/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The Jobs button in the top bar and its card: what the studio is waiting on right now (with a live
// timer and Stop), then what finished, failed or was stopped. It only shows while there are jobs.
import React, { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import Orb from './Orb';
import { Icon } from './icons/Icon';
import { GroupTitle, useSheetFocus } from './sheet/SheetKit';
import { Job, clearFinishedJobs, getJobs, stopJob, subscribeJobs } from '../utils/jobs';

/** How long a job has run (or ran): "8 s", "1 min 05 s". */
export function jobTime(job: Pick<Job, 'startedAt' | 'endedAt'>, now: number): string {
  const s = Math.max(0, Math.round(((job.endedAt ?? now) - job.startedAt) / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s`;
}

function JobIcon({ j }: { j: Job }) {
  if (j.status === 'running') return <Orb state="working" label="Running" />;
  if (j.status === 'succeeded') return <Icon name="check" size={20} className="text-green" label="Done" />;
  if (j.status === 'failed') return <Icon name="close" size={20} className="text-red" label="Failed" />;
  return <Icon name="forbidden" size={20} className="text-label-3" label="Stopped" />;
}

/** Toolbar button and card listing the work the studio is waiting on. */
export default function JobsButton() {
  const jobs = useSyncExternalStore(subscribeJobs, getJobs, getJobs);
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const running = jobs.filter(j => j.status === 'running');
  const finished = jobs.filter(j => j.status !== 'running');

  // Tick the timers while something is running and the card is open.
  useEffect(() => {
    if (!open || running.length === 0) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [open, running.length]);

  // The card closes by itself when the last job is cleared.
  if (open && jobs.length === 0) setOpen(false);

  if (jobs.length === 0) return null;
  const label = running.length ? `${running.length} job${running.length === 1 ? '' : 's'} running` : 'Recent jobs';

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => { setNow(Date.now()); setOpen(o => !o); }}
        className={`btn btn-icon relative ${open ? 'bg-fill text-label' : ''}`}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={label}
        title="Jobs"
        data-agent="jobs-open"
      >
        {running.length ? <Orb state="working" label="Jobs running" /> : <Icon name="jobs" size={21} />}
        {running.length > 1 && (
          <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-label text-canvas text-[10px] font-semibold leading-4 tabular-nums ring-2 ring-canvas">
            {running.length}
          </span>
        )}
      </button>
      <AnimatePresence>
        {open && <JobsCard running={running} finished={finished} now={now} onClose={() => setOpen(false)} />}
      </AnimatePresence>
    </div>
  );
}

function JobsCard({ running, finished, now, onClose }: { running: Job[]; finished: Job[]; now: number; onClose: () => void }) {
  const card = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const trap = useSheetFocus(card, onClose);
  const failed = finished.filter(j => j.status === 'failed').length;
  const summary = [
    running.length ? `${running.length} running` : null,
    finished.length ? `${finished.length} finished${failed ? `, ${failed} failed` : ''}` : null,
  ].filter(Boolean).join(' · ');

  return (
    <>
      <motion.div key="scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }}
        className="fixed inset-0 z-40 bg-[var(--scrim)] sm:bg-transparent" onClick={onClose} aria-hidden="true" />
      <motion.div key="card" ref={card} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby={titleId} onKeyDown={trap} data-agent="jobs-panel"
        initial={{ opacity: 0, y: 8, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8, scale: 0.98 }}
        transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
        className="fixed inset-x-0 bottom-0 z-50 max-h-[85vh] flex flex-col rounded-t-3xl bg-raised shadow-xl outline-none ring-1 ring-separator
          sm:absolute sm:inset-x-auto sm:bottom-auto sm:right-0 sm:top-full sm:mt-2 sm:w-[380px] sm:max-h-[min(560px,calc(100vh-96px))] sm:rounded-2xl sm:origin-top-right">
        <div className="mx-auto mt-2 h-1 w-9 shrink-0 rounded-full bg-fill-strong sm:hidden" aria-hidden="true" />
        <div className="flex items-start justify-between gap-3 px-4 pt-3 sm:pt-4">
          <div className="min-w-0">
            <p id={titleId} className="text-[15px] font-semibold text-label">Jobs</p>
            <p className="text-xs text-label-2 tabular-nums">{summary}</p>
          </div>
          {finished.length > 0 && (
            <button type="button" onClick={clearFinishedJobs} className="btn btn-plain btn-sm -mr-2 -mt-1" data-agent="jobs-clear">Clear finished</button>
          )}
        </div>

        <div className="mt-3 flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 pb-3 space-y-4">
          {running.length > 0 && (
            <section className="space-y-2" aria-label="Running">
              <GroupTitle>Running</GroupTitle>
              <ul className="rounded-2xl ring-1 ring-separator divide-y divide-separator">
                {running.map(j => (
                  <li key={j.id} className="flex items-center gap-3 px-3.5 py-3">
                    <span className="grid place-items-center w-5 h-5 shrink-0"><JobIcon j={j} /></span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium text-label truncate" title={j.label}>{j.label}</p>
                      <p className="text-xs text-label-2 tabular-nums">Running · {jobTime(j, now)}</p>
                    </div>
                    <button type="button" onClick={() => stopJob(j.id)} className="btn btn-sm btn-secondary shrink-0" data-agent="jobs-stop">
                      <Icon name="stop" size={12} /> Stop
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {finished.length > 0 && (
            <section className="space-y-2" aria-label="Finished">
              <GroupTitle>Finished</GroupTitle>
              <ul className="rounded-2xl ring-1 ring-separator divide-y divide-separator">
                {finished.map(j => (
                  <li key={j.id} className="flex items-start gap-3 px-3.5 py-3">
                    <span className="grid place-items-center w-5 h-5 shrink-0 mt-px"><JobIcon j={j} /></span>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-label truncate" title={j.label}>{j.label}</p>
                      <p className={`text-xs leading-snug ${j.status === 'failed' ? 'text-red break-words' : 'text-label-2 tabular-nums'}`}>
                        {j.status === 'failed' ? `Failed${j.error ? `: ${j.error}` : ''}`
                          : j.status === 'stopped' ? 'Stopped waiting'
                          : `Done in ${jobTime(j, now)}`}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
        <p className="flex items-start gap-2 border-t border-separator px-4 py-3 pb-[max(12px,env(safe-area-inset-bottom))] text-[11.5px] leading-relaxed text-label-3">
          <Icon name="info" size={16} className="mt-px" />
          Stop ends the wait in this browser. Work already running on the server finishes on its own.
        </p>
      </motion.div>
    </>
  );
}
