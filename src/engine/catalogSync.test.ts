import { beforeEach, describe, expect, it } from 'vitest';
import { EngineApiError } from './client';
import { ORIGIN, activeCatalogName, expectRemoteVersion, forCatalog, getSyncState, handleEvents, onRemoteChange, resetCatalogSync, syncActiveVersion, tableName } from './catalogSync';
import type { DatasetVersion } from '../utils/workspaceStore';

/** A fake engine holding a catalog in memory, with the real conflict rule. */
function fakeEngine() {
  const cat = new Map<string, { head: number; versions: Array<{ version: number; datasetId: string; label: string }> }>();
  const calls: string[] = [];
  let uploads = 0;
  const client: any = {
    datasets: {
      get: async (id: string) => ({ id }),
      upload: async () => { uploads++; return { id: `ds_${String(uploads).padStart(24, '0')}` }; },
      uploadLarge: async () => { throw new Error('not used'); },
    },
    catalog: {
      addVersion: async (name: string, body: any) => {
        calls.push(`add ${name} base=${body.base}`);
        const d = cat.get(name);
        if (d && !body.force && body.base !== d.head) throw new EngineApiError(409, 'version_conflict', 'moved');
        const entry = d ?? { head: 0, versions: [] };
        const v = { version: entry.versions.length + 1, datasetId: body.dataset_id, label: body.label, code: body.code, code_language: body.code_language, operation: body.operation };
        entry.versions.push(v); entry.head = v.version; cat.set(name, entry);
        return v;
      },
      setHead: async (name: string, body: any) => {
        calls.push(`head ${name} ${body.base}->${body.version}`);
        const d = cat.get(name)!;
        if (!body.force && body.base !== d.head) throw new EngineApiError(409, 'version_conflict', 'moved');
        d.head = body.version;
        return { name, head: d.head, versions: d.versions, current: null };
      },
      dataset: async (name: string) => ({ name, head: cat.get(name)?.head ?? 0, versions: [], current: null }),
    },
  };
  return { client, cat, calls, uploads: () => uploads };
}

let n = 0;
const run = Math.random();  // unique data per run, so the upload cache never hides an upload
function version(datasetId: string, rows: number[], label = 'change', filename = 'Q3 Sales.csv'): DatasetVersion {
  n++;
  rows = rows.map(r => r + n * 1000 + run);
  return {
    id: `v${n}`, datasetId, parentId: null, label, createdAt: n, filename, rowCount: rows.length, columnCount: 1,
    dataset: { filename, rowCount: rows.length, columns: [{ name: 'x', type: 'number' }], rows: rows.map(x => ({ x })) } as any,
  };
}

beforeEach(() => resetCatalogSync());

