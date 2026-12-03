/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import type { CatalogEvent } from './client';

/**
 * The browser end of the live channel (/api/live): one stream per tab, shared by every
 * screen. Changes anywhere in the workspace (a notebook saving a table, an agent, a
 * colleague) arrive within about a second. The stream pauses while the tab is hidden and
 * catches up from where it left off when it is shown again. Where streams aren't
 * available, screens fall back to asking every few seconds (`liveState()` says which).
 */

export type LiveState = 'off' | 'connecting' | 'live';
type Handler = (data: any) => void;

/** This tab's id on the channel (its own signals aren't echoed back to it). */
export const TAB_ID = (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : Math.random().toString(36).slice(2)).replace(/-/g, '').slice(0, 16);

const handlers = new Map<string, Set<Handler>>();
const stateListeners = new Set<(s: LiveState) => void>();
let source: EventSource | null = null;
let state: LiveState = 'off';
let lastSeq: number | null = null;
let started = false;
let hiddenTimer: ReturnType<typeof setTimeout> | null = null;
const KNOWN_TYPES = ['hello', 'catalog', 'engine', 'presence', 'presence-left', 'cell-edit', 'cell-focus', 'project', 'usage'];

function setState(s: LiveState) {
  if (s === state) return;
  state = s;
  stateListeners.forEach(l => l(s));
}

function emit(type: string, data: unknown) {
  handlers.get(type)?.forEach(h => { try { h(data); } catch (err) { console.error('live handler failed', err); } });
}

function open() {
  if (source || typeof EventSource === 'undefined') return;
  setState('connecting');
  const q = new URLSearchParams({ tab: TAB_ID, ...(lastSeq != null ? { after: String(lastSeq) } : {}) });
  const es = new EventSource(`/api/live?${q}`);
  source = es;
  es.onopen = () => setState('live');
  es.onerror = () => {
    // The browser reconnects by itself (sending the last id it saw); a closed stream means the server refused.
    if (es.readyState === EventSource.CLOSED) { source = null; setState('off'); setTimeout(() => { if (started && visible()) open(); }, 5000); }
    else setState('connecting');
  };
  for (const type of KNOWN_TYPES) {
    es.addEventListener(type, ev => {
      const msg = ev as MessageEvent;
      let data: any;
      try { data = JSON.parse(msg.data); } catch { return; }
      if (type === 'catalog' && typeof data?.seq === 'number') lastSeq = Math.max(lastSeq ?? 0, data.seq);
      if (type === 'hello') setState('live');
      emit(type, data);
    });
  }
}

function close() {
  source?.close();
  source = null;
  setState('off');
}

const visible = () => typeof document === 'undefined' || document.visibilityState !== 'hidden';

/** Starts the channel for this tab (idempotent). Screens normally just call `onLive`. */
export function startLive() {
  if (started || typeof window === 'undefined') return;
  started = true;
  if (visible()) open();
  document.addEventListener('visibilitychange', () => {
    if (visible()) {
      if (hiddenTimer) { clearTimeout(hiddenTimer); hiddenTimer = null; }
      open();
      emit('resume', null);       // screens refresh once: something may have changed while hidden
    } else if (!hiddenTimer) {
      // A hidden tab lets go after a minute, so idle tabs don't keep the servers busy.
      hiddenTimer = setTimeout(() => { hiddenTimer = null; close(); }, 60_000);
    }
  });
}

/** Listens to one kind of live event; returns a function that stops listening. */
export function onLive(type: string, fn: Handler): () => void {
  startLive();
  let set = handlers.get(type);
  if (!set) handlers.set(type, (set = new Set()));
  set.add(fn);
  return () => { set!.delete(fn); };
}

/** Workspace activity (new table versions, saved notebooks, finished analyses) as it happens. */
export function onCatalogEvents(fn: (events: CatalogEvent[]) => void): () => void {
  return onLive('catalog', d => { if (Array.isArray(d?.events) && d.events.length) fn(d.events as CatalogEvent[]); });
}

export function liveState(): LiveState { return state; }
export function onLiveState(fn: (s: LiveState) => void): () => void { stateListeners.add(fn); return () => { stateListeners.delete(fn); }; }

/** Sends a passing signal (presence, a cell being typed) to the workspace's other tabs. */
export async function publishLive(type: 'presence' | 'cell-edit' | 'cell-focus' | 'project', data: Record<string, unknown>): Promise<void> {
  try {
    await fetch('/api/live/publish', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, keepalive: true,
      body: JSON.stringify({ type, tab: TAB_ID, data }),
    });
  } catch { /* a missed signal is replaced by the next one */ }
}

/** How often a screen should still check by itself: rarely while live, every few seconds when not. */
export function fallbackPollMs(): number { return state === 'live' ? 60_000 : 10_000; }

/** For tests. */
export function resetLive() {
  close();
  handlers.clear();
  stateListeners.clear();
  lastSeq = null;
  started = false;
}
