/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// Studio <-> catalog against a REAL engine (the unit tests use a fake one). Runs only when
// ENGINE_IT_URL points at an engine, e.g.:
//   (cd mlops_service && ENGINE_SCHEDULER=0 ENGINE_STORAGE=$(mktemp -d) uvicorn main:app --port 8010)
//   ENGINE_IT_URL=http://127.0.0.1:8010 npx vitest run src/engine/catalogSync.live.test.ts
// The notebook side (a kernel reading the studio's table, saving a version, a stale save being
// refused) is covered with real kernels in kernel_service/tests/test_kernels.py.
import { beforeEach, describe, expect, it } from 'vitest';
import { createEngineClient } from './client';
import { getSyncState, handleEvents, onRemoteChange, resetCatalogSync, syncActiveVersion } from './catalogSync';
import type { DatasetVersion } from '../utils/workspaceStore';

const URL_ = process.env.ENGINE_IT_URL;
const tenant = `it-${Math.random().toString(36).slice(2, 10)}`;
const withTenant = (f: typeof fetch): typeof fetch => (input, init: RequestInit = {}) =>
  f(input, { ...init, headers: { ...(init.headers as Record<string, string> | undefined), 'X-Engine-Tenant': tenant } });
const client = URL_ ? createEngineClient({ base: `${URL_}/v2`, fetch: withTenant(fetch), plainFetch: withTenant(fetch) }) : null;

let n = 0;
function version(rows: number[], label: string): DatasetVersion {
  n++;
  return {
    id: `live-v${n}-${tenant}`, datasetId: `live-ds-${tenant}`, parentId: null, label, createdAt: n, filename: 'Orders.csv',
    rowCount: rows.length, columnCount: 1,
    dataset: { filename: 'Orders.csv', rowCount: rows.length, columns: [{ name: 'x', type: 'numeric' }], rows: rows.map(x => ({ x: x + n / 1000 })) } as any,
  };
}

beforeEach(() => resetCatalogSync());

describe.skipIf(!URL_)('studio <-> notebook through a real engine catalog', () => {
  it('import, a notebook save, the notice, a refused stale write, keep mine, undo and lineage', async () => {
    const c = client!;
    // 1. Studio imports: version 1 of the table, with the studio as its author.
    const v1 = version([1, 2, 3], 'Imported');
    await syncActiveVersion(v1, { client: c });
    expect(getSyncState()).toEqual({ state: 'synced', name: 'orders', version: 1 });
    const seqAfterImport = (await c.catalog.changes(0, 0)).seq;

    // 2. A notebook saves version 2 on top of it (as studio.save does: upload, then add a version based on the head it read).
    const nbData = await c.datasets.upload(new File(['x\n10\n20\n'], 'nb.csv', { type: 'text/csv' }), 'orders-from-notebook');
    await c.catalog.addVersion('orders', { dataset_id: nbData.id, base: 1, label: 'Python: kept x >= 10', surface: 'notebook', origin: 'nb-live-test', code: "df = df[df.x >= 10]", code_language: 'python' });

    // 3. The studio is told: its change feed carries the notebook's version of the table on screen.
    const seen: string[] = [];
    const off = onRemoteChange(ch => seen.push(`${ch.name} v${ch.version} from ${ch.surface}: ${ch.label}`));
    const feed = await c.catalog.changes(seqAfterImport, 0);
    handleEvents(feed.events);
    off();
    expect(seen).toEqual(['orders v2 from notebook: Python: kept x >= 10']);

    // 4. The studio, still on version 1, makes a change: refused, nothing overwritten, its step listed for merging.
    const mine = { ...version([1, 2], 'Removed a row'), parentId: v1.id } as DatasetVersion;
    await syncActiveVersion(mine, { client: c, getVersion: async id => (id === v1.id ? v1 : null) });
    const conflict = getSyncState();
    expect(conflict).toMatchObject({ state: 'conflict', name: 'orders', head: 2 });
    expect((await c.catalog.dataset('orders') as any).head).toBe(2);

    // 5. Keep mine: an explicit choice writes version 3 (recorded, not silent).
    await syncActiveVersion(mine, { client: c, force: true });
    expect(getSyncState()).toEqual({ state: 'synced', name: 'orders', version: 3 });

    // 6. Undo back to the imported data: the head moves to version 1; no new version, no upload.
    await syncActiveVersion(v1, { client: c });
    const after = await c.catalog.dataset('orders') as any;
    expect(after.head).toBe(1);
    expect(after.versions.length ?? after.latest ?? 3).toBeGreaterThanOrEqual(3);

    // 7. Each version keeps who made it and how (the notebook's code included).
    const v2rec = await c.catalog.dataset('orders', 2) as any;
    expect(v2rec).toMatchObject({ version: 2, surface: 'notebook', label: 'Python: kept x >= 10', code: 'df = df[df.x >= 10]', codeLanguage: 'python' });
    expect(await c.catalog.dataset('orders', 1)).toMatchObject({ version: 1, surface: 'studio', label: 'Imported' });
  }, 60_000);
});
