import { describe, expect, it } from 'vitest';
import {
  STORED_OUTPUT_BYTES, cellsToReplay, errorText, saveConflict, fromJupyterIpynb, languageOf, loadLine, newJupyterCell, staleCell, starterCells, stripAnsi,
  toJupyterIpynb, type JupyterCell,
} from './jupyter';

describe('Jupyter notebook model', () => {
  it('saves real Jupyter notebooks, outputs included, and reads them back', () => {
    const code: JupyterCell = {
      ...newJupyterCell('code', 'df = studio.table("sales")\ndf.shape'), executionCount: 3, status: 'ok', ms: 120,
      reads: { sales: 2 }, writes: [{ name: 'sales', version: 3, rows: 5 }], author: { agent: 'Data Scientist', approved: true },
      outputs: [
        { output_type: 'stream', name: 'stdout', text: 'hello\n' },
        { output_type: 'execute_result', data: { 'text/plain': '(10, 2)' }, execution_count: 3 },
        { output_type: 'display_data', data: { 'image/png': 'iVBORw0KGgo=', 'text/plain': '<Figure>' } },
      ],
    };
    const text = newJupyterCell('text', '# Churn');
    const nb = toJupyterIpynb('python', [text, code]) as any;
    expect(nb.nbformat).toBe(4);
    expect(nb.metadata.kernelspec).toEqual({ name: 'python3', display_name: 'Python 3', language: 'python' });
    expect(nb.cells[1].execution_count).toBe(3);
    expect(nb.cells[1].outputs).toHaveLength(3);
    const back = fromJupyterIpynb(nb);
    expect(back[0]).toEqual(text);
    expect(back[1]).toEqual(code);
    expect(languageOf(nb)).toBe('python');
    expect(languageOf(toJupyterIpynb('r', []) as any)).toBe('r');
  });

  it('reads notebooks made in Jupyter itself (lists of lines, other cell types)', () => {
    const cells = fromJupyterIpynb({
      metadata: { kernelspec: { language: 'R' } },
      cells: [
        { cell_type: 'code', source: ['x <- 1\n', 'x + 1'], execution_count: 1,
          outputs: [{ output_type: 'execute_result', data: { 'text/plain': ['[1] 2'] }, execution_count: 1 }] },
        { cell_type: 'raw', source: 'skip me' },
        { cell_type: 'markdown', source: ['# Title'] },
      ],
    });
    expect(cells.map(c => [c.kind, c.source])).toEqual([['code', 'x <- 1\nx + 1'], ['text', '# Title']]);
    expect(cells[0].outputs).toEqual([{ output_type: 'execute_result', data: { 'text/plain': '[1] 2' }, execution_count: 1 }]);
  });

  it('leaves very large outputs out of the saved notebook', () => {
    const big = 'A'.repeat(STORED_OUTPUT_BYTES + 10);
    const cell: JupyterCell = { ...newJupyterCell('code', 'plot()'), outputs: [{ output_type: 'display_data', data: { 'image/png': big } }] };
    const saved = (toJupyterIpynb('python', [cell]) as any).cells[0].outputs;
    expect(saved[0].data['image/png']).toBeUndefined();
    expect(saved[0].data['text/plain']).toMatch(/left out/);
  });

  it('knows when the data moved on since a cell ran, but not because of its own save', () => {
    const cell: JupyterCell = { ...newJupyterCell('code'), reads: { sales: 1, customers: 4 }, writes: [{ name: 'sales', version: 2 }] };
    expect(staleCell(cell, { sales: 2, customers: 4 })).toEqual([]);
    expect(staleCell(cell, { sales: 3, customers: 5 })).toEqual([{ name: 'sales', from: 2, to: 3 }, { name: 'customers', from: 4, to: 5 }]);
    expect(staleCell(newJupyterCell('code'), { sales: 9 })).toEqual([]);
    expect(staleCell({ ...newJupyterCell('code'), kept: { sales: 1 } }, { sales: 9 })).toEqual([]);   // kept on purpose
    expect(staleCell({ ...newJupyterCell('code'), writes: [{ name: 'sales', version: 1 }] }, { sales: 2 })).toEqual([]);
  });

  it('writes the loading code for each language', () => {
    expect(loadLine('python', 'sales 2026')).toBe('sales_2026 = studio.table("sales 2026")');
    expect(loadLine('r', '2026sales')).toBe('_2026sales <- studio::table("2026sales")');
    expect(starterCells('r', 'sales')[0].source).toBe('df <- studio::table("sales")\nhead(df)');
    expect(starterCells('python', null)[0].source).toContain('studio.tables()');
  });

  it('merges a refused save by re-running from the cell that read the table', () => {
    const read = { ...newJupyterCell('code', 'df = studio.table("sales")'), reads: { sales: 2 } };
    const other = newJupyterCell('code', 'x = 1');
    const note = newJupyterCell('text', '# notes');
    const save: JupyterCell = { ...newJupyterCell('code', 'studio.save(df, "sales")'), status: 'error',
      outputs: [{ output_type: 'error', ename: 'StudioError', evalue: '“sales” changed since your version 2: it is now at version 3.', traceback: [] }] };
    expect(saveConflict(save)).toEqual({ name: 'sales', now: 3 });
    expect(cellsToReplay([other, read, note, save], save.id, 'sales').map(c => c.id)).toEqual([read.id, save.id]);
    expect(cellsToReplay([other, save], save.id, 'sales').map(c => c.id)).toEqual([save.id]);
    expect(saveConflict({ ...save, outputs: [{ output_type: 'error', ename: 'KeyError', evalue: 'x', traceback: [] }] })).toBeNull();
  });

  it('turns a traceback into plain text for the screen and the agents', () => {
    expect(stripAnsi('\u001b[0;31mZeroDivisionError\u001b[0m')).toBe('ZeroDivisionError');
    const cell: JupyterCell = { ...newJupyterCell('code', '1/0'), status: 'error',
      outputs: [{ output_type: 'error', ename: 'ZeroDivisionError', evalue: 'division by zero', traceback: ['\u001b[31mTraceback\u001b[0m', '----> 1 1/0'] }] };
    expect(errorText(cell)).toBe('Traceback\n----> 1 1/0\nZeroDivisionError: division by zero');
    expect(errorText({ ...newJupyterCell('code'), status: 'timeout' })).toMatch(/time limit/);
  });

  it('keeps the interactive table and a sharp image’s size through a save and a reload', () => {
    const table = { columns: [{ name: 'a', dtype: 'int64', kind: 'number', missing: 0, distinct: 2 }], rows: [[1], [2]], index: null, indexName: null, total: 2, allRows: 2, offset: 0 };
    const cell = { ...newJupyterCell('code', 'df'), outputs: [
      { output_type: 'execute_result' as const, data: { 'application/vnd.dss.table+json': table as unknown as string, 'text/html': '<table></table>' }, execution_count: 1 },
      { output_type: 'display_data' as const, data: { 'image/png': 'iVBOR' }, metadata: { 'image/png': { width: 576, height: 302 } } },
    ] };
    const back = fromJupyterIpynb(JSON.parse(JSON.stringify(toJupyterIpynb('python', [cell]))))[0];
    expect((back.outputs![0] as any).data['application/vnd.dss.table+json']).toEqual(table);
    expect((back.outputs![1] as any).metadata).toEqual({ 'image/png': { width: 576, height: 302 } });
  });
});
