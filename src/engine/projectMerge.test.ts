import { describe, expect, it } from 'vitest';
import { emptyBase, hashItem, mergeProject, type ProjectBase, type ProjectItem } from './projectMerge';

const pin = (id: string, title = id, updatedAt = 1): ProjectItem => ({ id, title, updatedAt });
const baseOf = (pins: ProjectItem[]): ProjectBase => ({ ...emptyBase(), pins: Object.fromEntries(pins.map(p => [p.id, hashItem(p)])) });

describe('syncing the studio’s work between devices', () => {
  it('a new device takes everything, and has nothing to push', () => {
    const m = mergeProject(emptyBase(), {}, { pins: [pin('a'), pin('b')] });
    expect(m.local.pins.put.map(p => p.id)).toEqual(['a', 'b']);
    expect(m.push).toBe(false);
  });

  it('new items on either side are kept; each side gets the other’s', () => {
    const base = baseOf([pin('a')]);
    const m = mergeProject(base, { pins: [pin('a'), pin('mine')] }, { pins: [pin('a'), pin('theirs')] });
    expect(m.merged.pins.map(p => p.id).sort()).toEqual(['a', 'mine', 'theirs']);
    expect(m.local.pins.put.map(p => p.id)).toEqual(['theirs']);
    expect(m.push).toBe(true);
  });

  it('a removal on one side wins over an untouched item, but not over a change', () => {
    const base = baseOf([pin('a'), pin('b')]);
    expect(mergeProject(base, { pins: [pin('a')] }, { pins: [pin('a'), pin('b')] }).merged.pins.map(p => p.id)).toEqual(['a']);
    const gone = mergeProject(base, { pins: [pin('a'), pin('b')] }, { pins: [pin('a')] });
    expect(gone.local.pins.remove).toEqual(['b']);
    expect(gone.push).toBe(false);
    const changedHere = mergeProject(base, { pins: [pin('a'), pin('b', 'renamed', 5)] }, { pins: [pin('a')] });
    expect(changedHere.merged.pins.map(p => p.title)).toEqual(['a', 'renamed']);
    expect(changedHere.push).toBe(true);
  });

  it('an item changed on one side takes that side; on both, the newer one', () => {
    const base = baseOf([pin('a')]);
    expect(mergeProject(base, { pins: [pin('a', 'mine', 2)] }, { pins: [pin('a')] }).merged.pins[0].title).toBe('mine');
    expect(mergeProject(base, { pins: [pin('a')] }, { pins: [pin('a', 'theirs', 2)] }).local.pins.put[0].title).toBe('theirs');
    expect(mergeProject(base, { pins: [pin('a', 'mine', 3)] }, { pins: [pin('a', 'theirs', 2)] }).merged.pins[0].title).toBe('mine');
    expect(mergeProject(base, { pins: [pin('a', 'mine', 2)] }, { pins: [pin('a', 'theirs', 3)] }).merged.pins[0].title).toBe('theirs');
  });

  it('settles: once merged and saved, syncing again changes nothing (no echo)', () => {
    const m = mergeProject(baseOf([pin('a')]), { pins: [pin('a'), pin('mine')] }, { pins: [pin('a'), pin('theirs')] });
    const again = mergeProject(m.base, m.merged, m.merged);
    expect(again.push).toBe(false);
    expect(again.local.pins).toEqual({ put: [], remove: [] });
    expect(hashItem({ b: 1, a: [2, { d: 1, c: 2 }] })).toBe(hashItem({ a: [2, { c: 2, d: 1 }], b: 1 }));
  });
});
