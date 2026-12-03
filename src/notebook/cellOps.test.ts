import { describe, expect, it } from 'vitest';
import { clearOutput, copyOf, duplicate, insertAfter, remove, restore, scriptFileName, toScript, toggleKind } from './cellOps';
import type { JupyterCell } from './jupyter';

const cells: JupyterCell[] = [
  { id: 'a', kind: 'text', source: '# Title\n\nWhy we look.' },
  { id: 'b', kind: 'code', source: 'x = 1\n', outputs: [{ output_type: 'stream', name: 'stdout', text: '1' } as any], status: 'ok', executionCount: 3 },
  { id: 'c', kind: 'code', source: 'print(x)' },
];

describe('cell actions', () => {
  it('duplicates a cell right after it, without its results', () => {
    const out = duplicate(cells, 'b');
    expect(out.map(c => c.source)).toEqual([cells[0].source, 'x = 1\n', 'x = 1\n', 'print(x)']);
    expect(out[2].id).not.toBe('b');
    expect(out[2].outputs).toBeUndefined();
    expect(copyOf(cells[1]).status).toBeUndefined();
  });

  it('deletes and puts a cell back where it was', () => {
    const { cells: left, removed } = remove(cells, 'b');
    expect(left.map(c => c.id)).toEqual(['a', 'c']);
    expect(restore(left, removed!).map(c => c.id)).toEqual(['a', 'b', 'c']);
    // Never twice, and at the end when the notebook got shorter.
    expect(restore(cells, removed!)).toBe(cells);
    expect(restore([], removed!).map(c => c.id)).toEqual(['b']);
    expect(remove(cells, 'zz').removed).toBeNull();
  });

  it('pastes below a cell, or at the end', () => {
    const add = copyOf(cells[2]);
    expect(insertAfter(cells, 'a', [add]).map(c => c.id)).toEqual(['a', add.id, 'b', 'c']);
    expect(insertAfter(cells, null, [add]).map(c => c.id)).toEqual(['a', 'b', 'c', add.id]);
  });

  it('clears an output and turns code into text and back', () => {
    expect(clearOutput(cells[1])).toMatchObject({ outputs: undefined, status: undefined, executionCount: null });
    const t = toggleKind(cells[1]);
    expect(t).toMatchObject({ kind: 'text', outputs: undefined });
    expect(toggleKind(t).kind).toBe('code');
  });

  it('exports a script with # %% cells that editors open again', () => {
    const py = toScript('python', 'Churn study', cells);
    expect(py).toContain('# %% [markdown]\n# # Title\n#\n# Why we look.');
    expect(py).toContain('# %%\nx = 1\n\n# %%\nprint(x)');
    expect(scriptFileName('python', 'Churn study')).toBe('Churn study.py');
    expect(scriptFileName('r', '')).toBe('notebook.R');
  });
});