describe('studio → catalog', () => {
  it('records each step with its pandas code, without the rows of a joined table', async () => {
    const { client, cat } = fakeEngine();
    const v1 = version('dsC', [1, 2]);
    await syncActiveVersion(v1, { client });
    const v2 = { ...version('dsC', [1]), operation: { op: 'filter_rows', params: { column: 'x', operator: 'greater_than', value: 1 } } } as DatasetVersion;
    await syncActiveVersion(v2, { client });
    const rec = cat.get('q3_sales')!.versions[1] as any;
    expect(rec.code).toBe('df = df[pd.to_numeric(df[\'x\'], errors="coerce") > 1].reset_index(drop=True)');
    expect(rec.code_language).toBe('python');
    const join = forCatalog({ op: 'join', params: { right: { name: 'regions', rows: [{ a: 1 }], columns: [] }, leftKey: 'a', rightKey: 'a', how: 'left' } } as any);
    expect(join).toEqual({ op: 'join', params: { right: { name: 'regions', columns: [] }, leftKey: 'a', rightKey: 'a', how: 'left' } });
  });

  it('names tables so they work in SQL, Python and R', () => {
    expect(tableName('Q3 Sales.csv')).toBe('q3_sales');
    expect(tableName('2026-orders.xlsx')).toBe('t_2026_orders');
    expect(tableName('...')).toBe('dataset');
  });

  it('records each new version after the head it last saw, and undo moves the head', async () => {
    const e = fakeEngine();
    const v1 = version('dsA', [1, 2], 'Imported');
    const v2 = version('dsA', [1, 2, 3], 'Added a row');
    await syncActiveVersion(v1, { client: e.client });
    await syncActiveVersion(v2, { client: e.client });
    expect(e.calls).toEqual(['add q3_sales base=null', 'add q3_sales base=1']);
    expect(getSyncState()).toEqual({ state: 'synced', name: 'q3_sales', version: 2 });
    await syncActiveVersion(v1, { client: e.client });   // undo: back to the first version
    expect(e.calls.at(-1)).toBe('head q3_sales 2->1');
    expect(e.cat.get('q3_sales')!.head).toBe(1);
    expect(e.uploads()).toBe(2);                           // undo uploads nothing
    expect(activeCatalogName()).toBe('q3_sales');
  });

  it('gives a different dataset with the same file name its own table name', async () => {
    const e = fakeEngine();
    await syncActiveVersion(version('dsA', [1]), { client: e.client });
    await syncActiveVersion(version('dsB', [9]), { client: e.client });
    expect([...e.cat.keys()]).toEqual(['q3_sales', 'q3_sales_2']);
  });

  it('never overwrites a newer version made elsewhere, unless the person keeps theirs', async () => {
    const e = fakeEngine();
    await syncActiveVersion(version('dsA', [1]), { client: e.client });
    // A notebook adds version 2 behind the studio's back.
    await e.client.catalog.addVersion('q3_sales', { dataset_id: 'ds_x', base: 1, label: 'notebook' });
    const mine = version('dsA', [1, 5], 'Removed outliers');
    await syncActiveVersion(mine, { client: e.client });
    expect(getSyncState()).toMatchObject({ state: 'conflict', name: 'q3_sales', head: 2 });
    expect(e.cat.get('q3_sales')!.head).toBe(2);           // nothing overwritten
    await syncActiveVersion(mine, { client: e.client, force: true });
    expect(e.cat.get('q3_sales')!.head).toBe(3);
  });

  it('a conflict lists the steps this screen made since the shared version, oldest first, for merging', async () => {
    const e = fakeEngine();
    const base = version('dsM', [1, 2, 3]);
    await syncActiveVersion(base, { client: e.client });
    await e.client.catalog.addVersion('q3_sales', { dataset_id: 'ds_x', base: 1, label: 'Dropped region S', surface: 'notebook' });
    const filter = { op: 'filter_rows', params: { column: 'x', operator: 'greater_than', value: 1 } } as const;
    const s1 = { ...version('dsM', [2, 3], 'Kept x over 1'), parentId: base.id, operation: filter } as DatasetVersion;
    const s2 = { ...version('dsM', [2, 3], 'Removed duplicates'), parentId: s1.id, operation: { op: 'remove_duplicates', params: {} } } as DatasetVersion;
    const store = new Map([base, s1, s2].map(v => [v.id, v]));
    await syncActiveVersion(s1, { client: e.client, getVersion: async id => store.get(id) });
    await syncActiveVersion(s2, { client: e.client, getVersion: async id => store.get(id) });
    const st = getSyncState();
    expect(st).toMatchObject({ state: 'conflict', head: 2 });
    expect(st.state === 'conflict' && st.pending).toEqual([
      { label: 'Kept x over 1', operation: filter }, { label: 'Removed duplicates', operation: { op: 'remove_duplicates', params: {} } }]);
  });

  it('a version loaded from the catalog maps to it instead of being uploaded again', async () => {
    const e = fakeEngine();
    await syncActiveVersion(version('dsA', [1]), { client: e.client });
    expectRemoteVersion('q3_sales', 7);
    await syncActiveVersion(version('dsA', [1, 2, 3]), { client: e.client });
    expect(e.uploads()).toBe(1);
    expect(getSyncState()).toEqual({ state: 'synced', name: 'q3_sales', version: 7 });
  });

  it('reports the engine being away without failing the studio', async () => {
    const e = fakeEngine();
    e.client.datasets.upload = async () => { throw new Error('The analysis engine is unavailable right now.'); };
    await syncActiveVersion(version('dsA', [1]), { client: e.client });
    expect(getSyncState()).toMatchObject({ state: 'offline' });
  });
});

describe('catalog → studio', () => {
  it('announces changes to the dataset on screen made elsewhere, and only those', async () => {
    const e = fakeEngine();
    await syncActiveVersion(version('dsA', [1]), { client: e.client });
    const seen: string[] = [];
    const off = onRemoteChange(c => seen.push(`${c.name} v${c.version} ${c.surface}`));
    const out = handleEvents([
      { seq: 2, at: '', kind: 'dataset.version', name: 'q3_sales', version: 1, origin: 'nb-1', surface: 'notebook' }, // already have it
      { seq: 3, at: '', kind: 'dataset.version', name: 'q3_sales', version: 2, origin: ORIGIN, surface: 'studio' },   // our own
      { seq: 4, at: '', kind: 'dataset.version', name: 'other', version: 1, origin: 'nb-1', surface: 'notebook' },    // not on screen
      { seq: 5, at: '', kind: 'run.finished', runId: 'run_1' },
      { seq: 6, at: '', kind: 'dataset.version', name: 'q3_sales', version: 3, origin: 'nb-1', surface: 'notebook', label: 'Removed rows' },
    ]);
    off();
    expect(out).toHaveLength(1);
    expect(seen).toEqual(['q3_sales v3 notebook']);
  });
});
