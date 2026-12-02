import { describe, expect, it } from 'vitest';
import { countDuplicateRows, describeChange, diffDatasets } from './diff';
import type { Dataset } from '../../types';

const ds = (cols: string[], rows: Record<string, unknown>[]): Dataset => ({
  filename: 't.csv', rowCount: rows.length, rows: rows as any,
  columns: cols.map(name => ({ name, type: 'numeric', missingCount: 0, distinctCount: 0, statistics: { min: 0, max: 0, mean: 0, median: 0, stdDev: 0 } })) as any,
}) as Dataset;

describe('diffDatasets', () => {
  it('finds changed cells, new and removed columns', () => {
    const a = ds(['x', 'y', 'id'], [{ x: 1, y: null, id: 'a' }, { x: 2, y: 5, id: 'b' }]);
    const b = ds(['x', 'y', 'x_log'], [{ x: 1, y: 3, x_log: 0 }, { x: 2, y: 5, x_log: 0.69 }]);
    const c = diffDatasets(a, b);
    expect(c.added).toEqual(['x_log']);
    expect(c.removed).toEqual(['id']);
    expect([...c.cells.get('y')!]).toEqual([0]);
    expect(c.changedCells).toBe(1);
    expect(describeChange(c)).toBe('1 cell changed in y · 1 column added (x_log) · 1 column removed (id)');
  });
  it('treats empty, null and undefined as the same and reports removed rows', () => {
    const a = ds(['x'], [{ x: '' }, { x: 1 }, { x: 1 }]);
    const b = ds(['x'], [{ x: null }, { x: 1 }]);
    const c = diffDatasets(a, b);
    expect(c.changedCells).toBe(0);
    expect(describeChange(c)).toBe('1 row removed');
    expect(diffDatasets(a, ds(['x'], [{ x: null }, { x: 1 }, { x: 1 }])).changedCells).toBe(0);
  });
  it('counts exact repeated rows', () => {
    expect(countDuplicateRows(ds(['x', 'y'], [{ x: 1, y: 2 }, { x: 1, y: 2 }, { x: 1, y: 3 }]))).toBe(1);
  });
});
