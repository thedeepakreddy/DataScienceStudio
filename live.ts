/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

/**
 * The live channel: one server-sent event stream per open tab (/api/live), so every
 * screen of a workspace (the studio's steps, both notebooks, the agents, a colleague's
 * browser) hears about a change within about a second, instead of asking every 10 s.
 *
 * - **Durable changes** (new table versions, saved notebooks, finished analyses) come
 *   from the engine's change feed. While anyone in a workspace is connected, the hub
 *   asks the engine for news about once a second (a cheap call: nothing is read unless
 *   something changed), and at once after a write passes through the studio's server.
 *   Short calls, not one held open per workspace, so the engine stays free for analyses.
 * - **Passing signals** (who is looking at which cell, a cell being typed) are relayed
 *   between the tabs of a workspace on this server only; they are never stored.
 *
 * Nothing here is trusted from the browser except the workspace its own session gives.
 */

export interface LiveEvent { type: string; data: unknown; id?: number }

export interface LiveSubscriber {
  id: string;
  send: (e: LiveEvent) => void;
}

export interface ChangesPage { seq: number; events: Array<Record<string, unknown>>; truncated: boolean }

export interface LiveHubOptions {
  /** Asks the engine for the workspace's activity after `after`. */
  fetchChanges: (workspace: string, after: number) => Promise<ChangesPage>;
  /** How often to ask while someone is connected (ms). */
  pollMs?: number;
  /** Longest wait between tries while the engine is unreachable (ms). */
  maxBackoffMs?: number;
}

interface Room {
  subs: Map<string, LiveSubscriber>;
  seq: number | null;
  timer: ReturnType<typeof setTimeout> | null;
  busy: boolean;
  again: boolean;
  failures: number;
  offline: boolean;
}

/** Signal types a browser may relay to the other tabs of its workspace. */
export const RELAYED_TYPES = new Set(['presence', 'cell-edit', 'cell-focus', 'project']);

export class LiveHub {
  private rooms = new Map<string, Room>();
  private readonly pollMs: number;
  private readonly maxBackoffMs: number;

  constructor(private readonly opts: LiveHubOptions) {
    this.pollMs = opts.pollMs ?? 1000;
    this.maxBackoffMs = opts.maxBackoffMs ?? 15_000;
  }

  /** Connects a tab. With `after`, it first gets everything it missed since that point. */
  subscribe(workspace: string, sub: LiveSubscriber, after?: number | null): () => void {
    let room = this.rooms.get(workspace);
    if (!room) {
      room = { subs: new Map(), seq: null, timer: null, busy: false, again: false, failures: 0, offline: false };
      this.rooms.set(workspace, room);
    }
    room.subs.set(sub.id, sub);
    if (after != null && Number.isFinite(after) && after >= 0) void this.catchUp(workspace, sub, after);
    this.schedule(workspace, 0);
    return () => this.unsubscribe(workspace, sub.id);
  }

  /** Something may have changed (a write just went through this server): ask now. */
  kick(workspace: string | undefined | null) {
    if (!workspace) return;
    const room = this.rooms.get(workspace);
    if (!room || room.subs.size === 0) return;
    if (room.busy) { room.again = true; return; }
    this.schedule(workspace, 0);
  }

  /** Relays a passing signal to the workspace's other tabs (never stored). */
  publish(workspace: string, type: string, data: unknown, fromId?: string) {
    const room = this.rooms.get(workspace);
    if (!room) return 0;
    let n = 0;
    for (const s of room.subs.values()) {
      if (s.id === fromId) continue;
      s.send({ type, data });
      n++;
    }
    return n;
  }

  /** A passing signal to every open tab on this server (it carries no one's data). */
  toEveryone(type: string, data: unknown) {
    let n = 0;
    for (const room of this.rooms.values()) for (const sub of room.subs.values()) { sub.send({ type, data }); n++; }
    return n;
  }

  /** Who is connected in a workspace (tab ids). */
  connected(workspace: string): string[] {
    return [...(this.rooms.get(workspace)?.subs.keys() ?? [])];
  }

  get workspaces() { return this.rooms.size; }

  close() {
    for (const room of this.rooms.values()) if (room.timer) clearTimeout(room.timer);
    this.rooms.clear();
  }

  // ---- internals ----
  private unsubscribe(workspace: string, id: string) {
    const room = this.rooms.get(workspace);
    if (!room) return;
    room.subs.delete(id);
    if (room.subs.size === 0) {
      if (room.timer) clearTimeout(room.timer);
      this.rooms.delete(workspace);       // nobody watching: stop asking the engine
    } else {
      this.publish(workspace, 'presence-left', { tab: id });
    }
  }

  private schedule(workspace: string, delay: number) {
    const room = this.rooms.get(workspace);
    if (!room || room.subs.size === 0) return;
    if (room.timer) clearTimeout(room.timer);
    room.timer = setTimeout(() => { void this.poll(workspace); }, delay);
    (room.timer as { unref?: () => void }).unref?.();
  }

  private async poll(workspace: string) {
    const room = this.rooms.get(workspace);
    if (!room || room.subs.size === 0) return;
    room.timer = null;
    room.busy = true;
    let next = this.pollMs;
    try {
      const page = await this.opts.fetchChanges(workspace, room.seq ?? 0);
      if (this.rooms.get(workspace) !== room) return;
      if (room.offline) this.broadcast(room, { type: 'engine', data: { online: true } });
      room.failures = 0;
      room.offline = false;
      // The first answer only says where "now" is; tabs catch up from their own point.
      if (room.seq !== null && page.events.length) {
        this.broadcast(room, { type: 'catalog', id: page.seq, data: page });
      }
      room.seq = page.seq;
    } catch {
      room.failures++;
      next = Math.min(this.pollMs * 2 ** room.failures, this.maxBackoffMs);
      if (!room.offline && room.failures >= 3) {
        room.offline = true;
        this.broadcast(room, { type: 'engine', data: { online: false } });
      }
    } finally {
      room.busy = false;
    }
    if (room.again) { room.again = false; next = 0; }
    this.schedule(workspace, next);
  }

  private async catchUp(workspace: string, sub: LiveSubscriber, after: number) {
    try {
      const page = await this.opts.fetchChanges(workspace, after);
      if (page.events.length || page.truncated) sub.send({ type: 'catalog', id: page.seq, data: page });
    } catch { /* the regular checks will bring it */ }
  }

  private broadcast(room: Room, e: LiveEvent) {
    for (const s of room.subs.values()) s.send(e);
  }
}

/** One event in the text/event-stream format. */
export function sseFrame(e: LiveEvent): string {
  const data = JSON.stringify(e.data ?? null).replace(/\n/g, '\\n');
  return `${e.id != null ? `id: ${e.id}\n` : ''}event: ${e.type}\ndata: ${data}\n\n`;
}
