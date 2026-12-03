import { beforeEach, describe, expect, it, vi } from 'vitest';

// A fake engine and kernel service: the capabilities talk to them exactly as to the real ones.
const state = vi.hoisted(() => ({
  notebooks: new Map<string, { id: string; name: string; language: string; revision: number; notebook: any }>(),
  queries: [] as any[], refreshed: [] as string[], heads: [] as any[], pins: [] as any[], executed: [] as any[],
  lineage: [] as any[], kernelStatus: 'ok' as 'ok' | 'error',
}));

vi.mock('../engine/client', async importOriginal => {
  const real: any = await importOriginal();
  let n = 0;
  const engine = {
    notebooks: {
      list: async () => [...state.notebooks.values()].map(({ notebook: _n, ...m }) => m),
      get: async (id: string) => state.notebooks.get(id),
      create: async (name: string, notebook: any) => {
        const id = `nb_${String(++n).padStart(16, '0')}`;
        const lang = notebook.metadata?.kernelspec?.language?.toLowerCase();
        state.notebooks.set(id, { id, name, language: lang === 'python' || lang === 'r' ? lang : 'sql', revision: 1, notebook });
        return { id, name, revision: 1 };
      },
      save: async (id: string, name: string, notebook: any, base: number) => {
        const cur = state.notebooks.get(id)!;
        if (base !== cur.revision) throw new real.EngineApiError(409, 'notebook_conflict', 'moved');
        state.notebooks.set(id, { ...cur, name, notebook, revision: cur.revision + 1 });
        return { id, name, revision: cur.revision + 1 };
      },
    },
    catalog: {
      query: async (body: any) => {
        state.queries.push(body);
        if (body.save_as) return { columns: ['n'], types: ['BIGINT'], rows: [], truncated: false, read: { orders: 2 }, ms: 3, saved: { name: body.save_as, version: 4, rows: 9 } };
        return { columns: ['region', 'n'], types: ['VARCHAR', 'BIGINT'], rows: [{ region: 'N', n: 2 }], truncated: false, read: { orders: 2 }, ms: 3 };
      },
      dataset: async (name: string) => ({ name, head: 3, versions: [], current: null }),
      refresh: async (name: string) => { state.refreshed.push(name); return { name, version: 5, label: 'Refreshed', read: {} }; },
      lineage: async () => state.lineage.shift() ?? { order: [], tables: [], models: [], notebooks: [], outOfDate: [] },
      setHead: async (name: string, body: any) => { state.heads.push({ name, ...body }); return {}; },
      history: async () => ({ steps: [], undone: [] }),
      get: async () => ({ seq: 1, datasets: [{ name: 'orders', head: 2, current: { datasetId: 'ds_orders' }, versions: [] }] }),
    },
    datasets: { get: async () => ({ columns: [{ name: 'region' }, { name: 'variant' }, { name: 'converted' }] }) },
  };
  return { ...real, engine };
});

vi.mock('../notebook/kernelClient', () => ({
  kernels: {
    start: async (language: string) => ({ id: 'k_0000000000000001', language }),
    execute: async (_id: string, code: string, where: any) => {
      state.executed.push({ code, ...where });
      return state.kernelStatus === 'ok'
        ? { status: 'ok', outputs: [{ output_type: 'stream', name: 'stdout', text: '42\n' }], error: null, reads: { orders: 2 }, kept: {}, writes: [], executionCount: 1, ms: 5, language: 'python' }
        : { status: 'error', outputs: [{ output_type: 'error', ename: 'KeyError', evalue: "'x'", traceback: [] }], error: { ename: 'KeyError', evalue: "'x'", traceback: [] }, reads: {}, kept: {}, writes: [], executionCount: 1, ms: 5, language: 'python' };
    },
    stop: async () => ({}), interrupt: async () => ({}),
  },
}));

vi.mock('../utils/workspaceStore', async importOriginal => ({ ...(await importOriginal<any>()), addPin: async (p: any) => { state.pins.push(p); return p; } }));

import { CAPABILITIES } from './catalog';
import { rulePlan } from './plan';
import { parseCSV } from '../utils/csvParser';

const signal = new AbortController().signal;
const port: any = { api: vi.fn(async () => ({ code: 'import studio\nprint(len(studio.table("orders")))' })), getPinTarget: () => ({ datasetId: 'ds1', versionId: 'v1' }) };

beforeEach(() => {
  state.notebooks.clear(); state.queries = []; state.refreshed = []; state.heads = []; state.pins = []; state.executed = []; state.lineage = []; state.kernelStatus = 'ok';
});

