import { describe, expect, it } from 'vitest';
import { alongAxis, byGroup, summarise } from './aggregate';

const rows = [
  { g: 'a', v: 1, d: '2026-01-02' }, { g: 'a', v: 3, d: '2026-01-01' }, { g: 'b', v: null, d: '2026-01-01' }, { g: 'b', v: 10, d: '2026-01-03' }, { g: '', v: 4, d: '' },
];

describe('dashboard summaries', () => {
  it('summarises numbers', () => {
    expect(summarise([1, 3, 10], 'median')).toBe(3);
    expect(summarise([1, 2, 3, 10], 'median')).toBe(2.5);
    expect(summarise([2, 4], 'avg')).toBe(3);
    expect(summarise([], 'count', 5)).toBe(5);
  });
  it('groups rows, skipping missing values but counting rows', () => {
    const g = byGroup(rows, 'g', 'v', 'avg');
    expect(g.find(x => x.name === 'b')).toEqual({ name: 'b', value: 10, n: 2, valid: 1 });
    expect(byGroup(rows, 'g', undefined, 'count').find(x => x.name === 'b')!.value).toBe(2);
    expect(g.find(x => x.name === 'Unknown')!.value).toBe(4);
  });
  it('combines rows sharing an x and orders dates', () => {
    const pts = alongAxis(rows, 'd', ['v'], 'sum');
    expect(pts.map(p => p.x)).toEqual(['2026-01-01', '2026-01-02', '2026-01-03']);
    expect(pts[0].v).toBe(3);
  });
});
