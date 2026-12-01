import { describe, expect, it, vi } from 'vitest';

vi.mock('../components/engine/UseEngineDataset', () => ({ loadEngineDataset: vi.fn() }));

import { MergeClash, mergeOntoLatest } from './mergeLatest';
import { parseCSV } from '../utils/csvParser';
import type { SyncState } from './catalogSync';

const theirs = () => parseCSV('a,b,c\n1,2,3\n4,5,6\n', 'orders.csv');
const conflict = (pending: any): SyncState =>
  ({ state: 'conflict', name: 'orders', head: 4, message: 'changed elsewhere', pending });

describe('merge onto a newer version', () => {
  it('loads theirs, then re-applies this screen’s steps on top, each its own version', async () => {
    const saved: string[] = [];
    let last: any = null;
    const r = await mergeOntoLatest(
      conflict([{ label: 'Drop c', operation: { op: 'drop_columns', params: { columns: ['c'] } } }]),
      (ds, label) => { saved.push(label); last = ds; },
      async () => ({ dataset: theirs(), label: 'Notebook cleanup' }),
    );
    expect(r).toEqual({ name: 'orders', head: 4, reapplied: 1 });
    expect(saved).toEqual(['Loaded version 4 of orders: Notebook cleanup', 'Drop c (re-applied on version 4)']);
    expect(last.columns.map((c: any) => c.name)).toEqual(['a', 'b']);
  });

  it('changes nothing when a step doesn’t fit their version', async () => {
    const replace = vi.fn();
    await expect(mergeOntoLatest(
      conflict([{ label: 'Drop z', operation: { op: 'drop_columns', params: { columns: ['zzz'] } } }]),
      replace, async () => ({ dataset: theirs() }),
    )).rejects.toBeInstanceOf(MergeClash);
    expect(replace).not.toHaveBeenCalled();
  });

  it('refuses when there is nothing to merge, or a change isn’t a recorded step', async () => {
    await expect(mergeOntoLatest({ state: 'idle' }, vi.fn())).rejects.toThrow(/Nothing to merge/);
    await expect(mergeOntoLatest(conflict([{ label: 'Typed by hand' }]), vi.fn())).rejects.toThrow(/not recorded steps/);
  });
});