describe('agents in the notebooks', () => {
  it('the planner sends notebook requests to the right skill, even with no data on screen', () => {
    const plan = (r: string, ds: any = null) => rulePlan(r, ds).tasks.map(t => [t.capability, t.params]);
    expect(plan('Update everything downstream')).toEqual([['lineage.update', {}]]);
    expect(plan("What's out of date?")).toEqual([['lineage.check', {}]]);
    expect(plan('What changed in orders?')).toEqual([['catalog.history', { table: 'orders' }]]);
    expect(plan('Restore orders to version 2')).toEqual([['catalog.restore', { table: 'orders', version: 2 }]]);
    expect(plan('Re-run the notebook Weekly churn')).toEqual([['notebook.run', { notebook: 'Weekly churn' }]]);
    expect(plan('Open table orders version 3')).toEqual([['catalog.load', { table: 'orders', version: 3 }]]);
    expect(plan('Merge my changes onto the latest version')).toEqual([['catalog.merge', {}]]);
    expect(plan('In Python, plot amount by region')[0][0]).toBe('notebook.python');
    expect(plan('Using R, fit a linear model of amount on region')[0][0]).toBe('notebook.r');
    expect(plan('SELECT region, COUNT(*) AS n FROM orders GROUP BY 1 and save it as region_counts')).toEqual([
      ['notebook.sql_save', { sql: 'SELECT region, COUNT(*) AS n FROM orders GROUP BY 1', name: 'region_counts' }]]);
    // With data on screen, a plain SELECT still runs on it; "write a report" isn't R.
    const ds = parseCSV('a,b\n1,2\n', 'x.csv');
    expect(plan('SELECT * FROM dataset', ds)[0][0]).toBe('sql.query');
    expect(plan('write a report', ds).some(([c]) => String(c).startsWith('notebook.'))).toBe(false);
  });

  it('queries the project’s tables on the engine and keeps the query as a cell in the agents’ SQL notebook', async () => {
    const r = await CAPABILITIES['notebook.sql'].run({ sql: 'SELECT region, COUNT(*) AS n FROM orders GROUP BY 1' }, port, signal);
    expect(r.summary).toBe('1 rows from orders v2 (3 ms, in the cloud).');
    const nb = [...state.notebooks.values()][0];
    expect(nb.name).toBe('Agents’ work (SQL)');
    expect(nb.notebook.cells[0].metadata.studio.author).toEqual({ agent: 'SQL Analyst', approved: true });
    expect(nb.notebook.cells[0].metadata.studio.output.read).toEqual({ orders: 2 });
    await CAPABILITIES['notebook.sql'].run({ sql: 'SELECT 1' }, port, signal);
    expect([...state.notebooks.values()][0].notebook.cells).toHaveLength(2);   // appended, one notebook
    expect(CAPABILITIES['notebook.sql'].validate({ sql: 'DELETE FROM orders' }, null)).toMatch(/read-only/);
  });

  it('saves a query as a table on top of its current version', async () => {
    const r = await CAPABILITIES['notebook.sql_save'].run({ sql: 'SELECT * FROM orders', name: 'big_orders' }, port, signal);
    expect(state.queries[0]).toMatchObject({ save_as: 'big_orders', save_base: 3 });
    expect(r.summary).toMatch(/^Saved big_orders version 4 \(9 rows\), made from orders v2\./);
    expect(CAPABILITIES['notebook.sql_save'].approval).toBe('batch');
  });

  it('writes Python from a question, runs it in a kernel tied to its notebook cell, and keeps cell and output', async () => {
    const r = await CAPABILITIES['notebook.python'].run({ question: 'How many orders are there?' }, port, signal);
    expect(port.api).toHaveBeenCalledWith('/api/code-assistant', expect.objectContaining({ language: 'python', question: 'How many orders are there?' }), signal);
    expect(r.summary).toBe('Ran; used orders v2; → 42.');
    const nb = [...state.notebooks.values()][0];
    expect(nb.name).toBe('Agents’ work (Python)');
    const cell = nb.notebook.cells[0];
    expect(cell.outputs[0].text).toBe('42\n');
    expect(state.executed[0]).toMatchObject({ notebook: nb.id, cell: cell.id });       // a table it saves names this cell
    expect(CAPABILITIES['notebook.python'].approval).toBe('separate');
    state.kernelStatus = 'error';
    await expect(CAPABILITIES['notebook.r'].run({ code: 'x' }, port, signal)).rejects.toThrow(/Failed.*KeyError/);
  });

  it('updates everything downstream, inputs first: SQL on the engine, notebook-made tables by re-running their notebook', async () => {
    const made = await CAPABILITIES['notebook.sql'].run({ sql: 'SELECT * FROM totals' }, port, signal);   // a notebook to re-run
    const nbId = (made.data as any).notebookId;
    const totals = { name: 'totals', head: 1, outOfDate: true, refreshable: true, notebook: null, inputs: { orders: 1 }, staleInputs: [], upstreamOutOfDate: [] };
    const top = { name: 'top', head: 1, outOfDate: true, refreshable: false, notebook: nbId, inputs: { totals: 1 }, staleInputs: [], upstreamOutOfDate: ['totals'] };
    state.lineage = [
      { order: ['orders', 'totals', 'top'], tables: [{ name: 'orders', outOfDate: false }, totals, top], outOfDate: ['totals', 'top'] },
      { order: ['orders', 'totals', 'top'], tables: [{ name: 'orders', outOfDate: false }, { ...totals, outOfDate: false }, top], outOfDate: ['top'] },
      { order: ['orders', 'totals', 'top'], tables: [{ name: 'orders', outOfDate: false }, { ...totals, outOfDate: false }, { ...top, outOfDate: false }], outOfDate: [] },
    ];
    state.queries = [];
    const r = await CAPABILITIES['lineage.update'].run({}, port, signal);
    expect(state.refreshed).toEqual(['totals']);
    expect(state.queries.map(q => q.sql)).toEqual(['SELECT * FROM totals']);        // the notebook's cell ran again
    expect(r.summary).toBe('Updated totals v5, top (its notebook “Agents’ work (SQL)” ran).');
  });

  it('restores a version for everyone on top of the current one, and pins a notebook result to the dashboard', async () => {
    expect((await CAPABILITIES['catalog.restore'].run({ table: 'orders', version: 1 }, port, signal)).summary).toMatch(/back at version 1 \(it was at 3\)/);
    expect(state.heads[0]).toMatchObject({ name: 'orders', version: 1, base: 3, surface: 'agent' });
    await CAPABILITIES['notebook.sql'].run({ sql: '-- Orders by region\nSELECT region, COUNT(*) AS n FROM orders GROUP BY 1' }, port, signal);
    const r = await CAPABILITIES['notebook.pin'].run({ notebook: 'Agents’ work (SQL)' }, port, signal);
    expect(r.summary).toBe('Pinned “Orders by region” to the dashboard.');
    expect(state.pins[0]).toMatchObject({ datasetId: 'ds1', view: { kind: 'notebook', language: 'sql' }, result: { reads: { orders: 2 } } });
  });

  it('pins just one output of a Python cell, found by its kind', async () => {
    await CAPABILITIES['notebook.python'].run({ code: '# The answer\nprint(42)' }, port, signal);
    const before = state.pins.length;
    const r = await CAPABILITIES['notebook.pin'].run({ notebook: 'Agents’ work (Python)', output: 'text' }, port, signal);
    expect(r.summary).toBe('Pinned “The answer · printout” to the dashboard.');
    expect(state.pins[before]).toMatchObject({ view: { kind: 'notebook', language: 'python', output: 0 }, result: { outputs: [{ kind: 'text', text: '42\n' }] } });
    await expect(CAPABILITIES['notebook.pin'].run({ notebook: 'Agents’ work (Python)', output: 'chart' }, port, signal)).rejects.toThrow(/no chart to pin/);
  });

  it('runs a template on a table: columns guessed from their names, every cell run in a kernel and kept with its output', async () => {
    const cap = CAPABILITIES['notebook.template'];
    expect(cap.validate!({ template: 'nope', table: 'orders' }, null)).toMatch(/Pick a template/);
    expect(cap.validate!({ template: 'cohorts', table: 'orders', language: 'r' }, null)).toMatch(/written for python/);
    expect(cap.validate!({ template: 'ab', table: 'orders' }, null)).toBeNull();
    const r = await cap.run({ template: 'ab', table: 'orders' }, port, signal);
    expect((r.data as any).fields).toEqual({ variant: 'variant', metric: 'converted' });
    expect(state.executed.map(e => e.code).join('\n')).toContain('studio.run("exp.ab_test", "orders", variant="variant", metric="converted")');
    const nb = [...state.notebooks.values()].find(n => n.name === 'Agents’ work (Python)')!;
    expect(nb.notebook.cells[0].cell_type).toBe('markdown');
    expect(nb.notebook.cells.filter((c: any) => c.cell_type === 'code').every((c: any) => c.outputs.length)).toBe(true);
    expect(r.summary).toMatch(/^A\/B test on orders \(variant: variant, metric: converted\): Ran/);
  });

  it('every notebook skill belongs to a specialist and is described for the planner', () => {
    for (const id of ['notebook.sql', 'notebook.sql_save', 'notebook.python', 'notebook.r', 'notebook.run', 'lineage.check', 'lineage.update', 'catalog.history', 'catalog.restore', 'catalog.load', 'catalog.merge', 'notebook.pin', 'notebook.template']) {
      expect(CAPABILITIES[id], id).toBeDefined();
      expect(CAPABILITIES[id].params.length).toBeGreaterThan(1);
    }
  });
});
