import { describe, expect, it } from 'vitest';
import { sqlType } from '../utils/duckdbBrowser';
import { BROWSER_MAX_ROWS, checkReadOnly, chooseWhere, fromIpynb, newCell, staleReads, tablesIn, toCsv, toIpynb, type NotebookCell } from './model';

describe('notebook model', () => {
  it('round-trips through the Jupyter format, keeping pins, authors and a trimmed output', () => {
    const sql: NotebookCell = {
      ...newCell('sql', 'SELECT * FROM sales'), pins: { sales: 4 }, author: { agent: 'SQL Analyst', approved: false },
      output: { columns: ['a'], types: ['INTEGER'], rows: Array.from({ length: 80 }, (_, i) => ({ a: i })), truncated: false, read: { sales: 4 }, ms: 3, where: 'cloud', ranAt: 'now' },
    };
    const text = newCell('text', '# Why do customers leave?');
    const nb = toIpynb([text, sql]) as any;
    expect(nb.nbformat).toBe(4);
    expect(nb.metadata.kernelspec.language).toBe('sql');
    expect(nb.cells.map((c: any) => c.cell_type)).toEqual(['markdown', 'code']);
    const back = fromIpynb(nb);
    expect(back[0]).toEqual(text);
    expect(back[1].pins).toEqual({ sales: 4 });
    expect(back[1].author).toEqual({ agent: 'SQL Analyst', approved: false });
    expect(back[1].output!.rows).toHaveLength(50);
  });

  it('reads notebooks written by Jupyter (source as a list of lines)', () => {
    const cells = fromIpynb({ cells: [{ cell_type: 'code', source: ['SELECT 1\n', 'FROM t'] }, { cell_type: 'markdown', source: 'hi' }] });
    expect(cells.map(c => [c.kind, c.source])).toEqual([['sql', 'SELECT 1\nFROM t'], ['text', 'hi']]);
  });

  it('finds the tables a query reads, ignoring comments and partial words', () => {
    const names = ['sales', 'customers', 'sales_2026'];
    expect(tablesIn('SELECT * FROM sales s JOIN customers c ON s.id = c.id -- sales_2026', names)).toEqual(['sales', 'customers']);
    expect(tablesIn('select * from SALES_2026', names)).toEqual(['sales_2026']);
  });

  it('runs small data the studio holds in the browser, everything else in the cloud', () => {
    const local = { name: 'sales', version: 5, rows: [{ a: 1 }] };
    expect(chooseWhere(['sales'], local, { sales: 5 })).toBe('browser');
    expect(chooseWhere(['sales', 'customers'], local, { sales: 5, customers: 2 })).toBe('cloud');   // a table the browser doesn't have
    expect(chooseWhere(['sales'], local, { sales: 6 })).toBe('cloud');                                // the browser's copy is older
    expect(chooseWhere(['sales'], local, { sales: 6 }, { sales: 5 })).toBe('browser');                // pinned to the browser's version
    expect(chooseWhere(['sales'], { ...local, rows: { length: BROWSER_MAX_ROWS + 1 } as any }, { sales: 5 })).toBe('cloud');
    expect(chooseWhere([], local, {})).toBe('cloud');
  });

  it('marks cells stale when a table they read moved on, unless pinned', () => {
    const cell: NotebookCell = { ...newCell('sql', 'x'), output: { columns: [], types: [], rows: [], truncated: false, read: { sales: 4, customers: 2 }, ms: 1, where: 'cloud', ranAt: '' } };
    expect(staleReads(cell, { sales: 5, customers: 2 })).toEqual([{ name: 'sales', from: 4, to: 5 }]);
    expect(staleReads({ ...cell, pins: { sales: 4 } }, { sales: 5, customers: 2 })).toEqual([]);
    expect(staleReads(newCell('sql'), { sales: 5 })).toEqual([]);
  });

  it('allows only one read-only query', () => {
    expect(checkReadOnly('SELECT 1')).toBeNull();
    expect(checkReadOnly('with x as (select 1) select * from x;')).toBeNull();
    expect(checkReadOnly('DELETE FROM sales')).toMatch(/read-only/);
    expect(checkReadOnly('SELECT 1; SELECT 2')).toMatch(/one query/);
    expect(checkReadOnly('  ')).toMatch(/Write a query/);
  });

  it('writes CSV safely', () => {
    expect(toCsv(['a', 'b'], [{ a: 'x,y', b: null }, { a: 'say "hi"', b: 2 }])).toBe('a,b\n"x,y",\n"say ""hi""",2');
  });
});

describe('column types', () => {
  it('names browser (Arrow) types the way the engine (DuckDB) does', () => {
    expect(['Utf8', 'Float64', 'Int64', 'Bool', 'Uint32', 'Date32<DAY>'].map(sqlType)).toEqual(['VARCHAR', 'DOUBLE', 'BIGINT', 'BOOLEAN', 'UINTEGER', 'DATE']);
  });
});

describe('reactive SQL cells', () => {
  it('re-runs cells that read a table changed elsewhere, never because of its own saves or kept versions', async () => {
    const { reactiveCells } = await import('./model');
    const out = (read: Record<string, number>) => ({ columns: [], types: [], rows: [], truncated: false, read, ms: 1, where: 'cloud' as const, ranAt: '' });
    const a = { ...newCell('sql', 'SELECT * FROM sales'), output: out({ sales: 2 }) };
    const b = { ...newCell('sql', 'SELECT * FROM sales'), output: out({ sales: 2 }), pins: { sales: 2 } };
    const c = { ...newCell('sql', 'SELECT * FROM regions'), output: out({ regions: 1 }) };
    expect(reactiveCells([a, b, c], { sales: 3, regions: 1 }).map(x => x.id)).toEqual([a.id]);
    expect(reactiveCells([a, b, c], { sales: 3, regions: 1 }, { sales: 3 })).toEqual([]);   // this notebook saved v3
  });
});
