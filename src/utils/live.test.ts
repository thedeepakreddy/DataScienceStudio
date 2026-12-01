import { afterEach, describe, expect, it, vi } from 'vitest';
import { LiveHub, sseFrame, type ChangesPage, type LiveEvent } from '../../live';

/** A fake engine change feed: a log per workspace. */
function feed() {
  const logs = new Map<string, Array<Record<string, unknown>>>();
  const calls: Array<[string, number]> = [];
  let down = false;
  return {
    calls,
    setDown: (v: boolean) => { down = v; },
    add(ws: string, e: Record<string, unknown>) {
      const log = logs.get(ws) ?? [];
      log.push({ seq: log.length + 1, ...e });
      logs.set(ws, log);
    },
    fetchChanges: async (ws: string, after: number): Promise<ChangesPage> => {
      calls.push([ws, after]);
      if (down) throw new Error('engine away');
      const log = logs.get(ws) ?? [];
      return { seq: log.length, events: log.filter(e => (e.seq as number) > after), truncated: false };
    },
  };
}

const tab = (id: string) => {
  const got: LiveEvent[] = [];
  return { got, sub: { id, send: (e: LiveEvent) => got.push(e) } };
};
const flush = async (ms = 0) => { await vi.advanceTimersByTimeAsync(ms); };

describe('live channel hub', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('pushes new changes to every tab of the workspace within a poll, and only to that workspace', async () => {
    vi.useFakeTimers();
    const f = feed();
    f.add('ws-a', { kind: 'dataset.version', name: 'sales', version: 1 });
    const hub = new LiveHub({ fetchChanges: f.fetchChanges, pollMs: 1000 });
    const a1 = tab('a1'), a2 = tab('a2'), b1 = tab('b1');
    hub.subscribe('ws-a', a1.sub);
    hub.subscribe('ws-a', a2.sub);
    hub.subscribe('ws-b', b1.sub);
    await flush();
    expect(a1.got).toEqual([]);                       // the first answer only says where "now" is
    f.add('ws-a', { kind: 'dataset.version', name: 'sales', version: 2 });
    await flush(1000);
    expect(a1.got.map(e => e.type)).toEqual(['catalog']);
    expect((a1.got[0].data as ChangesPage).events).toEqual([{ seq: 2, kind: 'dataset.version', name: 'sales', version: 2 }]);
    expect(a1.got[0].id).toBe(2);
    expect(a2.got).toHaveLength(1);
    expect(b1.got).toEqual([]);
    hub.close();
  });

  it('asks at once when kicked, instead of waiting for the next poll', async () => {
    vi.useFakeTimers();
    const f = feed();
    const hub = new LiveHub({ fetchChanges: f.fetchChanges, pollMs: 60_000 });
    const t = tab('t');
    hub.subscribe('ws', t.sub);
    await flush();
    f.add('ws', { kind: 'notebook.saved' });
    hub.kick('ws');
    await flush(10);
    expect(t.got.map(e => e.type)).toEqual(['catalog']);
    hub.close();
  });

  it('catches a reconnecting tab up from where it left off', async () => {
    vi.useFakeTimers();
    const f = feed();
    for (let i = 1; i <= 3; i++) f.add('ws', { kind: 'dataset.version', name: 't', version: i });
    const hub = new LiveHub({ fetchChanges: f.fetchChanges });
    const t = tab('t');
    hub.subscribe('ws', t.sub, 1);
    await flush();
    expect((t.got[0].data as ChangesPage).events.map(e => e.version)).toEqual([2, 3]);
    hub.close();
  });

  it('stops asking the engine when nobody is connected', async () => {
    vi.useFakeTimers();
    const f = feed();
    const hub = new LiveHub({ fetchChanges: f.fetchChanges, pollMs: 1000 });
    const leave = hub.subscribe('ws', tab('t').sub);
    await flush(3000);
    const before = f.calls.length;
    leave();
    await flush(10_000);
    expect(f.calls.length).toBe(before);
    expect(hub.workspaces).toBe(0);
  });

  it('says when the engine is away and back, backing off meanwhile', async () => {
    vi.useFakeTimers();
    const f = feed();
    const hub = new LiveHub({ fetchChanges: f.fetchChanges, pollMs: 1000, maxBackoffMs: 4000 });
    const t = tab('t');
    hub.subscribe('ws', t.sub);
    await flush();
    f.setDown(true);
    await flush(20_000);
    const calls = f.calls.length;
    expect(calls).toBeLessThan(10);                    // backed off, not 20 tries
    expect(t.got.filter(e => e.type === 'engine').map(e => e.data)).toEqual([{ online: false }]);
    f.setDown(false);
    await flush(5000);
    expect(t.got.filter(e => e.type === 'engine').map(e => e.data)).toEqual([{ online: false }, { online: true }]);
    hub.close();
  });

  it('relays passing signals to the other tabs only', async () => {
    vi.useFakeTimers();
    const f = feed();
    const hub = new LiveHub({ fetchChanges: f.fetchChanges });
    const a = tab('a'), b = tab('b'), other = tab('x');
    hub.subscribe('ws', a.sub);
    hub.subscribe('ws', b.sub);
    hub.subscribe('ws-2', other.sub);
    expect(hub.publish('ws', 'presence', { cell: 'c1' }, 'a')).toBe(1);
    expect(b.got).toEqual([{ type: 'presence', data: { cell: 'c1' } }]);
    expect(a.got).toEqual([]);
    expect(other.got).toEqual([]);
    hub.close();
  });

  it('formats server-sent events', () => {
    expect(sseFrame({ type: 'catalog', id: 7, data: { a: 'x\ny' } })).toBe('id: 7\nevent: catalog\ndata: {"a":"x\\ny"}\n\n');
  });
});
