import { describe, expect, it } from 'vitest';
import { mergeCells } from './merge';

type C = { id: string; source: string };
const c = (id: string, source = id): C => ({ id, source });
const ids = (r: { cells: C[] }) => r.cells.map(x => `${x.id}:${x.source}`);

describe('merging two people’s edits to a notebook', () => {
  const base = [c('a'), c('b'), c('c')];

  it('keeps both people’s edits to different cells', () => {
    const r = mergeCells(base, [c('a', 'a mine'), c('b'), c('c')], [c('a'), c('b'), c('c', 'c theirs')]);
    expect(ids(r)).toEqual(['a:a mine', 'b:b', 'c:c theirs']);
    expect(r.clashes).toEqual([]);
  });

  it('keeps cells added on both sides where they were added', () => {
    const r = mergeCells(base, [c('a'), c('mine'), c('b'), c('c')], [c('top'), c('a'), c('b'), c('c'), c('end')]);
    expect(ids(r)).toEqual(['top:top', 'a:a', 'mine:mine', 'b:b', 'c:c', 'end:end']);
  });

  it('removes a cell removed on one side, unless the other side changed it', () => {
    expect(ids(mergeCells(base, [c('a'), c('c')], base))).toEqual(['a:a', 'c:c']);
    expect(ids(mergeCells(base, base, [c('a'), c('b')]))).toEqual(['a:a', 'b:b']);
    expect(ids(mergeCells(base, [c('a'), c('b', 'b edited'), c('c')], [c('a'), c('c')]))).toEqual(['a:a', 'c:c', 'b:b edited']);
  });

  it('follows their order of shared cells', () => {
    expect(ids(mergeCells(base, base, [c('c'), c('a'), c('b')]))).toEqual(['c:c', 'a:a', 'b:b']);
  });

  it('reports a cell both changed differently, keeping ours', () => {
    const r = mergeCells(base, [c('a', 'mine'), c('b'), c('c')], [c('a', 'theirs'), c('b'), c('c')]);
    expect(ids(r)).toEqual(['a:mine', 'b:b', 'c:c']);
    expect(r.clashes).toEqual(['a']);
    expect(mergeCells(base, [c('a', 'same'), c('b'), c('c')], [c('a', 'same'), c('b'), c('c')]).clashes).toEqual([]);
  });

  it('compares only what matters (content), e.g. not run times', () => {
    type R = C & { ranAt?: string };
    const r = mergeCells<R>([{ ...c('a'), ranAt: '1' }], [{ ...c('a'), ranAt: '2' }], [{ ...c('a', 'edited'), ranAt: '1' }], x => x.source);
    expect(r.cells.map(x => x.source)).toEqual(['edited']);
  });
});

describe('counting their changes (for the notice)', () => {
  it('counts cells they added, changed or removed', () => {
    const base = [c('a'), c('b')];
    expect(mergeCells(base, base, [c('a', 'x'), c('b'), c('new')]).theirsChanged).toBe(2);
    expect(mergeCells(base, base, [c('a')]).theirsChanged).toBe(1);
    expect(mergeCells(base, [c('a', 'mine'), c('b')], base).theirsChanged).toBe(0);
  });
});
