import { describe, expect, it } from 'vitest';
import type { CatalogHistory, CatalogVersion } from '../engine/client';
import { changesAsCode, replayable, where } from './whatChanged';

const v = (version: number, extra: Partial<CatalogVersion> = {}): CatalogVersion =>
  ({ version, datasetId: `ds${version}`, parent: version - 1 || null, label: `step ${version}`, surface: 'studio', createdAt: '', ...extra });

const filter = { op: 'filter_rows', params: { column: 'amount', operator: 'greater_than', value: 5 } };
const drop = { op: 'drop_columns', params: { columns: ['note'] } };

describe('what changed, as a notebook cell', () => {
  it('replays studio steps in Python and R from the version the cell had', () => {
    const h: CatalogHistory = { name: 'sales', from: 2, to: 4, common: 2, undone: [], complete: true,
      steps: [v(3, { operation: filter, label: 'Kept orders over 5' }), v(4, { operation: drop, surface: 'agent', actor: 'Data Engineer' })] };
    const py = changesAsCode(h, 'python');
    expect(py.replayed).toBe(2);
    expect(py.code).toContain('df = studio.table("sales", version=2)');
    expect(py.code).toContain('# v3 · Kept orders over 5 · made in the studio');
    expect(py.code).toContain(`df = df[pd.to_numeric(df['amount'], errors="coerce") > 5].reset_index(drop=True)`);
    expect(py.code).toContain('# v4 · step 4 · made in an agent by Data Engineer');
    const r = changesAsCode(h, 'r');
    expect(r.code).toContain('df <- studio::table("sales", version = 2)');
    expect(r.code).toContain('df <- df[, setdiff(names(df), c("note")), drop = FALSE]');
    expect(r.code.endsWith('head(df)')).toBe(true);
  });

  it('loads the saved version where a step can only be shown, so what follows stays right', () => {
    const cell = v(3, { surface: 'notebook', operation: { kind: 'notebook-cell', cell: 'c1' }, code: 'studio.save(df2, "sales")', codeLanguage: 'python' });
    const sql = v(4, { surface: 'notebook', code: 'SELECT * FROM sales WHERE x > 1', codeLanguage: 'sql' });
    const h: CatalogHistory = { name: 'sales', from: 2, to: 5, common: 2, complete: true, undone: [v(9, { label: 'oops' })],
      steps: [cell, sql, v(5, { operation: filter })] };
    const out = changesAsCode(h, 'python');
    expect(out).toMatchObject({ replayed: 1, loaded: 2 });
    expect(out.code).toContain('# v9 “oops” was undone on the way');
    expect(out.code).toContain('# Python that made it:\n# studio.save(df2, "sales")\ndf = studio.table("sales", version=3)');
    expect(out.code).toContain('# SQL that made it:\n# SELECT * FROM sales WHERE x > 1\ndf = studio.table("sales", version=4)');
    expect(where(cell)).toBe('a Python notebook cell');
    expect(where(sql)).toBe('the SQL Notebook');
  });

  it('starts from the first version when there is no shared one', () => {
    const out = changesAsCode({ name: 't', from: null, to: 2, common: null, undone: [], complete: true, steps: [v(1, { label: 'import' }), v(2, { operation: drop })] }, 'python');
    expect(out.code).toContain('df = studio.table("t", version=1)');
    expect(out.replayed).toBe(1);
    expect(replayable(v(1), 'r')).toBeNull();
  });
});
