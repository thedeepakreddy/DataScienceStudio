/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { TAB_ID, onLive, publishLive } from '../engine/live';

/**
 * Working on a notebook together: who else has it open and which cell they're in (people and
 * agents), and the cells they're typing in, live. Typing travels between the workspace's tabs
 * over the live channel; saving (and merging) stays with the notebook's own save.
 */

export interface Peer {
  tab: string;
  /** The person (their name or email, "Guest" when not signed in). */
  who: string;
  /** Set when it's an agent working for that person. */
  agent?: string | null;
  notebookId: string | null;
  cellId: string | null;
  at: number;
}

const COLORS = ['var(--blue)', 'var(--purple)', 'var(--teal)', 'var(--orange)', 'var(--pink)', 'var(--green)'];
export const peerColor = (tab: string) => COLORS[[...tab].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7) % COLORS.length];
export const peerName = (p: Peer) => (p.agent ? `${p.agent}${p.who && p.who !== 'Guest' ? ` (for ${p.who})` : ''}` : p.who || 'Someone');

const HEARTBEAT_MS = 15_000;
const EXPIRE_MS = 45_000;
const EDIT_THROTTLE_MS = 250;

export function useCollab({ notebookId, kind, focusedCell, active, onCellEdit }: {
  notebookId: string | null;
  kind: 'jupyter' | 'sql';
  focusedCell: string | null;
  /** Only a notebook on screen says it's there. */
  active: boolean;
  /** Someone else typed in a cell of this notebook. */
  onCellEdit: (cellId: string, source: string, from: Peer) => void;
}) {
  const [peers, setPeers] = useState<Record<string, Peer>>({});
  const [agent, setAgent] = useState<{ name: string; cellId: string | null } | null>(null);
  const latest = useRef({ notebookId, onCellEdit });
  useEffect(() => { latest.current = { notebookId, onCellEdit }; });

  // ---- telling the others where this tab is ----
  useEffect(() => {
    if (!notebookId) return;
    const send = (gone = false) => void publishLive('presence', {
      notebookId: gone || !active ? null : notebookId, kind, cellId: focusedCell, ...(agent ? { agent: agent.name, cellId: agent.cellId ?? focusedCell } : {}),
    });
    send();
    const t = setInterval(() => { if (document.visibilityState === 'visible') send(); }, HEARTBEAT_MS);
    return () => { clearInterval(t); send(true); };
  }, [notebookId, kind, focusedCell, active, agent]);

  // ---- hearing from them ----
  useEffect(() => {
    const offPresence = onLive('presence', (d: any) => {
      if (!d?.tab || d.tab === TAB_ID) return;
      setPeers(ps => ({ ...ps, [d.tab]: { tab: d.tab, who: String(d.who ?? 'Someone'), agent: d.agent ?? null, notebookId: d.notebookId ?? null, cellId: d.cellId ?? null, at: Date.now() } }));
    });
    const offLeft = onLive('presence-left', (d: any) => setPeers(ps => { if (!d?.tab || !ps[d.tab]) return ps; const next = { ...ps }; delete next[d.tab]; return next; }));
    const offEdit = onLive('cell-edit', (d: any) => {
      if (!d?.cellId || typeof d.source !== 'string' || d.tab === TAB_ID || d.notebookId !== latest.current.notebookId) return;
      latest.current.onCellEdit(d.cellId, d.source, { tab: d.tab, who: String(d.who ?? 'Someone'), agent: null, notebookId: d.notebookId, cellId: d.cellId, at: Date.now() });
    });
    const sweep = setInterval(() => setPeers(ps => {
      const now = Date.now();
      const keep = (Object.values(ps) as Peer[]).filter(p => now - p.at < EXPIRE_MS);
      return keep.length === Object.keys(ps).length ? ps : Object.fromEntries(keep.map(p => [p.tab, p]));
    }), 5000);
    return () => { offPresence(); offLeft(); offEdit(); clearInterval(sweep); };
  }, []);

  // ---- sending this tab's typing (at most every 250 ms per cell) ----
  const pending = useRef(new Map<string, { source: string; timer: ReturnType<typeof setTimeout> | null; last: number }>());
  const sendEdit = (cellId: string, source: string) => {
    if (!notebookId) return;
    const p = pending.current.get(cellId) ?? { source, timer: null, last: 0 };
    p.source = source;
    pending.current.set(cellId, p);
    const fire = () => { p.timer = null; p.last = Date.now(); void publishLive('cell-edit', { notebookId, cellId, source: p.source }); };
    const wait = EDIT_THROTTLE_MS - (Date.now() - p.last);
    if (wait <= 0 && !p.timer) fire();
    else if (!p.timer) p.timer = setTimeout(fire, Math.max(wait, 0));
  };

  const here = useMemo(() => (Object.values(peers) as Peer[]).filter(p => p.notebookId && p.notebookId === notebookId), [peers, notebookId]);
  return {
    /** Everyone else with this notebook open, people and agents. */
    peers: here,
    /** Who is in a given cell. */
    inCell: (cellId: string) => here.filter(p => p.cellId === cellId),
    sendEdit,
    /** This tab's agent is writing (a cell, or the next one); null when it's done. */
    setAgent: (name: string | null, cellId: string | null = null) => setAgent(name ? { name, cellId } : null),
  };
}
