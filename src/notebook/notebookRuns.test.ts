import { describe, expect, it } from 'vitest';
import { notebookRunEntry } from './notebookRuns';

describe('notebook runs in the studio history', () => {
  it('reads like the studio’s own run, says it came from a notebook, and links back to the cell', () => {
    const run: any = {
      id: 'run_1', capability: 'stats.normality', tags: ['notebook:nb_0123456789abcdef', 'cell:c4'], source: 'notebook', status: 'done',
      dataset: { id: 'ds_1', name: 'sales' }, params: { column: 'amount' }, result: { n: 30 },
    };
    const e = notebookRunEntry(run);
    expect(e.title).toMatch(/\(from a notebook\)$/);
    expect(e.status).toBe('succeeded');
    expect(e.params).toMatchObject({ capability: 'stats.normality', runId: 'run_1', source: 'notebook', table: 'sales', notebookId: 'nb_0123456789abcdef', cellId: 'c4' });
    expect(notebookRunEntry({ ...run, status: 'error', error: 'boom', tags: [] }).params).toMatchObject({ notebookId: null, cellId: null });
    expect(notebookRunEntry({ ...run, status: 'error', error: 'boom' }).status).toBe('failed');
  });
});
